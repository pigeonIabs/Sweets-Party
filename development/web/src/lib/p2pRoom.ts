import { joinRoom, type Room, type RoomError } from "trystero";
import type {
  BoardColor,
  CharacterTokenId,
  GameAction,
  GameMode,
  RoomState,
} from "../game/types";
import {
  isBoardColor,
  isCharacterTokenId,
  isProfileAvatarImage,
  isProfileFlame,
} from "../game/customization";
import { isPinId } from "../game/pins";
import {
  maxPlayerCountForMode,
  type LobbySeatCustomization,
  type PlayerProfileUpdate,
} from "../game/logic";
import { isValidGameActionPayload, redactRoomForViewer } from "../game/redactRoom";
import { normalizeRoomCode } from "../game/roomCode";
import { parseSnapshot, stringifySnapshot } from "../game/snapshotJson";

const P2P_APP_ID = "kirbys-sweets-party-p2p-v1";
const P2P_AVATAR_PREFIX = "p2p-avatar:";
const MAX_PEER_MESSAGES_PER_WINDOW = 45;
const PEER_RATE_WINDOW_MS = 5_000;
const HOST_DISCOVERY_TIMEOUT_MS = 14_000;
const RPC_TIMEOUT_MS = 12_000;

export const P2P_ICE_SERVERS: RTCIceServer[] = [
  { urls: "stun:stun.cloudflare.com:3478" },
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun1.l.google.com:19302" },
  { urls: "stun:stun2.l.google.com:19302" },
  { urls: "stun:stun.stunprotocol.org:3478" },
];

export type P2pConnectionStatus = "connecting" | "connected" | "reconnecting" | "disconnected";

export interface RoomPreviewInfo {
  code: string;
  hostName: string;
  gameMode: GameMode;
  status: RoomState["status"];
  locked: boolean;
  humanCount: number;
  memberCount: number;
  maxPlayers: number;
  alreadySeated: boolean;
  requiresKey?: boolean;
  keyValid?: boolean;
  canJoin: boolean;
}

type HostHello = {
  role: "host";
  code: string;
  hostName: string;
  createdAt: number;
};

type P2pRpcRequest =
  | { op: "preview" }
  | { op: "join"; displayName: string; profile: Record<string, unknown> }
  | { op: "action"; action: unknown }
  | { op: "profile"; profile: Record<string, unknown> }
  | { op: "customization"; boardColor?: unknown; character?: unknown }
  | { op: "leave" }
  | { op: "avatar"; hash: string };

type P2pRpcResponse =
  | { ok: true; uid?: string; roomJson?: string; preview?: RoomPreviewInfo; dataUrl?: string }
  | { ok: false; error: string; status?: number };

type P2pRoomPush =
  | { kind: "room"; roomJson: string }
  | { kind: "closed"; reason: string; kicked?: boolean };

export interface P2pHostBackend {
  getRoom(): RoomState | null;
  isKicked(uid: string): boolean;
  joinGuest(uid: string, displayName: string, profile: PlayerProfileUpdate): Promise<RoomState>;
  submitGuestAction(uid: string, action: GameAction): Promise<RoomState>;
  updateGuestProfile(uid: string, profile: PlayerProfileUpdate): Promise<RoomState>;
  updateGuestCustomization(uid: string, customization: LobbySeatCustomization): Promise<RoomState>;
  leaveGuest(uid: string): Promise<RoomState | null>;
}

function createEncryptedTrysteroRoom(code: string): Room {
  const normalized = normalizeRoomCode(code);
  return joinRoom(
    {
      appId: P2P_APP_ID,
      password: `ksp-v1-secret:${normalized}`,
      identity: "local",
      maxUsers: 8,
      maxReceiveBytes: 420_000,
      trickleIce: true,
      relayConfig: {
        redundancy: 6,
        warnOnRelayFailure: false,
      },
      rtcConfig: {
        iceServers: P2P_ICE_SERVERS,
      },
    },
    normalized,
  );
}

function hashAvatarString(dataUrl: string): string {
  // Fast deterministic 64-bit FNV-1a pair for content-addressed P2P avatar caching.
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < dataUrl.length; i += 1) {
    const ch = dataUrl.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ ((ch + i) & 0xff), 0x85ebca6b) >>> 0;
  }
  return `${h1.toString(16).padStart(8, "0")}${h2.toString(16).padStart(8, "0")}${dataUrl.length.toString(16)}`;
}

