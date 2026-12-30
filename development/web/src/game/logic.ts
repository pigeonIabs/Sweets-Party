import { marketGrid } from "./marketGrid";
import { formatCount } from "./formatCount";
import { emptyTally, tallyAction } from "./soloTally";
import { noteCastlePlacement } from "./partyMoves";
import { bossDeckSize, isBossParty } from "./bossParty";
import type { RushState } from "./battleHealth";
import { stageById, stageDeck, type StageId } from "./stages";
import { isVoidDuel, magolorHP, VOID_BOSS_NAME, voidBattle } from "./voidBattle";
import { allocateDamage, armCrownMove, moveName, noteBossGift, crownBattle, crownPicks, freed, refundCrownPick, resolveCrownMove, startCrownFight, restoreApple } from "./crown";
import { beamPicks, castVoidSpell, finishVoidSpell, resolveVoidPick, spellHint, spellName } from "./voidMagic";
import type { PinId } from "./pins";
import { GUEST_LIBRARY, HELPERS, INGREDIENTS, RECIPE_LIBRARY, canonicalHeartColors, isRedRequirement } from "./data";
import { normalizeAiDifficulty } from "./aiConfig";
import { CURRENT_ROOM_SCHEMA_VERSION, migrateRoomState } from "./compat";
import { dealGuestChoices } from "./guestDraft";
import { giftPoints, linksTo, shouldEndSweetsMaking } from "./serving";
import {
  characterTokenLabel,
  defaultBoardColorForSeat,
  defaultCharacterForSeat,
  firstAvailableBoardColor,
  isBoardColor,
  isCharacterTokenId,
  isHelperCharacter,
  whispyBoardColor,
} from "./customization";
import { CURRENT_DEAL_VERSION, drawIndex, nextSeed, randomInt, shuffleWithSeed, type DealVersion } from "./random";
import { arrangeRoomRecipes, refillRecipeSlots, selectRoomIngredient } from "./roomVisuals";
import { actionEffects } from "./actionEffects";
import { recordAiPolicyTransition, resetAiPolicyJournal } from "./aiPolicyEvents";
import { canTokenFillSlot, openIngredientTypes } from "./placements";
export { canTokenFillSlot } from "./placements";
import type {
  CompletedRecipe,
  BoardColor,
  CharacterTokenId,
  ExtendedStorageMode,
  GameAction,
  GameMode,
  GameSnapshot,
  GuestCard,
  HelperToken,
  HelperType,
  IngredientToken,
  IngredientType,
  PlayerState,
  PlayerSetupDraftState,
  ProfileFlame,
  RecipeCard,
  RecipeDefinition,
  RecipeSlot,
  RoomMember,
  RoomSettings,
  RoomState,
  SweetColor,
  Token,
  TokenSource,
  TurnBonusHelper,
} from "./types";

export const INGREDIENT_ORDER: readonly Exclude<IngredientType, "wild">[] = [
  "sugar",
  "herb",
  "berry",
  "fruit",
  "milk",
  "egg",
  "butter",
  "chocolate",
];
const MARKET_SIZE = 9;
const FULL_MARKET_HELPER_CHANCE = 0.2;
const PROBABILITY_SCALE = 1_000_000;
const HELPER_ORDER: HelperType[] = ["kirby", "dedede", "meta", "bandana"];
const CLASSIC_STORAGE_LIMIT = 3;
const EXTENDED_STORAGE_LIMIT = 12;
export const CLASSIC_MAX_PLAYER_COUNT = 4;
export const EXTENDED_MAX_PLAYER_COUNT = 8;
export const DEFAULT_MULTIPLAYER_TURN_DURATION_MS = 135_000;
export const MIN_MULTIPLAYER_TURN_DURATION_MS = 30_000;
export const MAX_MULTIPLAYER_TURN_DURATION_MS = 600_000;
export const SOLO_ROOM_SETTINGS: RoomSettings = {
  mode: "solo",
  turnDurationMs: null,
  extendedExtraRecipeCards: null,
  extendedStorageMode: "expanded",
};
export const MULTIPLAYER_ROOM_SETTINGS: RoomSettings = {
  mode: "multiplayer",
  turnDurationMs: DEFAULT_MULTIPLAYER_TURN_DURATION_MS,
  extendedExtraRecipeCards: null,
  extendedStorageMode: "expanded",
};

type SelectedTokenState = {
  source: TokenSource;
  token: IngredientToken;
};

import { RoomLogicError } from "./errors";
export { RoomLogicError } from "./errors";

export type LobbySeatCustomization = {
  boardColor?: BoardColor;
  character?: CharacterTokenId;
  cpuName?: string;
};

export type PlayerProfileUpdate = {
  avatarImage?: string | null;
  character?: CharacterTokenId;
  displayName?: string;
  profileFlame?: ProfileFlame | null;
  profilePin?: PinId | null;
  preferredBoard?: BoardColor;
  soulMelterExFlames?: boolean;
};

export type LobbySettingsUpdate = {
  turnDurationMs?: number;
  extendedExtraRecipeCards?: number | null;
  extendedStorageMode?: ExtendedStorageMode;
};

export function storageLimitForGame(game: Pick<GameSnapshot, "gameMode" | "extendedStorageMode">): number {
  if (game.gameMode === "classic") return CLASSIC_STORAGE_LIMIT;
  return game.extendedStorageMode === "classic" ? CLASSIC_STORAGE_LIMIT : EXTENDED_STORAGE_LIMIT;
}

export function maxPlayerCountForMode(gameMode: GameMode): number {
  return gameMode === "classic" ? CLASSIC_MAX_PLAYER_COUNT : EXTENDED_MAX_PLAYER_COUNT;
}

export function createLobbyRoom(
  code: string,
  hostUid: string,
  displayName: string,
  now: number,
  settings: RoomSettings = MULTIPLAYER_ROOM_SETTINGS,
  gameMode: GameMode = "extended",
  profile: PlayerProfileUpdate = {},
): RoomState {
  const hostMember: RoomMember = {
    uid: hostUid,
    controller: "human",
    displayName,
    avatarCharacter: profile.character ?? defaultCharacterForSeat(0),
    ...(profile.profilePin ? { profilePin: profile.profilePin } : {}),
    ...(profile.avatarImage ? { avatarImage: profile.avatarImage } : {}),
    ...(profileFlameForCreation(profile) ? { profileFlame: profileFlameForCreation(profile) } : {}),
    avatarHelper: "kirby",
    boardColor: profile.preferredBoard ?? defaultBoardColorForSeat(0),
    joinedAt: now,
    isHost: true,
    presence: "active",
  };

  return {
    code,
    schemaVersion: CURRENT_ROOM_SCHEMA_VERSION,
    gameMode,
    settings: { ...settings },
    version: 1,
    hostUid,
    createdAt: now,
    updatedAt: now,
    status: "lobby",
    members: [hostMember],
    game: null,
  };
}

export function joinLobbyRoom(
  room: RoomState,
  uid: string,
  displayName: string,
  now: number,
  profile: PlayerProfileUpdate = {},
): RoomState {
  const nextRoom = structuredClone(room) as RoomState;
  if (nextRoom.status !== "lobby") {
    const existing = nextRoom.members.find((member) => member.uid === uid);
    if (!existing) {
      throw new RoomLogicError("That room already started. New players cannot join this game.");
    }
    existing.controller = "human";
    delete existing.aiDifficulty;
    existing.presence = "active";
    existing.displayName = displayName || existing.displayName;
    applyProfileToMember(existing, profile);
    const existingPlayer = nextRoom.game?.players.find((player) => player.uid === uid);
    if (existingPlayer) {
      existingPlayer.controller = "human";
      delete existingPlayer.aiDifficulty;
      existingPlayer.displayName = existing.displayName;
      applyProfileToMember(existingPlayer, profile);
    }
    nextRoom.updatedAt = now;
    nextRoom.version += 1;
    return nextRoom;
  }

  const existing = nextRoom.members.find((member) => member.uid === uid);
  if (existing) {
    existing.controller = "human";
    delete existing.aiDifficulty;
    existing.displayName = displayName || existing.displayName;
    applyProfileToMember(existing, profile);
    existing.presence = "active";
  } else {
    if (nextRoom.locked) {
      throw new RoomLogicError("This room is locked by the host.");
    }
    const aiSeatIndex = nextRoom.members.findIndex((member) => member.controller === "ai");
    if (aiSeatIndex < 0 && nextRoom.members.length >= maxPlayerCountForMode(nextRoom.gameMode)) {
      throw new RoomLogicError("That room is already full.");
    }
    const seatIndex = aiSeatIndex >= 0 ? aiSeatIndex : nextRoom.members.length;
    const taken = nextRoom.members.flatMap((member, index) =>
      index === aiSeatIndex ? [] : [member.boardColor ?? defaultBoardColorForSeat(index)],
    );
    const humanMember: RoomMember = {
      uid,
      controller: "human",
      displayName,
      avatarCharacter: profile.character ?? defaultCharacterForSeat(seatIndex),
      ...(profile.profilePin ? { profilePin: profile.profilePin } : {}),
      ...(profile.avatarImage ? { avatarImage: profile.avatarImage } : {}),
      ...(profileFlameForCreation(profile) ? { profileFlame: profileFlameForCreation(profile) } : {}),
      boardColor: profile.preferredBoard && !taken.includes(profile.preferredBoard)
        ? profile.preferredBoard : firstAvailableBoardColor(seatIndex, taken),
      joinedAt: now,
      isHost: false,
      presence: "active",
    };
    if (aiSeatIndex >= 0) {
      nextRoom.members[aiSeatIndex] = humanMember;
    } else {
      nextRoom.members.push(humanMember);
    }
  }

  nextRoom.updatedAt = now;
  nextRoom.version += 1;
  return nextRoom;
}

export function setPlayerProfile(
  room: RoomState,
  actorUid: string,
  profile: PlayerProfileUpdate,
  now: number,
): RoomState {
  const targetIndex = room.members.findIndex((member) => member.uid === actorUid && member.controller === "human");
  if (targetIndex < 0) {
    throw new RoomLogicError("That player profile is unavailable.");
  }

  const nextRoom = structuredClone(room) as RoomState;
  const member = nextRoom.members[targetIndex];
  if (profile.displayName !== undefined) {
    member.displayName = profile.displayName.trim().slice(0, 32) || "Player";
  }
  applyProfileToMember(member, profile);
  const player = nextRoom.game?.players.find((entry) => entry.uid === actorUid);
  if (player) {
    player.displayName = member.displayName;
    applyProfileToMember(player, profile);
  }
  nextRoom.updatedAt = now;
  nextRoom.version += 1;
  return nextRoom;
}

function applyProfileToMember(member: RoomMember | PlayerState, profile: PlayerProfileUpdate): void {
  if (profile.character !== undefined) {
    member.avatarCharacter = profile.character;
    if (isHelperCharacter(profile.character)) {
      member.avatarHelper = profile.character;
    } else {
      delete member.avatarHelper;
    }
  }
  if (profile.avatarImage === null) {
    delete member.avatarImage;
  } else if (profile.avatarImage !== undefined) {
    member.avatarImage = profile.avatarImage;
  }
  if (profile.profilePin !== undefined) {
    if (profile.profilePin) member.profilePin = profile.profilePin;
    else delete member.profilePin;
  }
  if (profile.profileFlame !== undefined) {
    if (profile.profileFlame) {
      member.profileFlame = profile.profileFlame;
    } else {
      delete member.profileFlame;
    }
    delete member.soulMelterExFlames;
  } else if (profile.soulMelterExFlames !== undefined) {
    if (profile.soulMelterExFlames) member.profileFlame = "mythic";
    else delete member.profileFlame;
    delete member.soulMelterExFlames;
  }
}

function profileFlameForCreation(profile: PlayerProfileUpdate): ProfileFlame | undefined {
  return profile.profileFlame ?? (profile.soulMelterExFlames ? "mythic" : undefined);
}

export function setLobbySeatCustomization(
  room: RoomState,
  actorUid: string,
  playerUid: string,
  customization: LobbySeatCustomization,
  now: number,
): RoomState {
  if (room.status !== "lobby") {
    throw new RoomLogicError("Players can only be customized before the match starts.");
  }

  const actor = room.members.find((member) => member.uid === actorUid);
  const targetIndex = room.members.findIndex((member) => member.uid === playerUid);
  const target = room.members[targetIndex];
  if (!actor || !target) {
    throw new RoomLogicError("That player seat is unavailable.");
  }
  const canCustomize = actor.uid === target.uid || (actor.isHost && target.controller === "ai");
  if (!canCustomize) {
    throw new RoomLogicError("You can customize your own seat and host-controlled AI seats.");
  }

  const nextRoom = structuredClone(room) as RoomState;
  const mutableTarget = nextRoom.members[targetIndex];

  if (customization.boardColor !== undefined) {
    if (!isBoardColor(customization.boardColor)) {
      throw new RoomLogicError("Choose a valid board color.");
    }
    const occupied = room.members.some(
      (member, index) =>
        member.uid !== playerUid &&
        (member.boardColor ?? defaultBoardColorForSeat(index)) === customization.boardColor,
    );
    if (occupied) {
      throw new RoomLogicError("That board color is already taken.");
    }
    mutableTarget.boardColor = customization.boardColor;
  }

  if (customization.character !== undefined) {
    if (!isCharacterTokenId(customization.character)) {
      throw new RoomLogicError("Choose a valid character token.");
    }
    mutableTarget.avatarCharacter = customization.character;
    if (isHelperCharacter(customization.character)) {
      mutableTarget.avatarHelper = customization.character;
    } else {
      delete mutableTarget.avatarHelper;
    }
    if (mutableTarget.controller === "ai") delete mutableTarget.avatarImage;
  }

  if (customization.cpuName !== undefined) {
    if (mutableTarget.controller !== "ai" || typeof customization.cpuName !== "string" || customization.cpuName.length > 32) {
      throw new RoomLogicError("Choose a CPU name up to 32 characters long.");
    }
    const name = customization.cpuName.trim();
    if (name) mutableTarget.cpuName = name;
    else delete mutableTarget.cpuName;
  }
  if (mutableTarget.controller === "ai" && (customization.character !== undefined || customization.cpuName !== undefined)) {
    const character = mutableTarget.avatarCharacter ?? mutableTarget.avatarHelper ?? defaultCharacterForSeat(targetIndex);
    mutableTarget.displayName = mutableTarget.cpuName ?? characterTokenLabel(character);
    assertUniqueAiIdentities(nextRoom.members);
  }

  nextRoom.updatedAt = now;
  nextRoom.version += 1;
  return nextRoom;
}

