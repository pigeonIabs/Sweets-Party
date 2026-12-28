import type { GameAction, IngredientToken, LegalPlacementTarget, PlayerState, RecipeCard, RoomState, TokenSource } from "./types";
import { RoomLogicError } from "./errors";
import { canTokenFillSlot } from "./placements";

export type IngredientSelection = { source: TokenSource | "market"; tokenId: string; actorUid: string; turnStartedAt: number; target?: LegalPlacementTarget | null };
export type SelectionAction = { type: "selectToken"; source: TokenSource | "market"; tokenId: string | null; toggle?: boolean; target?: LegalPlacementTarget | null };
export type RecipeOrderAction = { type: "arrangeRecipes"; playerUid: string; recipeIds: string[] };

// Slots stay independent of the order used by the rules and AI. A null slot
// matters when the deck runs out and only the right-hand sweet remains.
export function recipeDisplaySlots(player: PlayerState, order?: readonly (string | null)[]): [RecipeCard | null, RecipeCard | null] {
  const [first, second] = player.activeRecipes;
  if ((first && order?.[1] === first.instanceId) || (second && order?.[0] === second.instanceId)) {
    return [second ?? null, first];
  }
  return [first ?? null, second ?? null];
}

export function refillRecipeSlots(before: PlayerState, after: PlayerState, order?: readonly (string | null)[]) {
  const slots = recipeDisplaySlots(before, order);
  const dealt = after.activeRecipes.find(card => !slots.some(slot => slot?.instanceId === card.instanceId));
  return slots.map(slot => {
    if (!slot) return null;
    return after.activeRecipes.some(card => card.instanceId === slot.instanceId) ? slot.instanceId : dealt?.instanceId ?? null;
  });
}

export function arrangeRoomRecipes(room: RoomState, actorUid: string, action: RecipeOrderAction, now: number): RoomState {
  const player = room.game?.players.find(player => player.uid === action.playerUid);
  const recipes = player?.activeRecipes.slice(0, 2) ?? [];
  if (!player || player.uid !== actorUid || !Array.isArray(action.recipeIds) || action.recipeIds.length !== recipes.length || new Set(action.recipeIds).size !== action.recipeIds.length || action.recipeIds.some(id => !recipes.some(recipe => recipe.instanceId === id))) {
    throw new RoomLogicError("Arrange the sweets on your own board.");
  }
  return { ...room, recipeOrders: { ...room.recipeOrders, [player.uid]: action.recipeIds }, version: room.version + 1, updatedAt: now };
}

export function selectedRoomIngredient(room: RoomState): { source: IngredientSelection["source"]; token: IngredientToken } | null {
  const game = room.game, selection = room.selection;
  if (!game || game.phase !== "making" || !selection) return null;
  const actor = game.players[game.currentPlayerIndex];
  if (actor.uid !== selection.actorUid || game.turnStartedAt !== selection.turnStartedAt) return null;
  const tokens = selection.source === "market" ? game.market : selection.source === "hand" ? game.turnHand : actor.reserve;
  const token = tokens.find(token => token.id === selection.tokenId && token.kind === "ingredient");
  return token?.kind === "ingredient" && !game.conversionTokenIds.includes(token.id) ? { source: selection.source, token } : null;
}

export function selectRoomIngredient(room: RoomState, actorUid: string, action: SelectionAction, now: number): RoomState {
  if (!["market", "hand", "reserve"].includes(action.source) || (action.tokenId !== null && typeof action.tokenId !== "string")) throw new RoomLogicError("Choose a valid ingredient selection.");
  const game = room.game;
  if (!game || game.phase !== "making" || game.players[game.currentPlayerIndex].uid !== actorUid || !room.members.some(member => member.uid === actorUid)) {
    throw new RoomLogicError("Ingredient selection belongs to the current player.");
  }
  if (action.source === "reserve" && action.tokenId && game.gameMode === "classic" && game.turnHand.length) throw new RoomLogicError("Place or store the current ingredient first.");
  const current = selectedRoomIngredient(room);
  const clear = action.tokenId === null || (action.toggle !== false && current?.source === action.source && current.token.id === action.tokenId);
  const next: RoomState = { ...room, selection: clear ? null : { source: action.source, tokenId: action.tokenId!, actorUid, turnStartedAt: game.turnStartedAt } };
  if (!clear && !selectedRoomIngredient(next)) throw new RoomLogicError("Choose an available ingredient.");
  const target = action.target, token = selectedRoomIngredient(next)?.token;
  const slot = target && game.players.find(player => player.uid === target.playerUid)
    ?.activeRecipes.find(recipe => recipe.instanceId === target.recipeId)?.slots.find(slot => slot.slotId === target.slotId);
  if (next.selection && target && token && slot && !slot.filled && canTokenFillSlot(token, slot)) {
    next.selection.target = { playerUid: target.playerUid, recipeId: target.recipeId, slotId: target.slotId };
  }
  return { ...next, version: room.version + 1, updatedAt: now };
}

export function explicitGameAction(action: GameAction, selected: { source: TokenSource; token: IngredientToken } | null): GameAction {
  if (!selected) return action;
  const { source, token } = selected;
  if (action.type === "placeSelected") return { ...action, type: "placeToken", source, tokenId: token.id };
  if (action.type === "returnSelected") return { type: "returnToken", source, tokenId: token.id };
  if (action.type === "storeSelected" && source === "hand") return { type: "storeHandToken", tokenId: token.id };
  if (action.type === "keepSelectedInStorage") return { ...action, tokenId: token.id };
  return action;
}

export function newerRoom(current: RoomState | null, incoming: RoomState | null): RoomState | null {
  return current && incoming && current.code === incoming.code && current.createdAt === incoming.createdAt && current.version >= incoming.version ? current : incoming;
}
