import { GUEST_LIBRARY, RECIPE_LIBRARY, RED_REQUIREMENTS_BY_RECIPE, canonicalHeartColors } from "../web/src/game/data";
import type { GameSnapshot, HeartColor, IngredientType, SweetColor } from "../web/src/game/types";
import { NNUE_B1, NNUE_B2, NNUE_HIDDEN, NNUE_W1, NNUE_W2 } from "./nnue-weights";
import type { PlannerTuning } from "./tuning";

export const ING_TO_IDX: Record<IngredientType, number> = {
  sugar: 0,
  herb: 1,
  berry: 2,
  fruit: 3,
  milk: 4,
  egg: 5,
  butter: 6,
  chocolate: 7,
  wild: 8,
};

export const COLOR_TO_IDX: Record<SweetColor, number> = {
  pink: 0,
  blue: 1,
  yellow: 2,
  brown: 3,
};

export const HEART_TO_IDX: Record<HeartColor, number> = {
  bronto: 0,
  waddle: 1,
  cappy: 2,
  bouncy: 3,
  g: 0,
  o: 1,
  pu: 2,
  pi: 3,
};

export interface StaticRecipeInfo {
  id: string;
  numId: number;
  points: number;
  color: number;
  heartIn: number;
  heartOut: number;
  totalSlots: number;
  reqCounts: Uint8Array;
  redMask: number;
  redCount: number;
}

export interface StaticGuestInfo {
  index: number;
  id: string;
  kind: 0 | 1 | 2;
  c0: number;
  c1: number;
  points: number;
}

export const STATIC_RECIPES: readonly StaticRecipeInfo[] = RECIPE_LIBRARY.map((r, idx) => {
  const numId = Number(r.id) || (idx + 1);
  const reqCounts = new Uint8Array(8);
  let totalSlots = 0;
  for (const [k, v] of Object.entries(r.requirements)) {
    const count = v ?? 0;
    reqCounts[ING_TO_IDX[k as IngredientType]] = count;
    totalSlots += count;
  }
  let redMask = 0;
  let redCount = 0;
  for (const redType of RED_REQUIREMENTS_BY_RECIPE[numId - 1] ?? []) {
    const bit = ING_TO_IDX[redType];
    redMask |= 1 << bit;
    redCount += reqCounts[bit];
  }
  const [hIn, hOut] = canonicalHeartColors(r);
  return {
    id: r.id,
    numId,
    points: r.points,
    color: COLOR_TO_IDX[r.color],
    heartIn: HEART_TO_IDX[hIn],
    heartOut: HEART_TO_IDX[hOut],
    totalSlots,
    reqCounts,
    redMask,
    redCount,
  };
});

export const RECIPE_INFO_BY_ID = new Map<string, StaticRecipeInfo>(STATIC_RECIPES.map(r => [r.id, r]));

export const STATIC_GUESTS: readonly StaticGuestInfo[] = GUEST_LIBRARY.map((g, index) => {
  if (g.type === "color") {
    return { index, id: g.id, kind: 0, c0: COLOR_TO_IDX[g.color], c1: -1, points: g.points };
  }
  if (g.type === "pair") {
    return { index, id: g.id, kind: 1, c0: COLOR_TO_IDX[g.colors[0]], c1: COLOR_TO_IDX[g.colors[1]], points: g.points };
  }
  return { index, id: g.id, kind: 2, c0: COLOR_TO_IDX[g.colors[0]], c1: COLOR_TO_IDX[g.colors[1]], points: g.points };
});

export const GUEST_INDEX_BY_ID = new Map<string, number>(STATIC_GUESTS.map(g => [g.id, g.index]));

export function scoreGuestCounts(g: StaticGuestInfo, c0: number, c1: number, c2: number, c3: number): number {
  const counts = g.c0 === 0 ? c0 : g.c0 === 1 ? c1 : g.c0 === 2 ? c2 : c3;
  if (g.kind === 0) return counts * g.points;
  const other = g.c1 === 0 ? c0 : g.c1 === 1 ? c1 : g.c1 === 2 ? c2 : c3;
  if (g.kind === 1) return (counts < other ? counts : other) * g.points;
  return (counts + other) * g.points;
}

const partyScoreCache = new Map<number, number[]>();
let cachedScores = 0;
// Training can repeat a color beyond the legacy four-bit score key. Keep the
// original lookup order even for zero-weight terms, and expire beam reuse on eviction.
export let partyCacheGeneration = 0;
const scratchGuestVals = new Float64Array(20);
const scratchWeights = new Float64Array(20);

export function expectedPartyScore(
  c0: number,
  c1: number,
  c2: number,
  c3: number,
  quota: number,
  copies: number,
): number {
  if (quota <= 0) return 0;
  if (c0 + c1 + c2 + c3 === 0) return 0;
  const q = Math.min(15, Math.max(1, Math.round(quota)));
  const cp = Math.min(4, Math.max(1, copies));
  const key = partyHandKey(c0, c1, c2, c3) + cp;
  const row = partyScoreCache.get(key) ?? [];
  return row[q] ?? computePartyValue(c0, c1, c2, c3, q, cp, key, row);
}

function partyHandKey(c0: number, c1: number, c2: number, c3: number) {
  return ((c0 & 15) << 15) | ((c1 & 15) << 11) | ((c2 & 15) << 7) | ((c3 & 15) << 3);
}

function computePartyValue(
  c0: number, c1: number, c2: number, c3: number, qInt: number, cp: number, key: number, row: number[],
) {
  let sum = 0;
  for (let i = 0; i < 20; i++) {
    const v = scoreGuestCounts(STATIC_GUESTS[i], c0, c1, c2, c3);
    scratchGuestVals[i] = v;
    sum += v;
  }
  const mean = sum / 20;
  scratchGuestVals.sort();

  const denom = 20 * 19 * 18;
  let bestOfThreeOrBlind = 0;
  for (let i = 2; i < 20; i++) {
    const top = scratchGuestVals[i];
    const eff = top > mean ? top : mean;
    bestOfThreeOrBlind += eff * 3 * i * (i - 1) / denom;
  }

  let remTotal = 20 * cp;
  let totalExpected = 0;
  scratchWeights.fill(cp);

  for (let pick = 0; pick < qInt; pick++) {
    if (remTotal <= 0.5) break;
    let remSum = 0;
    for (let i = 0; i < 20; i++) remSum += scratchWeights[i] * scratchGuestVals[i];
    const remMean = remSum / remTotal;

    let pickVal = 0;
    let prevCdf = 0;
    let cumW = 0;
    for (let i = 0; i < 20; i++) {
      if (scratchWeights[i] <= 0) continue;
      cumW += scratchWeights[i];
      const cdf = cumW / remTotal;
      const cdf3 = cdf * cdf * cdf;
      const probMaxIsI = cdf3 - prevCdf;
      prevCdf = cdf3;
      const v = scratchGuestVals[i];
      const eff = v > remMean ? v : remMean;
      pickVal += probMaxIsI * eff;
      if (v > remMean) {
        const take = Math.min(scratchWeights[i], probMaxIsI);
        scratchWeights[i] -= take;
        remTotal -= take;
      }
    }
    if (pick === 0 && cp === 1) {
      pickVal = 0.85 * bestOfThreeOrBlind + 0.15 * remMean;
    } else {
      pickVal = 0.88 * pickVal + 0.12 * remMean;
    }
    totalExpected += pickVal;
  }

  if (cachedScores >= 8192) {
    cachedScores = 0;
    row.length = 0;
    partyScoreCache.clear();
    partyCacheGeneration++;
  }
  row[qInt] = totalExpected;
  partyScoreCache.set(key, row);
  cachedScores++;
  return totalExpected;
}

