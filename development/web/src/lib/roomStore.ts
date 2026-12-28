import type { StageId } from "../game/stages";
import { STAGE_BOOKMARK_KEY } from "../game/campaign";
import { isVoidDuel } from "../game/voidBattle";
import { parseSnapshot, stringifySnapshot } from "../game/snapshotJson";
import { newerRoom } from "../game/roomVisuals";
import { hashText } from "../game/random";
import { aiNpcProfile } from "../game/npcProfiles";
import { createHttpRoomStore, RoomRequestError } from "./httpRoomStore";
import { P2pGuestClient, P2pHostBridge, type RoomPreviewInfo } from "./p2pRoom";
import { migrateRoomState } from "../game/compat";
import { DEFAULT_AI_DIFFICULTY, normalizeAiDifficulty } from "../game/aiConfig";
import {
  MULTIPLAYER_ROOM_SETTINGS,
  RoomLogicError,
  SOLO_ROOM_SETTINGS,
  createLobbyRoom,
  joinLobbyRoom,
  kickLobbyMember,
  leaveRoom,
  maxPlayerCountForMode,
  restoreSavedRoom,
  returnRoomToLobby,
  setRoomGameMode,
  setRoomLobbySettings,
  setRoomLocked,
  startGameInRoom,
  setLobbySeatCustomization,
  setPlayerProfile,
  submitCurrentGameAction,
  submitSoloAction,
  usesSubmittingSeat,
  type PlayerProfileUpdate,
  type LobbySettingsUpdate,
  type LobbySeatCustomization,
} from "../game/logic";
import { defaultBoardColorForSeat, firstAvailableBoardColor } from "../game/customization";
import { normalizeRoomCode } from "../game/roomCode";
import type { AiDifficulty, GameAction, GameMode, RoomState } from "../game/types";

export { normalizeRoomCode } from "../game/roomCode";

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const LOCAL_UID_KEY = "ksp-local-uid";
const LOCAL_LAST_ROOM_KEY = "ksp-last-solo-game";
const LOCAL_ROOM_PREFIX = "ksp-room:";
const LOCAL_PERSIST_DELAY_MS = 180;
const SELF_HOSTED_SERVER_URL = import.meta.env?.VITE_ROOM_SERVER_URL?.trim() ?? "";

type LocalRoomListener = (room: RoomState | null) => void;

const localRoomCache = new Map<string, RoomState | null>();
const localRoomSubscribers = new Map<string, Set<LocalRoomListener>>();
const localPersistTimers = new Map<string, number>();
let localFlushHandlerInstalled = false;

export type RoomStoreKind = "local" | "self-hosted";

export interface OnlineTunnelStatus {
  state: "idle" | "starting" | "verifying" | "ready" | "error";
  publicOrigin: string | null;
  protocol: "auto" | "http2" | null;
  step: string;
  error: string | null;
  updatedAt: number;
}

export interface RoomStore {
  kind: RoomStoreKind;
  canHotseat?: boolean;
  canHost?(): Promise<boolean>;
  initialize(): Promise<string>;
  subscribe(code: string, onChange: (room: RoomState | null, unavailable?: boolean, reason?: string) => void): () => void;
  subscribeConnectionStatus?(listener: (status: "connected" | "reconnecting") => void): () => void;
  createRoom(
    displayName: string,
    gameMode: GameMode,
    playMode?: "solo" | "multiplayer",
    requestedCode?: string,
    profile?: PlayerProfileUpdate,
  ): Promise<{ code: string; uid: string; inviteKey?: string }>;
  joinRoom(
    code: string,
    displayName: string,
    profile?: PlayerProfileUpdate,
    inviteKey?: string,
  ): Promise<{ code: string; uid: string }>;
  getRoomPreview?(code: string, inviteKey?: string): Promise<RoomPreviewInfo>;
  prepareOnline?(reconnect?: boolean): Promise<string>;
  getOnlineStatus?(): Promise<OnlineTunnelStatus>;
  flushRoom?(code: string): void;
  prepareBoss?(lobby: RoomState, stageId: StageId): Promise<void>;
  startGame(code: string, gameMode: GameMode, seed?: number, stageId?: StageId, brokenLinks?: number): Promise<RoomState>;
  submitAction(code: string, action: GameAction): Promise<RoomState>;
  leaveRoom(code: string): Promise<void>;
  returnToLobby(code: string): Promise<RoomState>;
  setGameMode(code: string, gameMode: GameMode): Promise<RoomState>;
  setLobbySettings(code: string, update: LobbySettingsUpdate): Promise<RoomState>;
  setRoomLocked?(code: string, locked: boolean): Promise<RoomState>;
  kickMember?(code: string, playerUid: string): Promise<RoomState>;
  setAiPlayerCount?(code: string, count: number): Promise<RoomState>;
  setAiDifficulty?(
    code: string,
    playerUid: string,
    difficulty: AiDifficulty,
    clientMutationId?: number,
  ): Promise<RoomState>;
  setLobbyCustomization(
    code: string,
    playerUid: string,
    customization: LobbySeatCustomization,
  ): Promise<RoomState>;
  setPlayerProfile(code: string, profile: PlayerProfileUpdate): Promise<RoomState>;
}

export function createRoomStore(): RoomStore {
  const search = new URLSearchParams(window.location.search);
  const requestedBackend = search.get("backend");
  const invitedRoom = normalizeRoomCode(search.get("room") ?? "");
  if (requestedBackend === "local") {
    return createLocalRoomStore();
  }
  if (requestedBackend === "self-hosted") {
    if (import.meta.env?.DEV && !invitedRoom && !SELF_HOSTED_SERVER_URL) {
      return createLocalRoomStore();
    }
    return createHostedRoomStore(SELF_HOSTED_SERVER_URL || "same-origin");
  }
  if (SELF_HOSTED_SERVER_URL) {
    return createHostedRoomStore(SELF_HOSTED_SERVER_URL);
  }
  return createLocalRoomStore();
}

