import type { StageId } from "../development/web/src/game/stages";
import { hashText } from "../development/web/src/game/random";
import { aiNpcProfile } from "../development/web/src/game/npcProfiles";
import { randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import {
  MULTIPLAYER_ROOM_SETTINGS,
  SOLO_ROOM_SETTINGS,
  RoomLogicError,
  createLobbyRoom,
  usesSubmittingSeat,
  joinLobbyRoom,
  kickLobbyMember,
  leaveRoom,
  maxPlayerCountForMode,
  returnRoomToLobby,
  setLobbySeatCustomization,
  setPlayerProfile,
  setRoomGameMode,
  setRoomLobbySettings,
  setRoomLocked,
  startGameInRoom,
  submitCurrentGameAction,
  type PlayerProfileUpdate,
  type LobbySettingsUpdate,
  type LobbySeatCustomization,
} from "../development/web/src/game/logic";
import { defaultBoardColorForSeat, firstAvailableBoardColor } from "../development/web/src/game/customization";
import type { AiDifficulty, GameAction, GameMode, RoomState } from "../development/web/src/game/types";
import { DEFAULT_AI_DIFFICULTY, normalizeAiDifficulty } from "../development/web/src/game/aiConfig";
import { normalizeRoomCode } from "../development/web/src/game/roomCode";
import { RoomRepository } from "./roomRepository";

export { normalizeRoomCode } from "../development/web/src/game/roomCode";

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const AI_PLAYER_UID_PREFIX = "ksp-ai-seat-";
const MAX_ACTIVE_MULTIPLAYER_ROOMS = 8;

type RoomListener = (room: RoomState | null) => void;

export class RoomService {
  readonly #repository: RoomRepository;
  readonly #listeners = new Map<string, Set<RoomListener>>();
  readonly #roomQueues = new Map<string, Promise<void>>();
  readonly #latestAiDifficultyMutations = new Map<string, number>();
  readonly #deadlineTimers = new Map<string, NodeJS.Timeout>();
  readonly #kickedUids = new Map<string, Set<string>>();
  #createQueue: Promise<void> = Promise.resolve();

  constructor(repository: RoomRepository) {
    this.#repository = repository;
    for (const [code, room] of repository.entries()) {
      this.#scheduleDeadline(code, room);
    }
  }

  getRoom(code: string): RoomState | null {
    return this.#repository.get(normalizeRoomCode(code));
  }

  async createRoom(
    uid: string,
    displayName: string,
    gameMode: GameMode,
    playMode: "multiplayer" | "solo" = "multiplayer",
    requestedCode = "",
    profile: PlayerProfileUpdate = {},
  ): Promise<RoomState> {
    let createdRoom: RoomState | null = null;
    const operation = this.#createQueue.catch(() => undefined).then(async () => {
      const customCode = normalizeRoomCode(requestedCode);
      if (requestedCode.trim() && customCode.length < 3) {
        throw new RoomLogicError("Choose a room code with 3 to 12 letters or numbers.");
      }
      if (playMode === "multiplayer") {
        let activeMultiplayerCount = 0;
        for (const [existingCode, existingRoom] of this.#repository.entries()) {
          if (existingRoom.settings.mode === "multiplayer" && existingCode !== customCode) {
            activeMultiplayerCount += 1;
          }
        }
        if (activeMultiplayerCount >= MAX_ACTIVE_MULTIPLAYER_ROOMS) {
          throw new RoomLogicError("Too many online rooms are open on this host. Close an older room first.");
        }
      }
      const inviteKey = playMode === "multiplayer" ? generateInviteKey() : undefined;
      if (customCode) {
        const existingRoom = this.#repository.get(customCode);
        if (existingRoom && existingRoom.hostUid !== uid) {
          throw new RoomLogicError("That room code is already in use.");
        }
        const settings = playMode === "solo" ? SOLO_ROOM_SETTINGS : MULTIPLAYER_ROOM_SETTINGS;
        createdRoom = createLobbyRoom(
          customCode,
          uid,
          sanitizeDisplayName(displayName),
          Date.now(),
          settings,
          gameMode,
          profile,
        );
        if (inviteKey) {
          createdRoom.inviteKey = inviteKey;
        }
        this.#kickedUids.delete(customCode);
        await this.#repository.set(customCode, createdRoom);
        this.#emit(customCode, createdRoom);
        return;
      }
      for (let attempt = 0; attempt < 16; attempt += 1) {
        const code = generateRoomCode();
        if (this.#repository.has(code)) {
          continue;
        }
        const settings = playMode === "solo" ? SOLO_ROOM_SETTINGS : MULTIPLAYER_ROOM_SETTINGS;
        createdRoom = createLobbyRoom(code, uid, sanitizeDisplayName(displayName), Date.now(), settings, gameMode, profile);
        if (inviteKey) {
          createdRoom.inviteKey = inviteKey;
        }
        this.#kickedUids.delete(code);
        await this.#repository.set(code, createdRoom);
        this.#emit(code, createdRoom);
        return;
      }
      throw new Error("Could not generate a unique room code.");
    });
    this.#createQueue = operation;
    await operation;
    if (!createdRoom) {
      throw new Error("The room was not created.");
    }
    return createdRoom;
  }

  joinRoom(
    code: string,
    uid: string,
    displayName: string,
    profile: PlayerProfileUpdate = {},
    suppliedInviteKey?: string,
    allowWithoutInviteKey = false,
  ): Promise<RoomState> {
    const normalized = normalizeRoomCode(code);
    return this.#mutate(normalized, (room) => {
      if (this.#kickedUids.get(normalized)?.has(uid)) {
        throw new RoomLogicError("The host removed you from this room.");
      }
      const alreadySeated = room.members.some((member) => member.uid === uid);
      if (
        room.settings.mode === "multiplayer" &&
        room.inviteKey &&
        !alreadySeated &&
        !allowWithoutInviteKey &&
        !matchesInviteKey(room.inviteKey, suppliedInviteKey)
      ) {
        throw new RoomLogicError("Open the host's full invite link to join this room.");
      }
      return joinLobbyRoom(room, uid, sanitizeDisplayName(displayName), Date.now(), profile);
    });
  }

  hasValidInviteKey(room: RoomState, suppliedInviteKey: string | undefined): boolean {
    if (!room.inviteKey) {
      return true;
    }
    return matchesInviteKey(room.inviteKey, suppliedInviteKey);
  }

  isKicked(code: string, uid: string): boolean {
    return Boolean(this.#kickedUids.get(normalizeRoomCode(code))?.has(uid));
  }

  setRoomLocked(code: string, uid: string, locked: boolean): Promise<RoomState> {
    return this.#mutate(code, (room) => setRoomLocked(room, uid, locked, Date.now()));
  }

  kickMember(code: string, uid: string, targetUid: string): Promise<RoomState> {
    const normalized = normalizeRoomCode(code);
    return this.#mutate(normalized, (room) => {
      const next = kickLobbyMember(room, uid, targetUid, Date.now());
      const kicked = this.#kickedUids.get(normalized) ?? new Set<string>();
      kicked.add(targetUid);
      this.#kickedUids.set(normalized, kicked);
      return next;
    });
  }

  startGame(code: string, uid: string, gameMode: GameMode, requestedSeed?: number, stageId?: StageId, brokenLinks?: number): Promise<RoomState> {
    const normalized = normalizeRoomCode(code);
    const now = Date.now();
    const seed = requestedSeed === undefined ? makeSeed(uid, normalized, now) : requestedSeed >>> 0;
    return this.#mutate(normalized, (room) => startGameInRoom(room, uid, seed, now, gameMode, stageId, brokenLinks));
  }

  returnToLobby(code: string, uid: string): Promise<RoomState> {
    return this.#mutate(code, (room) => returnRoomToLobby(room, uid, Date.now()));
  }

  setGameMode(code: string, uid: string, gameMode: GameMode): Promise<RoomState> {
    return this.#mutate(code, (room) => setRoomGameMode(room, uid, gameMode, Date.now()));
  }

  setLobbySettings(code: string, uid: string, update: LobbySettingsUpdate): Promise<RoomState> {
    return this.#mutate(code, (room) => setRoomLobbySettings(room, uid, update, Date.now()));
  }

  submitAction(code: string, uid: string, action: GameAction): Promise<RoomState> {
    return this.#mutate(code, (room) => {
      const actorUid = usesSubmittingSeat(action) ? uid : resolveHostedAiActorUid(room, uid);
      return submitCurrentGameAction(room, actorUid, action, Date.now());
    }, action.type !== "selectToken");
  }

  setAiPlayerCount(code: string, uid: string, count: number): Promise<RoomState> {
    return this.#mutate(code, (room) => setAiPlayerCount(room, uid, count, Date.now()));
  }

  setAiDifficulty(
    code: string,
    uid: string,
    playerUid: string,
    difficulty: AiDifficulty,
    clientMutationId?: number,
  ): Promise<RoomState> {
    if (clientMutationId !== undefined) {
      const mutationKey = `${normalizeRoomCode(code)}:${uid}:${playerUid}`;
      const latestMutationId = this.#latestAiDifficultyMutations.get(mutationKey) ?? -1;
      if (clientMutationId <= latestMutationId) {
        const current = this.#repository.get(normalizeRoomCode(code));
        return current ? Promise.resolve(current) : Promise.reject(new Error("That room code does not exist."));
      }
      this.#latestAiDifficultyMutations.set(mutationKey, clientMutationId);
    }
    return this.#mutate(code, (room) => setAiDifficulty(room, uid, playerUid, difficulty, Date.now()));
  }

  setLobbyCustomization(
    code: string,
    uid: string,
    playerUid: string,
    customization: LobbySeatCustomization,
  ): Promise<RoomState> {
    return this.#mutate(code, (room) =>
      setLobbySeatCustomization(room, uid, playerUid, customization, Date.now()),
    );
  }

  setPlayerProfile(code: string, uid: string, profile: PlayerProfileUpdate): Promise<RoomState> {
    return this.#mutate(code, (room) => setPlayerProfile(room, uid, profile, Date.now()));
  }

  async leaveRoom(code: string, uid: string): Promise<RoomState | null> {
    return this.#mutateNullable(code, (room) => leaveRoom(room, uid, Date.now()));
  }

  subscribe(code: string, listener: RoomListener): () => void {
    const normalized = normalizeRoomCode(code);
    const listeners = this.#listeners.get(normalized) ?? new Set<RoomListener>();
    listeners.add(listener);
    this.#listeners.set(normalized, listeners);
    listener(this.#repository.get(normalized));

    return () => {
      const current = this.#listeners.get(normalized);
      current?.delete(listener);
      if (current?.size === 0) {
        this.#listeners.delete(normalized);
      }
    };
  }

  async #mutate(code: string, transform: (room: RoomState) => RoomState, persist = true): Promise<RoomState> {
    const room = await this.#mutateNullable(code, transform, persist);
    if (!room) {
      throw new Error("That room is closed.");
    }
    return room;
  }

  #mutateNullable(code: string, transform: (room: RoomState) => RoomState | null, persist = true): Promise<RoomState | null> {
    const normalized = normalizeRoomCode(code);
    let result: RoomState | null = null;
    const previous = this.#roomQueues.get(normalized) ?? Promise.resolve();
    const operation = previous.catch(() => undefined).then(async () => {
      const current = this.#repository.get(normalized);
      if (!current) {
        throw new Error("That room code does not exist.");
      }
      result = transform(current);
      const persistence = this.#repository.set(normalized, result, persist);
      this.#emit(normalized, result);
      void persistence.catch((error) => {
        console.error(`Could not persist room ${normalized}.`, error);
      });
    });

    this.#roomQueues.set(normalized, operation);
    return operation.finally(() => {
      if (this.#roomQueues.get(normalized) === operation) {
        this.#roomQueues.delete(normalized);
      }
    }).then(() => result);
  }

  #emit(code: string, room: RoomState | null): void {
    if (!room) {
      this.#kickedUids.delete(code);
    }
    this.#scheduleDeadline(code, room);
    for (const listener of this.#listeners.get(code) ?? []) {
      listener(room);
    }
  }

  #scheduleDeadline(code: string, room: RoomState | null): void {
    const existing = this.#deadlineTimers.get(code);
    if (existing) {
      clearTimeout(existing);
      this.#deadlineTimers.delete(code);
    }

    const durationMs = room?.settings.turnDurationMs;
    const game = room?.game;
    if (
      room?.settings.mode !== "multiplayer" ||
      typeof durationMs !== "number" ||
      !Number.isFinite(durationMs) ||
      durationMs <= 0 ||
      game?.phase !== "making" ||
      game.turnStartedAt <= 0
    ) {
      return;
    }

    const expectedTurnStartedAt = game.turnStartedAt;
    const runDeadline = () => {
      const current = this.#repository.get(code);
      const currentGame = current?.game;
      if (
        !current ||
        current.settings.mode !== "multiplayer" ||
        current.settings.turnDurationMs === null ||
        currentGame?.phase !== "making" ||
        currentGame.turnStartedAt !== expectedTurnStartedAt
      ) {
        this.#deadlineTimers.delete(code);
        return;
      }

      const remaining = currentGame.turnStartedAt + current.settings.turnDurationMs - Date.now();
      if (remaining > 0) {
        this.#deadlineTimers.set(code, setTimeout(runDeadline, remaining));
        return;
      }

      this.#deadlineTimers.delete(code);
      void this.submitAction(code, current.hostUid, {
        type: "timeoutTurn",
        turnStartedAt: expectedTurnStartedAt,
      }).catch(() => {
        this.#scheduleDeadline(code, this.#repository.get(code));
      });
    };

    const delay = Math.max(0, expectedTurnStartedAt + durationMs - Date.now());
    this.#deadlineTimers.set(code, setTimeout(runDeadline, delay));
  }
}