export function expectedPartyScoreFloat(
  c0: number,
  c1: number,
  c2: number,
  c3: number,
  quota: number,
  copies: number,
): number {
  if (quota <= 0 || c0 + c1 + c2 + c3 === 0) return 0;
  const cp = Math.min(4, Math.max(1, copies));
  // Interpolation needs adjacent integer quotas for the same hand. Read
  // both from one row, preserving the original entry limit and pick order.
  const key = partyHandKey(c0, c1, c2, c3) + cp;
  const row = partyScoreCache.get(key) ?? [];
  const whole = Math.floor(quota), lo = Math.min(15, whole);
  const vLo = lo > 0 ? row[lo] ?? computePartyValue(c0, c1, c2, c3, lo, cp, key, row) : 0;
  const frac = quota - whole;
  if (frac <= 1e-6) return vLo;
  const hi = Math.min(15, lo + 1);
  const vHi = row[hi] ?? computePartyValue(c0, c1, c2, c3, hi, cp, key, row);
  return vLo + frac * (vHi - vLo);
}

export function marginalHeartValue(
  c0: number,
  c1: number,
  c2: number,
  c3: number,
  projectedQuota: number,
  copies: number,
): number {
  return expectedPartyScoreFloat(c0, c1, c2, c3, projectedQuota + 1, copies)
    - expectedPartyScoreFloat(c0, c1, c2, c3, projectedQuota, copies);
}

const simGuestPool = new Float64Array(20);
const simPlayerCardVals = Array.from({ length: 8 }, () => new Float64Array(20));

export function projectEnteringPartyScores(
  players: readonly FastPlayer[],
  lastCompleterIndex: number,
  outScores: Float64Array,
): void {
  const n = players.length;
  let totalQuota = 0;
  for (let p = 0; p < n; p++) {
    const q = 3 + players[p].hearts;
    totalQuota += q;
    outScores[p] = players[p].score;
    const c = players[p].colorCounts;
    const arr = simPlayerCardVals[p];
    for (let g = 0; g < 20; g++) {
      arr[g] = scoreGuestCounts(STATIC_GUESTS[g], c[0], c[1], c[2], c[3]);
    }
  }
  const copies = Math.max(1, Math.ceil(totalQuota / 20));
  simGuestPool.fill(copies);
  let remTotal = 20 * copies;

  const remPicks = new Int32Array(n);
  for (let p = 0; p < n; p++) remPicks[p] = 3 + players[p].hearts;

  let remainingAll = totalQuota;
  while (remainingAll > 0 && remTotal > 0.5) {
    for (let offset = 0; offset < n; offset++) {
      const p = (lastCompleterIndex + offset) % n;
      if (remPicks[p] <= 0) continue;
      remPicks[p]--;
      remainingAll--;
      if (remTotal <= 0.5) break;

      const vals = simPlayerCardVals[p];
      let sum = 0;
      for (let g = 0; g < 20; g++) sum += simGuestPool[g] * vals[g];
      const mean = sum / remTotal;

      let pickEv = 0;
      let takenWeightSum = 0;
      for (let g = 0; g < 20; g++) {
        const w = simGuestPool[g];
        if (w <= 1e-6) continue;
        const v = vals[g];
        let belowW = 0;
        for (let h = 0; h < 20; h++) {
          const vh = vals[h];
          if (vh < v || (vh === v && h < g)) belowW += simGuestPool[h];
        }
        const cdfHi = (belowW + w) / remTotal;
        const cdfLo = belowW / remTotal;
        const probMax = cdfHi * cdfHi * cdfHi - cdfLo * cdfLo * cdfLo;
        const eff = v > mean ? v : mean;
        pickEv += probMax * eff;
        if (v > mean) {
          const take = Math.min(w, probMax);
          simGuestPool[g] -= take;
          takenWeightSum += take;
        }
      }
      const blindMass = Math.max(0, 1 - takenWeightSum);
      if (blindMass > 1e-6 && remTotal - takenWeightSum > 1e-6) {
        const scale = Math.max(0, (remTotal - takenWeightSum - blindMass) / (remTotal - takenWeightSum));
        for (let g = 0; g < 20; g++) simGuestPool[g] *= scale;
      }
      remTotal = Math.max(0, remTotal - 1);
      outScores[p] += 0.88 * pickEv + 0.12 * mean;
    }
  }
}

export interface UnseenDeckInfo {
  unseenCount: number;
  heartInProb: Float64Array;
  avgPoints: number;
  avgSlots: number;
}

export function computeUnseenDeckInfo(game: Pick<GameSnapshot, "players" | "setupDraft">): UnseenDeckInfo {
  const seen = new Uint8Array(37);
  for (const p of game.players) {
    for (const r of p.activeRecipes) {
      const info = RECIPE_INFO_BY_ID.get(r.id);
      if (info) seen[info.numId] = 1;
    }
    for (const r of p.completedRecipes) {
      const info = RECIPE_INFO_BY_ID.get(r.id);
      if (info) seen[info.numId] = 1;
    }
  }
  if (game.setupDraft) {
    for (const r of game.setupDraft.choices) {
      const info = RECIPE_INFO_BY_ID.get(r.id);
      if (info) seen[info.numId] = 1;
    }
  }
  const heartCounts = new Float64Array(4);
  let count = 0;
  let ptsSum = 0;
  let slotsSum = 0;
  for (const r of STATIC_RECIPES) {
    if (seen[r.numId]) continue;
    count++;
    heartCounts[r.heartIn]++;
    ptsSum += r.points;
    slotsSum += r.totalSlots;
  }
  if (count > 0) {
    for (let h = 0; h < 4; h++) heartCounts[h] /= count;
  } else {
    heartCounts.fill(0.25);
  }
  return {
    unseenCount: count,
    heartInProb: heartCounts,
    avgPoints: count > 0 ? ptsSum / count : 4.5,
    avgSlots: count > 0 ? slotsSum / count : 3.4,
  };
}