// The portable launcher can reuse a process that predates a new web build.
// Only take over a solo boss if that host predates the encounter rules.
// After the handoff, the local engine owns the whole run, including retries
// and saves. Never mix a hosted action stream with a locally scored duel.
function createHostedRoomStore(url: string): RoomStore {
  const host = createHttpRoomStore(url);
  let uid = "";
  let bossSupport = { parties: false, couriers: false };
  let local: RoomStore | undefined;
  const localCodes = new Set<string>();
  const store = (code: string) => (local && localCodes.has(normalizeRoomCode(code)) ? local : host);

  let hostBridge: {
    code: string;
    bridge: P2pHostBridge;
    kickedUids: Set<string>;
    latestRoom: RoomState | null;
  } | null = null;
  let p2pGuest: P2pGuestClient | null = null;
  const connectionListeners = new Set<(status: "connected" | "reconnecting") => void>();
  let currentConnectionStatus: "connected" | "reconnecting" = "connected";

  const emitConnectionStatus = (next: "connected" | "reconnecting") => {
    if (currentConnectionStatus === next) return;
    currentConnectionStatus = next;
    for (const listener of connectionListeners) {
      listener(next);
    }
  };

  host.subscribeConnectionStatus?.((status) => {
    if (!p2pGuest) {
      emitConnectionStatus(status);
    }
  });

  const disposeHostBridge = async () => {
    const active = hostBridge;
    hostBridge = null;
    if (active) {
      await active.bridge.dispose();
    }
  };

  const disposeP2pGuest = async () => {
    const active = p2pGuest;
    p2pGuest = null;
    if (active) {
      await active.dispose();
    }
  };

  const isP2pGuestRoom = (code: string) => Boolean(p2pGuest && p2pGuest.code === normalizeRoomCode(code));

  const syncHostBridgeRoom = (room: RoomState | null) => {
    if (!hostBridge) return;
    if (room && room.code !== hostBridge.code) return;
    hostBridge.latestRoom = room;
    hostBridge.bridge.broadcastRoom(room);
  };

  const startHostBridge = (code: string) => {
    const normalized = normalizeRoomCode(code);
    const kickedUids = new Set<string>();
    const entry = {
      code: normalized,
      kickedUids,
      latestRoom: null as RoomState | null,
      bridge: null as unknown as P2pHostBridge,
    };
    entry.bridge = new P2pHostBridge(normalized, {
      getRoom: () => entry.latestRoom,
      isKicked: (guestUid) => entry.kickedUids.has(guestUid),
      joinGuest: async (guestUid, displayName, profile) => {
        const next = await host.bridgeP2pRequest(normalized, {
          op: "join",
          guestUid,
          displayName,
          profile,
        });
        if (!next) throw new Error("This room is closed.");
        entry.latestRoom = next;
        return next;
      },
      submitGuestAction: async (guestUid, action) => {
        const next = await host.bridgeP2pRequest(normalized, {
          op: "action",
          guestUid,
          action,
        });
        if (!next) throw new Error("This room is closed.");
        entry.latestRoom = next;
        return next;
      },
      updateGuestProfile: async (guestUid, profile) => {
        const next = await host.bridgeP2pRequest(normalized, {
          op: "profile",
          guestUid,
          profile,
        });
        if (!next) throw new Error("This room is closed.");
        entry.latestRoom = next;
        return next;
      },
      updateGuestCustomization: async (guestUid, customization) => {
        const next = await host.bridgeP2pRequest(normalized, {
          op: "customization",
          guestUid,
          ...customization,
        });
        if (!next) throw new Error("This room is closed.");
        entry.latestRoom = next;
        return next;
      },
      leaveGuest: async (guestUid) => {
        const next = await host.bridgeP2pRequest(normalized, {
          op: "leave",
          guestUid,
        });
        entry.latestRoom = next;
        return next;
      },
    });
    hostBridge = entry;
  };

  function adoptDuel(code: string, remote?: RoomState) {
    if (localCodes.has(code)) return true;
    // Older portable hosts can deal Castle Dedede but reject both courier
    // outcomes. Transfer a resumed solo fight before it accepts any input.
    const needsCourierRules = remote?.game?.campaign?.id === "peak" && !bossSupport.couriers;
    if (!uid || (remote && (remote.hostUid !== uid || remote.settings.mode !== "solo"
      || (!isVoidDuel(remote.game) && !remote.game?.campaign?.crown) || (remote.game?.campaign?.partyBoss && !needsCourierRules)
      || remote.game?.campaign?.rush || remote.game?.phase === "party" || remote.game?.phase === "finished"))) return false;
    const saved = getLocalRoomSnapshot(code);
    if (saved && (saved.hostUid !== uid || saved.settings.mode !== "solo" || (!isVoidDuel(saved.game) && !saved.game?.campaign?.crown)
      || (remote && saved.createdAt !== remote.createdAt))) return false;
    if (!saved && !remote) return false;
    local ??= createLocalRoomStore(uid);
    localCodes.add(code);
    if (!saved && remote) {
      const duel = restoreSavedRoom(remote);
      localRoomCache.set(code, duel);
      try { persistLocalRoomNow(code, duel, true); }
      catch { /* Leave the hosted snapshot intact. Save & exit retries the write. */ }
    }
    return true;
  }

  return {
    ...host,
    canHost: () => host.canHost(),
    subscribeConnectionStatus(listener) {
      connectionListeners.add(listener);
      listener(currentConnectionStatus);
      return () => {
        connectionListeners.delete(listener);
      };
    },
    async initialize() {
      uid = await host.initialize();
      bossSupport = await host.bossSupport();
      return uid;
    },
    async createRoom(displayName, gameMode, playMode = "solo", requestedCode = "", profile = {}) {
      await disposeP2pGuest();
      await disposeHostBridge();
      const created = await host.createRoom(displayName, gameMode, playMode, requestedCode, profile);
      if (playMode === "multiplayer") {
        startHostBridge(created.code);
      }
      return created;
    },
    async joinRoom(code, displayName, profile = {}, inviteKey?: string) {
      const normalized = normalizeRoomCode(code);
      const onHostComputer = await host.canHost().catch(() => false);
      if (!onHostComputer || inviteKey) {
        await disposeP2pGuest();
        return host.joinRoom(normalized, displayName, profile, inviteKey);
      }
      // On the host computer, try a local room first (for same-PC testing), then
      // connect directly peer-to-peer over encrypted WebRTC using the room code.
      try {
        await disposeP2pGuest();
        return await host.joinRoom(normalized, displayName, profile);
      } catch (error) {
        if (!(error instanceof RoomRequestError) || error.status !== 404) {
          throw error;
        }
      }
      await disposeHostBridge();
      const guest = new P2pGuestClient(normalized);
      p2pGuest = guest;
      guest.onStatusChange((status) => {
        if (p2pGuest === guest) {
          emitConnectionStatus(status === "reconnecting" ? "reconnecting" : "connected");
        }
      });
      try {
        const joined = await guest.join(displayName, profile);
        return { code: joined.code, uid: joined.uid };
      } catch (error) {
        if (p2pGuest === guest) {
          p2pGuest = null;
        }
        await guest.dispose();
        throw error;
      }
    },
    async getRoomPreview(code, inviteKey) {
      return host.getRoomPreview!(code, inviteKey);
    },
    async prepareBoss(lobby, stageId) {
      if (localCodes.has(lobby.code) || (bossSupport.parties && (stageId !== "peak" || bossSupport.couriers))) return;
      if (!uid || lobby.hostUid !== uid || lobby.settings.mode !== "solo" || lobby.status !== "lobby") {
        throw new RoomLogicError("A fresh solo table is required.");
      }
      local ??= createLocalRoomStore(uid);
      localCodes.add(lobby.code);
      localRoomCache.set(lobby.code, structuredClone(lobby));
    },
    subscribe(code, onChange) {
      const normalized = normalizeRoomCode(code);
      if (isP2pGuestRoom(normalized) && p2pGuest) {
        return p2pGuest.subscribe(onChange);
      }
      if (adoptDuel(normalized)) return store(normalized).subscribe(normalized, onChange);
      let unsubscribe = host.subscribe(normalized, (room, unavailable, reason) => {
        if (room && adoptDuel(normalized, room)) {
          unsubscribe();
          unsubscribe = store(normalized).subscribe(normalized, onChange);
        } else {
          if (hostBridge?.code === normalized) {
            syncHostBridgeRoom(room);
          }
          onChange(room, unavailable, reason);
        }
      });
      return () => unsubscribe();
    },
    async startGame(code, ...args) {
      const room = await store(code).startGame(code, ...args);
      syncHostBridgeRoom(room);
      return adoptDuel(code, room) ? getLocalRoomSnapshot(code)! : room;
    },
    flushRoom(code) { store(code).flushRoom?.(code); },
    async submitAction(code, action) {
      if (isP2pGuestRoom(code) && p2pGuest) {
        return p2pGuest.submitAction(action);
      }
      const next = await store(code).submitAction(code, action);
      syncHostBridgeRoom(next);
      return next;
    },
    async setPlayerProfile(code, profile) {
      if (isP2pGuestRoom(code) && p2pGuest) {
        return p2pGuest.setProfile(profile);
      }
      const next = await store(code).setPlayerProfile(code, profile);
      syncHostBridgeRoom(next);
      return next;
    },
    async returnToLobby(code) {
      const next = await store(code).returnToLobby(code);
      syncHostBridgeRoom(next);
      return next;
    },
    async setGameMode(code, mode) {
      const next = await store(code).setGameMode(code, mode);
      syncHostBridgeRoom(next);
      return next;
    },
    async setLobbySettings(code, update) {
      const next = await store(code).setLobbySettings(code, update);
      syncHostBridgeRoom(next);
      return next;
    },
    async setRoomLocked(code, locked) {
      const next = await host.setRoomLocked!(code, locked);
      syncHostBridgeRoom(next);
      return next;
    },
    async kickMember(code, playerUid) {
      if (hostBridge && hostBridge.code === normalizeRoomCode(code)) {
        hostBridge.kickedUids.add(playerUid);
      }
      const next = await host.kickMember!(code, playerUid);
      syncHostBridgeRoom(next);
      return next;
    },
    async setLobbyCustomization(code, playerUid, customization) {
      if (isP2pGuestRoom(code) && p2pGuest) {
        return p2pGuest.setCustomization(customization);
      }
      const next = await store(code).setLobbyCustomization(code, playerUid, customization);
      syncHostBridgeRoom(next);
      return next;
    },
    async setAiPlayerCount(code, count) {
      const next = await store(code).setAiPlayerCount!(code, count);
      syncHostBridgeRoom(next);
      return next;
    },
    async setAiDifficulty(code, playerUid, difficulty, clientMutationId) {
      const next = await store(code).setAiDifficulty!(code, playerUid, difficulty, clientMutationId);
      syncHostBridgeRoom(next);
      return next;
    },
    async leaveRoom(code) {
      const normalized = normalizeRoomCode(code);
      if (isP2pGuestRoom(normalized) && p2pGuest) {
        const guest = p2pGuest;
        p2pGuest = null;
        await guest.leave();
        emitConnectionStatus("connected");
        return;
      }
      if (hostBridge?.code === normalized) {
        await disposeHostBridge();
      }
      if (adoptDuel(normalized)) {
        await store(normalized).leaveRoom(normalized);
        localCodes.delete(normalized);
      }
      await host.leaveRoom(normalized);
    },
  };
}

