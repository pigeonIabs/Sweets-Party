import { generateLegalActionCandidates } from "../web/src/game/legalActions";
import { storageLimitForGame } from "../web/src/game/logic";
import type { GameAction, GameSnapshot } from "../web/src/game/types";
import type { PublicObservation } from "../champion-source/policy/fixed/public-game";
import {
  COLOR_TO_IDX,
  DEFAULT_EVAL_WEIGHTS,
  HEART_TO_IDX,
  ING_TO_IDX,
  RECIPE_INFO_BY_ID,
  STATIC_RECIPES,
  computePlayerProjections,
  computeUnseenDeckInfo,
  detectRegime,
  evaluateFastPosition,
  partyCacheGeneration,
  type EvalContext,
  type EvalWeights,
  type FastPlayer,
  type FastRecipe,
  type RegimeWeightTable,
  type StaticRecipeInfo,
  type UnseenDeckInfo,
} from "./eval-model";
import { mulberry32, publicSearchSeed } from "./public-random";
import { HELPER_TO_IDX, isLegalCookingAction, materializeStep } from "./plan-step";

interface SimRecipe extends FastRecipe {
  usedWilds: number;
}

interface SimPlayer extends FastPlayer {
  activeRecipes: SimRecipe[];
}

// Compact planned step descriptor so deterministic within-turn steps can execute
// directly from our deeper step-1 search without recomputing from scratch!
export type PlannedStep =
  | { kind: "helper"; h: number }
  | { kind: "convert" }
  | { kind: "stageRes"; t: number; picked: boolean }
  | { kind: "takeStage"; t: number }
  | { kind: "take"; t: number }
  | { kind: "takePlace"; t: number; seat: number; recId: string; st: number }
  | { kind: "placeRes"; t: number; picked: boolean; seat: number; recId: string; st: number }
  | { kind: "placeHand"; t: number; seat: number; recId: string; st: number }
  | { kind: "storeHand"; t: number }
  | { kind: "returnHand"; t: number }
  | { kind: "end" };

export interface CookingSearchOptions {
  /** Optional public campaign objective for coaching. CPU policies omit it. */
  scoreGoal?: (state: TurnState, tableValue: number) => number;
  beamWidth?: number;
  maxSteps?: number;
  replyPlies?: number;      // 0 = no opponent lookahead, 1 = 2-ply, 2 = 3-ply, -1 = auto (default)
  replySamples?: number;
  replyWeight?: number;
  useNnue?: boolean;        // default true (Soul Melter / EX!)
  allowConvert?: boolean;   // default true
  allowHeartBreak?: boolean;// default true
  cvarRisk?: boolean;       // default true
}

export interface RankedCookingOption {
  action: GameAction;
  value: number;
  planSteps: PlannedStep[];
  endState: TurnState;
}

export interface TurnState {
  actorSeat: number;
  isClassic: boolean;
  storageLimit: number;
  marketCounts: Uint8Array;
  marketHelper: number;
  marketTotal: number;
  resOld: Uint8Array;
  resPicked: Uint8Array;
  handNormal: Uint8Array;
  stagedReserve: Uint8Array;
  stagedHand: Uint8Array;
  resTotal: number;
  handTotal: number;
  stagedCount: number;
  stagedReserveCount: number;
  stagedHandCount: number;
  drawsLeft: number;
  turnBonusHelper: number;
  earlierOwnPicked: number;
  earlierRivalNonRedPicked: number;
  recipeDeckCount: number;
  lastCompleterIndex: number;
  players: SimPlayer[];
  unseen: UnseenDeckInfo;
  copies: number;
  infoBonus: number;
  rivalCompletedPenalty: number;
  convertCount: number;
  convertMarketWeight: number;
  completedTurn: boolean;
  rootAction: GameAction | null;
  rootKey: string;
  planSteps: PlannedStep[]; // Deterministic sequence of steps before first recipe completion
  planRevealedInfo: boolean; // Once a recipe completes while deck>0, stop appending to deterministic cache!
}

function cloneRecipe(r: SimRecipe): SimRecipe {
  const openByType = new Uint8Array(r.openByType);
  return {
    instanceId: r.instanceId,
    id: r.id,
    points: r.points,
    color: r.color,
    heartIn: r.heartIn,
    heartOut: r.heartOut,
    totalSlots: r.totalSlots,
    openCount: r.openCount,
    openByType,
    redMask: r.redMask,
    slotIdsByType: r.slotIdsByType,
    usedWilds: r.usedWilds,
  };
}

function clonePlayer(p: SimPlayer): SimPlayer {
  const colorCounts = new Uint8Array(p.colorCounts);
  const reserve = new Uint8Array(p.reserve);
  return {
    uid: p.uid,
    seat: p.seat,
    score: p.score,
    hearts: p.hearts,
    lastHeartOut: p.lastHeartOut,
    completedCount: p.completedCount,
    drawnReplacements: p.drawnReplacements,
    colorCounts,
    reserve,
    reserveTotal: p.reserveTotal,
    activeRecipes: p.activeRecipes.slice(),
  };
}

function cloneTurnState(s: TurnState, mutSeat1: number, mutSeat2 = -1, copyPlan = false): TurnState {
  const marketCounts = new Uint8Array(s.marketCounts);
  const resOld = new Uint8Array(s.resOld);
  const resPicked = new Uint8Array(s.resPicked);
  const handNormal = new Uint8Array(s.handNormal);
  const stagedReserve = new Uint8Array(s.stagedReserve);
  const stagedHand = new Uint8Array(s.stagedHand);
  const players = s.players.slice();
  if (mutSeat1 >= 0) players[mutSeat1] = clonePlayer(s.players[mutSeat1]);
  if (mutSeat2 >= 0 && mutSeat2 !== mutSeat1) players[mutSeat2] = clonePlayer(s.players[mutSeat2]);
  return {
    actorSeat: s.actorSeat,
    isClassic: s.isClassic,
    storageLimit: s.storageLimit,
    marketCounts,
    marketHelper: s.marketHelper,
    marketTotal: s.marketTotal,
    resOld,
    resPicked,
    handNormal,
    stagedReserve,
    stagedHand,
    resTotal: s.resTotal,
    handTotal: s.handTotal,
    stagedCount: s.stagedCount,
    stagedReserveCount: s.stagedReserveCount,
    stagedHandCount: s.stagedHandCount,
    drawsLeft: s.drawsLeft,
    turnBonusHelper: s.turnBonusHelper,
    earlierOwnPicked: s.earlierOwnPicked,
    earlierRivalNonRedPicked: s.earlierRivalNonRedPicked,
    recipeDeckCount: s.recipeDeckCount,
    lastCompleterIndex: s.lastCompleterIndex,
    players,
    unseen: s.unseen,
    copies: s.copies,
    infoBonus: s.infoBonus,
    rivalCompletedPenalty: s.rivalCompletedPenalty,
    convertCount: s.convertCount,
    convertMarketWeight: s.convertMarketWeight,
    completedTurn: s.completedTurn,
    rootAction: s.rootAction,
    rootKey: s.rootKey,
    planSteps: copyPlan && !s.planRevealedInfo ? s.planSteps.slice() : s.planSteps,
    planRevealedInfo: s.planRevealedInfo,
  };
}

function syncActorReserve(s: TurnState) {
  const actor = s.players[s.actorSeat];
  for (let i = 0; i < 9; i++) {
    actor.reserve[i] = s.resOld[i] + s.resPicked[i] + s.stagedReserve[i];
  }
  actor.reserveTotal = s.resTotal;
}

