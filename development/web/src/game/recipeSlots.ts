import { activePlayer, canTokenFillSlot } from "./logic";
import type { GameSnapshot, RecipeSlot, TokenSource } from "./types";

export type RecipeSlotGroup = {
  type: RecipeSlot["type"];
  slots: RecipeSlot[];
  openSlots: RecipeSlot[];
};

export function groupRecipeSlots(slots: readonly RecipeSlot[]): RecipeSlotGroup[] {
  const byType = new Map<RecipeSlot["type"], RecipeSlotGroup>();
  for (const slot of slots) {
    const group = byType.get(slot.type);
    if (group) {
      group.slots.push(slot);
      if (!slot.filled) {
        group.openSlots.push(slot);
      }
    } else {
      byType.set(slot.type, {
        type: slot.type,
        slots: [slot],
        openSlots: slot.filled ? [] : [slot],
      });
    }
  }
  return [...byType.values()];
}

export function findRecipeGroupDropSlot(
  game: GameSnapshot,
  source: TokenSource,
  tokenId: string,
  group: RecipeSlotGroup,
): RecipeSlot | null {
  const token = source === "hand"
    ? game.turnHand.find((entry) => entry.id === tokenId)
    : activePlayer(game).reserve.find((entry) => entry.id === tokenId);
  return token ? group.openSlots.find((slot) => canTokenFillSlot(token, slot)) ?? null : null;
}
