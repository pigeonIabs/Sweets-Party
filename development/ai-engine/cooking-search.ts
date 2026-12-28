import { scoreCandidateActions } from "../champion-source/policy/src/candidate";
import { publicScoringViewFactory } from "../champion-source/policy/src/candidate/completed-turn-search";
import { forcePublicProgressAction, publicProgressKey } from "../champion-source/policy/src/candidate/public-progress";
import { cloneSearchWorld, freezeSampledDecks } from "../champion-source/policy/src/candidate/search-world-clone";
import { samplePublicWorld, type PublicObservation } from "../champion-source/policy/fixed/public-game";
import type { LegalActionCandidate } from "../web/src/game/aiProtocol";
import { generateLegalActionCandidates } from "../web/src/game/legalActions";
import { applyGameActionInPlace } from "../web/src/game/logic";
import type { GameAction, GameSnapshot, RoomState } from "../web/src/game/types";
import { cookingPositionValue } from "./position-value";
import { publicSearchSeed } from "./public-random";
import type { PlannerTuning } from "./tuning";

type ScoringView = (game: GameSnapshot) => GameSnapshot;
type Line = { room: RoomState; complete: boolean; invalid: boolean; rejectedRoot: boolean; fork?: Fork };
type Fork = { room: RoomState; candidate: LegalActionCandidate; seen: Set<string>; stepsLeft: number };
type Result = { own: number; reply: number | null; replyComplete: boolean; rejected: boolean };

export function rankCookingActions(game: GameSnapshot, supplied = generateLegalActionCandidates(game)): LegalActionCandidate[] {
  const ranked = scoreCandidateActions(game, supplied).sort((left, right) => right.score - left.score);
  const byAction = new Map(supplied.map(candidate => [candidate.action, candidate]));
  return ranked.map(entry => byAction.get(entry.action)!);
}

export function chooseCookingAction(observation: PublicObservation, game: GameSnapshot, prior: readonly string[], budget: number,
  tuning: PlannerTuning, evaluate = cookingPositionValue): GameAction | null {
  const ordered = rankCookingActions(game);
  if (!ordered.length) return null;
  if (ordered.length === 1 || budget < 24) return ordered[0].action;

  const seat = observation.currentPlayerIndex;
  const actor = game.players[seat];
  const seen = new Set([...prior, publicProgressKey(game)]);
  const longTurn = game.drawAllowance - game.drawActionsTaken + game.turnHand.length + actor.reserve.length >= 8;
  const roots = selectRoots(game, ordered, longTurn ? tuning.longRoots : tuning.shortRoots);
  const samples = longTurn || budget < 144 ? 2 : 3;
  const perRoot = Math.min(28, Math.floor(budget / (roots.length * samples)));
  if (roots.length < 2 || perRoot < 6) return ordered[0].action;
  const ownQuota = Math.ceil(perRoot * (longTurn ? tuning.longOwnShare : tuning.shortOwnShare));
  const replyQuota = perRoot - ownQuota;
  const view = publicScoringViewFactory(observation);
  const seed = publicSearchSeed(observation);
  const outcomes: Result[][] = roots.map(() => []);

  for (let sample = 0; sample < samples; sample++) {
    let world: RoomState;
    try {
      world = samplePublicWorld(observation, (seed + Math.imul(sample + 1, 0x9e3779b1)) >>> 0);
    } catch {
      return ordered[0].action;
    }
    freezeSampledDecks(world);
    for (const [index, root] of roots.entries()) {
      let remaining = ownQuota;
      const spend = () => remaining-- > 0;
      const main = followTurn(cloneSearchWorld(world), seat, root, view, spend, ownQuota, seen, true);
      if (main.rejectedRoot) {
        outcomes[index].push({ own: -Infinity, reply: null, replyComplete: false, rejected: true });
        continue;
      }
      let best = main;
      let own = lineValue(main, seat, tuning, evaluate);
      if (main.fork && remaining > 0) {
        const { room, candidate, seen: branchSeen, stepsLeft } = main.fork;
        const alternative = followTurn(room, seat, candidate, view, spend, Math.min(remaining, stepsLeft), branchSeen, false);
        const alternativeValue = alternative.rejectedRoot ? -Infinity : lineValue(alternative, seat, tuning, evaluate);
        if (alternativeValue > own) { best = alternative; own = alternativeValue; }
      }
      let reply: number | null = null;
      let replyComplete = false;
      const next = best.room.game!;
      if (best.complete && next.phase !== "making") { reply = own; replyComplete = true; }
      if (best.complete && next.phase === "making" && replyQuota > 0) {
        let allowance = replyQuota;
        const response = followTurn(best.room, next.currentPlayerIndex, null, view, () => allowance-- > 0, replyQuota, new Set(), false);
        if (!response.invalid) reply = evaluate(response.room.game!, seat, tuning);
        replyComplete = response.complete;
      }
      outcomes[index].push({ own, reply, replyComplete, rejected: !Number.isFinite(own) });
    }
  }

  const resolved = outcomes.map((values, index) => ({ values, index })).filter(root => root.values.every(value => !value.rejected));
  if (!resolved.length) return forcePublicProgressAction(game, ordered.map(choice => choice.action), ordered) ?? ordered[0].action;
  const reference = resolved[0];
  const replyWeights = reference.values.map((_, sample) => {
    if (resolved.some(root => root.values[sample].reply === null)) return 0;
    return resolved.every(root => root.values[sample].replyComplete) ? tuning.replyWeight : tuning.partialReplyWeight;
  });
  let best = reference.index;
  let bestGain = tuning.switchThreshold;
  for (const root of resolved.slice(1)) {
    const paired = root.values.map((value, sample) => {
      const base = reference.values[sample];
      const ownGain = value.own - base.own;
      const weight = replyWeights[sample];
      return weight ? (1 - weight) * ownGain + weight * (value.reply! - base.reply!) : ownGain;
    });
    const mean = paired.reduce((sum, gain) => sum + gain, 0) / samples;
    const deviation = Math.sqrt(paired.reduce((sum, gain) => sum + (gain - mean) ** 2, 0) / samples);
    const gain = mean - tuning.uncertaintyPenalty * deviation;
    if (gain > bestGain) { best = root.index; bestGain = gain; }
  }
  return roots[best].action;
}

