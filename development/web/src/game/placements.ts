import type { GameSnapshot, IngredientToken, PlayerState, RecipeCard, RecipeSlot } from "./types";

export type PlacementTarget = { player: PlayerState; recipe: RecipeCard; slot: RecipeSlot };

export function canTokenFillSlot(token: Pick<IngredientToken, "type">, slot: Pick<IngredientToken, "type">): boolean {
  return token.type === "wild" || token.type === slot.type;
}

export function openPlacementTargets(game: GameSnapshot): PlacementTarget[] {
  const targets: PlacementTarget[] = [];
  for (const player of game.players) for (const recipe of player.activeRecipes) for (const slot of recipe.slots) {
    if (!slot.filled) targets.push({ player, recipe, slot });
  }
  return targets;
}

// Turn availability needs ingredient membership, not placement coordinates.
export function openIngredientTypes(game: GameSnapshot): Set<RecipeSlot["type"]> {
  const types = new Set<RecipeSlot["type"]>();
  for (const player of game.players) for (const recipe of player.activeRecipes) for (const slot of recipe.slots) {
    if (!slot.filled) types.add(slot.type);
  }
  return types;
}
