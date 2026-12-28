import { hashText } from "./random";
import { publicAiJitterSeed } from "./aiJitter";
import { INGREDIENTS, canonicalHeartColors, isRedRequirement } from "./data";
import { analyzeGrandmasterLearningOptions } from "../../../ai-engine/learning-coach";
import { normalizeAiDifficulty } from "./aiConfig";
import { generateLegalActionCandidates } from "./legalActions";
import {
  activePlayer,
  canEndMakingTurn,
  canPassBlockedTurn,
  canTokenFillSlot,
  countRecipesByColor,
  scoreGuestForPlayer,
  storageLimitForGame,
} from "./logic";
import type { LegalActionCandidate, LegalActionKind } from "./aiProtocol";
import type {
  AiDifficulty,
  GameAction,
  GameSnapshot,
  GuestCard,
  HelperType,
  IngredientToken,
  IngredientType,
  PlayerState,
  RecipeCard,
  Token,
} from "./types";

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

type FeatureWeights = EvaluationFeatures;
type ReasoningLevel = "none" | "basic" | "full";
type HeartReasoning = "none" | "current" | "future";

type AiPolicyProfile = {
  id: Exclude<AiDifficulty, "soul-melter-ex">;
  featureWeights: FeatureWeights;
  researchChampionLayer: number;
  adapterStrength: number;
  heartReasoning: HeartReasoning;
  demandReasoning: ReasoningLevel;
  reserveReasoning: ReasoningLevel;
  helperReasoning: ReasoningLevel;
  guestReasoning: ReasoningLevel;
  ownPlacementBias: number;
  opponentPlacementBias: number;
  kindBias: Readonly<Partial<Record<LegalActionKind, number>>>;
  stableTieBreak: boolean;
};

export type LearningOption = {
  action: GameAction;
  actionKey: string;
  rank: number;
  score: number;
  scoreGapFromBest: number;
  reasons: string[];
};

type ScoredCandidate = {
  candidate: LegalActionCandidate;
  score: number;
};

type EvaluationContext = {
  actor: PlayerState;
  candidates: readonly LegalActionCandidate[];
  ownPlacementAvailable?: boolean;
  jitterSeed?: number;
  helperValues: Map<string, number>;
  ingredientDemand: Map<string, number>;
  openSlotCounts: Map<string, number>;
};

const ADAPTER_HIDDEN: readonly (readonly number[])[] = [
  [0.18, 0.42, 0.16, 0.10, 0.08, 0.06, 0.05, -0.31, -0.48, 0.20, -0.12, -0.18],
  [0.06, 0.18, 0.44, 0.12, 0.22, 0.10, 0.04, -0.10, -0.28, 0.16, -0.08, -0.10],
  [0.12, 0.08, 0.05, 0.06, 0.32, 0.28, 0.24, -0.08, -0.06, 0.12, -0.22, -0.14],
  [0.22, 0.34, 0.18, 0.24, 0.10, 0.04, 0.12, -0.34, -0.36, 0.28, -0.10, -0.20],
] as const;

const ADAPTER_OUTPUT = [0.17, 0.13, 0.15, 0.19] as const;

const CHAMPION_WEIGHTS: FeatureWeights = [
  1.08,
  1.18,
  1.05,
  0.46,
  0.72,
  0.58,
  0.94,
  -0.78,
  -1.12,
  0.62,
  -0.88,
  -1.24,
];

