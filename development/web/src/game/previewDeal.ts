import { RECIPE_LIBRARY } from "./data";
import { refillMarket } from "./logic";
import { CURRENT_DEAL_VERSION, freshSeed, shuffleWithSeed } from "./random";
import type { Token } from "./types";

// A display table gets its own draws without starting a room or advancing a saved game.
export function previewDeal(seed = freshSeed()) {
  const deck = shuffleWithSeed(RECIPE_LIBRARY, seed);
  const market: Token[] = [];
  refillMarket({ market, bag: [], rngSeed: deck.seed, nextId: 1, dealVersion: CURRENT_DEAL_VERSION });
  return { market, recipes: deck.value.slice(0, 4) };
}
