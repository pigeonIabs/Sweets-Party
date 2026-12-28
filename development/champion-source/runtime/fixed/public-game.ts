import { GUEST_LIBRARY, RECIPE_LIBRARY } from "../../../web/src/game/data.js";
import { applyGameActionInPlace, createLobbyRoom, SOLO_ROOM_SETTINGS } from "../../../web/src/game/logic.js";
import type { GameAction, GameSnapshot, RecipeCard, RecipeDefinition, RoomState } from "../../../web/src/game/types.js";

// New public fields require an explicit protocol review. Engine additions never
// become policy inputs just because they were added to GameSnapshot.
const PUBLIC_FIELDS = ["phase", "gameMode", "extendedStorageMode", "players", "market", "wildStock",
  "openGuests", "partyQueue", "partyCursor", "turnHand", "currentPlayerIndex", "drawAllowance",
  "drawActionsTaken", "pickedThisTurnTokenIds", "turnPlacements", "conversionTokenIds", "helperEffect",
  "usedHelpers", "log", "setupDraft", "lastCompleterIndex", "winner"] as const;
export type PublicObservation = Pick<GameSnapshot, typeof PUBLIC_FIELDS[number]> & {
  hiddenCounts: { recipes: number; guests: number; returnedRecipes: number; bag: number };
};

export function observeGame(game: GameSnapshot): PublicObservation {
  const selected = Object.fromEntries(PUBLIC_FIELDS.map((key) => [key, key === "players" || key === "setupDraft" || key === "log" ? undefined : structuredClone(game[key])])) as unknown as Omit<PublicObservation, "hiddenCounts">;
  selected.players = game.players.map((player) => ({
    uid: player.uid, seat: player.seat, controller: player.controller, displayName: "Player " + (player.seat + 1),
    score: player.score, reserve: structuredClone(player.reserve), activeRecipes: structuredClone(player.activeRecipes),
    completedRecipes: structuredClone(player.completedRecipes), guests: structuredClone(player.guests),
    guestQuota: player.guestQuota, hearts: player.hearts, guestScore: player.guestScore,
  }));
  selected.setupDraft = game.setupDraft ? {
    playerIndex: game.setupDraft.playerIndex, choices: structuredClone(game.setupDraft.choices), selectedIds: [...game.setupDraft.selectedIds],
  } : null;
  selected.log = game.log.map(({ title, body }) => ({ title, body }));
  return { ...selected, hiddenCounts: {
    recipes: game.recipeDeck.length, guests: game.guestDeck.length,
    returnedRecipes: game.setupReturnedRecipes.length, bag: game.bag.length,
  } };
}

export function legacyPublicGame(observation: PublicObservation): GameSnapshot {
  return legacyOwnedObservation(structuredClone(observation));
}

// The match runner already owns this detached observation. All policy-mutable
// objects stay isolated without cloning the entire public board a second time.
export function legacyOwnedObservation(observation: PublicObservation): GameSnapshot {
  const { hiddenCounts, ...publicFields } = observation;
  const placeholder: RecipeDefinition = { id: "public", name: "Public recipe", color: "pink", points: 0,
    primary: "sugar", requirements: {}, friends: ["g", "g"] };
  return { ...publicFields, rngSeed: 0, initialSeed: 0, nextId: 0, turnStartedAt: 0,
    selectedHandTokenId: null, selectedReserveTokenId: null, lastCardMovement: null,
    bag: Array.from({ length: hiddenCounts.bag }, (_, index) => ({ id: "public-bag-" + index, kind: "ingredient", type: "sugar" })),
    recipeDeck: Array.from({ length: hiddenCounts.recipes }, () => structuredClone(placeholder)),
    setupReturnedRecipes: Array.from({ length: hiddenCounts.returnedRecipes }, () => structuredClone(placeholder)),
    guestDeck: Array.from({ length: hiddenCounts.guests }, (_, index) => ({ id: "public-guest-" + index,
      instanceId: "public-guest-" + index, name: "Public guest", type: "color", color: "pink", points: 0 })),
  };
}

export function actingSeat(game: Pick<GameSnapshot, "phase" | "setupDraft" | "currentPlayerIndex">) {
  return game.phase === "openingDraft" && game.setupDraft ? game.setupDraft.playerIndex : game.currentPlayerIndex;
}

export function randomStream(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = Math.imul(state ^ state >>> 15, state | 1);
    value ^= value + Math.imul(value ^ value >>> 7, value | 61);
    return ((value ^ value >>> 14) >>> 0) / 4294967296;
  };
}