function createLocalRoomStore(uid = getLocalUid()): RoomStore {
  const channel = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("kirbys-sweets-party-room-sync") : null;
  installLocalFlushHandler();
  let hostBridge: { code: string; bridge: P2pHostBridge; kickedUids: Set<string> } | null = null;
  let p2pGuest: P2pGuestClient | null = null;
  let deadlineTimer: number | null = null;
  const connectionListeners = new Set<(status: "connected" | "reconnecting") => void>();
  let currentConnectionStatus: "connected" | "reconnecting" = "connected";

  const emitConnectionStatus = (next: "connected" | "reconnecting") => {
    if (currentConnectionStatus === next) return;
    currentConnectionStatus = next;
    for (const listener of connectionListeners) {
      listener(next);
    }
  };

  const clearDeadline = () => {
    if (deadlineTimer !== null) {
      window.clearTimeout(deadlineTimer);
      deadlineTimer = null;
    }
  };

  const syncLocalMultiplayerRoom = (code: string, room: RoomState | null) => {
    clearDeadline();
    if (hostBridge && hostBridge.code === normalizeRoomCode(code)) {
      hostBridge.bridge.broadcastRoom(room);
    }
    const durationMs = room?.settings.turnDurationMs;
    const game = room?.game;
    if (
      room?.settings.mode === "multiplayer" &&
      typeof durationMs === "number" &&
      Number.isFinite(durationMs) &&
      durationMs > 0 &&
      game?.phase === "making" &&
      game.turnStartedAt > 0
    ) {
      const expectedTurnStartedAt = game.turnStartedAt;
      const delay = Math.max(0, expectedTurnStartedAt + durationMs - Date.now());
      deadlineTimer = window.setTimeout(() => {
        deadlineTimer = null;
        const current = getLocalRoomSnapshot(code);
        if (
          !current ||
          current.settings.mode !== "multiplayer" ||
          current.game?.phase !== "making" ||
          current.game.turnStartedAt !== expectedTurnStartedAt
        ) {
          return;
        }
        try {
          const next = mutateLocalRoom(
            code,
            (latest) =>
              submitCurrentGameAction(
                latest,
                latest.hostUid,
                { type: "timeoutTurn", turnStartedAt: expectedTurnStartedAt },
                Date.now(),
              ),
            channel,
            "immediate",
          );
          syncLocalMultiplayerRoom(code, next);
        } catch {
          // Next state update reschedules if needed.
        }
      }, delay);
    }
  };

  const disposeHostBridge = async () => {
    clearDeadline();
    const active = hostBridge;
    hostBridge = null;
    if (active) {
      await active.bridge.dispose();
    }
  };

  const disposeP2pGuest = async () => {
    const active = p2pGuest;
    p2pGuest = null;
    if (active) {
      await active.dispose();
    }
  };

  const isP2pGuestRoom = (code: string) => Boolean(p2pGuest && p2pGuest.code === normalizeRoomCode(code));

  const startLocalHostBridge = (code: string) => {
    const normalized = normalizeRoomCode(code);
    const kickedUids = new Set<string>();
    const bridge = new P2pHostBridge(normalized, {
      getRoom: () => getLocalRoomSnapshot(normalized),
      isKicked: (guestUid) => kickedUids.has(guestUid),
      joinGuest: async (guestUid, displayName, profile) => {
        const next = mutateLocalRoom(
          normalized,
          (room) => joinLobbyRoom(room, guestUid, sanitizeDisplayName(displayName), Date.now(), profile),
          channel,
          "immediate",
        );
        syncLocalMultiplayerRoom(normalized, next);
        return next;
      },
      submitGuestAction: async (guestUid, action) => {
        const next = mutateLocalRoom(
          normalized,
          (room) => submitCurrentGameAction(room, guestUid, action, Date.now()),
          channel,
          action.type === "selectToken" ? "visual" : "deferred",
        );
        syncLocalMultiplayerRoom(normalized, next);
        return next;
      },
      updateGuestProfile: async (guestUid, profile) => {
        const next = mutateLocalRoom(
          normalized,
          (room) => setPlayerProfile(room, guestUid, profile, Date.now()),
          channel,
          "immediate",
        );
        syncLocalMultiplayerRoom(normalized, next);
        return next;
      },
      updateGuestCustomization: async (guestUid, customization) => {
        const next = mutateLocalRoom(
          normalized,
          (room) => setLobbySeatCustomization(room, guestUid, guestUid, customization, Date.now()),
          channel,
          "immediate",
        );
        syncLocalMultiplayerRoom(normalized, next);
        return next;
      },
      leaveGuest: async (guestUid) => {
        const next = mutateLocalRoom(
          normalized,
          (room) => leaveRoom(room, guestUid, Date.now()),
          channel,
          "immediate",
        );
        syncLocalMultiplayerRoom(normalized, next);
        return next;
      },
    });
    hostBridge = { code: normalized, bridge, kickedUids };
  };

  return {
    kind: "local",
    canHotseat: true,
    async canHost() {
      return true;
    },
    subscribeConnectionStatus(listener) {
      connectionListeners.add(listener);
      listener(currentConnectionStatus);
      return () => {
        connectionListeners.delete(listener);
      };
    },
    flushRoom(code) {
      const normalized = normalizeRoomCode(code);
      const room = getLocalRoomSnapshot(normalized);
      if (!room) throw new Error("The saved table is unavailable.");
      persistLocalRoomNow(normalized, room, true);
    },
    async initialize() {
      return uid;
    },
    subscribe(code, onChange) {
      const normalized = normalizeRoomCode(code);
      if (isP2pGuestRoom(normalized) && p2pGuest) {
        return p2pGuest.subscribe(onChange);
      }
      addLocalSubscriber(normalized, onChange);
      emitLocalRoom(normalized);

      const handleStorage = (event: StorageEvent) => {
        if (event.key === localRoomKey(normalized)) {
          localRoomCache.set(normalized, newerRoom(localRoomCache.get(normalized) ?? null, readPersistedLocalRoom(normalized)));
          emitLocalRoom(normalized);
        }
      };

      const handleMessage = (event: MessageEvent<{ code?: string; room?: RoomState | null }>) => {
        if (event.data?.code === normalized) {
          if ("room" in (event.data ?? {})) {
            localRoomCache.set(normalized, newerRoom(localRoomCache.get(normalized) ?? null, event.data?.room ?? null));
          } else {
            localRoomCache.set(normalized, newerRoom(localRoomCache.get(normalized) ?? null, readPersistedLocalRoom(normalized)));
          }
          emitLocalRoom(normalized);
        }
      };

      window.addEventListener("storage", handleStorage);
      channel?.addEventListener("message", handleMessage as EventListener);

      return () => {
        window.removeEventListener("storage", handleStorage);
        channel?.removeEventListener("message", handleMessage as EventListener);
        removeLocalSubscriber(normalized, onChange);
      };
    },
    async createRoom(displayName, gameMode, playMode = "solo", requestedCode, profile = {}) {
      await disposeP2pGuest();
      await disposeHostBridge();
      const name = sanitizeDisplayName(displayName);
      const settings = playMode === "multiplayer" ? MULTIPLAYER_ROOM_SETTINGS : SOLO_ROOM_SETTINGS;
      const customCode = normalizeRoomCode(requestedCode ?? "");
      if (requestedCode?.trim() && customCode.length < 3) {
        throw new Error("Choose a room code with 3 to 12 letters or numbers.");
      }
      if (customCode) {
        const existingRoom = getLocalRoomSnapshot(customCode);
        if (existingRoom && existingRoom.hostUid !== uid) {
          throw new Error("That room code is already in use.");
        }
        const room = createLobbyRoom(customCode, uid, name, Date.now(), settings, gameMode, profile);
        commitLocalRoom(customCode, room, channel, "immediate");
        if (playMode === "multiplayer") {
          startLocalHostBridge(customCode);
        }
        return { code: customCode, uid };
      }
      for (let attempt = 0; attempt < 12; attempt += 1) {
        const code = generateRoomCode();
        if (getLocalRoomSnapshot(code)) {
          continue;
        }
        const room = createLobbyRoom(code, uid, name, Date.now(), settings, gameMode, profile);
        commitLocalRoom(code, room, channel, "immediate");
        if (playMode === "multiplayer") {
          startLocalHostBridge(code);
        }
        return { code, uid };
      }
      throw new Error("Could not generate a unique room code locally.");
    },
    async joinRoom(code, displayName, profile = {}) {
      const normalized = normalizeRoomCode(code);
      const localRoom = getLocalRoomSnapshot(normalized);
      if (localRoom) {
        await disposeP2pGuest();
        const next = joinLobbyRoom(localRoom, uid, sanitizeDisplayName(displayName), Date.now(), profile);
        commitLocalRoom(normalized, next, channel, "immediate");
        return { code: normalized, uid };
      }
      await disposeHostBridge();
      await disposeP2pGuest();
      const guest = new P2pGuestClient(normalized);
      p2pGuest = guest;
      guest.onStatusChange((status) => {
        if (p2pGuest === guest) {
          emitConnectionStatus(status === "reconnecting" ? "reconnecting" : "connected");
        }
      });
      try {
        const joined = await guest.join(sanitizeDisplayName(displayName), profile);
        return { code: joined.code, uid: joined.uid };
      } catch (error) {
        if (p2pGuest === guest) {
          p2pGuest = null;
        }
        await guest.dispose();
        throw error;
      }
    },
    async startGame(code, gameMode, seed, stageId, brokenLinks) {
      const next = mutateLocalRoom(
        code,
        (room) => startGameInRoom(room, uid, seed ?? makeSeed(uid, code, Date.now()), Date.now(), gameMode, stageId, brokenLinks),
        channel,
        "immediate",
      );
      syncLocalMultiplayerRoom(code, next);
      return next;
    },
    async submitAction(code, action) {
      if (isP2pGuestRoom(code) && p2pGuest) {
        return p2pGuest.submitAction(action);
      }
      const next = mutateLocalRoom(code, (room) => {
        if (room.settings.mode === "multiplayer") {
          if (action.type.startsWith("cheat")) {
            throw new RoomLogicError("In-game cheats are disabled in online multiplayer rooms.");
          }
          const game = room.game;
          const actor =
            game &&
            game.players[
              game.phase === "openingDraft" && game.setupDraft
                ? game.setupDraft.playerIndex
                : game.currentPlayerIndex
            ];
          const actorUid =
            actor?.controller === "ai" && !usesSubmittingSeat(action) ? actor.uid : uid;
          return submitCurrentGameAction(room, actorUid, action, Date.now());
        }
        return submitSoloAction(room, uid, action, Date.now());
      }, channel, action.type === "selectToken" ? "visual" : "deferred");
      syncLocalMultiplayerRoom(code, next);
      return next;
    },
    async leaveRoom(code) {
      const normalized = normalizeRoomCode(code);
      if (isP2pGuestRoom(normalized) && p2pGuest) {
        const guest = p2pGuest;
        p2pGuest = null;
        await guest.leave();
        emitConnectionStatus("connected");
        return;
      }
      if (hostBridge?.code === normalized) {
        await disposeHostBridge();
      }
      const next = mutateLocalRoom(normalized, (room) => leaveRoom(room, uid, Date.now()), channel, "immediate");
      syncLocalMultiplayerRoom(normalized, next);
    },
    async returnToLobby(code) {
      const next = mutateLocalRoom(
        code,
        (room) => returnRoomToLobby(room, uid, Date.now()),
        channel,
        "immediate",
      );
      syncLocalMultiplayerRoom(code, next);
      return next;
    },
    async setGameMode(code, gameMode) {
      const next = mutateLocalRoom(
        code,
        (room) => setRoomGameMode(room, uid, gameMode, Date.now()),
        channel,
        "immediate",
      );
      syncLocalMultiplayerRoom(code, next);
      return next;
    },
    async setLobbySettings(code, update) {
      const next = mutateLocalRoom(
        code,
        (room) => setRoomLobbySettings(room, uid, update, Date.now()),
        channel,
        "immediate",
      );
      syncLocalMultiplayerRoom(code, next);
      return next;
    },
    async setRoomLocked(code, locked) {
      const next = mutateLocalRoom(
        code,
        (room) => setRoomLocked(room, uid, locked, Date.now()),
        channel,
        "immediate",
      );
      syncLocalMultiplayerRoom(code, next);
      return next;
    },
    async kickMember(code, playerUid) {
      if (hostBridge && hostBridge.code === normalizeRoomCode(code)) {
        hostBridge.kickedUids.add(playerUid);
      }
      const next = mutateLocalRoom(
        code,
        (room) => kickLobbyMember(room, uid, playerUid, Date.now()),
        channel,
        "immediate",
      );
      syncLocalMultiplayerRoom(code, next);
      return next;
    },
    async setAiPlayerCount(code, count) {
      const next = mutateLocalRoom(code, (room) => setLocalAiPlayerCount(room, count, Date.now()), channel, "immediate");
      syncLocalMultiplayerRoom(code, next);
      return next;
    },
    async setAiDifficulty(code, playerUid, difficulty) {
      const next = mutateLocalRoom(
        code,
        (room) => setLocalAiDifficulty(room, uid, playerUid, difficulty, Date.now()),
        channel,
        "immediate",
      );
      syncLocalMultiplayerRoom(code, next);
      return next;
    },
    async setLobbyCustomization(code, playerUid, customization) {
      if (isP2pGuestRoom(code) && p2pGuest) {
        return p2pGuest.setCustomization(customization);
      }
      const next = mutateLocalRoom(
        code,
        (room) => setLobbySeatCustomization(room, uid, playerUid, customization, Date.now()),
        channel,
        "immediate",
      );
      syncLocalMultiplayerRoom(code, next);
      return next;
    },
    async setPlayerProfile(code, profile) {
      if (isP2pGuestRoom(code) && p2pGuest) {
        return p2pGuest.setProfile(profile);
      }
      const next = mutateLocalRoom(
        code,
        (room) => setPlayerProfile(room, uid, profile, Date.now()),
        channel,
        "immediate",
      );
      syncLocalMultiplayerRoom(code, next);
      return next;
    },
  };
}