export function leaveRoom(room: RoomState, uid: string, now: number): RoomState | null {
  const nextRoom = structuredClone(room) as RoomState;
  const member = nextRoom.members.find((entry) => entry.uid === uid);
  if (!member) {
    return nextRoom;
  }

  // Closing the browser keeps the saved stage. Explicitly leaving it removes
  // the abandoned solo snapshot so it cannot fill local storage on retries.
  if (nextRoom.settings.mode === "solo" && nextRoom.game?.campaign && nextRoom.hostUid === uid) return null;

  // In online multiplayer, host controls stay tied to the host computer.
  // When the host leaves the party, close the room cleanly rather than
  // transferring host privileges to a remote guest.
  if (nextRoom.settings.mode === "multiplayer" && nextRoom.hostUid === uid) {
    return null;
  }

  if (nextRoom.status === "lobby" || nextRoom.status === "finished") {
    nextRoom.members = nextRoom.members.filter((entry) => entry.uid !== uid);

    const remainingHumans = nextRoom.members.filter((entry) => entry.controller === "human");
    if (!remainingHumans.length) {
      return null;
    }

    nextRoom.members.forEach((entry) => {
      entry.isHost = false;
    });
    if (nextRoom.hostUid === uid) {
      nextRoom.hostUid = remainingHumans[0].uid;
    }
    const nextHost = nextRoom.members.find((entry) => entry.uid === nextRoom.hostUid && entry.controller === "human") ?? remainingHumans[0];
    nextHost.isHost = true;
    nextRoom.hostUid = nextHost.uid;

    nextRoom.updatedAt = now;
    nextRoom.version += 1;
    return nextRoom;
  }

  member.presence = "away";
  nextRoom.updatedAt = now;
  nextRoom.version += 1;
  return nextRoom;
}

export function returnRoomToLobby(room: RoomState, actorUid: string, now: number): RoomState {
  if (room.hostUid !== actorUid) {
    throw new RoomLogicError("Only the room host can return the party to the lobby.");
  }

  const nextRoom = structuredClone(room) as RoomState;
  nextRoom.members = nextRoom.members.filter(
    (member) => member.controller === "ai" || member.uid === nextRoom.hostUid || member.presence === "active",
  );
  nextRoom.members.forEach((member) => {
    member.isHost = member.uid === nextRoom.hostUid;
    if (member.controller === "ai") {
      member.presence = "active";
    }
  });
  nextRoom.status = "lobby";
  nextRoom.game = null;
  delete nextRoom.selection;
  delete nextRoom.recipeOrders;
  delete nextRoom.lastAction;
  nextRoom.updatedAt = now;
  nextRoom.version += 1;
  return nextRoom;
}

export function setRoomGameMode(room: RoomState, actorUid: string, gameMode: GameMode, now: number): RoomState {
  if (room.hostUid !== actorUid) {
    throw new RoomLogicError("Only the room host can change the game mode.");
  }
  if (room.status !== "lobby") {
    throw new RoomLogicError("Return the party to the lobby before changing modes.");
  }

  const maximumPlayers = maxPlayerCountForMode(gameMode);
  const humanCount = room.members.filter((member) => member.controller === "human").length;
  if (humanCount > maximumPlayers) {
    throw new RoomLogicError(
      gameMode === "classic"
        ? "Classic supports up to 4 human players."
        : "Extended supports up to 8 human players.",
    );
  }

  const nextRoom = structuredClone(room) as RoomState;
  if (nextRoom.members.length > maximumPlayers) {
    let seatsToRemove = nextRoom.members.length - maximumPlayers;
    nextRoom.members = nextRoom.members.filter((member) => {
      if (member.controller === "ai" && seatsToRemove > 0) {
        seatsToRemove -= 1;
        return false;
      }
      return true;
    });
    if (seatsToRemove > 0) {
      throw new RoomLogicError("This party has too many human players for that mode.");
    }
  }
  nextRoom.gameMode = gameMode;
  nextRoom.updatedAt = now;
  nextRoom.version += 1;
  return nextRoom;
}

export function setRoomLobbySettings(
  room: RoomState,
  actorUid: string,
  update: LobbySettingsUpdate,
  now: number,
): RoomState {
  if (room.hostUid !== actorUid) {
    throw new RoomLogicError("Only the room host can change match settings.");
  }
  if (room.status !== "lobby") {
    throw new RoomLogicError("Return the party to the lobby before changing match settings.");
  }

  const nextRoom = structuredClone(room) as RoomState;
  if (update.turnDurationMs !== undefined) {
    if (
      nextRoom.settings.mode !== "multiplayer" ||
      !Number.isInteger(update.turnDurationMs) ||
      update.turnDurationMs < MIN_MULTIPLAYER_TURN_DURATION_MS ||
      update.turnDurationMs > MAX_MULTIPLAYER_TURN_DURATION_MS
    ) {
      throw new RoomLogicError("Choose a turn time from 30 seconds through 10 minutes.");
    }
    nextRoom.settings.turnDurationMs = update.turnDurationMs;
  }

  if (update.extendedExtraRecipeCards !== undefined) {
    const extraCards = update.extendedExtraRecipeCards;
    if (
      extraCards !== null &&
      (!Number.isInteger(extraCards) || extraCards < 0 || extraCards > RECIPE_LIBRARY.length)
    ) {
      throw new RoomLogicError("Choose a supported number of extra sweet cards.");
    }
    nextRoom.settings.extendedExtraRecipeCards = extraCards;
  }

  if (update.extendedStorageMode !== undefined) {
    if (update.extendedStorageMode !== "classic" && update.extendedStorageMode !== "expanded") {
      throw new RoomLogicError("Choose Classic or Expanded ingredient storage.");
    }
    nextRoom.settings.extendedStorageMode = update.extendedStorageMode;
  }

  nextRoom.updatedAt = now;
  nextRoom.version += 1;
  return nextRoom;
}

export function setRoomLocked(room: RoomState, actorUid: string, locked: boolean, now: number): RoomState {
  if (room.hostUid !== actorUid) {
    throw new RoomLogicError("Only the room host can lock or unlock the room.");
  }
  if (room.settings.mode !== "multiplayer") {
    throw new RoomLogicError("Only online rooms can be locked.");
  }
  if (room.status !== "lobby") {
    throw new RoomLogicError("Return to the lobby before changing the room lock.");
  }
  const nextRoom = structuredClone(room) as RoomState;
  nextRoom.locked = locked;
  nextRoom.updatedAt = now;
  nextRoom.version += 1;
  return nextRoom;
}

export function kickLobbyMember(room: RoomState, actorUid: string, targetUid: string, now: number): RoomState {
  if (room.hostUid !== actorUid) {
    throw new RoomLogicError("Only the room host can remove players.");
  }
  if (room.settings.mode !== "multiplayer") {
    throw new RoomLogicError("Players can only be removed from online rooms.");
  }
  if (room.status !== "lobby") {
    throw new RoomLogicError("Return to the lobby before removing players.");
  }
  if (targetUid === actorUid) {
    throw new RoomLogicError("Use Leave Room to close your own room.");
  }
  const target = room.members.find((member) => member.uid === targetUid);
  if (!target || target.controller !== "human") {
    throw new RoomLogicError("That guest seat is no longer in the lobby.");
  }
  const nextRoom = structuredClone(room) as RoomState;
  nextRoom.members = nextRoom.members.filter((member) => member.uid !== targetUid);
  nextRoom.updatedAt = now;
  nextRoom.version += 1;
  return nextRoom;
}

export function startGameInRoom(
  room: RoomState,
  actorUid: string,
  seed: number,
  now: number,
  gameMode: GameMode = room.gameMode ?? "extended",
  stageId?: StageId,
  brokenLinks = stageId==="keep" ? 0 : stageId==="peak" ? 1 : 3,
  rush?: RushState,
  dealVersion: DealVersion = CURRENT_DEAL_VERSION,
): RoomState {
  const nextRoom = structuredClone(room) as RoomState;
  if (nextRoom.status !== "lobby") {
    throw new RoomLogicError("That room already started.");
  }
  if (nextRoom.hostUid !== actorUid) {
    throw new RoomLogicError("Only the room host can start the game.");
  }
  if (nextRoom.members.length < 2) {
    throw new RoomLogicError("You need at least 2 players to start.");
  }
  if (gameMode !== nextRoom.gameMode) {
    throw new RoomLogicError("Start the room with its selected game mode.");
  }
  if (nextRoom.members.length > maxPlayerCountForMode(gameMode)) {
    throw new RoomLogicError(gameMode === "classic" ? "Classic supports up to 4 players." : "Extended supports up to 8 players.");
  }
  assertUniqueAiIdentities(nextRoom.members);
  const stage = stageById(stageId);
  if (stageId !== undefined && (!stage || nextRoom.settings.mode !== "solo" || stage.gameMode !== gameMode
    || nextRoom.members.length !== stage.totalPlayers || nextRoom.members[0]?.uid !== actorUid
    || nextRoom.members[0].controller !== "human" || stage.rivals.some((id,index) => {
      const rival = nextRoom.members[index+1];
      return rival.controller!=="ai" || rival.avatarCharacter!==id || rival.aiDifficulty!==stage.difficulty;
    }))) {
    throw new RoomLogicError("This table doesn’t match the selected stage.");
  }
  if (!Number.isInteger(brokenLinks) || brokenLinks < 0 || brokenLinks > 3) throw new RoomLogicError("Invalid number of soul links.");
  if (rush && !stage?.arena && stage?.id !== "dark") throw new RoomLogicError("Boss Rush requires a boss encounter.");
  const bossRules = rush ? { rush: structuredClone(rush) } : { partyBoss: true };

  if (stage?.arena === "grove") {
    nextRoom.members[1].boardColor = whispyBoardColor(nextRoom.members[0].boardColor);
  }
  const game: GameSnapshot = {
    ...(stage ? { campaign: {
      id: stage.id, world: stage.world, tally: emptyTally(),
      ...(stage.id==="dark" ? { brokenLinks, ...bossRules, ...(rush ? { voidHp: magolorHP(brokenLinks) } : {}), voidMagic: { round: 0, bag: [] } }
        : stage.arena ? { brokenLinks, ...bossRules, crown: startCrownFight(stage.arena) } : {}),
    } } : {}),
    phase: "openingDraft",
    gameMode,
    dealVersion,
    extendedStorageMode: gameMode === "extended" ? nextRoom.settings.extendedStorageMode : "classic",
    initialSeed: seed >>> 0,
    rngSeed: seed >>> 0,
    nextId: 1,
    players: nextRoom.members.map((member, seat) => ({
      uid: member.uid,
      controller: member.controller,
      ...(member.controller === "ai" ? { aiDifficulty: normalizeAiDifficulty(member.aiDifficulty) } : {}),
      seat,
      displayName: stage?.id === "dark" && seat === 1 ? (rush ? "Magolor" : VOID_BOSS_NAME)
        : stage?.arena && seat ? characterTokenLabel(stage.rivals[seat-1]!) : member.displayName,
      avatarCharacter: member.avatarCharacter ?? member.avatarHelper ?? defaultCharacterForSeat(seat),
      ...(member.profilePin ? { profilePin: member.profilePin } : {}),
      ...(member.avatarImage ? { avatarImage: member.avatarImage } : {}),
      ...(member.profileFlame || member.soulMelterExFlames
        ? { profileFlame: member.profileFlame ?? "mythic" }
        : {}),
      ...(member.avatarHelper ? { avatarHelper: member.avatarHelper } : {}),
      boardColor: member.boardColor ?? defaultBoardColorForSeat(seat),
      score: 0,
      reserve: [],
      activeRecipes: [],
      completedRecipes: [],
      guests: [],
      guestQuota: 0,
      hearts: 0,
      guestScore: 0,
    })),
    market: [],
    bag: [],
    recipeDeck: [],
    guestDeck: [],
    openGuests: [],
    partyQueue: [],
    partyCursor: 0,
    turnHand: [],
    selectedHandTokenId: null,
    selectedReserveTokenId: null,
    currentPlayerIndex: 0,
    drawAllowance: 3,
    drawActionsTaken: 0,
    pickedThisTurnTokenIds: [],
    turnPlacements: [],
    conversionTokenIds: [],
    turnStartedAt: 0,
    helperEffect: { turnBonusHelper: null, notes: [] },
    usedHelpers: [],
    log: [],
    lastCardMovement: null,
    setupDraft: null,
    setupReturnedRecipes: [],
    lastCompleterIndex: 0,
    winner: null,
  };

  const deck = shuffleDefinitions(game, RECIPE_LIBRARY);
  if (gameMode === "extended") {
    const dealtRecipeCount = game.players.length * 3;
    const maximumExtraCards = Math.max(0, RECIPE_LIBRARY.length - game.players.length * 3);
    const configuredExtraCards = nextRoom.settings.extendedExtraRecipeCards ?? maximumExtraCards;
    const extraRecipeCount = Math.min(configuredExtraCards, maximumExtraCards);
    game.recipeDeck = deck.slice(0, dealtRecipeCount + extraRecipeCount);
  } else {
    game.recipeDeck = stage ? stageDeck(stage, deck) : deck;
  }
  game.guestDeck = shuffleGuests(game, GUEST_LIBRARY);
  refillMarket(game);
  // Stage setup happens only on creation. A resumed game keeps its actual
  // market and inventory, even if the player has yet to finish the draft.
  if (stage?.ingredient) {
    addTokenToReserve(game, makeIngredientToken(game, stage.ingredient));
    pushLog(game, stage.title, `You start with ${INGREDIENTS[stage.ingredient].label}.`);
  }
  if (stage?.helper) {
    const previous = game.market.findIndex(token => token.kind === "helper");
    game.market[previous < 0 ? game.market.length - 1 : previous] = makeHelperToken(game, stage.helper);
    game.marketSlots = marketGrid(game);
    pushLog(game, stage.title, `${HELPERS[stage.helper].label} is on the center board.`);
  }
  pushLog(game, "Room started", "The opening sweet draft is live.");
  dealSetupChoices(game);
  if (stage?.arena || stage?.id === "dark") {
    for (const rival of game.players.slice(1)) {
      const [signature, left, right] = setupDraftForPlayer(game, rival.uid)!.choices;
      const second = left.points >= right.points ? left : right;
      autoChooseOpeningCards(game, rival.uid, now, [signature.instanceId, second.instanceId]);
    }
  }

  nextRoom.status = "active";
  delete nextRoom.selection;
  delete nextRoom.recipeOrders;
  delete nextRoom.lastAction;
  nextRoom.game = game;
  resetAiPolicyJournal(game);
  nextRoom.updatedAt = now;
  nextRoom.version += 1;
  return nextRoom;
}