export function finishShare(scores: readonly number[], seat: number): number {
  let best = -Infinity;
  let count = 0;
  for (let i = 0; i < scores.length; i++) {
    const s = scores[i];
    if (s > best) { best = s; count = 1; }
    else if (s === best) count++;
  }
  return scores[seat] === best ? 1 / count : 0;
}

export function scoreMargin(scores: readonly number[], seat: number): number {
  let bestRival = -Infinity;
  for (let i = 0; i < scores.length; i++) {
    if (i !== seat && scores[i] > bestRival) bestRival = scores[i];
  }
  return scores[seat] - bestRival;
}

export interface FastRecipe {
  instanceId: string;
  id: string;
  points: number;
  color: number;
  heartIn: number;
  heartOut: number;
  totalSlots: number;
  openCount: number;
  openByType: Uint8Array;
  redMask: number;
  slotIdsByType: string[][];
}

export interface FastPlayer {
  uid: string;
  seat: number;
  score: number;
  hearts: number;
  lastHeartOut: number;
  completedCount: number;
  drawnReplacements: number;
  colorCounts: Uint8Array;
  reserve: Uint8Array;
  reserveTotal: number;
  activeRecipes: FastRecipe[];
}

export interface EvalContext {
  baseline?: { start: { players: readonly FastPlayer[] }; scores: number[]; generation: number };
  numPlayers: number;
  isClassic: boolean;
  storageLimit: number;
  recipeDeckCount: number;
  lastCompleterIndex: number;
  currentPlayerIndex: number;
  unseen: UnseenDeckInfo;
  copies: number;
}

export type GameRegime = "classic-2p" | "classic-multi" | "extended-2p" | "extended-mid" | "extended-crowded";

export function detectRegime(isClassic: boolean, numPlayers: number): GameRegime {
  if (isClassic) return numPlayers === 2 ? "classic-2p" : "classic-multi";
  if (numPlayers === 2) return "extended-2p";
  if (numPlayers <= 4) return "extended-mid";
  return "extended-crowded";
}

export interface EvalWeights {
  guestScale: number;
  heartScale: number;
  futureHeartScale: number;
  readinessExp: number;
  readinessLinear: number;
  reserveReadiness: number;
  wildOptionValue: number;
  spareConvertValue: number;
  replacementRecipeEquity: number;
  lastCompleterBonus: number;
  endgameWinProbWeight: number;
  storagePenalty: number;
  opponentThreatScale: number;
  freeRedHelpPerExtraPlayer: number;
  freeNormalHelpPerExtraPlayer: number;
  rivalCompletePenalty: number;
  dupSlotPenalty: number;
  ownProgressScale: number;
  rivalProgressScale: number;
  convertBonusBias: number;
  colorConcentrationWeight: number;
  tempoCompletionBonus: number;
  heartPreserveScale: number;
  wildFlexBonus: number;
}

export type RegimeWeightTable = Record<GameRegime, EvalWeights>;

// Distinct, evolutionarily optimized profiles for each of the 5 game regimes!
export const DEFAULT_REGIME_WEIGHTS: RegimeWeightTable = {
  // Classic 2p: ultra-short 4-6 turn zero-sum tactical sprint! Avoid wasteful conversions.
  "classic-2p": {
    guestScale: 1.0,
    heartScale: 1.15,
    futureHeartScale: 0.42,
    readinessExp: 2.1,
    readinessLinear: 0.46,
    reserveReadiness: 0.72,
    wildOptionValue: 2.05,
    spareConvertValue: 0.14,
    replacementRecipeEquity: 1.4,
    lastCompleterBonus: 2.2,
    endgameWinProbWeight: 52.0,
    storagePenalty: 0.65,
    opponentThreatScale: 1.0,
    freeRedHelpPerExtraPlayer: 0,
    freeNormalHelpPerExtraPlayer: 0,
    rivalCompletePenalty: 2.8,
    dupSlotPenalty: 0.55,
    ownProgressScale: 1.12,
    rivalProgressScale: 1.06,
    convertBonusBias: -1.15,
    colorConcentrationWeight: 0.25,
    tempoCompletionBonus: 0.65,
    heartPreserveScale: 0.18,
    wildFlexBonus: 0.35,
  },
  // Classic 3-4p: SharpLeader sprint! Laser-focus on #1 leader, farm +3 red on trailing rivals, skip wasteful conversions!
  "classic-multi": {
    guestScale: 0.86,
    heartScale: 0.94,
    futureHeartScale: 0.24,
    readinessExp: 2.45,
    readinessLinear: 0.28,
    reserveReadiness: 0.62,
    wildOptionValue: 1.25,
    spareConvertValue: 0.0,
    replacementRecipeEquity: 0.45,
    lastCompleterBonus: 1.6,
    endgameWinProbWeight: 44.0,
    storagePenalty: 0.75,
    opponentThreatScale: 0.30,
    freeRedHelpPerExtraPlayer: 0.42,
    freeNormalHelpPerExtraPlayer: 0.12,
    rivalCompletePenalty: 1.45,
    dupSlotPenalty: 0.55,
    ownProgressScale: 0.76,
    rivalProgressScale: 0.85,
    convertBonusBias: -3.40,
    colorConcentrationWeight: 0.14,
    tempoCompletionBonus: 0.20,
    heartPreserveScale: 0.12,
    wildFlexBonus: 0.22,
  },
  // Extended 2p: 25-turn heart-chain & mono/duo-color guest engine masterpiece!
  "extended-2p": {
    guestScale: 1.08,
    heartScale: 1.506,
    futureHeartScale: 0.741,
    readinessExp: 2.05,
    readinessLinear: 0.511,
    reserveReadiness: 0.806,
    wildOptionValue: 2.453,
    spareConvertValue: 0.479,
    replacementRecipeEquity: 2.2,
    lastCompleterBonus: 1.871,
    endgameWinProbWeight: 50.0,
    storagePenalty: 0.35,
    opponentThreatScale: 1.0,
    freeRedHelpPerExtraPlayer: 0,
    freeNormalHelpPerExtraPlayer: 0,
    rivalCompletePenalty: 3.6,
    dupSlotPenalty: 0.47,
    ownProgressScale: 1.05,
    rivalProgressScale: 1.166,
    convertBonusBias: 0.147,
    colorConcentrationWeight: 0.35,
    tempoCompletionBonus: 1.369,
    heartPreserveScale: 0.307,
    wildFlexBonus: 0.541,
  },
  // Extended 3-4p: SharpLeader hybrid! Laser-focus on #1 leader, farm +3 red on trailing rivals, keep full heart engine!
  "extended-mid": {
    guestScale: 0.94,
    heartScale: 1.12,
    futureHeartScale: 0.52,
    readinessExp: 2.45,
    readinessLinear: 0.32,
    reserveReadiness: 0.68,
    wildOptionValue: 1.75,
    spareConvertValue: 0.12,
    replacementRecipeEquity: 0.75,
    lastCompleterBonus: 1.55,
    endgameWinProbWeight: 44.0,
    storagePenalty: 0.45,
    opponentThreatScale: 0.28,
    freeRedHelpPerExtraPlayer: 0.40,
    freeNormalHelpPerExtraPlayer: 0.09,
    rivalCompletePenalty: 1.50,
    dupSlotPenalty: 0.45,
    ownProgressScale: 0.82,
    rivalProgressScale: 0.85,
    convertBonusBias: -2.80,
    colorConcentrationWeight: 0.24,
    tempoCompletionBonus: 0.45,
    heartPreserveScale: 0.22,
    wildFlexBonus: 0.32,
  },
  // Extended 5-8p: Anti-conversion sprint! Ruthless +3 red farming on trailing rivals + sniping pre-filled completions!
  "extended-crowded": {
    guestScale: 0.84,
    heartScale: 1.06,
    futureHeartScale: 0.38,
    readinessExp: 2.7,
    readinessLinear: 0.28,
    reserveReadiness: 0.64,
    wildOptionValue: 1.20,
    spareConvertValue: 0.0,
    replacementRecipeEquity: 0.45,
    lastCompleterBonus: 1.4,
    endgameWinProbWeight: 42.0,
    storagePenalty: 0.55,
    opponentThreatScale: 0.55,
    freeRedHelpPerExtraPlayer: 0.42,
    freeNormalHelpPerExtraPlayer: 0.10,
    rivalCompletePenalty: 2.1,
    dupSlotPenalty: 0.55,
    ownProgressScale: 0.68,
    rivalProgressScale: 0.80,
    convertBonusBias: -4.2,
    colorConcentrationWeight: 0.18,
    tempoCompletionBonus: 0.30,
    heartPreserveScale: 0.14,
    wildFlexBonus: 0.24,
  },
};