function mutateLocalRoom<T extends RoomState | null>(
  code: string,
  transform: (room: RoomState) => T,
  channel?: BroadcastChannel | null,
  persistMode: "deferred" | "immediate" | "visual" = "deferred",
): T {
  const normalized = normalizeRoomCode(code);
  const room = getLocalRoomSnapshot(normalized);
  if (!room) {
    throw new Error("That room code does not exist.");
  }

  const next = transform(room);
  commitLocalRoom(normalized, next, channel, persistMode);
  return next;
}

function getLocalRoomSnapshot(code: string): RoomState | null {
  const normalized = normalizeRoomCode(code);
  if (localRoomCache.has(normalized)) {
    return localRoomCache.get(normalized) ?? null;
  }

  const room = readPersistedLocalRoom(normalized);
  localRoomCache.set(normalized, room);
  return room;
}

function readPersistedLocalRoom(code: string): RoomState | null {
  const raw = window.localStorage.getItem(localRoomKey(code));
  if (!raw) {
    return null;
  }

  let parsed: RoomState;
  let migrated: RoomState;
  try {
    parsed = parseSnapshot<RoomState>(raw);
    migrated = repairLocalNpcProfiles(restoreSavedRoom(parsed));
  } catch {
    return null;
  }
  if (migrated !== parsed) {
    // A full storage quota must never erase a readable save. The normal
    // flush on leaving a stage retries the write and reports any failure.
    try { persistLocalRoomNow(code, migrated, true); }
    catch { /* Keep the original snapshot and use the migrated copy in memory. */ }
  }
  return migrated;
}

