import { rememberedPublicProgress, needsForcedProgress, forcePublicProgressAction } from "./candidate/public-progress.js";
export { createPublicProgressMemory as createCandidateMemory, observePublicProgressEvent as observeCandidateEvent } from "./candidate/public-progress.js";
import { INGREDIENTS, canonicalHeartColors, isRedRequirement } from "../../../web/src/game/data.js";
import { generateLegalActionCandidates } from "../../../web/src/game/legalActions.js";
import {
  activePlayer,
  canTokenFillSlot,
  countRecipesByColor,
  scoreGuestForPlayer,
  storageLimitForGame,
} from "../../../web/src/game/logic.js";
import type { LegalActionCandidate } from "../../../web/src/game/aiProtocol.js";
import type {
  GameAction,
  GameSnapshot,
  GuestCard,
  HelperType,
  IngredientToken,
  IngredientType,
  PlayerState,
  RecipeCard,
  Token,
} from "../../../web/src/game/types.js";
import { legacyPublicGame, type PublicObservation } from "../fixed/public-game.js";
import type { DecisionContext } from "../fixed/policy-runtime.js";
import { ingredientMatchingCapacity } from "./candidate/resource-capacity.js";
import { chooseCompletedTurnPlan } from "./candidate/completed-turn-search.js";
import { chooseCompletedPartyPlan } from "./candidate/completed-party-search.js";

export const CANDIDATE_ID = "programmed-baseline-v1";

type EvaluationFeatures = readonly [
  immediatePoints: number,
  completionValue: number,
  heartValue: number,
  recipeEfficiency: number,
  ingredientDemand: number,
  reserveFlexibility: number,
  helperTempo: number,
  opponentGift: number,
  opponentCompletion: number,
  denialValue: number,
  wildCost: number,
  turnWaste: number,
];

// This small residual evaluator is the intentionally narrow neural adapter.
// The programmed score remains dominant and legible. Future experiments may
// change a few adapter weights without replacing the game-mechanism layer.
const ADAPTER_HIDDEN: readonly (readonly number[])[] = [
  [0.18, 0.42, 0.16, 0.10, 0.08, 0.06, 0.05, -0.31, -0.48, 0.20, -0.12, -0.18],
  [0.06, 0.18, 0.44, 0.12, 0.22, 0.10, 0.04, -0.10, -0.28, 0.16, -0.08, -0.10],
  [0.12, 0.08, 0.05, 0.06, 0.32, 0.28, 0.24, -0.08, -0.06, 0.12, -0.22, -0.14],
  [0.22, 0.34, 0.18, 0.24, 0.10, 0.04, 0.12, -0.34, -0.36, 0.28, -0.10, -0.20],
] as const;

const ADAPTER_OUTPUT = [0.17, 0.13, 0.15, 0.19] as const;

export function admissibleCandidateActions(game: GameSnapshot, candidates: readonly LegalActionCandidate[]) {
  return suppressOptionalReserveReturns(filterInfeasibleConversionStages(game, candidates));
}

type EvaluationCache = Map<string, number>;
function reuseEvaluation(cache: EvaluationCache, key: string, calculate: () => number): number {
  if (cache.has(key)) return cache.get(key)!;
  const result = calculate();
  cache.set(key, result);
  return result;
}

export function scoreCandidateActions(game: GameSnapshot, supplied?: readonly LegalActionCandidate[]) {
  const candidates = admissibleCandidateActions(game, supplied ?? generateLegalActionCandidates(game));
  return scoreAdmissibleCandidateActions(game, candidates);
}

function scoreAdmissibleCandidateActions(game: GameSnapshot, candidates: readonly LegalActionCandidate[]) {
  const cache: EvaluationCache = new Map();
  const duelOwnPlacementAvailable = game.players.length === 2
    && candidates.some((candidate) => isOwnPlacement(game, candidate));
  return candidates.map(candidate => {
    const features = evaluateFeatures(game, candidate, cache);
    const score = programmedScore(
      features,
      game.gameMode === "extended" && game.players.length >= 4,
      game.gameMode === "extended" && game.players.length === 4 && candidate.kind === "place",
      game.gameMode === "extended" && game.players.length === 4 && candidate.kind === "take-place",
      game.gameMode === "extended" && game.players.length === 8,
      isCrowdedLeaderTwoSlotGift(game, candidate),
      duelOpponentGiftMultiplier(game, candidate, duelOwnPlacementAvailable),
    )
      + adapterScore(features)
      + duelCompletionConcentrationScore(game, candidate)
      + stablePublicJitter(game, candidate.id, cache);
    return { action: candidate.action, score };
  });
}