export function buildTurnStateFromGame(game: GameSnapshot): TurnState {
  const actorSeat = game.currentPlayerIndex;
  const isClassic = game.gameMode === "classic";
  const storageLimit = storageLimitForGame(game);
  const pickedSet = new Set(game.pickedThisTurnTokenIds);
  const stagedSet = new Set(game.conversionTokenIds);

  const marketCounts = new Uint8Array(9);
  let marketHelper = -1;
  let marketTotal = 0;
  for (const tok of game.market) {
    marketTotal++;
    if (tok.kind === "helper") marketHelper = HELPER_TO_IDX[tok.helper];
    else marketCounts[ING_TO_IDX[tok.type]]++;
  }

  const players: SimPlayer[] = game.players.map(p => {
    const colorCounts = new Uint8Array(4);
    for (const r of p.completedRecipes) colorCounts[COLOR_TO_IDX[r.color]]++;
    const lastCompleted = p.completedRecipes.length > 0 ? p.completedRecipes[p.completedRecipes.length - 1] : null;
    const lastInfo = lastCompleted ? RECIPE_INFO_BY_ID.get(lastCompleted.id) : null;
    const lastHeartOut = lastInfo ? lastInfo.heartOut : (lastCompleted ? HEART_TO_IDX[lastCompleted.friends[1]] : -1);

    const reserve = new Uint8Array(9);
    for (const tok of p.reserve) reserve[ING_TO_IDX[tok.type]]++;

    const activeRecipes: SimRecipe[] = p.activeRecipes.map(r => {
      const info = RECIPE_INFO_BY_ID.get(r.id);
      const openByType = new Uint8Array(8);
      const slotIdsByType: string[][] = [[], [], [], [], [], [], [], []];
      let openCount = 0;
      let usedWilds = 0;
      for (const slot of r.slots) {
        if (slot.filled) {
          if (slot.filled.usedWild) usedWilds++;
        } else {
          const idx = ING_TO_IDX[slot.type];
          openByType[idx]++;
          slotIdsByType[idx].push(slot.slotId);
          openCount++;
        }
      }
      return {
        instanceId: r.instanceId,
        id: r.id,
        points: r.points,
        color: COLOR_TO_IDX[r.color],
        heartIn: info ? info.heartIn : HEART_TO_IDX[r.friends[0]],
        heartOut: info ? info.heartOut : HEART_TO_IDX[r.friends[1]],
        totalSlots: r.slots.length,
        openCount,
        openByType,
        redMask: info ? info.redMask : 0,
        slotIdsByType,
        usedWilds,
      };
    });

    return {
      uid: p.uid,
      seat: p.seat,
      score: p.score,
      hearts: p.hearts,
      lastHeartOut,
      completedCount: p.completedRecipes.length,
      drawnReplacements: 0,
      colorCounts,
      reserve,
      reserveTotal: p.reserve.length,
      activeRecipes,
    };
  });

  const actor = game.players[actorSeat];
  const resOld = new Uint8Array(9);
  const resPicked = new Uint8Array(9);
  const stagedReserve = new Uint8Array(9);
  let stagedReserveCount = 0;
  for (const tok of actor.reserve) {
    const idx = ING_TO_IDX[tok.type];
    if (stagedSet.has(tok.id)) { stagedReserve[idx]++; stagedReserveCount++; }
    else if (pickedSet.has(tok.id)) resPicked[idx]++;
    else resOld[idx]++;
  }

  const handNormal = new Uint8Array(9);
  const stagedHand = new Uint8Array(9);
  let stagedHandCount = 0;
  for (const tok of game.turnHand) {
    const idx = ING_TO_IDX[tok.type];
    if (stagedSet.has(tok.id)) { stagedHand[idx]++; stagedHandCount++; }
    else handNormal[idx]++;
  }

  let earlierOwnPicked = 0;
  let earlierRivalNonRedPicked = 0;
  for (const pl of game.turnPlacements) {
    if (pl.targetPlayerUid === actor.uid) earlierOwnPicked++;
    else if (!pl.redRequirement) earlierRivalNonRedPicked++;
  }

  const totalQuotaEst = game.players.reduce((sum, p) => sum + 3 + p.hearts + (game.recipeDeck.length > 0 ? 1 : 0), 0);
  const copies = Math.max(1, Math.ceil(totalQuotaEst / 20));

  return {
    actorSeat,
    isClassic,
    storageLimit,
    marketCounts,
    marketHelper,
    marketTotal,
    resOld,
    resPicked,
    handNormal,
    stagedReserve,
    stagedHand,
    resTotal: actor.reserve.length,
    handTotal: game.turnHand.length,
    stagedCount: stagedReserveCount + stagedHandCount,
    stagedReserveCount,
    stagedHandCount,
    drawsLeft: Math.max(0, game.drawAllowance - game.drawActionsTaken),
    turnBonusHelper: game.helperEffect.turnBonusHelper === "dedede" ? 1 : game.helperEffect.turnBonusHelper === "meta" ? 2 : 0,
    earlierOwnPicked,
    earlierRivalNonRedPicked,
    recipeDeckCount: game.recipeDeck.length,
    lastCompleterIndex: game.lastCompleterIndex,
    players,
    unseen: computeUnseenDeckInfo(game),
    copies,
    infoBonus: 0,
    rivalCompletedPenalty: 0,
    convertCount: 0,
    convertMarketWeight: 0,
    completedTurn: false,
    rootAction: null,
    rootKey: "",
    planSteps: [],
    planRevealedInfo: false,
  };
}

function hasMarketPick(s: TurnState): boolean {
  return s.marketTotal > 0 && s.drawsLeft > 0 && !(s.isClassic && s.handTotal > 0);
}

function hasAnyOpenSlotForType(s: TurnState, t: number): boolean {
  for (let p = 0; p < s.players.length; p++) {
    const recs = s.players[p].activeRecipes;
    for (let r = 0; r < recs.length; r++) {
      if (t === 8) { if (recs[r].openCount > 0) return true; }
      else if (recs[r].openByType[t] > 0) return true;
    }
  }
  return false;
}

function hasPlayableReservePlacement(s: TurnState): boolean {
  for (let t = 0; t < 9; t++) {
    if ((s.resOld[t] > 0 || s.resPicked[t] > 0) && hasAnyOpenSlotForType(s, t)) return true;
  }
  return false;
}

function checkAutoEnd(s: TurnState) {
  if (
    !hasMarketPick(s) &&
    s.handTotal === 0 &&
    s.stagedCount === 0 &&
    s.resTotal <= s.storageLimit &&
    !hasPlayableReservePlacement(s)
  ) {
    s.completedTurn = true;
  }
}

function applyPlacementInPlace(
  s: TurnState,
  tokenType: number,
  pickedThisTurn: boolean,
  targetSeat: number,
  recIdx: number,
  slotType: number,
  w: EvalWeights,
) {
  const actor = s.players[s.actorSeat];
  const target = s.players[targetSeat];
  // Share unchanged recipes across branches, copying before the only slot mutation.
  const rec = cloneRecipe(target.activeRecipes[recIdx]);
  target.activeRecipes[recIdx] = rec;
  const isOwn = targetSeat === s.actorSeat;
  const isRed = (rec.redMask & (1 << slotType)) !== 0;

  if (pickedThisTurn) {
    if (isOwn) {
      s.earlierOwnPicked++;
      if (s.turnBonusHelper === 1) actor.score += 2;
    } else if (!isRed) {
      s.earlierRivalNonRedPicked++;
    }
  }
  if (!isOwn) {
    const pts = pickedThisTurn && s.turnBonusHelper === 2 ? 3 : isRed ? 3 : 2;
    actor.score += pts;
  }

  rec.openByType[slotType]--;
  rec.openCount--;
  if (tokenType === 8) rec.usedWilds++;

  if (rec.openCount === 0) {
    const prevLastHeart = target.lastHeartOut;
    let brokeRivalLiveHeart = false;
    if (!isOwn && prevLastHeart >= 0 && prevLastHeart !== rec.heartIn && target.activeRecipes.length > 1) {
      for (let oi = 0; oi < target.activeRecipes.length; oi++) {
        if (oi !== recIdx && target.activeRecipes[oi].heartIn === prevLastHeart && rec.heartOut !== prevLastHeart) {
          brokeRivalLiveHeart = true;
          break;
        }
      }
    }
    target.score += rec.points;
    if (prevLastHeart === rec.heartIn) target.hearts++;
    target.lastHeartOut = rec.heartOut;
    target.completedCount++;
    target.colorCounts[rec.color]++;
    s.lastCompleterIndex = targetSeat;
    target.activeRecipes.splice(recIdx, 1);
    if (s.recipeDeckCount > 0) {
      s.recipeDeckCount--;
      target.drawnReplacements++;
      s.planRevealedInfo = true; // Replacement card is unknown -> re-solve after this step!
      if (isOwn) {
        s.infoBonus += 0.25 * (s.drawsLeft + Math.min(4, s.resTotal));
      } else if (!brokeRivalLiveHeart) {
        s.rivalCompletedPenalty += w.rivalCompletePenalty;
      }
    } else if (!isOwn && target.activeRecipes.length > 0 && !brokeRivalLiveHeart) {
      s.rivalCompletedPenalty += w.rivalCompletePenalty;
    }
  }
}

function finalizeEndTurn(s: TurnState): boolean {
  if (hasMarketPick(s)) return false;
  for (let t = 0; t < 9; t++) if (s.handNormal[t] > 0) return false;
  if (s.resTotal + s.stagedHandCount > s.storageLimit) return false;
  for (let t = 0; t < 9; t++) {
    s.resOld[t] += s.stagedHand[t] + s.stagedReserve[t];
    s.stagedHand[t] = 0;
    s.stagedReserve[t] = 0;
  }
  s.resTotal += s.stagedHandCount;
  s.handTotal = 0;
  s.stagedCount = 0;
  s.stagedReserveCount = 0;
  s.stagedHandCount = 0;
  s.completedTurn = true;
  return true;
}

function stateHashNum(s: TurnState): number {
  let h = 2166136261 | 0;
  const mix = (v: number) => { h = Math.imul(h ^ v, 16777619); };
  mix(s.drawsLeft | (s.turnBonusHelper << 5) | ((s.marketHelper + 1) << 8) | (s.stagedCount << 12) | (s.recipeDeckCount << 20) | (s.lastCompleterIndex << 26));
  for (let t = 0; t < 9; t++) mix((s.marketCounts[t] << 8) | s.resOld[t]);
  if (s.turnBonusHelper > 0 || !s.isClassic) {
    for (let t = 0; t < 9; t++) if (s.resPicked[t]) mix((t << 4) | s.resPicked[t]);
  }
  if (s.stagedCount > 0) {
    for (let t = 0; t < 8; t++) {
      const sv = s.stagedReserve[t] + s.stagedHand[t];
      if (sv) mix(0x1000 | (t << 4) | sv);
    }
  }
  if (s.handTotal > s.stagedHandCount) {
    for (let t = 0; t < 9; t++) if (s.handNormal[t]) mix(0x2000 | (t << 4) | s.handNormal[t]);
  }
  for (let p = 0; p < s.players.length; p++) {
    const pl = s.players[p];
    mix(pl.score | (pl.hearts << 12) | ((pl.lastHeartOut + 1) << 18) | (pl.drawnReplacements << 22));
    for (let r = 0; r < pl.activeRecipes.length; r++) {
      const rec = pl.activeRecipes[r];
      mix(rec.openCount | (rec.points << 4) | (rec.color << 8));
      let m = 0;
      for (let t = 0; t < 8; t++) m = (m * 5 + rec.openByType[t]) | 0;
      mix(m);
    }
  }
  return h >>> 0;
}

interface BeamBaseline {
  start: TurnState;
  scoreGoal?: CookingSearchOptions["scoreGoal"];
  scores: number[];
  pruning: number[];
  generation: number;
}