// Experiment 941 is the retained Autoresearch champion at 1710.821 Elo.
// Lower difficulties interpolate toward its learned priorities. Their own
// weights remain in place so each difficulty keeps a distinct playing style.
const AI_POLICY_PROFILES: Readonly<Record<Exclude<AiDifficulty, "soul-melter-ex">, AiPolicyProfile>> = {
  "sweet-breeze": {
    id: "sweet-breeze",
    featureWeights: [0.34, 0, 0, 0, 0, 0.12, 0, -0.12, -0.08, 0, -0.08, -0.46],
    researchChampionLayer: 0.18,
    adapterStrength: 0,
    heartReasoning: "none",
    demandReasoning: "none",
    reserveReasoning: "basic",
    helperReasoning: "none",
    guestReasoning: "none",
    ownPlacementBias: 0.2,
    opponentPlacementBias: -0.45,
    kindBias: { take: 1.7, store: 1.9, "take-place": 0.25, place: 0.3, return: -2.2 },
    stableTieBreak: false,
  },
  "mild-stroll": {
    id: "mild-stroll",
    featureWeights: [0.42, 0.28, 0, -0.18, 0, 0.2, 0, -0.18, -0.12, 0, -0.12, -0.54],
    researchChampionLayer: 0.28,
    adapterStrength: 0,
    heartReasoning: "none",
    demandReasoning: "none",
    reserveReasoning: "basic",
    helperReasoning: "none",
    guestReasoning: "none",
    ownPlacementBias: 1.05,
    opponentPlacementBias: -0.35,
    kindBias: { take: 0.7, store: 0.45, "take-place": 0.8, place: 0.9, return: -2.4 },
    stableTieBreak: false,
  },
  "zesty-expedition": {
    id: "zesty-expedition",
    featureWeights: [0.62, 0.52, 0, 0.16, 0.24, 0.22, 0.08, -0.26, -0.24, 0, -0.2, -0.66],
    researchChampionLayer: 0.38,
    adapterStrength: 0,
    heartReasoning: "none",
    demandReasoning: "basic",
    reserveReasoning: "basic",
    helperReasoning: "basic",
    guestReasoning: "none",
    ownPlacementBias: 1.25,
    opponentPlacementBias: -0.2,
    kindBias: { "take-place": 0.8, place: 0.8, store: 0.25, return: -2.7 },
    stableTieBreak: true,
  },
  "spicy-adventure": {
    id: "spicy-adventure",
    featureWeights: [1.18, 0.48, 0, 0.12, 0.12, 0.2, 0.28, -0.28, -0.42, 0.1, -0.28, -0.76],
    researchChampionLayer: 0.5,
    adapterStrength: 0,
    heartReasoning: "none",
    demandReasoning: "basic",
    reserveReasoning: "basic",
    helperReasoning: "basic",
    guestReasoning: "basic",
    ownPlacementBias: 0.25,
    opponentPlacementBias: 0.5,
    kindBias: { "take-place": 0.7, place: 0.7, return: -3 },
    stableTieBreak: true,
  },
  "sizzling-threat": {
    id: "sizzling-threat",
    featureWeights: [0.78, 1.02, 0.3, 0.68, 0.26, 0.3, 0.28, -0.48, -0.74, 0.16, -0.42, -0.82],
    researchChampionLayer: 0.64,
    adapterStrength: 0,
    heartReasoning: "current",
    demandReasoning: "basic",
    reserveReasoning: "basic",
    helperReasoning: "basic",
    guestReasoning: "basic",
    ownPlacementBias: 0.85,
    opponentPlacementBias: -0.1,
    kindBias: { "take-place": 0.35, place: 0.35, return: -3.2 },
    stableTieBreak: true,
  },
  "fiery-showdown": {
    id: "fiery-showdown",
    featureWeights: [0.9, 0.94, 0.52, 0.38, 0.66, 0.58, 0.82, -0.5, -0.78, 0.28, -0.62, -0.96],
    researchChampionLayer: 0.78,
    adapterStrength: 0,
    heartReasoning: "current",
    demandReasoning: "full",
    reserveReasoning: "full",
    helperReasoning: "full",
    guestReasoning: "basic",
    ownPlacementBias: 0.4,
    opponentPlacementBias: 0,
    kindBias: { store: 0.16, convert: 0.22, return: -3.5 },
    stableTieBreak: true,
  },
  "infernal-crisis": {
    id: "infernal-crisis",
    featureWeights: [1.02, 1.08, 0.74, 0.42, 0.66, 0.54, 0.84, -0.92, -1.22, 0.84, -0.76, -1.12],
    researchChampionLayer: 0.9,
    adapterStrength: 0,
    heartReasoning: "current",
    demandReasoning: "full",
    reserveReasoning: "full",
    helperReasoning: "full",
    guestReasoning: "full",
    ownPlacementBias: 0.1,
    opponentPlacementBias: 0.08,
    kindBias: { return: -3.8 },
    stableTieBreak: true,
  },
  "soul-melter": {
    id: "soul-melter",
    featureWeights: CHAMPION_WEIGHTS,
    researchChampionLayer: 1,
    adapterStrength: 1,
    heartReasoning: "future",
    demandReasoning: "full",
    reserveReasoning: "full",
    helperReasoning: "full",
    guestReasoning: "full",
    ownPlacementBias: 0,
    opponentPlacementBias: 0,
    kindBias: {},
    stableTieBreak: true,
  },
};

export function getAiTurnPlayer(game: GameSnapshot): PlayerState | null {
  if (game.phase === "openingDraft" && game.setupDraft) {
    const player = game.players[game.setupDraft.playerIndex];
    return player?.controller === "ai" ? player : null;
  }
  if (game.phase === "making" || game.phase === "party") {
    const player = activePlayer(game);
    return player?.controller === "ai" ? player : null;
  }
  return null;
}