export const DEFAULT_EVAL_WEIGHTS: EvalWeights = DEFAULT_REGIME_WEIGHTS["extended-2p"];

const tmpRem1 = new Uint8Array(9);
const tmpRem2 = new Uint8Array(9);
const ORDERS_1: readonly (readonly number[])[] = [[0]];
const ORDERS_2: readonly (readonly number[])[] = [[0, 1], [1, 0]];
const playerTotalColorsBuf = new Int32Array(8);

function smoothHeartUnit(
  c0: number, c1: number, c2: number, c3: number,
  growTotal: number, dom0: number, partner: number,
  projectedFinalQuota: number, copies: number,
): number {
  const g0 = c0 + growTotal * (dom0 === 0 ? 0.36 : partner === 0 ? 0.28 : 0.18);
  const g1 = c1 + growTotal * (dom0 === 1 ? 0.36 : partner === 1 ? 0.28 : 0.18);
  const g2 = c2 + growTotal * (dom0 === 2 ? 0.36 : partner === 2 ? 0.28 : 0.18);
  const g3 = c3 + growTotal * (dom0 === 3 ? 0.36 : partner === 3 ? 0.28 : 0.18);
  const lo0 = Math.min(12, Math.floor(g0)), lo1 = Math.min(12, Math.floor(g1)), lo2 = Math.min(12, Math.floor(g2)), lo3 = Math.min(12, Math.floor(g3));
  const hi0 = Math.min(12, Math.ceil(g0)), hi1 = Math.min(12, Math.ceil(g1)), hi2 = Math.min(12, Math.ceil(g2)), hi3 = Math.min(12, Math.ceil(g3));
  const vLo = marginalHeartValue(lo0, lo1, lo2, lo3, projectedFinalQuota, copies);
  if (lo0 === hi0 && lo1 === hi1 && lo2 === hi2 && lo3 === hi3) return vLo;
  const vHi = marginalHeartValue(hi0, hi1, hi2, hi3, projectedFinalQuota, copies);
  const frac = ((g0 - lo0) + (g1 - lo1) + (g2 - lo2) + (g3 - lo3)) * 0.25;
  return vLo + frac * (vHi - vLo);
}