export function chooseCandidateAction(game: GameSnapshot, supplied?: readonly LegalActionCandidate[]): GameAction | null {
  return chooseAdmissibleCandidateAction(game,
    admissibleCandidateActions(game, supplied ?? generateLegalActionCandidates(game)));
}

function chooseAdmissibleCandidateAction(game: GameSnapshot, candidates: readonly LegalActionCandidate[]): GameAction | null {
  let best: GameAction | null = null;
  let bestScore = Number.NEGATIVE_INFINITY;
  for (const entry of scoreAdmissibleCandidateActions(game, candidates)) {
    if (entry.score > bestScore) { best = entry.action; bestScore = entry.score; }
  }
  return best;
}

/** v4 contextual entry point. The legacy entry point above remains the
 * retained champion adapter and is used as the guarded fallback. */
export function chooseCandidateDecision(observation: PublicObservation, context: DecisionContext): GameAction | null {
  const game = publicScoringSnapshot(observation);
  const candidates = admissibleCandidateActions(game, generateLegalActionCandidates(game));
  const ranked = scoreAdmissibleCandidateActions(game, candidates).sort((left, right) => right.score - left.score);
  const fallback = ranked[0]?.action ?? null;
  if (observation.phase === "party") {
    return chooseCompletedPartyPlan(observation, {
      fallback, orderedActions: ranked.map(entry => entry.action), chooseContinuation: chooseAdmissibleCandidateAction,
      subjectUid: context.controlledSeat?.uid ?? game.players[game.currentPlayerIndex].uid,
      maximumTransitions: context.simulationBudget,
    }).action;
  }
  if (observation.phase !== "making") return fallback;
  const subjectUid = context.controlledSeat?.uid ?? game.players[game.currentPlayerIndex].uid;
  if (needsForcedProgress(context.memory, subjectUid)) return forcePublicProgressAction(game, ranked.map(entry => entry.action), candidates) ?? fallback;
  return chooseCompletedTurnPlan(observation, {
    fallback, orderedActions: ranked.map(entry => entry.action), rootCandidates: candidates,
    priorPublicStates: rememberedPublicProgress(context.memory, subjectUid),
    chooseContinuation: chooseAdmissibleCandidateAction, admissibleCandidates: admissibleCandidateActions,
    subjectUid: context.controlledSeat?.uid ?? game.players[game.currentPlayerIndex].uid,
    maximumTransitions: Math.min(128, context.simulationBudget), rootWidth: 3, samples: 2, stepsPerRoot: 8, includePublicReply: true,
  }).action;
}

function evaluateFeatures(game: GameSnapshot, candidate: LegalActionCandidate, cache: EvaluationCache): EvaluationFeatures {
  if (candidate.kind === "opening") return openingFeatures(game, candidate);
  if (candidate.kind === "guest") return guestFeatures(game, candidate);

  const actor = activePlayer(game);
  const token = tokenForCandidate(game, candidate);
  const target = placementTarget(game, candidate);
  const ownTarget = target?.owner.uid === actor.uid;
  const openSlots = target?.recipe.slots.filter((slot) => !slot.filled).length ?? 0;
  const completes = Boolean(target && openSlots === 1);
  const red = Boolean(target && isRedRequirement(target.recipe, target.slotType));
  const pickedNow = token ? game.pickedThisTurnTokenIds.includes(token.id) || candidate.source === "market" : false;
  const helper = pickedNow ? game.helperEffect.turnBonusHelper : null;

  const immediatePoints = target
    ? ownTarget
      ? helper === "dedede" ? 2 : 0
      : helper === "meta" ? 3 : red ? 3 : 2
    : 0;
  const completionValue = completes && target
    ? ownTarget
      ? target.recipe.points + completedRecipeValue(target.owner, target.recipe)
        + (game.gameMode === "extended" && game.players.length >= 4 ? target.recipe.points * 0.10 : 0)
      : -target.recipe.points * 1.28
    : target && ownTarget && openSlots === 2 && game.gameMode === "extended"
      ? target.recipe.points * 0.08
      : 0;
  const heartValue = completes && target && ownTarget
    ? heartLinkValue(target.owner, target.recipe)
      + (game.gameMode === "extended" ? futureHeartLinkValue(target.owner, target.recipe) : 0)
      + (game.gameMode === "classic" ? futureHeartLinkValue(target.owner, target.recipe) * 0.54 : 0)
    : 0;
  const recipeEfficiency = target
    ? target.recipe.points / Math.max(2, target.recipe.slots.length)
    : 0;
  const ingredientDemand = token?.kind === "ingredient"
    ? actionSensitiveIngredientDemand(
      candidate,
      reuseEvaluation(cache, "demand/" + token.type, () => publicIngredientDemand(game, actor, token.type)),
      Boolean(ownTarget),
    )
    : 0;
  const reserveFlexibility = reserveValue(game, actor, candidate, token, cache);
  const helperTempo = candidate.helper
    ? reuseEvaluation(cache, "helper/" + candidate.helper, () => helperValue(game, actor, candidate.helper!)) : 0;
  const opponentGift = target && !ownTarget ? Math.max(0, recipeEfficiency) : 0;
  const opponentCompletion = target && !ownTarget && completes ? target.recipe.points : 0;
  const denialValue = target && !ownTarget ? denialPlacementValue(game, actor, target.owner, target.recipe, red) : 0;
  const wildCost = token?.kind === "ingredient" && token.type === "wild"
    ? reuseEvaluation(cache, "wild/" + (target?.recipe.instanceId ?? "none"), () => wildOpportunityCost(game, actor, target?.recipe)) : 0;
  const turnWaste = turnWasteValue(game, actor, candidate);

  return [
    immediatePoints,
    completionValue,
    heartValue,
    recipeEfficiency,
    ingredientDemand,
    reserveFlexibility,
    helperTempo,
    opponentGift,
    opponentCompletion,
    denialValue,
    wildCost,
    turnWaste,
  ];
}

