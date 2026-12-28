import { GUEST_LIBRARY, canonicalHeartColors } from "../web/src/game/data";
import { generateLegalActionCandidates } from "../web/src/game/legalActions";
import { countRecipesByColor, scoreGuestForPlayer, storageLimitForGame } from "../web/src/game/logic";
import { isBossParty } from "../web/src/game/bossParty";
import { crownBattle } from "../web/src/game/crown";
import { isVoidDuel, voidBattle } from "../web/src/game/voidBattle";
import type { GameAction, GameSnapshot } from "../web/src/game/types";
import type { PublicObservation } from "../champion-source/policy/fixed/public-game";
import {
  COLOR_TO_IDX,
  GUEST_INDEX_BY_ID,
  HEART_TO_IDX,
  ING_TO_IDX,
  RECIPE_INFO_BY_ID,
} from "./eval-model";
import { publicSearchSeed } from "./public-random";
import { HELPER_TO_IDX, materializeStep } from "./plan-step";

export interface StarWasmExports {
  memory: WebAssembly.Memory;
  alloc: (size: number, align: number) => number;
  dealloc: (ptr: number, size: number, align: number) => void;
  load_weights: (ptr: number, len: number) => number;
  has_weights: () => number;
  solve_cooking_wasm: (inPtr: number, inLen: number, outPtr: number, outCap: number) => number;
  solve_opening_wasm: (inPtr: number, inLen: number, outPtr: number, outCap: number) => number;
  solve_party_wasm: (inPtr: number, inLen: number, outPtr: number, outCap: number) => number;
}

export interface StarSearchOverrides {
  worlds?: number;
  plies?: number;
  beam?: number;
  partySamples?: number;
}

export interface StarBossContext {
  noParty: boolean;
  targetScore: number;
  allyMask: number;
  extraGuestQuota: number[];
  baseDraws: number[];
}

export type StarStep =
  | { kind: "helper"; h: number }
  | { kind: "convert" }
  | { kind: "stageRes"; t: number; picked: boolean }
  | { kind: "takeStage"; t: number }
  | { kind: "take"; t: number }
  | { kind: "takePlace"; t: number; seat: number; recIdx: number; slotT: number }
  | { kind: "placeRes"; t: number; picked: boolean; seat: number; recIdx: number; slotT: number }
  | { kind: "placeHand"; t: number; seat: number; recIdx: number; slotT: number }
  | { kind: "storeHand"; t: number }
  | { kind: "returnHand"; t: number }
  | { kind: "end" }
  | { kind: "pass" };

export interface StarPlanCache {
  contextKey: string;
  queue: StarStep[];
}

export function createStarPlanCache(): StarPlanCache {
  return { contextKey: "", queue: [] };
}

let cachedInstance: StarWasmExports | null = null;
let loadingPromise: Promise<StarWasmExports | null> | null = null;
let loadedExternalWeightsPath: string | null = null;

/**
 * Browser & Web Worker async loader (loads bundled `sweets_ai.wasm` via Vite asset URL).
 */