function assertUniqueAiIdentities(members: RoomMember[]): void {
  const characters = new Set<CharacterTokenId>();
  const names = new Set<string>();
  for (const [index, member] of members.entries()) {
    if (member.controller !== "ai") {
      continue;
    }
    const character = member.avatarCharacter ?? member.avatarHelper ?? defaultCharacterForSeat(index);
    const name = member.displayName.trim().toLocaleLowerCase();
    if (characters.has(character) || names.has(name)) {
      throw new RoomLogicError("Each AI rival needs a unique character and name before the party starts.");
    }
    characters.add(character);
    names.add(name);
  }
}

// Upgrade an unfinished campaign at its current turn boundary. Keep the
// actual dealt cards, scores, hearts and market. Never settle an old attack
// under new rules, or reopen a completed result or a separate Rush save.
function restoreBossParty(room:RoomState):RoomState {
  const saved=room.game;
  if (!saved?.campaign || saved.campaign.rush || saved.campaign.partyBoss ||
      saved.phase==="finished" || saved.phase==="party" ||
      (!saved.campaign.crown && !isVoidDuel(saved))) return room;

  const game=structuredClone(saved);
  const campaign=game.campaign!;
  const difficulty=stageById(campaign.id)?.difficulty;
  const members=room.members.map(m=>m.controller==="ai" && difficulty ? {...m,aiDifficulty:difficulty} : m);
  for(const player of game.players) if (difficulty && player.controller==="ai") player.aiDifficulty=difficulty;
  campaign.partyBoss=true;
  delete campaign.voidHp;
  const old=campaign.crown;
  if (old) {
    if (old.buried) game.market.push(...old.buried);
    campaign.crown={...startCrownFight(old.arena),round:old.round};
  } else {
    campaign.voidMagic={round:campaign.voidMagic?.round ?? 0,bag:[]};
  }
  if (game.phase==="making") {
    // A former two-on-one knockout may already have emptied one seat.
    // Restore that rival from the front of the saved replacement deck.
    for (const player of game.players) {
      if (old && freed(old,player.seat) && !player.activeRecipes.length)
        player.activeRecipes=drawRecipes(game,2);
    }
    const dealt=game.players.reduce((n,p)=>n+p.activeRecipes.length+p.completedRecipes.length,0);
    game.recipeDeck=game.recipeDeck.slice(0,Math.max(0,bossDeckSize(campaign.id)-dealt));
    if (!game.currentPlayerIndex && !game.drawActionsTaken && !game.turnPlacements.length) {
      if (campaign.crown) {
        campaign.crown.round=Math.max(0,campaign.crown.round-1);
        armCrownMove(game,storageLimitForGame(game));
      } else castVoidSpell(game,storageLimitForGame(game));
    }
    pushLog(game,"Sweets party","Finish cooking, invite guests and win on total points.");
  }
  return {...room,game,members,version:room.version+1};
}

export function restoreSavedRoom(saved: RoomState): RoomState {
  let room = restoreBossParty(migrateRoomState(saved));
  const pending=room.game?.campaign?.crown?.move;
  if (pending && !pending.result && !pending.slot && (pending.kind==="apple" || "orchard" in pending)) {
    room={...room,game:structuredClone(room.game!)};
    restoreApple(room.game!);
  }
  const game = room.game;
  // An older save can already be waiting for a useless final pick.
  if (game?.phase !== "making" || (game.campaign?.crown && !isBossParty(game)) || !shouldEndSweetsMaking(game) || hasFinalTurnPlay(game)) return room;

  const next = structuredClone(game);
  finishMakingTurn(next, room.updatedAt);
  return {
    ...room,
    game: next,
    selection: null,
    version: room.version + 1,
    status: next.phase === "finished" ? "finished" : "active",
  };
}

export function submitGameAction(room: RoomState, actorUid: string, action: GameAction, now: number): RoomState {
  const migratedRoom = migrateRoomState(room);
  return submitCurrentGameAction(migratedRoom, actorUid, action, now);
}

// Solo tables submit both the human's choices and the local AI's replies.
// A human can still sort, aim or draft while an AI seat is active.
export function submitSoloAction(room: RoomState, uid: string, action: GameAction, now: number) {
  const game = room.game;
  const actor = game && game.players[game.phase === "openingDraft" && game.setupDraft
    ? game.setupDraft.playerIndex : game.currentPlayerIndex];
  return submitCurrentGameAction(room, actor?.controller === "ai" && !usesSubmittingSeat(action) ? actor.uid : uid, action, now);
}

export function submitCurrentGameAction(room: RoomState, actorUid: string, action: GameAction, now: number): RoomState {
  if (action.type === "selectToken") return selectRoomIngredient(room, actorUid, action, now);
  if (action.type === "arrangeRecipes") return arrangeRoomRecipes(room, actorUid, action, now);
  const nextRoom = structuredClone(room) as RoomState;
  if (action.type !== "aimBoss" && action.type !== "resolveCourier") delete nextRoom.selection;
  const applied = applyGameActionInPlace(nextRoom, actorUid, action, now);
  if (applied) recordAiPolicyTransition(room, action, actorUid, nextRoom, now);
  if (applied && room.game && nextRoom.game) {
    nextRoom.lastAction = actionEffects(room.game, nextRoom.game, actorUid, action, `${room.code}:${nextRoom.version}`);
    if (nextRoom.game.campaign && actorUid === room.hostUid && room.game.phase === "making"
        && activePlayer(room.game).uid === actorUid) {
      tallyAction(nextRoom.game.campaign.tally, room.game, action, actorUid, nextRoom.lastAction);
    }
    for (const { uid, completed } of nextRoom.lastAction.players) {
      if (completed <= 0) continue;
      const before = getPlayerByUid(room.game, uid);
      const after = getPlayerByUid(nextRoom.game, uid);
      if (!before || !after) continue;
      nextRoom.recipeOrders ??= {};
      nextRoom.recipeOrders[uid] = refillRecipeSlots(before, after, room.recipeOrders?.[uid]);
    }
  }
  return applied ? nextRoom : room;
}

// Training actors migrate each newly created room once, then use this shared
// transition kernel directly for every legal decision in the episode.
export function applyGameActionInPlace(room: RoomState, actorUid: string, action: GameAction, now: number): boolean {
  const nextRoom = room;
  if (!nextRoom.game) {
    throw new RoomLogicError("That room does not have an active game yet.");
  }
  if (!nextRoom.members.some(member => member.uid === actorUid)) {
    throw new RoomLogicError("You are not part of this room.");
  }

  const game = nextRoom.game;
  game.marketSlots ??= marketGrid(game);
  if (game.phase === "finished" && (isVoidDuel(game) || game.campaign?.crown) && isCheatAction(action)) {
    throw new RoomLogicError("The duel has ended. Replay to change scores.");
  }
  if (action.type === "autoChooseOpeningCards" && action.cardIds !== undefined) {
    // A queued AI reply can arrive after the draft has moved to another seat.
    // Only an omitted choice may fall back to that seat's highest cards.
    const draft = setupDraftForPlayer(game, actorUid);
    const ids = action.cardIds;
    if (game.phase !== "openingDraft" || !draft || draft.confirmed || !Array.isArray(ids)
      || ids.length !== 2 || ids[0] === ids[1]
      || !ids.every(id => draft.choices.some(card => card.instanceId === id))) {
      return false;
    }
  }
  if (
    action.type === "timeoutTurn" &&
    (
      nextRoom.settings.mode !== "multiplayer" ||
      nextRoom.settings.turnDurationMs === null ||
      !canTimeoutMakingTurn(game, action.turnStartedAt, nextRoom.settings.turnDurationMs, now)
    )
  ) {
    return false;
  }
  enforceClassicStorageLimit(game);
  const makingTurnBeforeAction =
    game.phase === "making"
      ? {
          playerUid: activePlayer(game).uid,
          turnStartedAt: game.turnStartedAt,
        }
      : null;

  switch (action.type) {
    case "resolveCourier": {
      // A placement, turn end or earlier pointer event may have won the race.
      const fight = game.campaign?.crown;
      const move = fight?.move;
      if (!isBossParty(game) || game.phase !== "making" || game.currentPlayerIndex !== 0 ||
          actorUid !== game.players[0].uid || fight?.arena !== "summit" || fight.round !== action.round ||
          move?.kind !== "raid" || !move.castle || !move.party || move.result || typeof action.caught !== "boolean") return false;
      if (action.caught) move.castle.blocked = true;
      break;
    }
    case "aimBoss": {
      assertCurrentPlayer(game, actorUid, "making");
      const fight = game.campaign?.crown;
      if (isBossParty(game) || game.currentPlayerIndex!==0 || fight?.arena!=="summit" ||
        (action.seat!==1 && action.seat!==2) || freed(fight,action.seat)) {
        throw new RoomLogicError("Choose a rival who still carries a shard.");
      }
      fight.focus = action.seat;
      break;
    }
    case "toggleOpeningChoice":
      assertOpeningActor(game, actorUid);
      toggleDraftChoice(game, actorUid, action.cardId);
      break;
    case "confirmOpeningChoice":
      assertOpeningActor(game, actorUid);
      confirmOpeningChoice(game, actorUid, now);
      break;
    case "autoChooseOpeningCards":
      assertOpeningActor(game, actorUid);
      autoChooseOpeningCards(game, actorUid, now, action.cardIds);
      break;
    case "takeMarketToken":
      assertCurrentPlayer(game, actorUid, "making");
      takeMarketToken(game, action.tokenId);
      break;
    case "takeAndPlaceMarketToken":
      assertCurrentPlayer(game, actorUid, "making");
      takeAndPlaceMarketToken(game, action.tokenId, action.playerUid, action.recipeId, action.slotId);
      break;
    case "takeAndStageMarketToken":
      assertCurrentPlayer(game, actorUid, "making");
      takeAndStageMarketToken(game, action.tokenId);
      break;
    case "selectToken":
      Object.assign(room, selectRoomIngredient(room, actorUid, action, now));
      return true;
    case "arrangeRecipes":
      Object.assign(room, arrangeRoomRecipes(room, actorUid, action, now));
      return true;
    case "storeHandToken":
      assertCurrentPlayer(game, actorUid, "making");
      storeHandToken(game, action.tokenId);
      break;
    case "storeSelected":
      assertCurrentPlayer(game, actorUid, "making");
      storeSelectedToken(game);
      break;
    case "keepSelectedInStorage":
      assertCurrentPlayer(game, actorUid, "making");
      keepSelectedInStorage(game, action.tokenId);
      break;
    case "returnSelected":
      assertCurrentPlayer(game, actorUid, "making");
      returnSelectedToken(game);
      break;
    case "returnToken":
      assertCurrentPlayer(game, actorUid, "making");
      returnToken(game, action.source, action.tokenId);
      break;
    case "stageConversionToken":
      assertCurrentPlayer(game, actorUid, "making");
      stageConversionToken(game, action.tokenId);
      break;
    case "unstageConversionToken":
      assertCurrentPlayer(game, actorUid, "making");
      unstageConversionToken(game, action.tokenId);
      break;
    case "convertReserve":
      assertCurrentPlayer(game, actorUid, "making");
      convertReserve(game);
      break;
    case "placeSelected":
      assertCurrentPlayer(game, actorUid, "making");
      placeSelectedToken(game, action.playerUid, action.recipeId, action.slotId);
      break;
    case "placeToken":
      assertCurrentPlayer(game, actorUid, "making");
      placeToken(game, action.source, action.tokenId, action.playerUid, action.recipeId, action.slotId);
      break;
    case "endTurn":
      assertCurrentPlayer(game, actorUid, "making");
      endTurn(game, now);
      break;
    case "passBlockedTurn":
      assertCurrentPlayer(game, actorUid, "making");
      passBlockedTurn(game, now);
      break;
    case "timeoutTurn":
      if (
        nextRoom.settings.mode !== "multiplayer" ||
        nextRoom.settings.turnDurationMs === null ||
        !timeoutMakingTurn(game, action.turnStartedAt, nextRoom.settings.turnDurationMs, now)
      ) {
        return false;
      }
      break;
    case "pickGuest":
      assertCurrentPlayer(game, actorUid, "party");
      pickGuest(game, action.guestId);
      break;
    case "cheatAddIngredient":
      assertHost(nextRoom, actorUid);
      cheatAddIngredient(game, action.playerUid, action.ingredient, action.count);
      break;
    case "cheatAddScore":
      assertHost(nextRoom, actorUid);
      cheatAddScore(game, action.playerUid, action.points);
      break;
    case "cheatSetScore":
      assertHost(nextRoom, actorUid);
      cheatSetScore(game, action.playerUid, action.score);
      break;
    case "cheatAddRecipe":
      assertHost(nextRoom, actorUid);
      cheatAddRecipe(game, action.playerUid, action.recipeId, action.instanceId);
      break;
    case "cheatReplaceRecipe":
      assertHost(nextRoom, actorUid);
      cheatReplaceRecipe(game, action.playerUid, action.recipeId, action.slotIndex, action.instanceId);
      break;
    case "cheatRemoveRecipe":
      assertHost(nextRoom, actorUid);
      cheatRemoveRecipe(game, action.playerUid, action.recipeId);
      break;
    case "cheatRestoreRecipe":
      assertHost(nextRoom, actorUid);
      cheatRestoreRecipe(game, action.playerUid, action.recipe, action.slotIndex);
      break;
    case "cheatCompleteRecipe":
      assertHost(nextRoom, actorUid);
      cheatCompleteRecipe(game, action.playerUid, action.recipeId);
      break;
    case "cheatRefillMarket":
      assertHost(nextRoom, actorUid);
      cheatRefillMarket(game);
      break;
    case "cheatResetTurn":
      assertHost(nextRoom, actorUid);
      cheatResetTurn(game, now);
      break;
    case "cheatAdvanceTurn":
      assertHost(nextRoom, actorUid);
      cheatAdvanceTurn(game, now);
      break;
    case "cheatStartParty":
      assertHost(nextRoom, actorUid);
      cheatStartParty(game);
      break;
    case "cheatFinishGame":
      assertHost(nextRoom, actorUid);
      cheatFinishGame(game);
      break;
    default:
      throw new RoomLogicError("Unsupported action.");
  }

  if (game.campaign && (action.type === "takeMarketToken"
    || action.type === "takeAndPlaceMarketToken" || action.type === "takeAndStageMarketToken")) {
    const spell = resolveVoidPick(game, action.tokenId, storageLimitForGame(game));
    if (spell) pushLog(game, spellName[spell.kind], spellHint(spell) + ".");
  }

  // Check both scores once, before auto-pass can change the active seat,
  // refill a board, or move the last sweet into the guest round.
  if (game.campaign?.crown) {
    if (!isBossParty(game)) allocateDamage(game,action);
    settleCrownTurn(game, action.type === "resolveCourier" && !action.caught);
    // A rival may complete the human's sweet and free itself mid-turn.
    if (!isBossParty(game) && game.phase === "making" && freed(game.campaign.crown,game.currentPlayerIndex)) finishMakingTurn(game,now);
  } else if (!isBossParty(game)) resolveVoidKnockout(game);

  if (
    makingTurnBeforeAction &&
    makingTurnBeforeAction.playerUid === actorUid &&
    action.type !== "endTurn" && action.type !== "aimBoss" && action.type !== "resolveCourier" &&
    action.type !== "timeoutTurn" &&
    !isCheatAction(action) &&
    game.phase === "making" &&
    activePlayer(game).uid === makingTurnBeforeAction.playerUid &&
    game.turnStartedAt === makingTurnBeforeAction.turnStartedAt &&
    shouldAutoFinishMakingTurn(game)
  ) {
    finishMakingTurn(game, now);
  }

  nextRoom.status = game.phase === "finished" ? "finished" : "active";
  nextRoom.updatedAt = now;
  nextRoom.version += 1;
  return true;
}