function programmedScore(
  features: EvaluationFeatures,
  extendedHighLobby = false,
  extendedFourPlace = false,
  extendedFourTakePlace = false,
  extendedEightLobby = false,
  crowdedLeaderTwoSlotGift = false,
  duelGiftMultiplier: number | null = null,
  suppressGenericOpponentHeuristics = false,
) {
  const [
    immediatePoints,
    completionValue,
    heartValue,
    recipeEfficiency,
    ingredientDemand,
    reserveFlexibility,
    helperTempo,
    opponentGift,
    opponentCompletion,
    denialValue,
    wildCost,
    turnWaste,
  ] = features;
  return immediatePoints * 1.08
    + completionValue * 1.18
    + heartValue * 1.05
    + recipeEfficiency * 0.46
    + ingredientDemand * 0.72
    + reserveFlexibility * 0.63
    + helperTempo * (extendedEightLobby ? 1.18 : extendedHighLobby ? 1.18 : 0.94)
    - (suppressGenericOpponentHeuristics ? 0 : opponentGift * (duelGiftMultiplier ?? (crowdedLeaderTwoSlotGift ? 1.12 : extendedHighLobby ? 0.84 : 0.78)))
    - (suppressGenericOpponentHeuristics ? 0 : opponentCompletion * 1.12)
    + (suppressGenericOpponentHeuristics ? 0 : denialValue * (extendedFourTakePlace ? 0.52 : extendedFourPlace ? 0.66 : 0.62))
    - wildCost * 0.88
    - turnWaste * 1.24;
}

function isOwnPlacement(game: GameSnapshot, candidate: LegalActionCandidate) {
  const target = placementTarget(game, candidate);
  return Boolean(target && target.owner.uid === activePlayer(game).uid);
}

function suppressOptionalReserveReturns(candidates: readonly LegalActionCandidate[]) {
  const forward = candidates.filter((candidate) => {
    const action = candidate.action;
    return action.type !== "returnToken" || action.source !== "reserve";
  });
  return forward.length > 0 ? forward : candidates;
}

function filterInfeasibleConversionStages(
  game: GameSnapshot,
  candidates: readonly LegalActionCandidate[],
) {
  if (game.gameMode !== "extended") return candidates;
  const actor = activePlayer(game);
  const stagedReserveIds = new Set(
    actor.reserve
      .filter((token) => game.conversionTokenIds.includes(token.id))
      .map((token) => token.id),
  );
  return candidates.filter((candidate) => {
    if (candidate.kind !== "stage" && candidate.kind !== "take-stage") return true;
    if (game.conversionTokenIds.length !== 2) return true;
    const action = candidate.action;
    const stagesReserveToken = action.type === "stageConversionToken"
      && actor.reserve.some((token) => token.id === action.tokenId);
    const reserveTokensSpent = stagedReserveIds.size + (stagesReserveToken ? 1 : 0);
    return actor.reserve.length - reserveTokensSpent < storageLimitForGame(game);
  });
}

function duelCompletionConcentrationScore(game: GameSnapshot, candidate: LegalActionCandidate) {
  if (game.players.length !== 2) return 0;
  const target = placementTarget(game, candidate);
  if (!target || target.owner.uid !== activePlayer(game).uid) return 0;
  const remainingAfter = target.recipe.slots.filter((slot) => !slot.filled).length - 1;
  if (remainingAfter === 1) return (0.58 + target.recipe.points * 0.045) * 1.2;
  if (remainingAfter === 2) return (0.18 + target.recipe.points * 0.015) * 1.2;
  return 0;
}