function commitLocalRoom(
  code: string,
  room: RoomState | null,
  channel?: BroadcastChannel | null,
  persistMode: "deferred" | "immediate" | "visual" = "deferred",
) {
  const normalized = normalizeRoomCode(code);
  localRoomCache.set(normalized, room);
  emitLocalRoom(normalized);
  channel?.postMessage({ code: normalized, room });
  if (persistMode === "visual") return;
  if (persistMode === "immediate") {
    persistLocalRoomNow(normalized, room, true);
    broadcastLocalRoom(normalized, channel);
  } else {
    scheduleLocalRoomPersist(normalized, channel);
  }
}

function addLocalSubscriber(code: string, listener: LocalRoomListener) {
  const listeners = localRoomSubscribers.get(code) ?? new Set<LocalRoomListener>();
  listeners.add(listener);
  localRoomSubscribers.set(code, listeners);
}

function removeLocalSubscriber(code: string, listener: LocalRoomListener) {
  const listeners = localRoomSubscribers.get(code);
  if (!listeners) {
    return;
  }
  listeners.delete(listener);
  if (listeners.size === 0) {
    localRoomSubscribers.delete(code);
  }
}

function emitLocalRoom(code: string) {
  const listeners = localRoomSubscribers.get(code);
  if (!listeners) {
    return;
  }
  const room = localRoomCache.has(code) ? (localRoomCache.get(code) ?? null) : getLocalRoomSnapshot(code);
  for (const listener of listeners) {
    listener(room);
  }
}