export function shuffled<T>(values: readonly T[], next: () => number): T[] {
  const result = structuredClone([...values]);
  for (let index = result.length - 1; index > 0; index -= 1) {
    const other = Math.floor(next() * (index + 1));
    [result[index], result[other]] = [result[other], result[index]];
  }
  return result;
}

// Determinization uses the public card libraries and visible removals. The
// engine's actual shuffled decks, seed and future RNG are never arguments.
export function samplePublicWorld(observation: PublicObservation, sampleSeed: number): RoomState {
  if (observation.hiddenCounts.bag !== 0) throw new Error("Public simulator requires the current refill-based ingredient rules.");
  const game = legacyPublicGame(observation);
  const next = randomStream(sampleSeed);
  const visibleRecipes = new Set(game.players.flatMap((player) => [
    ...player.activeRecipes.map((recipe) => recipe.id), ...player.completedRecipes.map((recipe) => recipe.id),
  ]).concat(game.setupDraft?.choices.map((recipe) => recipe.id) ?? []));
  const recipes = shuffled(RECIPE_LIBRARY.filter((recipe) => !visibleRecipes.has(recipe.id)), next);
  let identifier = 1_000_000;
  const instance = (definition: RecipeDefinition): RecipeCard => ({ ...structuredClone(definition),
    instanceId: "hypothetical-recipe-" + identifier++, slots: Object.entries(definition.requirements).flatMap(([type, count]) =>
      Array.from({ length: count ?? 0 }, () => ({ slotId: "hypothetical-slot-" + identifier++,
        type: type as RecipeCard["slots"][number]["type"], primary: type === definition.primary, filled: null }))),
  });
  if (game.setupDraft) {
    const current = game.setupDraft;
    current.playerDrafts = game.players.map((player, index) => {
      const confirmed = player.activeRecipes.length > 0;
      const choices = index === current.playerIndex ? current.choices : confirmed ? player.activeRecipes : recipes.splice(0, 3).map(instance);
      if (!confirmed && choices.length !== 3) throw new Error("Public draft belief exhausted the recipe library.");
      return { playerUid: player.uid, choices, selectedIds: index === current.playerIndex ? current.selectedIds : [], confirmed };
    });
  }
  const required = observation.hiddenCounts.recipes + observation.hiddenCounts.returnedRecipes;
  if (recipes.length < required) throw new Error("Public recipe counts exceed the available library.");
  game.recipeDeck = recipes.splice(0, observation.hiddenCounts.recipes);
  game.setupReturnedRecipes = recipes.splice(0, observation.hiddenCounts.returnedRecipes);
  const visibleGuests = [...game.openGuests, ...game.players.flatMap((player) => player.guests)];
  const copies = Math.max(1, Math.ceil((visibleGuests.length + observation.hiddenCounts.guests) / GUEST_LIBRARY.length));
  const guestPool = Array.from({ length: copies }, () => structuredClone(GUEST_LIBRARY)).flat();
  for (const guest of visibleGuests) {
    const index = guestPool.findIndex((value) => value.id === guest.id);
    if (index < 0) throw new Error("Public guest history exceeds the available library multiplicity.");
    guestPool.splice(index, 1);
  }
  const guests = shuffled(guestPool, next);
  if (guests.length < observation.hiddenCounts.guests) throw new Error("Public guest counts exceed the available library.");
  game.guestDeck = guests.slice(0, observation.hiddenCounts.guests).map((guest, index) => ({ ...guest, instanceId: "hypothetical-guest-" + index }));
  game.rngSeed = Math.floor(next() * 4294967296) >>> 0;
  game.initialSeed = 0;
  game.nextId = identifier;
  const room = createLobbyRoom("SIM", game.players[0].uid, "Simulation", 0, SOLO_ROOM_SETTINGS, game.gameMode);
  room.members = game.players.map((player) => ({ uid: player.uid, controller: player.controller,
    displayName: player.displayName, joinedAt: player.seat, isHost: player.seat === 0, presence: "active" }));
  room.game = game;
  room.status = game.phase === "finished" ? "finished" : "active";
  return room;
}

export function advanceWorld(room: RoomState, action: GameAction): RoomState {
  const result = structuredClone(room);
  if (!result.game) throw new Error("Simulation requires a game.");
  const actor = result.game.players[actingSeat(result.game)];
  if (!applyGameActionInPlace(result, actor.uid, action, result.version + 1)) throw new Error("Simulation rejected the proposed action.");
  return result;
}