function actionSensitiveIngredientDemand(
  candidate: LegalActionCandidate,
  demand: number,
  ownTarget: boolean,
) {
  if (candidate.kind === "return" || candidate.kind === "stage" || candidate.kind === "take-stage") {
    return -demand;
  }
  if ((candidate.kind === "place" || candidate.kind === "take-place") && !ownTarget) {
    return -demand;
  }
  return demand;
}

function duelOpponentGiftMultiplier(
  game: GameSnapshot,
  candidate: LegalActionCandidate,
  ownPlacementAvailable: boolean,
) {
  if (game.players.length !== 2) return null;
  const target = placementTarget(game, candidate);
  if (!target || target.owner.uid === activePlayer(game).uid) return null;
  return ownPlacementAvailable ? 3.55 : 2.05;
}

function adapterScore(features: EvaluationFeatures) {
  const normalized = features.map((value) => Math.max(-3, Math.min(3, value / 4)));
  let total = 0;
  for (let hiddenIndex = 0; hiddenIndex < ADAPTER_HIDDEN.length; hiddenIndex += 1) {
    const row = ADAPTER_HIDDEN[hiddenIndex];
    let activation = 0;
    for (let featureIndex = 0; featureIndex < normalized.length; featureIndex += 1) {
      activation += normalized[featureIndex] * row[featureIndex];
    }
    total += Math.max(0, activation) * ADAPTER_OUTPUT[hiddenIndex];
  }
  return total
    + Math.max(0, normalized[4]) * Math.max(0, normalized[5]) * 0.03;
}

function openingFeatures(game: GameSnapshot, candidate: LegalActionCandidate): EvaluationFeatures {
  const chosen = (candidate.openingRecipeIds ?? [])
    .map((instanceId) => game.setupDraft?.choices.find((recipe) => recipe.instanceId === instanceId))
    .filter((recipe): recipe is RecipeCard => Boolean(recipe));
  if (chosen.length !== 2) return zeroFeatures(20);

  const [left, right] = chosen;
  const slots = [...left.slots, ...right.slots];
  const points = left.points + right.points;
  const efficiency = points / Math.max(1, slots.length);
  const demand = new Map<IngredientType, number>();
  for (const slot of slots) demand.set(slot.type, (demand.get(slot.type) ?? 0) + 1);
  const concentration = [...demand.values()].reduce((sum, count) => sum + Math.max(0, count - 2), 0);
  const linked = canonicalHeartColors(left)[1] === canonicalHeartColors(right)[0]
    || canonicalHeartColors(right)[1] === canonicalHeartColors(left)[0];
  const variety = left.color === right.color ? 0 : 1;
  const colorCohesion = left.color === right.color ? 0.24 : 0;
  return [0, points, (linked ? 2.8 : 0) + colorCohesion, efficiency, variety, -concentration - slots.length * 0.35, 0, 0, 0, 0, 0, 0];
}