function sanitizeDisplayName(value: string): string {
  return value.trim().slice(0, 32) || "Player";
}

function generateRoomCode(): string {
  let code = "";
  for (let index = 0; index < 5; index += 1) {
    code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  }
  return code;
}

function generateInviteKey(): string {
  return randomBytes(16).toString("base64url");
}

function matchesInviteKey(expected: string, supplied: string | undefined): boolean {
  if (!supplied || supplied.length !== expected.length) {
    return false;
  }
  const expectedBytes = Buffer.from(expected, "utf8");
  const suppliedBytes = Buffer.from(supplied, "utf8");
  return expectedBytes.length === suppliedBytes.length && timingSafeEqual(expectedBytes, suppliedBytes);
}

function makeSeed(uid: string, code: string, now: number): number {
  return hashText(`${uid}:${code}:${now}`);
}

function resolveHostedAiActorUid(room: RoomState, fallbackUid: string): string {
  if (!room.game || room.hostUid !== fallbackUid) {
    return fallbackUid;
  }
  if (room.game.phase === "openingDraft" && room.game.setupDraft) {
    const draftPlayer = room.game.players[room.game.setupDraft.playerIndex];
    return draftPlayer?.controller === "ai" ? draftPlayer.uid : fallbackUid;
  }
  const currentPlayer = room.game.players[room.game.currentPlayerIndex];
  return currentPlayer?.controller === "ai" ? currentPlayer.uid : fallbackUid;
}