function sanitizeIncomingProfile(
  raw: Record<string, unknown>,
  allowAvatarRemoval: boolean,
): PlayerProfileUpdate | null {
  if (
    (raw.displayName !== undefined && typeof raw.displayName !== "string") ||
    (raw.character !== undefined && !isCharacterTokenId(raw.character)) ||
    (raw.avatarImage !== undefined &&
      !(allowAvatarRemoval && raw.avatarImage === null) &&
      !isProfileAvatarImage(raw.avatarImage)) ||
    (raw.profilePin !== undefined && raw.profilePin !== null && !isPinId(raw.profilePin)) ||
    (raw.preferredBoard !== undefined && !isBoardColor(raw.preferredBoard)) ||
    (raw.profileFlame !== undefined && raw.profileFlame !== null && !isProfileFlame(raw.profileFlame)) ||
    (raw.soulMelterExFlames !== undefined && typeof raw.soulMelterExFlames !== "boolean")
  ) {
    return null;
  }
  return {
    ...(typeof raw.displayName === "string" ? { displayName: raw.displayName.trim().slice(0, 32) } : {}),
    ...(isCharacterTokenId(raw.character) ? { character: raw.character } : {}),
    ...(isBoardColor(raw.preferredBoard) ? { preferredBoard: raw.preferredBoard } : {}),
    ...(isPinId(raw.profilePin) || raw.profilePin === null ? { profilePin: raw.profilePin } : {}),
    ...(isProfileFlame(raw.profileFlame)
      ? { profileFlame: raw.profileFlame }
      : raw.profileFlame === null
        ? { profileFlame: null }
        : {}),
    ...(typeof raw.soulMelterExFlames === "boolean" ? { soulMelterExFlames: raw.soulMelterExFlames } : {}),
    ...(isProfileAvatarImage(raw.avatarImage)
      ? { avatarImage: raw.avatarImage }
      : allowAvatarRemoval && raw.avatarImage === null
        ? { avatarImage: null }
        : {}),
  };
}

export class P2pHostBridge {
  readonly code: string;
  readonly #backend: P2pHostBackend;
  readonly #onPeersChanged?: (connectedUids: ReadonlySet<string>) => void;
  readonly #room: Room;
  readonly #helloAction;
  readonly #rpcAction;
  readonly #pushAction;
  readonly #peerToUid = new Map<string, string>();
  readonly #uidToPeers = new Map<string, Set<string>>();
  readonly #rateBuckets = new Map<string, number[]>();
  readonly #avatarCache = new Map<string, string>();
  #disposed = false;

  constructor(
    code: string,
    backend: P2pHostBackend,
    onPeersChanged?: (connectedUids: ReadonlySet<string>) => void,
  ) {
    this.code = normalizeRoomCode(code);
    this.#backend = backend;
    this.#onPeersChanged = onPeersChanged;
    this.#room = createEncryptedTrysteroRoom(this.code);
    this.#helloAction = this.#room.makeAction<string>("hello");
    this.#rpcAction = this.#room.makeAction<string, string>("rpc", { kind: "request" });
    this.#pushAction = this.#room.makeAction<string>("push");

    this.#room.onPeerJoin(({ peerId, userId }) => {
      if (this.#disposed) return;
      const guestUid = `p2p-${userId}`;
      this.#peerToUid.set(peerId, guestUid);
      const set = this.#uidToPeers.get(guestUid) ?? new Set<string>();
      set.add(peerId);
      this.#uidToPeers.set(guestUid, set);
      this.#notifyPeers();

      const current = this.#backend.getRoom();
      if (!current) return;
      const hostMember = current.members.find((member) => member.uid === current.hostUid);
      const helloPayload: HostHello = {
        role: "host",
        code: current.code,
        hostName: hostMember?.displayName || "Host",
        createdAt: current.createdAt,
      };
      void this.#helloAction
        .send(JSON.stringify(helloPayload), { target: peerId })
        .catch(() => undefined);

      // If this peer is already seated (e.g., after a reconnect or page reload),
      // push their fresh sanitized room snapshot right away.
      if (current.members.some((member) => member.uid === guestUid)) {
        void this.#pushSnapshotToPeer(peerId, guestUid, current);
      }
    });

