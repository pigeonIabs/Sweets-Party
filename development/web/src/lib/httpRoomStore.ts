import { parseSnapshot } from "../game/snapshotJson";
import type { AiDifficulty, GameAction, RoomState } from "../game/types";
import type { OnlineTunnelStatus, RoomStore } from "./roomStore";
import type { LobbySeatCustomization, PlayerProfileUpdate } from "../game/logic";
import type { RoomPreviewInfo } from "./p2pRoom";
import { normalizeRoomCode } from "../game/roomCode";

type SessionResponse = {
  uid: string;
  sessionToken?: string;
  canHost?: boolean;
  bossParties?: boolean;
  courierActions?: boolean;
};

type RoomResponse = {
  code: string;
  inviteKey?: string;
  room?: RoomState;
  uid: string;
};

const SESSION_TOKEN_STORAGE_KEY = "ksp-session-token";
const POLL_CLIENT_TIMEOUT_MS = 32_000;
const HIDDEN_POLL_DELAY_MS = 5_000;

export class RoomRequestError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export interface HttpRoomStore extends RoomStore {
  bossSupport(): Promise<{parties:boolean; couriers:boolean}>;
  canHost(): Promise<boolean>;
  bridgeP2pRequest(code: string, body: Record<string, unknown>): Promise<RoomState | null>;
}