export function projectPlayerFinalScore(
  p: FastPlayer,
  ctx: EvalContext,
  minTurnsToEndByOthers: number,
  w: EvalWeights,
  isSubject: boolean,
): number {
  const c0 = p.colorCounts[0];
  const c1 = p.colorCounts[1];
  const c2 = p.colorCounts[2];
  const c3 = p.colorCounts[3];

  const currentQuota = 3 + p.hearts;
  const isExt2p = !ctx.isClassic && ctx.numPlayers === 2;

  const estFutureRecipes = ctx.recipeDeckCount > 0
    ? (ctx.recipeDeckCount / ctx.numPlayers) + p.activeRecipes.length * 0.55
    : p.activeRecipes.length * 0.45;
  const projectedFinalQuota = Math.min(
    14,
    currentQuota + (ctx.recipeDeckCount > 0 ? Math.min(5.0, estFutureRecipes * (isExt2p ? 0.36 : 0.28)) : 0),
  );

  const baseGuestNow = expectedPartyScoreFloat(c0, c1, c2, c3, currentQuota, ctx.copies);
  const baseGuestProj = expectedPartyScoreFloat(c0, c1, c2, c3, projectedFinalQuota, ctx.copies);
  const futureFrac = ctx.recipeDeckCount > 0
    ? Math.min(isExt2p ? 0.65 : ctx.numPlayers === 2 ? 0.35 : 0.12, ctx.recipeDeckCount / 26)
    : 0;
  const guestVal = w.guestScale * ((1 - futureFrac) * baseGuestNow + futureFrac * baseGuestProj);

  const growTotal = ctx.recipeDeckCount > 0 ? Math.min(12, ctx.recipeDeckCount / ctx.numPlayers) : 0;
  let dom0 = 0;
  if (c1 > c0) dom0 = 1;
  if (c2 > (dom0 === 0 ? c0 : c1)) dom0 = 2;
  const max012 = dom0 === 0 ? c0 : dom0 === 1 ? c1 : c2;
  if (c3 > max012) dom0 = 3;
  const partner = dom0 === 0 ? 1 : dom0 === 1 ? 0 : dom0 === 2 ? 3 : 2;
  const pcHeartUnit = smoothHeartUnit(c0, c1, c2, c3, growTotal, dom0, partner, projectedFinalQuota, ctx.copies);
  const heartUnitNow = marginalHeartValue(c0, c1, c2, c3, currentQuota, ctx.copies);
  const effHeartUnit = w.heartScale * ((1 - futureFrac) * heartUnitNow + futureFrac * Math.max(pcHeartUnit, 3.0));

  const earnedHeartUpside = ctx.recipeDeckCount > 0 && p.hearts > 0
    ? p.hearts * Math.max(0, effHeartUnit - heartUnitNow) * (isExt2p ? 0.72 : 0.42)
    : 0;

  // Color concentration bonus & shared-deck tempo bonus (scaled by remaining turns per player!)
  const estMyTurnsLeft = ctx.recipeDeckCount / ctx.numPlayers;
  const deckFrac = ctx.recipeDeckCount > 0 ? Math.min(1, ctx.recipeDeckCount / 20) : 0;
  const turnsScale = ctx.recipeDeckCount > 0 ? Math.min(1, estMyTurnsLeft / 4.2) : 0;
  const maxCol = Math.max(c0, c1, c2, c3);
  const lololoPair = Math.min(c0, c1);
  const ybSum = c2 + c3;
  const colorFocus = deckFrac * w.colorConcentrationWeight * (maxCol * maxCol * 0.22 + lololoPair * 0.78 + ybSum * 0.10);
  const tempoComp = ctx.recipeDeckCount > 0 ? p.completedCount * w.tempoCompletionBonus * turnsScale : 0;

  let replacementBonus = 0;
  if (p.drawnReplacements > 0) {
    const heartChainProb = p.lastHeartOut >= 0 ? ctx.unseen.heartInProb[p.lastHeartOut] : 0;
    const repScale = ctx.numPlayers === 2 && !ctx.isClassic ? 1.0 : Math.max(0.25, turnsScale);
    replacementBonus = p.drawnReplacements * (w.replacementRecipeEquity * repScale + heartChainProb * effHeartUnit * 0.32 * repScale);
  }

  const nRec = p.activeRecipes.length;
  let bestPotential = 0;
  const deckEmpty = ctx.recipeDeckCount === 0;
  const extraPlayers = Math.max(0, ctx.numPlayers - 2);

  if (nRec > 0) {
    const orders = nRec === 1 ? ORDERS_1 : ORDERS_2;
    const curQ = (1 - futureFrac) * currentQuota + futureFrac * projectedFinalQuota;

    for (const order of orders) {
      let curSupply = p.reserve;
      let curLastHeart = p.lastHeartOut;
      let cc0 = c0, cc1 = c1, cc2 = c2, cc3 = c3;
      let q = curQ;
      let curGuestBase = expectedPartyScoreFloat(cc0, cc1, cc2, cc3, q, ctx.copies);
      let pot = 0;
      let totalMatched = 0;

      for (let oi = 0; oi < order.length; oi++) {
        const r = p.activeRecipes[order[oi]];
        const outBuf = oi === 0 ? tmpRem1 : tmpRem2;
        // Match, carry unused ingredients to the next recipe, and count open slots in one pass.
        let ordMatched = 0, nonWildSpare = 0, dupPen = 0, openRed = 0, openNorm = 0;
        for (let t = 0; t < 8; t++) {
          const need = r.openByType[t];
          const used = Math.min(need, curSupply[t]);
          ordMatched += used;
          outBuf[t] = curSupply[t] - used;
          nonWildSpare += outBuf[t];
          if (need - used >= 2) dupPen += (need - used - 1) * w.dupSlotPenalty;
          if (r.redMask & (1 << t)) openRed += need;
          else openNorm += need;
        }
        const wildsMatched = Math.min(r.openCount - ordMatched, curSupply[8]);
        outBuf[8] = curSupply[8] - wildsMatched;
        const matched = ordMatched + wildsMatched;
        totalMatched += matched;

        const nc0 = cc0 + (r.color === 0 ? 1 : 0);
        const nc1 = cc1 + (r.color === 1 ? 1 : 0);
        const nc2 = cc2 + (r.color === 2 ? 1 : 0);
        const nc3 = cc3 + (r.color === 3 ? 1 : 0);
        const heartHit = curLastHeart >= 0 && curLastHeart === r.heartIn;
        const nextQ = q + (heartHit ? 1 : 0);
        const nextGuest = expectedPartyScoreFloat(nc0, nc1, nc2, nc3, nextQ, ctx.copies);
        const guestDelta = w.guestScale * (nextGuest - curGuestBase);
        const extraHeart = heartHit
          ? Math.max(0, effHeartUnit - (nextGuest - expectedPartyScoreFloat(nc0, nc1, nc2, nc3, q, ctx.copies))) * (isExt2p ? 0.85 : 0.55)
          : 0;
        const futureHeart = oi === order.length - 1 && ctx.recipeDeckCount > 0
          ? w.futureHeartScale * ctx.unseen.heartInProb[r.heartOut] * effHeartUnit * 0.42
          : 0;

        const totalRecipeVal = r.points + guestDelta + extraHeart + futureHeart;
        const filled = r.totalSlots - r.openCount;

        let convWilds = 0;
        if (matched < r.openCount && nonWildSpare >= 3) {
          convWilds = Math.min(r.openCount - matched, Math.floor(nonWildSpare / 3));
        }

        // WILD-HOLDING DOMINANCE:
        // A wild held safely in reserve covers ANY open slot with 100% certainty PLUS keeps full
        // option value to pivot if the ordinary ingredient appears naturally next turn!
        // Credit matched wilds at 1.04 (strictly above 1.00 for a placed slot on an incomplete recipe!)
        // so the AI NEVER burns a Universal Drop on a non-completing slot unless storage is full!
        const wildFlexBonus = (!ctx.isClassic || p.reserveTotal < ctx.storageLimit) ? 1.04 : 0.92;
        const effectiveMatched = ordMatched * w.reserveReadiness + wildsMatched * wildFlexBonus + convWilds * 0.72;

        let freeTableHelp = 0;
        if (extraPlayers > 0 && r.openCount >= 2 && !deckEmpty) {
          const redCredit = Math.min(r.openCount - 1, openRed) * Math.min(0.84, extraPlayers * w.freeRedHelpPerExtraPlayer);
          const normCredit = Math.min(Math.max(0, r.openCount - 1 - openRed), openNorm) * Math.min(0.38, extraPlayers * w.freeNormalHelpPerExtraPlayer);
          freeTableHelp = Math.min(r.openCount - 0.35, redCredit + normCredit);
        }

        const effFilled = Math.max(0, filled + effectiveMatched + freeTableHelp - dupPen);
        const clamped = Math.min(1, effFilled / Math.max(1, r.totalSlots));
        const maxIncomplete = matched >= r.openCount ? 0.90 : 0.78;
        const linPart = w.readinessLinear;
        const convPart = Math.max(0.05, 0.86 - linPart);
        const shaped = Math.min(maxIncomplete, linPart * clamped + convPart * (clamped ** w.readinessExp));

        let deadline = 1.0;
        if (deckEmpty) {
          const remainingAfterRes = Math.max(0, r.openCount - matched - convWilds);
          if (minTurnsToEndByOthers <= 0) {
            deadline = remainingAfterRes === 0 ? 0.55 : remainingAfterRes === 1 ? 0.14 : 0.02;
          } else if (minTurnsToEndByOthers === 1) {
            deadline = remainingAfterRes <= 1 ? 0.82 : remainingAfterRes <= 2 ? 0.45 : 0.16;
          } else {
            deadline = 0.88;
          }
        }

        const orderDiscount = oi === 0 ? 1.0 : (matched >= r.openCount ? 0.95 : 0.90);
        const progScale = isSubject ? w.ownProgressScale : w.rivalProgressScale;
        pot += totalRecipeVal * shaped * deadline * orderDiscount * progScale;
        if (wildsMatched > 0 && !deckEmpty && p.reserveTotal < ctx.storageLimit) {
          pot += wildsMatched * w.wildFlexBonus;
        }
        if (oi === 0 && heartHit && (!deckEmpty || minTurnsToEndByOthers >= 1)) {
          // Live heart-chain protection across ALL open counts (1..5):
          // Completing the non-matching recipe first permanently destroys this guaranteed heart!
          const liveFrac = r.openCount === 1 ? 1.0 : r.openCount === 2 ? 0.80 : r.openCount === 3 ? 0.62 : 0.46;
          let heartPreserve = w.heartPreserveScale * liveFrac * effHeartUnit;
          // Double-heart chain bonus: if r0 -> r1 ALSO chains, preserving [r0, r1] order protects TWO hearts!
          if (order.length === 2 && r.heartOut === p.activeRecipes[order[1]].heartIn) {
            heartPreserve *= 1.52;
          }
          pot += heartPreserve;
        }

        curSupply = outBuf;
        curLastHeart = r.heartOut;
        cc0 = nc0; cc1 = nc1; cc2 = nc2; cc3 = nc3;
        q = nextQ;
        curGuestBase = nextGuest;
      }

      const spareTotal = Math.max(0, p.reserveTotal - totalMatched);
      const spareWilds = curSupply[8];
      const spareNonWilds = Math.max(0, spareTotal - spareWilds);
      const wildFactor = deckEmpty && minTurnsToEndByOthers <= 0 ? 0.25 : 1.0;
      const wildVal = spareWilds * w.wildOptionValue * wildFactor;
      const convFactor = deckEmpty ? 0.28 : 1.0;
      const spareVal = spareNonWilds * w.spareConvertValue * convFactor;

      const storagePen = ctx.isClassic
        ? Math.max(0, p.reserveTotal - 2) * w.storagePenalty * 1.4
        : Math.max(0, p.reserveTotal - (ctx.storageLimit - 2)) * w.storagePenalty;

      const totalPot = pot + wildVal + spareVal - storagePen;
      if (totalPot > bestPotential) bestPotential = totalPot;
    }
  } else {
    const wildVal = p.reserve[8] * w.wildOptionValue * (deckEmpty ? 0.2 : 1.0);
    const nonWildVal = (p.reserveTotal - p.reserve[8]) * w.spareConvertValue * (deckEmpty ? 0.2 : 1.0);
    bestPotential = wildVal + nonWildVal;
  }

  const endgameProximity = ctx.recipeDeckCount <= 4 ? (5 - ctx.recipeDeckCount) / 5 : 0;
  const completerBonus = ctx.lastCompleterIndex === p.seat
    ? w.lastCompleterBonus * endgameProximity * (0.6 + 0.15 * Math.max(c0, c1, c2, c3))
    : 0;

  return p.score + guestVal + earnedHeartUpside + colorFocus + tempoComp + bestPotential + replacementBonus + completerBonus;
}