function scheduleLocalRoomPersist(code: string, channel?: BroadcastChannel | null) {
  const existingHandle = localPersistTimers.get(code);
  if (existingHandle) {
    window.clearTimeout(existingHandle);
  }

  const handle = window.setTimeout(() => {
    localPersistTimers.delete(code);
    persistLocalRoomNow(code, localRoomCache.get(code) ?? null, true);
    broadcastLocalRoom(code, channel);
  }, LOCAL_PERSIST_DELAY_MS);

  localPersistTimers.set(code, handle);
}

function persistLocalRoomNow(code: string, room: RoomState | null, alreadyMigrated = false) {
  const pendingHandle = localPersistTimers.get(code);
  if (pendingHandle) {
    window.clearTimeout(pendingHandle);
    localPersistTimers.delete(code);
  }

  if (room === null) {
    window.localStorage.removeItem(localRoomKey(code));
    return;
  }

  const snapshot = alreadyMigrated ? room : migrateRoomState(room);
  window.localStorage.setItem(localRoomKey(code), stringifySnapshot(snapshot));
}

function broadcastLocalRoom(code: string, channel?: BroadcastChannel | null) {
  const payload = { code };
  if (channel) {
    channel.postMessage(payload);
    return;
  }

  if (typeof BroadcastChannel !== "undefined") {
    const transientChannel = new BroadcastChannel("kirbys-sweets-party-room-sync");
    transientChannel.postMessage(payload);
    transientChannel.close();
  }
}

