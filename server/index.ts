import { isPinId } from "../development/web/src/game/pins";
import { stageById } from "../development/web/src/game/stages";
import { stringifySnapshot } from "../development/web/src/game/snapshotJson";
import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { spawn, type ChildProcess } from "node:child_process";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { get, createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { homedir } from "node:os";
import { dirname, extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { chooseStaticContentEncoding, compressStaticBody, findStaticFile, isInside, sendStatic } from "./static";
import {
  isCheatActionType,
  isValidGameActionPayload,
  redactRoomForViewer,
} from "../development/web/src/game/redactRoom";
import { RoomLogicError, maxPlayerCountForMode, type PlayerProfileUpdate } from "../development/web/src/game/logic";
import type {
  BoardColor,
  CharacterTokenId,
  ExtendedStorageMode,
  GameMode,
  RoomState,
} from "../development/web/src/game/types";
import { isAiDifficulty } from "../development/web/src/game/aiConfig";
import { isBoardColor, isCharacterTokenId, isProfileAvatarImage, isProfileFlame } from "../development/web/src/game/customization";
import { RoomRepository } from "./roomRepository";
import { runGameWindow } from "./gameWindow";
import { RoomService, normalizeRoomCode } from "./roomService";

const modulePath = fileURLToPath(import.meta.url);
const moduleRoot = dirname(modulePath);
const portable = modulePath.toLowerCase().endsWith(`${sep}host.mjs`);
const projectRoot = portable ? moduleRoot : resolve(moduleRoot, "..");
const buildRoot = portable ? resolve(moduleRoot, "web") : resolve(projectRoot, "game", "web");
const userDataRoot = process.env.LOCALAPPDATA || process.env.XDG_DATA_HOME || resolve(homedir(), ".local", "share");
const portableDataFile = resolve(userDataRoot, "Kirby's Sweets Party", "state", "rooms.json");
const dataFile = resolve(process.env.KSP_DATA_FILE || (portable ? portableDataFile : resolve(projectRoot, "server-data", "rooms.json")));
const host = "127.0.0.1";
const requestedPort = readPort(process.argv.find((value) => value.startsWith("--port="))?.slice(7) ?? process.env.PORT);
const launcherPid = portable ? process.ppid : null;
const instanceId = randomUUID();
type TunnelState = "idle" | "starting" | "verifying" | "ready" | "error";
type TunnelStatus = {
  state: TunnelState;
  publicOrigin: string | null;
  protocol: "auto" | "http2" | null;
  step: string;
  error: string | null;
  updatedAt: number;
};

let privateOnlineOriginPromise: Promise<string> | null = null;
let activeTunnelProcess: ChildProcess | null = null;
let tunnelHealthTimer: NodeJS.Timeout | null = null;
let tunnelGeneration = 0;
let tunnelStatus: TunnelStatus = {
  state: "idle",
  publicOrigin: null,
  protocol: null,
  step: "",
  error: null,
  updatedAt: Date.now(),
};
let shutdownStarted = false;
const emptyRoomPayload = JSON.stringify({ room: null });
const roomAvatars = new Map<string, { bytes: Buffer; contentType: string; lastUsedAt: number }>();
const rateLimitBuckets = new Map<string, number[]>();
const activeRemoteWaits = new Map<string, number>();
const memberLastSeen = new Map<string, number>();
const memberActiveStreams = new Map<string, number>();
const MAX_CACHED_AVATARS = 96;
const MAX_REMOTE_CONCURRENT_WAITS = 6;
const MEMBER_ONLINE_WINDOW_MS = 22_000;
const PROXY_HEADERS = ["cf-ray", "cf-connecting-ip", "x-forwarded-for", "forwarded", "x-real-ip"] as const;
const configuredOrigins = new Set(
  (process.env.KSP_ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean),
);
const LOOPBACK_HOSTNAMES = new Set(["127.0.0.1", "::1", "[::1]", "localhost"]);
const EXTENDED_STORAGE_MODES = new Set<ExtendedStorageMode>(["classic", "expanded"]);
if (portable) {
  assertSupportedNode();
}
const runningHostUrl = await findRunningHost(requestedPort, 20);
if (runningHostUrl) {
  console.log(`Kirby's Sweets Party is already running at ${runningHostUrl}`);
  if (portable && !process.argv.includes("--no-open")) {
    await openGame(`${runningHostUrl}/?backend=self-hosted`);
  }
  process.exit(process.exitCode ?? 0);
}
const sessionSecret = await loadOrCreateSessionSecret(resolve(dirname(dataFile), "session-secret"));
const repository = new RoomRepository(dataFile);

await repository.load();
await repository.deleteWhere((room) => room.settings.mode === "multiplayer");
const rooms = new RoomService(repository);

const server = createServer(async (request, response) => {
  response.setHeader("Cross-Origin-Opener-Policy", "same-origin");
  response.setHeader("Cross-Origin-Embedder-Policy", "require-corp");
  response.setHeader("Cross-Origin-Resource-Policy", "same-origin");
  response.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; connect-src 'self' wss:; img-src 'self' data: blob:; media-src 'self' blob:; font-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:",
  );
  response.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  response.setHeader("Referrer-Policy", "no-referrer");
  response.setHeader("X-Content-Type-Options", "nosniff");
  applyCors(request, response);
  if (request.method === "OPTIONS") {
    response.writeHead(204).end();
    return;
  }

  try {
    const url = new URL(request.url || "/", `http://${request.headers.host || "localhost"}`);
    if (!url.pathname.startsWith("/api/") || !await handleApiRequest(request, response, url)) {
      await serveStatic(request, response, url.pathname);
    }
  } catch (error) {
    if (!response.headersSent) {
      const status = statusForError(error);
      if (status >= 500) {
        console.error(error);
      }
      const message = status >= 500
        ? "The room host could not complete that request."
        : error instanceof Error
          ? error.message
          : "The room request failed.";
      await sendJson(request, response, status, { error: message });
    } else {
      response.end();
    }
  }
});

server.headersTimeout = 15_000;
server.requestTimeout = 45_000;
server.keepAliveTimeout = 60_000;
server.maxConnections = 256;

const port = await listenWithFallback(server, host, requestedPort, 20);
const browserUrl = `http://127.0.0.1:${port}/?backend=self-hosted`;
console.log(`Kirby's Sweets Party is ready at ${browserUrl}`);
installShutdownHandlers();
watchLauncherProcess();
if (portable && !process.argv.includes("--no-open")) {
  void openGame(browserUrl);
}

async function handleApiRequest(request: IncomingMessage, response: ServerResponse, url: URL): Promise<boolean> {
  const loopback = isLoopbackRequest(request);
  if (request.method === "POST") {
    assertSafeApiMutation(request);
  }

  const session = ensureSession(request, response);
  const uid = session.uid;
  if (request.method === "GET" && url.pathname === "/api/session") {
    await sendJson(request, response, 200, {
      uid,
      sessionToken: session.signedSession,
      canHost: loopback,
      crownBattles: true,
      bossParties: true,
      courierActions: true,
    });
    return true;
  }
  if (request.method === "GET" && url.pathname === "/api/health") {
    await sendJson(request, response, 200, { ok: true, service: "kirbys-sweets-party", instanceId });
    return true;
  }
  if (request.method === "GET" && url.pathname === "/api/online") {
    if (!loopback) {
      await sendJson(request, response, 403, { error: "Online hosting status is only available on the host computer." });
      return true;
    }
    await sendJson(request, response, 200, { status: tunnelStatus });
    return true;
  }
  if (request.method === "POST" && url.pathname === "/api/online") {
    if (!loopback) {
      await sendJson(request, response, 403, { error: "Online room hosting can only be started from the host computer." });
      return true;
    }
    const body = await readJsonBody<{ reconnect?: unknown }>(request);
    try {
      const publicOrigin = await ensurePrivateInternetTunnel(port, body.reconnect === true);
      await sendJson(request, response, 200, { publicOrigin, status: tunnelStatus });
    } catch (error) {
      console.error(error);
      const message = error instanceof Error
        ? error.message
        : "Private online link KSP-TUNNEL-199. The host encountered an unexpected tunnel startup error. Launch the room again to retry automatic recovery.";
      await sendJson(request, response, 503, { error: message, status: tunnelStatus });
    }
    return true;
  }
  if (request.method === "POST" && url.pathname === "/api/rooms") {
    if (!loopback) {
      await sendJson(request, response, 403, { error: "Rooms can only be created from the host computer." });
      return true;
    }
    const body = await readJsonBody<{
      avatarImage?: unknown;
      character?: unknown;
      displayName?: string;
      gameMode?: unknown;
      playMode?: unknown;
      profileFlame?: unknown;
      profilePin?: unknown;
      preferredBoard?: unknown;
      requestedCode?: unknown;
      soulMelterExFlames?: unknown;
    }>(request);
    if (!isGameMode(body.gameMode)) {
      await sendJson(request, response, 400, { error: "Choose Classic or Extended mode." });
      return true;
    }
    const update = profileFromBody(body);
    if (
      (body.requestedCode !== undefined && typeof body.requestedCode !== "string") ||
      !update
    ) {
      await sendJson(request, response, 400, { error: "Choose a valid room code and player profile." });
      return true;
    }
    const playMode = body.playMode === "solo" ? "solo" : "multiplayer";
    const room = await rooms.createRoom(
      uid,
      body.displayName ?? "Player",
      body.gameMode,
      playMode,
      body.requestedCode ?? "",
      update,
    );
    await sendJson(request, response, 201, {
      code: room.code,
      uid,
      ...(room.inviteKey ? { inviteKey: room.inviteKey } : {}),
    });
    return true;
  }

  const avatarMatch = /^\/api\/rooms\/([A-Z0-9]{3,12})\/avatars\/([a-f0-9]{16,32})$/i.exec(url.pathname);
  if (avatarMatch && (request.method === "GET" || request.method === "HEAD")) {
    const code = normalizeRoomCode(avatarMatch[1]);
    const hash = avatarMatch[2].toLowerCase();
    const cached = roomAvatars.get(`${code}:${hash}`);
    if (!cached || !rooms.getRoom(code)) {
      await sendJson(request, response, 404, { error: "Avatar unavailable." });
      return true;
    }
    cached.lastUsedAt = Date.now();
    const etag = `"avatar-${hash}"`;
    if (request.headers["if-none-match"] === etag) {
      response.writeHead(304, { ETag: etag }).end();
      return true;
    }
    response.writeHead(200, {
      "Content-Type": cached.contentType,
      "Content-Length": cached.bytes.length,
      "Cache-Control": "public, max-age=31536000, immutable",
      ETag: etag,
    });
    if (request.method === "HEAD") {
      response.end();
    } else {
      response.end(cached.bytes);
    }
    return true;
  }

  const roomMatch = /^\/api\/rooms\/([A-Z0-9]{3,12})(?:\/(preview|events|join|start|actions|leave|lobby|mode|settings|players|difficulty|customization|profile|lock|kick|p2p))?$/.exec(url.pathname);
  if (!roomMatch) {
    await sendJson(request, response, 404, { error: "That host route does not exist." });
    return true;
  }

  const code = normalizeRoomCode(roomMatch[1]);
  const operation = roomMatch[2] ?? "read";
  const clientKey = clientRateKey(request);

  if (request.method === "GET" && operation === "preview") {
    if (!loopback) {
      enforceRateLimit(`join:${clientKey}`, 18, 60_000);
    }
    const room = rooms.getRoom(code);
    if (!room || room.settings.mode !== "multiplayer") {
      await sendJson(request, response, 404, { error: "That room code does not exist." });
      return true;
    }
    if (rooms.isKicked(code, uid)) {
      await sendJson(request, response, 403, { error: "The host removed you from this room." });
      return true;
    }
    const suppliedKey = url.searchParams.get("key") ?? undefined;
    const alreadySeated = room.members.some((member) => member.uid === uid);
    const keyValid = loopback || alreadySeated || rooms.hasValidInviteKey(room, suppliedKey);
    const hostMember = room.members.find((member) => member.uid === room.hostUid);
    const humanCount = room.members.filter((member) => member.controller === "human").length;
    const maxPlayers = maxPlayerCountForMode(room.gameMode);
    const hasOpenSeat = room.members.length < maxPlayers || room.members.some((member) => member.controller === "ai");
    const canJoin = alreadySeated || (room.status === "lobby" && !room.locked && hasOpenSeat && keyValid);
    await sendJson(request, response, 200, {
      preview: {
        code: room.code,
        hostName: hostMember?.displayName || "Host",
        gameMode: room.gameMode,
        status: room.status,
        locked: Boolean(room.locked),
        humanCount,
        memberCount: room.members.length,
        maxPlayers,
        alreadySeated,
        requiresKey: Boolean(room.inviteKey),
        keyValid,
        canJoin,
      },
    });
    return true;
  }

  if (request.method === "GET" && operation === "read") {
    let room = requireRoomMember(code, uid);
    markMemberSeen(code, uid);
    let roomTag = roomEtag(room, uid);
    const waitVersion = Number.parseInt(url.searchParams.get("waitVersion") ?? "", 10);
    if (Number.isSafeInteger(waitVersion) && waitVersion >= 0 && waitVersion === room.version) {
      const releaseWait = acquireRemoteWaitSlot(clientKey, loopback);
      markMemberStream(code, uid, 1);
      try {
        const waited = await waitForRoomChange(response, code, uid, waitVersion, 25_000);
        if (response.destroyed) {
          return true;
        }
        if (!waited.changed) {
          markMemberSeen(code, uid);
          response.writeHead(304, { "Cache-Control": "no-cache", ETag: roomTag }).end();
          return true;
        }
        if (!waited.room) {
          await sendJson(request, response, 200, { room: null });
          return true;
        }
        room = waited.room;
        roomTag = roomEtag(room, uid);
      } finally {
        markMemberStream(code, uid, -1);
        releaseWait();
      }
    }
    if (request.headers["if-none-match"] === roomTag) {
      response.writeHead(304, { ETag: roomTag }).end();
      return true;
    }
    response.setHeader("Cache-Control", "no-cache");
    response.setHeader("ETag", roomTag);
    await sendJson(request, response, 200, { room: sanitizeRoom(room, uid, loopback) });
    return true;
  }
  if (request.method === "GET" && operation === "events") {
    openRoomEventStream(request, response, code, uid, loopback, clientKey);
    return true;
  }
  if (request.method !== "POST") {
    await sendJson(request, response, 405, { error: "That request method is unavailable." });
    return true;
  }

  if (!loopback) {
    enforceRateLimit(`api:${clientKey}`, 90, 10_000);
  }

  if (operation === "join") {
    if (!loopback) {
      enforceRateLimit(`join:${clientKey}`, 12, 60_000);
    }
    const body = await readJsonBody<{
      avatarImage?: unknown;
      character?: unknown;
      displayName?: string;
      inviteKey?: unknown;
      profileFlame?: unknown;
      profilePin?: unknown;
      preferredBoard?: unknown;
      soulMelterExFlames?: unknown;
    }>(request);
    const update = profileFromBody(body);
    if (
      (body.inviteKey !== undefined && typeof body.inviteKey !== "string") ||
      !update
    ) {
      await sendJson(request, response, 400, { error: "Choose a valid player profile." });
      return true;
    }
    const room = await rooms.joinRoom(
      code,
      uid,
      body.displayName ?? "Player",
      update,
      typeof body.inviteKey === "string" ? body.inviteKey.trim() : undefined,
      loopback,
    );
    markMemberSeen(code, uid);
    await sendJson(request, response, 200, {
      code: room.code,
      uid,
      room: sanitizeRoom(room, uid, loopback),
    });
    return true;
  }
  if (operation === "start") {
    const existingRoom = requireRoomMember(code, uid);
    if (existingRoom.settings.mode === "multiplayer" && !loopback) {
      await sendJson(request, response, 403, { error: "Only the host computer can start this online party." });
      return true;
    }
    const body = await readJsonBody<{ gameMode?: unknown; seed?: unknown; stageId?: unknown; brokenLinks?: unknown }>(request);
    const stage = stageById(body.stageId);
    if (body.stageId !== undefined && !stage) {
      await sendJson(request, response, 400, { error: "Choose a campaign stage." });
      return true;
    }
    if (
      !isGameMode(body.gameMode)
      || (body.seed !== undefined && (!Number.isInteger(body.seed) || Number(body.seed) < 0 || Number(body.seed) > 0xffffffff))
    ) {
      await sendJson(request, response, 400, { error: "Choose Classic or Extended mode." });
      return true;
    }
    const isMultiplayer = existingRoom.settings.mode === "multiplayer";
    const room = await rooms.startGame(
      code,
      uid,
      body.gameMode,
      isMultiplayer || body.seed === undefined ? undefined : Number(body.seed),
      isMultiplayer ? undefined : stage?.id,
      !isMultiplayer && typeof body.brokenLinks === "number" ? body.brokenLinks : undefined,
    );
    await sendJson(request, response, 200, { ok: true, room: sanitizeRoom(room, uid, loopback) });
    return true;
  }
  if (operation === "actions") {
    const existingRoom = requireRoomMember(code, uid);
    markMemberSeen(code, uid);
    const body = await readJsonBody<{ action?: unknown }>(request);
    const rawType =
      body.action && typeof body.action === "object" && !Array.isArray(body.action)
        ? (body.action as { type?: unknown }).type
        : undefined;
    const isMultiplayer = existingRoom.settings.mode === "multiplayer";
    if (typeof rawType === "string" && isCheatActionType(rawType)) {
      if (isMultiplayer || !loopback || existingRoom.hostUid !== uid) {
        await sendJson(request, response, 403, { error: "In-game cheats are disabled in online multiplayer rooms." });
        return true;
      }
    }
    if (!isValidGameActionPayload(body.action, { allowCheats: !isMultiplayer && loopback && existingRoom.hostUid === uid })) {
      await sendJson(request, response, 400, { error: "Choose a valid game action." });
      return true;
    }
    const room = await rooms.submitAction(code, uid, body.action);
    await sendJson(request, response, 200, { room: sanitizeRoom(room, uid, loopback) });
    return true;
  }
  if (operation === "leave") {
    const next = await rooms.leaveRoom(code, uid);
    if (!next) {
      cleanupRoomResources(code);
    }
    await sendJson(request, response, 200, { ok: true });
    return true;
  }
  if (operation === "lobby") {
    const existingRoom = requireRoomMember(code, uid);
    if (existingRoom.settings.mode === "multiplayer" && !loopback) {
      await sendJson(request, response, 403, { error: "Only the host computer can return the party to the lobby." });
      return true;
    }
    const room = await rooms.returnToLobby(code, uid);
    await sendJson(request, response, 200, { room: sanitizeRoom(room, uid, loopback) });
    return true;
  }
  if (operation === "mode") {
    const body = await readJsonBody<{ gameMode?: unknown }>(request);
    if (!isGameMode(body.gameMode)) {
      await sendJson(request, response, 400, { error: "Choose Classic or Extended mode." });
      return true;
    }
    const room = await rooms.setGameMode(code, uid, body.gameMode);
    await sendJson(request, response, 200, { room: sanitizeRoom(room, uid, loopback) });
    return true;
  }
  if (operation === "settings") {
    const body = await readJsonBody<{
      extendedExtraRecipeCards?: unknown;
      extendedStorageMode?: unknown;
      turnDurationMs?: unknown;
    }>(request);
    const hasTurnDuration = body.turnDurationMs !== undefined;
    const hasExtraCards = body.extendedExtraRecipeCards !== undefined;
    const hasStorageMode = body.extendedStorageMode !== undefined;
    if (
      (!hasTurnDuration && !hasExtraCards && !hasStorageMode) ||
      (hasTurnDuration &&
        (typeof body.turnDurationMs !== "number" || !Number.isInteger(body.turnDurationMs))) ||
      (hasExtraCards &&
        body.extendedExtraRecipeCards !== null &&
        (typeof body.extendedExtraRecipeCards !== "number" || !Number.isInteger(body.extendedExtraRecipeCards))) ||
      (hasStorageMode &&
        (typeof body.extendedStorageMode !== "string" || !EXTENDED_STORAGE_MODES.has(body.extendedStorageMode as ExtendedStorageMode)))
    ) {
      await sendJson(request, response, 400, { error: "Choose valid match settings." });
      return true;
    }
    const room = await rooms.setLobbySettings(code, uid, {
      ...(hasTurnDuration ? { turnDurationMs: body.turnDurationMs as number } : {}),
      ...(hasExtraCards ? { extendedExtraRecipeCards: body.extendedExtraRecipeCards as number | null } : {}),
      ...(hasStorageMode ? { extendedStorageMode: body.extendedStorageMode as ExtendedStorageMode } : {}),
    });
    await sendJson(request, response, 200, { room: sanitizeRoom(room, uid, loopback) });
    return true;
  }
  if (operation === "players") {
    const body = await readJsonBody<{ count?: unknown }>(request);
    if (typeof body.count !== "number" || !Number.isInteger(body.count) || body.count < 1 || body.count > 8) {
      await sendJson(request, response, 400, { error: "Choose a supported party size." });
      return true;
    }
    const room = await rooms.setAiPlayerCount(code, uid, body.count);
    await sendJson(request, response, 200, { room: sanitizeRoom(room, uid, loopback) });
    return true;
  }
  if (operation === "difficulty") {
    const body = await readJsonBody<{ clientMutationId?: unknown; difficulty?: unknown; playerUid?: unknown }>(request);
    if (
      typeof body.playerUid !== "string" ||
      !isAiDifficulty(body.difficulty) ||
      (body.clientMutationId !== undefined &&
        (typeof body.clientMutationId !== "number" || !Number.isSafeInteger(body.clientMutationId)))
    ) {
      await sendJson(request, response, 400, { error: "Choose a valid AI rival and difficulty." });
      return true;
    }
    const room = await rooms.setAiDifficulty(code, uid, body.playerUid, body.difficulty, body.clientMutationId);
    await sendJson(request, response, 200, { room: sanitizeRoom(room, uid, loopback) });
    return true;
  }
  if (operation === "lock") {
    if (!loopback) {
      await sendJson(request, response, 403, { error: "Only the host computer can lock or unlock this room." });
      return true;
    }
    const body = await readJsonBody<{ locked?: unknown }>(request);
    if (typeof body.locked !== "boolean") {
      await sendJson(request, response, 400, { error: "Choose whether to lock or unlock the room." });
      return true;
    }
    const room = await rooms.setRoomLocked(code, uid, body.locked);
    await sendJson(request, response, 200, { room: sanitizeRoom(room, uid, loopback) });
    return true;
  }
  if (operation === "kick") {
    if (!loopback) {
      await sendJson(request, response, 403, { error: "Only the host computer can remove players." });
      return true;
    }
    const body = await readJsonBody<{ playerUid?: unknown }>(request);
    if (typeof body.playerUid !== "string" || !body.playerUid.trim()) {
      await sendJson(request, response, 400, { error: "Choose a guest to remove." });
      return true;
    }
    const room = await rooms.kickMember(code, uid, body.playerUid);
    await sendJson(request, response, 200, { room: sanitizeRoom(room, uid, loopback) });
    return true;
  }
  if (operation === "p2p") {
    if (!loopback) {
      await sendJson(request, response, 403, { error: "Peer bridge calls are only available on the host computer." });
      return true;
    }
    const hostRoom = requireRoomMember(code, uid);
    if (hostRoom.hostUid !== uid || hostRoom.settings.mode !== "multiplayer") {
      await sendJson(request, response, 403, { error: "Only the host can bridge peer-to-peer guests." });
      return true;
    }
    const body = await readJsonBody<{
      op?: unknown;
      guestUid?: unknown;
      displayName?: unknown;
      profile?: Record<string, unknown>;
      action?: unknown;
      boardColor?: unknown;
      character?: unknown;
    }>(request);
    if (
      typeof body.guestUid !== "string" ||
      !/^p2p-[A-Za-z0-9_-]{8,96}$/.test(body.guestUid) ||
      typeof body.op !== "string"
    ) {
      await sendJson(request, response, 400, { error: "Invalid peer bridge request." });
      return true;
    }
    const guestUid = body.guestUid;
    markMemberSeen(code, guestUid);
    if (body.op === "join") {
      const profile = body.profile && typeof body.profile === "object" ? body.profile : {};
      const update = profileFromBody(profile);
      if (!update) {
        await sendJson(request, response, 400, { error: "Choose a valid player profile." });
        return true;
      }
      const next = await rooms.joinRoom(
        code,
        guestUid,
        typeof body.displayName === "string" ? body.displayName : "Player",
        update,
        undefined,
        true,
      );
      await sendJson(request, response, 200, { room: next });
      return true;
    }
    if (body.op === "action") {
      if (!isValidGameActionPayload(body.action, { allowCheats: false })) {
        await sendJson(request, response, 400, { error: "That game action is unavailable in online play." });
        return true;
      }
      const next = await rooms.submitAction(code, guestUid, body.action);
      await sendJson(request, response, 200, { room: next });
      return true;
    }
    if (body.op === "profile") {
      const profile = body.profile && typeof body.profile === "object" ? body.profile : {};
      const update = profileFromBody(profile, true);
      if (
        (profile.displayName !== undefined && typeof profile.displayName !== "string") ||
        !update
      ) {
        await sendJson(request, response, 400, { error: "Choose a valid player profile." });
        return true;
      }
      const next = await rooms.setPlayerProfile(code, guestUid, update);
      await sendJson(request, response, 200, { room: next });
      return true;
    }
    if (body.op === "customization") {
      if (
        (body.boardColor === undefined && body.character === undefined) ||
        (body.boardColor !== undefined && !isBoardColor(body.boardColor)) ||
        (body.character !== undefined && !isCharacterTokenId(body.character))
      ) {
        await sendJson(request, response, 400, { error: "Choose a valid player customization." });
        return true;
      }
      const next = await rooms.setLobbyCustomization(code, guestUid, guestUid, {
        ...(body.boardColor !== undefined ? { boardColor: body.boardColor as BoardColor } : {}),
        ...(body.character !== undefined ? { character: body.character as CharacterTokenId } : {}),
      });
      await sendJson(request, response, 200, { room: next });
      return true;
    }
    if (body.op === "leave") {
      const next = await rooms.leaveRoom(code, guestUid);
      await sendJson(request, response, 200, { room: next });
      return true;
    }
    await sendJson(request, response, 400, { error: "Unknown peer bridge action." });
    return true;
  }
  if (operation === "customization") {
    const body = await readJsonBody<{
      boardColor?: unknown;
      character?: unknown;
      cpuName?: unknown;
      playerUid?: unknown;
    }>(request);
    const boardColor = body.boardColor === undefined ? undefined : body.boardColor;
    const character = body.character === undefined ? undefined : body.character;
    if (
      typeof body.playerUid !== "string" ||
      (boardColor === undefined && character === undefined && body.cpuName === undefined) ||
      (body.cpuName !== undefined && (typeof body.cpuName !== "string" || body.cpuName.length > 32)) ||
      (boardColor !== undefined && !isBoardColor(boardColor)) ||
      (character !== undefined && !isCharacterTokenId(character))
    ) {
      await sendJson(request, response, 400, { error: "Choose a valid player customization." });
      return true;
    }
    const room = await rooms.setLobbyCustomization(code, uid, body.playerUid, {
      ...(body.cpuName === undefined ? {} : { cpuName: body.cpuName }),
      ...(boardColor === undefined ? {} : { boardColor: boardColor as BoardColor }),
      ...(character === undefined ? {} : { character: character as CharacterTokenId }),
    });
    await sendJson(request, response, 200, { room: sanitizeRoom(room, uid, loopback) });
    return true;
  }
  if (operation === "profile") {
    const body = await readJsonBody<{
      avatarImage?: unknown;
      character?: unknown;
      displayName?: unknown;
      profileFlame?: unknown;
      profilePin?: unknown;
      preferredBoard?: unknown;
      soulMelterExFlames?: unknown;
    }>(request);
    const update = profileFromBody(body, true);
    if (
      (body.displayName !== undefined && typeof body.displayName !== "string") ||
      !update ||
      (body.displayName === undefined && body.character === undefined && body.avatarImage === undefined && body.profilePin === undefined && body.profileFlame === undefined && body.soulMelterExFlames === undefined)
    ) {
      await sendJson(request, response, 400, { error: "Choose a valid player profile." });
      return true;
    }
    const room = await rooms.setPlayerProfile(code, uid, update);
    await sendJson(request, response, 200, { room: sanitizeRoom(room, uid, loopback) });
    return true;
  }

  await sendJson(request, response, 404, { error: "That host route does not exist." });
  return true;
}

function waitForRoomChange(
  response: ServerResponse,
  code: string,
  uid: string,
  version: number,
  timeoutMs: number,
): Promise<{ changed: boolean; room: RoomState | null }> {
  return new Promise((resolveWait) => {
    let settled = false;
    let unsubscribe: () => void = () => undefined;
    const timeout = setTimeout(() => finish(false, null), timeoutMs);
    const handleClose = () => finish(false, null);
    const finish = (changed: boolean, room: RoomState | null) => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timeout);
      response.off("close", handleClose);
      unsubscribe();
      resolveWait({ changed, room });
    };
    response.once("close", handleClose);
    unsubscribe = rooms.subscribe(code, (nextRoom) => {
      const readableRoom = nextRoom?.members.some(member => member.uid === uid) ? nextRoom : null;
      if (readableRoom?.version === version) {
        return;
      }
      finish(true, readableRoom);
    });
  });
}