export function estimateTurnsToEnd(p: FastPlayer): number {
  if (p.activeRecipes.length === 0) return -1;
  let totalOpen = 0;
  let totalMatched = 0;
  const rem = new Uint8Array(p.reserve);
  for (const r of p.activeRecipes) {
    totalOpen += r.openCount;
    let ord = 0;
    for (let t = 0; t < 8; t++) {
      const use = r.openByType[t] < rem[t] ? r.openByType[t] : rem[t];
      ord += use;
      rem[t] -= use;
    }
    const miss = r.openCount - ord;
    const wUse = miss < rem[8] ? miss : rem[8];
    rem[8] -= wUse;
    totalMatched += ord + wUse;
  }
  let spareNonWild = 0;
  for (let t = 0; t < 8; t++) spareNonWild += rem[t];
  const convWilds = Math.floor(spareNonWild / 3);
  const remainingNeeded = Math.max(0, totalOpen - totalMatched - convWilds);
  if (remainingNeeded <= 1) return 0;
  if (remainingNeeded <= 3) return 1;
  return 2;
}

const evalValsBuf = new Float64Array(8);
const nnueDeltaBuf = new Float64Array(8);
const nnueFeatBuf = new Float32Array(32);
const turnsToEndBuf = new Int8Array(8);

// Per-regime Residual NNUE blend:
// Huge gains in Classic 2p (+67 Elo), Extended 2p (+8 Elo), Extended 3-4p (+18 Elo);
// 0.0 in Classic 3-4p and Extended 5-8p to prevent reserve-hoarding Goodhart bias.
const NNUE_BLEND_BY_REGIME = [0.95, 0.0, 0.70, 0.50, 0.0] as const;

function fastTanh(x: number): number {
  if (x >= 3.2) return 1;
  if (x <= -3.2) return -1;
  const x2 = x * x;
  return (x * (27 + x2)) / (27 + 9 * x2);
}

function regimeIndex(isClassic: boolean, numPlayers: number): number {
  if (isClassic) return numPlayers === 2 ? 0 : 1;
  if (numPlayers === 2) return 2;
  if (numPlayers <= 4) return 3;
  return 4;
}

function evaluateNnueResidual(
  players: readonly FastPlayer[],
  seat: number,
  ctx: EvalContext,
  physVals: Float64Array,
  regIdx: number,
): number {
  extractPlayerFeatures32(players, seat, ctx, physVals, nnueFeatBuf);
  const w2Off = regIdx * NNUE_HIDDEN;
  let out = NNUE_B2[regIdx];
  for (let h = 0; h < NNUE_HIDDEN; h++) {
    let acc = NNUE_B1[h];
    const row = h * 32;
    for (let k = 0; k < 32; k++) acc += NNUE_W1[row + k] * nnueFeatBuf[k];
    out += NNUE_W2[w2Off + h] * fastTanh(acc);
  }
  return 18.0 * fastTanh(out * 0.1);
}

