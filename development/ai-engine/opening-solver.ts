import type { GameAction, HelperType, RecipeCard } from "../web/src/game/types";
import type { PublicObservation } from "../champion-source/policy/fixed/public-game";
import {
  COLOR_TO_IDX,
  DEFAULT_EVAL_WEIGHTS,
  HEART_TO_IDX,
  ING_TO_IDX,
  RECIPE_INFO_BY_ID,
  computeUnseenDeckInfo,
  detectRegime,
  expectedPartyScoreFloat,
  marginalHeartValue,
  type EvalWeights,
  type RegimeWeightTable,
} from "./eval-model";
import { simulateOpeningPairTurn1 } from "./fast-turn-solver";

export interface OpeningSearchOptions {
  useTurn1Sim?: boolean;
  heartWeight?: number;
  colorWeight?: number;
  redMagnetWeight?: number;
  preferShort?: number;
  preferHighPoints?: number;
}

export interface RankedOpeningOption {
  action: Extract<GameAction, { type: "autoChooseOpeningCards" }>;
  pair: [RecipeCard, RecipeCard];
  returned: RecipeCard;
  score: number;
  linkAB: boolean;
  linkBA: boolean;
  sameColor: boolean;
  lololo: boolean;
  canFinishAT1: boolean;
  canFinishBT1: boolean;
  jointMatch: number;
  redCount: number;
  clashCount: number;
  expectedHeartPts: number;
  turnOneValue: number;
  nextHeartChance: number;
  guestValue: number;
}