function isGameMode(value: unknown): value is GameMode {
  return value === "classic" || value === "extended";
}

function profileFromBody(
  body: { avatarImage?: unknown; character?: unknown; displayName?: unknown; profilePin?: unknown; preferredBoard?: unknown; profileFlame?: unknown; soulMelterExFlames?: unknown },
  allowAvatarRemoval = false,
): PlayerProfileUpdate | null {
  const { displayName, character, preferredBoard, profilePin, profileFlame, soulMelterExFlames, avatarImage } = body;
  if (
    (character !== undefined && !isCharacterTokenId(character)) ||
    (avatarImage !== undefined && !(allowAvatarRemoval && avatarImage === null) && !isProfileAvatarImage(avatarImage)) ||
    (profilePin !== undefined && profilePin !== null && !isPinId(profilePin)) ||
    (preferredBoard !== undefined && !isBoardColor(preferredBoard)) ||
    (profileFlame !== undefined && profileFlame !== null && !isProfileFlame(profileFlame)) ||
    (soulMelterExFlames !== undefined && typeof soulMelterExFlames !== "boolean")
  ) return null;
  return {
    ...(typeof displayName === "string" && { displayName }),
    ...(character !== undefined && { character }),
    ...(preferredBoard !== undefined && { preferredBoard }),
    ...(profilePin !== undefined && { profilePin }),
    ...(profileFlame !== undefined && { profileFlame }),
    ...(soulMelterExFlames !== undefined && { soulMelterExFlames }),
    ...(avatarImage !== undefined && { avatarImage }),
  };
}