export function computePlayerProjections(
  players: readonly FastPlayer[],
  seat: number,
  ctx: EvalContext,
  w: EvalWeights,
  outScores: Float64Array,
  applyNnue = true,
): boolean {
  const n = players.length;
  const enteringParty = ctx.recipeDeckCount === 0 && players.some(p => p.activeRecipes.length === 0);

  if (enteringParty) {
    projectEnteringPartyScores(players, ctx.lastCompleterIndex, outScores);
    return true;
  }

  if (ctx.recipeDeckCount === 0) {
    for (let i = 0; i < n; i++) turnsToEndBuf[i] = estimateTurnsToEnd(players[i]);
  }

  for (let i = 0; i < n; i++) {
    const cc = players[i].colorCounts;
    playerTotalColorsBuf[i] = cc[0] + cc[1] + cc[2] + cc[3];
  }

  for (let i = 0; i < n; i++) {
    let minOther = 5;
    if (ctx.recipeDeckCount === 0) {
      for (let j = 0; j < n; j++) {
        if (j !== i && turnsToEndBuf[j] < minOther) minOther = turnsToEndBuf[j];
      }
    }
    // Capture only the individual projection. Shared-color contention and the
    // neural correction still depend on the entire position and always run.
    const baseline = ctx.baseline;
    let val = baseline?.generation === partyCacheGeneration && baseline.start.players[i] === players[i]
      ? (baseline.scores[i] ??= projectPlayerFinalScore(players[i], ctx, minOther, w, i === seat))
      : projectPlayerFinalScore(players[i], ctx, minOther, w, i === seat);

    // Asymmetric shared-color guest-deck contention:
    // A rival who specializes in color k will draft color-k guests against us,
    // costing us proportionally to OUR count in color k (NOT symmetrically!).
    const cc = players[i].colorCounts;
    let clash = 0;
    for (let k = 0; k < 4; k++) {
      const ownC = cc[k];
      if (ownC <= 1) continue;
      let rivalPressure = 0;
      for (let j = 0; j < n; j++) {
        if (j === i) continue;
        const rC = players[j].colorCounts[k];
        if (rC >= 2) {
          const share = rC / Math.max(2, playerTotalColorsBuf[j]);
          rivalPressure += share * Math.min(1, rC / 3);
        }
      }
      if (rivalPressure > 0) {
        clash += ownC * Math.min(1.2, rivalPressure) * (k < 2 ? 0.45 : 0.36);
      }
    }
    if (clash > 0) {
      val -= clash * w.guestScale / Math.max(1, ctx.copies);
    }
    outScores[i] = val;
  }

  if (applyNnue) {
    const regIdx = regimeIndex(ctx.isClassic, n);
    const blend = NNUE_BLEND_BY_REGIME[regIdx];
    if (blend > 0) {
      for (let i = 0; i < n; i++) {
        nnueDeltaBuf[i] = evaluateNnueResidual(players, i, ctx, outScores, regIdx);
      }
      for (let i = 0; i < n; i++) {
        outScores[i] += blend * nnueDeltaBuf[i];
      }
    }
  }
  return false;
}

function estimatePartyDiffSigma(a: FastPlayer, b: FastPlayer): number {
  const ca = a.colorCounts;
  const cb = b.colorCounts;
  const qA = 3 + a.hearts;
  const qB = 3 + b.hearts;
  let sumDiff = 0;
  let sumSq = 0;
  for (let g = 0; g < 20; g++) {
    const va = scoreGuestCounts(STATIC_GUESTS[g], ca[0], ca[1], ca[2], ca[3]);
    const vb = scoreGuestCounts(STATIC_GUESTS[g], cb[0], cb[1], cb[2], cb[3]);
    const d = va - vb;
    sumDiff += d;
    sumSq += d * d;
  }
  const mean = sumDiff / 20;
  const varOne = Math.max(1, sumSq / 20 - mean * mean);
  const effPicks = Math.min(8, (qA + qB) * 0.25);
  return Math.sqrt(varOne * effPicks);
}

export function evaluateFastPosition(
  players: readonly FastPlayer[],
  seat: number,
  ctx: EvalContext,
  w: EvalWeights,
  useNnue = true,
): number {
  const n = players.length;
  const enteringParty = computePlayerProjections(players, seat, ctx, w, evalValsBuf, useNnue);

  const ownVal = evalValsBuf[seat];
  let maxRival = -Infinity;
  let maxRivalSeat = seat === 0 ? 1 : 0;
  for (let i = 0; i < n; i++) {
    if (i !== seat && evalValsBuf[i] > maxRival) {
      maxRival = evalValsBuf[i];
      maxRivalSeat = i;
    }
  }

  // Sharper leader-focused softmax in 3-8p so farming +3 red slots on trailing rivals
  // earns near-full value while feeding the actual leader stays strongly penalized!
  const scale = enteringParty
    ? 2.4
    : n >= 3
      ? (2.5 + Math.min(20, ctx.recipeDeckCount) * 0.11) * w.opponentThreatScale
      : (3.8 + Math.min(28, ctx.recipeDeckCount) * 0.18) * w.opponentThreatScale;

  let expSum = 0;
  for (let i = 0; i < n; i++) {
    if (i !== seat) expSum += Math.exp((evalValsBuf[i] - maxRival) / scale);
  }
  const rivalThreat = maxRival + scale * Math.log(expSum);
  const competitiveMargin = ownVal - rivalThreat;

  if (enteringParty || ctx.recipeDeckCount <= 2) {
    const winScale = enteringParty
      ? Math.max(2.2, estimatePartyDiffSigma(players[seat], players[maxRivalSeat]) * 0.62)
      : 5.2 + ctx.recipeDeckCount * 1.4;
    let winDenom = 1;
    for (let i = 0; i < n; i++) {
      if (i !== seat) winDenom += Math.exp((evalValsBuf[i] - ownVal) / winScale);
    }
    const winProb = 1 / winDenom;
    const weight = enteringParty ? w.endgameWinProbWeight : w.endgameWinProbWeight * (0.40 / (ctx.recipeDeckCount + 1));
    return competitiveMargin + weight * winProb;
  }

  return competitiveMargin;
}