function evalContextFromTurn(s: TurnState, beam?: BeamBaseline): EvalContext {
  return {
    // Only unchanged player snapshots are reusable. A deck-empty score also
    // depends on the fastest rival finish, so recompute the entire position then.
    baseline: beam && s.recipeDeckCount > 0 && s.recipeDeckCount === beam.start.recipeDeckCount &&
      s.lastCompleterIndex === beam.start.lastCompleterIndex ? beam : undefined,
    numPlayers: s.players.length,
    isClassic: s.isClassic,
    storageLimit: s.storageLimit,
    recipeDeckCount: s.recipeDeckCount,
    lastCompleterIndex: s.lastCompleterIndex,
    currentPlayerIndex: s.actorSeat,
    unseen: s.unseen,
    copies: s.copies,
  };
}

function scoreTurnState(s: TurnState, beam: BeamBaseline, w: EvalWeights, allowNnue = true): number {
  const evalSeat = beam.start.actorSeat;
  const ctx = evalContextFromTurn(s, beam);
  const convBias = w.convertBonusBias < 0 ? s.convertMarketWeight * w.convertBonusBias : s.convertCount * w.convertBonusBias;
  let val = evaluateFastPosition(s.players, evalSeat, ctx, w, allowNnue && s.completedTurn)
    + s.infoBonus - s.rivalCompletedPenalty
    + convBias;

  if (!s.completedTurn) {
    const drawVal = s.turnBonusHelper === 1 ? 4.2 : s.turnBonusHelper === 2 ? 3.6 : 2.5;
    val += s.drawsLeft * drawVal;
    if (s.handNormal[8] > 0) val += s.handNormal[8] * 3.4;
    if (s.marketHelper >= 0 && hasMarketPick(s)) {
      val += 2.6;
      if (!s.isClassic) {
        const freeStorage = s.storageLimit - s.resTotal;
        if (s.marketHelper === 0) {
          const deficit = Math.max(0, (s.marketTotal - 1) - freeStorage);
          val -= deficit * 1.1;
        } else if (s.marketHelper === 3) {
          const deficit = Math.max(0, 2 - freeStorage);
          val -= deficit * 1.6;
        }
      }
    }

    if (s.drawsLeft > 0 || s.resTotal > 0) {
      const actor = s.players[evalSeat];
      const remWilds = s.resOld[8] + s.resPicked[8] + s.handNormal[8];
      const canPick = hasMarketPick(s);
      let bestBonus = 0;
      for (let r = 0; r < actor.activeRecipes.length; r++) {
        const rec = actor.activeRecipes[r];
        let matchedRes = 0;
        let matchedMkt = 0;
        for (let t = 0; t < 8; t++) {
          const need = rec.openByType[t];
          if (need <= 0) continue;
          const fromRes = Math.min(need, s.resOld[t] + s.resPicked[t]);
          matchedRes += fromRes;
          const stillNeed = need - fromRes;
          if (stillNeed > 0 && canPick) {
            matchedMkt += Math.min(stillNeed, s.marketCounts[t]);
          }
        }
        const totalCovered = Math.min(rec.openCount, matchedRes + Math.min(matchedMkt, s.drawsLeft) + remWilds);
        if (totalCovered >= rec.openCount) {
          const heartHit = actor.lastHeartOut >= 0 && actor.lastHeartOut === rec.heartIn ? 3.5 : 0;
          const bonus = (rec.points + 3.5 + heartHit) * 0.42;
          if (bonus > bestBonus) bestBonus = bonus;
        }
      }
      val += bestBonus;
    }
  }
  return beam.scoreGoal ? beam.scoreGoal(s, val) : val;
}

function computeOwnOpenMask(actor: SimPlayer): Uint8Array {
  const mask = new Uint8Array(8);
  for (let r = 0; r < actor.activeRecipes.length; r++) {
    const ob = actor.activeRecipes[r].openByType;
    for (let t = 0; t < 8; t++) mask[t] += ob[t];
  }
  return mask;
}

interface RivalTarget {
  seat: number;
  recIdx: number;
  slotType: number;
  isRed: boolean;
  completes: boolean;
}

function selectRivalTargetsForToken(
  s: TurnState,
  t: number,
  threats: Float64Array,
  allowHeartBreak = true,
): RivalTarget[] {
  const n = s.players.length;
  let bestRed: (RivalTarget & { key: number }) | null = null;
  let secondRed: (RivalTarget & { key: number }) | null = null;
  let bestNorm: (RivalTarget & { key: number }) | null = null;
  let bestComp: (RivalTarget & { key: number }) | null = null;
  let bestHeartBreakComp: (RivalTarget & { key: number }) | null = null;
  let bestEndgameComp: (RivalTarget & { key: number }) | null = null;

  const nextSeat = (s.actorSeat + 1) % n;
  for (let seat = 0; seat < n; seat++) {
    if (seat === s.actorSeat) continue;
    const p = s.players[seat];
    const threat = threats[seat];
    const isNextSeat = seat === nextSeat;
    for (let r = 0; r < p.activeRecipes.length; r++) {
      const rec = p.activeRecipes[r];
      const completes = rec.openCount === 1;
      const endsGame = s.recipeDeckCount === 0 && p.activeRecipes.length === 1 && completes;
      let breaksHeart = false;
      if (completes && p.lastHeartOut >= 0 && p.lastHeartOut !== rec.heartIn && p.activeRecipes.length > 1) {
        for (let oi = 0; oi < p.activeRecipes.length; oi++) {
          if (oi !== r && p.activeRecipes[oi].heartIn === p.lastHeartOut && rec.heartOut !== p.lastHeartOut) {
            breaksHeart = true;
            break;
          }
        }
      }
      // For wild (t === 8), check best RED open slot first, then best non-red open slot!
      let triedWildRed = false;
      let triedWildNorm = false;
      for (let st = t === 8 ? 0 : t; st < (t === 8 ? 8 : t + 1); st++) {
        if (rec.openByType[st] <= 0) continue;
        const isRed = (rec.redMask & (1 << st)) !== 0;
        if (t === 8) {
          if (isRed && triedWildRed) continue;
          if (!isRed && triedWildNorm) continue;
          if (isRed) triedWildRed = true; else triedWildNorm = true;
        }
        const heartDanger = p.lastHeartOut >= 0 && p.lastHeartOut === rec.heartIn ? 5.0 : 0;
        const nextSeatDanger = isNextSeat && rec.openCount <= 2 ? 3.2 : 0;
        const key = threat + rec.points * 0.75 + heartDanger + nextSeatDanger - rec.openCount * 1.4;

        if (endsGame) {
          if (!bestEndgameComp || key < bestEndgameComp.key) {
            bestEndgameComp = { seat, recIdx: r, slotType: st, isRed, completes, key };
          }
        } else if (breaksHeart && allowHeartBreak) {
          const bKey = -threat + rec.points * 0.8 - (isRed ? 1.5 : 0);
          if (!bestHeartBreakComp || bKey < bestHeartBreakComp.key) {
            bestHeartBreakComp = { seat, recIdx: r, slotType: st, isRed, completes, key: bKey };
          }
        } else if (completes) {
          if (!bestComp || key < bestComp.key) {
            bestComp = { seat, recIdx: r, slotType: st, isRed, completes, key };
          }
        } else if (isRed) {
          const cand = { seat, recIdx: r, slotType: st, isRed, completes, key };
          if (!bestRed || cand.key < bestRed.key) {
            secondRed = bestRed;
            bestRed = cand;
          } else if (!secondRed || cand.key < secondRed.key) {
            secondRed = cand;
          }
        } else {
          if (!bestNorm || key < bestNorm.key) {
            bestNorm = { seat, recIdx: r, slotType: st, isRed, completes, key };
          }
        }
      }
    }
  }

  const out: RivalTarget[] = [];
  if (bestRed) out.push(bestRed);
  if (secondRed && n >= 4) out.push(secondRed);
  if (bestNorm) out.push(bestNorm);
  if (bestHeartBreakComp) out.push(bestHeartBreakComp);
  if (bestEndgameComp) out.push(bestEndgameComp);
  if (bestComp && n >= 3) out.push(bestComp);
  return out;
}

