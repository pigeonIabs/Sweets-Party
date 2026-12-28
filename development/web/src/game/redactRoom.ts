import type {
  GameAction,
  GuestCard,
  IngredientToken,
  RecipeDefinition,
  RoomState,
} from "./types";

const REDACTED_BAG_TOKEN: IngredientToken = {
  id: "hidden-token",
  kind: "ingredient",
  type: "sugar",
};

const REDACTED_RECIPE: RecipeDefinition = {
  id: "hidden-recipe",
  name: "Hidden Sweet",
  color: "pink",
  points: 0,
  primary: "sugar",
  requirements: {},
  friends: ["bronto", "waddle"],
};

const REDACTED_GUEST: GuestCard = {
  id: "hidden-guest",
  instanceId: "hidden-guest",
  name: "Mystery Guest",
  type: "color",
  color: "pink",
  points: 0,
};

export const MULTIPLAYER_GAME_ACTION_TYPES = new Set<GameAction["type"]>([
  "aimBoss",
  "resolveCourier",
  "toggleOpeningChoice",
  "confirmOpeningChoice",
  "autoChooseOpeningCards",
  "takeMarketToken",
  "takeAndPlaceMarketToken",
  "takeAndStageMarketToken",
  "selectToken",
  "arrangeRecipes",
  "storeHandToken",
  "storeSelected",
  "keepSelectedInStorage",
  "returnSelected",
  "returnToken",
  "stageConversionToken",
  "unstageConversionToken",
  "convertReserve",
  "placeToken",
  "placeSelected",
  "endTurn",
  "passBlockedTurn",
  "timeoutTurn",
  "pickGuest",
]);

export const CHEAT_GAME_ACTION_TYPES = new Set<GameAction["type"]>([
  "cheatAddIngredient",
  "cheatAddScore",
  "cheatSetScore",
  "cheatAddRecipe",
  "cheatReplaceRecipe",
  "cheatRemoveRecipe",
  "cheatRestoreRecipe",
  "cheatCompleteRecipe",
  "cheatRefillMarket",
  "cheatResetTurn",
  "cheatAdvanceTurn",
  "cheatStartParty",
  "cheatFinishGame",
]);

export function isCheatActionType(type: string): boolean {
  return CHEAT_GAME_ACTION_TYPES.has(type as GameAction["type"]);
}

export function isValidGameActionPayload(
  value: unknown,
  options: { allowCheats?: boolean } = {},
): value is GameAction {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }
  const action = value as Record<string, unknown>;
  if (typeof action.type !== "string") {
    return false;
  }
  const isNormal = MULTIPLAYER_GAME_ACTION_TYPES.has(action.type as GameAction["type"]);
  const isCheat = CHEAT_GAME_ACTION_TYPES.has(action.type as GameAction["type"]);
  if (!isNormal && !(options.allowCheats && isCheat)) {
    return false;
  }
  if (!isBoundedJson(value, 0)) {
    return false;
  }
  if (action.type === "resolveCourier") return Number.isSafeInteger(action.round) && typeof action.caught === "boolean";
  if (action.type === "cheatRestoreRecipe") {
    const recipe = action.recipe as Record<string, unknown> | undefined;
    if (
      !recipe ||
      typeof recipe !== "object" ||
      Array.isArray(recipe) ||
      typeof recipe.id !== "string" ||
      typeof recipe.instanceId !== "string" ||
      !Array.isArray(recipe.slots) ||
      typeof action.slotIndex !== "number" ||
      !Number.isInteger(action.slotIndex) ||
      typeof action.playerUid !== "string"
    ) {
      return false;
    }
  }
  return true;
}

function isBoundedJson(value: unknown, depth: number): boolean {
  if (depth > 8) {
    return false;
  }
  if (value === null || typeof value === "boolean") {
    return true;
  }
  if (typeof value === "string") {
    return value.length <= 512;
  }
  if (typeof value === "number") {
    return Number.isFinite(value);
  }
  if (Array.isArray(value)) {
    return value.length <= 64 && value.every((entry) => isBoundedJson(entry, depth + 1));
  }
  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>);
    return entries.length <= 40 && entries.every(([key, entry]) => key.length <= 64 && isBoundedJson(entry, depth + 1));
  }
  return false;
}