export async function chooseAiActionAsync(game: GameSnapshot): Promise<GameAction | null> {
  const aiPlayer = getAiTurnPlayer(game);
  if (!aiPlayer) return null;

  const difficulty = normalizeAiDifficulty(aiPlayer.aiDifficulty);
  const module = await import("./soulMelterPlanner");
  return module.chooseSoulMelterAction(game, difficulty);
}

export function chooseProfileAiAction(game: GameSnapshot, difficulty: AiDifficulty): GameAction | null {
  const aiPlayer = getAiTurnPlayer(game);
  if (!aiPlayer) return null;
  const profileId = difficulty === "soul-melter-ex" ? "soul-melter" : difficulty;
  return chooseActionWithProfile(game, AI_POLICY_PROFILES[profileId]);
}

export function analyzeLearningOptions(game: GameSnapshot): LearningOption[] {
  const player = learningActor(game);
  if (!player || player.controller !== "human") return [];
  try {
    const grandmaster = analyzeGrandmasterLearningOptions(game);
    if (grandmaster.length > 0) return grandmaster;
  } catch {
    // Fallback to legacy profile ranking if an unexpected position arises.
  }
  const profile = AI_POLICY_PROFILES["soul-melter"];
  const legalCandidates = generateLegalActionCandidates(game);
  const context = createEvaluationContext(game, legalCandidates);
  const candidates = suppressImmediateRecycling(game, legalCandidates);
  const ranked = candidates
    .map((candidate) => scoreCandidate(game, candidate, profile, context))
    .sort((left, right) => right.score - left.score);
  const bestScore = ranked[0]?.score ?? 0;
  return ranked.map((scored, index) => ({
    action: scored.candidate.action,
    actionKey: learningActionKey(scored.candidate.action),
    rank: index + 1,
    score: scored.score,
    scoreGapFromBest: Math.max(0, bestScore - scored.score),
    reasons: explainStrategicPlan(game, scored),
  }));
}

export function learningActionKey(action: GameAction): string {
  return stableValue(action);
}

function chooseActionWithProfile(game: GameSnapshot, profile: AiPolicyProfile): GameAction | null {
  const legalCandidates = generateLegalActionCandidates(game);
  if (!legalCandidates.length) return emergencyTurnExit(game);
  const eligibleCandidates = suppressImmediateRecycling(game, legalCandidates);
  const context = createEvaluationContext(game, legalCandidates);
  let preferred: ScoredCandidate | null = null;
  for (const candidate of eligibleCandidates) {
    const scored = scoreCandidate(game, candidate, profile, context);
    if (!preferred || scored.score > preferred.score) preferred = scored;
  }
  return preferred?.candidate.action ?? emergencyTurnExit(game);
}

function scoreCandidate(
  game: GameSnapshot,
  candidate: LegalActionCandidate,
  profile: AiPolicyProfile,
  context: EvaluationContext,
): ScoredCandidate {
  const target = placementTarget(game, candidate);
  const features = evaluateFeatures(game, candidate, profile, context, target);
  const adapterContribution = profile.adapterStrength ? adapterScore(features) * profile.adapterStrength : 0;
  const styleContribution = (target
    ? target.owner.uid === context.actor.uid ? profile.ownPlacementBias : profile.opponentPlacementBias
    : 0) + (profile.kindBias[candidate.kind] ?? 0);
  const jitterContribution = profile.stableTieBreak ? stablePublicJitter(game, candidate.id, context) : 0;
  const championContribution = autoresearchChampionScore(game, candidate, features, profile, context, target);
  return {
    candidate,
    score: weightedScore(features, profile.featureWeights)
      + adapterContribution
      + styleContribution
      + jitterContribution
      + championContribution,
  };
}

function createEvaluationContext(game: GameSnapshot, candidates: readonly LegalActionCandidate[]): EvaluationContext {
  return {
    actor: activePlayer(game),
    candidates,
    helperValues: new Map(),
    ingredientDemand: new Map(),
    openSlotCounts: new Map(),
  };
}

function cachedValue<K>(cache: Map<K, number>, key: K, calculate: () => number): number {
  const existing = cache.get(key);
  if (existing !== undefined) {
    return existing;
  }
  const value = calculate();
  cache.set(key, value);
  return value;
}