function guestFeatures(game: GameSnapshot, candidate: LegalActionCandidate): EvaluationFeatures {
  const actor = activePlayer(game);
  if (candidate.source === "guest-deck") {
    const visibleScores = game.openGuests.map((guest) => scoreGuestForPlayer(actor, guest));
    const visibleAverage = visibleScores.length > 0
      ? visibleScores.reduce((sum, score) => sum + score, 0) / visibleScores.length
      : 2;
    return [visibleAverage - 0.8, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  }
  const guest = guestFromAction(game, candidate);
  if (!guest) return zeroFeatures(0);
  const own = scoreGuestForPlayer(actor, guest);
  const opponentBest = Math.max(
    0,
    ...game.players.filter((player) => player.uid !== actor.uid).map((player) => scoreGuestForPlayer(player, guest)),
  );
  const bestAlternative = Math.max(
    0,
    ...game.openGuests
      .filter((entry) => entry.instanceId !== guest.instanceId)
      .map((entry) => scoreGuestForPlayer(actor, entry)),
  );
  const choiceMargin = Math.max(0, own - bestAlternative);
  const futurePickerValue = game.partyQueue
    .slice(game.partyCursor + 1)
    .reduce((sum, seatIndex, distance) => {
      const futurePlayer = game.players[seatIndex];
      if (!futurePlayer || futurePlayer.uid === actor.uid) return sum;
      return sum + scoreGuestForPlayer(futurePlayer, guest) * (0.18 / (distance + 1));
    }, 0);
  // Additive overlay from historical Experiment 74.
  // Additive combination from historical Experiment 82.
  return [own + choiceMargin * 0.30, 0, 0, 0, 0, 0, 0, 0, 0, opponentBest * 0.22 + futurePickerValue, 0, 0];
}

function guestFromAction(game: GameSnapshot, candidate: LegalActionCandidate): GuestCard | undefined {
  const action = candidate.action;
  if (action.type !== "pickGuest" || action.guestId === "blind") return undefined;
  return game.openGuests.find((guest) => guest.instanceId === action.guestId);
}

function tokenForCandidate(game: GameSnapshot, candidate: LegalActionCandidate): Token | undefined {
  const action = candidate.action;
  const tokenId = "tokenId" in action ? action.tokenId : undefined;
  if (!tokenId) return undefined;
  const actor = activePlayer(game);
  return game.market.find((token) => token.id === tokenId)
    ?? game.turnHand.find((token) => token.id === tokenId)
    ?? actor.reserve.find((token) => token.id === tokenId);
}

function placementTarget(game: GameSnapshot, candidate: LegalActionCandidate) {
  const action = candidate.action;
  if (!("playerUid" in action) || !("recipeId" in action) || !("slotId" in action)) return undefined;
  const owner = game.players.find((player) => player.uid === action.playerUid);
  const recipe = owner?.activeRecipes.find((entry) => entry.instanceId === action.recipeId);
  const slot = recipe?.slots.find((entry) => entry.slotId === action.slotId);
  return owner && recipe && slot ? { owner, recipe, slotType: slot.type } : undefined;
}

function isCrowdedLeaderTwoSlotGift(game: GameSnapshot, candidate: LegalActionCandidate) {
  if (candidate.kind !== "place" || game.gameMode !== "extended" || game.players.length < 4) return false;
  const actor = activePlayer(game);
  const target = placementTarget(game, candidate);
  if (!target || target.owner.uid === actor.uid || isRedRequirement(target.recipe, target.slotType)) return false;
  const openSlots = target.recipe.slots.filter((slot) => !slot.filled).length;
  const lead = target.owner.score - actor.score;
  const turnDistance = (target.owner.seat - game.currentPlayerIndex + game.players.length) % game.players.length;
  return openSlots === 2 && lead >= 6 && turnDistance === 1;
}

function publicIngredientDemand(game: GameSnapshot, actor: PlayerState, tokenType: IngredientType) {
  if (tokenType === "wild") return 2.2;
  const ownOpen = actor.activeRecipes.reduce(
    (sum, recipe) => sum + recipe.slots.filter((slot) => !slot.filled && slot.type === tokenType).length,
    0,
  );
  const ownStored = actor.reserve.filter((token) => token.type === tokenType || token.type === "wild").length;
  const crowdedRoom = game.gameMode === "extended" && game.players.length >= 4;
  const opponentCritical = game.players
    .filter((player) => player.uid !== actor.uid)
    .reduce((sum, player) => {
      const criticalRecipes = player.activeRecipes.filter((recipe) => {
        const open = recipe.slots.filter((slot) => !slot.filled);
        return open.length === 1 && open[0].type === tokenType;
      }).length;
      if (!crowdedRoom) return sum + criticalRecipes * 0.2;
      const lead = player.score - actor.score;
      const turnDistance = (player.seat - game.currentPlayerIndex + game.players.length) % game.players.length;
      const criticalPressure = lead >= 6
        ? turnDistance === 1 ? 0.72 : 0.52
        : lead > 0 ? 0.32 : 0.08;
      return sum + criticalRecipes * criticalPressure;
    }, 0);
  return Math.max(-0.8, ownOpen * 0.74 - ownStored * 0.48 + opponentCritical);
}

function reserveValue(
  game: GameSnapshot,
  actor: PlayerState,
  candidate: LegalActionCandidate,
  token: Token | undefined,
  cache: EvaluationCache,
) {
  const limit = storageLimitForGame(game);
  const free = limit - actor.reserve.length;
  if (candidate.kind === "take" && token?.kind === "ingredient") {
    const hasVisibleUse = game.players.some((player) => player.activeRecipes.some((recipe) =>
      recipe.slots.some((slot) => !slot.filled && canTokenFillSlot(token, slot)),
    ));
    const deadIngredientPenalty = Math.max(0.6, 1.5 - Math.max(0, game.players.length - 2) * 0.225);
    if (!hasVisibleUse && token.type !== "wild") {
      return -deadIngredientPenalty + Math.min(0.6, Math.max(0, free) * 0.2);
    }
    const label = INGREDIENTS[token.type].label;
    const latest = game.log[0];
    const previous = game.log[1];
    const immediateReturn = latest?.title === "Returned"
      && previous?.title === "Collected"
      && latest.body.includes(label)
      && previous.body.includes(label);
    if (immediateReturn) return -2.6 + Math.min(0.9, Math.max(0, free) * 0.3);
  }
  if (candidate.kind === "store") {
    const ingredient = token?.kind === "ingredient" ? token : undefined;
    const demand = ingredient
      ? reuseEvaluation(cache, "demand/" + ingredient.type, () => publicIngredientDemand(game, actor, ingredient.type)) : 0;
    return demand + free * 0.12 - (free <= 1 ? 0.85 : 0);
  }
  if (candidate.kind === "convert") {
    const currentCapacity = visibleOwnPlacementCapacity(game, actor);
    const projectedCapacity = visibleOwnPlacementCapacity(game, actor, {
      id: "projected-wild",
      kind: "ingredient",
      type: "wild",
    });
    const capacityGain = Math.max(0, projectedCapacity - currentCapacity);
    return 2.7 + Math.max(0, 1 - free) * 0.6 + Math.min(0.75, capacityGain * 0.25);
  }
  if (candidate.kind === "stage" || candidate.kind === "take-stage") {
    const staged = game.conversionTokenIds.length;
    const visibleConvertible = new Set(
      [...actor.reserve, ...game.turnHand, ...(token?.kind === "ingredient" ? [token] : [])]
        .filter((entry) => entry.type !== "wild")
        .map((entry) => entry.id),
    ).size;
    if (visibleConvertible < 3) return -8;
    if (staged >= 2) return 5;
    if (staged === 1) return 2.2;
    return 1.1;
  }
  if (candidate.kind === "unstage") {
    const invalidWild = token?.kind === "ingredient" && token.type === "wild";
    const visibleConvertible = new Set(
      [...actor.reserve, ...game.turnHand]
        .filter((entry) => entry.type !== "wild")
        .map((entry) => entry.id),
    ).size;
    return invalidWild || visibleConvertible < 3 ? 4 : -8;
  }
  if (candidate.kind === "return") return -4.5;
  return 0;
}

function helperValue(game: GameSnapshot, actor: PlayerState, helper: HelperType) {
  const openOwnSlots = actor.activeRecipes.reduce(
    (sum, recipe) => sum + recipe.slots.filter((slot) => !slot.filled).length,
    0,
  );
  const earlierOwnPlacements = game.turnPlacements.filter(
    (placement) => placement.targetPlayerUid === actor.uid,
  ).length;
  const earlierMetaPlacements = game.turnPlacements.filter(
    (placement) => placement.targetPlayerUid !== actor.uid && !placement.redRequirement,
  ).length;
  const redOpponentSlots = game.players
    .filter((player) => player.uid !== actor.uid)
    .reduce((sum, player) => sum + player.activeRecipes.reduce(
      (recipeSum, recipe) => recipeSum + recipe.slots.filter((slot) => !slot.filled && isRedRequirement(recipe, slot.type)).length,
      0,
    ), 0);
  const remainingDraws = Math.max(0, game.drawAllowance - game.drawActionsTaken);
  const visibleIngredientOptions = game.market.filter((token) => token.kind === "ingredient").length;
  const extraDraws = Math.min(
    3,
    Math.max(0, visibleIngredientOptions - Math.max(0, remainingDraws - 1)),
  );
  const extraDrawValue = extraDraws * (openOwnSlots > 0 ? 0.34 : 0.08);
  const visibleOpponentGiftSlots = game.players
    .filter((player) => player.uid !== actor.uid)
    .reduce((sum, player) => sum + player.activeRecipes.reduce(
      (recipeSum, recipe) => recipeSum + recipe.slots.filter((slot) => !slot.filled
        && game.market.some((token) => token.kind === "ingredient" && canTokenFillSlot(token, slot))).length,
      0,
    ), 0);
  const giftCapacity = Math.min(1.2, visibleOpponentGiftSlots * 0.16);
  const immediateOwnCapacity = visibleOwnPlacementCapacity(game, actor);
  if (helper === "kirby") {
    const marketIngredients = game.market.filter((token) => token.kind === "ingredient").length;
    return 1.8 + Math.min(2.2, openOwnSlots * 0.18) + Math.min(2.4, marketIngredients * 0.3);
  }
  if (helper === "dedede") {
    return (openOwnSlots > 0 ? 2.1 : 0.4)
      + earlierOwnPlacements * 2
      + extraDrawValue
      + Math.min(1.25, immediateOwnCapacity * 0.32);
  }
  if (helper === "meta") return (redOpponentSlots > 0 ? 2.35 : 0.7) + earlierMetaPlacements + extraDrawValue + giftCapacity;
  const wildsAdded = game.gameMode === "classic" ? 2
    : Math.min(2, Math.max(0, storageLimitForGame(game) - actor.reserve.length));
  const usefulWilds = Math.min(wildsAdded, openOwnSlots);
  return 1.6
    + Math.min(1.4, actor.reserve.length * 0.2)
    + wildsAdded * 0.55
    + usefulWilds * 0.35;
}

function visibleOwnPlacementCapacity(game: GameSnapshot, actor: PlayerState, extraIngredient?: IngredientToken) {
  const openSlots = actor.activeRecipes.flatMap((recipe) =>
    recipe.slots.filter((slot) => !slot.filled),
  );
  const visibleIngredients = [...game.market, ...game.turnHand, ...actor.reserve]
    .filter((token): token is IngredientToken =>
      token.kind === "ingredient" && !game.conversionTokenIds.includes(token.id),
    );
  if (extraIngredient) visibleIngredients.push(extraIngredient);
  return ingredientMatchingCapacity(openSlots, visibleIngredients);
}

function completedRecipeValue(player: PlayerState, recipe: RecipeCard) {
  const counts = countRecipesByColor(player.completedRecipes);
  return 0.8 + Math.min(2, counts[recipe.color]) * 0.2;
}

function heartLinkValue(player: PlayerState, recipe: RecipeCard) {
  const previous = player.completedRecipes[player.completedRecipes.length - 1];
  return previous && canonicalHeartColors(previous)[1] === canonicalHeartColors(recipe)[0] ? 3 : 0;
}

function futureHeartLinkValue(player: PlayerState, recipe: RecipeCard) {
  const endingColor = canonicalHeartColors(recipe)[1];
  const compatible = player.activeRecipes.filter((entry) =>
    entry.instanceId !== recipe.instanceId
    && entry.slots.some((slot) => !slot.filled)
    && canonicalHeartColors(entry)[0] === endingColor,
  ).length;
  return Math.min(1.2, compatible * 0.6);
}

function denialPlacementValue(
  game: GameSnapshot,
  actor: PlayerState,
  opponent: PlayerState,
  recipe: RecipeCard,
  red: boolean,
) {
  const lead = opponent.score - actor.score;
  const leaderWeight = lead > 0 ? 1 + Math.min(1, lead / 12) : 0.7;
  const remaining = recipe.slots.filter((slot) => !slot.filled).length;
  const safeDistance = remaining > 1 ? 1 : -1.2;
  return (red ? 1.1 : 0.55) * leaderWeight + safeDistance;
}

function wildOpportunityCost(game: GameSnapshot, actor: PlayerState, targetRecipe: RecipeCard | undefined) {
  if (!targetRecipe) return 1.3;
  const open = targetRecipe.slots.filter((slot) => !slot.filled);
  const marketMatches = game.market.filter(
    (token): token is IngredientToken => token.kind === "ingredient" && token.type !== "wild" && open.some((slot) => slot.type === token.type),
  ).length;
  const reserveWilds = actor.reserve.filter((token) => token.type === "wild").length;
  return Math.max(0.25, 1.5 - open.length * 0.2 - reserveWilds * 0.25 + marketMatches * 0.18);
}

function turnWasteValue(game: GameSnapshot, actor: PlayerState, candidate: LegalActionCandidate) {
  if (candidate.kind === "pass") return 2.5;
  if (candidate.kind !== "end") return 0;
  const unusedDraws = Math.max(0, game.drawAllowance - game.drawActionsTaken);
  const unresolved = game.turnHand.length + game.conversionTokenIds.length;
  const openOwn = actor.activeRecipes.some((recipe) => recipe.slots.some((slot) => !slot.filled));
  const visibleProgress = hasVisibleOwnProgress(game, actor);
  const feasibilityCorrection = !openOwn
    ? 0
    : visibleProgress
      ? game.market.length > 0 ? 0 : 0.4
      : game.market.length > 0 ? -0.8 : -0.4;
  // Additive combination from historical Experiment 80.
  return unusedDraws * 1.2 + unresolved * 1.6
    + (openOwn && game.market.length > 0 ? 0.4 : 0)
    + feasibilityCorrection;
}

function hasVisibleOwnProgress(game: GameSnapshot, actor: PlayerState) {
  const visibleIngredients = [...game.market, ...game.turnHand, ...actor.reserve]
    .filter((token): token is IngredientToken => token.kind === "ingredient");
  return actor.activeRecipes.some((recipe) => recipe.slots.some((slot) =>
    !slot.filled && visibleIngredients.some((token) => canTokenFillSlot(token, slot)),
  ));
}

function zeroFeatures(immediatePoints: number): EvaluationFeatures {
  return [immediatePoints, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
}

function stablePublicJitter(game: GameSnapshot, candidateId: string, cache: EvaluationCache) {
  let hash = reuseEvaluation(cache, "jitter-prefix", () => {
    const publicPrefix = [game.phase, game.gameMode, game.currentPlayerIndex, game.drawActionsTaken,
      game.players.map(player => `${player.score}.${player.reserve.length}.${player.completedRecipes.length}`).join("|"),
      game.market.map(token => token.kind === "ingredient" ? token.type : token.helper).join(".")].join("/") + "/";
    let prefixHash = 2166136261;
    for (let index = 0; index < publicPrefix.length; index++) {
      prefixHash ^= publicPrefix.charCodeAt(index);
      prefixHash = Math.imul(prefixHash, 16777619);
    }
    return prefixHash;
  });
  for (let index = 0; index < candidateId.length; index++) {
    hash ^= candidateId.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return ((hash >>> 0) / 0xffffffff - 0.5) * 0.0002;
}

// Canonical hidden placeholders contain no observation or session data. Their
// immutable bounded prefix cache lets the pure scorer read its fresh public
// observation without cloning that observation a second time.
type PublicPlaceholderDecks = Pick<GameSnapshot, "bag" | "recipeDeck" | "setupReturnedRecipes" | "guestDeck">;
let canonicalPublicDecks: PublicPlaceholderDecks | undefined;
const publicDeckPrefixes = new Map<string, PublicPlaceholderDecks>();
function publicScoringSnapshot(observation: PublicObservation): GameSnapshot {
  const { hiddenCounts: counts, ...publicFields } = observation;
  if (Object.values(counts).some(value => !Number.isSafeInteger(value) || value < 0)) return legacyPublicGame(observation);
  if (!canonicalPublicDecks || counts.bag > canonicalPublicDecks.bag.length
    || counts.recipes > canonicalPublicDecks.recipeDeck.length
    || counts.returnedRecipes > canonicalPublicDecks.setupReturnedRecipes.length
    || counts.guests > canonicalPublicDecks.guestDeck.length) {
    const template = legacyPublicGame({ ...observation, hiddenCounts: {
      bag: Math.max(counts.bag, canonicalPublicDecks?.bag.length ?? 0),
      recipes: Math.max(counts.recipes, canonicalPublicDecks?.recipeDeck.length ?? 0),
      returnedRecipes: Math.max(counts.returnedRecipes, canonicalPublicDecks?.setupReturnedRecipes.length ?? 0),
      guests: Math.max(counts.guests, canonicalPublicDecks?.guestDeck.length ?? 0),
    } });
    canonicalPublicDecks = { bag: template.bag, recipeDeck: template.recipeDeck,
      setupReturnedRecipes: template.setupReturnedRecipes, guestDeck: template.guestDeck };
    for (const recipe of [...template.recipeDeck, ...template.setupReturnedRecipes]) {
      Object.freeze(recipe.requirements); Object.freeze(recipe.friends); Object.freeze(recipe);
    }
    for (const item of [...template.bag, ...template.guestDeck]) Object.freeze(item);
    for (const deck of Object.values(canonicalPublicDecks)) Object.freeze(deck);
  }
  const key = [counts.bag, counts.recipes, counts.returnedRecipes, counts.guests].join("/");
  let decks = publicDeckPrefixes.get(key);
  if (!decks) {
    decks = { bag: canonicalPublicDecks.bag.slice(0, counts.bag),
      recipeDeck: canonicalPublicDecks.recipeDeck.slice(0, counts.recipes),
      setupReturnedRecipes: canonicalPublicDecks.setupReturnedRecipes.slice(0, counts.returnedRecipes),
      guestDeck: canonicalPublicDecks.guestDeck.slice(0, counts.guests) };
    for (const deck of Object.values(decks)) Object.freeze(deck);
    publicDeckPrefixes.set(key, decks);
    if (publicDeckPrefixes.size > 64) publicDeckPrefixes.delete(publicDeckPrefixes.keys().next().value!);
  }
  return { ...publicFields, rngSeed: 0, initialSeed: 0, nextId: 0, turnStartedAt: 0,
    selectedHandTokenId: null, selectedReserveTokenId: null, lastCardMovement: null,
    bag: decks.bag, recipeDeck: decks.recipeDeck, setupReturnedRecipes: decks.setupReturnedRecipes, guestDeck: decks.guestDeck };
}