function setAiPlayerCount(room: RoomState, uid: string, count: number, now: number): RoomState {
  if (room.hostUid !== uid) {
    throw new RoomLogicError("Only the host can change AI seats.");
  }
  if (room.status !== "lobby") {
    throw new RoomLogicError("AI rivals can only be changed before the game starts.");
  }
  const maxPlayers = maxPlayerCountForMode(room.gameMode);
  const humanCount = room.members.filter((member) => member.controller === "human").length;
  if (!Number.isInteger(count) || count < humanCount || count > maxPlayers) {
    throw new RoomLogicError(`${room.gameMode === "classic" ? "Classic" : "Extended"} supports the current humans plus AI seats up to ${maxPlayers} players.`);
  }
  const targetCount = count;
  const nextRoom = structuredClone(room) as RoomState;
  const humanMembers = nextRoom.members.filter((member) => member.controller === "human");
  const existingAi = nextRoom.members.filter((member) => member.controller === "ai");
  const desiredAi = Math.max(0, targetCount - humanMembers.length);
  const keptAi = existingAi.slice(0, desiredAi);

  while (keptAi.length < desiredAi) {
    const profileIndex = keptAi.length;
    const seatIndex = humanMembers.length + keptAi.length;
    const profile = aiNpcProfile(nextRoom.code, profileIndex, keptAi);
    const occupiedUids = new Set([...humanMembers, ...keptAi].map((member) => member.uid));
    let aiSerial = 1;
    while (occupiedUids.has(`${AI_PLAYER_UID_PREFIX}${aiSerial}`)) {
      aiSerial += 1;
    }
    keptAi.push({
      uid: `${AI_PLAYER_UID_PREFIX}${aiSerial}`,
      controller: "ai",
      aiDifficulty: DEFAULT_AI_DIFFICULTY,
      displayName: profile.name,
      avatarCharacter: profile.character,
      ...(profile.helper ? { avatarHelper: profile.helper } : {}),
      boardColor: firstAvailableBoardColor(
        seatIndex,
        [...humanMembers, ...keptAi].map(
          (member, memberIndex) => member.boardColor ?? defaultBoardColorForSeat(memberIndex),
        ),
      ),
      joinedAt: now + seatIndex + 1,
      isHost: false,
      presence: "active",
    });
  }

  keptAi.forEach((member) => {
    member.controller = "ai";
    member.aiDifficulty = normalizeAiDifficulty(member.aiDifficulty);
    member.presence = "active";
  });

  nextRoom.members = [...humanMembers, ...keptAi];
  nextRoom.members.forEach((member) => {
    member.isHost = member.uid === nextRoom.hostUid;
  });
  nextRoom.updatedAt = now;
  nextRoom.version += 1;
  return nextRoom;
}

function setAiDifficulty(
  room: RoomState,
  uid: string,
  playerUid: string,
  difficulty: AiDifficulty,
  now: number,
): RoomState {
  if (room.hostUid !== uid) {
    throw new RoomLogicError("Only the host can tune AI difficulty.");
  }
  if (room.status !== "lobby") {
    throw new RoomLogicError("AI difficulty can only be changed before the game starts.");
  }
  const nextRoom = structuredClone(room) as RoomState;
  const member = nextRoom.members.find((candidate) => candidate.uid === playerUid);
  if (!member || member.controller !== "ai") {
    throw new RoomLogicError("That seat is not controlled by an AI rival.");
  }
  member.aiDifficulty = normalizeAiDifficulty(difficulty);
  nextRoom.updatedAt = now;
  nextRoom.version += 1;
  return nextRoom;
}
