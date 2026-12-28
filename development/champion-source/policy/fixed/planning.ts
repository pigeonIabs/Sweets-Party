import { applyGameActionInPlace } from "../../../web/src/game/logic.js";
import { generateLegalActionCandidates } from "../../../web/src/game/legalActions.js";
import type { GameAction, GameSnapshot, RoomState } from "../../../web/src/game/types.js";
import { actingSeat, advanceWorld, legacyPublicGame, observeGame, samplePublicWorld, type PublicObservation } from "./public-game.js";
import { choosePolicyAction, choosePublicPolicyAction, broadcastEvent, newSession, publicEvent, type PublicEvent } from "./policy-runtime.js";
import type { Policy } from "./types.js";

export class SimulationBudget {
  used = 0;
  constructor(readonly maximum: number) {
    if (!Number.isInteger(maximum) || maximum < 1 || maximum > 10_000_000) throw new Error("Simulation budget must be a bounded positive integer.");
  }
  spend() { if (this.used >= this.maximum) return false; this.used += 1; return true; }
}

export type Intention = {
  id: string;
  applicable(observation: PublicObservation): boolean;
  complete(observation: PublicObservation): boolean;
  progress(observation: PublicObservation): number;
  next(observation: PublicObservation): GameAction | null;
  maximumSteps: number;
};
export type IntentionMemory = { id: string; steps: number; bestProgress: number; stalledSteps: number };
export function continueIntention(intention: Intention, observation: PublicObservation, memory?: IntentionMemory) {
  if (!intention.applicable(observation) || intention.complete(observation)) return null;
  const progress = intention.progress(observation);
  const prior = memory?.id === intention.id ? memory : { id: intention.id, steps: 0, bestProgress: -Infinity, stalledSteps: 0 };
  const nextMemory = { id: intention.id, steps: prior.steps + 1, bestProgress: Math.max(prior.bestProgress, progress),
    stalledSteps: progress > prior.bestProgress ? 0 : prior.stalledSteps + 1 };
  if (nextMemory.steps > intention.maximumSteps || nextMemory.stalledSteps > 2) return null;
  const action = intention.next(observation);
  const legal = generateLegalActionCandidates(legacyPublicGame(observation));
  if (!action || !legal.some((choice) => JSON.stringify(choice.action) === JSON.stringify(action))) return null;
  return { action, memory: nextMemory };
}

export type Continuation = {
  outcome: number | null;
  firstPlace: number | null;
  decisions: number;
  terminal: boolean;
  reason: "finished" | "budget" | "cycle" | "illegal" | "execution";
};
export function continueWorld(input: {
  room: RoomState; firstAction: GameAction; policies: Map<number, Policy>; subjectUid: string;
  budget: SimulationBudget; maximumDecisions: number;
}): Continuation {
  let room = structuredClone(input.room);
  let action: GameAction | null = input.firstAction;
  let decisions = 0;
  const visits = new Map<string, number>();
  while (room.game && room.game.phase !== "finished" && decisions < input.maximumDecisions) {
    if (!input.budget.spend()) return { outcome: null, firstPlace: null, decisions, terminal: false, reason: "budget" };
    const game = room.game;
    const key = progressKey(game);
    const count = (visits.get(key) ?? 0) + 1;
    visits.set(key, count);
    if (count >= 3) return { outcome: null, firstPlace: null, decisions, terminal: false, reason: "cycle" };
    try {
      if (decisions > 0) action = (() => { const policy = input.policies.get(actingSeat(game)); return policy ? choosePolicyAction(policy, game) : null; })();
      const legal = generateLegalActionCandidates(game);
      if (!action || !legal.some((choice) => JSON.stringify(choice.action) === JSON.stringify(action))) {
        return { outcome: null, firstPlace: null, decisions, terminal: false, reason: "illegal" };
      }
      const observed = [...input.policies.values()].some(policy => policy.observe);
      const before = observed ? structuredClone(game) : null;
      const actorUid = game.players[actingSeat(game)].uid;
      if (!applyGameActionInPlace(room, actorUid, action, room.version + 1)) throw new Error("Simulation rejected action");
      if (before) broadcastEvent(input.policies.values(), publicEvent(before, action, room.game!, actorUid));
      decisions += 1;
    } catch {
      return { outcome: null, firstPlace: null, decisions, terminal: false, reason: "execution" };
    }
  }
  if (!room.game || room.game.phase !== "finished") return { outcome: null, firstPlace: null, decisions, terminal: false, reason: "budget" };
  const actor = room.game.players.find((player) => player.uid === input.subjectUid)!;
  const rivals = room.game.players.filter((player) => player.uid !== input.subjectUid);
  const maximum = Math.max(...room.game.players.map((player) => player.score));
  return { terminal: true, reason: "finished", decisions,
    outcome: rivals.reduce((sum, rival) => sum + (actor.score > rival.score ? 1 : actor.score === rival.score ? 0.5 : 0), 0) / Math.max(1, rivals.length),
    firstPlace: actor.score === maximum ? 1 / room.game.players.filter((player) => player.score === maximum).length : 0 };
}