function installLocalFlushHandler() {
  if (localFlushHandlerInstalled) {
    return;
  }

  window.addEventListener("pagehide", flushPendingLocalRoomWrites);
  localFlushHandlerInstalled = true;
}

function flushPendingLocalRoomWrites() {
  for (const [code] of localPersistTimers) {
    persistLocalRoomNow(code, localRoomCache.get(code) ?? null);
  }
}

function getLocalUid(): string {
  const sessionUid = window.sessionStorage.getItem(LOCAL_UID_KEY);
  if (sessionUid) {
    window.localStorage.setItem(LOCAL_UID_KEY, sessionUid);
    return sessionUid;
  }

  const existing = recoverPersistedLocalHostUid() ?? window.localStorage.getItem(LOCAL_UID_KEY);
  if (existing) {
    window.localStorage.setItem(LOCAL_UID_KEY, existing);
    window.sessionStorage.setItem(LOCAL_UID_KEY, existing);
    return existing;
  }

  const next = globalThis.crypto?.randomUUID?.() ?? `local-${Math.random().toString(36).slice(2, 10)}`;
  window.localStorage.setItem(LOCAL_UID_KEY, next);
  window.sessionStorage.setItem(LOCAL_UID_KEY, next);
  return next;
}

function recoverPersistedLocalHostUid(): string | null {
  // Finishing Free Play clears its Continue slot, but a campaign can still
  // be open in the other slot when this browser session starts.
  for (const key of [LOCAL_LAST_ROOM_KEY, STAGE_BOOKMARK_KEY]) {
    const code = normalizeRoomCode(window.localStorage.getItem(key) ?? "");
    if (!code) continue;
    const raw = window.localStorage.getItem(localRoomKey(code));
    if (!raw) continue;
    try {
      const room = migrateRoomState(parseSnapshot<RoomState>(raw));
      const humanMembers = room.members.filter((member) => member.controller === "human");
      if (humanMembers.length === 1 && humanMembers[0].uid === room.hostUid) return room.hostUid;
    } catch { /* A stale entry should not hide the other slot. */ }
  }
  return null;
}

function generateRoomCode(): string {
  let result = "";
  for (let index = 0; index < 5; index += 1) {
    const randomIndex = Math.floor(Math.random() * CODE_ALPHABET.length);
    result += CODE_ALPHABET[randomIndex];
  }
  return result;
}

function sanitizeDisplayName(value: string): string {
  const trimmed = value.trim();
  return trimmed || "Player";
}

function localRoomKey(code: string): string {
  return `${LOCAL_ROOM_PREFIX}${normalizeRoomCode(code)}`;
}