function settleCrownTurn(game: GameSnapshot, closing = false) {
  const fight = game.campaign?.crown;
  if (!fight || game.phase!=="making") return;
  const hit = resolveCrownMove(game,storageLimitForGame(game),closing);
  if (hit) pushLog(game,moveName(fight.move!),hit.message);
  if (isBossParty(game)) return;
  const battle = crownBattle(game)!;
  if (battle.result) {
    clearMakingTurnState(game);
    game.phase = "finished";
    game.winner = battle.result === "draw" ? null : battle.result === "win" ? game.players[0].displayName
      : game.players.slice(1).filter(p=>!freed(fight,p.seat)).map(p=>p.displayName).join(" and ");
    pushLog(game, "Master Crown", game.winner ? game.winner+" wins by knockout." : "Double knockout.");
    return;
  }
  for (const player of game.players.slice(1)) {
    if (!freed(fight,player.seat) || (!player.activeRecipes.length && !player.reserve.length)) continue;
    // Remove all legal targets, retaining this seat's UID, points,
    // completed sweets and remaining ally.
    player.activeRecipes = [];
    player.reserve = [];
    if (game.lastCardMovement?.targetPlayerUid===player.uid) game.lastCardMovement=null;
    pushLog(game,"Shard broken",player.displayName+" is free.");
  }
}

function resolveVoidKnockout(game: GameSnapshot) {
  const duel = voidBattle(game);
  if (duel?.rush) duel.boss.displayName = duel.formName;
  if (!duel?.result || game.phase === "finished") return;
  clearMakingTurnState(game);
  game.setupDraft = null;
  game.phase = "finished";
  game.winner = duel.result === "draw" ? null : (duel.result === "win" ? duel.hero : duel.boss).displayName;
  pushLog(game, "The Void", game.winner ? `${game.winner} wins by knockout.` : "Double knockout.");
}

// A human can draft while the AI is choosing its own opening hand.
// Only the AI submits autoChooseOpeningCards for the projected draft seat.
export function usesSubmittingSeat(action: GameAction) {
  return action.type === "aimBoss" || action.type === "resolveCourier" || action.type === "toggleOpeningChoice" || action.type === "confirmOpeningChoice"
    || action.type === "selectToken" || action.type === "arrangeRecipes" || isCheatAction(action);
}

export function isCheatAction(action: GameAction): boolean {
  return action.type.startsWith("cheat");
}

export function activePlayer(game: GameSnapshot): PlayerState {
  return game.players[game.currentPlayerIndex];
}

export function getPlayerByUid(game: GameSnapshot, uid: string): PlayerState | null {
  return game.players.find((player) => player.uid === uid) ?? null;
}

export function setupDraftForPlayer(game: GameSnapshot, playerUid: string): PlayerSetupDraftState | null {
  const setupDraft = game.setupDraft;
  if (!setupDraft) {
    return null;
  }
  const playerDraft = setupDraft.playerDrafts?.find((draft) => draft.playerUid === playerUid);
  if (playerDraft) {
    return playerDraft;
  }
  const legacyPlayer = game.players[setupDraft.playerIndex];
  return legacyPlayer?.uid === playerUid
    ? {
        playerUid,
        choices: setupDraft.choices,
        selectedIds: setupDraft.selectedIds,
        confirmed: false,
      }
    : null;
}

export function pendingSetupDraftPlayers(game: GameSnapshot): PlayerState[] {
  if (!game.setupDraft) {
    return [];
  }
  if (!game.setupDraft.playerDrafts) {
    const player = game.players[game.setupDraft.playerIndex];
    return player ? [player] : [];
  }
  const drafts = game.setupDraft.playerDrafts;
  return game.players.filter(player => drafts.some(draft => !draft.confirmed && draft.playerUid === player.uid));
}

export function isPlacementStep(game: GameSnapshot): boolean {
  return game.phase === "making" && game.turnHand.length > 0;
}

export function hasAvailableMarketPick(game: GameSnapshot): boolean {
  return (
    game.phase === "making" &&
    game.market.length > 0 &&
    game.drawActionsTaken < game.drawAllowance &&
    !(game.gameMode === "classic" && game.turnHand.length > 0)
  );
}

export function canTakeMarketToken(game: GameSnapshot, token: Token): boolean {
  if (!hasAvailableMarketPick(game) || !game.market.some((candidate) => candidate.id === token.id)) {
    return false;
  }
  const freeStorage = storageLimitForGame(game) - activePlayer(game).reserve.length;
  if (token.kind === "ingredient") {
    return freeStorage > 0;
  }
  if (game.gameMode === "classic") {
    return true;
  }
  if (token.helper === "bandana") {
    return freeStorage >= 2;
  }
  if (token.helper === "kirby") {
    const sweptIngredientCount = game.market.filter((candidate) => candidate.kind === "ingredient").length;
    return freeStorage >= sweptIngredientCount;
  }
  return true;
}

export function canEndMakingTurn(game: GameSnapshot): boolean {
  return (
    game.phase === "making" &&
    game.turnHand.every((token) => game.conversionTokenIds.includes(token.id)) &&
    activePlayer(game).reserve.length + game.turnHand.length <= storageLimitForGame(game) &&
    !hasAvailableMarketPick(game)
  );
}

function shouldAutoFinishMakingTurn(game: GameSnapshot): boolean {
  // Until the last turn, even an unmatched pick can be saved for a later recipe.
  if (shouldEndSweetsMaking(game)) return !hasFinalTurnPlay(game);
  if (!canEndMakingTurn(game) || game.conversionTokenIds.length) return false;

  const reserve = activePlayer(game).reserve;
  const open = openIngredientTypes(game);
  if (reserve.some(token => fitsOpenSlot(token, open))) return false;
  // Three otherwise unusable ingredients can still become a playable drop.
  return open.size === 0 || reserve.length < 3;
}

function fitsOpenSlot(token: IngredientToken, open: ReadonlySet<RecipeSlot["type"]>): boolean {
  return token.type === "wild" ? open.size > 0 : open.has(token.type);
}

function hasFinalTurnPlay(game: GameSnapshot): boolean {
  const { reserve } = activePlayer(game);
  const open = openIngredientTypes(game);
  if (reserve.some(token => fitsOpenSlot(token, open))) return true;
  const picked = (token: IngredientToken) => game.pickedThisTurnTokenIds.includes(token.id);
  const refundable = reserve.filter(picked).length;
  const space = storageLimitForGame(game) - reserve.length;
  const canUnstage = space + refundable > 0;
  if (game.turnHand.some(token => fitsOpenSlot(token, open)
      && (canUnstage || !game.conversionTokenIds.includes(token.id)))) return true;

  // A returned pick can be swapped for a match or a helper. It cannot
  // increase the total number of ingredients available for an exchange.
  const picks = Math.max(0, game.drawAllowance - game.drawActionsTaken);
  const canPick = picks + refundable > 0 || (canUnstage && game.turnHand.some(picked));
  const market = game.market.filter((token): token is IngredientToken => token.kind === "ingredient");
  if (canPick && market.some(token => fitsOpenSlot(token, open))) return true;

  // Staged ingredients are already in reserve or hand. With an open slot,
  // any held Universal Drop would already have matched.
  const held = reserve.length + game.turnHand.length;
  const canUseDrop = open.size > 0;
  if (canUseDrop && held + Math.min(picks, market.length) >= 3) return true;
  if (!canPick) return false;

  const enoughForExchange = canUseDrop && held + market.length >= 3;
  return game.market.some(token => {
    if (token.kind !== "helper") return false;
    const helper = token.helper;
    if (helper === "dedede" || helper === "meta") {
      // Both grant three extra picks and may score even after the last slot closes.
      return earlierPlacementBonus(game, helper) > 0 || enoughForExchange;
    }
    if (helper === "bandana") {
      return canUseDrop && (game.gameMode === "classic" || space + refundable >= 2);
    }
    // Kirby sweeps the board in Extended mode. Each pick before taking
    // him can stage one ingredient to make the rest fit in storage.
    return enoughForExchange && (game.gameMode === "classic" || market.length <= space + picks + refundable - 1);
  });
}

export function getSelectedToken(game: GameSnapshot): SelectedTokenState | null {
  if (game.selectedHandTokenId) {
    const handToken = game.turnHand.find((entry) => entry.id === game.selectedHandTokenId);
    if (handToken) {
      return {
        source: "hand",
        token: handToken,
      };
    }
  }

  if (game.selectedReserveTokenId) {
    const reserveToken = activePlayer(game).reserve.find((entry) => entry.id === game.selectedReserveTokenId);
    if (reserveToken) {
      return {
        source: "reserve",
        token: reserveToken,
      };
    }
  }

  return null;
}

export function scoreGuestForPlayer(player: PlayerState, guest: GuestCard, counts = countRecipesByColor(player.completedRecipes)): number {
  if (guest.type === "color") {
    return counts[guest.color] * guest.points;
  }
  if (guest.type === "pair") {
    return Math.min(counts[guest.colors[0]], counts[guest.colors[1]]) * guest.points;
  }
  return (counts[guest.colors[0]] + counts[guest.colors[1]]) * guest.points;
}

// A zero for the active player can still be a useful invitation. Do not
// suggest blocking a rival who has finished drafting or already has this guest.
export function rivalGuestValues(game: GameSnapshot, guest: GuestCard) {
  const remaining = new Set(game.partyQueue.slice(game.partyCursor + 1));
  return game.players.filter(player => player.seat !== game.currentPlayerIndex && remaining.has(player.seat)
    && !player.guests.some(invited => invited.id === guest.id))
    .map(player => ({ name:player.displayName, points:scoreGuestForPlayer(player,guest) }))
    .filter(value => value.points > 0).sort((a,b)=>b.points-a.points);
}

export function countRecipesByColor(completedRecipes: CompletedRecipe[]): Record<SweetColor, number> {
  return completedRecipes.reduce<Record<SweetColor, number>>(
    (totals, recipe) => {
      totals[recipe.color] += 1;
      return totals;
    },
    { pink: 0, blue: 0, yellow: 0, brown: 0 },
  );
}

export function countHearts(completedRecipes: CompletedRecipe[]): number {
  if (completedRecipes.length < 2) return 0;
  let hearts = 0;
  let last = canonicalHeartColors(completedRecipes[0])[1];
  for (let i = 1; i < completedRecipes.length; i++) {
    const [left, right] = canonicalHeartColors(completedRecipes[i]);
    if (last === left) hearts++;
    last = right;
  }
  return hearts;
}

export function describeToken(token: IngredientToken | HelperToken): string {
  if (token.kind === "helper") {
    return HELPERS[token.helper].label;
  }
  return INGREDIENTS[token.type].label;
}

export function buildPartyQueueFromGame(game: GameSnapshot): number[] {
  const order: number[] = [];
  for (let offset = 0; offset < game.players.length; offset += 1) {
    order.push((game.lastCompleterIndex + offset) % game.players.length);
  }

  const remaining = game.players.map((player) => player.guestQuota);
  const queue: number[] = [];
  while (remaining.some((value) => value > 0)) {
    for (const seat of order) {
      if (remaining[seat] > 0) {
        queue.push(seat);
        remaining[seat] -= 1;
      }
    }
  }
  return queue;
}

function assertOpeningActor(game: GameSnapshot, actorUid: string) {
  if (game.phase !== "openingDraft" || !game.setupDraft) {
    throw new RoomLogicError("The opening draft is not active.");
  }
  const actorDraft = setupDraftForPlayer(game, actorUid);
  if (!actorDraft || actorDraft.confirmed) {
    throw new RoomLogicError("Your opening sweets are already locked in.");
  }
}

function assertCurrentPlayer(game: GameSnapshot, actorUid: string, expectedPhase: "making" | "party") {
  if (game.phase !== expectedPhase) {
    throw new RoomLogicError(`The game is not in the ${expectedPhase} phase.`);
  }
  if (game.players[game.currentPlayerIndex].uid !== actorUid) {
    throw new RoomLogicError("It is not your turn.");
  }
}

function assertHost(room: RoomState, actorUid: string) {
  if (room.hostUid !== actorUid) {
    throw new RoomLogicError("Only the room host can use cheats.");
  }
}

function toggleDraftChoice(game: GameSnapshot, actorUid: string, cardId: string) {
  const draft = setupDraftForPlayer(game, actorUid);
  if (!game.setupDraft || !draft) {
    throw new RoomLogicError("No opening choices are active.");
  }
  if (!draft.choices.some((card) => card.instanceId === cardId)) {
    throw new RoomLogicError("That opening sweet is no longer available.");
  }

  const selected = new Set(draft.selectedIds);
  if (selected.has(cardId)) {
    selected.delete(cardId);
  } else if (selected.size < 2) {
    selected.add(cardId);
  }
  draft.selectedIds = [...selected];
  syncSetupDraftProjection(game);
}

