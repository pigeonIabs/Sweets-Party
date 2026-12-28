import type { ActionEffects } from "./actionEffects";
import type { GameAction, GameSnapshot, HelperType, Token } from "./types";

// Persist the counters that cannot be recovered from the final player board
// alongside the game's own snapshot. The same counting rules apply in Free Play.
export type ServiceTally = {
  ingredientsTaken: number;
  helpersUsed: number;
  helperCounts: Record<HelperType, number>;
  ownPlacements: number;
  opponentPlacements: number;
  opponentPlacementPoints: number;
  completedProjections: number;
  conversions: number;
  universalDropsSpent: number;
  returnedIngredients: number;
  storedIngredients: number;
  unusedDraws: number;
};

export function emptyTally(): ServiceTally {
  return {
    ingredientsTaken: 0,
    helpersUsed: 0,
    helperCounts: { kirby: 0, dedede: 0, meta: 0, bandana: 0 },
    ownPlacements: 0,
    opponentPlacements: 0,
    opponentPlacementPoints: 0,
    completedProjections: 0,
    conversions: 0,
    universalDropsSpent: 0,
    returnedIngredients: 0,
    storedIngredients: 0,
    unusedDraws: 0,
  };
}

export function tallyAction(metrics: ServiceTally, game: GameSnapshot, action: GameAction, humanUid: string, effects: ActionEffects): ServiceTally {
  const token = actionToken(game, action);
  if (action.type === "takeMarketToken" || action.type === "takeAndPlaceMarketToken" || action.type === "takeAndStageMarketToken") {
    metrics.ingredientsTaken += token?.kind === "ingredient" ? 1 : 0;
    if (token?.kind === "helper") {
      metrics.helpersUsed += 1;
      metrics.helperCounts[token.helper] += 1;
      // Meta Knight can also upgrade gifts placed earlier in this turn.
      if (token.helper === "meta") {
        metrics.opponentPlacementPoints += effects.players.find(p => p.uid === humanUid)?.score ?? 0;
      }
    }
  }
  if (action.type === "placeToken" || action.type === "placeSelected" || action.type === "takeAndPlaceMarketToken") {
    const ownerUid = action.playerUid;
    if (ownerUid === humanUid) metrics.ownPlacements += 1;
    else {
      metrics.opponentPlacements += 1;
      metrics.opponentPlacementPoints += effects.players.find(player => player.uid === humanUid)?.score ?? 0;
    }
    metrics.completedProjections += effects.players.reduce((sum, player) => sum + player.completed, 0);
    if (token?.kind === "ingredient" && token.type === "wild") metrics.universalDropsSpent += 1;
  }
  if (action.type === "convertReserve") metrics.conversions += 1;
  if (action.type === "returnToken" || action.type === "returnSelected") metrics.returnedIngredients += 1;
  if (action.type === "storeHandToken" || action.type === "storeSelected" || action.type === "keepSelectedInStorage") metrics.storedIngredients += 1;
  if (action.type === "endTurn") metrics.unusedDraws += Math.max(0, game.drawAllowance - game.drawActionsTaken);
  return metrics;
}

export function actionToken(game: GameSnapshot, action: GameAction): Token | null {
  const tokenId = "tokenId" in action ? action.tokenId : game.selectedHandTokenId ?? game.selectedReserveTokenId;
  if (!tokenId) return null;
  return game.market.find((token) => token.id === tokenId)
    ?? game.turnHand.find((token) => token.id === tokenId)
    ?? game.players.flatMap((player) => player.reserve).find((token) => token.id === tokenId)
    ?? null;
}