export interface RedactRoomOptions {
  keepInviteKey?: boolean;
  keepAiDrafts?: boolean;
  connectionStates?: ReadonlyMap<string, "online" | "reconnecting">;
  mapAvatar?: (avatarImage: string, ownerUid: string) => string;
}

export function redactRoomForViewer(
  room: RoomState,
  viewerUid: string,
  options: RedactRoomOptions = {},
): RoomState {
  if (room.settings.mode !== "multiplayer") {
    return room;
  }

  const mapAvatar = options.mapAvatar;
  const members = room.members.map((member) => {
    const connectionState =
      member.controller === "human"
        ? options.connectionStates?.get(member.uid) ?? (member.uid === room.hostUid ? "online" : undefined)
        : undefined;
    const avatarImage =
      member.avatarImage && mapAvatar
        ? mapAvatar(member.avatarImage, member.uid)
        : member.avatarImage;
    if (avatarImage === member.avatarImage && connectionState === member.connectionState) {
      return member;
    }
    return {
      ...member,
      ...(avatarImage !== undefined ? { avatarImage } : {}),
      ...(connectionState !== undefined ? { connectionState } : {}),
    };
  });

  let game = room.game;
  if (game) {
    const aiUids = new Set(
      game.players.filter((player) => player.controller === "ai").map((player) => player.uid),
    );
    const players = mapAvatar
      ? game.players.map((player) =>
          player.avatarImage
            ? { ...player, avatarImage: mapAvatar(player.avatarImage, player.uid) }
            : player,
        )
      : game.players;

    let setupDraft = game.setupDraft;
    if (setupDraft) {
      const canSeeDraftOwner = (ownerUid: string | undefined, confirmed: boolean) =>
        Boolean(
          confirmed ||
            ownerUid === viewerUid ||
            (options.keepAiDrafts && ownerUid && aiUids.has(ownerUid)),
        );
      const projectedOwner = game.players[setupDraft.playerIndex]?.uid;
      const projectedEntry = setupDraft.playerDrafts?.find((draft) => draft.playerUid === projectedOwner);
      const showProjected = canSeeDraftOwner(projectedOwner, Boolean(projectedEntry?.confirmed));
      setupDraft = {
        ...setupDraft,
        choices: showProjected ? setupDraft.choices : [],
        selectedIds: showProjected ? setupDraft.selectedIds : [],
        ...(setupDraft.playerDrafts
          ? {
              playerDrafts: setupDraft.playerDrafts.map((draft) =>
                canSeeDraftOwner(draft.playerUid, draft.confirmed)
                  ? draft
                  : {
                      ...draft,
                      choices: [],
                      selectedIds: [],
                    },
              ),
            }
          : {}),
      };
    }

    game = {
      ...game,
      rngSeed: 0,
      initialSeed: Math.abs(Math.trunc(room.createdAt)) % 0x7fffffff,
      bag: Array.from({ length: game.bag.length }, () => REDACTED_BAG_TOKEN),
      recipeDeck: Array.from({ length: game.recipeDeck.length }, () => REDACTED_RECIPE),
      guestDeck: Array.from({ length: game.guestDeck.length }, () => REDACTED_GUEST),
      heldGuests: game.heldGuests?.length
        ? game.heldGuests.map((entry) => ({ position: entry.position, guest: REDACTED_GUEST }))
        : undefined,
      setupReturnedRecipes: [],
      players,
      setupDraft,
    };
  }

  const sanitized: RoomState = {
    ...room,
    members,
    game,
  };
  if (!(options.keepInviteKey && viewerUid === room.hostUid)) {
    delete sanitized.inviteKey;
  }
  return sanitized;
}