function assertSafeApiMutation(request: IncomingMessage): void {
  const clientHeader = request.headers["x-ksp-client"];
  if (clientHeader !== "1") {
    throw new RequestError(403, "Missing client request verification.");
  }
  const fetchSite = request.headers["sec-fetch-site"];
  const origin = request.headers.origin;
  if (origin && !isAllowedOrigin(origin, request.headers.host)) {
    throw new RequestError(403, "Cross-origin room requests are blocked.");
  }
  if (
    typeof fetchSite === "string" &&
    fetchSite !== "same-origin" &&
    fetchSite !== "same-site" &&
    fetchSite !== "none" &&
    !(origin && isAllowedOrigin(origin, request.headers.host))
  ) {
    throw new RequestError(403, "Cross-site room requests are blocked.");
  }
  const hasBody =
    (request.headers["content-length"] && Number.parseInt(request.headers["content-length"], 10) > 0) ||
    Boolean(request.headers["transfer-encoding"]);
  if (hasBody) {
    const contentType = request.headers["content-type"]?.toLowerCase() ?? "";
    if (!contentType.includes("application/json")) {
      throw new RequestError(415, "Send JSON payloads to the room host.");
    }
  }
}

function clientRateKey(request: IncomingMessage): string {
  const remoteAddress = request.socket.remoteAddress?.replace(/^::ffff:/, "") ?? "unknown";
  if ((remoteAddress === "127.0.0.1" || remoteAddress === "::1") && activeTunnelProcess) {
    const cfIp = request.headers["cf-connecting-ip"];
    if (typeof cfIp === "string" && cfIp.trim()) {
      return `cf:${cfIp.trim()}`;
    }
  }
  return remoteAddress;
}