function tryClassicMacroConvert(
  s: TurnState,
  ownOpenMask: Uint8Array,
  isRoot: boolean,
  trackPlan: boolean,
  findMarketTokenId: (t: number) => string | null,
): { child: TurnState; action: GameAction | null; key: string } | null {
  if (!s.isClassic || s.handTotal > 0) return null;
  if (s.resOld[8] > 0 || s.resPicked[8] > 0) return null;
  const need = 3 - s.resTotal;
  if (need <= 0) return null;
  if (!hasMarketPick(s) || s.drawsLeft < need) return null;

  const nextSeat = (s.actorSeat + 1) % s.players.length;
  const nextNeed = new Uint8Array(8);
  for (const rec of s.players[nextSeat].activeRecipes) {
    const mult = rec.openCount === 1 ? 2.5 : 0.4;
    for (let t = 0; t < 8; t++) if (rec.openByType[t] > 0) nextNeed[t] += mult;
  }

  const mktTokens: Array<{ t: number; cost: number; playable: boolean }> = [];
  for (let t = 0; t < 8; t++) {
    const playable = hasAnyOpenSlotForType(s, t);
    for (let k = 0; k < s.marketCounts[t]; k++) {
      const cost = (ownOpenMask[t] > 0 ? 7 : 1) - nextNeed[t] * 0.35;
      mktTokens.push({ t, cost, playable });
    }
  }
  if (mktTokens.length < need) return null;
  mktTokens.sort((a, b) => a.cost - b.cost);

  const picked = mktTokens.slice(0, need);
  if (s.drawsLeft === need) {
    let hasPlayable = false;
    for (let t = 0; t < 8; t++) {
      if ((s.resOld[t] > 0 || s.resPicked[t] > 0) && hasAnyOpenSlotForType(s, t)) {
        hasPlayable = true;
        break;
      }
    }
    if (!hasPlayable) hasPlayable = picked.some(item => item.playable);
    if (!hasPlayable) {
      const firstPlayable = mktTokens.find(item => item.playable);
      if (!firstPlayable) return null;
      picked[need - 1] = firstPlayable;
    }
  }

  const c = cloneTurnState(s, s.actorSeat, -1, trackPlan);
  let firstAction: GameAction | null = null;
  let firstKey = "";
  for (let i = 0; i < need; i++) {
    const t = picked[i].t;
    c.marketCounts[t]--;
    c.marketTotal--;
    c.drawsLeft--;
    if (trackPlan && !c.planRevealedInfo) c.planSteps.push({ kind: "take", t });
    if (i === 0 && isRoot) {
      const tokId = findMarketTokenId(t);
      if (!tokId) return null;
      firstAction = { type: "takeMarketToken", tokenId: tokId };
      firstKey = `tk:${t}`;
    }
  }
  if (trackPlan && !c.planRevealedInfo) c.planSteps.push({ kind: "convert" });
  c.resOld.fill(0);
  c.resPicked.fill(0);
  c.resOld[8] = 1;
  c.resTotal = 1;
  c.convertCount++;
  c.convertMarketWeight += 0.25 + 0.75 * (need / 3);
  checkAutoEnd(c);
  return { child: c, action: firstAction, key: firstKey || "cmconv" };
}

function expandConversions(
  s: TurnState,
  ownOpenMask: Uint8Array,
  isRoot: boolean,
  trackPlan: boolean,
  findReserveTokenId: (t: number, picked: boolean) => string | null,
  findMarketTokenId: (t: number) => string | null,
  emit: (child: TurnState, action: GameAction | null, key: string) => void,
) {
  const need = 3 - s.stagedCount;
  const market = hasMarketPick(s);
  if (s.resTotal - s.stagedReserveCount + (market ? Math.min(s.drawsLeft, s.marketTotal) : 0) < need) return;

  type SourceItem = { source: "resOld" | "resPicked" | "mkt"; t: number; cost: number };
  const resItems: SourceItem[] = [];
  for (let t = 0; t < 8; t++) {
    const totalRes = s.resOld[t] + s.resPicked[t];
    if (totalRes <= 0) continue;
    const pickedPenalty = s.turnBonusHelper > 0 ? 1.5 : 0;
    let remNeed = ownOpenMask[t];
    const surplusOld = Math.max(0, s.resOld[t] - remNeed);
    const neededOld = s.resOld[t] - surplusOld;
    remNeed = Math.max(0, remNeed - neededOld);
    const surplusPicked = Math.max(0, s.resPicked[t] - remNeed);
    const neededPicked = s.resPicked[t] - surplusPicked;
    for (let k = 0; k < surplusOld; k++) resItems.push({ source: "resOld", t, cost: 0 });
    for (let k = 0; k < surplusPicked; k++) resItems.push({ source: "resPicked", t, cost: pickedPenalty });
    for (let k = 0; k < neededOld; k++) resItems.push({ source: "resOld", t, cost: 8 });
    for (let k = 0; k < neededPicked; k++) resItems.push({ source: "resPicked", t, cost: 8 + pickedPenalty });
  }
  resItems.sort((a, b) => a.cost - b.cost);

  const mktItems: SourceItem[] = [];
  if (market) {
    const nextSeat = (s.actorSeat + 1) % s.players.length;
    const nextNeed = new Uint8Array(8);
    for (const rec of s.players[nextSeat].activeRecipes) {
      const mult = rec.openCount === 1 ? 2 : 0.4;
      for (let t = 0; t < 8; t++) if (rec.openByType[t] > 0) nextNeed[t] += mult;
    }
    // In 3-8p, avoid burning a market token that matches a rival's +3 RED slot!
    const rivalRedMask = new Uint8Array(8);
    if (s.players.length >= 3) {
      for (let p = 0; p < s.players.length; p++) {
        if (p === s.actorSeat) continue;
        for (const rec of s.players[p].activeRecipes) {
          if (rec.openCount <= 1) continue;
          for (let t = 0; t < 8; t++) {
            if (rec.openByType[t] > 0 && (rec.redMask & (1 << t)) !== 0) rivalRedMask[t] = 1;
          }
        }
      }
    }
    for (let t = 0; t < 8; t++) {
      const remOwn = Math.max(0, ownOpenMask[t] - s.resOld[t] - s.resPicked[t]);
      for (let k = 0; k < s.marketCounts[t]; k++) {
        const needHere = k < remOwn;
        const cost = (needHere ? 7 : 1) + (rivalRedMask[t] ? 2.6 : 0) - nextNeed[t] * 0.3;
        mktItems.push({ source: "mkt", t, cost });
      }
    }
    mktItems.sort((a, b) => a.cost - b.cost);
  }
  const usableMkt = Math.min(mktItems.length, s.drawsLeft);

  if (resItems.length + usableMkt < need) return;
  const minResRequired = Math.max(0, s.resTotal - s.stagedReserveCount - (s.storageLimit - 1));
  if (resItems.length < minResRequired) return;

  // Both strategies use the same sorted candidates. Keep the reserve-first
  // result first, including when distinct plans tie on their score.
  function choose(preferMarketFirst: boolean) {
    const chosen: SourceItem[] = [];
    let rIdx = 0;
    let mIdx = 0;
    while (rIdx < minResRequired && chosen.length < need) chosen.push(resItems[rIdx++]);
    while (chosen.length < need) {
      const hasR = rIdx < resItems.length;
      const hasM = mIdx < usableMkt;
      if (!hasR && !hasM) return null;
      if (hasR && !hasM) { chosen.push(resItems[rIdx++]); continue; }
      if (!hasR && hasM) { chosen.push(mktItems[mIdx++]); continue; }
      if (preferMarketFirst) {
        if (mktItems[mIdx].cost <= resItems[rIdx].cost + 2.5) chosen.push(mktItems[mIdx++]);
        else chosen.push(resItems[rIdx++]);
      } else {
        if (resItems[rIdx].cost <= mktItems[mIdx].cost + 1.0) chosen.push(resItems[rIdx++]);
        else chosen.push(mktItems[mIdx++]);
      }
    }

    const c = cloneTurnState(s, s.actorSeat, -1, trackPlan);
    let resRemoved = c.stagedReserveCount;
    let mktUsed = 0;
    let firstAction: GameAction | null = null;
    let firstKey = "";

    for (let i = 0; i < chosen.length; i++) {
      const item = chosen[i];
      if (item.source !== "mkt") {
        const picked = item.source === "resPicked";
        if (picked) { c.resPicked[item.t]--; mktUsed++; }
        else c.resOld[item.t]--;
        resRemoved++;
        if (trackPlan && !c.planRevealedInfo) c.planSteps.push({ kind: "stageRes", t: item.t, picked });
        if (i === 0 && isRoot) {
          const tokId = findReserveTokenId(item.t, picked);
          if (!tokId) return null;
          firstAction = { type: "stageConversionToken", tokenId: tokId };
          firstKey = "sr:" + item.t + (picked ? ":1" : ":0");
        }
      } else {
        c.marketCounts[item.t]--;
        c.marketTotal--;
        c.drawsLeft--;
        mktUsed++;
        if (trackPlan && !c.planRevealedInfo) c.planSteps.push({ kind: "takeStage", t: item.t });
        if (i === 0 && isRoot) {
          const tokId = findMarketTokenId(item.t);
          if (!tokId) return null;
          firstAction = { type: "takeAndStageMarketToken", tokenId: tokId };
          firstKey = `ts:${item.t}`;
        }
      }
    }

    if (trackPlan && !c.planRevealedInfo) c.planSteps.push({ kind: "convert" });
    c.stagedReserve.fill(0);
    c.stagedHand.fill(0);
    c.resTotal = c.resTotal - resRemoved + 1;
    c.handTotal -= c.stagedHandCount;
    c.stagedCount = 0;
    c.stagedReserveCount = 0;
    c.stagedHandCount = 0;
    c.resOld[8]++;
    c.convertCount++;
    c.convertMarketWeight += 0.25 + 0.75 * (mktUsed / 3);
    checkAutoEnd(c);

    return { child: c, action: firstAction, key: firstKey || "mconv" };
  }
  const first = choose(false);
  if (first) emit(first.child, first.action, first.key);
  if (market) {
    const second = choose(true);
    if (second && (!first || second.key !== first.key || stateHashNum(second.child) !== stateHashNum(first.child))) {
      emit(second.child, second.action, second.key);
    }
  }
}

