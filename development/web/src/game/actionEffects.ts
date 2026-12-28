import type { CardMovementEvent, GameAction, GameSnapshot } from "./types";

export type ActionEffects = {
  id: string;
  actorUid: string;
  action: GameAction;
  players: { uid: string; score: number; hearts: number; completed: number; guests: number }[];
  movement: CardMovementEvent | null;
};

export function actionEffects(before: GameSnapshot, after: GameSnapshot, actorUid: string, action: GameAction, id: string): ActionEffects {
  return {
    id, actorUid, action,
    players: after.players.flatMap(player => {
      const previous = before.players.find(entry => entry.uid === player.uid);
      if (!previous) return [];
      const change = { uid: player.uid, score: player.score - previous.score, hearts: player.hearts - previous.hearts,
        completed: player.completedRecipes.length - previous.completedRecipes.length, guests: player.guests.length - previous.guests.length };
      return change.score || change.hearts || change.completed || change.guests ? [change] : [];
    }),
    movement: after.lastCardMovement?.id !== before.lastCardMovement?.id ? after.lastCardMovement : null,
  };
}