    this.#room.onPeerLeave(({ peerId }) => {
      const guestUid = this.#peerToUid.get(peerId);
      this.#peerToUid.delete(peerId);
      if (guestUid) {
        const set = this.#uidToPeers.get(guestUid);
        set?.delete(peerId);
        if (set?.size === 0) {
          this.#uidToPeers.delete(guestUid);
        }
      }
      this.#notifyPeers();
    });

    this.#rpcAction.onRequest(async (rawRequest, context): Promise<string> => {
      const reply = (payload: P2pRpcResponse) => JSON.stringify(payload);
      if (this.#disposed) {
        return reply({ ok: false, error: "This room is closed.", status: 404 });
      }
      const guestUid = `p2p-${context.userId}`;
      if (!this.#allowPeerMessage(guestUid)) {
        return reply({ ok: false, error: "Too many requests. Slow down for a moment.", status: 429 });
      }
      const current = this.#backend.getRoom();
      if (!current) {
        return reply({ ok: false, error: "This room is closed.", status: 404 });
      }
      if (this.#backend.isKicked(guestUid)) {
        return reply({ ok: false, error: "The host removed you from this room.", status: 403 });
      }
      let request: P2pRpcRequest;
      try {
        request = JSON.parse(rawRequest) as P2pRpcRequest;
      } catch {
        return reply({ ok: false, error: "Malformed room request.", status: 400 });
      }
      if (!request || typeof request !== "object" || typeof request.op !== "string") {
        return reply({ ok: false, error: "Malformed room request.", status: 400 });
      }

      try {
        switch (request.op) {
          case "preview": {
            const hostMember = current.members.find((member) => member.uid === current.hostUid);
            const humanCount = current.members.filter((member) => member.controller === "human").length;
            const maxPlayers = maxPlayerCountForMode(current.gameMode);
            const alreadySeated = current.members.some((member) => member.uid === guestUid);
            const hasOpenSeat =
              current.members.length < maxPlayers ||
              current.members.some((member) => member.controller === "ai");
            const canJoin =
              alreadySeated || (current.status === "lobby" && !current.locked && hasOpenSeat);
            return reply({
              ok: true,
              preview: {
                code: current.code,
                hostName: hostMember?.displayName || "Host",
                gameMode: current.gameMode,
                status: current.status,
                locked: Boolean(current.locked),
                humanCount,
                memberCount: current.members.length,
                maxPlayers,
                alreadySeated,
                canJoin,
              },
            });
          }
          case "join": {
            const displayName =
              typeof request.displayName === "string"
                ? request.displayName.trim().slice(0, 32) || "Player"
                : "Player";
            const profile = sanitizeIncomingProfile(
              request.profile && typeof request.profile === "object" ? request.profile : {},
              false,
            );
            if (!profile) {
              return reply({ ok: false, error: "Choose a valid player profile.", status: 400 });
            }
            const next = await this.#backend.joinGuest(guestUid, displayName, profile);
            return reply({
              ok: true,
              uid: guestUid,
              roomJson: this.#serializeForPeer(next, guestUid),
            });
          }
          case "action": {
            if (!current.members.some((member) => member.uid === guestUid)) {
              return reply({ ok: false, error: "Join the room before playing.", status: 403 });
            }
            if (!isValidGameActionPayload(request.action, { allowCheats: false })) {
              return reply({ ok: false, error: "That game action is unavailable in online play.", status: 400 });
            }
            const next = await this.#backend.submitGuestAction(guestUid, request.action);
            return reply({
              ok: true,
              roomJson: this.#serializeForPeer(next, guestUid),
            });
          }
          case "profile": {
            if (!current.members.some((member) => member.uid === guestUid)) {
              return reply({ ok: false, error: "Join the room before updating your profile.", status: 403 });
            }
            const profile = sanitizeIncomingProfile(
              request.profile && typeof request.profile === "object" ? request.profile : {},
              true,
            );
            if (!profile) {
              return reply({ ok: false, error: "Choose a valid player profile.", status: 400 });
            }
            const next = await this.#backend.updateGuestProfile(guestUid, profile);
            return reply({
              ok: true,
              roomJson: this.#serializeForPeer(next, guestUid),
            });
          }
          case "customization": {
            if (!current.members.some((member) => member.uid === guestUid)) {
              return reply({ ok: false, error: "Join the room before customizing your seat.", status: 403 });
            }
            const boardColor = request.boardColor;
            const character = request.character;
            if (
              (boardColor === undefined && character === undefined) ||
              (boardColor !== undefined && !isBoardColor(boardColor)) ||
              (character !== undefined && !isCharacterTokenId(character))
            ) {
              return reply({ ok: false, error: "Choose a valid seat customization.", status: 400 });
            }
            const next = await this.#backend.updateGuestCustomization(guestUid, {
              ...(boardColor !== undefined ? { boardColor: boardColor as BoardColor } : {}),
              ...(character !== undefined ? { character: character as CharacterTokenId } : {}),
            });
            return reply({
              ok: true,
              roomJson: this.#serializeForPeer(next, guestUid),
            });
          }
          case "leave": {
            if (current.members.some((member) => member.uid === guestUid)) {
              await this.#backend.leaveGuest(guestUid);
            }
            return reply({ ok: true });
          }
          case "avatar": {
            if (!current.members.some((member) => member.uid === guestUid)) {
              return reply({ ok: false, error: "Join the room first.", status: 403 });
            }
            if (typeof request.hash !== "string" || !/^[a-f0-9]{10,32}$/i.test(request.hash)) {
              return reply({ ok: false, error: "Unknown avatar.", status: 404 });
            }
            const dataUrl = this.#avatarCache.get(request.hash);
            if (!dataUrl) {
              return reply({ ok: false, error: "Avatar unavailable.", status: 404 });
            }
            return reply({ ok: true, dataUrl });
          }
          default:
            return reply({ ok: false, error: "Unknown request.", status: 400 });
        }
      } catch (error) {
        return reply({
          ok: false,
          error: error instanceof Error ? error.message : "The host could not complete that request.",
          status: 409,
        });
      }
    });
  }

  getConnectedUids(): Set<string> {
    return new Set(this.#uidToPeers.keys());
  }

  broadcastRoom(room: RoomState | null): void {
    if (this.#disposed) return;
    if (!room) {
      const closedMessage: P2pRoomPush = { kind: "closed", reason: "The host closed this room." };
      for (const peerId of this.#peerToUid.keys()) {
        void this.#pushAction
          .send(JSON.stringify(closedMessage), { target: peerId })
          .catch(() => undefined);
      }
      return;
    }

    for (const [peerId, guestUid] of this.#peerToUid.entries()) {
      if (this.#backend.isKicked(guestUid)) {
        const kickedMessage: P2pRoomPush = {
          kind: "closed",
          reason: "The host removed you from this room.",
          kicked: true,
        };
        void this.#pushAction
          .send(JSON.stringify(kickedMessage), { target: peerId })
          .catch(() => undefined);
        continue;
      }
      if (!room.members.some((member) => member.uid === guestUid)) {
        continue;
      }
      void this.#pushSnapshotToPeer(peerId, guestUid, room);
    }
  }

  async dispose(): Promise<void> {
    if (this.#disposed) return;
    this.broadcastRoom(null);
    this.#disposed = true;
    this.#peerToUid.clear();
    this.#uidToPeers.clear();
    this.#avatarCache.clear();
    await this.#room.leave().catch(() => undefined);
  }

  #notifyPeers(): void {
    this.#onPeersChanged?.(this.getConnectedUids());
  }

  #allowPeerMessage(guestUid: string): boolean {
    const now = Date.now();
    const history = (this.#rateBuckets.get(guestUid) ?? []).filter(
      (timestamp) => now - timestamp < PEER_RATE_WINDOW_MS,
    );
    if (history.length >= MAX_PEER_MESSAGES_PER_WINDOW) {
      this.#rateBuckets.set(guestUid, history);
      return false;
    }
    history.push(now);
    this.#rateBuckets.set(guestUid, history);
    return true;
  }

  #mapAvatar(avatarImage: string): string {
    if (!avatarImage.startsWith("data:image/")) {
      return avatarImage;
    }
    const hash = hashAvatarString(avatarImage);
    if (!this.#avatarCache.has(hash)) {
      if (this.#avatarCache.size >= 48) {
        const oldest = this.#avatarCache.keys().next().value;
        if (oldest) this.#avatarCache.delete(oldest);
      }
      this.#avatarCache.set(hash, avatarImage);
    }
    return `${P2P_AVATAR_PREFIX}${hash}`;
  }

  #serializeForPeer(room: RoomState, guestUid: string): string {
    const connected = this.getConnectedUids();
    const connectionStates = new Map<string, "online" | "reconnecting">();
    for (const member of room.members) {
      if (member.controller !== "human") continue;
      if (member.uid === room.hostUid) {
        connectionStates.set(member.uid, "online");
      } else if (member.uid.startsWith("p2p-")) {
        connectionStates.set(member.uid, connected.has(member.uid) ? "online" : "reconnecting");
      } else if (member.connectionState) {
        connectionStates.set(member.uid, member.connectionState);
      }
    }
    const sanitized = redactRoomForViewer(room, guestUid, {
      keepInviteKey: false,
      keepAiDrafts: false,
      connectionStates,
      mapAvatar: (avatarImage) => this.#mapAvatar(avatarImage),
    });
    return stringifySnapshot(sanitized);
  }

  async #pushSnapshotToPeer(peerId: string, guestUid: string, room: RoomState): Promise<void> {
    const roomJson = this.#serializeForPeer(room, guestUid);
    const pushMessage: P2pRoomPush = { kind: "room", roomJson };
    await this.#pushAction.send(JSON.stringify(pushMessage), { target: peerId }).catch(() => undefined);
  }
}