function expandState(
  s: TurnState,
  w: EvalWeights,
  isRoot: boolean,
  trackPlan: boolean,
  gameForRoot: GameSnapshot | null,
  beam: BeamBaseline,
  maxChildren: number,
  threats: Float64Array,
  allowConvert = true,
  allowHeartBreak = true,
): TurnState[] {
  beam.pruning.length = 0;
  if (s.completedTurn) return [];
  const next: TurnState[] = [];
  const actor = s.players[s.actorSeat];
  const mktPick = hasMarketPick(s);

  const pushChild = (child: TurnState, action: GameAction | null, key: string, step?: PlannedStep) => {
    if (isRoot) {
      if (!action) return;
      child.rootAction = action;
      child.rootKey = key;
    }
    if (trackPlan && step && !s.planRevealedInfo) {
      child.planSteps.push(step);
    }
    // Publish a fully synchronized snapshot once, before any pruning or scoring.
    syncActorReserve(child);
    next.push(child);
  };

  const findMarketTokenId = (type: number): string | null => {
    if (!gameForRoot) return null;
    for (const tok of gameForRoot.market) {
      if (tok.kind === "ingredient" && ING_TO_IDX[tok.type] === type) return tok.id;
    }
    return null;
  };
  const findMarketHelperId = (h: number): string | null => {
    if (!gameForRoot) return null;
    for (const tok of gameForRoot.market) {
      if (tok.kind === "helper" && HELPER_TO_IDX[tok.helper] === h) return tok.id;
    }
    return null;
  };
  const findReserveTokenId = (type: number, wantPicked: boolean): string | null => {
    if (!gameForRoot) return null;
    const realActor = gameForRoot.players[s.actorSeat];
    for (const tok of realActor.reserve) {
      if (gameForRoot.conversionTokenIds.includes(tok.id)) continue;
      if (ING_TO_IDX[tok.type] !== type) continue;
      if (gameForRoot.pickedThisTurnTokenIds.includes(tok.id) === wantPicked) return tok.id;
    }
    return null;
  };
  const findHandNormalTokenId = (type: number): string | null => {
    if (!gameForRoot) return null;
    for (const tok of gameForRoot.turnHand) {
      if (gameForRoot.conversionTokenIds.includes(tok.id)) continue;
      if (ING_TO_IDX[tok.type] === type) return tok.id;
    }
    return null;
  };

  type PlacementSource = "market" | "hand" | "reserve";

  function place(
    source: PlacementSource, t: number, picked: boolean, tokenId: string | null,
    seat: number, recIdx: number, st: number,
  ) {
    const player = s.players[seat];
    const rec = player.activeRecipes[recIdx];
    const child = cloneTurnState(s, s.actorSeat, seat, trackPlan);
    if (source === "market") {
      child.marketCounts[t]--;
      child.marketTotal--;
      child.drawsLeft--;
    } else if (source === "hand") {
      child.handNormal[t]--;
      child.handTotal--;
    } else {
      if (picked) child.resPicked[t]--;
      else child.resOld[t]--;
      child.resTotal--;
    }
    applyPlacementInPlace(child, t, picked, seat, recIdx, st, w);
    checkAutoEnd(child);

    let action: GameAction | null = null;
    let key = "";
    if (isRoot) {
      const slotId = rec.slotIdsByType[st][0];
      if (!tokenId || !slotId) return;
      const playerUid = player.uid, recipeId = rec.instanceId;
      action = source === "market"
        ? { type: "takeAndPlaceMarketToken", tokenId, playerUid, recipeId, slotId }
        : { type: "placeToken", source, tokenId, playerUid, recipeId, slotId };
      const prefix = source === "market" ? "tp" : source === "hand" ? "ph" : "pr";
      key = `${prefix}:${t}:${source === "reserve" ? (picked ? "1:" : "0:") : ""}${seat === s.actorSeat ? "own" : "r" + seat}:${recipeId}:${st}`;
    }
    let step: PlannedStep | undefined;
    if (trackPlan && !s.planRevealedInfo) {
      const recId = rec.instanceId;
      step = source === "market" ? { kind: "takePlace", t, seat, recId, st }
        : source === "hand" ? { kind: "placeHand", t, seat, recId, st }
        : { kind: "placeRes", t, picked, seat, recId, st };
    }
    pushChild(child, action, key, step);
  }

  function placements(source: PlacementSource, t: number, picked: boolean, own: boolean, tokenId: string | null) {
    if (own) {
      for (let r = 0; r < actor.activeRecipes.length; r++) {
        const open = actor.activeRecipes[r].openByType;
        // Wilds choose the first available slot in the same ingredient order.
        const st = t === 8 ? open.findIndex(count => count > 0) : t;
        if (st >= 0 && open[st]) place(source, t, picked, tokenId, s.actorSeat, r, st);
      }
    } else {
      for (const target of selectRivalTargetsForToken(s, t, threats, allowHeartBreak)) {
        place(source, t, picked, tokenId, target.seat, target.recIdx, target.slotType);
      }
    }
  }


  const ownOpenMask = computeOwnOpenMask(actor);

  // 1. IMMEDIATE DIRECT CONVERSION
  if (!s.isClassic && s.stagedCount === 3 && (s.resTotal - s.stagedReserveCount) < s.storageLimit) {
    const c = cloneTurnState(s, s.actorSeat, -1, trackPlan);
    c.stagedReserve.fill(0);
    c.stagedHand.fill(0);
    c.resTotal = c.resTotal - c.stagedReserveCount + 1;
    c.handTotal -= c.stagedHandCount;
    c.stagedCount = 0;
    c.stagedReserveCount = 0;
    c.stagedHandCount = 0;
    c.resOld[8]++;
    c.convertCount++;
    c.convertMarketWeight += 0.28;
    checkAutoEnd(c);
    pushChild(c, isRoot ? { type: "convertReserve" } : null, "convert", { kind: "convert" });
    if (!isRoot) return next;
  }
  if (s.isClassic && s.handTotal === 0 && s.resTotal === 3 && s.resOld[8] === 0 && s.resPicked[8] === 0) {
    const c = cloneTurnState(s, s.actorSeat, -1, trackPlan);
    c.resOld.fill(0);
    c.resPicked.fill(0);
    c.resOld[8] = 1;
    c.resTotal = 1;
    c.convertCount++;
    c.convertMarketWeight += 0.28;
    checkAutoEnd(c);
    pushChild(c, isRoot ? { type: "convertReserve" } : null, "convert", { kind: "convert" });
  }

  // 2. CLASSIC TURN-HAND RESOLUTION (Bandana wilds)
  if (s.isClassic && s.handTotal > 0) {
    for (let t = 0; t < 9; t++) {
      if (s.handNormal[t] <= 0) continue;
      const tokId = isRoot ? findHandNormalTokenId(t) : null;
      placements("hand", t, false, true, tokId);
      placements("hand", t, false, false, tokId);
      if (s.resTotal < s.storageLimit) {
        const c = cloneTurnState(s, s.actorSeat, -1, trackPlan);
        c.handNormal[t]--;
        c.handTotal--;
        c.resOld[t]++;
        c.resTotal++;
        checkAutoEnd(c);
        pushChild(c, isRoot && tokId ? { type: "storeHandToken", tokenId: tokId } : null, `sh:${t}`, { kind: "storeHand", t });
      }
      if (next.length === 0) {
        const c = cloneTurnState(s, s.actorSeat, -1, trackPlan);
        c.handNormal[t]--;
        c.handTotal--;
        checkAutoEnd(c);
        pushChild(c, isRoot && tokId ? { type: "returnToken", source: "hand", tokenId: tokId } : null, `rh:${t}`, { kind: "returnHand", t });
      }
    }
    return next;
  }

  // 3. HELPER TAKE
  if (mktPick && s.marketHelper >= 0) {
    const h = s.marketHelper;
    const freeStorage = s.storageLimit - s.resTotal;
    const marketIngs = s.marketTotal - 1;
    const canTake =
      s.isClassic ||
      h === 1 ||
      h === 2 ||
      (h === 3 && freeStorage >= 2) ||
      (h === 0 && freeStorage >= marketIngs);

    if (canTake) {
      const c = cloneTurnState(s, s.actorSeat, -1, trackPlan);
      c.marketHelper = -1;
      c.marketTotal--;
      if (c.isClassic) c.drawsLeft--;
      if (h === 1) {
        c.drawsLeft += 3;
        c.turnBonusHelper = 1;
        c.players[c.actorSeat].score += 2 * c.earlierOwnPicked;
      } else if (h === 2) {
        c.drawsLeft += 3;
        c.turnBonusHelper = 2;
        c.players[c.actorSeat].score += c.earlierRivalNonRedPicked;
      } else if (h === 3) {
        if (c.isClassic) { c.handNormal[8] += 2; c.handTotal += 2; }
        else { c.resOld[8] += 2; c.resTotal += 2; }
      } else if (h === 0) {
        if (c.isClassic) {
          c.drawsLeft = c.marketTotal;
        } else {
          for (let t = 0; t < 9; t++) {
            c.resPicked[t] += c.marketCounts[t];
            c.marketCounts[t] = 0;
          }
          c.resTotal += marketIngs;
          c.marketTotal = 0;
          c.drawsLeft = 0;
        }
      }
      checkAutoEnd(c);
      const hId = isRoot ? findMarketHelperId(h) : null;
      pushChild(c, isRoot && hId ? { type: "takeMarketToken", tokenId: hId } : null, `helper:${h}`, { kind: "helper", h });
      // A campaign can reward placing a gift before taking the helper.
      if (!beam.scoreGoal && (h === 1 || h === 2 || h === 3 || (h === 0 && (s.isClassic || freeStorage >= marketIngs)))) {
        return next;
      }
    }
  }

  // 4. SINGLE-STEP MACRO CONVERSIONS
  if (allowConvert) {
    if (s.isClassic) {
      const cmc = tryClassicMacroConvert(s, ownOpenMask, isRoot, trackPlan, findMarketTokenId);
      if (cmc) pushChild(cmc.child, cmc.action, cmc.key);
    } else if (s.stagedCount < 3) {
      expandConversions(s, ownOpenMask, isRoot, trackPlan, findReserveTokenId, findMarketTokenId, pushChild);
    }
  }

  // 5. MARKET ACTIONS. Keeping the two passes separate preserves tie order.
  if (mktPick) {
    for (const own of [true, false]) {
      for (let t = 0; t < 9; t++) {
        if (s.marketCounts[t]) placements("market", t, true, own, isRoot ? findMarketTokenId(t) : null);
      }
    }

    if (s.resTotal < s.storageLimit) {
      const nextSeat = (s.actorSeat + 1) % s.players.length;
      const nextNeed = new Uint8Array(8);
      for (const rec of s.players[nextSeat].activeRecipes) {
        const mult = rec.openCount === 1 ? 4 : 1;
        for (let t = 0; t < 8; t++) if (rec.openByType[t] > 0) nextNeed[t] += mult;
      }
      let bestDenialT = -1;
      let bestDenialScore = 0;
      let secondDenialT = -1;
      let secondDenialScore = 0;
      let junkT = -1;
      for (let t = 0; t < 8; t++) {
        if (s.marketCounts[t] <= 0) continue;
        if (ownOpenMask[t] === 0 && nextNeed[t] > 0) {
          if (nextNeed[t] > bestDenialScore) {
            secondDenialT = bestDenialT;
            secondDenialScore = bestDenialScore;
            bestDenialT = t;
            bestDenialScore = nextNeed[t];
          } else if (nextNeed[t] > secondDenialScore) {
            secondDenialT = t;
            secondDenialScore = nextNeed[t];
          }
        }
        if (ownOpenMask[t] === 0 && nextNeed[t] === 0 && junkT < 0) junkT = t;
      }
      for (let t = 0; t < 9; t++) {
        if (s.marketCounts[t] <= 0) continue;
        const allow = t === 8 || ownOpenMask[t] > 0 || t === bestDenialT || t === secondDenialT || t === junkT;
        if (!allow) continue;
        const c = cloneTurnState(s, s.actorSeat, -1, trackPlan);
        c.marketCounts[t]--;
        c.marketTotal--;
        c.drawsLeft--;
        if (c.isClassic) c.resOld[t]++;
        else c.resPicked[t]++;
        c.resTotal++;
        checkAutoEnd(c);
        const tokId = isRoot ? findMarketTokenId(t) : null;
        pushChild(c, isRoot && tokId ? { type: "takeMarketToken", tokenId: tokId } : null, `tk:${t}`, { kind: "take", t });
      }
    }
  }

  // 6. RESERVE PLACEMENTS. The classic hand was resolved above.
  for (const own of [true, false]) {
    const helper = own ? 1 : 2;
    const carePicked = !s.isClassic && (s.turnBonusHelper === helper || s.marketHelper === helper);
    for (let t = 0; t < 9; t++) {
      if (!own && t === 8 && s.recipeDeckCount > 0 && s.resTotal < s.storageLimit) continue;
      if (s.resPicked[t] && (carePicked || !s.resOld[t])) {
        placements("reserve", t, true, own, isRoot ? findReserveTokenId(t, true) : null);
      }
      if (s.resOld[t]) placements("reserve", t, false, own, isRoot ? findReserveTokenId(t, false) : null);
    }
  }

  // 7. END TURN
  if (!mktPick) {
    const c = cloneTurnState(s, s.actorSeat, -1, trackPlan);
    if (finalizeEndTurn(c)) {
      pushChild(c, isRoot ? { type: "endTurn" } : null, "end", { kind: "end" });
    }
  }

  // 8. DEFENSIVE FALLBACK AT ROOT
  if (isRoot && gameForRoot) {
    if (s.stagedCount > 0 && next.length === 0) {
      const legal = generateLegalActionCandidates(gameForRoot);
      const unstage = legal.find(cand => cand.kind === "unstage");
      if (unstage) {
        const c = cloneTurnState(s, s.actorSeat);
        pushChild(c, unstage.action, "unstage-fallback");
      }
    }
    if (next.length === 0) {
      const legal = generateLegalActionCandidates(gameForRoot);
      const pass = legal.find(cand => cand.kind === "pass") ?? legal[0];
      if (pass) {
        const c = cloneTurnState(s, s.actorSeat);
        c.completedTurn = true;
        pushChild(c, pass.action, "fallback");
      }
    }
  }

  if (!isRoot && next.length > maxChildren) {
    const scored = next.map(child => ({ child, score: scoreTurnState(child, beam, w, false) }));
    scored.sort((a, b) => b.score - a.score);
    next.length = maxChildren;
    for (let i = 0; i < maxChildren; i++) {
      next[i] = scored[i].child;
      beam.pruning[i] = scored[i].score;
    }
  }
  return next;
}

