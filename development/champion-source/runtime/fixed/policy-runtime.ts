import type { GameAction, GameSnapshot } from "../../../web/src/game/types.js";
import { actingSeat, legacyPublicGame, legacyOwnedObservation, observeGame, type PublicObservation } from "./public-game.js";
import type { Policy } from "./types.js";
import { framework } from "./framework-config.js";

export type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };
export type PublicSeat = { seat: number; uid: string };
export type PublicEvent = { actorUid: string; action: GameAction | { type: "openingSelection" }; before: PublicObservation; after: PublicObservation };
export type DecisionContext = { memory: JsonValue; history: readonly PublicEvent[]; simulationBudget: number; controlledSeat?: PublicSeat };
export type CandidateModule = {
  chooseCandidateAction?: (game: GameSnapshot) => GameAction | null;
  chooseCandidateDecision?: (observation: PublicObservation, context: DecisionContext) => GameAction | null;
  createCandidateMemory?: (identity?: PublicSeat) => JsonValue;
  observeCandidateEvent?: (memory: JsonValue, event: PublicEvent, identity?: PublicSeat) => JsonValue;
  explainCandidateDecision?: (game: GameSnapshot, action: GameAction | null) => unknown;
};

export function modulePolicy(module: CandidateModule, id: string, label: string, fixedRating?: number): Policy {
  if (!module.chooseCandidateAction && !module.chooseCandidateDecision) throw new Error("Policy module requires a decision export.");
  if (!module.chooseCandidateDecision) return { id, label, fixedRating, choose: module.chooseCandidateAction!, explain: module.explainCandidateDecision };
  const create = (identity?: PublicSeat): Policy => {
    const validateMemory = (value: JsonValue) => {
      const encoded = JSON.stringify(value);
      if (encoded === undefined || new TextEncoder().encode(encoded).byteLength > framework.planning.maximumMemoryBytes) throw new Error("Candidate memory exceeds the public session budget.");
      return value;
    };
    let memory: JsonValue = validateMemory(structuredClone(module.createCandidateMemory?.(identity) ?? null));
    let events: PublicEvent[] = [];
    const chooseObservation = (observation: PublicObservation) => {
        const historySnapshot = events.slice();
        let historyCopy: PublicEvent[] | undefined;
        return module.chooseCandidateDecision
          ? module.chooseCandidateDecision(observation, { memory: structuredClone(memory), get history() { return historyCopy ??= structuredClone(historySnapshot); }, simulationBudget: framework.planning.maximumTransitionsPerDecision, controlledSeat: identity ? { ...identity } : undefined })
          : module.chooseCandidateAction!(legacyPublicGame(observation));
    };
    return {
      id, label, fixedRating, createSession: create,
      choose(game) { return chooseObservation(observeGame(game)); },
      chooseObservation,
      observe(event) {
        if (module.observeCandidateEvent) memory = module.observeCandidateEvent(structuredClone(memory), structuredClone(event), identity ? { ...identity } : undefined);
        validateMemory(memory);
        events.push(structuredClone(event));
        if (events.length > 16) events.shift();
      },
      fork() {
        // Copy memory exactly, including observations older than bounded history.
        const copy = create(identity) as Policy & { restore: (value: JsonValue, history: PublicEvent[]) => void };
        copy.restore(memory, events);
        return copy;
      },
      ...{ restore(value: JsonValue, history: PublicEvent[]) { memory = structuredClone(value); events = structuredClone(history); } },
      ...(module.explainCandidateDecision ? { explain: module.explainCandidateDecision } : {}),
    };
  };
  return create();
}

export function newSession(policy: Policy, history: readonly PublicEvent[] = [], identity?: PublicSeat): Policy {
  const session = policy.createSession?.(identity) ?? { ...policy };
  for (const event of history) session.observe?.(structuredClone(event));
  return session;
}

export function publicEvent(before: GameSnapshot, action: GameAction, after: GameSnapshot, actorUid = before.players[actingSeat(before)].uid): PublicEvent {
  const previous = observeGame(before);
  const following = observeGame(after);
  // Shared history contains communal observations. A seat's private unconfirmed
  // draft is visible only during its own decision, never through another seat's
  // before/after event. Confirmed recipes are already visible on player boards.
  for (const observation of [previous, following]) if (observation.setupDraft) {
    observation.setupDraft.choices = []; observation.setupDraft.selectedIds = [];
  }
  const visibleAction = action.type === "toggleOpeningChoice" ? { type: "openingSelection" as const } : structuredClone(action);
  return { actorUid, action: visibleAction, before: previous, after: following };
}

export function broadcastEvent(policies: Iterable<Policy>, event: PublicEvent) {
  for (const policy of policies) policy.observe?.(structuredClone(event));
}

// Each decision owns its public view. Legacy modules retain their canonical
// placeholder adapter and contextual modules receive only whitelisted fields.
export function choosePolicyAction(policy: Policy, game: GameSnapshot): GameAction | null {
  const observation = observeGame(game);
  return policy.chooseObservation ? policy.chooseObservation(observation) : policy.choose(legacyOwnedObservation(observation));
}

// Replay fixtures already contain canonical public placeholders. Keep legacy
// copies exact while routing contextual policies through a fresh public view.
export function choosePublicPolicyAction(policy: Policy, game: GameSnapshot): GameAction | null {
  return policy.chooseObservation ? policy.chooseObservation(observeGame(game)) : policy.choose(structuredClone(game));
}
