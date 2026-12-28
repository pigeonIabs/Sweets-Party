import type { GameSnapshot } from "./types";

// Track physical chips, including ones already committed to a sweet. Moving a
// chip out of a hand, across boards or back from a recipe preserves its ID.
function issued(game: GameSnapshot) {
  const ids = new Set<string>();
  for (const area of [game.market, game.campaign?.crown?.buried, game.campaign?.voidMagic?.spell?.sealed]) {
    for (const token of area ?? []) if (token.kind === "ingredient" && token.type === "wild") ids.add(token.id);
  }
  for (const token of game.turnHand) if (token.type === "wild") ids.add(token.id);
  for (const player of game.players) {
    for (const token of player.reserve) if (token.type === "wild") ids.add(token.id);
    for (const recipe of player.activeRecipes) {
      for (const slot of recipe.slots) if (slot.filled?.usedWild) ids.add(slot.filled.tokenId);
    }
  }
  return ids;
}

// The pouch is bottomless. A handoff begins when a new token appears,
// even on a move that spent a different drop or rewarded several seats.
export function newDrops(before: GameSnapshot, after: GameSnapshot): string[] {
  if (before === after || before.initialSeed !== after.initialSeed || before.gameMode !== after.gameMode
      || before.phase !== "making" || after.phase !== "making") return [];
  const previous = issued(before);
  return [...issued(after)].filter(id => !previous.has(id));
}