function confirmOpeningChoice(game: GameSnapshot, actorUid: string, now: number) {
  const draft = setupDraftForPlayer(game, actorUid);
  if (!game.setupDraft || !draft || draft.selectedIds.length !== 2) {
    throw new RoomLogicError("Choose 2 opening sweets before confirming.");
  }

  const player = getPlayerByUid(game, actorUid);
  if (!player) {
    throw new RoomLogicError("That player is no longer in the game.");
  }
  const kept = draft.choices.filter((card) => draft.selectedIds.includes(card.instanceId));
  if (kept.length !== 2) {
    throw new RoomLogicError("Choose 2 opening sweets before confirming.");
  }
  const returned = draft.choices.filter((card) => !draft.selectedIds.includes(card.instanceId));

  player.activeRecipes = kept;
  game.setupReturnedRecipes.push(...returned.map((card) => cloneDefinition(card)));
  draft.confirmed = true;
  pushLog(game, "Opening hand ready", `${player.displayName} locked in 2 opening sweets.`);

  if (pendingSetupDraftPlayers(game).length > 0) {
    syncSetupDraftProjection(game);
    return;
  }

  // Count the opening choices toward the boss deck size. Undrafted sweets
  // go into the replacement pile just as at an ordinary Classic table.
  const extraCards = isBossParty(game) ? bossDeckSize(game.campaign!.id) - 3 * game.players.length
    : game.gameMode === "extended" || isVoidDuel(game) || game.campaign?.crown ? game.recipeDeck.length : 0;
  const mainDeck = [...game.recipeDeck.slice(0, extraCards), ...game.setupReturnedRecipes];
  game.recipeDeck = shuffleDefinitions(game, mainDeck);
  game.setupReturnedRecipes = [];
  const humanPlayerIndexes = game.players.flatMap((candidate, index) =>
    candidate.controller === "human" ? [index] : [],
  );
  const startingPlayerRoll = randomInt(game.rngSeed, humanPlayerIndexes.length);
  game.rngSeed = startingPlayerRoll.seed;
  game.currentPlayerIndex = humanPlayerIndexes[startingPlayerRoll.value] ?? 0;
  game.setupDraft = null;
  beginMakingTurn(game, now);
  pushLog(
    game,
    humanPlayerIndexes.length > 1 ? "Random human starter" : "Human starter",
    `${activePlayer(game).displayName} was chosen to start taking ingredients from the main board.`,
  );
}

export function defaultOpeningCardIds(choices: readonly RecipeCard[]) {
  return [...choices]
    .sort((left, right) => right.points - left.points || left.name.localeCompare(right.name))
    .slice(0, 2)
    .map((recipe) => recipe.instanceId);
}

function autoChooseOpeningCards(game: GameSnapshot, actorUid: string, now: number, requestedCardIds?: string[]) {
  const draft = setupDraftForPlayer(game, actorUid);
  if (!game.setupDraft || !draft) {
    throw new RoomLogicError("The opening sweet draft is not active.");
  }

  draft.selectedIds = requestedCardIds !== undefined
    ? [...requestedCardIds]
    : defaultOpeningCardIds(draft.choices);
  syncSetupDraftProjection(game);
  confirmOpeningChoice(game, actorUid, now);
}

function dealSetupChoices(game: GameSnapshot) {
  const playerDrafts: PlayerSetupDraftState[] = game.players.map((player) => ({
    playerUid: player.uid,
    choices: drawRecipes(game, 3),
    selectedIds: [],
    confirmed: false,
  }));
  const firstDraft = playerDrafts[0];
  game.setupDraft = {
    playerIndex: 0,
    choices: firstDraft?.choices ?? [],
    selectedIds: [],
    playerDrafts,
  };
  syncSetupDraftProjection(game);
  pushLog(game, "Opening hands", "Every player is choosing 2 sweets from their own 3 opening cards.");
}

function syncSetupDraftProjection(game: GameSnapshot) {
  const setupDraft = game.setupDraft;
  if (!setupDraft?.playerDrafts) {
    return;
  }
  const nextDraft = setupDraft.playerDrafts.find((draft) => {
    const player = getPlayerByUid(game, draft.playerUid);
    return !draft.confirmed && player?.controller === "ai";
  }) ?? setupDraft.playerDrafts.find((draft) => !draft.confirmed);
  if (!nextDraft) {
    return;
  }
  const nextPlayerIndex = game.players.findIndex((player) => player.uid === nextDraft.playerUid);
  setupDraft.playerIndex = Math.max(0, nextPlayerIndex);
  setupDraft.choices = nextDraft.choices;
  setupDraft.selectedIds = nextDraft.selectedIds;
  game.currentPlayerIndex = setupDraft.playerIndex;
}

function beginMakingTurn(game: GameSnapshot, now: number) {
  const player = activePlayer(game);
  const soulMelterExBonus = !isBossParty(game) && player.controller === "ai" && normalizeAiDifficulty(player.aiDifficulty) === "soul-melter-ex" ? 1 : 0;
  game.phase = "making";
  game.turnHand = [];
  game.selectedHandTokenId = null;
  game.selectedReserveTokenId = null;
  game.drawAllowance = crownPicks(game) + soulMelterExBonus + beamPicks(game);
  game.drawActionsTaken = 0;
  game.pickedThisTurnTokenIds = [];
  game.turnPlacements = [];
  game.conversionTokenIds = [];
  game.turnStartedAt = now;
  game.helperEffect = { turnBonusHelper: null, notes: [] };
  game.usedHelpers = [];
  if (game.campaign?.voidMagic) castVoidSpell(game, storageLimitForGame(game));
  if (game.campaign?.crown) armCrownMove(game,storageLimitForGame(game));

  if (soulMelterExBonus > 0) {
    game.helperEffect.notes.push("Soul Melter EX grants 1 forbidden extra market pick.");
    pushLog(game, "Soul Melter EX", `${player.displayName} turned up the heat and gained 1 extra market pick.`);
  }
}

function takeMarketToken(game: GameSnapshot, tokenId: string) {
  if (game.phase !== "making") {
    throw new RoomLogicError("The cooking phase is not active.");
  }
  assertClassicIngredientResolved(game);
  if (game.drawActionsTaken >= game.drawAllowance) {
    throw new RoomLogicError("This turn already used every center-board pick.");
  }

  const marketToken = game.market.find((token) => token.id === tokenId);
  if (marketToken?.kind === "ingredient" && activePlayer(game).reserve.length >= storageLimitForGame(game)) {
    throw new RoomLogicError("The Table is full. Place this ingredient on a sweet instead.");
  }
  if (marketToken?.kind === "helper" && !canTakeMarketToken(game, marketToken)) {
    throw new RoomLogicError("Storage does not have enough room for that helper's ingredients.");
  }

  const token = removeById(game.market, tokenId);
  if (!token) {
    throw new RoomLogicError("That token is no longer on the main board.");
  }
  // In Classic the helper is one of the chips taken, even when it grants more picks.
  if (token.kind === "ingredient" || game.gameMode === "classic") {
    game.drawActionsTaken += 1;
  }

  if (token.kind === "helper") {
    applyHelper(game, token);
    game.usedHelpers.push(token);
  } else {
    addTokenToReserve(game, game.gameMode === "classic" ? stripTurnBonus(token) : token);
    game.pickedThisTurnTokenIds.push(token.id);
    pushLog(game, "Collected", `${activePlayer(game).displayName} took ${INGREDIENTS[token.type].label}.`);
  }

  if (token.kind === "helper" && token.helper === "kirby") {
    if (game.gameMode === "classic") {
      game.drawAllowance = game.drawActionsTaken + game.market.length;
      pushLog(game, "Kirby helped", `${activePlayer(game).displayName} must now use every remaining ingredient one at a time.`);
    } else {
      const swept = game.market.splice(0, game.market.length);
      for (const item of swept) {
        if (item.kind === "ingredient") {
          addTokenToReserve(game, item);
          game.pickedThisTurnTokenIds.push(item.id);
        } else {
          game.usedHelpers.push(item);
        }
      }
      pushLog(game, "Kirby helped", `${activePlayer(game).displayName} scooped up the rest of the board.`);
      game.drawActionsTaken = game.drawAllowance;
    }
  }

}

function takeAndPlaceMarketToken(game: GameSnapshot, tokenId: string, playerUid: string, recipeId: string, slotId: string) {
  if (game.phase !== "making") {
    throw new RoomLogicError("The cooking phase is not active.");
  }
  assertClassicIngredientResolved(game);
  if (game.drawActionsTaken >= game.drawAllowance) {
    throw new RoomLogicError("This turn already used every center-board pick.");
  }

  const token = removeById(game.market, tokenId);
  if (!token) {
    throw new RoomLogicError("That token is no longer on the main board.");
  }
  if (token.kind === "helper") {
    game.market.push(token);
    throw new RoomLogicError("Helpers cannot be placed on sweets.");
  }

  game.drawActionsTaken += 1;
  placeLooseToken(game, token, playerUid, recipeId, slotId, true);
}

function takeAndStageMarketToken(game: GameSnapshot, tokenId: string) {
  if (game.phase !== "making") {
    throw new RoomLogicError("The cooking phase is not active.");
  }
  assertClassicIngredientResolved(game);
  if (game.drawActionsTaken >= game.drawAllowance) {
    throw new RoomLogicError("This turn already used every center-board pick.");
  }
  if (game.conversionTokenIds.length >= 3) {
    throw new RoomLogicError("The universal drop area already has 3 ingredients.");
  }

  const token = removeById(game.market, tokenId);
  if (!token) {
    throw new RoomLogicError("That token is no longer on the main board.");
  }
  if (token.kind === "helper") {
    game.market.push(token);
    throw new RoomLogicError("Helpers cannot be exchanged for a Universal Drop.");
  }
  if (token.type === "wild") {
    game.market.push(token);
    throw new RoomLogicError("Universal Drops cannot be exchanged for another Universal Drop.");
  }

  game.drawActionsTaken += 1;
  const stagedToken = token;
  if (game.gameMode === "classic") {
    if (activePlayer(game).reserve.length >= storageLimitForGame(game)) {
      game.market.push(token);
      game.drawActionsTaken -= 1;
      throw new RoomLogicError("The Table is full.");
    }
    addTokenToReserve(game, stripTurnBonus(stagedToken));
    game.pickedThisTurnTokenIds.push(stagedToken.id);
    clearSelectedTokenIds(game);
    pushLog(game, "Stored", `${activePlayer(game).displayName} placed ${describeToken(stagedToken)} on the Table.`);
    return;
  }
  game.turnHand.push(stagedToken);
  game.pickedThisTurnTokenIds.push(stagedToken.id);
  game.conversionTokenIds.push(stagedToken.id);
  clearSelectedTokenIds(game);
  pushLog(game, "Staged", `${activePlayer(game).displayName} moved ${describeToken(stagedToken)} straight to the universal drop area.`);
}

function storeHandToken(game: GameSnapshot, tokenId: string) {
  if (game.phase !== "making") {
    throw new RoomLogicError("You can only store ingredients during the cooking phase.");
  }

  if (!game.turnHand.some((token) => token.id === tokenId)) {
    throw new RoomLogicError("That top-row ingredient is no longer available.");
  }
  if (game.conversionTokenIds.includes(tokenId)) {
    throw new RoomLogicError("Move that ingredient out of the universal drop area first.");
  }

  if (activePlayer(game).reserve.length >= storageLimitForGame(game)) {
    throw new RoomLogicError("Storage is full.");
  }

  const token = removeById(game.turnHand, tokenId);
  if (!token) {
    throw new RoomLogicError("That ingredient is no longer in the top row.");
  }

  clearTokenSelectionIfMatches(game, "hand", tokenId);
  addTokenToReserve(game, stripTurnBonus(token));
  selectNextClassicHandToken(game);
  pushLog(game, "Stored", `${activePlayer(game).displayName} saved ${describeToken(token)} for a later turn.`);
}

function storeSelectedToken(game: GameSnapshot) {
  if (game.phase !== "making") {
    throw new RoomLogicError("You can only store ingredients during the cooking phase.");
  }

  const selected = getSelectedToken(game);
  if (!selected || selected.source !== "hand") {
    throw new RoomLogicError("Select a top-row ingredient to store.");
  }

  storeHandToken(game, selected.token.id);
  if (game.gameMode !== "classic") {
    clearSelectedTokenIds(game);
  }
}

function keepSelectedInStorage(game: GameSnapshot, tokenId?: string) {
  const token = activePlayer(game).reserve.find(token => token.id === tokenId);
  const selected = token ? { source: "reserve", token } : getSelectedToken(game);
  if (!selected || selected.source !== "reserve") {
    throw new RoomLogicError("Select a storage ingredient first.");
  }

  const tokenIndex = activePlayer(game).reserve.findIndex((token) => token.id === selected.token.id);
  if (tokenIndex < 0) {
    throw new RoomLogicError("That storage ingredient is no longer available.");
  }

  activePlayer(game).reserve[tokenIndex] = stripTurnBonus(activePlayer(game).reserve[tokenIndex]);
  game.pickedThisTurnTokenIds = game.pickedThisTurnTokenIds.filter((tokenId) => tokenId !== selected.token.id);
  clearSelectedTokenIds(game);
  pushLog(game, "Stored", `${activePlayer(game).displayName} kept ${describeToken(selected.token)} in storage.`);
}

function returnSelectedToken(game: GameSnapshot) {
  if (game.phase !== "making") {
    throw new RoomLogicError("You can only return ingredients during the cooking phase.");
  }

  const selected = getSelectedToken(game);
  if (!selected) {
    throw new RoomLogicError("Choose a token to return first.");
  }

  returnToken(game, selected.source, selected.token.id);
}

function returnToken(game: GameSnapshot, source: TokenSource, tokenId: string) {
  if (game.phase !== "making") {
    throw new RoomLogicError("You can only return ingredients during the cooking phase.");
  }

  if (source === "hand") {
    const token = removeById(game.turnHand, tokenId);
    if (!token) {
      throw new RoomLogicError("That ingredient is no longer in the top row.");
    }
    pushLog(game, "Returned", `${activePlayer(game).displayName} returned ${describeToken(token)} to the supply.`);
  } else {
    const token = removeById(activePlayer(game).reserve, tokenId);
    if (!token) {
      throw new RoomLogicError("That token is no longer in reserve.");
    }
    const pickedThisTurn = game.pickedThisTurnTokenIds.includes(token.id);
    if (pickedThisTurn) {
      game.market.push(stripTurnBonus(token));
      game.drawActionsTaken = Math.max(0, game.drawActionsTaken - 1);
      game.pickedThisTurnTokenIds = game.pickedThisTurnTokenIds.filter((entry) => entry !== token.id);
      pushLog(game, "Returned", `${activePlayer(game).displayName} put ${describeToken(token)} back on the main board.`);
      if (game.campaign?.crown) refundCrownPick(game,token.id);
      if (game.campaign?.voidMagic) {
        const spell = resolveVoidPick(game, token.id, storageLimitForGame(game), true);
        if (spell) pushLog(game, spellName[spell.kind], spellHint(spell) + ".");
      }
    } else {
      activePlayer(game).reserve.push(token);
      pushLog(game, "Kept", `${activePlayer(game).displayName} kept ${describeToken(token)} in storage.`);
    }
  }

  game.conversionTokenIds = game.conversionTokenIds.filter((entry) => entry !== tokenId);
  clearSelectedTokenIds(game);
  selectNextClassicHandToken(game);
}