export async function initStarWasmBrowser(wasmUrl: string): Promise<StarWasmExports | null> {
  if (cachedInstance) return cachedInstance;
  if (loadingPromise) return loadingPromise;
  loadingPromise = (async () => {
    try {
      let instance: WebAssembly.Instance;
      if (wasmUrl.startsWith("data:")) {
        const comma = wasmUrl.indexOf(",");
        const b64 = comma >= 0 ? wasmUrl.slice(comma + 1) : "";
        const bin = atob(b64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        ({ instance } = await WebAssembly.instantiate(bytes, {}));
      } else {
        const response = await fetch(wasmUrl);
        if (!response.ok) return null;
        if (typeof WebAssembly.instantiateStreaming === "function") {
          try {
            ({ instance } = await WebAssembly.instantiateStreaming(response.clone(), {}));
          } catch {
            const bytes = await response.arrayBuffer();
            ({ instance } = await WebAssembly.instantiate(bytes, {}));
          }
        } else {
          const bytes = await response.arrayBuffer();
          ({ instance } = await WebAssembly.instantiate(bytes, {}));
        }
      }
      const wasm = instance.exports as unknown as StarWasmExports;
      if (wasm.has_weights() !== 1) return null;
      cachedInstance = wasm;
      return cachedInstance;
    } catch {
      return null;
    }
  })();
  return loadingPromise;
}

/**
 * Synchronous getter: returns already-instantiated browser WASM, OR in Node.js loads
 * `development/web/src/lib/sweets_ai.wasm` (or `development/ai-rust/target/.../star_engine.wasm`)
 * synchronously so CLI benchmarks and `ai:compare` work seamlessly!
 */
export function getStarWasmSync(): StarWasmExports | null {
  if (cachedInstance) return cachedInstance;
  // Detect Node.js environment safely without requiring @types/node in browser tsconfig
  const nodeProc = (
    globalThis as unknown as {
      process?: {
        versions?: { node?: string };
        cwd?: () => string;
        env?: Record<string, string | undefined>;
        getBuiltinModule?: (name: string) => unknown;
      };
    }
  ).process;
  if (nodeProc?.versions?.node && typeof nodeProc.getBuiltinModule === "function") {
    try {
      const fs = nodeProc.getBuiltinModule("node:fs") as {
        existsSync: (p: string) => boolean;
        readFileSync: (p: string) => Uint8Array;
      };
      const path = nodeProc.getBuiltinModule("node:path") as {
        resolve: (...parts: string[]) => string;
      };
      const cwd = nodeProc.cwd ? nodeProc.cwd() : ".";
      const candidates = [
        path.resolve(cwd, "development/web/src/lib/sweets_ai.wasm"),
      ];
      for (const p of candidates) {
        if (fs.existsSync(p)) {
          const bytes = fs.readFileSync(p);
          const buf = new Uint8Array(bytes);
          const mod = new WebAssembly.Module(buf);
          const inst = new WebAssembly.Instance(mod, {});
          cachedInstance = inst.exports as unknown as StarWasmExports;
          // Optional override via env var for benchmarking different checkpoints in Node
          const envWeights = nodeProc.env?.STAR_WEIGHTS_PATH;
          if (envWeights && envWeights !== loadedExternalWeightsPath && fs.existsSync(envWeights)) {
            loadStarWeightsBytes(cachedInstance, fs.readFileSync(envWeights));
            loadedExternalWeightsPath = envWeights;
          }
          return cachedInstance;
        }
      }
    } catch {
      return null;
    }
  }
  return null;
}

export function loadStarWeightsBytes(wasm: StarWasmExports, bytes: Uint8Array): boolean {
  const ptr = wasm.alloc(bytes.length, 4);
  if (!ptr) return false;
  try {
    new Uint8Array(wasm.memory.buffer, ptr, bytes.length).set(bytes);
    return wasm.load_weights(ptr, bytes.length) === 1;
  } finally {
    wasm.dealloc(ptr, bytes.length, 4);
  }
}

function turnContextKey(game: GameSnapshot): string {
  const actor = game.players[game.currentPlayerIndex];
  const recIds = game.players
    .map((p) => `${p.uid}:${p.activeRecipes.map((r) => `${r.id}@${r.instanceId}`).join(",")}`)
    .join("|");
  return `${game.gameMode}:${game.currentPlayerIndex}:${game.recipeDeck.length}:${actor.completedRecipes.length}:${game.drawAllowance}:${recIds}`;
}

/**
 * Infer generalized objective / boss modifiers cleanly from any live GameSnapshot.
 * Works automatically if boss HP, spells, deck sizes, or draw counts change later!
 */
export function inferStarContextFromGame(game: GameSnapshot): StarBossContext {
  const n = game.players.length;
  const extraGuestQuota = new Array<number>(n).fill(0);
  const baseDraws = new Array<number>(n);
  const party = isBossParty(game), duel = isVoidDuel(game);
  for (let p = 0; p < n; p++) {
    const pl = game.players[p];
    let draws = 3;
    if (!party && pl.controller === "ai" && pl.aiDifficulty === "soul-melter-ex") {
      draws = 4;
    }
    if (!party && duel && p === 1) {
      draws = 4;
    }
    if (
      p === game.currentPlayerIndex &&
      game.phase === "making" &&
      !game.helperEffect?.turnBonusHelper &&
      game.drawAllowance > draws
    ) {
      draws = Math.min(8, game.drawAllowance);
    }
    baseDraws[p] = draws;
  }

  let noParty = false;
  let targetScore = 0;
  let allyMask = 0;

  if (game.campaign?.crown) {
    const cb = crownBattle(game);
    if (cb) {
      if (cb.party) {
        // Boss Party fight (Whispy / Castle Dedede)
        if (n >= 2) {
          extraGuestQuota[1] = game.campaign.crown.invitations ?? 0;
        }
        // Castle rivals share attacks but compete for the highest party score.
      } else {
        // HP knockout endurance fight (Boss Rush / legacy crown)
        noParty = true;
        targetScore = cb.max[0];
        if (n >= 3) {
          allyMask = 0b110;
        }
      }
    }
  } else if (duel) {
    const vb = voidBattle(game);
    if (vb && !vb.party) {
      noParty = true;
      targetScore = Math.max(vb.max, vb.heroMax);
    }
  }

  return { noParty, targetScore, allyMask, extraGuestQuota, baseDraws };
}

function resolveBossModifiers(game: GameSnapshot, starContext?: StarBossContext): StarBossContext {
  if (starContext && starContext.baseDraws.length === game.players.length) {
    return starContext;
  }
  return inferStarContextFromGame(game);
}

function encodeCookingBuffer(
  game: GameSnapshot,
  seed: number,
  overrides: StarSearchOverrides = {},
  extraChoices?: readonly number[],
  starContext?: StarBossContext,
): Uint8Array {
  const n = game.players.length;
  const headerLen = 90;
  const playerLen = 58;
  const extraLen = extraChoices ? 3 : 0;
  const buf = new Uint8Array(headerLen + n * playerLen + extraLen);
  const dv = new DataView(buf.buffer);

  const actorSeat = game.currentPlayerIndex;
  const isClassic = game.gameMode === "classic";
  const storageLimit = storageLimitForGame(game);
  const mods = resolveBossModifiers(game, starContext);

  // Six nine-byte ingredient counters start at byte 24 of the solver header.
  let marketHelper = -1;
  for (const tok of game.market) {
    if (tok.kind === "helper") marketHelper = HELPER_TO_IDX[tok.helper];
    else buf[24 + ING_TO_IDX[tok.type]]++;
  }

  const actor = game.players[actorSeat];
  for (const tok of actor.reserve) {
    const offset = game.conversionTokenIds.includes(tok.id) ? 60 : game.pickedThisTurnTokenIds.includes(tok.id) ? 42 : 33;
    buf[offset + ING_TO_IDX[tok.type]]++;
  }
  for (const tok of game.turnHand) {
    const offset = game.conversionTokenIds.includes(tok.id) ? 69 : 51;
    buf[offset + ING_TO_IDX[tok.type]]++;
  }

  let earlierOwnPicked = 0;
  let earlierRivalNonRedPicked = 0;
  for (const pl of game.turnPlacements) {
    if (pl.targetPlayerUid === actor.uid) earlierOwnPicked++;
    else if (!pl.redRequirement) earlierRivalNonRedPicked++;
  }

  // Exact 36-bit unseen recipe mask
  let unseenLo = 0xffffffff;
  let unseenHi = 0x0000000f; // bits 0..35
  const clearUnseen = (numId: number) => {
    const bit = numId - 1;
    if (bit < 0 || bit >= 36) return;
    if (bit < 32) unseenLo &= ~(1 << bit);
    else unseenHi &= ~(1 << (bit - 32));
  };
  for (const p of game.players) {
    for (const r of p.activeRecipes) {
      const info = RECIPE_INFO_BY_ID.get(r.id);
      if (info) clearUnseen(info.numId);
    }
    for (const r of p.completedRecipes) {
      const info = RECIPE_INFO_BY_ID.get(r.id);
      if (info) clearUnseen(info.numId);
    }
  }
  if (game.setupDraft) {
    for (const r of game.setupDraft.choices) {
      const info = RECIPE_INFO_BY_ID.get(r.id);
      if (info) clearUnseen(info.numId);
    }
  }

  const drawsLeft = Math.max(0, game.drawAllowance - game.drawActionsTaken);
  const turnBonusHelper =
    game.helperEffect.turnBonusHelper === "dedede"
      ? 1
      : game.helperEffect.turnBonusHelper === "meta"
        ? 2
        : 0;

  buf[0] = n;
  buf[1] = actorSeat;
  buf[2] = isClassic ? 1 : 0;
  buf[3] = storageLimit;
  buf[4] = 8; // Reserved for older engines, where this means full availability.
  buf[5] = Math.min(255, game.recipeDeck.length);
  buf[6] = Math.max(0, Math.min(n - 1, game.lastCompleterIndex));
  buf[7] = marketHelper & 0xff;
  buf[8] = Math.min(255, drawsLeft);
  buf[9] = turnBonusHelper;
  buf[10] = Math.min(255, earlierOwnPicked);
  buf[11] = Math.min(255, earlierRivalNonRedPicked);
  buf[12] = mods.noParty ? 1 : 0;
  buf[13] = mods.allyMask;
  dv.setInt16(14, mods.targetScore, true);
  dv.setUint32(16, unseenLo >>> 0, true);
  dv.setUint32(20, unseenHi >>> 0, true);

  dv.setUint32(78, seed >>> 0, true);
  dv.setUint32(82, (seed ^ 0x9e3779b9) >>> 0, true);
  buf[86] = Math.min(255, overrides.worlds ?? 0);
  buf[87] = Math.min(255, overrides.plies ?? 0);
  buf[88] = Math.min(255, overrides.beam ?? 0);
  buf[89] = 0;

  let off = headerLen;
  for (let p = 0; p < n; p++) {
    const pl = game.players[p];
    dv.setInt16(off, Math.max(-32000, Math.min(32000, pl.score)), true);
    buf[off + 2] = Math.min(255, pl.hearts);
    const lastComp = pl.completedRecipes.length > 0 ? pl.completedRecipes[pl.completedRecipes.length - 1] : null;
    const lastInfo = lastComp ? RECIPE_INFO_BY_ID.get(lastComp.id) : null;
    const lastHeartOut = lastInfo
      ? lastInfo.heartOut
      : lastComp
        ? HEART_TO_IDX[canonicalHeartColors(lastComp)[1]]
        : -1;
    buf[off + 3] = lastHeartOut & 0xff;
    buf[off + 4] = Math.min(255, pl.completedRecipes.length);

    for (const r of pl.completedRecipes) buf[off + 5 + COLOR_TO_IDX[r.color]]++;
    for (const tok of pl.reserve) buf[off + 9 + ING_TO_IDX[tok.type]]++;

    buf[off + 18] = mods.baseDraws[p];
    buf[off + 19] = mods.extraGuestQuota[p];
    buf[off + 20] = 0; // retired handled via activeRecipes empty + boss rules
    const activeLen = Math.min(2, pl.activeRecipes.length);
    buf[off + 21] = activeLen;

    for (let r = 0; r < activeLen; r++) {
      const rec = pl.activeRecipes[r];
      const info = RECIPE_INFO_BY_ID.get(rec.id);
      const ro = off + 22 + r * 18;
      let openCount = 0;
      let usedWilds = 0;
      for (const sl of rec.slots) {
        if (sl.filled) {
          if (sl.filled.usedWild) usedWilds++;
        } else {
          buf[ro + 9 + ING_TO_IDX[sl.type]]++;
          openCount++;
        }
      }
      buf[ro] = info ? info.numId - 1 : 255;
      buf[ro + 1] = Math.min(255, rec.points);
      buf[ro + 2] = COLOR_TO_IDX[rec.color];
      buf[ro + 3] = info ? info.heartIn : HEART_TO_IDX[canonicalHeartColors(rec)[0]];
      buf[ro + 4] = info ? info.heartOut : HEART_TO_IDX[canonicalHeartColors(rec)[1]];
      buf[ro + 5] = rec.slots.length;
      buf[ro + 6] = openCount;
      buf[ro + 7] = info ? info.redMask : 0;
      buf[ro + 8] = usedWilds;
      buf[ro + 17] = 0;
    }
    off += playerLen;
  }

  if (extraChoices) {
    buf[off] = extraChoices[0];
    buf[off + 1] = extraChoices[1];
    buf[off + 2] = extraChoices[2];
  }
  return buf;
}

function decodeStep(bytes: Uint8Array, off: number): StarStep | null {
  switch (bytes[off]) {
    case 1: return { kind: "helper", h: bytes[off + 1] };
    case 2: return { kind: "convert" };
    case 3: return { kind: "stageRes", t: bytes[off + 1], picked: bytes[off + 2] !== 0 };
    case 4: return { kind: "takeStage", t: bytes[off + 1] };
    case 5: return { kind: "take", t: bytes[off + 1] };
    case 6: return { kind: "takePlace", t: bytes[off + 1], seat: bytes[off + 2], recIdx: bytes[off + 3], slotT: bytes[off + 4] };
    case 7: return { kind: "placeRes", t: bytes[off + 1], picked: bytes[off + 2] !== 0, seat: bytes[off + 3], recIdx: bytes[off + 4], slotT: bytes[off + 5] };
    case 8: return { kind: "placeHand", t: bytes[off + 1], seat: bytes[off + 2], recIdx: bytes[off + 3], slotT: bytes[off + 4] };
    case 9: return { kind: "storeHand", t: bytes[off + 1] };
    case 10: return { kind: "returnHand", t: bytes[off + 1] };
    case 11: return { kind: "end" };
    case 12: return { kind: "pass" };
    default: return null;
  }
}

let scratchWasm: StarWasmExports | null = null;
let scratchInPtr = 0;
let scratchInCap = 0;
let scratchOutPtr = 0;
let scratchOutCap = 0;

// All three engines reuse static linear-memory scratch slabs so consecutive solves
// avoid alloc/dealloc churn. Views are read synchronously while valid.
function runSearch(
  wasm: StarWasmExports,
  solve: StarWasmExports["solve_cooking_wasm"],
  input: Uint8Array,
  capacity: number,
  minimum: number,
  read: (view: DataView) => GameAction | null,
): GameAction | null {
  if (scratchWasm !== wasm) {
    scratchWasm = wasm;
    scratchInPtr = 0;
    scratchInCap = 0;
    scratchOutPtr = 0;
    scratchOutCap = 0;
  }
  if (scratchInCap < input.length) {
    if (scratchInPtr) wasm.dealloc(scratchInPtr, scratchInCap, 4);
    const allocLen = Math.max(input.length, 1024);
    scratchInPtr = wasm.alloc(allocLen, 4);
    scratchInCap = scratchInPtr ? allocLen : 0;
  }
  if (scratchOutCap < capacity) {
    if (scratchOutPtr) wasm.dealloc(scratchOutPtr, scratchOutCap, 4);
    const allocCap = Math.max(capacity, 4096);
    scratchOutPtr = wasm.alloc(allocCap, 4);
    scratchOutCap = scratchOutPtr ? allocCap : 0;
  }
  if (!scratchInPtr || !scratchOutPtr) return null;
  new Uint8Array(wasm.memory.buffer, scratchInPtr, input.length).set(input);
  const written = solve(scratchInPtr, input.length, scratchOutPtr, capacity);
  if (written < minimum) return null;
  return read(new DataView(wasm.memory.buffer, scratchOutPtr, written));
}


export function solveCookingWithStarWasm(
  observation: PublicObservation,
  game: GameSnapshot,
  cache?: StarPlanCache,
  overrides: StarSearchOverrides = {},
  starContext?: StarBossContext,
): GameAction | null {
  const wasm = getStarWasmSync();
  if (!wasm) return null;

  const legal = generateLegalActionCandidates(game);
  if (legal.length === 0) return null;
  if (legal.length === 1) {
    if (cache) { cache.contextKey = ""; cache.queue = []; }
    return legal[0].action;
  }

  const ctxKey = turnContextKey(game);
  if (cache && cache.contextKey === ctxKey && cache.queue.length > 0) {
    const nextStep = cache.queue.shift()!;
    const mat = materializeStep(nextStep, game, legal);
    if (mat) return mat;
    cache.queue = [];
  }

  const seed = publicSearchSeed(observation);
  const inBuf = encodeCookingBuffer(game, seed, overrides, undefined, starContext);
  return runSearch(wasm, wasm.solve_cooking_wasm, inBuf, 4096, 8, dv => {
    const outBytes = new Uint8Array(dv.buffer, dv.byteOffset, dv.byteLength);
    const numRanked = dv.getUint32(0, true);
    const planLen = dv.getUint32(4, true);

    const planSteps: StarStep[] = [];
    let off = 8;
    for (let i = 0; i < planLen; i++) {
      const st = decodeStep(outBytes, off);
      if (st) planSteps.push(st);
      off += 8;
    }

    // Try ranked options in exact priority order until one materializes to a verified legal action
    for (let i = 0; i < numRanked; i++) {
      const st = decodeStep(outBytes, off);
      off += 12;
      if (!st) continue;
      const mat = materializeStep(st, game, legal);
      if (mat) {
        if (cache) {
          if (i === 0 && planSteps.length > 1) {
            cache.contextKey = ctxKey;
            cache.queue = planSteps.slice(1);
          } else {
            cache.contextKey = "";
            cache.queue = [];
          }
        }
        return mat;
      }
    }
    // Safe fallback for exotic future boss rules or blocked storage edge cases
    const endOrPass = legal.find((c) => c.action.type === "endTurn" || c.action.type === "passBlockedTurn");
    return endOrPass ? endOrPass.action : legal[0].action;
  });
}

export function solveOpeningWithStarWasm(
  observation: PublicObservation,
  game: GameSnapshot,
  overrides: StarSearchOverrides = {},
  starContext?: StarBossContext,
): GameAction | null {
  const wasm = getStarWasmSync();
  if (!wasm) return null;
  const choices = observation.setupDraft?.choices;
  if (!choices || choices.length < 3) return null;

  const idxs = choices.slice(0, 3).map((r) => {
    const info = RECIPE_INFO_BY_ID.get(r.id);
    return info ? info.numId - 1 : -1;
  });
  if (idxs.some((x) => x < 0 || x >= 36)) return null;

  const seed = publicSearchSeed(observation);
  // Ensure game.currentPlayerIndex points to the drafting seat
  const draftGame: GameSnapshot = {
    ...game,
    currentPlayerIndex: observation.setupDraft!.playerIndex,
  };
  const inBuf = encodeCookingBuffer(draftGame, seed, overrides, idxs, starContext);
  return runSearch(wasm, wasm.solve_opening_wasm, inBuf, 32, 24, dv => {
    const bestPairIdx = dv.getUint32(0, true);
    const pairMap: ReadonlyArray<[number, number]> = [
      [0, 1],
      [0, 2],
      [1, 2],
    ];
    const pair = pairMap[bestPairIdx] ?? [0, 1];
    return {
      type: "autoChooseOpeningCards",
      cardIds: [choices[pair[0]].instanceId, choices[pair[1]].instanceId],
    };
  });
}

export function solvePartyWithStarWasm(
  observation: PublicObservation,
  game: GameSnapshot,
  actions: readonly GameAction[],
  overrides: StarSearchOverrides = {},
  starContext?: StarBossContext,
): GameAction | null {
  const wasm = getStarWasmSync();
  if (!wasm) return null;
  const pickActions = actions.filter((a): a is Extract<GameAction, { type: "pickGuest" }> => a.type === "pickGuest");
  if (pickActions.length === 0) return null;
  if (pickActions.length === 1) return pickActions[0];

  const { players, openGuests, hiddenCounts, partyQueue, partyCursor } = observation;
  const n = players.length;
  const maxRem = hiddenCounts.guests + openGuests.length;
  const queue = partyQueue.slice(partyCursor, partyCursor + maxRem);
  if (queue.length === 0) return pickActions[0];

  const openIds = openGuests.map((g) => GUEST_INDEX_BY_ID.get(g.id) ?? -1);
  if (openIds.includes(-1)) return null;

  const known: number[] = [...openIds];
  const ownedMasks = new Uint32Array(n);
  for (let p = 0; p < n; p++) {
    for (const g of players[p].guests) {
      const gi = GUEST_INDEX_BY_ID.get(g.id) ?? -1;
      if (gi < 0) return null;
      known.push(gi);
      ownedMasks[p] |= 1 << gi;
    }
  }

  // Exact pack-aware top_pack & later_packs reconstruction
  const libSize = GUEST_LIBRARY.length;
  const totalCards = known.length + hiddenCounts.guests;
  const totalPacks = Math.max(1, Math.ceil(totalCards / libSize));
  const fullCounts = new Int32Array(libSize).fill(totalPacks);
  for (const gi of known) fullCounts[gi]--;

  const allPool: number[] = [];
  for (let i = 0; i < libSize; i++) {
    for (let c = 0; c < fullCounts[i]; c++) allPool.push(i);
  }

  let topPack = allPool;
  let laterPacks = 0;
  if (totalPacks > 1 && allPool.length === hiddenCounts.guests) {
    const packsFullyDrawn = Math.floor(known.length / libSize);
    const laterCnt = Math.max(0, totalPacks - 1 - packsFullyDrawn);
    let valid = true;
    const tp: number[] = [];
    for (let i = 0; i < libSize; i++) {
      const remTop = fullCounts[i] - laterCnt;
      if (remTop < 0 || remTop > 1) {
        valid = false;
        break;
      }
      if (remTop === 1) tp.push(i);
    }
    if (valid) {
      topPack = tp;
      laterPacks = laterCnt;
    }
  }

  const allowBlind = pickActions.some((a) => a.guestId === "blind");
  const mods = resolveBossModifiers(game, starContext);
  const seed = publicSearchSeed(observation);
  const samples = overrides.partySamples ?? 1024;

  const inLen = 22 + n * 12 + queue.length + topPack.length;
  const inBuf = new Uint8Array(inLen);
  const dv = new DataView(inBuf.buffer);
  inBuf[0] = n;
  inBuf[1] = allowBlind ? 1 : 0;
  inBuf[2] = mods.allyMask;
  inBuf[3] = Math.min(3, openIds.length);
  for (let i = 0; i < Math.min(3, openIds.length); i++) inBuf[4 + i] = openIds[i];
  inBuf[7] = Math.min(255, laterPacks);
  dv.setUint16(8, Math.min(65535, samples), true);
  dv.setUint32(10, seed >>> 0, true);
  dv.setUint32(14, (seed ^ 0x51f15e1d) >>> 0, true);
  dv.setUint16(18, queue.length, true);
  dv.setUint16(20, topPack.length, true);

  let off = 22;
  for (let p = 0; p < n; p++) {
    const pl = players[p];
    const counts = countRecipesByColor(pl.completedRecipes);
    let gScore = 0;
    for (const g of pl.guests) gScore += scoreGuestForPlayer(pl, g, counts);
    dv.setInt32(off, pl.score + gScore, true);
    inBuf[off + 4] = counts.pink;
    inBuf[off + 5] = counts.blue;
    inBuf[off + 6] = counts.yellow;
    inBuf[off + 7] = counts.brown;
    dv.setUint32(off + 8, ownedMasks[p], true);
    off += 12;
  }
  for (let i = 0; i < queue.length; i++) inBuf[off++] = queue[i];
  for (let i = 0; i < topPack.length; i++) inBuf[off++] = topPack[i];

  return runSearch(wasm, wasm.solve_party_wasm, inBuf, 64, 16, odv => {
    const count = odv.getUint32(0, true);
    for (let i = 0; i < count; i++) {
      const choiceIdx = odv.getInt32(4 + i * 12, true);
      if (choiceIdx < 0) {
        const blind = pickActions.find((a) => a.guestId === "blind");
        if (blind) return blind;
      } else if (choiceIdx < openGuests.length) {
        const targetId = openGuests[choiceIdx].instanceId;
        const found = pickActions.find((a) => a.guestId === targetId);
        if (found) return found;
      }
    }
    return pickActions[0];
  });
}