function enforceRateLimit(bucketKey: string, maxRequests: number, windowMs: number): void {
  const now = Date.now();
  const existing = rateLimitBuckets.get(bucketKey);
  const recent = existing ? existing.filter((timestamp) => now - timestamp < windowMs) : [];
  if (recent.length >= maxRequests) {
    rateLimitBuckets.set(bucketKey, recent);
    throw new RequestError(429, "Too many requests. Please wait a moment and try again.");
  }
  recent.push(now);
  rateLimitBuckets.set(bucketKey, recent);
  if (rateLimitBuckets.size > 512) {
    for (const [key, timestamps] of rateLimitBuckets.entries()) {
      if (timestamps.length === 0 || now - timestamps[timestamps.length - 1] > 120_000) {
        rateLimitBuckets.delete(key);
      }
    }
  }
}

function acquireRemoteWaitSlot(clientKey: string, loopback: boolean): () => void {
  if (loopback) {
    return () => undefined;
  }
  const current = activeRemoteWaits.get(clientKey) ?? 0;
  if (current >= MAX_REMOTE_CONCURRENT_WAITS) {
    throw new RequestError(429, "Too many open room connections from this network.");
  }
  activeRemoteWaits.set(clientKey, current + 1);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const next = (activeRemoteWaits.get(clientKey) ?? 1) - 1;
    if (next <= 0) {
      activeRemoteWaits.delete(clientKey);
    } else {
      activeRemoteWaits.set(clientKey, next);
    }
  };
}

function memberKey(code: string, uid: string): string {
  return `${code}:${uid}`;
}

function markMemberSeen(code: string, uid: string): void {
  memberLastSeen.set(memberKey(code, uid), Date.now());
}

function markMemberStream(code: string, uid: string, delta: number): void {
  const key = memberKey(code, uid);
  const next = Math.max(0, (memberActiveStreams.get(key) ?? 0) + delta);
  if (next === 0) {
    memberActiveStreams.delete(key);
  } else {
    memberActiveStreams.set(key, next);
  }
  markMemberSeen(code, uid);
}