function stageConversionToken(game: GameSnapshot, tokenId: string) {
  if (game.gameMode === "classic") {
    throw new RoomLogicError("Classic Mode exchanges the three ingredients already on the Table.");
  }
  if (game.conversionTokenIds.includes(tokenId)) {
    return;
  }
  if (game.conversionTokenIds.length >= 3) {
    throw new RoomLogicError("The universal drop area already has 3 ingredients.");
  }
  const token = activePlayer(game).reserve.find((entry) => entry.id === tokenId);
  if (!token) {
    throw new RoomLogicError("That ingredient is no longer in storage.");
  }
  if (token.type === "wild") {
    throw new RoomLogicError("Universal Drops cannot be exchanged for another Universal Drop.");
  }

  game.conversionTokenIds.push(tokenId);
  clearTokenSelectionIfMatches(game, "reserve", tokenId);
}

function unstageConversionToken(game: GameSnapshot, tokenId: string) {
  const looseToken = game.turnHand.find((token) => token.id === tokenId);
  if (looseToken) {
    if (activePlayer(game).reserve.length >= storageLimitForGame(game)) {
      throw new RoomLogicError("Storage is full. Use ingredients on sweets before moving this ingredient into storage.");
    }
    const token = removeById(game.turnHand, tokenId);
    if (token) {
      activePlayer(game).reserve.push(stripTurnBonus(token));
      pushLog(game, "Stored", `${activePlayer(game).displayName} moved ${describeToken(token)} from the universal drop area into storage.`);
    }
  }
  game.conversionTokenIds = game.conversionTokenIds.filter((entry) => entry !== tokenId);
}

function convertReserve(game: GameSnapshot) {
  const exchangeTokenIds =
    game.gameMode === "classic"
      ? activePlayer(game).reserve.map((token) => token.id)
      : [...game.conversionTokenIds];
  if (exchangeTokenIds.length !== 3) {
    throw new RoomLogicError(game.gameMode === "classic" ? "Fill all 3 Table spaces first." : "Place 3 ingredients in the universal drop area first.");
  }

  const stagedTokens = exchangeTokenIds.map(
    (tokenId) =>
      activePlayer(game).reserve.find((token) => token.id === tokenId) ??
      game.turnHand.find((token) => token.id === tokenId),
  );
  if (stagedTokens.some((token) => token?.type === "wild")) {
    throw new RoomLogicError("Universal Drops cannot be exchanged for another Universal Drop.");
  }

  const reserveTokenCount = exchangeTokenIds.filter((tokenId) =>
    activePlayer(game).reserve.some((token) => token.id === tokenId),
  ).length;
  if (activePlayer(game).reserve.length - reserveTokenCount >= storageLimitForGame(game)) {
    throw new RoomLogicError("Storage is full. Use ingredients on sweets before collecting the Universal Drop.");
  }

  const spent = exchangeTokenIds.map(
    (tokenId) => removeById(activePlayer(game).reserve, tokenId) ?? removeById(game.turnHand, tokenId),
  );
  if (spent.some((token) => !token)) {
    game.conversionTokenIds = [];
    throw new RoomLogicError("One of those ingredients is no longer in storage.");
  }
  game.conversionTokenIds = [];
  activePlayer(game).reserve.push(makeIngredientToken(game, "wild"));
  game.selectedReserveTokenId = null;
  pushLog(game, "Converted reserve", `${activePlayer(game).displayName} traded 3 reserve materials for 1 universal drop.`);
}

function placeToken(game: GameSnapshot, source: TokenSource, tokenId: string, playerUid: string, recipeId: string, slotId: string) {
  if (game.phase !== "making") {
    throw new RoomLogicError("You can only place ingredients during the cooking phase.");
  }
  if (game.gameMode === "classic" && source === "reserve" && game.turnHand.length > 0) {
    throw new RoomLogicError("Resolve the current ingredient before using one from the Table.");
  }

  const sourceList = source === "hand" ? game.turnHand : activePlayer(game).reserve;
  const token = sourceList.find((entry) => entry.id === tokenId);
  if (!token) {
    throw new RoomLogicError("That token is no longer available.");
  }

  placeTokenFromSource(game, source, token, playerUid, recipeId, slotId);
  if (source === "hand") {
    selectNextClassicHandToken(game);
  }
}

function placeSelectedToken(game: GameSnapshot, playerUid: string, recipeId: string, slotId: string) {
  if (game.phase !== "making") {
    throw new RoomLogicError("You can only place ingredients during the cooking phase.");
  }

  const selected = getSelectedToken(game);
  if (!selected) {
    throw new RoomLogicError("Select a token to place first.");
  }

  placeTokenFromSource(game, selected.source, selected.token, playerUid, recipeId, slotId);
  clearSelectedTokenIds(game);
  selectNextClassicHandToken(game);
}

function placeTokenFromSource(
  game: GameSnapshot,
  source: TokenSource,
  token: IngredientToken,
  playerUid: string,
  recipeId: string,
  slotId: string,
) {
  if (game.conversionTokenIds.includes(token.id)) {
    throw new RoomLogicError("Move that ingredient out of the universal drop area first.");
  }

  const player = getPlayerByUid(game, playerUid);
  const recipe = player?.activeRecipes.find((entry) => entry.instanceId === recipeId);
  const slot = recipe?.slots.find((entry) => entry.slotId === slotId);
  if (!player || !recipe || !slot || slot.filled || !canTokenFillSlot(token, slot)) {
    throw new RoomLogicError("That ingredient cannot be placed there.");
  }

  const sourceList = source === "hand" ? game.turnHand : activePlayer(game).reserve;
  const placedToken = removeById(sourceList, token.id);
  if (!placedToken) {
    throw new RoomLogicError("That token is no longer available.");
  }

  clearTokenSelectionIfMatches(game, source, token.id);
  const pickedThisTurn = game.pickedThisTurnTokenIds.includes(placedToken.id);
  game.pickedThisTurnTokenIds = game.pickedThisTurnTokenIds.filter((entry) => entry !== placedToken.id);
  placeLooseToken(game, placedToken, playerUid, recipeId, slotId, pickedThisTurn);
}

function placeLooseToken(
  game: GameSnapshot,
  placedToken: IngredientToken,
  playerUid: string,
  recipeId: string,
  slotId: string,
  pickedThisTurn: boolean,
) {
  const player = getPlayerByUid(game, playerUid);
  const recipe = player?.activeRecipes.find((entry) => entry.instanceId === recipeId);
  const slot = recipe?.slots.find((entry) => entry.slotId === slotId);
  if (!player || !recipe || !slot || slot.filled || !canTokenFillSlot(placedToken, slot)) {
    throw new RoomLogicError("That ingredient cannot be placed there.");
  }

  slot.filled = { tokenId: placedToken.id, type: placedToken.type, usedWild: placedToken.type === "wild" };
  const redRequirement = isRedRequirement(recipe, slot.type);
  if (game.campaign?.crown?.move?.castle) noteCastlePlacement(game,player.seat,recipe,placedToken.type);
  if (player.seat > 0 && isBossParty(game)) noteBossGift(game,player.seat,redRequirement);
  const turnBonusHelper = pickedThisTurn ? game.helperEffect.turnBonusHelper : null;
  if (pickedThisTurn) {
    game.turnPlacements.push({
      tokenId: placedToken.id,
      targetPlayerUid: player.uid,
      redRequirement,
    });
  }

  if (player.uid === activePlayer(game).uid) {
    pushLog(game, "Placed", `${player.displayName} added ${INGREDIENTS[placedToken.type].label} to ${recipe.name}.`);
    
  }

  if (player.uid === activePlayer(game).uid && turnBonusHelper === "dedede") {
    player.score += 2;
    pushLog(game, "Dedede bonus", `${player.displayName} scored 2 points for an ingredient taken this turn.`);
  }

  const points = giftPoints(game, player.seat, recipe, slot, pickedThisTurn);
  if (points) {
    const actor = activePlayer(game);
    actor.score += points;
    const who = game.campaign && !actor.seat ? "" : actor.displayName + " ";
    const ingredient = placedToken.type === "wild" ? "a Drop" : placedToken.type === "berry" ? "berries" : placedToken.type;
    const summary = `${who}+${points} for gifting ${ingredient} to ${player.displayName}`;
    pushLog(game, "Helpful hand", `${summary} · ${recipe.name}.`, summary);
  }

  if (recipe.slots.every((entry) => entry.filled)) {
    completeRecipe(game, player, recipe, points);
    return;
  }
}

function completeRecipe(game: GameSnapshot, player: PlayerState, recipe: RecipeCard, gift = 0) {
  const heart = !game.campaign?.rush && linksTo(player.completedRecipes.at(-1),recipe);
  player.score += recipe.points;
  player.completedRecipes.push({
    id: recipe.id,
    name: recipe.name,
    color: recipe.color,
    points: recipe.points,
    friends: recipe.friends,
  });
  player.hearts = countHearts(player.completedRecipes);
  game.lastCompleterIndex = player.seat;

  player.activeRecipes = player.activeRecipes.filter((entry) => entry.instanceId !== recipe.instanceId);
  const replacement = drawRecipes(game, 1)[0];
  if (replacement) {
    player.activeRecipes.push(replacement);
    game.lastCardMovement = {
      id: nextStableId(game, "card-move"),
      kind: "sweet",
      source: "sweetDeck",
      cardId: replacement.id,
      cardName: replacement.name,
      targetPlayerUid: player.uid,
      targetInstanceId: replacement.instanceId,
    };
  }

  const actor = activePlayer(game);
  const giver = game.campaign && !actor.seat ? "You" : actor.displayName;
  const owner = game.campaign && !player.seat ? "You" : player.displayName;
  const summary = (gift ? `${giver} +${gift} · ` : "") + `${owner} +${recipe.points}` + (heart ? " · ♥ +1 invite" : "");
  pushLog(game, "Completed", `${summary} · ${recipe.name}.`, gift || heart ? summary : undefined);
}

function endTurn(game: GameSnapshot, now: number) {
  if (game.phase !== "making") {
    throw new RoomLogicError("The cooking phase is not active.");
  }
  if (game.turnHand.some((token) => !game.conversionTokenIds.includes(token.id))) {
    throw new RoomLogicError("Place or return every loose ingredient first.");
  }
  if (hasAvailableMarketPick(game)) {
    throw new RoomLogicError("Take every required ingredient before ending the turn.");
  }

  storeStagedHandTokens(game);
  finishMakingTurn(game, now);
}

export function canPassBlockedTurn(game: GameSnapshot): boolean {
  if (game.phase !== "making" || game.drawActionsTaken >= game.drawAllowance) {
    return false;
  }
  if (game.gameMode === "classic" && game.turnHand.length > 0) {
    return false;
  }

  const hasStorage = activePlayer(game).reserve.length < storageLimitForGame(game);
  const canStage = game.gameMode === "extended" && game.conversionTokenIds.length < 3;
  let openSlots;
  for (const token of game.market) {
    if (token.kind === "helper") {
      if (canTakeMarketToken(game, token)) return false;
    } else {
      if (hasStorage || (canStage && token.type !== "wild")) return false;
      if (fitsOpenSlot(token, openSlots ??= openIngredientTypes(game))) return false;
    }
  }
  return true;
}

function passBlockedTurn(game: GameSnapshot, now: number) {
  if (!canPassBlockedTurn(game)) {
    throw new RoomLogicError("A legal cooking action is still available.");
  }
  const playerName = activePlayer(game).displayName;
  clearMakingTurnState(game);
  finishMakingTurn(game, now, `${playerName} passed because the public board offered no legal action.`);
}

function timeoutMakingTurn(game: GameSnapshot, expectedTurnStartedAt: number, turnDurationMs: number, now: number): boolean {
  if (!canTimeoutMakingTurn(game, expectedTurnStartedAt, turnDurationMs, now)) {
    return false;
  }

  storeStagedHandTokens(game);
  const player = activePlayer(game);
  const stopReason = `${player.displayName}'s timer expired. The turn advanced with every chosen ingredient resolved.`;
  finishMakingTurn(game, now, stopReason);
  return true;
}

function canTimeoutMakingTurn(game: GameSnapshot, expectedTurnStartedAt: number, turnDurationMs: number, now: number): boolean {
  return !(
    game.phase !== "making" ||
    game.turnStartedAt !== expectedTurnStartedAt ||
    !Number.isFinite(turnDurationMs) ||
    turnDurationMs <= 0 ||
    now < game.turnStartedAt + turnDurationMs
  );
}

function storeStagedHandTokens(game: GameSnapshot) {
  const stagedTokens = game.turnHand.filter((token) => game.conversionTokenIds.includes(token.id));
  if (!stagedTokens.length) {
    return;
  }
  if (activePlayer(game).reserve.length + stagedTokens.length > storageLimitForGame(game)) {
    throw new RoomLogicError("Storage is full. Use ingredients on sweets before ending your turn.");
  }

  const stagedIds = new Set(stagedTokens.map((token) => token.id));
  game.turnHand = game.turnHand.filter((token) => !stagedIds.has(token.id));
  activePlayer(game).reserve.push(...stagedTokens.map(stripTurnBonus));
  game.conversionTokenIds = game.conversionTokenIds.filter((tokenId) => !stagedIds.has(tokenId));
  pushLog(
    game,
    "Exchange cleared",
    `${activePlayer(game).displayName} moved ${stagedTokens.length} unexchanged ingredient${stagedTokens.length === 1 ? "" : "s"} into storage.`,
  );
}

function finishMakingTurn(game: GameSnapshot, now: number, stopReason?: string) {
  const spellMessage = finishVoidSpell(game);
  const fight = game.campaign?.crown;
  if (fight) {
    settleCrownTurn(game,true);
    if (game.phase==="finished") return;
    if (fight.buried) {
      game.market.push(...fight.buried);
      delete fight.buried;
    }
  }
  clearMakingTurnState(game);

  const partyReady = (!fight || isBossParty(game)) && shouldEndSweetsMaking(game);
  const spell = game.campaign?.voidMagic?.spell;
  // Thorns still score on the final turn. A cooking pick cannot carry
  // across the transition to invitations.
  if (spellMessage && spell && !(partyReady && spell.kind === "beam")) {
    pushLog(game, spellName[spell.kind], spellMessage);
  }

  if (partyReady) {
    clearUsedHelpers(game);
    startPartyPhase(game);
    return;
  }

  refillMarket(game);
  clearUsedHelpers(game);
  do {
    game.currentPlayerIndex = (game.currentPlayerIndex + 1) % game.players.length;
  } while (fight && !isBossParty(game) && freed(fight,game.currentPlayerIndex));
  beginMakingTurn(game, now);
  if (stopReason) {
    pushLog(game, "Turn ended", stopReason);
  }
  pushLog(game, "Next turn", `${activePlayer(game).displayName} starts drawing ingredients.`);
}

function clearMakingTurnState(game: GameSnapshot) {
  game.turnHand.length = 0;
  clearSelectedTokenIds(game);
  game.conversionTokenIds = [];
  game.helperEffect.turnBonusHelper = null;
  game.pickedThisTurnTokenIds = [];
  game.turnPlacements = [];
  game.turnStartedAt = 0;
}