function explainStrategicPlan(game: GameSnapshot, scored: ScoredCandidate): string[] {
  const candidate = scored.candidate;
  const actor = learningActor(game);
  const token = tokenForCandidate(game, candidate);
  const target = placementTarget(game, candidate);

  if (candidate.kind === "opening") {
    const chosen = openingRecipes(game, candidate);
    if (chosen.length !== 2) return ["This pair keeps the widest range of useful opening draws available."];
    const linked = openingPairLinks(chosen[0], chosen[1]);
    const requirementTypes = new Set(chosen.flatMap((recipe) => recipe.slots.map((slot) => slot.type))).size;
    return [
      linked
        ? "This starts a live heart sequence instead of two isolated sweets, so either completion can set up the next link."
        : "This keeps both heart-color routes open instead of forcing the rest of the game through one completion order.",
      `The requirements are spread across ${requirementTypes} ingredient types, reducing the chance that one scarce draw stalls both sweets at once.`,
    ];
  }

  if (candidate.kind === "guest") {
    if (candidate.source === "guest-deck") {
      return ["The visible guests commit you to weak color coverage. The blind draw keeps more upside than locking in a low-ceiling match."];
    }
    const guest = guestFromAction(game, candidate);
    const futureThreat = guest && actor
      ? Math.max(0, ...game.players.filter((player) => player.uid !== actor.uid).map((player) => scoreGuestForPlayer(player, guest)))
      : 0;
    return [futureThreat > 0
      ? "This strengthens your completed-color set while removing a guest that remains useful to a later picker. The value comes from both your fit and the future draft order."
      : "This has the strongest long-term fit with your completed colors without spending the pick on denial that gives you little return."];
  }

  if (candidate.kind === "end") {
    return ["The remaining board does not improve either active sweet enough to justify more storage pressure. Ending preserves flexibility for the refreshed market."];
  }
  if (candidate.kind === "pass") {
    return ["The position has no legal route forward. Passing reaches the next useful board state without changing your stored plan."];
  }
  if (candidate.kind === "convert") {
    return ["The exchange replaces three narrow future uses with one ingredient that keeps every open requirement live. It also relieves storage pressure before later draws become stranded."];
  }
  if (candidate.kind === "stage" || candidate.kind === "take-stage") {
    return ["This commits the ingredient with the lowest unique future demand to the exchange, preserving harder-to-replace matches for direct placements. The conversion line stays live without collapsing either recipe plan."];
  }
  if (candidate.kind === "unstage") {
    return ["The exchange can no longer finish cleanly from the visible position. Returning this to storage restores a live recipe branch instead of leaving value trapped in a stalled conversion."];
  }
  if (candidate.kind === "store") {
    const futureSlots = actor && token?.kind === "ingredient"
      ? actor.activeRecipes.reduce((sum, recipe) => sum + recipe.slots.filter((slot) => !slot.filled && canTokenFillSlot(token, slot)).length, 0)
      : 0;
    return [futureSlots > 1
      ? `Keeping this in reserve preserves ${futureSlots} different future placements plus the exchange route. That branching value is stronger than committing it to one board now.`
      : "Keeping this in reserve protects a direct future placement and the exchange route. Committing it now would narrow the next turn to fewer useful draws."];
  }
  if (candidate.kind === "return") {
    return ["This has the fewest useful follow-ups across your recipes and exchange plan. Returning it protects storage space for draws that keep multiple branches alive."];
  }

  if (target && actor) {
    const remainingAfter = Math.max(0, openSlotCount(target.recipe) - 1);
    const ownTarget = target.owner.uid === actor.uid;
    if (!ownTarget) {
      if (remainingAfter === 0) {
        return ["Every useful scoring route completes an opponent sweet here. This target creates the smallest future swing and leaves the strongest rival plan untouched by the fewest new options."];
      }
      if (remainingAfter === 1) {
        return ["This takes the available scoring route while choosing the opponent whose new one-action finish is least dangerous. The alternative gives a stronger completion path to the table."];
      }
      return ["This is the safest opponent board to use because it stays outside a one-action finish. You advance the turn while preserving your own ingredients and keeping their completion timing slow."];
    }

    if (remainingAfter === 0) {
      const currentHeart = heartLinkValue(actor, target.recipe) > 0;
      const futureHeart = futureHeartLinkValue(actor, target.recipe) > 0;
      if (currentHeart && futureHeart) {
        return ["Completing here extends the current heart sequence and leaves its ending color aligned with another active sweet. That preserves a second link instead of cashing out an isolated completion."];
      }
      if (currentHeart) {
        return ["Completing this one first preserves the current heart sequence. Reversing the order would close the sweet but lose the chain connection between turns."];
      }
      if (futureHeart) {
        return ["Completing here sets the ending color needed by another active sweet. The move creates the next heart link instead of leaving both completions disconnected."];
      }
      return ["Finishing now frees an active recipe slot before more ingredients arrive. That prevents the board from bottlenecking behind two half-built sweets and restores access to a fresh objective sooner."];
    }

    const otherFutureUses = token?.kind === "ingredient"
      ? actor.activeRecipes.reduce((sum, recipe) => sum + (recipe.instanceId === target.recipe.instanceId ? 0 : recipe.slots.filter((slot) => !slot.filled && canTokenFillSlot(token, slot)).length), 0)
      : 0;
    return [
      `This concentrates progress on the sweet that is now ${remainingAfter} ${plural(remainingAfter, "step", "steps")} from completion instead of spreading the turn across two unfinished plans. That shortens the path to freeing a recipe slot.`,
      otherFutureUses > 0
        ? "The same ingredient type still has another future use, so keeping the other recipe branch open matters more than chasing a different visible placement now."
        : "The placement removes a narrow requirement while leaving storage and flexible ingredients available for the harder remaining slots.",
    ];
  }

  if (candidate.kind === "take" && token?.kind === "helper") {
    return ["The current board has enough open capacity to exploit the full helper window. Waiting risks a thinner market and fewer legal placements before the helper can create the same tempo."];
  }
  if (candidate.kind === "take" && token?.kind === "ingredient" && actor) {
    const futureSlots = actor.activeRecipes.reduce((sum, recipe) => sum + recipe.slots.filter((slot) => !slot.filled && canTokenFillSlot(token, slot)).length, 0);
    return [futureSlots > 1
      ? `This stays live across ${futureSlots} future placements and can still feed the exchange. It has more branching value and less risk of becoming dead storage than the other draws.`
      : "This keeps a direct recipe route alive while remaining convertible later. The alternatives narrow the next turn or consume storage without a reliable landing spot."];
  }

  return ["This keeps the widest set of useful follow-ups open while reducing the risk of dead storage, a broken heart sequence, or an accelerated opponent completion."];
}