export function rankOpeningDraftActions(
  observation: PublicObservation,
  weightsOrTable: EvalWeights | RegimeWeightTable = DEFAULT_EVAL_WEIGHTS,
  opts: OpeningSearchOptions = {},
): RankedOpeningOption[] {
  const choices = observation.setupDraft?.choices;
  if (!choices || choices.length < 2) return [];
  if (choices.length === 2) {
    return [{
      action: { type: "autoChooseOpeningCards", cardIds: [choices[0].instanceId, choices[1].instanceId] },
      pair: [choices[0], choices[1]],
      returned: choices[0],
      score: 0,
      linkAB: false,
      linkBA: false,
      sameColor: choices[0].color === choices[1].color,
      lololo: false,
      canFinishAT1: false,
      canFinishBT1: false,
      jointMatch: 0,
      redCount: 0,
      clashCount: 0,
      expectedHeartPts: 0,
      turnOneValue: 0,
      nextHeartChance: 0,
      guestValue: 0,
    }];
  }

  const useTurn1Sim = opts.useTurn1Sim ?? true;
  const heartMult = opts.heartWeight ?? 1.0;
  const colorMult = opts.colorWeight ?? 1.0;
  const redMagMult = opts.redMagnetWeight ?? 1.0;
  const shortMult = opts.preferShort ?? 1.0;
  const ptsMult = opts.preferHighPoints ?? 1.0;

  const numPlayers = observation.players.length;
  const isClassic = observation.gameMode === "classic";
  const w: EvalWeights = "guestScale" in weightsOrTable
    ? weightsOrTable
    : weightsOrTable[detectRegime(isClassic, numPlayers)];
  const seat = observation.setupDraft!.playerIndex;
  const unseen = computeUnseenDeckInfo({ players: observation.players, setupDraft: observation.setupDraft });

  // Count visible starting market ingredients & check if a helper is on the starting board
  const mktCounts = new Uint8Array(9);
  let startingHelper: HelperType | undefined;
  for (const tok of observation.market) {
    if (tok.kind === "helper") {
      startingHelper = tok.helper;
    } else {
      mktCounts[ING_TO_IDX[tok.type]]++;
    }
  }

  // Track already-drafted rival colors & Turn-1 ingredient demand from earlier seats!
  const rivalDraftColors = new Uint8Array(4);
  const earlierDemand = new Uint8Array(8);
  for (let p = 0; p < numPlayers; p++) {
    if (p === seat) continue;
    for (const r of observation.players[p].activeRecipes) {
      rivalDraftColors[COLOR_TO_IDX[r.color]]++;
      if (p < seat) {
        for (const sl of r.slots) earlierDemand[ING_TO_IDX[sl.type]]++;
      }
    }
  }
  const availMktForSeat = new Uint8Array(9);
  for (let t = 0; t < 8; t++) {
    // Expect earlier seats to take ~55% of their overlapping starting-market needs before our Turn 1
    availMktForSeat[t] = seat === 0 ? mktCounts[t] : Math.max(0, mktCounts[t] - Math.min(mktCounts[t], Math.round(earlierDemand[t] * 0.55)));
  }
  availMktForSeat[8] = mktCounts[8];

  // Estimate expected final quota & copies for guest scoring
  const totalDeckRecipes = isClassic ? numPlayers * 3 : 36;
  const avgRecipesPerPlayer = totalDeckRecipes / numPlayers;
  const projFinalQuota = Math.min(12, 3 + Math.min(4, avgRecipesPerPlayer * 0.30));
  const copies = Math.max(1, Math.ceil((numPlayers * projFinalQuota) / 20));

  // How much the current visible market matters to us (seat 0 acts first on Turn 1!)
  // Note: in local/benchmark games, confirmOpeningChoice picks a random human or seat 0 when all AI.
  const marketWeight = seat === 0 ? 1.0 : seat === 1 ? 0.55 : 0.30;
  const helper = seat === 0 ? startingHelper : undefined;
  const turn1Wilds = helper === "bandana" ? 2 : 0;
  let turn1Picks = 3;
  if (isClassic && helper) turn1Picks--;
  if (helper === "dedede" || (isClassic && helper === "meta")) turn1Picks += 3;
  if (helper === "kirby") turn1Picks = 8;

  const results: RankedOpeningOption[] = [];

  const pairs: Array<[number, number, number]> = [
    [0, 1, 2],
    [0, 2, 1],
    [1, 2, 0],
  ];

  for (const [i, j, k] of pairs) {
    const a = choices[i];
    const b = choices[j];
    const ret = choices[k];
    const ia = RECIPE_INFO_BY_ID.get(a.id);
    const ib = RECIPE_INFO_BY_ID.get(b.id);
    const ir = RECIPE_INFO_BY_ID.get(ret.id);

    const colA = COLOR_TO_IDX[a.color];
    const colB = COLOR_TO_IDX[b.color];
    const hInA = ia ? ia.heartIn : HEART_TO_IDX[a.friends[0]];
    const hOutA = ia ? ia.heartOut : HEART_TO_IDX[a.friends[1]];
    const hInB = ib ? ib.heartIn : HEART_TO_IDX[b.friends[0]];
    const hOutB = ib ? ib.heartOut : HEART_TO_IDX[b.friends[1]];
    const slotsA = a.slots.length;
    const slotsB = b.slots.length;

    // 1. Direct points + recipe efficiency (points per ingredient!)
    const totalPoints = a.points + b.points;
    const totalSlots = slotsA + slotsB;
    const efficiency = totalPoints / Math.max(2, totalSlots);
    // In Extended 5-8p (only 4-6 turns!), 5-slot cards rarely finish without red help!
    const slotPenalty = isClassic
      ? totalSlots * 0.52
      : numPlayers >= 6
        ? totalSlots * 1.25
        : numPlayers >= 4
          ? totalSlots * 1.05
          : totalSlots * 0.85;

    // 2. Exact color synergy at projected final quota!
    const cc = [0, 0, 0, 0];
    cc[colA]++;
    cc[colB]++;
    // Project future recipes of same color slightly in Extended to capture convexity
    const guestBase = expectedPartyScoreFloat(cc[0], cc[1], cc[2], cc[3], projFinalQuota, copies);
    // Bonus for same-color pair (especially yellow/brown which have 6 guests vs 4 for pink/blue!)
    const sameColorBonus = colA === colB ? (isClassic ? 1.8 : 2.6) : 0;
    // Pink+Blue Lololo synergy
    const lololoBonus = ((colA === 0 && colB === 1) || (colA === 1 && colB === 0)) ? 1.2 : 0;

    // 3. Heart link valuation!
    const linkAB = hOutA === hInB;
    const linkBA = hOutB === hInA;
    const heartUnit = marginalHeartValue(
      Math.min(10, cc[0] + (isClassic ? 0 : Math.round(avgRecipesPerPlayer * 0.25))),
      Math.min(10, cc[1] + (isClassic ? 0 : Math.round(avgRecipesPerPlayer * 0.25))),
      Math.min(10, cc[2] + (isClassic ? 0 : Math.round(avgRecipesPerPlayer * 0.25))),
      Math.min(10, cc[3] + (isClassic ? 0 : Math.round(avgRecipesPerPlayer * 0.25))),
      projFinalQuota,
      copies,
    );
    let heartVal = 0;
    if (linkAB && linkBA) {
      // Mutual heart loop: guaranteed heart in EITHER completion order!
      heartVal = w.heartScale * Math.max(3.2, heartUnit) * 1.12;
    } else if (linkAB || linkBA) {
      // One-way heart link: guaranteed heart if completed in order!
      heartVal = w.heartScale * Math.max(2.8, heartUnit) * 0.92;
    }
    // Outgoing heart quality against unseen deck (matters when deck > 0)
    const bestExitProb = linkAB
      ? unseen.heartInProb[hOutB]
      : linkBA
        ? unseen.heartInProb[hOutA]
        : Math.max(unseen.heartInProb[hOutA], unseen.heartInProb[hOutB]);
    heartVal += bestExitProb * heartUnit * (isClassic ? 0.25 : 0.55);

    // 4. Visible starting market match & Turn-1 completion check (adjusted for earlier seats' demand!)
    const matchA = countMarketMatch(a, availMktForSeat, turn1Wilds);
    const matchB = countMarketMatch(b, availMktForSeat, turn1Wilds);
    const canFinishAT1 = matchA >= slotsA && slotsA <= turn1Picks + turn1Wilds;
    const canFinishBT1 = matchB >= slotsB && slotsB <= turn1Picks + turn1Wilds;

    // Joint match across both recipes from starting market
    const jointReq = new Uint8Array(8);
    for (const s of a.slots) jointReq[ING_TO_IDX[s.type]]++;
    for (const s of b.slots) jointReq[ING_TO_IDX[s.type]]++;
    let jointMatch = 0;
    let maxTypeNeed = 0;
    let overConcentrated = 0;
    for (let t = 0; t < 8; t++) {
      jointMatch += Math.min(jointReq[t], availMktForSeat[t]);
      if (jointReq[t] > maxTypeNeed) maxTypeNeed = jointReq[t];
      if (jointReq[t] >= 3) overConcentrated += jointReq[t] - 2;
    }

    // Color contention penalty against already-drafted rival opening colors (biggest in 2p!)
    const colorClashPen = !isClassic
      ? ((rivalDraftColors[colA] > 0 ? rivalDraftColors[colA] : 0) + (rivalDraftColors[colB] > 0 ? rivalDraftColors[colB] : 0))
        * (numPlayers === 2 ? 0.85 : 0.30 / Math.max(1, copies))
      : 0;

    let marketScore = (jointMatch * 0.95 + (canFinishAT1 ? 2.6 + a.points * 0.25 : 0) + (canFinishBT1 ? 2.6 + b.points * 0.25 : 0)) * marketWeight;
    // Extra synergy if the recipe that finishes on Turn 1 is ALSO the first link of our heart chain!
    if ((canFinishAT1 && linkAB) || (canFinishBT1 && linkBA)) {
      marketScore += 1.6 * marketWeight;
    }
    // Penalize heavy single-ingredient bottleneck (e.g., needing 3-4 of one ingredient not in market)
    const bottlePenalty = overConcentrated * (isClassic ? 0.9 : 0.45);

    // 5. In Classic mode, the returned card goes straight into the tiny recipeDeck!
    // Slightly prefer NOT returning an ultra-high-point easy card to rivals in Classic 2p.
    let returnPenalty = 0;
    if (isClassic && ir) {
      returnPenalty = (ir.points / Math.max(2, ir.totalSlots)) * 0.65;
    }

    // 6. In 3-8 player games, opening recipes with RED requirement slots act as magnets
    // that attract free +3 placements from other players!
    const redMagnetBonus = numPlayers >= 3
      ? ((ia?.redCount ?? 0) + (ib?.redCount ?? 0)) * (0.72 * Math.min(2.0, (numPlayers - 2) * 0.42))
      : 0;

    // 7. Exact Turn-1 simulation on the visible starting market!
    // Directly captures Dedede/Kirby/Bandana explosions, exact Turn-1 completions, and heart setups!
    const turn1SimVal = useTurn1Sim ? simulateOpeningPairTurn1(observation, [a, b], w) : 0;
    const turn1Weight = seat === 0 ? 0.55 : seat === 1 ? 0.30 : 0.15;

    const score =
      totalPoints * 0.95 * ptsMult +
      efficiency * 1.2 -
      slotPenalty * shortMult +
      w.guestScale * guestBase * 0.65 * colorMult +
      sameColorBonus * colorMult +
      lololoBonus * colorMult +
      heartVal * heartMult +
      marketScore * 0.55 +
      turn1SimVal * turn1Weight +
      redMagnetBonus * redMagMult -
      colorClashPen -
      bottlePenalty -
      returnPenalty;

    results.push({
      action: { type: "autoChooseOpeningCards", cardIds: [a.instanceId, b.instanceId] },
      pair: [a, b],
      returned: ret,
      score,
      linkAB,
      linkBA,
      sameColor: colA === colB,
      lololo: (colA === 0 && colB === 1) || (colA === 1 && colB === 0),
      canFinishAT1,
      canFinishBT1,
      jointMatch,
      redCount: (ia?.redCount ?? 0) + (ib?.redCount ?? 0),
      clashCount: (rivalDraftColors[colA] > 0 ? 1 : 0) + (rivalDraftColors[colB] > 0 ? 1 : 0),
      expectedHeartPts: Math.max(3, heartUnit),
      turnOneValue: turn1SimVal,
      nextHeartChance: bestExitProb,
      guestValue: guestBase,
    });
  }

  results.sort((x, y) => y.score - x.score);
  return results;
}

// Score an opening pair (a, b) given the third returned card (ret), the visible starting market,
// seat position, mode, and player count.
export function chooseOpeningDraftAction(
  observation: PublicObservation,
  weightsOrTable: EvalWeights | RegimeWeightTable = DEFAULT_EVAL_WEIGHTS,
  opts: OpeningSearchOptions = {},
): GameAction | null {
  const ranked = rankOpeningDraftActions(observation, weightsOrTable, opts);
  return ranked[0]?.action ?? null;
}

function countMarketMatch(recipe: RecipeCard, mktCounts: Uint8Array, extraWilds: number): number {
  const req = new Uint8Array(8);
  for (const s of recipe.slots) req[ING_TO_IDX[s.type]]++;
  let matched = 0;
  for (let t = 0; t < 8; t++) matched += Math.min(req[t], mktCounts[t]);
  return Math.min(recipe.slots.length, matched + mktCounts[8] + extraWilds);
}