export class P2pGuestClient {
  readonly code: string;
  readonly #room: Room;
  readonly #helloAction;
  readonly #rpcAction;
  readonly #pushAction;
  #hostPeerId: string | null = null;
  #hostReadyResolvers: Array<{ resolve: (peerId: string) => void; reject: (error: Error) => void }> = [];
  #lastFatalConnectError: string | null = null;
  #uid: string | null = null;
  #disposed = false;
  #status: P2pConnectionStatus = "connecting";
  readonly #roomListeners = new Set<(room: RoomState | null, unavailable?: boolean, reason?: string) => void>();
  readonly #statusListeners = new Set<(status: P2pConnectionStatus) => void>();
  readonly #avatarUrls = new Map<string, string>();
  readonly #pendingAvatars = new Set<string>();
  #latestRawRoom: RoomState | null = null;
  #latestRoom: RoomState | null = null;
  #disconnectTimer: number | null = null;

  constructor(code: string) {
    this.code = normalizeRoomCode(code);
    this.#room = createEncryptedTrysteroRoom(this.code);
    this.#helloAction = this.#room.makeAction<string>("hello");
    this.#rpcAction = this.#room.makeAction<string, string>("rpc", { kind: "request" });
    this.#pushAction = this.#room.makeAction<string>("push");

    this.#helloAction.onMessage((rawHello, context) => {
      if (this.#disposed) return;
      let hello: HostHello;
      try {
        hello = JSON.parse(rawHello) as HostHello;
      } catch {
        return;
      }
      if (hello?.role !== "host" || normalizeRoomCode(hello.code) !== this.code) {
        return;
      }
      if (this.#disconnectTimer !== null) {
        window.clearTimeout(this.#disconnectTimer);
        this.#disconnectTimer = null;
      }
      this.#hostPeerId = context.peerId;
      this.#setStatus("connected");
      const waiters = this.#hostReadyResolvers.splice(0);
      for (const waiter of waiters) {
        waiter.resolve(context.peerId);
      }
    });

    this.#pushAction.onMessage((rawMessage, context) => {
      if (this.#disposed || (this.#hostPeerId && context.peerId !== this.#hostPeerId)) {
        return;
      }
      let message: P2pRoomPush;
      try {
        message = JSON.parse(rawMessage) as P2pRoomPush;
      } catch {
        return;
      }
      if (message.kind === "closed") {
        this.#latestRoom = null;
        this.#setStatus("disconnected");
        for (const listener of this.#roomListeners) {
          listener(null, false, message.reason);
        }
        return;
      }
      if (message.kind === "room" && typeof message.roomJson === "string") {
        try {
          const parsed = parseSnapshot<RoomState>(message.roomJson);
          this.#applyIncomingRoom(parsed);
        } catch {
          // Wait for the next full snapshot if a frame could not parse.
        }
      }
    });

    this.#room.onPeerLeave(({ peerId }) => {
      if (this.#disposed || peerId !== this.#hostPeerId) {
        return;
      }
      this.#hostPeerId = null;
      this.#setStatus("reconnecting");
      if (this.#disconnectTimer !== null) {
        window.clearTimeout(this.#disconnectTimer);
      }
      this.#disconnectTimer = window.setTimeout(() => {
        if (this.#disposed || this.#hostPeerId) {
          return;
        }
        this.#setStatus("disconnected");
        for (const listener of this.#roomListeners) {
          listener(null, true, "Lost connection to the host.");
        }
      }, 15_000);
    });

    this.#room.onError((error: RoomError) => {
      if (error.code === "peer-connect-failed") {
        this.#lastFatalConnectError =
          "Direct peer-to-peer connection was blocked by a strict firewall or carrier NAT. Ask the host for their Browser Invite Link instead.";
      } else if (error.code === "relay-failed") {
        this.#lastFatalConnectError =
          "Could not reach public peer-to-peer signaling relays. Check your internet connection and try again.";
      }
    });
  }

  get uid(): string | null {
    return this.#uid;
  }

  get status(): P2pConnectionStatus {
    return this.#status;
  }

  onStatusChange(listener: (status: P2pConnectionStatus) => void): () => void {
    this.#statusListeners.add(listener);
    listener(this.#status);
    return () => {
      this.#statusListeners.delete(listener);
    };
  }

  subscribe(listener: (room: RoomState | null, unavailable?: boolean, reason?: string) => void): () => void {
    this.#roomListeners.add(listener);
    if (this.#latestRoom) {
      listener(this.#latestRoom);
    }
    return () => {
      this.#roomListeners.delete(listener);
    };
  }

  async waitForHost(timeoutMs = HOST_DISCOVERY_TIMEOUT_MS): Promise<string> {
    if (this.#hostPeerId) {
      return this.#hostPeerId;
    }
    if (this.#disposed) {
      throw new Error("The room connection was closed.");
    }
    return new Promise<string>((resolveWait, rejectWait) => {
      const timer = window.setTimeout(() => {
        const index = this.#hostReadyResolvers.indexOf(entry);
        if (index >= 0) this.#hostReadyResolvers.splice(index, 1);
        rejectWait(
          new Error(
            this.#lastFatalConnectError ||
              `No active online room was found for code ${this.code}. Double-check the code with your host.`,
          ),
        );
      }, timeoutMs);
      const entry = {
        resolve: (peerId: string) => {
          window.clearTimeout(timer);
          resolveWait(peerId);
        },
        reject: (error: Error) => {
          window.clearTimeout(timer);
          rejectWait(error);
        },
      };
      this.#hostReadyResolvers.push(entry);
    });
  }

  async preview(): Promise<RoomPreviewInfo> {
    const response = await this.#callHost({ op: "preview" });
    if (!response.preview) {
      throw new Error("Room details were unavailable.");
    }
    return response.preview;
  }

  async join(displayName: string, profile: PlayerProfileUpdate = {}): Promise<{ code: string; uid: string; room: RoomState }> {
    const response = await this.#callHost({
      op: "join",
      displayName,
      profile: profile as Record<string, unknown>,
    });
    if (!response.uid || !response.roomJson) {
      throw new Error("Could not join that room.");
    }
    this.#uid = response.uid;
    const room = parseSnapshot<RoomState>(response.roomJson);
    this.#applyIncomingRoom(room);
    return { code: room.code, uid: response.uid, room: this.#latestRoom ?? room };
  }

  async submitAction(action: GameAction): Promise<RoomState> {
    const response = await this.#callHost({ op: "action", action });
    if (!response.roomJson) {
      throw new Error("The host did not return an updated table.");
    }
    const room = parseSnapshot<RoomState>(response.roomJson);
    this.#applyIncomingRoom(room);
    return this.#latestRoom ?? room;
  }

  async setProfile(profile: PlayerProfileUpdate): Promise<RoomState> {
    const response = await this.#callHost({
      op: "profile",
      profile: profile as Record<string, unknown>,
    });
    if (!response.roomJson) {
      throw new Error("The host did not return an updated table.");
    }
    const room = parseSnapshot<RoomState>(response.roomJson);
    this.#applyIncomingRoom(room);
    return this.#latestRoom ?? room;
  }

  async setCustomization(customization: LobbySeatCustomization): Promise<RoomState> {
    const response = await this.#callHost({
      op: "customization",
      ...(customization.boardColor !== undefined ? { boardColor: customization.boardColor } : {}),
      ...(customization.character !== undefined ? { character: customization.character } : {}),
    });
    if (!response.roomJson) {
      throw new Error("The host did not return an updated table.");
    }
    const room = parseSnapshot<RoomState>(response.roomJson);
    this.#applyIncomingRoom(room);
    return this.#latestRoom ?? room;
  }

  async leave(): Promise<void> {
    if (this.#hostPeerId && !this.#disposed) {
      await this.#callHost({ op: "leave" }).catch(() => undefined);
    }
    await this.dispose();
  }

  async dispose(): Promise<void> {
    if (this.#disposed) return;
    this.#disposed = true;
    if (this.#disconnectTimer !== null) {
      window.clearTimeout(this.#disconnectTimer);
      this.#disconnectTimer = null;
    }
    const waiters = this.#hostReadyResolvers.splice(0);
    for (const waiter of waiters) {
      waiter.reject(new Error("The room connection was closed."));
    }
    for (const objectUrl of this.#avatarUrls.values()) {
      URL.revokeObjectURL(objectUrl);
    }
    this.#avatarUrls.clear();
    this.#pendingAvatars.clear();
    this.#roomListeners.clear();
    this.#statusListeners.clear();
    await this.#room.leave().catch(() => undefined);
  }

  #setStatus(status: P2pConnectionStatus): void {
    if (this.#status === status) return;
    this.#status = status;
    for (const listener of this.#statusListeners) {
      listener(status);
    }
  }

  async #callHost(request: P2pRpcRequest): Promise<Extract<P2pRpcResponse, { ok: true }>> {
    const hostPeerId = await this.waitForHost();
    const rawResponse = await this.#rpcAction.request(JSON.stringify(request), {
      target: hostPeerId,
      timeoutMs: RPC_TIMEOUT_MS,
    });
    const response = JSON.parse(rawResponse) as P2pRpcResponse;
    if (!response.ok) {
      throw new Error(response.error || "The host rejected that request.");
    }
    return response;
  }

  #applyIncomingRoom(room: RoomState): void {
    this.#latestRawRoom = room;
    const missingHashes = new Set<string>();
    const hydrated = this.#hydrateRoom(room, missingHashes);
    this.#latestRoom = hydrated;
    for (const listener of this.#roomListeners) {
      listener(hydrated);
    }
    for (const hash of missingHashes) {
      void this.#fetchAvatar(hash);
    }
  }

  #hydrateRoom(room: RoomState, missingHashes?: Set<string>): RoomState {
    const resolveAvatar = (value: string | undefined): string | undefined => {
      if (!value || !value.startsWith(P2P_AVATAR_PREFIX)) {
        return value;
      }
      const hash = value.slice(P2P_AVATAR_PREFIX.length);
      const cached = this.#avatarUrls.get(hash);
      if (cached) {
        return cached;
      }
      missingHashes?.add(hash);
      return undefined;
    };

    return {
      ...room,
      members: room.members.map((member) => {
        const resolved = resolveAvatar(member.avatarImage);
        return resolved === member.avatarImage ? member : { ...member, avatarImage: resolved };
      }),
      game: room.game
        ? {
            ...room.game,
            players: room.game.players.map((player) => {
              const resolved = resolveAvatar(player.avatarImage);
              return resolved === player.avatarImage ? player : { ...player, avatarImage: resolved };
            }),
          }
        : null,
    };
  }

  async #fetchAvatar(hash: string): Promise<void> {
    if (this.#disposed || this.#avatarUrls.has(hash) || this.#pendingAvatars.has(hash)) {
      return;
    }
    this.#pendingAvatars.add(hash);
    try {
      const response = await this.#callHost({ op: "avatar", hash });
      if (this.#disposed || !response.dataUrl || !isProfileAvatarImage(response.dataUrl)) {
        return;
      }
      const blob = dataUrlToBlob(response.dataUrl);
      if (!blob) return;
      const objectUrl = URL.createObjectURL(blob);
      this.#avatarUrls.set(hash, objectUrl);
      if (this.#latestRawRoom) {
        const updated = this.#hydrateRoom(this.#latestRawRoom);
        this.#latestRoom = updated;
        for (const listener of this.#roomListeners) {
          listener(updated);
        }
      }
    } catch {
      // Fall back to character portrait if an avatar transfer times out.
    } finally {
      this.#pendingAvatars.delete(hash);
    }
  }
}

function dataUrlToBlob(dataUrl: string): Blob | null {
  const match = /^data:(image\/(?:jpeg|png|webp));base64,([a-z0-9+/=]+)$/i.exec(dataUrl);
  if (!match) return null;
  const binary = atob(match[2]);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: match[1] });
}
