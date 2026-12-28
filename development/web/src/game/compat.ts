import { GUEST_LIBRARY, RECIPE_LIBRARY, canonicalHeartColors } from "./data";
import { normalizeAiDifficulty } from "./aiConfig";
import { dealGuestChoices } from "./guestDraft";
import { isVoidDuel, voidBattle } from "./voidBattle";
import {
  characterTokenLabel,
  defaultBoardColorForSeat,
  defaultCharacterForSeat,
  firstAvailableBoardColor,
  firstAvailableCharacterForAiSeat,
  isBoardColor,
  isCharacterTokenId,
  isHelperCharacter,
  whispyBoardColor,
} from "./customization";
import type {
  AiDifficulty,
  BoardColor,
  CharacterTokenId,
  CompletedRecipe,
  GameSnapshot,
  GuestCard,
  PlayerController,
  RecipeCard,
  RecipeDefinition,
  RoomSettings,
  RoomState,
} from "./types";

export const CURRENT_ROOM_SCHEMA_VERSION = 25;

const LEGACY_AI_UID_PREFIX = "ksp-test-seat-";
const LEGACY_MULTIPLAYER_TURN_DURATION_MS = 75_000;

const RECIPE_COMPAT_ALIASES: Array<[canonicalId: string, name: string, id?: string]> = [
  ["4", "Galbo's Passion Freeze"],
  ["6", "Frozen Hillside Strawberry Milk"],
  ["12", "Drawcia Dress Crepe"],
  ["30", "Dedede's Special Shortcake"],
  ["1", "Dream Fountain Drops", "dream-fountain-drops"],
  ["2", "Wispy Berry Tea", "wispy-berry-tea"],
  ["4", "Galbo Frozen", "galbo-frozen"],
  ["5", "Star Navel Squash", "star-navel-squash"],
  ["6", "Cotta Snow Strawberry Milk", "cotta-snow-strawberry-milk"],
  ["8", "Kirby's Fluffy Pancakes", "kirby-fluffy-pancakes"],
  ["9", "Citrus Wave", "citrus-wave"],
  ["11", "Choco Nut Star Ring", "choco-nut-star-ring"],
  ["18", "Warp Star Choco Manju", "warp-star-manju"],
  ["14", "Marshmallow Choco Milk", "marshmallow-choco-milk"],
  ["10", "Ululun Strawberry Daifuku", "ululun-daifuku"],
  ["16", "Star Block Jelly Gummies", "star-block-gummies"],
  ["13", "Dream Fountain Sparkling Cocktail", "sparkling-cocktail"],
  ["12", "Drocian Dress Crepe", "drocia-crepe"],
  ["31", "Pupupu Sherbet Deluxe", "pupupu-sherbet"],
  ["36", "Twinkle Peach Biscuit", "peach-biscuit"],
  ["28", "Chocola Bomb", "chocola-bomb"],
  ["35", "Strawberry Star Ring", "strawberry-star-ring"],
  ["32", "Maximum Tomato Cupcake", "maximum-tomato-cupcake"],
  ["29", "Dark Matter Choco Tart", "dark-matter-tart"],
  ["30", "King Dedede Special Shortcake", "dedede-shortcake"],
  ["26", "Star Drop Candy", "star-drop-candy"],
  ["19", "Dawn Custard Souffle", "dawn-souffle"],
  ["23", "Nut Noon Pretzel", "nut-noon-pretzel"],
  ["22", "Meta Knight Midnight Parfait", "meta-midnight-parfait"],
  ["27", "Wispy Jewel Berry Mousse", "wispy-berry-mousse"],
  ["21", "Kirby's Peachy Pudding"],
  ["17", "Waddle Dee's Food Stall Skewer"],
];