function connectionStatesForRoom(room: RoomState): Map<string, "online" | "reconnecting"> {
  const now = Date.now();
  const states = new Map<string, "online" | "reconnecting">();
  for (const member of room.members) {
    if (member.controller !== "human") continue;
    if (member.uid === room.hostUid) {
      states.set(member.uid, "online");
      continue;
    }
    const key = memberKey(room.code, member.uid);
    const active = (memberActiveStreams.get(key) ?? 0) > 0;
    const lastSeen = memberLastSeen.get(key) ?? member.joinedAt;
    states.set(member.uid, active || now - lastSeen <= MEMBER_ONLINE_WINDOW_MS ? "online" : "reconnecting");
  }
  return states;
}

function roomEtag(room: RoomState, viewerUid: string): string {
  if (room.settings.mode !== "multiplayer") {
    return `W/"room-${room.version}"`;
  }
  const states = connectionStatesForRoom(room);
  const presenceTag = room.members
    .filter((member) => member.controller === "human")
    .map((member) => (states.get(member.uid) === "online" ? "1" : "0"))
    .join("");
  return `W/"room-${room.version}-${viewerUid.slice(0, 8)}-${presenceTag}"`;
}

function cacheRoomAvatar(code: string, dataUrl: string): string {
  if (!dataUrl.startsWith("data:image/")) {
    return dataUrl;
  }
  const match = /^data:(image\/(?:jpeg|png|webp));base64,([a-z0-9+/=]+)$/i.exec(dataUrl);
  if (!match) {
    return dataUrl;
  }
  const hash = createHash("sha256").update(dataUrl).digest("hex").slice(0, 20);
  const cacheKey = `${code}:${hash}`;
  if (!roomAvatars.has(cacheKey)) {
    if (roomAvatars.size >= MAX_CACHED_AVATARS) {
      let oldestKey: string | null = null;
      let oldestTime = Infinity;
      for (const [key, value] of roomAvatars.entries()) {
        if (value.lastUsedAt < oldestTime) {
          oldestTime = value.lastUsedAt;
          oldestKey = key;
        }
      }
      if (oldestKey) {
        roomAvatars.delete(oldestKey);
      }
    }
    roomAvatars.set(cacheKey, {
      contentType: match[1].toLowerCase(),
      bytes: Buffer.from(match[2], "base64"),
      lastUsedAt: Date.now(),
    });
  }
  return `/api/rooms/${encodeURIComponent(code)}/avatars/${hash}`;
}

function cleanupRoomResources(code: string): void {
  const prefix = `${code}:`;
  for (const key of roomAvatars.keys()) {
    if (key.startsWith(prefix)) {
      roomAvatars.delete(key);
    }
  }
  for (const key of memberLastSeen.keys()) {
    if (key.startsWith(prefix)) {
      memberLastSeen.delete(key);
    }
  }
  for (const key of memberActiveStreams.keys()) {
    if (key.startsWith(prefix)) {
      memberActiveStreams.delete(key);
    }
  }
}

function sanitizeRoom(room: RoomState, viewerUid: string, loopback: boolean): RoomState {
  if (room.settings.mode !== "multiplayer") {
    return room;
  }
  const isLocalHost = loopback && viewerUid === room.hostUid;
  return redactRoomForViewer(room, viewerUid, {
    keepInviteKey: isLocalHost,
    keepAiDrafts: isLocalHost,
    connectionStates: connectionStatesForRoom(room),
    // Keep raw data URLs for the local host so P2P bridge can forward them, while
    // remote HTTP/tunnel clients fetch cached immutable avatar URLs once.
    mapAvatar: isLocalHost ? undefined : (avatarImage) => cacheRoomAvatar(room.code, avatarImage),
  });
}

function openRoomEventStream(
  request: IncomingMessage,
  response: ServerResponse,
  code: string,
  uid: string,
  loopback: boolean,
  clientKey: string,
): void {
  requireRoomMember(code, uid);
  const releaseSlot = acquireRemoteWaitSlot(clientKey, loopback);
  markMemberStream(code, uid, 1);
  request.socket.setTimeout(0);

  response.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
  response.write(": connected\n\n");

  let closed = false;
  let heartbeat: NodeJS.Timeout | null = null;
  let unsubscribe: () => void = () => {};
  const closeStream = () => {
    if (closed) {
      return;
    }
    closed = true;
    if (heartbeat) {
      clearInterval(heartbeat);
    }
    unsubscribe();
    markMemberStream(code, uid, -1);
    releaseSlot();
    response.end();
  };

  unsubscribe = rooms.subscribe(code, (room) => {
    const canRead = Boolean(room?.members.some(member => member.uid === uid));
    const safeRoom = canRead && room ? sanitizeRoom(room, uid, loopback) : null;
    writeSse(response, canRead ? "room" : "room-closed", safeRoom);
    if (!canRead) {
      queueMicrotask(closeStream);
    }
  });
  heartbeat = setInterval(() => {
    markMemberSeen(code, uid);
    response.write(": keep-alive\n\n");
  }, 20_000);
  request.on("close", closeStream);
}

function requireRoomMember(code: string, uid: string): RoomState {
  const room = rooms.getRoom(code);
  if (!room) {
    throw new RequestError(404, "That room code does not exist.");
  }
  if (!room.members.some(member => member.uid === uid)) {
    throw new RequestError(403, "Join that room before reading its table.");
  }
  return room;
}

function writeSse(response: ServerResponse, event: string, room: RoomState | null): void {
  response.write(`event: ${event}\n`);
  response.write(`data: ${room ? stringifySnapshot({ room }) : emptyRoomPayload}\n\n`);
}

async function readJsonBody<T>(request: IncomingMessage): Promise<T> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > 1_000_000) {
      throw new RequestError(413, "That request is too large.");
    }
    chunks.push(buffer);
  }
  if (chunks.length === 0) {
    return {} as T;
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8")) as T;
  } catch {
    throw new RequestError(400, "Send valid JSON to the room host.");
  }
}

function ensureSession(request: IncomingMessage, response: ServerResponse): { uid: string; signedSession: string } {
  const cookies = parseCookies(request.headers.cookie ?? "");
  const headerToken = typeof request.headers["x-ksp-session"] === "string"
    ? request.headers["x-ksp-session"].trim()
    : undefined;
  const supplied = cookies.ksp_session || headerToken;
  const verifiedUid = verifySessionCookie(supplied);
  if (verifiedUid && supplied) {
    return { uid: verifiedUid, signedSession: supplied };
  }

  const uid = randomUUID();
  const signedSession = `${uid}.${signUid(uid)}`;
  const secureAttribute = isSecureRequest(request) ? "; Secure" : "";
  response.setHeader("Set-Cookie", `ksp_session=${signedSession}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000${secureAttribute}`);
  return { uid, signedSession };
}

function verifySessionCookie(value: string | undefined): string | null {
  if (!value) {
    return null;
  }
  const [uid, suppliedSignature, extra] = value.split(".");
  if (extra || !uid || !suppliedSignature || !/^[a-f0-9-]{36}$/i.test(uid) || !/^[\w-]{43}$/.test(suppliedSignature)) {
    return null;
  }

  const expected = Buffer.from(signUid(uid), "base64url");
  const supplied = Buffer.from(suppliedSignature, "base64url");
  return expected.length === supplied.length && timingSafeEqual(expected, supplied) ? uid : null;
}

function signUid(uid: string): string {
  return createHmac("sha256", sessionSecret).update(uid).digest("base64url");
}

function parseCookies(header: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const entry of header.split(";")) {
    const separator = entry.indexOf("=");
    if (separator < 0) {
      continue;
    }
    const key = entry.slice(0, separator).trim();
    const value = entry.slice(separator + 1).trim();
    try {
      result[key] = decodeURIComponent(value);
    } catch {
      result[key] = value;
    }
  }
  return result;
}

function applyCors(request: IncomingMessage, response: ServerResponse): void {
  const origin = request.headers.origin;
  if (origin && isAllowedOrigin(origin, request.headers.host)) {
    response.setHeader("Access-Control-Allow-Origin", origin);
    response.setHeader("Vary", "Origin");
  }
  response.setHeader("Access-Control-Allow-Credentials", "true");
  response.setHeader("Access-Control-Allow-Headers", "Content-Type, If-None-Match, X-KSP-Client, X-KSP-Session");
  response.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
}

function isAllowedOrigin(origin: string, requestHost: string | undefined): boolean {
  if (configuredOrigins.has(origin)) {
    return true;
  }
  try {
    const parsed = new URL(origin);
    if (requestHost && parsed.host === requestHost) {
      return true;
    }
    const requestHostname = requestHost ? new URL(`http://${requestHost}`).hostname : "";
    return LOOPBACK_HOSTNAMES.has(parsed.hostname) && LOOPBACK_HOSTNAMES.has(requestHostname);
  } catch {
    return false;
  }
}

