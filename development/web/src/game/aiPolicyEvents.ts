import type { GameAction, GameSnapshot, RoomState } from "./types";

type Observer = (before: GameSnapshot, action: GameAction, after: GameSnapshot, actorUid: string) => void;
export type AiPolicyJournal = {
  generation: number;
  initial: RoomState | null;
  actions: Array<{ actorUid: string; action: GameAction; now: number }>;
  observers: Map<string, Observer>;
};
const journals = new Map<string, AiPolicyJournal>();
let generation = 0;
function identity(game: GameSnapshot) { return game.initialSeed + "/" + game.gameMode + "/" + game.players.map((player) => player.uid).join("/"); }
export function resetAiPolicyJournal(game: GameSnapshot) {
  const journal: AiPolicyJournal = { generation: ++generation, initial: null, actions: [], observers: new Map() };
  journals.set(identity(game), journal);
  while (journals.size > 8) journals.delete(journals.keys().next().value!);
  return journal;
}
export function aiPolicyJournal(game: GameSnapshot): AiPolicyJournal {
  return journals.get(identity(game)) ?? resetAiPolicyJournal(game);
}
export function recordAiPolicyTransition(before: RoomState, action: GameAction, actorUid: string, after: RoomState, now: number) {
  if (!before.game || !after.game) return;
  const journal = aiPolicyJournal(before.game);
  if (!journal.initial) journal.initial = structuredClone(before);
  journal.actions.push({ actorUid, action: structuredClone(action), now });
  for (const [id, observer] of journal.observers) {
    try { observer(before.game, action, after.game, actorUid); }
    catch { journal.observers.delete(id); }
  }
}