function lineValue(line: Line, seat: number, tuning: PlannerTuning, evaluate: typeof cookingPositionValue): number {
  return line.invalid ? -Infinity : evaluate(line.room.game!, seat, tuning) - (line.complete ? 0 : 1.1);
}

function selectRoots(game: GameSnapshot, ordered: LegalActionCandidate[], width: number): LegalActionCandidate[] {
  const roots = [ordered[0]];
  const effects = new Set([actionEffect(game, ordered[0])]);
  const families = new Set([actionFamily(ordered[0])]);
  const add = (candidate: LegalActionCandidate | undefined) => {
    if (!candidate || roots.length >= width) return;
    const key = actionEffect(game, candidate);
    if (effects.has(key)) return;
    roots.push(candidate);
    effects.add(key);
    families.add(actionFamily(candidate));
  };
  add(ordered.find(isStop));
  add(ordered.find(candidate => candidate.helper));
  for (const candidate of ordered) {
    if (!families.has(actionFamily(candidate))) add(candidate);
  }
  for (const candidate of ordered) add(candidate);
  return roots;
}

function isStop(candidate: LegalActionCandidate): boolean {
  return candidate.kind === "end" || candidate.kind === "pass";
}

function actionFamily(candidate: LegalActionCandidate): string {
  if (candidate.kind === "place" || candidate.kind === "take-place") {
    return candidate.targetRelativeSeat === 0 && "recipeId" in candidate.action ? "own/" + candidate.action.recipeId : "rival";
  }
  if (candidate.kind === "stage" || candidate.kind === "take-stage" || candidate.kind === "convert") return "exchange";
  return candidate.helper ?? candidate.kind;
}

function actionEffect(game: GameSnapshot, candidate: LegalActionCandidate): string {
  const action = candidate.action;
  const tokenId = "tokenId" in action ? action.tokenId : undefined;
  return [candidate.kind, candidate.source, candidate.tokenType, candidate.helper,
    "playerUid" in action ? action.playerUid : null, "recipeId" in action ? action.recipeId : null,
    candidate.slotType, tokenId ? game.pickedThisTurnTokenIds.includes(tokenId) : false].join("/");
}

function followTurn(room: RoomState, seat: number, first: LegalActionCandidate | null, view: ScoringView,
  spend: () => boolean, limit: number, visited: ReadonlySet<string>, allowFork: boolean): Line {
  const seen = new Set(visited);
  let fork: Fork | undefined;
  for (let step = 0; step < limit; step++) {
    const game = room.game!;
    if (game.phase !== "making" || game.currentPlayerIndex !== seat) break;
    if (!spend()) break;
    let choice = step === 0 ? first : null;
    if (!choice) {
      const publicGame = view(game);
      const legal = generateLegalActionCandidates(publicGame);
      const ranked = rankCookingActions(publicGame, legal);
      if (!ranked.length) break;
      const stop = ranked.find(isStop);
      const closing = limit - step <= 2;
      choice = (limit - step === 1 ? stop : undefined) ?? ranked[0];
      if (allowFork && !fork && !closing && step < 4) {
        const family = actionFamily(choice);
        const effect = actionEffect(game, choice);
        const alternative = ranked.slice(0, 6).find(candidate => actionFamily(candidate) !== family && actionEffect(game, candidate) !== effect);
        if (alternative) fork = { room: cloneSearchWorld(room), candidate: alternative, seen: new Set(seen), stepsLeft: limit - step };
      }
    }
    try {
      if (!applyGameActionInPlace(room, game.players[seat].uid, choice.action, room.version + 1)) {
        return { room, complete: false, invalid: true, rejectedRoot: step === 0 && first !== null, fork };
      }
    } catch {
      return { room, complete: false, invalid: true, rejectedRoot: step === 0 && first !== null, fork };
    }
    const after = room.game!;
    if (after.phase !== "making" || after.currentPlayerIndex !== seat) break;
    const key = publicProgressKey(after);
    if (seen.has(key)) return { room, complete: false, invalid: false, rejectedRoot: step === 0 && first !== null, fork };
    seen.add(key);
  }
  const after = room.game!;
  return { room, complete: after.phase !== "making" || after.currentPlayerIndex !== seat, invalid: false, rejectedRoot: false, fork };
}
