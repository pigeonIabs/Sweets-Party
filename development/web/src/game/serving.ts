import { canonicalHeartColors, isRedRequirement } from "./data";
import type { CompletedRecipe, GameSnapshot, RecipeCard, RecipeSlot } from "./types";

type Sweet = Pick<CompletedRecipe, "id" | "name" | "friends">;

// A Rush ends only on a knockout, even on an edited or restored deck.
export function shouldEndSweetsMaking(game: GameSnapshot): boolean {
  return !game.campaign?.rush && game.recipeDeck.length === 0 && game.players.some(player => player.activeRecipes.length === 0);
}

export function linksTo(left: Sweet | undefined, right: Sweet) {
  return !!left && canonicalHeartColors(left)[1] === canonicalHeartColors(right)[0];
}

// The order of service, not the order in which cards were selected or
// rearranged on the table, determines the invitation.
export function servingPair(cards: RecipeCard[]) {
  if (cards.length !== 2) return;
  const [a,b] = cards;
  const forward = linksTo(a,b), reverse = linksTo(b,a);
  if (!forward && !reverse) return;
  return { first: forward ? a : b, second: forward ? b : a, either: forward && reverse };
}

export function giftPoints(game: GameSnapshot, recipient: number, recipe: RecipeCard, slot: RecipeSlot, pickedThisTurn: boolean) {
  if (recipient === game.currentPlayerIndex) return 0;
  // The two guards in Rush share a side. In story they each play for their own score.
  if (game.campaign?.crown && !game.campaign.partyBoss && recipient > 0 && game.currentPlayerIndex > 0) return 0;
  return isRedRequirement(recipe, slot.type) || (pickedThisTurn && game.helperEffect.turnBonusHelper === "meta") ? 3 : 2;
}

export function printedPoints(cards: readonly Pick<CompletedRecipe, "points">[]) {
  return cards.reduce((total,card)=>total+card.points,0);
}
