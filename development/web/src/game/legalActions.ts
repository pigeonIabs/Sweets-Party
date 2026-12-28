import {
  activePlayer,
  canEndMakingTurn,
  canPassBlockedTurn,
  canTakeMarketToken,
  canTokenFillSlot,
  hasAvailableMarketPick,
  storageLimitForGame,
} from "./logic";
import type { LegalActionCandidate } from "./aiProtocol";
import type { GameSnapshot, IngredientToken, TokenSource } from "./types";
import { openPlacementTargets, type PlacementTarget } from "./placements";

export function generateLegalActionCandidates(game: GameSnapshot): LegalActionCandidate[] {
  if (game.phase === "openingDraft") {
    return openingCandidates(game);
  }
  if (game.phase === "party") {
    return guestCandidates(game);
  }
  if (game.phase !== "making") {
    return [];
  }
  return makingCandidates(game);
}

function openingCandidates(game: GameSnapshot): LegalActionCandidate[] {
  const choices = game.setupDraft?.choices ?? [];
  const candidates: LegalActionCandidate[] = [];
  for (let left = 0; left < choices.length; left += 1) {
    for (let right = left + 1; right < choices.length; right += 1) {
      const cardIds = [choices[left].instanceId, choices[right].instanceId];
      candidates.push({
        id: `opening:${cardIds.join("+")}`,
        kind: "opening",
        action: { type: "autoChooseOpeningCards", cardIds },
        openingRecipeIds: cardIds,
      });
    }
  }
  return candidates;
}

function guestCandidates(game: GameSnapshot): LegalActionCandidate[] {
  const candidates = game.openGuests.map<LegalActionCandidate>((guest) => ({
    id: `guest:open:${guest.instanceId}`,
    kind: "guest",
    action: { type: "pickGuest", guestId: guest.instanceId },
    source: "open-guest",
    guestId: guest.id,
  }));
  if (game.guestDeck.length > 0) {
    candidates.push({
      id: "guest:deck:blind",
      kind: "guest",
      action: { type: "pickGuest", guestId: "blind" },
      source: "guest-deck",
    });
  }
  return candidates;
}