function solveTurnBeam(
  start: TurnState,
  w: EvalWeights,
  beamWidth: number,
  maxSteps: number,
  gameForRoot: GameSnapshot | null,
  trackRoots: boolean,
  useNnue = true,
  allowConvert = true,
  allowHeartBreak = true,
  scoreGoal?: CookingSearchOptions["scoreGoal"],
): Map<string, { state: TurnState; value: number }> {
  const bestByRoot = new Map<string, { state: TurnState; value: number }>();
  const completedScoreCache = new Map<number, number>();
  const beam: BeamBaseline = { start, scoreGoal, scores: [], pruning: [], generation: partyCacheGeneration };

  const recordCompleted = (s: TurnState) => {
    const h = (stateHashNum(s) ^ Math.imul(Math.round((s.infoBonus - s.rivalCompletedPenalty - s.convertMarketWeight) * 100), 2654435761)) >>> 0;
    let val = completedScoreCache.get(h);
    if (val === undefined) {
      val = scoreTurnState(s, beam, w, useNnue);
      completedScoreCache.set(h, val);
    }
    const key = trackRoots ? s.rootKey : "_reply";
    const prev = bestByRoot.get(key);
    if (!prev || val > prev.value) {
      bestByRoot.set(key, { state: s, value: val });
    }
  };

  const threats = new Float64Array(start.players.length);
  computePlayerProjections(start.players, start.actorSeat, evalContextFromTurn(start, beam), w, threats);
  let frontier: TurnState[] = [];
  const rootChildren = expandState(start, w, trackRoots, trackRoots, gameForRoot, beam, 48, threats, allowConvert, allowHeartBreak);
  for (const child of rootChildren) {
    if (child.completedTurn) recordCompleted(child);
    else frontier.push(child);
  }

  if (trackRoots && frontier.length > beamWidth + 8) {
    const mustKeep: TurnState[] = [];
    const optional: Array<{ st: TurnState; val: number }> = [];
    for (const st of frontier) {
      const k = st.rootKey;
      if (k.includes(":own:") || k.startsWith("helper:") || k.startsWith("sr:") || k.startsWith("ts:") || k === "convert") {
        mustKeep.push(st);
      } else {
        optional.push({ st, val: scoreTurnState(st, beam, w, false) });
      }
    }
    optional.sort((a, b) => b.val - a.val);
    const cap = Math.max(beamWidth + 8, mustKeep.length + 6);
    frontier = [...mustKeep, ...optional.slice(0, Math.max(0, cap - mustKeep.length)).map(x => x.st)];
  }

  for (let step = 1; step < maxSteps && frontier.length > 0; step++) {
    const nextCandidates = new Map<number | string, { state: TurnState; val: number }>();

    for (let i = 0; i < frontier.length; i++) {
      const parent = frontier[i];
      const children = expandState(parent, w, false, trackRoots, null, beam, 12, threats, allowConvert, allowHeartBreak);
      for (let j = 0; j < children.length; j++) {
        const child = children[j];
        if (child.completedTurn) {
          recordCompleted(child);
          continue;
        }
        // Pruning evaluated the same nonterminal position with the same weights.
        const prior = beam.generation === partyCacheGeneration ? beam.pruning[j] : undefined;
        const val = prior ?? scoreTurnState(child, beam, w, false);
        const hash = trackRoots && step <= 2 ? child.rootKey + "#" + stateHashNum(child) : stateHashNum(child);
        const existing = nextCandidates.get(hash);
        if (!existing || val > existing.val) {
          nextCandidates.set(hash, { state: child, val });
        }
      }
    }

    if (nextCandidates.size === 0) break;
    const ranked = [...nextCandidates.values()].sort((a, b) => b.val - a.val);

    if (trackRoots && ranked.length > beamWidth) {
      const kept: TurnState[] = [];
      const seenRoots = new Set<string>();
      const overflow: TurnState[] = [];
      const reserveDiverse = Math.floor(beamWidth * 0.72);
      for (const item of ranked) {
        if (!seenRoots.has(item.state.rootKey) && kept.length < reserveDiverse) {
          seenRoots.add(item.state.rootKey);
          kept.push(item.state);
        } else {
          overflow.push(item.state);
        }
      }
      for (const st of overflow) {
        if (kept.length >= beamWidth) break;
        kept.push(st);
      }
      frontier = kept;
    } else {
      frontier = ranked.slice(0, beamWidth).map(x => x.state);
    }
  }

  for (const st of frontier) {
    const key = trackRoots ? st.rootKey : "_reply";
    if (!bestByRoot.has(key)) {
      const val = scoreTurnState(st, beam, w) - 0.5;
      bestByRoot.set(key, { state: st, value: val });
    }
  }

  return bestByRoot;
}

function makeSimRecipeFromStatic(info: StaticRecipeInfo, uidTag: string): SimRecipe {
  const openByType = new Uint8Array(info.reqCounts);
  return {
    instanceId: uidTag,
    id: info.id,
    points: info.points,
    color: info.color,
    heartIn: info.heartIn,
    heartOut: info.heartOut,
    totalSlots: info.totalSlots,
    openCount: info.totalSlots,
    openByType,
    redMask: info.redMask,
    slotIdsByType: [[], [], [], [], [], [], [], []],
    usedWilds: 0,
  };
}