// Logs and identity counters change during reversible loops, so cycle detection
// uses only strategic state. This is distinct from an evidence fingerprint.
export function progressKey(game: GameSnapshot) {
  return JSON.stringify({ phase: game.phase, seat: actingSeat(game), draws: game.drawActionsTaken,
    market: game.market.map((token) => token.kind === "ingredient" ? token.type : token.helper).sort(),
    hand: game.turnHand.map((token) => [token.type, token.bonusHelper]).sort(),
    conversion: game.conversionTokenIds.slice().sort(), wild: game.wildStock,
    recipes: game.recipeDeck.length, guests: game.guestDeck.length, party: game.partyCursor,
    opening: game.setupDraft?.selectedIds, helper: game.helperEffect,
    players: game.players.map((player) => ({ score: player.score, reserve: player.reserve.map((token) => token.type).sort(),
      active: player.activeRecipes.map((recipe) => [recipe.id, recipe.slots.map((slot) => slot.filled?.type ?? null)]),
      completed: player.completedRecipes.map((recipe) => recipe.id), guests: player.guests.map((guest) => guest.id) })) });
}

export type ActionEstimate = {
  action: GameAction; mean: number; lower: number; upper: number; standardError: number | null;
  completed: number; samples: number; failures: Record<string, number>; firstPlace: number | null;
  outcomes: Array<number | null>;
  firstPlaceLower: number; firstPlaceUpper: number; firstPlaceOutcomes: Array<number | null>;
};
export function estimateActions(input: {
  observation: PublicObservation; actions: GameAction[]; seed: number; samples: number;
  maximumDecisions: number; continuations: Array<Map<number, Policy>>; history?: readonly PublicEvent[];
}): ActionEstimate[] {
  if (!Number.isInteger(input.samples) || input.samples < 1 || input.samples > 256 || input.continuations.length === 0) throw new Error("Counterfactual sampling requires 1 through 256 samples and a continuation ensemble.");
  const subjectUid = input.observation.players[actingSeat(input.observation)].uid;
  return input.actions.map((action) => {
    const trials: Continuation[] = [];
    for (let sample = 0; sample < input.samples; sample += 1) {
      const world = samplePublicWorld(input.observation, (input.seed + Math.imul(sample + 1, 0x9e3779b1)) >>> 0);
      const source = input.continuations[sample % input.continuations.length];
      const sessions = new Map([...source].map(([seat, policy]) => [seat, newSession(policy, input.history, { seat, uid: input.observation.players[seat].uid })]));
      trials.push(continueWorld({ room: world, firstAction: action, policies: sessions, subjectUid,
        budget: new SimulationBudget(input.maximumDecisions), maximumDecisions: input.maximumDecisions }));
    }
    const outcomes = trials.map((trial) => trial.outcome);
    const finished = outcomes.filter((value): value is number => value !== null);
    const sum = finished.reduce((total, value) => total + value, 0);
    const mean = finished.length ? sum / finished.length : 0.5;
    const variance = finished.length > 1 ? finished.reduce((total, value) => total + (value - mean) ** 2, 0) / (finished.length - 1) : null;
    // Hoeffding interval over bounded outcomes, with unfinished trials treated
    // as unknown [0,1]. Truncation can never manufacture a confident winner.
    const radius = Math.sqrt(Math.log(40) / (2 * trials.length));
    const firstPlaceOutcomes = trials.map(trial => trial.firstPlace);
    const firstPlaceSum = firstPlaceOutcomes.reduce<number>((total, value) => total + (value ?? 0), 0);
    const firstPlaceCompleted = firstPlaceOutcomes.filter(value => value !== null).length;
    const failures: Record<string, number> = {};
    for (const trial of trials) if (!trial.terminal) failures[trial.reason] = (failures[trial.reason] ?? 0) + 1;
    return { action, mean, lower: Math.max(0, sum / trials.length - radius),
      upper: Math.min(1, (sum + trials.length - finished.length) / trials.length + radius),
      standardError: variance === null ? null : Math.sqrt(variance / finished.length), completed: finished.length,
      samples: trials.length, failures, firstPlace: firstPlaceCompleted ? firstPlaceSum / firstPlaceCompleted : null, outcomes,
      firstPlaceLower: Math.max(0, firstPlaceSum / trials.length - radius),
      firstPlaceUpper: Math.min(1, (firstPlaceSum + trials.length - firstPlaceCompleted) / trials.length + radius), firstPlaceOutcomes };
  });
}

