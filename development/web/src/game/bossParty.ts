import type { GameSnapshot, PlayerState } from "./types";

// A Rush uses the same scenery and the same stage IDs but has its own
// endurance rules. Never infer the win condition from the opponent's name.
export function isBossParty(game?: GameSnapshot | null) {
  return !!game?.campaign?.partyBoss && !game.campaign.rush;
}

export function bossPartyResult(game: GameSnapshot) {
  if (game.phase !== "finished") return null;
  const gap = scoreMargin(game.players, p => p.score);
  return gap > 0 ? "win" : gap < 0 ? "loss" : "draw";
}

export function scoreMargin(players: PlayerState[], points: (p: PlayerState) => number) {
  return points(players[0]) - Math.max(...players.slice(1).map(points));
}

// Keep the opening deal and the Classic empty-deck ending. A few more
// replacements give each seat time to link sweets and see a full attack cycle.
export function bossDeckSize(id: string) {
  return id === "keep" ? 10 : id === "peak" ? 15 : 12;
}