function startPartyPhase(game: GameSnapshot) {
  game.phase = "party";
  game.turnHand = [];
  clearSelectedTokenIds(game);
  game.conversionTokenIds = [];

  for (const player of game.players) {
    player.hearts = countHearts(player.completedRecipes);
    const extra = isBossParty(game) && player.seat === 1 ? game.campaign?.crown?.invitations ?? 0 : 0;
    player.guestQuota = Math.min(GUEST_LIBRARY.length, 3 + player.hearts + extra);
  }

  game.partyQueue = buildPartyQueueFromGame(game);
  game.partyCursor = 0;
  prepareGuestTurn(game);
  pushLog(game, "Sweets party", `${activePlayer(game).displayName} drafts first because they completed the last sweet.`);
}

function prepareGuestTurn(game: GameSnapshot) {
  while (game.partyCursor < game.partyQueue.length) {
    game.currentPlayerIndex = game.partyQueue[game.partyCursor];
    if (!game.openGuests.length && !game.guestDeck.length && !game.heldGuests?.length) {
      game.guestDeck = shuffleGuests(game, GUEST_LIBRARY);
      pushLog(game, "Guest deck", "All guests have been invited. A fresh deck is ready for the remaining invitations.");
    }
    dealGuestChoices(game);
    if (game.openGuests.length) return;
    // A restored draft may have no legal guest for this seat.
    game.partyCursor++;
  }
  finishGame(game);
}

function pickGuest(game: GameSnapshot, guestId: string | "blind") {
  if (game.phase !== "party") {
    throw new RoomLogicError("Guest drafting has not started.");
  }

  let guest: GuestCard | null = null;
  let sourceIndex: number | undefined;
  if (guestId === "blind") {
    guest = game.guestDeck.shift() ?? null;
  } else {
    sourceIndex = game.openGuests.findIndex((entry) => entry.instanceId === guestId);
    guest = removeGuestByInstanceId(game.openGuests, guestId);
  }

  if (!guest) {
    throw new RoomLogicError("That guest is no longer available.");
  }
  if (game.players.some((player) => player.guests.some((invited) => invited.instanceId === guest?.instanceId))) {
    throw new RoomLogicError("That unique guest has already joined the party.");
  }

  const recipient = activePlayer(game);
  if (recipient.guests.some(invited => invited.id === guest.id)) {
    throw new RoomLogicError("You already invited that guest.");
  }
  recipient.guests.push(guest);
  game.lastCardMovement = {
    id: nextStableId(game, "card-move"),
    kind: "guest",
    source: guestId === "blind" ? "guestDeck" : "openGuest",
    ...(sourceIndex === undefined || sourceIndex < 0 ? {} : { sourceIndex }),
    cardId: guest.id,
    cardName: guest.name,
    targetPlayerUid: recipient.uid,
    targetInstanceId: guest.instanceId,
  };
  pushLog(game, "Guest invited", `${recipient.displayName} invited ${guest.name}.`);

  game.partyCursor += 1;
  prepareGuestTurn(game);
}

function finishGame(game: GameSnapshot) {
  game.phase = "finished";

  for (const player of game.players) {
    const counts = countRecipesByColor(player.completedRecipes);
    const guestPoints = player.guests.reduce((sum, guest) => sum + scoreGuestForPlayer(player, guest, counts), 0);
    player.guestScore = guestPoints;
    player.score += guestPoints;
  }

  const winners = updateWinner(game);
  const highScore = winners[0]?.score ?? 0;
  pushLog(game, "Party scored", `${game.winner} win${winners.length === 1 ? "s" : ""} with ${formatCount(highScore, "point")}.`);
  
}

function updateWinner(game: GameSnapshot): PlayerState[] {
  const highScore = Math.max(...game.players.map((player) => player.score));
  const winners = game.players.filter((player) => player.score === highScore);
  game.winner = winners.map((player) => player.displayName).join(" and ");
  return winners;
}

function cheatAddIngredient(game: GameSnapshot, playerUid: string, ingredient: IngredientType, count: number) {
  const player = getPlayerByUid(game, playerUid);
  if (!player) {
    throw new RoomLogicError("That player is not in this game.");
  }

  const targetCount = Math.max(1, Math.min(12, Math.floor(count)));
  let added = 0;
  while (added < targetCount && player.reserve.length < storageLimitForGame(game)) {
    player.reserve.push(makeIngredientToken(game, ingredient));
    added += 1;
  }

  if (added === 0) {
    throw new RoomLogicError("That storage is full.");
  }
  pushLog(game, "Cheat", `${player.displayName} gained ${added} ${INGREDIENTS[ingredient].label}.`);
}

function cheatAddScore(game: GameSnapshot, playerUid: string, points: number) {
  const player = getPlayerByUid(game, playerUid);
  if (!player) {
    throw new RoomLogicError("That player is not in this game.");
  }
  const delta = Math.max(-99, Math.min(99, Math.floor(points)));
  player.score = Math.max(0, player.score + delta);
  if (game.phase === "finished") {
    updateWinner(game);
  }
  pushLog(game, "Cheat", `${player.displayName}'s score changed by ${delta}.`);
}

function cheatSetScore(game: GameSnapshot, playerUid: string, score: number) {
  const player = getPlayerByUid(game, playerUid);
  if (!player) {
    throw new RoomLogicError("That player is not in this game.");
  }
  const nextScore = Math.max(0, Math.min(999, Math.floor(score)));
  player.score = nextScore;
  if (game.phase === "finished") {
    updateWinner(game);
  }
  pushLog(game, "Cheat", `${player.displayName}'s score is now ${nextScore}.`);
}

function cheatAddRecipe(game: GameSnapshot, playerUid: string, recipeId: string, instanceId?: string) {
  if (game.phase !== "making") {
    throw new RoomLogicError("Sweet card training is available during sweets making.");
  }
  const player = getPlayerByUid(game, playerUid);
  if (!player) {
    throw new RoomLogicError("That player is not in this game.");
  }
  if (player.activeRecipes.length >= 2) {
    throw new RoomLogicError("That cooking board already has 2 sweets.");
  }
  if (instanceId && game.players.some((entry) => entry.activeRecipes.some((recipe) => recipe.instanceId === instanceId))) {
    throw new RoomLogicError("That sweet card is already on a cooking board.");
  }

  const definition = RECIPE_LIBRARY.find((recipe) => recipe.id === recipeId);
  if (!definition) {
    throw new RoomLogicError("That sweet card is not in the trainer catalog.");
  }

  const recipe = createRecipeInstance(game, cloneDefinition(definition), instanceId);
  player.activeRecipes.push(recipe);
  pushLog(game, "Cheat", `${player.displayName} received ${recipe.name}.`);
}

function cheatReplaceRecipe(
  game: GameSnapshot,
  playerUid: string,
  recipeId: string,
  slotIndex: number,
  instanceId?: string,
) {
  if (game.phase !== "making") {
    throw new RoomLogicError("Sweet card training is available during sweets making.");
  }
  const player = getPlayerByUid(game, playerUid);
  if (!player) {
    throw new RoomLogicError("That player is not in this game.");
  }
  const definition = RECIPE_LIBRARY.find((recipe) => recipe.id === recipeId);
  if (!definition) {
    throw new RoomLogicError("That sweet card is not in the trainer catalog.");
  }
  if (instanceId && game.players.some((entry) => entry.activeRecipes.some((recipe) => recipe.instanceId === instanceId))) {
    throw new RoomLogicError("That trainer sweet instance is already on a cooking board.");
  }

  const safeIndex = Math.max(0, Math.min(1, Math.floor(slotIndex)));
  const replaced = player.activeRecipes[safeIndex] ?? null;
  if (replaced) {
    const discardedTokenIds = new Set(
      replaced.slots.flatMap((slot) => slot.filled ? [slot.filled.tokenId] : []),
    );
    game.turnPlacements = game.turnPlacements.filter((placement) => !discardedTokenIds.has(placement.tokenId));
    game.pickedThisTurnTokenIds = game.pickedThisTurnTokenIds.filter((tokenId) => !discardedTokenIds.has(tokenId));
  }

  const recipe = createRecipeInstance(game, cloneDefinition(definition), instanceId);
  if (replaced) {
    player.activeRecipes.splice(safeIndex, 1, recipe);
    pushLog(game, "Cheat", `${player.displayName} replaced ${replaced.name} with ${recipe.name}.`);
  } else {
    player.activeRecipes.splice(Math.min(safeIndex, player.activeRecipes.length), 0, recipe);
    pushLog(game, "Cheat", `${player.displayName} received ${recipe.name}.`);
  }
}

function cheatRemoveRecipe(game: GameSnapshot, playerUid: string, recipeId: string) {
  if (game.phase !== "making") {
    throw new RoomLogicError("Sweet card training is available during sweets making.");
  }
  const player = getPlayerByUid(game, playerUid);
  if (!player) {
    throw new RoomLogicError("That player is not in this game.");
  }

  const recipe = removeById(player.activeRecipes, recipeId);
  if (!recipe) {
    throw new RoomLogicError("That sweet card is not on that cooking board.");
  }

  returnRecipeToDeck(game, recipe);
  pushLog(game, "Cheat", `${player.displayName} lost ${recipe.name}.`);
}

function cheatRestoreRecipe(game: GameSnapshot, playerUid: string, recipe: RecipeCard, slotIndex: number) {
  if (game.phase !== "making") {
    throw new RoomLogicError("Sweet card training is available during sweets making.");
  }
  const player = getPlayerByUid(game, playerUid);
  if (!player) {
    throw new RoomLogicError("That player is not in this game.");
  }
  if (player.activeRecipes.length >= 2) {
    throw new RoomLogicError("That cooking board already has 2 sweets.");
  }
  if (recipe.slots.some((slot) => slot.filled)) {
    throw new RoomLogicError("Only empty trainer removals can be undone.");
  }
  if (game.players.some((entry) => entry.activeRecipes.some((activeRecipe) => activeRecipe.instanceId === recipe.instanceId))) {
    throw new RoomLogicError("That sweet card is already on a cooking board.");
  }

  claimUniqueRecipeForTrainer(game, recipe.id);
  const safeIndex = Math.max(0, Math.min(player.activeRecipes.length, Math.floor(slotIndex)));
  player.activeRecipes.splice(safeIndex, 0, structuredClone(recipe));
  pushLog(game, "Cheat", `${player.displayName} got ${recipe.name} back.`);
}

function claimUniqueRecipeForTrainer(game: GameSnapshot, recipeId: string): RecipeDefinition | null {
  const catalogDefinition = RECIPE_LIBRARY.find((recipe) => recipe.id === recipeId);
  if (!catalogDefinition) {
    return null;
  }

  const activeOwner = game.players.find((player) => player.activeRecipes.some((recipe) => recipe.id === recipeId));
  if (activeOwner) {
    throw new RoomLogicError(`${catalogDefinition.name} is already on ${activeOwner.displayName}'s board.`);
  }
  const completedOwner = game.players.find((player) => player.completedRecipes.some((recipe) => recipe.id === recipeId));
  if (completedOwner) {
    throw new RoomLogicError(`${catalogDefinition.name} was already completed by ${completedOwner.displayName}.`);
  }

  const deckDefinition = removeById(game.recipeDeck, recipeId);
  if (deckDefinition) {
    return cloneDefinition(deckDefinition);
  }

  const setupDraft = game.setupDraft;
  const drafts = setupDraft?.playerDrafts ?? (setupDraft ? [{
    playerUid: game.players[setupDraft.playerIndex]?.uid ?? "",
    choices: setupDraft.choices,
    selectedIds: setupDraft.selectedIds,
    confirmed: false,
  }] : []);
  const draft = drafts.find((candidate) => candidate.choices.some((recipe) => recipe.id === recipeId));
  const draftIndex = draft?.choices.findIndex((recipe) => recipe.id === recipeId) ?? -1;
  if (draft && draftIndex >= 0) {
    const [draftRecipe] = draft.choices.splice(draftIndex, 1);
    draft.selectedIds = draft.selectedIds.filter((id) => id !== draftRecipe.instanceId);
    if (setupDraft && !setupDraft.playerDrafts) {
      setupDraft.selectedIds = draft.selectedIds;
    }
    const replacement = drawRecipes(game, 1)[0];
    if (replacement) {
      draft.choices.push(replacement);
    }
    if (setupDraft && !setupDraft.playerDrafts) {
      setupDraft.choices = draft.choices;
    }
    syncSetupDraftProjection(game);
    return cloneDefinition(draftRecipe);
  }

  return cloneDefinition(catalogDefinition);
}

function returnRecipeToDeck(game: GameSnapshot, recipe: RecipeCard) {
  const alreadyInCirculation =
    game.recipeDeck.some((entry) => entry.id === recipe.id) ||
    (game.setupDraft?.playerDrafts
      ? game.setupDraft.playerDrafts.some((draft) => draft.choices.some((entry) => entry.id === recipe.id))
      : game.setupDraft?.choices.some((entry) => entry.id === recipe.id)) ||
    game.players.some(
      (player) =>
        player.activeRecipes.some((entry) => entry.id === recipe.id) ||
        player.completedRecipes.some((entry) => entry.id === recipe.id),
    );
  if (alreadyInCirculation) {
    return;
  }
  game.recipeDeck.push(cloneDefinition(recipe));
  game.recipeDeck = shuffleDefinitions(game, game.recipeDeck);
}

function cheatCompleteRecipe(game: GameSnapshot, playerUid: string, recipeId: string) {
  if (game.phase !== "making") {
    throw new RoomLogicError("Sweet card training is available during sweets making.");
  }
  const player = getPlayerByUid(game, playerUid);
  const recipe = player?.activeRecipes.find((entry) => entry.instanceId === recipeId);
  if (!player || !recipe) {
    throw new RoomLogicError("That sweet is not active.");
  }

  for (const slot of recipe.slots) {
    if (!slot.filled) {
      slot.filled = {
        tokenId: nextStableId(game, "cheat-token"),
        type: slot.type,
        usedWild: false,
      };
    }
  }
  completeRecipe(game, player, recipe);
  pushLog(game, "Cheat", `${player.displayName} instantly completed a sweet.`);
}

function cheatRefillMarket(game: GameSnapshot) {
  // A mid-turn refill must leave a place for every chip due back at
  // closing, including a chip the player can still return from the tray.
  const reserved = isBossParty(game) && game.phase==="making" ? [
    ...(game.campaign?.crown?.buried ?? []),
    ...(game.campaign?.voidMagic?.spell?.sealed ?? []),
    ...activePlayer(game).reserve.filter(t=>game.pickedThisTurnTokenIds.includes(t.id)),
  ] : [];
  refillMarket(game,reserved);
  pushLog(game, "Cheat", "The main board was refilled.");
}

