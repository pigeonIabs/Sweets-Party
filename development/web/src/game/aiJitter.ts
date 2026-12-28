import { hashText } from "./random";
import type { GameSnapshot } from "./types";

// Continue the same FNV hash with each candidate ID after hashing the shared
// public position once. The trailing separator is part of the original key.
export function publicAiJitterSeed(game: GameSnapshot): number {
  return hashText([
    game.phase,
    game.gameMode,
    game.currentPlayerIndex,
    game.drawActionsTaken,
    game.players.map(player => `${player.score}.${player.reserve.length}.${player.completedRecipes.length}`).join("|"),
    game.market.map(token => token.kind === "ingredient" ? token.type : token.helper).join("."),
  ].join("/") + "/");
}
