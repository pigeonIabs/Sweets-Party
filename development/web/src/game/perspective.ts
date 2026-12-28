import type { GameSnapshot, PlayerState } from "./types";

/**
 * Resolves the player whose view should stay anchored on screen.
 *
 * A valid preferred uid always wins. Falling back to the first occupied seat
 * keeps the result independent of turn ownership when a saved local uid is
 * absent or stale.
 */
export function resolvePerspectivePlayer(game: GameSnapshot, preferredUid?: string | null): PlayerState | null {
  const preferredPlayer = preferredUid ? game.players.find((player) => player.uid === preferredUid) : undefined;
  if (preferredPlayer) {
    return preferredPlayer;
  }

  return playersInSeatOrder(game.players)[0] ?? null;
}

/** Returns every other player clockwise from the perspective player's seat. */
export function listOpponentsInSeatOrder(game: GameSnapshot, perspectivePlayerUid: string): PlayerState[] {
  const seatedPlayers = playersInSeatOrder(game.players);
  const perspectiveIndex = seatedPlayers.findIndex((player) => player.uid === perspectivePlayerUid);

  if (perspectiveIndex < 0) {
    return seatedPlayers;
  }

  return [
    ...seatedPlayers.slice(perspectiveIndex + 1),
    ...seatedPlayers.slice(0, perspectiveIndex),
  ];
}

function playersInSeatOrder(players: readonly PlayerState[]): PlayerState[] {
  return [...players].sort((left, right) => left.seat - right.seat);
}