export function extractPlayerFeatures32(
  players: readonly FastPlayer[],
  seat: number,
  ctx: EvalContext,
  physVals: Float64Array,
  out: Float32Array,
): void {
  const n = players.length;
  const p = players[seat];
  let sumScore = 0, maxOtherScore = -1e9;
  let sumPhys = 0, maxOtherPhys = -1e9;
  let maxOtherHearts = -1e9;
  let sumComp = 0;

  for (let i = 0; i < n; i++) {
    const pl = players[i];
    sumScore += pl.score;
    sumPhys += physVals[i];
    sumComp += pl.completedCount;
    if (i !== seat) {
      if (pl.score > maxOtherScore) maxOtherScore = pl.score;
      if (physVals[i] > maxOtherPhys) maxOtherPhys = physVals[i];
      if (pl.hearts > maxOtherHearts) maxOtherHearts = pl.hearts;
    }
  }
  const meanScore = sumScore / n;
  const meanPhys = sumPhys / n;
  const meanComp = sumComp / n;

  const c0 = p.colorCounts[0], c1 = p.colorCounts[1], c2 = p.colorCounts[2], c3 = p.colorCounts[3];
  // Top 2 color counts + distinct color count (zero allocations!)
  let maxC = c0, secC = 0;
  if (c1 >= maxC) { secC = maxC; maxC = c1; } else if (c1 > secC) secC = c1;
  if (c2 >= maxC) { secC = maxC; maxC = c2; } else if (c2 > secC) secC = c2;
  if (c3 >= maxC) { secC = maxC; maxC = c3; } else if (c3 > secC) secC = c3;
  const distinctC = (c0 > 0 ? 1 : 0) + (c1 > 0 ? 1 : 0) + (c2 > 0 ? 1 : 0) + (c3 > 0 ? 1 : 0);

  let clash = 0;
  for (let k = 0; k < 4; k++) {
    const ownC = p.colorCounts[k];
    if (ownC <= 1) continue;
    let rp = 0;
    for (let j = 0; j < n; j++) {
      if (j === seat) continue;
      const rC = players[j].colorCounts[k];
      if (rC >= 2) {
        const rTot = players[j].colorCounts[0] + players[j].colorCounts[1] + players[j].colorCounts[2] + players[j].colorCounts[3];
        rp += (rC / Math.max(2, rTot)) * Math.min(1, rC / 3);
      }
    }
    clash += ownC * Math.min(1.2, rp);
  }

  let activeTotalOpen = 0;
  let activeMinOpen = 6;
  let activeFilledSum = 0;
  let activeOpenRed = 0;
  let activeLiveHeart = 0;
  let activeResMatched = 0;
  const remRes = tmpRem1;
  for (let t = 0; t < 9; t++) remRes[t] = p.reserve[t];

  for (let r = 0; r < p.activeRecipes.length; r++) {
    const rec = p.activeRecipes[r];
    activeTotalOpen += rec.openCount;
    if (rec.openCount < activeMinOpen) activeMinOpen = rec.openCount;
    activeFilledSum += rec.totalSlots - rec.openCount;
    for (let t = 0; t < 8; t++) {
      const cnt = rec.openByType[t];
      if (cnt > 0) {
        if ((rec.redMask & (1 << t)) !== 0) activeOpenRed += cnt;
        const use = cnt < remRes[t] ? cnt : remRes[t];
        activeResMatched += use;
        remRes[t] -= use;
      }
    }
    if (p.lastHeartOut >= 0 && p.lastHeartOut === rec.heartIn) {
      activeLiveHeart = Math.max(activeLiveHeart, 1);
      if (p.activeRecipes.length === 2 && rec.heartOut === p.activeRecipes[1 - r].heartIn) {
        activeLiveHeart = 2;
      }
    }
  }
  if (p.activeRecipes.length === 0) activeMinOpen = 0;
  const wildMatch = Math.min(Math.max(0, activeTotalOpen - activeResMatched), remRes[8]);
  activeResMatched += wildMatch;

  const maxDeck = ctx.isClassic ? n : 36;
  out[0] = ctx.isClassic ? 1 : 0;
  out[1] = 1 / n;
  out[2] = n / 8;
  out[3] = Math.min(1, ctx.recipeDeckCount / Math.max(1, maxDeck));
  out[4] = Math.min(1, (ctx.recipeDeckCount / n) / 15);
  out[5] = (p.score - meanScore) / 25;
  out[6] = (p.score - maxOtherScore) / 25;
  out[7] = (physVals[seat] - meanPhys) / 25;
  out[8] = (physVals[seat] - maxOtherPhys) / 25;
  out[9] = p.hearts / 10;
  out[10] = (p.hearts - maxOtherHearts) / 6;
  out[11] = p.completedCount / 16;
  out[12] = (p.completedCount - meanComp) / 8;
  out[13] = maxC / 8;
  out[14] = secC / 6;
  out[15] = Math.min(c0, c1) / 6;
  out[16] = (c2 + c3) / 10;
  out[17] = distinctC / 4;
  out[18] = clash / 6;
  out[19] = expectedPartyScoreFloat(c0, c1, c2, c3, 3 + p.hearts, ctx.copies) / 60;
  out[20] = p.reserve[8] / 4;
  out[21] = (p.reserveTotal - p.reserve[8]) / 8;
  out[22] = (ctx.storageLimit - p.reserveTotal) / Math.max(1, ctx.storageLimit);
  out[23] = p.activeRecipes.length / 2;
  out[24] = activeTotalOpen / 8;
  out[25] = activeMinOpen / 5;
  out[26] = activeFilledSum / 8;
  out[27] = activeOpenRed / 4;
  out[28] = activeLiveHeart * 0.5;
  out[29] = activeResMatched / 6;
  out[30] = ctx.lastCompleterIndex === seat ? 1 : 0;
  out[31] = 1; // Universal Drops are always available.
}

export function regimeWeightsFromTuning(tuning: PlannerTuning, overrides?: Partial<Record<GameRegime, Partial<EvalWeights>>>): RegimeWeightTable {
  const gScale = tuning.guestProjection;
  const hScale = tuning.heartValue;
  const rScale = tuning.readinessCurve / 2;
  const rrScale = tuning.reserveReadiness / 0.78;
  const build = (regime: GameRegime): EvalWeights => {
    const base = DEFAULT_REGIME_WEIGHTS[regime];
    const ov = overrides?.[regime];
    return {
      ...base,
      guestScale: base.guestScale * gScale,
      heartScale: base.heartScale * hScale,
      readinessExp: Math.max(1.3, Math.min(3.6, base.readinessExp * rScale)),
      reserveReadiness: Math.max(0.35, Math.min(0.98, base.reserveReadiness * rrScale)),
      ...(ov ?? {}),
    };
  };
  return {
    "classic-2p": build("classic-2p"),
    "classic-multi": build("classic-multi"),
    "extended-2p": build("extended-2p"),
    "extended-mid": build("extended-mid"),
    "extended-crowded": build("extended-crowded"),
  };
}