function learningActor(game: GameSnapshot): PlayerState | null {
  if (game.phase === "openingDraft" && game.setupDraft) return game.players[game.setupDraft.playerIndex] ?? null;
  if (game.phase === "making" || game.phase === "party") return activePlayer(game);
  return null;
}

function openingRecipes(game: GameSnapshot, candidate: LegalActionCandidate): RecipeCard[] {
  return (candidate.openingRecipeIds ?? [])
    .map((instanceId) => game.setupDraft?.choices.find((recipe) => recipe.instanceId === instanceId))
    .filter((recipe): recipe is RecipeCard => Boolean(recipe));
}

function openingPairLinks(left: RecipeCard, right: RecipeCard) {
  return canonicalHeartColors(left)[1] === canonicalHeartColors(right)[0]
    || canonicalHeartColors(right)[1] === canonicalHeartColors(left)[0];
}

function openSlotCount(recipe: RecipeCard) {
  let count = 0;
  for (const slot of recipe.slots) {
    if (!slot.filled) {
      count += 1;
    }
  }
  return count;
}

function plural(count: number, singular: string, pluralForm: string) {
  return count === 1 ? singular : pluralForm;
}

function evaluateFeatures(
  game: GameSnapshot,
  candidate: LegalActionCandidate,
  profile: AiPolicyProfile,
  context: EvaluationContext,
  target: ReturnType<typeof placementTarget>,
): EvaluationFeatures {
  if (candidate.kind === "opening") return openingFeatures(game, candidate, profile);
  if (candidate.kind === "guest") return guestFeatures(game, candidate, profile);

  const actor = context.actor;
  const token = tokenForCandidate(game, candidate);
  const ownTarget = target?.owner.uid === actor.uid;
  const openSlots = target ? cachedValue(context.openSlotCounts, target.recipe.instanceId, () => openSlotCount(target.recipe)) : 0;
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
      : -target.recipe.points * 1.28
    : target && ownTarget && openSlots === 2 && game.gameMode === "extended"
      ? target.recipe.points * 0.08
      : 0;
  const heartValue = completes && target && ownTarget
    ? configuredHeartValue(game, target.owner, target.recipe, profile.heartReasoning)
    : 0;
  const recipeEfficiency = target ? target.recipe.points / Math.max(2, target.recipe.slots.length) : 0;
  const ingredientDemand = token?.kind === "ingredient"
    ? cachedValue(
        context.ingredientDemand,
        `${token.type}:${profile.demandReasoning}`,
        () => publicIngredientDemand(game, actor, token.type, profile.demandReasoning),
      )
    : 0;
  const reserveFlexibility = reserveValue(game, actor, candidate, token, profile.reserveReasoning);
  const helperTempo = candidate.helper
    ? cachedValue(
        context.helperValues,
        `${candidate.helper}:${profile.helperReasoning}`,
        () => helperValue(game, actor, candidate.helper!, profile.helperReasoning),
      )
    : 0;
  const opponentGift = target && !ownTarget ? Math.max(0, recipeEfficiency) : 0;
  const opponentCompletion = target && !ownTarget && completes ? target.recipe.points : 0;
  const denialValue = target && !ownTarget ? denialPlacementValue(actor, target.owner, target.recipe, red) : 0;
  const wildCost = token?.kind === "ingredient" && token.type === "wild"
    ? wildOpportunityCost(game, actor, target?.recipe)
    : 0;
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

function weightedScore(features: EvaluationFeatures, weights: FeatureWeights) {
  return features.reduce((total, value, index) => total + value * weights[index], 0);
}

function autoresearchChampionScore(
  game: GameSnapshot,
  candidate: LegalActionCandidate,
  features: EvaluationFeatures,
  profile: AiPolicyProfile,
  context: EvaluationContext,
  target: ReturnType<typeof placementTarget>,
) {
  const layer = profile.researchChampionLayer;
  if (layer <= 0) return 0;

  const targetWeights = championTargetWeights(game, candidate, context, target);
  return features.reduce(
    (total, value, index) => total + value * (targetWeights[index] - profile.featureWeights[index]) * layer,
    0,
  );
}

function championTargetWeights(game: GameSnapshot, candidate: LegalActionCandidate, context: EvaluationContext, target: ReturnType<typeof placementTarget>): FeatureWeights {
  const targetWeights = [...CHAMPION_WEIGHTS] as number[];
  const actor = context.actor;

  if (target && target.owner.uid !== actor.uid) {
    if (game.players.length === 2) {
      const ownPlacementAvailable = context.ownPlacementAvailable ??= context.candidates.some((entry) => {
        const entryTarget = placementTarget(game, entry);
        return Boolean(entryTarget && entryTarget.owner.uid === actor.uid);
      });
      targetWeights[7] = -(ownPlacementAvailable ? 3.55 : 1.55);
    } else if (game.gameMode === "extended" && game.players.length >= 4) {
      targetWeights[7] = isCrowdedLeaderTwoSlotGift(game, candidate, target) ? -1.12 : -0.84;
    }
  }

  if (game.gameMode === "extended" && game.players.length >= 4) {
    targetWeights[6] = 1.18;
  }
  if (game.gameMode === "extended" && game.players.length === 4) {
    targetWeights[9] = candidate.kind === "take-place"
      ? 0.52
      : candidate.kind === "place"
        ? 0.66
        : 0.62;
  }

  return targetWeights as unknown as FeatureWeights;
}

function isCrowdedLeaderTwoSlotGift(game: GameSnapshot, candidate: LegalActionCandidate, target: ReturnType<typeof placementTarget>) {
  if (candidate.kind !== "place" || game.gameMode !== "extended" || game.players.length < 4) return false;
  const actor = activePlayer(game);
  if (!target || target.owner.uid === actor.uid || isRedRequirement(target.recipe, target.slotType)) return false;
  const openSlots = openSlotCount(target.recipe);
  const lead = target.owner.score - actor.score;
  const turnDistance = (target.owner.seat - game.currentPlayerIndex + game.players.length) % game.players.length;
  return openSlots === 2 && lead >= 6 && turnDistance === 1;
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
  return total + Math.max(0, normalized[4]) * Math.max(0, normalized[5]) * 0.03;
}

function openingFeatures(
  game: GameSnapshot,
  candidate: LegalActionCandidate,
  profile: AiPolicyProfile,
): EvaluationFeatures {
  const chosen = openingRecipes(game, candidate);
  if (chosen.length !== 2) return zeroFeatures(20);

  const [left, right] = chosen;
  const slots = [...left.slots, ...right.slots];
  const points = left.points + right.points;
  const efficiency = points / Math.max(1, slots.length);
  const demand = new Map<IngredientType, number>();
  for (const slot of slots) demand.set(slot.type, (demand.get(slot.type) ?? 0) + 1);
  const concentration = [...demand.values()].reduce((sum, count) => sum + Math.max(0, count - 2), 0);
  const linked = openingPairLinks(left, right);
  const variety = left.color === right.color ? 0 : 1;
  const colorCohesion = left.color === right.color ? 0.24 : 0;
  const heart = profile.heartReasoning === "none" ? 0 : (linked ? 2.8 : 0) + colorCohesion;
  return [0, points, heart, efficiency, variety, -concentration - slots.length * 0.35, 0, 0, 0, 0, 0, 0];
}

function guestFeatures(
  game: GameSnapshot,
  candidate: LegalActionCandidate,
  profile: AiPolicyProfile,
): EvaluationFeatures {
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
  if (profile.guestReasoning === "none") return zeroFeatures(own);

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
  if (profile.guestReasoning === "basic") {
    const nextSeat = game.partyQueue[game.partyCursor + 1];
    const nextPlayer = nextSeat === undefined ? undefined : game.players[nextSeat];
    const nextDenial = nextPlayer && nextPlayer.uid !== actor.uid ? scoreGuestForPlayer(nextPlayer, guest) * 0.12 : 0;
    return [own + choiceMargin * 0.15, 0, 0, 0, 0, 0, 0, 0, 0, nextDenial, 0, 0];
  }
  const futurePickerValue = game.partyQueue
    .slice(game.partyCursor + 1)
    .reduce((sum, seatIndex, distance) => {
      const futurePlayer = game.players[seatIndex];
      if (!futurePlayer || futurePlayer.uid === actor.uid) return sum;
      return sum + scoreGuestForPlayer(futurePlayer, guest) * (0.18 / (distance + 1));
    }, 0);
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

function configuredHeartValue(
  game: GameSnapshot,
  player: PlayerState,
  recipe: RecipeCard,
  reasoning: HeartReasoning,
) {
  if (reasoning === "none") return 0;
  const immediate = heartLinkValue(player, recipe);
  if (reasoning === "current") return immediate;
  const future = futureHeartLinkValue(player, recipe);
  return immediate
    + (game.gameMode === "extended" ? future : 0)
    + (game.gameMode === "classic" ? future * 0.54 : 0);
}

function publicIngredientDemand(
  game: GameSnapshot,
  actor: PlayerState,
  tokenType: IngredientType,
  reasoning: ReasoningLevel,
) {
  if (reasoning === "none") return 0;
  if (tokenType === "wild") return reasoning === "full" ? 2.2 : 1;
  const ownOpen = actor.activeRecipes.reduce(
    (sum, recipe) => sum + recipe.slots.filter((slot) => !slot.filled && slot.type === tokenType).length,
    0,
  );
  if (reasoning === "basic") return ownOpen > 0 ? 1 : -0.2;
  const ownStored = actor.reserve.filter((token) => token.type === tokenType || token.type === "wild").length;
  const opponentCritical = game.players
    .filter((player) => player.uid !== actor.uid)
    .reduce((sum, player) => sum + player.activeRecipes.filter((recipe) => {
      const open = recipe.slots.filter((slot) => !slot.filled);
      return open.length === 1 && open[0].type === tokenType;
    }).length, 0);
  return Math.max(-0.8, ownOpen * 0.74 - ownStored * 0.48 + opponentCritical * 0.2);
}

function reserveValue(
  game: GameSnapshot,
  actor: PlayerState,
  candidate: LegalActionCandidate,
  token: Token | undefined,
  reasoning: ReasoningLevel,
) {
  if (reasoning === "none") return 0;
  const limit = storageLimitForGame(game);
  const free = limit - actor.reserve.length;
  if (reasoning === "basic") {
    if (candidate.kind === "store") return free > 1 ? 0.6 : -0.4;
    if (candidate.kind === "convert") return 1.2;
    if (candidate.kind === "stage" || candidate.kind === "take-stage") {
      const visibleConvertible = new Set(
        [...actor.reserve, ...game.turnHand, ...(token?.kind === "ingredient" ? [token] : [])]
          .filter((entry) => entry.type !== "wild")
          .map((entry) => entry.id),
      ).size;
      if (visibleConvertible < 3) return -8;
      return 1 + game.conversionTokenIds.length * 1.2;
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
    const demand = ingredient ? publicIngredientDemand(game, actor, ingredient.type, "full") : 0;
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

function helperValue(
  game: GameSnapshot,
  actor: PlayerState,
  helper: HelperType,
  reasoning: ReasoningLevel,
) {
  if (reasoning === "none") return 0;
  const openOwnSlots = actor.activeRecipes.reduce(
    (sum, recipe) => sum + openSlotCount(recipe),
    0,
  );
  if (reasoning === "basic") {
    if (helper === "dedede") return openOwnSlots > 0 ? 2 : 0.4;
    if (helper === "meta") return 1.5;
    if (helper === "bandana") return 1.8;
    return 1 + game.market.filter((token) => token.kind === "ingredient").length * 0.2;
  }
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
  const extraDraws = Math.min(3, Math.max(0, visibleIngredientOptions - Math.max(0, remainingDraws - 1)));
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
  if (helper === "meta") {
    return (redOpponentSlots > 0 ? 2.35 : 0.7) + earlierMetaPlacements + extraDrawValue + giftCapacity;
  }
  const wildsAdded = game.gameMode === "classic" ? 2 : Math.min(2, Math.max(0, storageLimitForGame(game) - actor.reserve.length));
  const usefulWilds = Math.min(wildsAdded, openOwnSlots);
  return 1.6 + Math.min(1.4, actor.reserve.length * 0.2) + wildsAdded * 0.55 + usefulWilds * 0.35;
}

function visibleOwnPlacementCapacity(game: GameSnapshot, actor: PlayerState, extraIngredient?: IngredientToken) {
  const openSlots = actor.activeRecipes.flatMap((recipe) => recipe.slots.filter((slot) => !slot.filled));
  const visibleIngredients = [...game.market, ...game.turnHand, ...actor.reserve]
    .filter((token): token is IngredientToken => token.kind === "ingredient" && !game.conversionTokenIds.includes(token.id));
  if (extraIngredient) visibleIngredients.push(extraIngredient);
  const matchedSlots = new Map<string, number>();
  let capacity = 0;
  const augment = (slotIndex: number, seen: Set<string>): boolean => {
    const slot = openSlots[slotIndex];
    if (!slot) return false;
    for (const token of visibleIngredients) {
      if (seen.has(token.id) || !canTokenFillSlot(token, slot)) continue;
      seen.add(token.id);
      const previousSlot = matchedSlots.get(token.id);
      if (previousSlot === undefined || augment(previousSlot, seen)) {
        matchedSlots.set(token.id, slotIndex);
        return true;
      }
    }
    return false;
  };
  for (let slotIndex = 0; slotIndex < openSlots.length; slotIndex += 1) {
    if (augment(slotIndex, new Set<string>())) capacity += 1;
  }
  return capacity;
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

function denialPlacementValue(actor: PlayerState, opponent: PlayerState, recipe: RecipeCard, red: boolean) {
  const lead = opponent.score - actor.score;
  const leaderWeight = lead > 0 ? 1 + Math.min(1, lead / 12) : 0.7;
  const remaining = openSlotCount(recipe);
  const safeDistance = remaining > 1 ? 1 : -1.2;
  return (red ? 1.1 : 0.55) * leaderWeight + safeDistance;
}

function wildOpportunityCost(game: GameSnapshot, actor: PlayerState, targetRecipe: RecipeCard | undefined) {
  if (!targetRecipe) return 1.3;
  const open = targetRecipe.slots.filter((slot) => !slot.filled);
  const marketMatches = game.market.filter(
    (token): token is IngredientToken => token.kind === "ingredient"
      && token.type !== "wild"
      && open.some((slot) => slot.type === token.type),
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

function suppressImmediateRecycling(
  game: GameSnapshot,
  candidates: readonly LegalActionCandidate[],
): readonly LegalActionCandidate[] {
  const latest = game.log[0];
  const previous = game.log[1];
  if (latest?.title !== "Returned" || previous?.title !== "Collected") return candidates;
  const filtered = candidates.filter((candidate) => {
    if (candidate.kind !== "take" && candidate.kind !== "take-stage") return true;
    const token = tokenForCandidate(game, candidate);
    if (!token || token.kind !== "ingredient") return true;
    const label = INGREDIENTS[token.type].label;
    return !latest.body.includes(label) || !previous.body.includes(label);
  });
  return filtered.length > 0 ? filtered : candidates;
}

function emergencyTurnExit(game: GameSnapshot): GameAction | null {
  if (canEndMakingTurn(game)) return { type: "endTurn" };
  if (canPassBlockedTurn(game)) return { type: "passBlockedTurn" };
  return null;
}

function zeroFeatures(immediatePoints: number): EvaluationFeatures {
  return [immediatePoints, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
}

function stablePublicJitter(game: GameSnapshot, candidateId: string, context: EvaluationContext) {
  const seed = context.jitterSeed ??= publicAiJitterSeed(game);
  return (hashText(candidateId, seed) / 0xffffffff - 0.5) * 0.0002;
}

function stableValue(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableValue).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, entry]) => `${JSON.stringify(key)}:${stableValue(entry)}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}