function makingCandidates(game: GameSnapshot): LegalActionCandidate[] {
  const candidates: LegalActionCandidate[] = [];
  const actor = activePlayer(game);
  const storageAvailable = actor.reserve.length < storageLimitForGame(game);
  const marketAvailable = hasAvailableMarketPick(game);
  const placementTargets = openPlacementTargets(game);

  if (marketAvailable) {
    for (const token of game.market) {
      if (token.kind === "helper") {
        if (canTakeMarketToken(game, token)) {
          candidates.push({
            id: `take:market:${token.id}`,
            kind: "take",
            action: { type: "takeMarketToken", tokenId: token.id },
            source: "market",
            helper: token.helper,
          });
        }
        continue;
      }

      // This token is already in the available market. Ingredients only need space.
      if (storageAvailable) {
        candidates.push(tokenCandidate(
          `take:market:${token.id}`,
          "take",
          { type: "takeMarketToken", tokenId: token.id },
          "market",
          token,
        ));
      }
      addPlacements(candidates, game, placementTargets, token, "market");
      if (game.gameMode === "extended" && token.type !== "wild" && game.conversionTokenIds.length < 3) {
        candidates.push(tokenCandidate(
          `take-stage:market:${token.id}`,
          "take-stage",
          { type: "takeAndStageMarketToken", tokenId: token.id },
          "market",
          token,
        ));
      }
    }
  }

  for (const token of game.turnHand) {
    const staged = game.conversionTokenIds.includes(token.id);
    if (!staged) {
      addPlacements(candidates, game, placementTargets, token, "hand");
      if (storageAvailable) {
        candidates.push(tokenCandidate(
          `store:hand:${token.id}`,
          "store",
          { type: "storeHandToken", tokenId: token.id },
          "hand",
          token,
        ));
      }
    } else if (storageAvailable) {
      candidates.push(tokenCandidate(
        `unstage:hand:${token.id}`,
        "unstage",
        { type: "unstageConversionToken", tokenId: token.id },
        "hand",
        token,
      ));
    }
    candidates.push(tokenCandidate(
      `return:hand:${token.id}`,
      "return",
      { type: "returnToken", source: "hand", tokenId: token.id },
      "hand",
      token,
    ));
  }

  if (!(game.gameMode === "classic" && game.turnHand.length > 0)) {
    for (const token of actor.reserve) {
      const staged = game.conversionTokenIds.includes(token.id);
      if (!staged) {
        addPlacements(candidates, game, placementTargets, token, "reserve");
        if (game.gameMode === "extended" && token.type !== "wild" && game.conversionTokenIds.length < 3) {
          candidates.push(tokenCandidate(
            `stage:reserve:${token.id}`,
            "stage",
            { type: "stageConversionToken", tokenId: token.id },
            "reserve",
            token,
          ));
        }
      } else {
        candidates.push(tokenCandidate(
          `unstage:reserve:${token.id}`,
          "unstage",
          { type: "unstageConversionToken", tokenId: token.id },
          "reserve",
          token,
        ));
      }
      if (game.pickedThisTurnTokenIds.includes(token.id)) {
        candidates.push(tokenCandidate(
          `return:reserve:${token.id}`,
          "return",
          { type: "returnToken", source: "reserve", tokenId: token.id },
          "reserve",
          token,
        ));
      }
    }
  }

  if ((game.gameMode === "classic" ? actor.reserve : game.conversionTokenIds).length === 3) {
    const ids = game.gameMode === "classic" ? actor.reserve.map(t => t.id) : game.conversionTokenIds;
    let remaining = actor.reserve.length;
    const valid = ids.every(id => {
      const stored = actor.reserve.find(t => t.id === id);
      if (stored) remaining--;
      const token = stored ?? game.turnHand.find(t => t.id === id);
      return token && token.type !== "wild";
    });
    if (valid && remaining < storageLimitForGame(game)) {
      candidates.push({ id: "convert:universal", kind: "convert", action: { type: "convertReserve" } });
    }
  }

  if (canEndMakingTurn(game)) {
    candidates.push({ id: "turn:end", kind: "end", action: { type: "endTurn" } });
  }
  if (canPassBlockedTurn(game)) {
    candidates.push({ id: "turn:pass", kind: "pass", action: { type: "passBlockedTurn" } });
  }
  return candidates;
}

function addPlacements(
  candidates: LegalActionCandidate[],
  game: GameSnapshot,
  targets: readonly PlacementTarget[],
  token: IngredientToken,
  source: TokenSource | "market",
) {
  // Reserve and hand callers have already excluded staged tokens.
  const market = source === "market";
  const kind = market ? "take-place" : "place";
  for (const { player, recipe, slot } of targets) {
    if (!canTokenFillSlot(token, slot)) continue;
    candidates.push({
      id: `${kind}:${source}:${token.id}:${player.uid}:${recipe.instanceId}:${slot.slotId}`,
      kind,
      action: market
        ? { type: "takeAndPlaceMarketToken", tokenId: token.id, playerUid: player.uid, recipeId: recipe.instanceId, slotId: slot.slotId }
        : { type: "placeToken", source, tokenId: token.id, playerUid: player.uid, recipeId: recipe.instanceId, slotId: slot.slotId },
      source,
      tokenType: token.type,
      targetRelativeSeat: relativeSeat(game, player.seat),
      recipeId: recipe.id,
      slotType: slot.type,
    });
  }
}

function tokenCandidate(
  id: string,
  kind: LegalActionCandidate["kind"],
  action: LegalActionCandidate["action"],
  source: LegalActionCandidate["source"],
  token: IngredientToken,
): LegalActionCandidate {
  return { id, kind, action, source, tokenType: token.type };
}

function relativeSeat(game: GameSnapshot, seat: number) {
  return (seat - game.currentPlayerIndex + game.players.length) % game.players.length;
}