function cheatResetTurn(game: GameSnapshot, now: number) {
  if (game.phase !== "making") {
    throw new RoomLogicError("Turn reset is available during sweets making.");
  }
  game.turnHand.length = 0;
  clearSelectedTokenIds(game);
  game.conversionTokenIds = [];
  game.drawAllowance = crownPicks(game);
  game.drawActionsTaken = 0;
  game.pickedThisTurnTokenIds = [];
  game.turnPlacements = [];
  game.turnStartedAt = now;
  game.helperEffect = { turnBonusHelper: null, notes: [] };
  pushLog(game, "Cheat", `${activePlayer(game).displayName}'s turn was reset.`);
}

function cheatAdvanceTurn(game: GameSnapshot, now: number) {
  if (game.phase === "openingDraft" && game.setupDraft) {
    const player = game.players[game.setupDraft.playerIndex];
    const draft = setupDraftForPlayer(game, player.uid);
    if (!draft) {
      throw new RoomLogicError("The opening sweet draft is not active.");
    }
    draft.selectedIds = draft.choices.slice(0, 2).map((card) => card.instanceId);
    syncSetupDraftProjection(game);
    confirmOpeningChoice(game, player.uid, now);
    pushLog(game, "Cheat", "Opening draft advanced.");
    return;
  }

  if (game.phase === "making") {
    finishMakingTurn(game, now, "The host advanced the turn.");
    return;
  }

  if (game.phase === "party") {
    game.partyCursor += 1;
    prepareGuestTurn(game);
    if (game.partyCursor >= game.partyQueue.length) return;
    pushLog(game, "Cheat", "Guest draft turn advanced.");
    return;
  }

  throw new RoomLogicError("The game is already finished.");
}

function cheatStartParty(game: GameSnapshot) {
  if (!isBossParty(game) && (game.campaign?.crown || isVoidDuel(game))) throw new RoomLogicError("This endurance fight has no guest round.");
  if (game.phase === "finished") {
    throw new RoomLogicError("The game is already finished.");
  }
  if (game.phase === "party") {
    pushLog(game, "Cheat", "The guest party is already active.");
    return;
  }

  game.turnHand = [];
  clearSelectedTokenIds(game);
  game.conversionTokenIds = [];
  game.setupDraft = null;
  game.recipeDeck = [];
  for (const player of game.players) {
    player.activeRecipes = [];
  }
  startPartyPhase(game);
  pushLog(game, "Cheat", "Guest party started.");
}

function cheatFinishGame(game: GameSnapshot) {
  if (game.campaign?.crown && !isBossParty(game)) throw new RoomLogicError("Set a score to finish the boss fight by knockout.");
  const duel = !isBossParty(game) && voidBattle(game);
  if (duel) throw new RoomLogicError(`Set your score to ${duel.max} to end the duel.`);
  if (game.phase === "finished") {
    return;
  }
  if (game.phase !== "party") {
    for (const player of game.players) {
      player.hearts = countHearts(player.completedRecipes);
      player.guestQuota = player.guests.length;
    }
  }
  finishGame(game);
}

function applyHelper(game: GameSnapshot, token: HelperToken) {
  const player = activePlayer(game);

  if (token.helper === "dedede") {
    game.drawAllowance += 3;
    game.helperEffect.turnBonusHelper = "dedede";
    applyHelperToEarlierPlacements(game, "dedede");
    game.helperEffect.notes.push(HELPERS.dedede.summary);
    pushLog(game, "Helper", `${player.displayName} called in King Dedede. Every ingredient taken this turn can score 2 on their own sweets.`);
    return;
  }

  if (token.helper === "meta") {
    game.drawAllowance += 3;
    game.helperEffect.turnBonusHelper = "meta";
    applyHelperToEarlierPlacements(game, "meta");
    game.helperEffect.notes.push(HELPERS.meta.summary);
    pushLog(game, "Helper", `${player.displayName} brought in Meta Knight. Every ingredient taken this turn scores 3 when given away.`);
    return;
  }

  if (token.helper === "bandana") {
    for (let i = 0; i < 2; i++) {
      const drop = makeIngredientToken(game, "wild");
      if (game.gameMode === "classic") {
        game.turnHand.push(drop);
      } else {
        addTokenToReserve(game, drop);
      }
    }
    selectNextClassicHandToken(game);
    game.helperEffect.notes.push(HELPERS.bandana.summary);
    pushLog(game, "Helper", `${player.displayName} gained 2 universal drops from Bandana Waddle Dee.`);
    return;
  }

  game.helperEffect.notes.push(HELPERS.kirby.summary);
  pushLog(game, "Helper", `${player.displayName} found Kirby and will clear the rest of the board.`);
}

function earlierPlacementBonus(game: GameSnapshot, helper: TurnBonusHelper): number {
  const player = activePlayer(game);
  let addedPoints = 0;

  for (const placement of game.turnPlacements) {
    if (helper === "dedede" && placement.targetPlayerUid === player.uid) {
      addedPoints += 2;
    }
    if (helper === "meta" && placement.targetPlayerUid !== player.uid && !placement.redRequirement
      && !(game.campaign?.crown && !isBossParty(game) && player.seat && placement.targetPlayerUid!==game.players[0].uid)) {
      addedPoints += 1;
    }
  }

  return addedPoints;
}

function applyHelperToEarlierPlacements(game: GameSnapshot, helper: TurnBonusHelper) {
  const player = activePlayer(game);
  const addedPoints = earlierPlacementBonus(game, helper);
  if (addedPoints > 0) {
    player.score += addedPoints;
    
    pushLog(
      game,
      helper === "dedede" ? "Dedede bonus" : "Meta Knight bonus",
      `${player.displayName} gained ${addedPoints} point${addedPoints === 1 ? "" : "s"} for ingredients placed earlier this turn.`,
    );
  }
}

type MarketState = Pick<GameSnapshot, "market" | "marketSlots" | "bag" | "campaign" | "rngSeed" | "nextId" | "dealVersion">
  & Partial<Pick<GameSnapshot, "phase">>;

export function refillMarket(game: MarketState, reserved: Token[] = []) {
  game.bag = [];
  const spacesToFill = Math.max(0, MARKET_SIZE - game.market.length - reserved.length);
  if (spacesToFill === 0) {
    return;
  }

  const helperOnBoard = game.market.some((token) => token.kind === "helper") || reserved.some(t=>t.kind==="helper");
  let helperSlot = -1;
  if (!helperOnBoard) {
    const helperChance = 1 - Math.pow(1 - FULL_MARKET_HELPER_CHANCE, spacesToFill / MARKET_SIZE);
    const helperRoll = randomInt(game.rngSeed, PROBABILITY_SCALE);
    game.rngSeed = helperRoll.seed;
    if (helperRoll.value < Math.round(helperChance * PROBABILITY_SCALE)) {
      const slotRoll = randomInt(game.rngSeed, spacesToFill);
      game.rngSeed = slotRoll.seed;
      helperSlot = slotRoll.value;
    }
  }

  // Boss ingredients already used the scaled draw before the deal migration.
  // Deal one of each ingredient only on an ordinary campaign opening. A
  // helper takes the extra space. Later refills, even a full board, are free.
  const boss = game.campaign?.crown || game.campaign?.voidMagic;
  const version = boss ? 2 : game.dealVersion ?? 1;
  const pool = version === 2 && game.campaign && !boss && game.phase === "openingDraft" && spacesToFill === MARKET_SIZE
    ? [...INGREDIENT_ORDER] : [];
  for (let slot = 0; slot < spacesToFill; slot += 1) {
    if (slot === helperSlot) {
      // The low two bits decrease by one per draw. After a 4- or 8-slot
      // refill the slot roll thus forced helper index 3 every single time.
      // Use the high bits for identity, keeping the odds and draw count.
      game.rngSeed = nextSeed(game.rngSeed);
      const identity = Math.floor(game.rngSeed / 0x100000000 * HELPER_ORDER.length);
      game.market.push(makeHelperToken(game, HELPER_ORDER[identity]));
      continue;
    }

    game.rngSeed = nextSeed(game.rngSeed);
    const index = drawIndex(game.rngSeed, pool.length || INGREDIENT_ORDER.length, version);
    game.market.push(makeIngredientToken(game, pool.length ? pool.splice(index, 1)[0] : INGREDIENT_ORDER[index]));
  }
  game.marketSlots = marketGrid(game, reserved);
}

function clearUsedHelpers(game: GameSnapshot) {
  game.usedHelpers = [];
}

function drawRecipes(game: GameSnapshot, count: number): RecipeCard[] {
  const cards: RecipeCard[] = [];
  while (cards.length < count && game.recipeDeck.length > 0) {
    const nextDefinition = game.recipeDeck.shift();
    if (nextDefinition) {
      cards.push(createRecipeInstance(game, nextDefinition));
    }
  }
  return cards;
}

function createRecipeInstance(game: GameSnapshot, definition: RecipeDefinition, instanceId?: string): RecipeCard {
  return {
    ...cloneDefinition(definition),
    instanceId: instanceId ?? nextStableId(game, "recipe"),
    slots: expandRecipeSlots(game, definition.requirements, definition.primary),
  };
}

function expandRecipeSlots(
  game: GameSnapshot,
  requirements: RecipeDefinition["requirements"],
  primary: RecipeDefinition["primary"],
): RecipeSlot[] {
  const slots: RecipeSlot[] = [];

  const requirementOrder = Object.keys(requirements) as Array<Exclude<IngredientType, "wild">>;
  for (const type of requirementOrder) {
    const count = requirements[type] ?? 0;
    for (let index = 0; index < count; index += 1) {
      slots.push({
        slotId: nextStableId(game, "slot"),
        type,
        primary: type === primary,
        filled: null,
      });
    }
  }

  return slots;
}

function cloneDefinition(card: RecipeDefinition | RecipeCard): RecipeDefinition {
  return {
    id: card.id,
    name: card.name,
    color: card.color,
    points: card.points,
    primary: card.primary,
    requirements: { ...card.requirements },
    friends: [...card.friends],
  };
}

function shuffleDefinitions(game: GameSnapshot, items: RecipeDefinition[]): RecipeDefinition[] {
  const result = shuffleWithSeed(uniqueCardsById(items).map((item) => cloneDefinition(item)), game.rngSeed, game.dealVersion ?? 1);
  game.rngSeed = result.seed;
  return result.value;
}

function shuffleGuests(game: GameSnapshot, items: GuestCard[]): GuestCard[] {
  const result = shuffleWithSeed(
    uniqueCardsById(items).map((item): GuestCard => {
      const instanceId = nextStableId(game, "guest");
      if (item.type === "color") {
        return { ...item, instanceId };
      }
      return { ...item, colors: [item.colors[0], item.colors[1]], instanceId };
    }),
    game.rngSeed,
    game.dealVersion ?? 1,
  );
  game.rngSeed = result.seed;
  return result.value;
}

function removeGuestByInstanceId(items: GuestCard[], instanceId: string): GuestCard | null {
  const index = items.findIndex((item) => item.instanceId === instanceId);
  if (index < 0) {
    return null;
  }
  return items.splice(index, 1)[0] ?? null;
}

function uniqueCardsById<T extends { id: string }>(items: readonly T[]): T[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    if (seen.has(item.id)) {
      return false;
    }
    seen.add(item.id);
    return true;
  });
}

function nextStableId(game: Pick<GameSnapshot, "nextId">, prefix: string): string {
  const value = `${prefix}-${game.nextId}`;
  game.nextId += 1;
  return value;
}

function makeIngredientToken(game: Pick<GameSnapshot, "nextId">, type: IngredientType): IngredientToken {
  return {
    id: nextStableId(game, type === "wild" ? "wild" : "token"),
    kind: "ingredient",
    type,
    bonusHelper: null,
  };
}

function addTokenToReserve(game: GameSnapshot, token: IngredientToken) {
  if (activePlayer(game).reserve.length >= storageLimitForGame(game)) {
    throw new RoomLogicError("Storage is full.");
  }
  activePlayer(game).reserve.push(token);
}

function enforceClassicStorageLimit(game: GameSnapshot) {
  if (game.gameMode !== "classic") {
    return;
  }
  let returned = 0;
  for (const player of game.players) {
    returned += player.reserve.splice(CLASSIC_STORAGE_LIMIT).length;
  }
  if (returned > 0) {
    const storedIds = new Set(game.players.flatMap((player) => player.reserve.map((token) => token.id)));
    game.conversionTokenIds = game.conversionTokenIds.filter((tokenId) => storedIds.has(tokenId));
    pushLog(game, "Classic Table", `${returned} excess stored ingredient${returned === 1 ? " was" : "s were"} returned to the supply.`);
  }
}

function assertClassicIngredientResolved(game: GameSnapshot) {
  if (game.gameMode === "classic" && game.turnHand.length > 0) {
    throw new RoomLogicError("Use, store, or return the current ingredient before taking another one.");
  }
}

function selectNextClassicHandToken(game: GameSnapshot) {
  if (game.gameMode !== "classic" || game.phase !== "making") {
    return;
  }
  const nextToken = game.turnHand[0];
  game.selectedHandTokenId = nextToken?.id ?? null;
  if (nextToken) {
    game.selectedReserveTokenId = null;
  }
}

function stripTurnBonus(token: IngredientToken): IngredientToken {
  if (!token.bonusHelper) {
    return token;
  }
  return {
    ...token,
    bonusHelper: null,
  };
}

function makeHelperToken(game: Pick<GameSnapshot, "nextId">, helper: HelperType): HelperToken {
  return {
    id: nextStableId(game, "helper"),
    kind: "helper",
    helper,
  };
}

function pushLog(game: GameSnapshot, title: string, body: string, summary?: string) {
  game.log.unshift({ id: nextStableId(game, "log"), title, body, ...(summary && {summary}) });
  if (game.log.length > 40) {
    game.log.length = 40;
  }
}

function removeById<T extends { id?: string; instanceId?: string; slotId?: string }>(collection: T[], id: string): T | null {
  const index = collection.findIndex((entry) => entry.id === id || entry.instanceId === id || entry.slotId === id);
  if (index === -1) {
    return null;
  }
  return collection.splice(index, 1)[0] ?? null;
}

function clearSelectedTokenIds(game: GameSnapshot) {
  game.selectedHandTokenId = null;
  game.selectedReserveTokenId = null;
}

function clearTokenSelectionIfMatches(game: GameSnapshot, source: TokenSource, tokenId: string) {
  if (source === "hand" && game.selectedHandTokenId === tokenId) {
    game.selectedHandTokenId = null;
  }
  if (source === "reserve" && game.selectedReserveTokenId === tokenId) {
    game.selectedReserveTokenId = null;
  }
}