export function opponentTendencies(events: readonly PublicEvent[], uid: string) {
  const turns = events.filter((event) => event.actorUid === uid);
  const gifts = turns.filter((event) => "playerUid" in event.action && event.action.playerUid !== uid).length;
  const stores = turns.filter((event) => event.action.type === "storeHandToken").length;
  return { observations: turns.length, giftProbability: (gifts + 1) / (turns.length + 2), storeProbability: (stores + 1) / (turns.length + 2) };
}

export function boundedPlan(input: {
  observation: PublicObservation;
  budget: SimulationBudget;
  evaluate(observation: PublicObservation): number;
  opponent(observation: PublicObservation): GameAction | null;
  rank?(observation: PublicObservation, actions: GameAction[]): GameAction[];
  depth?: number;
  width?: number;
  samples?: number;
}): { action: GameAction | null; transitions: number; alternatives: Array<{ action: GameAction; value: number; visits: number }> } {
  const initial = generateLegalActionCandidates(legacyPublicGame(input.observation)).map((choice) => choice.action);
  const actions = input.rank?.(input.observation, initial) ?? initial;
  const roots = actions.slice(0, Math.max(1, Math.min(32, input.width ?? 8)));
  const subject = input.observation.players[actingSeat(input.observation)].uid;
  const depth = Math.max(1, Math.min(32, input.depth ?? 6));
  const samples = Math.max(1, Math.min(32, input.samples ?? 4));
  // Sampling depends only on a public semantic digest and sample index.
  let digest = 2166136261;
  for (const char of JSON.stringify(input.observation)) digest = Math.imul(digest ^ char.charCodeAt(0), 16777619);
  const alternatives = roots.map((action) => ({ action, value: 0, visits: 0 }));
  // Round-robin root allocation prevents early roots consuming every rollout.
  for (let sample = 0; sample < samples; sample += 1) for (const alternative of alternatives) {
    const sliceEnd = Math.min(input.budget.maximum, input.budget.used + Math.max(1, Math.floor(input.budget.maximum / Math.max(1, roots.length * samples))));
    const spend = () => input.budget.used < sliceEnd && input.budget.spend();
    if (!spend()) break;
    let room = advanceWorld(samplePublicWorld(input.observation, (digest + sample * 1000003) >>> 0), alternative.action);
    const seen = new Set<string>();
    for (let step = 1; step < depth && room.game?.phase !== "finished"; step += 1) {
      const key = progressKey(room.game!);
      if (seen.has(key)) break;
      seen.add(key);
      const observation = observeGame(room.game!);
      const legal = generateLegalActionCandidates(legacyPublicGame(observation)).map((choice) => choice.action);
      if (legal.length === 0) break;
      let chosen: GameAction | null;
      if (observation.players[actingSeat(observation)].uid !== subject) chosen = input.opponent(observation);
      else {
        const ordered = input.rank?.(observation, legal) ?? legal;
        let best: { action: GameAction; score: number } | undefined;
        for (const action of ordered.slice(0, input.width ?? 8)) {
          if (!spend()) break;
          const score = input.evaluate(observeGame(advanceWorld(room, action).game!));
          if (!Number.isFinite(score)) throw new Error("Planner evaluation must be finite.");
          if (!best || score > best.score) best = { action, score };
        }
        chosen = best?.action ?? null;
      }
      if (!chosen || !legal.some((action) => JSON.stringify(action) === JSON.stringify(chosen)) || !spend()) break;
      room = advanceWorld(room, chosen);
    }
    const value = input.evaluate(observeGame(room.game!));
    if (!Number.isFinite(value)) throw new Error("Planner evaluation must be finite.");
    alternative.value += value; alternative.visits += 1;
  }
  for (const alternative of alternatives) if (alternative.visits) alternative.value /= alternative.visits;
  const ranked = alternatives.filter((alternative) => alternative.visits).sort((left, right) => right.value - left.value);
  return { action: ranked[0]?.action ?? initial[0] ?? null, transitions: input.budget.used, alternatives };
}