async function serveStatic(request: IncomingMessage, response: ServerResponse, pathname: string): Promise<void> {
  let requestedPath: string;
  try {
    requestedPath = pathname === "/" ? "index.html" : decodeURIComponent(pathname).replace(/^\/+/, "");
  } catch {
    throw new RequestError(400, "That file path is malformed.");
  }

  if (requestedPath === "achievements/sweets-party-mural.webp") {
    requestedPath = "achievements/sweets-party-mural.avif";
  }
  let found = await findStaticFile(buildRoot, requestedPath);
  if (!found && !extname(requestedPath)) {
    found = await findStaticFile(buildRoot, "index.html");
  }
  if (!found) {
    await sendJson(request, response, 404, { error: "Build the game before hosting it." });
    return;
  }

  await sendStatic(request, response, found);
}

async function sendJson(
  request: IncomingMessage,
  response: ServerResponse,
  status: number,
  payload: unknown,
): Promise<void> {
  const json = stringifySnapshot(payload);
  const rawBuffer = Buffer.from(json, "utf8");
  const encoding = chooseStaticContentEncoding(
    request.headers["accept-encoding"],
    "application/json; charset=utf-8",
    rawBuffer.length,
  );
  const body = encoding ? await compressStaticBody(rawBuffer, encoding) : rawBuffer;
  const headers: Record<string, string | number> = {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": body.length,
    "Cache-Control": "no-store",
    Vary: "Accept-Encoding",
  };
  if (encoding) {
    headers["Content-Encoding"] = encoding;
  }
  response.writeHead(status, headers);
  response.end(body);
}

function statusForError(error: unknown): number {
  if (error instanceof RequestError) {
    return error.status;
  }
  if (error instanceof RoomLogicError) {
    return 409;
  }
  if (error instanceof Error && error.message.includes("does not exist")) {
    return 404;
  }
  return 500;
}

function assertSupportedNode(): void {
  const detected = process.versions.node;
  const actual = detected.split(".").map((part) => Number.parseInt(part, 10));
  const minimum = [20, 19, 0];
  for (let index = 0; index < minimum.length; index += 1) {
    if ((actual[index] ?? 0) > minimum[index]) {
      return;
    }
    if ((actual[index] ?? 0) < minimum[index]) {
      throw new Error(`Kirby's Sweets Party needs Node.js 20.19 or newer. Detected ${detected}. Get Node.js at https://nodejs.org/en/download`);
    }
  }
}

async function listenWithFallback(server: ReturnType<typeof createServer>, address: string, preferredPort: number, attempts: number): Promise<number> {
  for (let offset = 0; offset < attempts; offset += 1) {
    const candidate = preferredPort + offset;
    if (candidate > 65535) {
      break;
    }
    try {
      await new Promise<void>((resolveListen, rejectListen) => {
        const onError = (error: Error) => {
          server.off("listening", onListening);
          rejectListen(error);
        };
        const onListening = () => {
          server.off("error", onError);
          resolveListen();
        };
        server.once("error", onError);
        server.once("listening", onListening);
        server.listen(candidate, address);
      });
      return candidate;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EADDRINUSE") {
        throw error;
      }
    }
  }
  throw new Error(`Ports ${preferredPort} through ${Math.min(65535, preferredPort + attempts - 1)} are busy. Close another local server or launch with --port=9000.`);
}

async function openGame(url: string): Promise<void> {
  if (process.platform === "win32" && !process.argv.includes("--browser")) {
    const home = resolve(userDataRoot, "Kirby's Sweets Party");
    const window = resolve(moduleRoot, "window", "SweetsParty.exe");
    try {
      await runGameWindow(process.argv.includes("--software"), software => new Promise((done, fail) => {
        const player = spawn(window, software ? [url, "--software"] : [url], {
          cwd: dirname(window), stdio: "inherit",
        });
        player.once("error", fail);
        player.once("exit", code => done(code));
      }), () => runDependencyInstaller(resolve(moduleRoot, "install-dependencies.ps1"),
        resolve(home, "dependencies"), ["-NeedWebView"]));
    } catch (error) {
      console.error("Game window KSP-DISPLAY-001", error instanceof Error ? error.message : error);
      console.error(`Check ${resolve(home, "graphics.log")}. The browser link is ${url}`);
      if (runningHostUrl) process.exitCode = 1;
    }
    return;
  }
  const command = process.platform === "win32" ? "cmd.exe" : process.platform === "darwin" ? "open" : "xdg-open";
  const args = process.platform === "win32" ? ["/d", "/c", "start", "", url] : [url];
  try {
    const opener = spawn(command, args, { detached: true, stdio: "ignore", windowsHide: true });
    opener.on("error", () => console.error(`The browser stayed closed. Open ${url}`));
    opener.unref();
  } catch {
    console.error(`The browser stayed closed. Open ${url}`);
  }
}

function setTunnelStatus(patch: Partial<TunnelStatus>): void {
  tunnelStatus = {
    ...tunnelStatus,
    ...patch,
    updatedAt: Date.now(),
  };
}

function stopTunnelHealthMonitor(): void {
  if (tunnelHealthTimer) {
    clearInterval(tunnelHealthTimer);
    tunnelHealthTimer = null;
  }
}

function startTunnelHealthMonitor(publicOrigin: string, generation: number): void {
  stopTunnelHealthMonitor();
  let consecutiveFailures = 0;
  tunnelHealthTimer = setInterval(async () => {
    if (shutdownStarted || generation !== tunnelGeneration || !activeTunnelProcess) {
      stopTunnelHealthMonitor();
      return;
    }
    const healthy = await probePublicTunnelHealth(publicOrigin, 6_000);
    if (generation !== tunnelGeneration) return;
    if (healthy) {
      consecutiveFailures = 0;
      if (tunnelStatus.state !== "ready") {
        setTunnelStatus({ state: "ready", publicOrigin, step: "Browser invite link ready", error: null });
      }
      return;
    }
    consecutiveFailures += 1;
    if (consecutiveFailures >= 2) {
      setTunnelStatus({
        state: "error",
        step: "Browser invite link disconnected",
        error: "The Cloudflare tunnel stopped responding. Reconnect to publish a fresh browser invite link.",
      });
    }
  }, 45_000);
}

async function probePublicTunnelHealth(publicOrigin: string, timeoutMs: number): Promise<boolean> {
  try {
    const response = await fetch(`${publicOrigin}/api/health`, {
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) return false;
    const payload = (await response.json()) as { ok?: unknown; service?: unknown; instanceId?: unknown };
    return payload.ok === true && payload.service === "kirbys-sweets-party" && payload.instanceId === instanceId;
  } catch {
    return false;
  }
}

async function waitForPublicTunnelReady(
  publicOrigin: string,
  tunnel: ChildProcess,
  timeoutMs = 26_000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (tunnel.exitCode !== null || tunnel.killed || shutdownStarted) {
      throw new Error("The Cloudflare tunnel exited while verifying the public link.");
    }
    if (await probePublicTunnelHealth(publicOrigin, 4_500)) {
      return;
    }
    await new Promise((resolveDelay) => setTimeout(resolveDelay, 1_100));
  }
  throw new Error("The public Cloudflare address did not finish DNS verification in time. Try again in a moment.");
}

async function startPrivateInternetTunnel(port: number): Promise<string> {
  setTunnelStatus({
    state: "starting",
    publicOrigin: null,
    protocol: null,
    step: "Preparing Cloudflare tunnel tool",
    error: null,
  });
  let executable = await preparePrivateInternetTool();
  try {
    return await launchTunnelWithFallback(executable, port);
  } catch (error) {
    if (!(error instanceof TunnelToolLaunchError) || process.env.KSP_CLOUDFLARED?.trim()) {
      setTunnelStatus({
        state: "error",
        step: "Browser invite link unavailable",
        error: error instanceof Error ? error.message : "Could not start the Cloudflare tunnel.",
      });
      throw error;
    }
    console.warn("The managed tunnel tool could not start. Running one fresh verified repair and retrying.");
    setTunnelStatus({
      state: "starting",
      step: "Repairing Cloudflare tunnel tool",
      error: null,
    });
    executable = await preparePrivateInternetTool(true);
    return launchTunnelWithFallback(executable, port);
  }
}

async function launchTunnelWithFallback(executable: string, port: number): Promise<string> {
  try {
    return await launchPrivateInternetTunnel(executable, port, "auto", 16_000);
  } catch (firstError) {
    if (firstError instanceof TunnelToolLaunchError) {
      throw firstError;
    }
    console.warn("Default tunnel connection stalled or failed. Retrying over HTTP/2.");
    setTunnelStatus({
      state: "starting",
      protocol: "http2",
      step: "Retrying tunnel over HTTP/2",
      error: null,
    });
    return launchPrivateInternetTunnel(executable, port, "http2", 24_000);
  }
}