function makeSeed(uid: string, code: string, now: number): number {
  return hashText(`${uid}:${normalizeRoomCode(code)}:${now}`);
}

const LOCAL_TEST_UID_PREFIX = "ksp-test-seat-";
function setLocalAiPlayerCount(room: RoomState, count: number, now: number): RoomState {
  if (room.status !== "lobby") {
    throw new RoomLogicError("AI seats can only be changed before the match starts.");
  }
  const maxPlayers = maxPlayerCountForMode(room.gameMode);
  const humanCount = room.members.filter((member) => member.controller === "human").length;
  const minimumCount = room.settings.mode === "multiplayer" ? humanCount : 2;
  if (!Number.isInteger(count) || count < minimumCount || count > maxPlayers) {
    throw new RoomLogicError(`${room.gameMode === "classic" ? "Classic" : "Extended"} supports ${minimumCount} through ${maxPlayers} players.`);
  }
  const targetCount = count;

  const nextRoom = structuredClone(room) as RoomState;
  const humanMembers = nextRoom.members.filter((member) => member.controller === "human");
  const existingTests = nextRoom.members.filter((member) => member.controller === "ai");
  const desiredTests = Math.max(0, targetCount - humanMembers.length);
  const keptTests = existingTests.slice(0, desiredTests);

  while (keptTests.length < desiredTests) {
    const profileIndex = keptTests.length;
    const seatIndex = humanMembers.length + keptTests.length;
    const profile = aiNpcProfile(nextRoom.code, profileIndex, keptTests);
    keptTests.push({
      uid: `${LOCAL_TEST_UID_PREFIX}${profileIndex + 2}`,
      controller: "ai",
      aiDifficulty: DEFAULT_AI_DIFFICULTY,
      displayName: profile.name,
      avatarCharacter: profile.character,
      ...(profile.helper ? { avatarHelper: profile.helper } : {}),
      boardColor: firstAvailableBoardColor(
        seatIndex,
        [...humanMembers, ...keptTests].map(
          (member, memberIndex) => member.boardColor ?? defaultBoardColorForSeat(memberIndex),
        ),
      ),
      joinedAt: now + seatIndex + 1,
      isHost: false,
      presence: "active",
    });
  }

  keptTests.forEach((member) => {
    member.controller = "ai";
    member.aiDifficulty = normalizeAiDifficulty(member.aiDifficulty);
  });

  const baseSettings = room.settings.mode === "multiplayer" ? MULTIPLAYER_ROOM_SETTINGS : SOLO_ROOM_SETTINGS;
  nextRoom.settings = {
    ...baseSettings,
    turnDurationMs: room.settings.turnDurationMs,
    extendedExtraRecipeCards: room.settings.extendedExtraRecipeCards,
    extendedStorageMode: room.settings.extendedStorageMode,
  };
  nextRoom.members = [...humanMembers, ...keptTests];
  nextRoom.members.forEach((member) => {
    member.isHost = member.uid === nextRoom.hostUid;
    if (member.controller === "ai") {
      member.presence = "active";
    }
  });
  nextRoom.updatedAt = now;
  nextRoom.version += 1;
  return nextRoom;
}

function setLocalAiDifficulty(
  room: RoomState,
  actorUid: string,
  playerUid: string,
  difficulty: AiDifficulty,
  now: number,
): RoomState {
  if (room.status !== "lobby") {
    throw new RoomLogicError("AI difficulty can only be changed before the match starts.");
  }
  if (room.hostUid !== actorUid) {
    throw new RoomLogicError("Only the host can tune AI difficulty.");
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

function repairLocalNpcProfiles(room: RoomState): RoomState {
  const testMembers = room.members.filter((member) => member.controller === "ai");
  let nextRoom = room;

  testMembers.forEach((member, index) => {
    const profile = aiNpcProfile(room.code, index);
    const character = member.avatarCharacter ?? member.avatarHelper ?? profile.character;
    const boardColor = member.boardColor ?? defaultBoardColorForSeat(room.members.indexOf(member));
    const gamePlayer = room.game?.players.find((player) => player.uid === member.uid);
    const needsRepair =
      member.avatarCharacter !== character ||
      member.boardColor !== boardColor ||
      Boolean(
        gamePlayer &&
          (gamePlayer.avatarCharacter !== character || gamePlayer.boardColor !== boardColor),
      );
    if (!needsRepair) {
      return;
    }
    if (nextRoom === room) {
      nextRoom = structuredClone(room) as RoomState;
    }
    const mutableMember = nextRoom.members.find((entry) => entry.uid === member.uid);
    if (mutableMember) {
      mutableMember.avatarCharacter = character;
      mutableMember.boardColor = boardColor;
    }
    const mutablePlayer = nextRoom.game?.players.find((player) => player.uid === member.uid);
    if (mutablePlayer) {
      mutablePlayer.avatarCharacter = character;
      mutablePlayer.boardColor = boardColor;
    }
  });

  // In the Void both players can be knocked out by one placement. The
  // larger overkill score must never turn that draw into a win on reload.
  if (nextRoom.game?.phase === "finished" && !isVoidDuel(nextRoom.game) && !nextRoom.game.campaign?.crown) {
    const highScore = Math.max(...nextRoom.game.players.map((player) => player.score));
    const winner = nextRoom.game.players
      .filter((player) => player.score === highScore)
      .map((player) => player.displayName)
      .join(" and ");
    if (nextRoom.game.winner !== winner) {
      if (nextRoom === room) {
        nextRoom = structuredClone(room) as RoomState;
      }
      nextRoom.game!.winner = winner;
    }
  }

  return nextRoom;
}