export function createHttpRoomStore(serverUrl: string): HttpRoomStore {
  const baseUrl = normalizeServerUrl(serverUrl);
  const pollOnly =
    new URLSearchParams(window.location.search).get("transport") === "poll" ||
    window.location.hostname.toLowerCase().endsWith(".trycloudflare.com");
  let sessionPromise: Promise<SessionResponse> | null = null;
  let sessionToken: string | null = readStoredSessionToken();
  let actionQueue: Promise<unknown> = Promise.resolve();
  const connectionListeners = new Set<(status: "connected" | "reconnecting") => void>();
  let connectionStatus: "connected" | "reconnecting" = "connected";

  const setConnectionStatus = (next: "connected" | "reconnecting") => {
    if (connectionStatus === next) return;
    connectionStatus = next;
    for (const listener of connectionListeners) {
      listener(next);
    }
  };

  const request = <T = unknown>(
    path: string,
    options: {
      acceptNotModified?: boolean;
      body?: unknown;
      ifNoneMatch?: string;
      method: "GET" | "POST";
      signal?: AbortSignal;
      timeoutMs?: number;
    },
  ) => requestJson<T>(baseUrl, path, { ...options, sessionToken });

  const initialize = () => {
    if (!sessionPromise) {
      sessionPromise = request<SessionResponse>("/api/session", { method: "GET", timeoutMs: 12_000 })
        .then((session) => {
          if (session.sessionToken) {
            sessionToken = session.sessionToken;
            writeStoredSessionToken(session.sessionToken);
          }
          return session;
        })
        .catch((error) => {
          sessionPromise = null;
          throw error;
        });
    }
    return sessionPromise;
  };

  const updateRoom = async (code: string, endpoint: string, body?: unknown) =>
    (await request<{ room: RoomState }>(`/api/rooms/${normalizeRoomCode(code)}/${endpoint}`, {
      method: "POST",
      body,
      timeoutMs: 15_000,
    })).room;

  return {
    kind: "self-hosted",
    async bossSupport() {
      const session = await initialize();
      return { parties: !!session.bossParties, couriers: !!session.courierActions };
    },
    async canHost() {
      return Boolean((await initialize()).canHost);
    },
    async initialize() {
      return (await initialize()).uid;
    },
    subscribeConnectionStatus(listener) {
      connectionListeners.add(listener);
      listener(connectionStatus);
      return () => {
        connectionListeners.delete(listener);
      };
    },
    async prepareOnline(reconnect = false) {
      const response = await request<{ publicOrigin: string }>("/api/online", {
        method: "POST",
        body: reconnect ? { reconnect: true } : {},
        timeoutMs: 90_000,
      });
      return response.publicOrigin;
    },
    async getOnlineStatus() {
      const response = await request<{ status: OnlineTunnelStatus }>("/api/online", {
        method: "GET",
        timeoutMs: 8_000,
      });
      return response.status;
    },
    async getRoomPreview(code, inviteKey) {
      await initialize();
      const normalized = normalizeRoomCode(code);
      const query = inviteKey ? `?key=${encodeURIComponent(inviteKey)}` : "";
      const response = await request<{ preview: RoomPreviewInfo }>(
        `/api/rooms/${encodeURIComponent(normalized)}/preview${query}`,
        { method: "GET", timeoutMs: 10_000 },
      );
      return response.preview;
    },
    async bridgeP2pRequest(code, body) {
      const response = await request<{ room: RoomState | null }>(
        `/api/rooms/${normalizeRoomCode(code)}/p2p`,
        { method: "POST", body, timeoutMs: 12_000 },
      );
      return response.room;
    },
    subscribe(code, onChange) {
      const normalized = normalizeRoomCode(code);
      let disposed = false;
      let source: EventSource | null = null;
      let pollTimer: number | null = null;
      let pollInFlight = false;
      let pollController: AbortController | null = null;
      let lastVersion = -1;
      let pollDelay = 60;
      let consecutiveFailures = 0;

      const schedulePoll = () => {
        if (disposed) {
          return;
        }
        if (pollTimer !== null) {
          window.clearTimeout(pollTimer);
        }
        const delay =
          document.visibilityState === "hidden"
            ? Math.max(HIDDEN_POLL_DELAY_MS, pollDelay)
            : pollDelay;
        pollTimer = window.setTimeout(poll, delay);
      };

      const poll = async () => {
        if (disposed || pollInFlight) {
          return;
        }
        pollInFlight = true;
        pollTimer = null;
        pollController = new AbortController();
        try {
          const payload = await request<{ room: RoomState | null } | null>(
            `/api/rooms/${encodeURIComponent(normalized)}${lastVersion >= 0 ? `?waitVersion=${lastVersion}` : ""}`,
            {
              method: "GET",
              acceptNotModified: true,
              signal: pollController.signal,
              timeoutMs: POLL_CLIENT_TIMEOUT_MS,
            },
          );
          pollDelay = 60;
          consecutiveFailures = 0;
          setConnectionStatus("connected");
          if (!disposed && payload) {
            if (!payload.room) {
              onChange(null, false, "The host closed this room.");
              return;
            }
            if (payload.room.version !== lastVersion) {
              lastVersion = payload.room.version;
            }
            onChange(payload.room);
          }
        } catch (error) {
          if (disposed) {
            return;
          }
          if (error instanceof RoomRequestError && (error.status === 403 || error.status === 404)) {
            setConnectionStatus("connected");
            onChange(null, false, error.message);
            return;
          }
          consecutiveFailures += 1;
          setConnectionStatus("reconnecting");
          pollDelay = Math.min(5_000, Math.max(400, pollDelay * 2));
          if (consecutiveFailures >= 12) {
            onChange(null, true, "Lost connection to the host.");
            return;
          }
        } finally {
          pollController = null;
          pollInFlight = false;
          if (!disposed) {
            schedulePoll();
          }
        }
      };

      const refreshFocusedPage = () => {
        if (!pollOnly || disposed || document.visibilityState === "hidden") {
          return;
        }
        if (pollTimer !== null) {
          window.clearTimeout(pollTimer);
          pollTimer = null;
        }
        void poll();
      };

      const connect = async () => {
        let initialRoom: RoomState | null = null;
        let lastError: unknown = null;
        for (let attempt = 0; attempt < 3 && !disposed; attempt += 1) {
          try {
            await initialize();
            const initial = await request<{ room: RoomState }>(
              `/api/rooms/${encodeURIComponent(normalized)}`,
              { method: "GET", timeoutMs: 12_000 },
            );
            initialRoom = initial.room;
            setConnectionStatus("connected");
            break;
          } catch (error) {
            lastError = error;
            if (error instanceof RoomRequestError && (error.status === 403 || error.status === 404)) {
              break;
            }
            if (attempt < 2) {
              setConnectionStatus("reconnecting");
              await new Promise((resolveDelay) => window.setTimeout(resolveDelay, 600 * (attempt + 1)));
            }
          }
        }
        if (disposed) {
          return;
        }
        if (!initialRoom) {
          const gone = lastError instanceof RoomRequestError && (lastError.status === 403 || lastError.status === 404);
          const message = lastError instanceof Error ? lastError.message : undefined;
          onChange(null, !gone, message);
          return;
        }
        lastVersion = initialRoom.version;
        onChange(initialRoom);
        // A solo save can switch to the local rules during the first delivery.
        if (disposed) return;

        if (pollOnly) {
          window.addEventListener("focus", refreshFocusedPage);
          window.addEventListener("pageshow", refreshFocusedPage);
          document.addEventListener("visibilitychange", refreshFocusedPage);
          schedulePoll();
          return;
        }

        source = new EventSource(`${baseUrl}/api/rooms/${encodeURIComponent(normalized)}/events`, {
          withCredentials: true,
        });
        source.addEventListener("open", () => {
          if (!disposed) {
            setConnectionStatus("connected");
          }
        });
        source.addEventListener("room", (event) => {
          if (disposed || !(event instanceof MessageEvent)) {
            return;
          }
          try {
            const payload = parseSnapshot<{ room: RoomState | null }>(event.data);
            lastVersion = payload.room?.version ?? lastVersion;
            setConnectionStatus("connected");
            onChange(payload.room);
          } catch {
            // A later server event will replace a malformed or partial frame.
          }
        });
        source.addEventListener("room-closed", () => {
          if (!disposed) {
            setConnectionStatus("connected");
            onChange(null, false, "The room was closed.");
            source?.close();
          }
        });
        source.addEventListener("error", () => {
          if (disposed) return;
          setConnectionStatus("reconnecting");
        });
      };

      void connect();
      return () => {
        disposed = true;
        source?.close();
        pollController?.abort();
        if (pollTimer !== null) {
          window.clearTimeout(pollTimer);
        }
        window.removeEventListener("focus", refreshFocusedPage);
        window.removeEventListener("pageshow", refreshFocusedPage);
        document.removeEventListener("visibilitychange", refreshFocusedPage);
        setConnectionStatus("connected");
      };
    },
    async createRoom(displayName, gameMode, playMode = "solo", requestedCode = "", profile: PlayerProfileUpdate = {}) {
      await initialize();
      const response = await request<RoomResponse>("/api/rooms", {
        method: "POST",
        body: { displayName, gameMode, playMode, requestedCode, ...profile },
        timeoutMs: 12_000,
      });
      return { code: response.code, uid: response.uid, ...(response.inviteKey ? { inviteKey: response.inviteKey } : {}) };
    },
    async joinRoom(code, displayName, profile: PlayerProfileUpdate = {}, inviteKey?: string) {
      await initialize();
      const normalized = normalizeRoomCode(code);
      const response = await request<RoomResponse>(`/api/rooms/${normalized}/join`, {
        method: "POST",
        body: { displayName, ...(inviteKey ? { inviteKey } : {}), ...profile },
        timeoutMs: 12_000,
      });
      return { code: response.code, uid: response.uid };
    },
    async startGame(code, gameMode, seed, stageId, brokenLinks) {
      return updateRoom(code, "start", { gameMode, stageId, brokenLinks, ...(seed === undefined ? {} : { seed }) });
    },
    async submitAction(code, action: GameAction) {
      const operation = actionQueue.catch(() => undefined).then(() =>
        request<{ room: RoomState }>(`/api/rooms/${normalizeRoomCode(code)}/actions`, {
          method: "POST",
          body: { action },
          timeoutMs: 12_000,
        }),
      );
      actionQueue = operation;
      return (await operation).room;
    },
    async leaveRoom(code) {
      await request(`/api/rooms/${normalizeRoomCode(code)}/leave`, { method: "POST", timeoutMs: 8_000 });
    },
    async returnToLobby(code) {
      return updateRoom(code, "lobby");
    },
    async setGameMode(code, gameMode) {
      return updateRoom(code, "mode", { gameMode });
    },
    async setLobbySettings(code, update) {
      return updateRoom(code, "settings", update);
    },
    async setRoomLocked(code, locked) {
      return updateRoom(code, "lock", { locked });
    },
    async kickMember(code, playerUid) {
      return updateRoom(code, "kick", { playerUid });
    },
    async setLobbyCustomization(
      code: string,
      playerUid: string,
      customization: LobbySeatCustomization,
    ) {
      return updateRoom(code, "customization", { playerUid, ...customization });
    },
    async setPlayerProfile(code, profile) {
      return updateRoom(code, "profile", profile);
    },
    async setAiPlayerCount(code: string, count: number) {
      return updateRoom(code, "players", { count });
    },
    async setAiDifficulty(code: string, playerUid: string, difficulty: AiDifficulty, clientMutationId?: number) {
      return updateRoom(code, "difficulty", { clientMutationId, difficulty, playerUid });
    },
  };
}