async function launchPrivateInternetTunnel(
  executable: string,
  port: number,
  protocol: "auto" | "http2",
  startupTimeoutMs: number,
): Promise<string> {
  const generation = ++tunnelGeneration;
  if (activeTunnelProcess && !activeTunnelProcess.killed) {
    activeTunnelProcess.kill();
    activeTunnelProcess = null;
  }
  stopTunnelHealthMonitor();
  setTunnelStatus({
    state: "starting",
    publicOrigin: null,
    protocol,
    step: protocol === "http2" ? "Connecting over HTTP/2" : "Connecting to Cloudflare",
    error: null,
  });

  console.log(`Creating a private online link (${protocol})...`);
  const args = [
    "tunnel",
    "--no-autoupdate",
    ...(protocol === "http2" ? ["--protocol", "http2"] : []),
    "--url",
    `http://127.0.0.1:${port}`,
  ];
  const tunnel = spawn(executable, args, {
    cwd: moduleRoot,
    env: { ...process.env, NO_AUTOUPDATE: "true" },
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  activeTunnelProcess = tunnel;
  let becameReady = false;
  tunnel.once("exit", () => {
    if (activeTunnelProcess === tunnel) {
      activeTunnelProcess = null;
    }
    if (becameReady && generation === tunnelGeneration) {
      privateOnlineOriginPromise = null;
      stopTunnelHealthMonitor();
      if (!shutdownStarted) {
        setTunnelStatus({
          state: "error",
          step: "Browser invite link disconnected",
          error: "The Cloudflare tunnel closed unexpectedly. Reconnect to publish a fresh browser invite link.",
        });
      }
    }
  });

  const publicOrigin = await new Promise<string>((resolveTunnel, rejectTunnel) => {
    let settled = false;
    let output = "";
    let discoveredUrl: string | null = null;
    let edgeRegistered = false;
    let registerGraceTimer: NodeJS.Timeout | null = null;

    const timeout = setTimeout(
      () =>
        finish(
          describeTunnelStartupFailure(
            output,
            "KSP-TUNNEL-101",
            `Cloudflare Tunnel (${protocol}) did not become ready within ${Math.round(startupTimeoutMs / 1000)} seconds.`,
          ),
        ),
      startupTimeoutMs,
    );
    const finish = (result: string | Error) => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timeout);
      if (registerGraceTimer) {
        clearTimeout(registerGraceTimer);
        registerGraceTimer = null;
      }
      if (result instanceof Error) {
        tunnel.kill();
        if (activeTunnelProcess === tunnel) {
          activeTunnelProcess = null;
        }
        rejectTunnel(result);
      } else {
        resolveTunnel(result);
      }
    };
    const inspect = (chunk: Buffer) => {
      output = `${output}${chunk.toString("utf8")}`.slice(-16_000);
      if (!discoveredUrl) {
        const match = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/i.exec(output);
        if (match) {
          discoveredUrl = match[0].replace(/\/+$/, "");
          // Give edge registration a short window, or proceed straight to live HTTPS probe.
          registerGraceTimer = setTimeout(() => {
            if (discoveredUrl) finish(discoveredUrl);
          }, 4_500);
        }
      }
      if (!edgeRegistered && /Registered tunnel connection/i.test(output)) {
        edgeRegistered = true;
      }
      if (discoveredUrl && edgeRegistered) {
        finish(discoveredUrl);
      }
    };
    tunnel.stdout?.on("data", inspect);
    tunnel.stderr?.on("data", inspect);
    tunnel.once("error", (error) =>
      finish(
        new TunnelToolLaunchError(
          `Private online link KSP-TUNNEL-102. Windows could not start the verified Cloudflare Tunnel tool. ${error.message} Automatic repair will prepare a fresh verified copy.`,
        ),
      ),
    );
    tunnel.once("exit", (code) => {
      if (!settled) {
        finish(
          describeTunnelStartupFailure(
            output,
            "KSP-TUNNEL-103",
            `Cloudflare Tunnel stopped during startup with process code ${code ?? "unavailable"}.`,
          ),
        );
      }
    });
  });

  setTunnelStatus({
    state: "verifying",
    publicOrigin,
    protocol,
    step: "Verifying public link worldwide",
    error: null,
  });
  try {
    await waitForPublicTunnelReady(publicOrigin, tunnel);
  } catch (error) {
    tunnel.kill();
    if (activeTunnelProcess === tunnel) {
      activeTunnelProcess = null;
    }
    throw error;
  }

  becameReady = true;
  setTunnelStatus({
    state: "ready",
    publicOrigin,
    protocol,
    step: "Browser invite link ready",
    error: null,
  });
  startTunnelHealthMonitor(publicOrigin, generation);
  return publicOrigin;
}

class TunnelToolLaunchError extends Error {}