function advanceToNextPlayerTurn(
  completed: TurnState,
  refillRolls: readonly number[],
  helperRoll: number,
  helperTypeRoll: number,
  sampledRecipes?: readonly StaticRecipeInfo[],
  drawCursorRef?: { idx: number },
): TurnState {
  const nextSeat = (completed.actorSeat + 1) % completed.players.length;
  const s = cloneTurnState(completed, nextSeat);

  // Materialize actual sampled replacement recipes ONLY for nextSeat (who is about to act!)
  // Keeping non-acting players' drawnReplacements intact preserves exact zero-variance
  // replacement equity symmetrically instead of replacing it with an empty 0-filled card!
  if (sampledRecipes && drawCursorRef && sampledRecipes.length > 0) {
    const pl = s.players[nextSeat];
    while (pl.drawnReplacements > 0 && drawCursorRef.idx < sampledRecipes.length) {
      const info = sampledRecipes[drawCursorRef.idx++];
      pl.activeRecipes.push(makeSimRecipeFromStatic(info, `sim-${nextSeat}-${drawCursorRef.idx}`));
      pl.drawnReplacements--;
    }
  }

  const spacesToFill = Math.max(0, 9 - s.marketTotal);

  if (spacesToFill > 0) {
    let helperSlot = -1;
    if (s.marketHelper < 0) {
      const helperChance = 1 - Math.pow(0.8, spacesToFill / 9);
      if (helperRoll < helperChance) {
        helperSlot = Math.floor(helperTypeRoll * spacesToFill) % spacesToFill;
      }
    }
    for (let slot = 0; slot < spacesToFill; slot++) {
      if (slot === helperSlot) {
        s.marketHelper = Math.floor(helperTypeRoll * 4) % 4;
      } else {
        s.marketCounts[refillRolls[slot] & 7]++;
      }
      s.marketTotal++;
    }
  }

  const nextPlayer = s.players[nextSeat];
  s.actorSeat = nextSeat;
  s.resOld.set(nextPlayer.reserve);
  s.resPicked.fill(0);
  s.handNormal.fill(0);
  s.stagedReserve.fill(0);
  s.stagedHand.fill(0);
  s.resTotal = nextPlayer.reserveTotal;
  s.handTotal = 0;
  s.stagedCount = 0;
  s.stagedReserveCount = 0;
  s.stagedHandCount = 0;
  s.drawsLeft = 3;
  s.turnBonusHelper = 0;
  s.earlierOwnPicked = 0;
  s.earlierRivalNonRedPicked = 0;
  s.infoBonus = 0;
  s.rivalCompletedPenalty = 0;
  s.convertCount = 0;
  s.convertMarketWeight = 0;
  s.completedTurn = false;
  s.rootAction = null;
  s.rootKey = "";
  s.planSteps = [];
  s.planRevealedInfo = true;
  return s;
}

// Per-instance deterministic within-turn plan cache (keyed by public recipe/deck fingerprint so
// ANY new recipe reveal or new turn automatically invalidates it — 100% deterministic & replay-safe!)
export interface TurnPlanCache {
  contextKey: string;
  queue: PlannedStep[];
}

export function createTurnPlanCache(): TurnPlanCache {
  return { contextKey: "", queue: [] };
}

function turnContextKey(game: GameSnapshot): string {
  const actor = game.players[game.currentPlayerIndex];
  const recIds = game.players.map(p => p.uid + ":" + p.activeRecipes.map(r => `${r.id}@${r.instanceId}`).join(",")).join("|");
  return `${game.gameMode}:${game.currentPlayerIndex}:${game.recipeDeck.length}:${actor.completedRecipes.length}:${recIds}`;
}

export function rankCookingActions(
  observation: PublicObservation,
  game: GameSnapshot,
  weightsOrTable: EvalWeights | RegimeWeightTable = DEFAULT_EVAL_WEIGHTS,
  opts: CookingSearchOptions = {},
  suppliedLegal?: ReturnType<typeof generateLegalActionCandidates>,
): RankedCookingOption[] {
  const legal = suppliedLegal ?? generateLegalActionCandidates(game);
  if (legal.length === 0) return [];

  const start = buildTurnStateFromGame(game);
  const numPlayers = start.players.length;
  const w: EvalWeights = "guestScale" in weightsOrTable
    ? weightsOrTable
    : weightsOrTable[detectRegime(start.isClassic, numPlayers)];

  const useNnue = opts.useNnue ?? true;
  const allowConvert = opts.allowConvert ?? true;
  const allowHeartBreak = opts.allowHeartBreak ?? true;
  const cvarRisk = opts.cvarRisk ?? true;

  // Scale beam cleanly by player count so 6p-8p runs 2x faster while 2p-4p keeps full precision!
  const hasBonus = start.marketHelper >= 0 || start.turnBonusHelper > 0;
  const defaultBeam = numPlayers <= 2
    ? (hasBonus ? 26 : 20)
    : numPlayers <= 4
      ? (hasBonus ? 22 : 17)
      : (hasBonus ? 18 : 13);
  const beamWidth = opts.beamWidth ?? defaultBeam;
  const maxSteps = opts.maxSteps ?? (hasBonus ? 16 : (numPlayers >= 6 ? 8 : 10));

  const byRoot = solveTurnBeam(start, w, beamWidth, maxSteps, game, true, useNnue, allowConvert, allowHeartBreak, opts.scoreGoal);
  if (byRoot.size === 0) {
    return legal.map(c => ({ action: c.action, value: 0, planSteps: [], endState: start }));
  }

  const candidates = [...byRoot.values()]
    .filter(entry => entry.state.rootAction && isLegalCookingAction(legal, entry.state.rootAction))
    .sort((a, b) => b.value - a.value);

  if (candidates.length === 0) {
    return legal.map(c => ({ action: c.action, value: 0, planSteps: [], endState: start }));
  }

  // Reply simulations return ordinary table scores. Don't average those
  // with a count of gifts, printed points or other campaign requirements.
  const wantReplyPlies = opts.scoreGoal ? 0 : opts.replyPlies ?? -1;
  const finalScoreByRoot = new Map<string, number>();
  for (const c of candidates) finalScoreByRoot.set(c.state.rootKey, c.value);

  if (candidates.length > 1 && wantReplyPlies !== 0) {
    const bestOwnVal = candidates[0].value;
    const isExactEndgame = start.recipeDeckCount === 0;
    const marginWindow = isExactEndgame ? 6.5 : (numPlayers === 2 || start.recipeDeckCount <= 2 ? 4.8 : 3.4);
    const maxReplyRoots = numPlayers === 2 ? 5 : numPlayers <= 4 ? 4 : 3;

    const contenders: typeof candidates = [];
    const seenEndHashes = new Set<number>();
    for (const cand of candidates) {
      if (cand.value < bestOwnVal - marginWindow) break;
      const eh = stateHashNum(cand.state);
      if (seenEndHashes.has(eh)) continue;
      seenEndHashes.add(eh);
      contenders.push(cand);
      if (contenders.length >= maxReplyRoots) break;
    }

    if (contenders.length > 1) {
      const seenRecipeNums = new Uint8Array(37);
      for (const p of game.players) {
        for (const r of p.activeRecipes) { const inf = RECIPE_INFO_BY_ID.get(r.id); if (inf) seenRecipeNums[inf.numId] = 1; }
        for (const r of p.completedRecipes) { const inf = RECIPE_INFO_BY_ID.get(r.id); if (inf) seenRecipeNums[inf.numId] = 1; }
      }
      const unseenPool: StaticRecipeInfo[] = [];
      for (const info of STATIC_RECIPES) {
        if (!seenRecipeNums[info.numId]) unseenPool.push(info);
      }

      const deepEndgame = isExactEndgame && numPlayers <= 4;
      const deep2p = numPlayers === 2 && (start.isClassic || start.recipeDeckCount <= 2);
      const defaultPlies = deepEndgame
        ? (numPlayers === 2 ? 4 : Math.min(4, numPlayers))
        : deep2p ? 2 : 1;
      const rolloutPlies = wantReplyPlies > 0 ? wantReplyPlies : defaultPlies;
      const replySamples = opts.replySamples ?? (deepEndgame ? 5 : deep2p ? 4 : (numPlayers === 2 ? 4 : 2));
      const replyWeight = opts.replyWeight ?? (deepEndgame
        ? 0.72
        : numPlayers === 2
          ? (deep2p ? 0.64 : 0.56)
          : numPlayers <= 4 ? 0.36 : 0.24);

      const seed = publicSearchSeed(observation);
      const rng = mulberry32(seed ^ 0x51f15e1d);

      const refills = Array.from({ length: replySamples }, () => {
        const plyRefills = Array.from({ length: rolloutPlies }, () => ({
          rolls: Array.from({ length: 9 }, () => Math.floor(rng() * 8)),
          helperRoll: rng(),
          helperTypeRoll: rng(),
        }));
        const poolCopy = unseenPool.slice();
        const draws: StaticRecipeInfo[] = [];
        const drawCount = Math.min(6, poolCopy.length);
        for (let k = 0; k < drawCount; k++) {
          const pick = k + Math.floor(rng() * (poolCopy.length - k));
          const tmp = poolCopy[k]; poolCopy[k] = poolCopy[pick]; poolCopy[pick] = tmp;
          draws.push(poolCopy[k]);
        }
        return { plyRefills, draws };
      });

      const mySeat = start.actorSeat;
      const innerBeam = deepEndgame ? 6 : deep2p ? 7 : (numPlayers <= 2 ? 6 : 5);
      const innerSteps = deepEndgame ? 6 : deep2p ? 6 : 5;
      const contenderKeys = new Set<string>();
      let bestContenderCombined = -Infinity;
      let shiftSum = 0;

      for (const cand of contenders) {
        contenderKeys.add(cand.state.rootKey);
        const endState = cand.state;
        const enteringParty = endState.recipeDeckCount === 0 && endState.players.some(p => p.activeRecipes.length === 0);

        let combined: number;
        if (enteringParty) {
          combined = cand.value;
        } else {
          let replySum = 0;
          let worstSample = Infinity;
          let bestSample = -Infinity;
          const convBias = w.convertBonusBias < 0
            ? endState.convertMarketWeight * w.convertBonusBias
            : endState.convertCount * w.convertBonusBias;
          const ownAdj = endState.infoBonus - endState.rivalCompletedPenalty + convBias;
          for (let sample = 0; sample < replySamples; sample++) {
            const rf = refills[sample];
            const cursor = { idx: 0 };
            let cur = endState;
            let plyValSum = 0;
            let plyWeightSum = 0;
            let ended = false;
            for (let ply = 0; ply < rolloutPlies; ply++) {
              const pr = rf.plyRefills[ply];
              const nextStart = rolloutPlies >= 2
                ? advanceToNextPlayerTurn(cur, pr.rolls, pr.helperRoll, pr.helperTypeRoll, rf.draws, cursor)
                : advanceToNextPlayerTurn(cur, pr.rolls, pr.helperRoll, pr.helperTypeRoll);
              const replyMap = solveTurnBeam(nextStart, w, innerBeam, innerSteps, null, false, useNnue, allowConvert, allowHeartBreak);
              const bestReply = replyMap.get("_reply");
              if (!bestReply) break;
              cur = bestReply.state;
              const isTerminal = cur.recipeDeckCount === 0 && cur.players.some(p => p.activeRecipes.length === 0);
              const v = evaluateFastPosition(cur.players, mySeat, evalContextFromTurn(cur), w, useNnue);
              if (isTerminal || ply === rolloutPlies - 1) {
                const wt = isTerminal ? 2.0 : 1.25;
                plyValSum += v * wt;
                plyWeightSum += wt;
                ended = true;
                break;
              } else {
                plyValSum += v * 0.55;
                plyWeightSum += 0.55;
              }
            }
            const sampleVal = plyWeightSum > 0
              ? (plyValSum / plyWeightSum) + (ended && deepEndgame ? 0 : ownAdj)
              : cand.value;
            replySum += sampleVal;
            if (sampleVal < worstSample) worstSample = sampleVal;
            if (sampleVal > bestSample) bestSample = sampleVal;
          }
          const meanReply = replySum / replySamples;
          const robustReply = cvarRisk && replySamples >= 3
            ? (bestOwnVal < -8 && start.recipeDeckCount <= 4
                ? 0.88 * meanReply + 0.12 * bestSample
                : 0.84 * meanReply + 0.16 * worstSample)
            : meanReply;
          combined = (1 - replyWeight) * cand.value + replyWeight * robustReply;
        }

        finalScoreByRoot.set(cand.state.rootKey, combined);
        shiftSum += combined - cand.value;
        if (combined > bestContenderCombined) bestContenderCombined = combined;
      }

      // Keep non-contender moves on the same post-reply scale so un-evaluated lower-ranked moves
      // NEVER outrank the evaluated contenders when the opponent has a strong turn!
      const avgShift = shiftSum / contenders.length;
      for (const c of candidates) {
        if (!contenderKeys.has(c.state.rootKey)) {
          finalScoreByRoot.set(c.state.rootKey, Math.min(bestContenderCombined - 0.05, c.value + avgShift));
        }
      }
    }
  }

  // External rankings expose turn snapshots. Preserve recipe ownership across
  // distinct players after sharing read-only recipes during the beam search.
  // Internal callers supply the legal list and only read the ranked plans.
  if (!suppliedLegal) {
    const players = new Set<SimPlayer>();
    for (const { state } of candidates) for (const player of state.players) players.add(player);
    for (const player of players) player.activeRecipes = player.activeRecipes.map(cloneRecipe);
  }

  const ranked: RankedCookingOption[] = candidates.map(c => ({
    action: c.state.rootAction!,
    value: finalScoreByRoot.get(c.state.rootKey) ?? c.value,
    planSteps: c.state.planSteps,
    endState: c.state,
  }));
  ranked.sort((a, b) => b.value - a.value);
  return ranked;
}