function normalizeServerUrl(value: string): string {
  const resolved = value.trim() === "same-origin" ? window.location.origin : value.trim();
  return resolved.replace(/\/+$/, "");
}

function readStoredSessionToken(): string | null {
  try {
    return window.sessionStorage.getItem(SESSION_TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

function writeStoredSessionToken(token: string): void {
  try {
    window.sessionStorage.setItem(SESSION_TOKEN_STORAGE_KEY, token);
  } catch {
    // In-memory token still serves the active visit.
  }
}

function combineSignals(signal?: AbortSignal, timeoutMs?: number): { signal?: AbortSignal; cleanup: () => void } {
  if (!signal && !timeoutMs) {
    return { signal: undefined, cleanup: () => undefined };
  }
  const controller = new AbortController();
  let timer: number | null = null;
  const onAbort = () => controller.abort(signal?.reason);
  if (signal) {
    if (signal.aborted) {
      controller.abort(signal.reason);
    } else {
      signal.addEventListener("abort", onAbort, { once: true });
    }
  }
  if (timeoutMs) {
    timer = window.setTimeout(() => controller.abort(new Error("Request timed out.")), timeoutMs);
  }
  return {
    signal: controller.signal,
    cleanup: () => {
      if (timer !== null) window.clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    },
  };
}

async function requestJson<T = unknown>(
  baseUrl: string,
  path: string,
  options: {
    acceptNotModified?: boolean;
    body?: unknown;
    ifNoneMatch?: string;
    method: "GET" | "POST";
    sessionToken?: string | null;
    signal?: AbortSignal;
    timeoutMs?: number;
  },
): Promise<T> {
  const headers: Record<string, string> = {};
  if (options.method === "POST") {
    headers["X-KSP-Client"] = "1";
  }
  if (options.sessionToken) {
    headers["X-KSP-Session"] = options.sessionToken;
  }
  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  if (options.ifNoneMatch) {
    headers["If-None-Match"] = options.ifNoneMatch;
  }
  const combined = combineSignals(options.signal, options.timeoutMs);
  let response: Response;
  try {
    response = await fetch(`${baseUrl}${path}`, {
      method: options.method,
      credentials: "include",
      signal: combined.signal,
      headers: Object.keys(headers).length ? headers : undefined,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });
  } finally {
    combined.cleanup();
  }

  if (response.status === 304 && options.acceptNotModified) {
    return null as T;
  }

  const contentType = response.headers.get("content-type")?.toLowerCase() ?? "";
  if (!contentType.includes("application/json")) {
    throw new Error(`The room host at ${baseUrl || "this page"} is unavailable.`);
  }

  const payload = parseSnapshot<{ error?: string } | T | null>(await response.text());
  if (!response.ok) {
    const message = payload && typeof payload === "object" && "error" in payload ? payload.error : null;
    throw new RoomRequestError(message || `The room host returned ${response.status}.`, response.status);
  }
  return payload as T;
}