function describeTunnelStartupFailure(output: string, code: string, summary: string): Error {
  const normalized = output.replace(/\x1B\[[0-?]*[ -\/]*[@-~]/g, " ").replace(/\s+/g, " ").trim();
  let explanation = "The connector did not publish a temporary trycloudflare.com address.";
  let recovery = "Confirm internet access and launch the online room again.";
  if (/certificate|x509|tls|ssl/i.test(normalized)) {
    explanation = "Windows or the network rejected Cloudflare certificate verification.";
    recovery = "Update Windows trusted root certificates and check VPN, proxy, firewall, or security inspection settings, then try again.";
  } else if (/resolve|dns|lookup|no such host/i.test(normalized)) {
    explanation = "DNS could not resolve a required Cloudflare service.";
    recovery = "Restore working DNS access to Cloudflare and try again.";
  } else if (/connect|timeout|network|quic/i.test(normalized)) {
    explanation = "The connector could not establish its outbound Cloudflare connection.";
    recovery = "Check VPN, proxy, firewall, and network filtering, then try again. Cloudflare can fall back between QUIC and HTTP/2 on the next attempt.";
  } else if (/permission|access.+denied/i.test(normalized)) {
    explanation = "Windows security controls blocked the tunnel connector.";
    recovery = "Allow the verified Cloudflare executable through Windows security software, then try again.";
  }
  const diagnostic = normalized ? ` Connector detail ${normalized.slice(-700)}` : "";
  return new Error(`Private online link ${code}. ${summary} ${explanation} ${recovery}${diagnostic}`);
}

async function preparePrivateInternetTool(forceRepair = false): Promise<string> {
  const configuredExecutable = process.env.KSP_CLOUDFLARED?.trim();
  if (configuredExecutable) {
    const configuredPath = resolve(configuredExecutable);
    if (await isUsableTunnelExecutable(configuredPath)) {
      return configuredPath;
    }
    throw new Error(`Private online link KSP-TUNNEL-104. The configured Cloudflare Tunnel executable could not run. Check KSP_CLOUDFLARED and launch the room again. Configured file ${configuredPath}`);
  }

  const localAppData = process.env.LOCALAPPDATA?.trim();
  if (!localAppData) {
    throw new Error("Windows could not locate the local application data folder.");
  }
  const dependencyRoot = resolve(localAppData, "Kirby's Sweets Party", "dependencies");
  const pointerFile = resolve(dependencyRoot, "cloudflared-path.txt");
  const statusFile = resolve(dependencyRoot, "dependency-status.json");
  if (!forceRepair) {
    const installed = await readValidatedInstalledTunnelTool(pointerFile, statusFile, dependencyRoot);
    if (installed && await isUsableTunnelExecutable(installed)) {
      return installed;
    }
  }

  const installer = portable
    ? resolve(moduleRoot, "install-dependencies.ps1")
    : resolve(projectRoot, "game", "install-dependencies.ps1");
  if (!await isFile(installer)) {
    throw new Error(`Dependency setup KSP-DEP-003. The game dependency setup file is missing. Restore install-dependencies.ps1 in the game folder and launch again. Expected file ${installer}`);
  }
  await runDependencyInstaller(installer, dependencyRoot, [
    "-NeedTunnel",
    ...(forceRepair ? ["-ForceTunnelRepair"] : []),
  ]);

  const prepared = await readValidatedInstalledTunnelTool(pointerFile, statusFile, dependencyRoot);
  if (!prepared || !await isUsableTunnelExecutable(prepared)) {
    throw new Error(`Dependency validation KSP-DEP-204. Cloudflare Tunnel setup completed without a usable managed tool. Launch again to repeat automatic repair. Diagnostic folder ${dependencyRoot}`);
  }
  return prepared;
}

async function isUsableTunnelExecutable(executable: string): Promise<boolean> {
  if (!await isFile(executable)) {
    return false;
  }
  return new Promise<boolean>((resolveCheck) => {
    let settled = false;
    let output = "";
    const finish = (usable: boolean) => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timeout);
      resolveCheck(usable);
    };
    const tool = spawn(executable, ["version"], {
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    const timeout = setTimeout(() => {
      tool.kill();
      finish(false);
    }, 5_000);
    const collect = (chunk: Buffer) => {
      output = `${output}${chunk.toString("utf8")}`.slice(-2_000);
    };
    tool.stdout?.on("data", collect);
    tool.stderr?.on("data", collect);
    tool.once("error", () => finish(false));
    tool.once("exit", (code) => finish(code === 0 && /cloudflared version/i.test(output)));
  });
}

async function runDependencyInstaller(installer: string, dependencyRoot: string, requestedTools: string[]): Promise<void> {
  await new Promise<void>((resolveInstall, rejectInstall) => {
    const setup = spawn("powershell.exe", [
      "-NoProfile",
      "-ExecutionPolicy",
      "Bypass",
      "-File",
      installer,
      ...requestedTools,
    ], {
      cwd: moduleRoot,
      stdio: "inherit",
      windowsHide: true,
    });
    setup.once("error", rejectInstall);
    setup.once("exit", (code) => {
      if (code === 0) {
        resolveInstall();
      } else {
        void readDependencyFailure(dependencyRoot, code).then(rejectInstall);
      }
    });
  });
}

async function readDependencyFailure(dependencyRoot: string, processCode: number | null): Promise<Error> {
  const reportPath = resolve(dependencyRoot, "dependency-error.json");
  try {
    const report = JSON.parse((await readFile(reportPath, "utf8")).replace(/^\uFEFF/, "")) as {
      code?: unknown;
      summary?: unknown;
      explanation?: unknown;
      recovery?: unknown;
    };
    const code = typeof report.code === "string" ? report.code : "KSP-DEP-900";
    const summary = typeof report.summary === "string" ? report.summary : "Dependency setup encountered an unexpected Windows error.";
    const explanation = typeof report.explanation === "string" ? report.explanation : "The installer saved a diagnostic report.";
    const recovery = Array.isArray(report.recovery)
      ? report.recovery.filter((step): step is string => typeof step === "string").join(" ")
      : "Launch again to retry automatic repair.";
    return new Error(`Dependency repair ${code}. ${summary} ${explanation} ${recovery} Diagnostic report ${reportPath}`);
  } catch {
    return new Error(`Dependency repair KSP-DEP-901. PowerShell stopped with process code ${processCode ?? "unavailable"} before it could write a diagnostic report. Confirm PowerShell can run, then launch again. Diagnostic folder ${dependencyRoot}`);
  }
}

async function readValidatedInstalledTunnelTool(
  pointerFile: string,
  statusFile: string,
  dependencyRoot: string,
): Promise<string | null> {
  const executable = await readInstalledToolPath(pointerFile, dependencyRoot);
  if (!executable) {
    return null;
  }
  try {
    const status = JSON.parse((await readFile(statusFile, "utf8")).replace(/^\uFEFF/, "")) as {
      tunnel?: { path?: unknown; sha256?: unknown; state?: unknown };
    };
    const savedPath = typeof status.tunnel?.path === "string" ? resolve(status.tunnel.path) : "";
    const savedHash = typeof status.tunnel?.sha256 === "string" ? status.tunnel.sha256.toUpperCase() : "";
    if (
      status.tunnel?.state !== "ready" ||
      savedPath.toLowerCase() !== executable.toLowerCase() ||
      !/^[A-F0-9]{64}$/.test(savedHash)
    ) {
      return null;
    }
    const actualHash = createHash("sha256").update(await readFile(executable)).digest("hex").toUpperCase();
    return actualHash === savedHash ? executable : null;
  } catch {
    return null;
  }
}

async function readInstalledToolPath(pointerFile: string, dependencyRoot: string): Promise<string | null> {
  try {
    const executable = resolve((await readFile(pointerFile, "utf8")).trim());
    return isInside(dependencyRoot, executable) && await isFile(executable) ? executable : null;
  } catch {
    return null;
  }
}

async function isFile(filePath: string): Promise<boolean> {
  try {
    return (await stat(filePath)).isFile();
  } catch {
    return false;
  }
}

function ensurePrivateInternetTunnel(port: number, forceReconnect = false): Promise<string> {
  if (forceReconnect) {
    privateOnlineOriginPromise = null;
    stopTunnelHealthMonitor();
    if (activeTunnelProcess && !activeTunnelProcess.killed) {
      activeTunnelProcess.kill();
      activeTunnelProcess = null;
    }
  }
  if (!privateOnlineOriginPromise) {
    privateOnlineOriginPromise = startPrivateInternetTunnel(port).catch((error) => {
      privateOnlineOriginPromise = null;
      throw error;
    });
  }
  return privateOnlineOriginPromise;
}

function isLoopbackRequest(request: IncomingMessage): boolean {
  const address = request.socket.remoteAddress?.replace(/^::ffff:/, "") ?? "";
  if (address !== "127.0.0.1" && address !== "::1") {
    return false;
  }
  for (const header of PROXY_HEADERS) {
    if (request.headers[header] !== undefined) {
      return false;
    }
  }
  try {
    const hostname = new URL(`http://${request.headers.host ?? ""}`).hostname;
    return LOOPBACK_HOSTNAMES.has(hostname);
  } catch {
    return false;
  }
}

function isSecureRequest(request: IncomingMessage): boolean {
  const forwardedProto = request.headers["x-forwarded-proto"];
  const protocol = Array.isArray(forwardedProto) ? forwardedProto[0] : forwardedProto;
  return protocol?.split(",")[0]?.trim().toLowerCase() === "https";
}

function readPort(value: string | undefined): number {
  const parsed = Number.parseInt(value ?? "8787", 10);
  return Number.isFinite(parsed) && parsed > 0 && parsed <= 65535 ? parsed : 8787;
}

async function findRunningHost(preferredPort: number, attempts: number): Promise<string | null> {
  const candidates = Array.from({ length: attempts }, (_, index) => preferredPort + index)
    .filter((candidate) => candidate <= 65535);
  // Local probes need neither the fetch client nor connection pooling.
  // Keep concurrent discovery and prefer the lowest matching port.
  const results = await Promise.all(candidates.map(port => new Promise<string | null>(finish => {
    const origin = "http://127.0.0.1:" + port;
    get(origin + "/api/health", { agent: false, signal: AbortSignal.timeout(450) }, res => {
      if (!res.statusCode || res.statusCode < 200 || res.statusCode >= 300) {
        res.destroy();
        return finish(null);
      }
      let text = "";
      res.setEncoding("utf8");
      res.on("data", chunk => {
        text += chunk;
        if (text.length > 8192) { res.destroy(); finish(null); }
      });
      res.on("error", () => finish(null));
      res.on("end", () => {
        try { finish(JSON.parse(text)?.service === "kirbys-sweets-party" ? origin : null); }
        catch { finish(null); }
      });
    }).on("error", () => finish(null));
  })));
  return results.find((result): result is string => Boolean(result)) ?? null;
}

function installShutdownHandlers(): void {
  const signals: NodeJS.Signals[] = ["SIGINT", "SIGTERM", "SIGHUP", "SIGBREAK"];
  signals.forEach((signal) => {
    process.once(signal, () => {
      void shutdownHost();
    });
  });
  process.once("exit", () => {
    if (activeTunnelProcess && !activeTunnelProcess.killed) {
      activeTunnelProcess.kill();
    }
  });
}

function watchLauncherProcess(): void {
  if (!launcherPid) {
    return;
  }
  const watcher = setInterval(() => {
    try {
      process.kill(launcherPid, 0);
    } catch {
      clearInterval(watcher);
      void shutdownHost();
    }
  }, 750);
}

async function shutdownHost(): Promise<void> {
  if (shutdownStarted) {
    return;
  }
  shutdownStarted = true;
  stopTunnelHealthMonitor();
  if (activeTunnelProcess && !activeTunnelProcess.killed) {
    activeTunnelProcess.kill();
  }
  await repository.deleteWhere((room) => room.settings.mode === "multiplayer").catch(() => 0);
  await new Promise<void>((resolveClose) => {
    const timeout = setTimeout(resolveClose, 1_500);
    server.close(() => {
      clearTimeout(timeout);
      resolveClose();
    });
    server.closeAllConnections();
  });
  process.exit(0);
}

async function loadOrCreateSessionSecret(filePath: string): Promise<Buffer> {
  try {
    const stored = await readFile(filePath);
    if (stored.length >= 32) {
      return stored;
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      throw error;
    }
  }

  const secret = randomBytes(48);
  await mkdir(dirname(filePath), { recursive: true });
  try {
    await writeFile(filePath, secret, { flag: "wx" });
    return secret;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") {
      return readFile(filePath);
    }
    throw error;
  }
}

class RequestError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}