export function solveCookingAction(
  observation: PublicObservation,
  game: GameSnapshot,
  weightsOrTable: EvalWeights | RegimeWeightTable = DEFAULT_EVAL_WEIGHTS,
  cache?: TurnPlanCache,
  opts: CookingSearchOptions = {},
): GameAction | null {
  const legal = generateLegalActionCandidates(game);
  if (legal.length === 0) return null;
  if (legal.length === 1) {
    if (cache) { cache.contextKey = ""; cache.queue = []; }
    return legal[0].action;
  }

  // Fast deterministic within-turn plan cache hit!
  // Executes subsequent deterministic steps (before any recipe draw) in 0.02 ms!
  const ctxKey = turnContextKey(game);
  if (cache && cache.contextKey === ctxKey && cache.queue.length > 0) {
    const nextStep = cache.queue.shift()!;
    const materialized = materializeStep(nextStep, game, legal);
    if (materialized) return materialized;
    cache.queue = [];
  }

  const ranked = rankCookingActions(observation, game, weightsOrTable, opts, legal);
  if (ranked.length === 0) return legal[0].action;
  const chosen = ranked[0];

  // Save remaining deterministic planned steps (skip step 0 which we're returning now!)
  if (cache) {
    if (chosen.planSteps.length > 1) {
      cache.contextKey = ctxKey;
      cache.queue = chosen.planSteps.slice(1);
    } else {
      cache.contextKey = "";
      cache.queue = [];
    }
  }

  return chosen.action;
}

// Fast Turn-1 simulation helper for the Opening Draft solver!
// Given an opening observation and a candidate pair [a, b], simulates our Turn 1
// on the ACTUAL visible starting market and returns the resulting end-of-turn position score.
export function simulateOpeningPairTurn1(
  observation: PublicObservation,
  pair: readonly [import("../web/src/game/types").RecipeCard, import("../web/src/game/types").RecipeCard],
  w: EvalWeights,
): number {
  const seat = observation.setupDraft?.playerIndex ?? 0;
  const isClassic = observation.gameMode === "classic";
  const storageLimit = isClassic ? 3 : (observation.extendedStorageMode === "classic" ? 3 : 12);
  const numPlayers = observation.players.length;

  const marketCounts = new Uint8Array(9);
  let marketHelper = -1;
  let marketTotal = 0;
  for (const tok of observation.market) {
    marketTotal++;
    if (tok.kind === "helper") marketHelper = HELPER_TO_IDX[tok.helper];
    else marketCounts[ING_TO_IDX[tok.type]]++;
  }

  const makeSimRecipe = (r: import("../web/src/game/types").RecipeCard): SimRecipe => {
    const info = RECIPE_INFO_BY_ID.get(r.id);
    const openByType = new Uint8Array(8);
    const slotIdsByType: string[][] = [[], [], [], [], [], [], [], []];
    for (const sl of r.slots) {
      const idx = ING_TO_IDX[sl.type];
      openByType[idx]++;
      slotIdsByType[idx].push(sl.slotId);
    }
    return {
      instanceId: r.instanceId,
      id: r.id,
      points: r.points,
      color: COLOR_TO_IDX[r.color],
      heartIn: info ? info.heartIn : HEART_TO_IDX[r.friends[0]],
      heartOut: info ? info.heartOut : HEART_TO_IDX[r.friends[1]],
      totalSlots: r.slots.length,
      openCount: r.slots.length,
      openByType,
      redMask: info ? info.redMask : 0,
      slotIdsByType,
      usedWilds: 0,
    };
  };

  const players: SimPlayer[] = observation.players.map((p, idx) => ({
    uid: p.uid,
    seat: idx,
    score: p.score,
    hearts: 0,
    lastHeartOut: -1,
    completedCount: 0,
    drawnReplacements: 0,
    colorCounts: new Uint8Array(4),
    reserve: new Uint8Array(9),
    reserveTotal: 0,
    activeRecipes: idx === seat
      ? [makeSimRecipe(pair[0]), makeSimRecipe(pair[1])]
      : p.activeRecipes.map(makeSimRecipe),
  }));

  const deckCount = isClassic
    ? numPlayers
    : observation.hiddenCounts.recipes + observation.hiddenCounts.returnedRecipes + (numPlayers - seat);
  const copies = Math.max(1, Math.ceil((numPlayers * 4) / 20));
  const start: TurnState = {
    actorSeat: seat,
    isClassic,
    storageLimit,
    marketCounts,
    marketHelper,
    marketTotal,
    resOld: new Uint8Array(9),
    resPicked: new Uint8Array(9),
    handNormal: new Uint8Array(9),
    stagedReserve: new Uint8Array(9),
    stagedHand: new Uint8Array(9),
    resTotal: 0,
    handTotal: 0,
    stagedCount: 0,
    stagedReserveCount: 0,
    stagedHandCount: 0,
    drawsLeft: 3,
    turnBonusHelper: 0,
    earlierOwnPicked: 0,
    earlierRivalNonRedPicked: 0,
    recipeDeckCount: deckCount,
    lastCompleterIndex: 0,
    players,
    unseen: computeUnseenDeckInfo({ players: observation.players, setupDraft: observation.setupDraft }),
    copies,
    infoBonus: 0,
    rivalCompletedPenalty: 0,
    convertCount: 0,
    convertMarketWeight: 0,
    completedTurn: false,
    rootAction: null,
    rootKey: "",
    planSteps: [],
    planRevealedInfo: true,
  };

  const res = solveTurnBeam(start, w, 10, marketHelper >= 0 ? 10 : 6, null, false);
  const best = res.get("_reply");
  return best ? best.value : 0;
}
