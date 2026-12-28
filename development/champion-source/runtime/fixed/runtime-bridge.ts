import { aiPolicyJournal } from "../../../web/src/game/aiPolicyEvents.js";
import { applyGameActionInPlace } from "../../../web/src/game/logic.js";
import type { GameSnapshot } from "../../../web/src/game/types.js";
import { actingSeat, legacyPublicGame, observeGame } from "./public-game.js";
import { choosePolicyAction, choosePublicPolicyAction, modulePolicy, newSession, publicEvent, type CandidateModule } from "./policy-runtime.js";
import type { Policy } from "./types.js";

// The engine owns routing identity and exact transition replay. Candidate code
// receives the same public event sequence used in research, including events
// before the lazy production module first loads.
export function createProductionPolicy(module: CandidateModule, id: string) {
  const base = modulePolicy(module, id, id);
  const sessions = new Map<string, Policy>();
  return (game: GameSnapshot) => {
    if (!module.chooseCandidateDecision) return choosePolicyAction(base, game);
    const journal = aiPolicyJournal(game);
    const key = journal.generation + "/" + game.players[actingSeat(game)].uid;
    let session = sessions.get(key);
    if (!session || !journal.observers.has(id + "/" + key)) {
      session = newSession(base, [], { seat: actingSeat(game), uid: game.players[actingSeat(game)].uid });
      if (journal.initial) {
        const room = structuredClone(journal.initial);
        for (const transition of journal.actions) {
          const before = structuredClone(room.game!);
          if (!applyGameActionInPlace(room, transition.actorUid, transition.action, transition.now)) throw new Error("Public policy history replay failed.");
          session.observe?.(publicEvent(before, transition.action, room.game!, transition.actorUid));
        }
      }
      sessions.set(key, session);
      const target = session;
      journal.observers.set(id + "/" + key, (before, action, after, actorUid) => target.observe?.(publicEvent(before, action, after, actorUid)));
      while (sessions.size > 64) sessions.delete(sessions.keys().next().value!);
    }
    return choosePolicyAction(session, game);
  };
}

export function createProductionPortfolio(members: Array<{ id: string; module: CandidateModule }>) {
  if (members.length === 0) throw new Error("Production portfolio requires a qualified policy.");
  const policies = members.map((member) => createProductionPolicy(member.module, member.id));
  const selected = new Map<string, number>();
  return (game: GameSnapshot) => {
    const observation = observeGame(game);
    const key = aiPolicyJournal(game).generation + "/" + game.players[actingSeat(game)].uid;
    let index = selected.get(key);
    if (index === undefined) {
      let hash = 2166136261;
      const actor = observation.players[actingSeat(observation)];
      const publicKey = JSON.stringify({ seat: actor.seat, recipes: actor.activeRecipes.map((recipe) => recipe.id),
        choices: observation.setupDraft?.choices.map((recipe) => recipe.id), market: observation.market.map((token) => token.kind === "ingredient" ? token.type : token.helper) });
      for (const char of publicKey) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
      index = (hash >>> 0) % policies.length;
      selected.set(key, index);
      while (selected.size > 64) selected.delete(selected.keys().next().value!);
    }
    return policies[index](game);
  };
}