const RECIPE_ID_INDEX = buildLookup([
  ...RECIPE_LIBRARY.map((recipe) => ({ id: recipe.id, name: recipe.name })),
  ...RECIPE_COMPAT_ALIASES.map(([canonicalId, name, id]) => ({ id: id ?? canonicalId, name, canonicalId })),
]);
const GUEST_ID_INDEX = buildLookup([
  ...GUEST_LIBRARY.map((guest) => ({ id: guest.id, name: guest.name })),
  { id: "key-dee", name: "Wonky" },
  { id: "key-dee", name: "Wonkey" },
  { id: "lololo-lalala", name: "Lololo and Lalala" },
]);

export function normalizeCompatKey(value: string | null | undefined): string {
  return (value ?? "")
    .normalize("NFKD")
    .replace(/(?:['\u2019]|\u00e2\u20ac\u2122)/g, "")
    .replace(/&/g, " and ")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase();
}

export function canonicalRecipeId(recipe: { id?: string | null; name?: string | null } | null | undefined): string | null {
  return lookupCanonicalId(RECIPE_ID_INDEX, recipe);
}

export function canonicalGuestId(guest: { id?: string | null; name?: string | null } | null | undefined): string | null {
  return lookupCanonicalId(GUEST_ID_INDEX, guest);
}

export function migrateRoomState(room: RoomState): RoomState {
  let nextRoom = room;
  const needsInventoryReconciliation = typeof room.schemaVersion !== "number" || room.schemaVersion < 12;
  let changed = room.schemaVersion !== CURRENT_ROOM_SCHEMA_VERSION;

  const ensureMutableRoom = () => {
    if (nextRoom === room) {
      nextRoom = structuredClone(room) as RoomState;
    }
    return nextRoom;
  };

  if (changed) {
    ensureMutableRoom().schemaVersion = CURRENT_ROOM_SCHEMA_VERSION;
  }

  // Keep all issued chips. Only the obsolete finite pouch counter goes away.
  if (room.game && "wildStock" in room.game) {
    delete ensureMutableRoom().game!.wildStock;
    changed = true;
  }

  for (const key of ["phase", "memberUids"] as const) {
    if (key in room) {
      delete (ensureMutableRoom() as RoomState & { phase?: unknown; memberUids?: unknown })[key];
      changed = true;
    }
  }

  if (room.gameMode === undefined) {
    ensureMutableRoom().gameMode = room.game?.gameMode ?? "extended";
    changed = true;
  }

  const memberControllers = new Map<string, PlayerController>();
  const memberDifficulties = new Map<string, AiDifficulty>();
  const memberBoardColors = new Map<string, BoardColor>();
  const memberCharacters = new Map<string, CharacterTokenId>();
  const memberDisplayNames = new Map<string, string>();
  const usedBoardColors = new Set<BoardColor>();
  const usedAiCharacters = new Set<CharacterTokenId>();
  const usedAiNames = new Set<string>();
  for (let memberIndex = 0; memberIndex < room.members.length; memberIndex += 1) {
    const member = room.members[memberIndex];
    const controller = inferLegacyController(member.uid, member.controller);
    memberControllers.set(member.uid, controller);
    if (member.controller !== controller) {
      ensureMutableRoom().members[memberIndex].controller = controller;
      changed = true;
    }
    if (controller === "ai") {
      const difficulty = normalizeAiDifficulty(member.aiDifficulty);
      memberDifficulties.set(member.uid, difficulty);
      if (member.aiDifficulty !== difficulty) {
        ensureMutableRoom().members[memberIndex].aiDifficulty = difficulty;
        changed = true;
      }
    } else if (member.aiDifficulty !== undefined) {
      delete ensureMutableRoom().members[memberIndex].aiDifficulty;
      changed = true;
    }
    if ("aiPersonality" in member) {
      delete (ensureMutableRoom().members[memberIndex] as { aiPersonality?: unknown }).aiPersonality;
      changed = true;
    }

    let character = isCharacterTokenId(member.avatarCharacter)
      ? member.avatarCharacter
      : isCharacterTokenId(member.avatarHelper)
        ? member.avatarHelper
        : defaultCharacterForSeat(memberIndex);
    if (controller === "ai") {
      let displayName = member.cpuName || characterTokenLabel(character);
      let normalizedName = displayName.trim().toLocaleLowerCase();
      if (usedAiCharacters.has(character) || usedAiNames.has(normalizedName)) {
        character = firstAvailableCharacterForAiSeat(memberIndex, usedAiCharacters);
        displayName = characterTokenLabel(character);
        normalizedName = displayName.toLocaleLowerCase();
        if (member.cpuName) {
          delete ensureMutableRoom().members[memberIndex].cpuName;
          changed = true;
        }
      }
      usedAiCharacters.add(character);
      usedAiNames.add(normalizedName);
      memberDisplayNames.set(member.uid, displayName);
      if (member.displayName !== displayName) {
        ensureMutableRoom().members[memberIndex].displayName = displayName;
        changed = true;
      }
      if (member.avatarImage !== undefined) {
        delete ensureMutableRoom().members[memberIndex].avatarImage;
        changed = true;
      }
    } else {
      memberDisplayNames.set(member.uid, member.displayName);
    }
    memberCharacters.set(member.uid, character);
    if (member.avatarCharacter !== character) {
      ensureMutableRoom().members[memberIndex].avatarCharacter = character;
      changed = true;
    }
    if (isHelperCharacter(character)) {
      if (member.avatarHelper !== character) {
        ensureMutableRoom().members[memberIndex].avatarHelper = character;
        changed = true;
      }
    } else if (member.avatarHelper !== undefined) {
      delete ensureMutableRoom().members[memberIndex].avatarHelper;
      changed = true;
    }

    const boardColor = room.game?.campaign?.crown?.arena==="grove" && memberIndex===1
      ? whispyBoardColor(memberBoardColors.get(room.members[0].uid))
      : isBoardColor(member.boardColor) && !usedBoardColors.has(member.boardColor)
      ? member.boardColor
      : firstAvailableBoardColor(memberIndex, usedBoardColors);
    usedBoardColors.add(boardColor);
    memberBoardColors.set(member.uid, boardColor);
    if (member.boardColor !== boardColor) {
      ensureMutableRoom().members[memberIndex].boardColor = boardColor;
      changed = true;
    }
  }

  if (!isRoomSettings(room.settings)) {
    const hasAiSeat = [...memberControllers.values()].some((controller) => controller === "ai");
    ensureMutableRoom().settings = hasAiSeat
      ? {
          mode: "solo",
          turnDurationMs: null,
          extendedExtraRecipeCards: null,
          extendedStorageMode: "expanded",
        }
      : {
          mode: "multiplayer",
          turnDurationMs: LEGACY_MULTIPLAYER_TURN_DURATION_MS,
          extendedExtraRecipeCards: null,
          extendedStorageMode: "expanded",
        };
    changed = true;
  }

  if (room.settings.extendedExtraRecipeCards === undefined) {
    ensureMutableRoom().settings.extendedExtraRecipeCards = null;
    changed = true;
  }

  if (room.settings.extendedStorageMode === undefined) {
    ensureMutableRoom().settings.extendedStorageMode = "expanded";
    changed = true;
  }

  if ("freePlayModifier" in room.settings) {
    delete (ensureMutableRoom().settings as RoomSettings & { freePlayModifier?: unknown }).freePlayModifier;
    changed = true;
  }

  if (
    (room.schemaVersion ?? 0) < 16 &&
    room.settings.mode === "multiplayer" &&
    room.settings.turnDurationMs === LEGACY_MULTIPLAYER_TURN_DURATION_MS
  ) {
    ensureMutableRoom().settings.turnDurationMs = 135_000;
    changed = true;
  }

  if (!room.game) {
    return nextRoom;
  }

  if (room.game.gameMode === undefined) {
    ensureMutableRoom().game!.gameMode = "extended";
    changed = true;
  }

  if (room.game.extendedStorageMode === undefined) {
    ensureMutableRoom().game!.extendedStorageMode = room.game.gameMode === "classic"
      ? "classic"
      : room.settings.extendedStorageMode ?? "expanded";
    changed = true;
  }

  if (room.game.setupReturnedRecipes === undefined) {
    ensureMutableRoom().game!.setupReturnedRecipes = [];
    changed = true;
  }

  const legacyHand = room.game.activePool ?? [];
  const legacySelected = room.game.selected ?? null;
  const needsTurnHandMigration =
    room.game.turnHand === undefined ||
    room.game.selectedHandTokenId === undefined ||
    room.game.selectedReserveTokenId === undefined;

  if (needsTurnHandMigration) {
    const mutableGame = ensureMutableRoom().game!;
    mutableGame.turnHand = room.game.turnHand ?? [...legacyHand];
    mutableGame.selectedHandTokenId =
      room.game.selectedHandTokenId ?? (legacySelected?.source === "pool" ? legacySelected.tokenId : null);
    mutableGame.selectedReserveTokenId =
      room.game.selectedReserveTokenId ?? (legacySelected?.source === "reserve" ? legacySelected.tokenId : null);
    changed = true;
  }

  if (room.game.pickedThisTurnTokenIds === undefined) {
    ensureMutableRoom().game!.pickedThisTurnTokenIds = [];
    changed = true;
  }

  if (room.game.turnPlacements === undefined) {
    ensureMutableRoom().game!.turnPlacements = [];
    changed = true;
  }

  if (room.game.helperEffect.turnBonusHelper === undefined) {
    const usedBonusHelper = [...room.game.usedHelpers]
      .reverse()
      .find((token) => token.helper === "dedede" || token.helper === "meta");
    const turnBonusHelper =
      room.game.helperEffect.pendingBonusHelper ??
      (usedBonusHelper?.helper === "dedede" || usedBonusHelper?.helper === "meta" ? usedBonusHelper.helper : null);
    ensureMutableRoom().game!.helperEffect = {
      turnBonusHelper,
      notes: [...room.game.helperEffect.notes],
    };
    changed = true;
  }

  if (room.game.conversionTokenIds === undefined) {
    ensureMutableRoom().game!.conversionTokenIds = [];
    changed = true;
  }

  if (room.game.turnStartedAt === undefined) {
    ensureMutableRoom().game!.turnStartedAt = room.game.phase === "making" ? room.updatedAt : 0;
    changed = true;
  }

  if (room.game.lastCardMovement === undefined) {
    ensureMutableRoom().game!.lastCardMovement = null;
    changed = true;
  }

  if (room.game.initialSeed === undefined) {
    ensureMutableRoom().game!.initialSeed = room.game.rngSeed;
    changed = true;
  }

  if ("campaignScenario" in room.game) {
    delete (ensureMutableRoom().game! as GameSnapshot & { campaignScenario?: unknown }).campaignScenario;
    changed = true;
  }
  const tokens = [...room.game.market, ...room.game.bag, ...room.game.turnHand, ...room.game.players.flatMap(player => player.reserve)];
  if (tokens.some(token => "campaignWildcard" in token)) {
    const game = ensureMutableRoom().game!;
    for (const token of [...game.market, ...game.bag, ...game.turnHand, ...game.players.flatMap(player => player.reserve)]) {
      delete (token as { campaignWildcard?: unknown }).campaignWildcard;
    }
    changed = true;
  }

  if ("freePlayModifier" in room.game) {
    delete (ensureMutableRoom().game! as GameSnapshot & { freePlayModifier?: unknown }).freePlayModifier;
    changed = true;
  }

  for (let playerIndex = 0; playerIndex < room.game.players.length; playerIndex += 1) {
    const originalPlayer = room.game.players[playerIndex];
    const controller = memberControllers.get(originalPlayer.uid) ?? inferLegacyController(originalPlayer.uid, originalPlayer.controller);

    if (originalPlayer.controller !== controller) {
      ensureMutableRoom().game!.players[playerIndex].controller = controller;
      changed = true;
    }
    if (controller === "ai") {
      const difficulty = memberDifficulties.get(originalPlayer.uid) ?? normalizeAiDifficulty(originalPlayer.aiDifficulty);
      if (originalPlayer.aiDifficulty !== difficulty) {
        ensureMutableRoom().game!.players[playerIndex].aiDifficulty = difficulty;
        changed = true;
      }
    } else if (originalPlayer.aiDifficulty !== undefined) {
      delete ensureMutableRoom().game!.players[playerIndex].aiDifficulty;
      changed = true;
    }
    if ("aiPersonality" in originalPlayer) {
      delete (ensureMutableRoom().game!.players[playerIndex] as { aiPersonality?: unknown }).aiPersonality;
      changed = true;
    }

    const character = memberCharacters.get(originalPlayer.uid) ??
      (isCharacterTokenId(originalPlayer.avatarCharacter)
        ? originalPlayer.avatarCharacter
        :
        (isCharacterTokenId(originalPlayer.avatarHelper)
          ? originalPlayer.avatarHelper
          : defaultCharacterForSeat(playerIndex)));
    if (originalPlayer.avatarCharacter !== character) {
      ensureMutableRoom().game!.players[playerIndex].avatarCharacter = character;
      changed = true;
    }
    if (isHelperCharacter(character)) {
      if (originalPlayer.avatarHelper !== character) {
        ensureMutableRoom().game!.players[playerIndex].avatarHelper = character;
        changed = true;
      }
    } else if (originalPlayer.avatarHelper !== undefined) {
      delete ensureMutableRoom().game!.players[playerIndex].avatarHelper;
      changed = true;
    }
    // Keep the encounter title on the board without renaming the lobby seat.
    const displayName = isVoidDuel(room.game) && playerIndex === 1
      ? voidBattle(room.game)?.formName : room.game.campaign?.crown && playerIndex>0
        ? characterTokenLabel(character) : memberDisplayNames.get(originalPlayer.uid);
    if (controller === "ai" && displayName && originalPlayer.displayName !== displayName) {
      ensureMutableRoom().game!.players[playerIndex].displayName = displayName;
      changed = true;
    }
    if (controller === "ai" && originalPlayer.avatarImage !== undefined) {
      delete ensureMutableRoom().game!.players[playerIndex].avatarImage;
      changed = true;
    }

    const boardColor = memberBoardColors.get(originalPlayer.uid) ??
      (isBoardColor(originalPlayer.boardColor)
        ? originalPlayer.boardColor
        : defaultBoardColorForSeat(playerIndex));
    if (originalPlayer.boardColor !== boardColor) {
      ensureMutableRoom().game!.players[playerIndex].boardColor = boardColor;
      changed = true;
    }

    const originalActiveRecipes = Array.isArray(originalPlayer.activeRecipes) ? originalPlayer.activeRecipes : [];
    const migratedActiveRecipes = migrateRecipes(originalActiveRecipes);
    if (migratedActiveRecipes !== originalPlayer.activeRecipes) {
      ensureMutableRoom().game!.players[playerIndex].activeRecipes = migratedActiveRecipes;
      changed = true;
    }

    const originalCompletedRecipes = Array.isArray(originalPlayer.completedRecipes) ? originalPlayer.completedRecipes : [];
    const migratedCompletedRecipes = migrateCompletedRecipes(originalCompletedRecipes);
    if (migratedCompletedRecipes !== originalPlayer.completedRecipes) {
      ensureMutableRoom().game!.players[playerIndex].completedRecipes = migratedCompletedRecipes;
      changed = true;
    }

    const originalGuests = Array.isArray(originalPlayer.guests) ? originalPlayer.guests : [];
    const migratedGuests = migrateGuests(originalGuests);
    if (migratedGuests !== originalPlayer.guests) {
      ensureMutableRoom().game!.players[playerIndex].guests = migratedGuests;
      changed = true;
    }
  }

  const migratedRecipeDeck = migrateRecipeDefinitions(room.game.recipeDeck);
  if (migratedRecipeDeck !== room.game.recipeDeck) {
    ensureMutableRoom().game!.recipeDeck = migratedRecipeDeck;
    changed = true;
  }

  const migratedGuestDeck = migrateGuests(room.game.guestDeck);
  if (migratedGuestDeck !== room.game.guestDeck) {
    ensureMutableRoom().game!.guestDeck = migratedGuestDeck;
    changed = true;
  }

  const migratedOpenGuests = migrateGuests(room.game.openGuests);
  if (migratedOpenGuests !== room.game.openGuests) {
    ensureMutableRoom().game!.openGuests = migratedOpenGuests;
    changed = true;
  }

  if (room.game.setupDraft) {
    const migratedChoices = migrateRecipes(room.game.setupDraft.choices);
    const migratedPlayerDrafts = room.game.setupDraft.playerDrafts?.map((draft) => {
      const choices = migrateRecipes(draft.choices);
      return choices === draft.choices ? draft : { ...draft, choices };
    });
    const playerDraftsChanged = Boolean(
      migratedPlayerDrafts?.some((draft, index) => draft !== room.game!.setupDraft!.playerDrafts?.[index]),
    );
    if (migratedChoices !== room.game.setupDraft.choices || playerDraftsChanged) {
      ensureMutableRoom().game!.setupDraft = {
        ...room.game.setupDraft,
        choices: migratedChoices,
        ...(migratedPlayerDrafts ? { playerDrafts: migratedPlayerDrafts } : {}),
      };
      changed = true;
    }
  }

  if (needsInventoryReconciliation) {
    reconcileUniqueCardInventory(ensureMutableRoom().game!);
    changed = true;
  }

  if ((room.schemaVersion ?? 0) < 24 && room.game.phase === "party") {
    restoreGuestPack(ensureMutableRoom().game!);
  }

  // Earlier Classic saves counted only ingredients. Charge a helper already
  // taken this turn once, keeping Kirby's sweep equal to the remaining board.
  if ((room.schemaVersion ?? 0) < 25 && room.game.gameMode === "classic"
      && room.game.phase === "making" && room.game.usedHelpers?.length) {
    const game = ensureMutableRoom().game!;
    game.drawActionsTaken += game.usedHelpers.length;
    if (game.usedHelpers.some(token => token.helper === "kirby")) {
      game.drawAllowance += game.usedHelpers.length;
    }
  }

  if (!changed) {
    return room;
  }

  return nextRoom;
}

// Older drafts appended extra decks in advance. Preserve existing invitations
// and face-up order, keeping only the unclaimed designs from this pack.
function restoreGuestPack(game: GameSnapshot) {
  const invited = new Map(GUEST_LIBRARY.map(guest => [guest.id, 0]));
  for (const player of game.players) {
    for (const guest of player.guests) {
      invited.set(guest.id, (invited.get(guest.id) ?? 0) + 1);
    }
  }
  const completePacks = Math.min(...invited.values());
  game.guestDeck = [...game.openGuests, ...game.guestDeck].filter(guest => {
    if (invited.get(guest.id) !== completePacks) return false;
    invited.delete(guest.id);
    return true;
  });
  game.openGuests = [];
  dealGuestChoices(game);
}

function inferLegacyController(uid: string, controller: PlayerController | undefined): PlayerController {
  if (controller === "ai" || uid.startsWith(LEGACY_AI_UID_PREFIX)) {
    return "ai";
  }
  return "human";
}

function isRoomSettings(value: unknown): value is RoomSettings {
  if (!value || typeof value !== "object") {
    return false;
  }
  const candidate = value as Partial<RoomSettings>;
  const validMode = candidate.mode === "solo" || candidate.mode === "multiplayer";
  const validDuration =
    candidate.turnDurationMs === null ||
    (typeof candidate.turnDurationMs === "number" && Number.isFinite(candidate.turnDurationMs) && candidate.turnDurationMs > 0);
  const validExtraCards =
    candidate.extendedExtraRecipeCards === undefined ||
    candidate.extendedExtraRecipeCards === null ||
    (typeof candidate.extendedExtraRecipeCards === "number" &&
      Number.isInteger(candidate.extendedExtraRecipeCards) &&
      candidate.extendedExtraRecipeCards >= 0 &&
      candidate.extendedExtraRecipeCards <= RECIPE_LIBRARY.length);
  const validStorageMode =
    candidate.extendedStorageMode === undefined ||
    candidate.extendedStorageMode === "classic" ||
    candidate.extendedStorageMode === "expanded";
  return validMode && validDuration && validExtraCards && validStorageMode;
}

function buildLookup(entries: Array<{ id: string; name: string; canonicalId?: string }>): Map<string, string> {
  const map = new Map<string, string>();
  for (const entry of entries) {
    const canonicalId = entry.canonicalId ?? entry.id;
    map.set(normalizeCompatKey(entry.id), canonicalId);
    map.set(normalizeCompatKey(entry.name), canonicalId);
  }
  return map;
}

function lookupCanonicalId(
  index: Map<string, string>,
  entry: { id?: string | null; name?: string | null } | null | undefined,
): string | null {
  const idKey = normalizeCompatKey(entry?.id);
  if (idKey && index.has(idKey)) {
    return index.get(idKey) ?? null;
  }

  const nameKey = normalizeCompatKey(entry?.name);
  if (nameKey && index.has(nameKey)) {
    return index.get(nameKey) ?? null;
  }

  return null;
}

function migrateRecipeDefinitions<T extends { id: string; name: string; friends?: RecipeDefinition["friends"] }>(recipes: T[]): T[] {
  let changed = false;
  const migrated = recipes.map((recipe) => {
    const canonicalId = canonicalRecipeId(recipe);
    const canonicalFriends = recipe.friends
      ? canonicalHeartColors({ ...recipe, id: canonicalId ?? recipe.id, friends: recipe.friends })
      : null;
    const friendsChanged = Boolean(
      canonicalFriends &&
      recipe.friends &&
      (recipe.friends[0] !== canonicalFriends[0] || recipe.friends[1] !== canonicalFriends[1]),
    );
    if ((!canonicalId || recipe.id === canonicalId) && !friendsChanged) {
      return recipe;
    }
    changed = true;
    return {
      ...recipe,
      id: canonicalId ?? recipe.id,
      ...(canonicalFriends ? { friends: canonicalFriends } : {}),
    } as T;
  });
  return changed ? migrated : recipes;
}

function migrateRecipes(recipes: RecipeCard[]): RecipeCard[] {
  return migrateRecipeDefinitions(recipes);
}

function migrateCompletedRecipes(recipes: CompletedRecipe[]): CompletedRecipe[] {
  return migrateRecipeDefinitions(recipes as Array<CompletedRecipe & { name: string }> ) as CompletedRecipe[];
}

function migrateGuests<T extends GuestCard>(guests: T[]): T[] {
  let changed = false;
  const migrated = guests.map((guest) => {
    const canonicalId = canonicalGuestId(guest);
    const instanceId = guest.instanceId || canonicalId || guest.id;
    if (!canonicalId || (guest.id === canonicalId && guest.instanceId === instanceId)) {
      return guest;
    }
    changed = true;
    return { ...guest, id: canonicalId, instanceId };
  });
  return changed ? migrated : guests;
}

function reconcileUniqueCardInventory(game: GameSnapshot) {
  const seenRecipes = new Set<string>();
  const keepUniqueRecipe = (recipe: { id: string; name: string }): boolean => {
    const canonicalId = canonicalRecipeId(recipe);
    if (!canonicalId || seenRecipes.has(canonicalId)) {
      return false;
    }
    seenRecipes.add(canonicalId);
    return true;
  };

  for (const player of game.players) {
    player.completedRecipes = player.completedRecipes.filter(keepUniqueRecipe);
  }
  for (const player of game.players) {
    player.activeRecipes = player.activeRecipes.filter(keepUniqueRecipe);
  }
  if (game.setupDraft) {
    if (game.setupDraft.playerDrafts) {
      for (const draft of game.setupDraft.playerDrafts) {
        draft.choices = draft.choices.filter(keepUniqueRecipe);
        const choiceIds = new Set(draft.choices.map((recipe) => recipe.instanceId));
        draft.selectedIds = draft.selectedIds.filter((instanceId) => choiceIds.has(instanceId));
      }
      const projectedDraft = game.setupDraft.playerDrafts.find(
        (draft) => game.players[game.setupDraft!.playerIndex]?.uid === draft.playerUid,
      ) ?? game.setupDraft.playerDrafts.find((draft) => !draft.confirmed);
      if (projectedDraft) {
        game.setupDraft.choices = projectedDraft.choices;
        game.setupDraft.selectedIds = projectedDraft.selectedIds;
      }
    } else {
      game.setupDraft.choices = game.setupDraft.choices.filter(keepUniqueRecipe);
      const choiceIds = new Set(game.setupDraft.choices.map((recipe) => recipe.instanceId));
      game.setupDraft.selectedIds = game.setupDraft.selectedIds.filter((instanceId) => choiceIds.has(instanceId));
    }
  }
  game.setupReturnedRecipes = game.setupReturnedRecipes.filter(keepUniqueRecipe);
  game.recipeDeck = game.recipeDeck.filter(keepUniqueRecipe);
  if (game.gameMode === "extended") {
    for (const definition of RECIPE_LIBRARY) {
      if (!seenRecipes.has(definition.id)) {
        seenRecipes.add(definition.id);
        game.recipeDeck.push(cloneRecipeDefinition(definition));
      }
    }
  }

  const seenGuests = new Set<string>();
  const keepUniqueGuest = (guest: GuestCard): boolean => {
    const instanceId = guest.instanceId || canonicalGuestId(guest);
    if (!instanceId || seenGuests.has(instanceId)) {
      return false;
    }
    seenGuests.add(instanceId);
    return true;
  };

  for (const player of game.players) {
    player.guests = player.guests.filter(keepUniqueGuest);
  }
  game.openGuests = game.openGuests.filter(keepUniqueGuest);
  game.guestDeck = game.guestDeck.filter(keepUniqueGuest);
  for (const guest of GUEST_LIBRARY) {
    if (!seenGuests.has(guest.instanceId)) {
      seenGuests.add(guest.instanceId);
      game.guestDeck.push(cloneGuest(guest));
    }
  }
  if (game.phase === "party") {
    while (game.openGuests.length < 3 && game.guestDeck.length > 0) {
      const guest = game.guestDeck.shift();
      if (guest) {
        game.openGuests.push(guest);
      }
    }
  }
}

function cloneRecipeDefinition(recipe: RecipeDefinition): RecipeDefinition {
  return {
    ...recipe,
    requirements: { ...recipe.requirements },
    friends: [...recipe.friends],
  };
}

function cloneGuest<T extends GuestCard>(guest: T): T {
  return (guest.type === "color" ? { ...guest } : { ...guest, colors: [...guest.colors] }) as T;
}
