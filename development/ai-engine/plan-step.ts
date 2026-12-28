import type { LegalActionCandidate } from "../web/src/game/aiProtocol";
import type { GameAction, GameSnapshot, HelperType } from "../web/src/game/types";
import { ING_TO_IDX } from "./eval-model";
import type { PlannedStep } from "./fast-turn-solver";
import type { StarStep } from "./star-wasm";

export const HELPER_TO_IDX: Record<HelperType, number> = {
  kirby: 0,
  dedede: 1,
  meta: 2,
  bandana: 3,
};

// In the making phase all action fields are required primitive values. Compare
// them directly, independent of property order and without serializing the board.
export function isLegalCookingAction(legal: readonly LegalActionCandidate[], action: GameAction): boolean {
  const target: Record<string, unknown> = action;
  const keys = Object.keys(target);
  return legal.some(({ action: other }) => {
    if (other.type !== action.type) return false;
    const fields: Record<string, unknown> = other;
    return keys.length === Object.keys(fields).length && keys.every(key => fields[key] === target[key]);
  });
}

export function materializeStep(
  step: PlannedStep | StarStep,
  game: GameSnapshot,
  legal: readonly LegalActionCandidate[],
): GameAction | null {
  const actor = game.players[game.currentPlayerIndex];
  const findMkt = (t: number) => game.market.find(tok => tok.kind === "ingredient" && ING_TO_IDX[tok.type] === t)?.id;
  const findRes = (t: number, picked: boolean) =>
    actor.reserve.find(tok => !game.conversionTokenIds.includes(tok.id) && ING_TO_IDX[tok.type] === t &&
      game.pickedThisTurnTokenIds.includes(tok.id) === picked)?.id
    ?? actor.reserve.find(tok => !game.conversionTokenIds.includes(tok.id) && ING_TO_IDX[tok.type] === t)?.id;
  const findHand = (t: number) =>
    game.turnHand.find(tok => !game.conversionTokenIds.includes(tok.id) && ING_TO_IDX[tok.type] === t)?.id;

  let action: GameAction;
  switch (step.kind) {
    case "helper": {
      const tok = game.market.find(m => m.kind === "helper" && HELPER_TO_IDX[m.helper] === step.h);
      if (!tok) return null;
      action = { type: "takeMarketToken", tokenId: tok.id };
      break;
    }
    case "convert":
      action = { type: "convertReserve" };
      break;
    case "stageRes": {
      const tokenId = findRes(step.t, step.picked);
      if (!tokenId) return null;
      action = { type: "stageConversionToken", tokenId };
      break;
    }
    case "takeStage":
    case "take": {
      const tokenId = findMkt(step.t);
      if (!tokenId) return null;
      action = { type: step.kind === "take" ? "takeMarketToken" : "takeAndStageMarketToken", tokenId };
      break;
    }
    case "takePlace":
    case "placeRes":
    case "placeHand": {
      const tokenId = step.kind === "takePlace" ? findMkt(step.t)
        : step.kind === "placeRes" ? findRes(step.t, step.picked) : findHand(step.t);
      const player = game.players[step.seat];
      // TypeScript plans retain instance IDs. The Wasm engine uses recipe offsets.
      const rec = "recId" in step
        ? player?.activeRecipes.find(r => r.instanceId === step.recId)
        : player?.activeRecipes[step.recIdx];
      const st = "st" in step ? step.st : step.slotT;
      const slot = rec?.slots.find(sl => !sl.filled && ING_TO_IDX[sl.type] === st);
      if (!tokenId || !rec || !slot || ("recId" in step && !slot.slotId)) return null;
      const playerUid = player.uid, recipeId = rec.instanceId, slotId = slot.slotId;
      action = step.kind === "takePlace"
        ? { type: "takeAndPlaceMarketToken", tokenId, playerUid, recipeId, slotId }
        : { type: "placeToken", source: step.kind === "placeRes" ? "reserve" : "hand", tokenId, playerUid, recipeId, slotId };
      break;
    }
    case "storeHand":
    case "returnHand": {
      const tokenId = findHand(step.t);
      if (!tokenId) return null;
      action = step.kind === "storeHand"
        ? { type: "storeHandToken", tokenId }
        : { type: "returnToken", source: "hand", tokenId };
      break;
    }
    case "end":
      action = { type: "endTurn" };
      break;
    case "pass":
      action = { type: "passBlockedTurn" };
      break;
    default:
      return null;
  }
  return isLegalCookingAction(legal, action) ? action : null;
}
