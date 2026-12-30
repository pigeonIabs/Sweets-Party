import { GUEST_LIBRARY } from "../web/src/game/data";
import { countRecipesByColor, scoreGuestForPlayer } from "../web/src/game/logic";
import type { GameAction } from "../web/src/game/types";
import type { PublicObservation } from "../champion-source/policy/fixed/public-game";
import { GUEST_INDEX_BY_ID, finishShare, scoreMargin } from "./eval-model";
import { mulberry32, publicSearchSeed } from "./public-random";

type PickAction = Extract<GameAction, { type: "pickGuest" }>;
type Outcome = { wins: number; margin: number };

const LIB_SIZE = GUEST_LIBRARY.length; // 20

function betterOutcome(a: Outcome, b: Outcome, winTol = 1e-9): boolean {
  const diff = a.wins - b.wins;
  return diff > winTol || (Math.abs(diff) <= winTol && a.margin > b.margin + 1e-9);
}

// Reconstruct exact pack-aware remaining deck pools!
// In logic.ts, guestDeck starts with 1 shuffled copy of GUEST_LIBRARY (20 cards),
// and ensureGuestSupply appends full shuffled copies of GUEST_LIBRARY to the BACK.
// Therefore, the first 20 revealed cards come from Pack 1, next 20 from Pack 2, etc.
// Knowing the active pack boundary gives exact conditional probabilities for top-of-deck draws!
interface PackPools {
  topPack: number[]; // cards remaining in the CURRENT top pack (drawn first!)
  laterPacks: number[][]; // subsequent full packs (each length 20)
  allPool: number[]; // flattened pool for fallback/total counts
}

function buildPackPools(knownIndices: readonly number[], hiddenCount: number): PackPools | null {
  const totalCards = knownIndices.length + hiddenCount;
  const totalPacks = Math.max(1, Math.ceil(totalCards / LIB_SIZE));
  const fullCounts = new Int32Array(LIB_SIZE);
  fullCounts.fill(totalPacks);
  for (const idx of knownIndices) {
    if (idx < 0 || idx >= LIB_SIZE) return null;
    fullCounts[idx]--;
    if (fullCounts[idx] < 0) return null;
  }

  // Exact pack boundary check:
  // If we have revealed `knownCount` cards so far, the top pack has `topPackRem` cards left
  // where `knownCount` falls in pack index `packIdx = Math.floor((knownCount - 1) / 20)` (or 0 if 0).
  const allPool: number[] = [];
  for (let i = 0; i < LIB_SIZE; i++) {
    for (let c = 0; c < fullCounts[i]; c++) allPool.push(i);
  }
  if (allPool.length !== hiddenCount) {
    // Handle edge case where deck wasn't a multiple of 20 (legacy/custom)
    return { topPack: allPool, laterPacks: [], allPool };
  }

  if (totalPacks === 1) {
    return { topPack: allPool, laterPacks: [], allPool };
  }

  // Multi-pack exact decomposition:
  // Cards already seen from earlier packs + current pack.
  // Any card seen `m` times where `m < totalPacks`: the remaining copies belong to
  // the current pack (if `seenInCurrentPack < 1`) and subsequent full packs.
  // Specifically, count how many complete packs have ALREADY been exhausted:
  const packsFullyDrawn = Math.floor(knownIndices.length / LIB_SIZE);
  const laterPackCount = Math.max(0, totalPacks - 1 - packsFullyDrawn);
  // Every card appears once in each later full pack
  const topCounts = new Int32Array(LIB_SIZE);
  let validBoundary = true;
  for (let i = 0; i < LIB_SIZE; i++) {
    topCounts[i] = fullCounts[i] - laterPackCount;
    if (topCounts[i] < 0 || topCounts[i] > 1) {
      validBoundary = false;
      break;
    }
  }
  if (!validBoundary) {
    return { topPack: allPool, laterPacks: [], allPool };
  }

  const topPack: number[] = [];
  for (let i = 0; i < LIB_SIZE; i++) {
    if (topCounts[i] === 1) topPack.push(i);
  }
  const laterPacks: number[][] = [];
  for (let p = 0; p < laterPackCount; p++) {
    laterPacks.push(Array.from({ length: LIB_SIZE }, (_, i) => i));
  }
  return { topPack, laterPacks, allPool };
}

// Exact Expectimax solver for the last 1, 2, or 3 picks of the party!
function solveExactEndgameOutcomes(
  queue: readonly number[],
  open: readonly number[],
  topPool: readonly number[],
  nextPool: readonly number[],
  initialScores: readonly number[],
  cardPoints: readonly Int32Array[],
  choices: readonly number[],
  requiredMargin?: number,
): Outcome[] {
  const rootSeat = queue[0];
  const nPlayers = initialScores.length;
  const scores = Float64Array.from(initialScores);

  // Clean multi-player Expectimax returning full per-player win shares & margins (works for ANY player count!)
  interface MultiOutcome {
    wins: Float64Array;
    margins: Float64Array;
  }

  function terminalOutcome(): MultiOutcome {
    const wins = new Float64Array(nPlayers);
    const margins = new Float64Array(nPlayers);
    let best = -Infinity;
    let second = -Infinity;
    let bestCount = 0;
    for (let p = 0; p < nPlayers; p++) {
      const sc = scores[p];
      if (sc > best) {
        second = best;
        best = sc;
        bestCount = 1;
      } else if (sc === best) {
        bestCount++;
      } else if (sc > second) {
        second = sc;
      }
    }
    const share = 1 / bestCount;
    for (let p = 0; p < nPlayers; p++) {
      if (scores[p] === best) {
        wins[p] = share;
        margins[p] = bestCount > 1 ? 0 : best - second;
      } else {
        wins[p] = 0;
        margins[p] = scores[p] - best;
      }
    }
    // Only the coached player is trying to satisfy the campaign objective.
    // Opponents still play for their own place at the table.
    if (requiredMargin !== undefined) wins[rootSeat] = Number(margins[rootSeat] >= requiredMargin);
    return { wins, margins };
  }

  function isBetterFor(a: MultiOutcome, b: MultiOutcome, seat: number): boolean {
    const dw = a.wins[seat] - b.wins[seat];
    return dw > 1e-10 || (Math.abs(dw) <= 1e-10 && a.margins[seat] > b.margins[seat] + 1e-10);
  }

  function expectimax(
    step: number,
    vis: readonly number[],
    top: readonly number[],
    next: readonly number[],
  ): MultiOutcome {
    const actor = queue[step];
    const isLast = step === queue.length - 1;
    const activePool = top.length > 0 ? top : next;
    const tailPool = top.length > 0 ? next : [];

    // Compress duplicate card IDs in activePool for massive speedup when copies > 1!
    const poolCounts = new Map<number, number>();
    for (let i = 0; i < activePool.length; i++) {
      const c = activePool[i];
      poolCounts.set(c, (poolCounts.get(c) ?? 0) + 1);
    }
    const poolLen = activePool.length;

    let best: MultiOutcome | null = null;

    // 1. Open choices
    for (let vi = 0; vi < vis.length; vi++) {
      const card = vis[vi];
      scores[actor] += cardPoints[actor][card];
      let out: MultiOutcome;
      if (isLast) {
        out = terminalOutcome();
      } else if (poolLen === 0) {
        out = expectimax(step + 1, vis.filter((_, idx) => idx !== vi), [], []);
      } else {
        const remVis = vis.filter((_, idx) => idx !== vi);
        const accWins = new Float64Array(nPlayers);
        const accMargins = new Float64Array(nPlayers);
        for (const [drawCard, count] of poolCounts) {
          const prob = count / poolLen;
          const nextVis = [...remVis, drawCard];
          const nextTop = removeOne(activePool, drawCard);
          const sub = expectimax(step + 1, nextVis, nextTop, tailPool);
          for (let p = 0; p < nPlayers; p++) {
            accWins[p] += sub.wins[p] * prob;
            accMargins[p] += sub.margins[p] * prob;
          }
        }
        out = { wins: accWins, margins: accMargins };
      }
      scores[actor] -= cardPoints[actor][card];
      if (!best || isBetterFor(out, best, actor)) best = out;
    }

    // 2. Blind choice
    if (poolLen > 0) {
      const accWins = new Float64Array(nPlayers);
      const accMargins = new Float64Array(nPlayers);
      for (const [drawCard, count] of poolCounts) {
        const prob = count / poolLen;
        scores[actor] += cardPoints[actor][drawCard];
        let sub: MultiOutcome;
        if (isLast) {
          sub = terminalOutcome();
        } else {
          const nextTop = removeOne(activePool, drawCard);
          sub = expectimax(step + 1, vis, nextTop, tailPool);
        }
        scores[actor] -= cardPoints[actor][drawCard];
        for (let p = 0; p < nPlayers; p++) {
          accWins[p] += sub.wins[p] * prob;
          accMargins[p] += sub.margins[p] * prob;
        }
      }
      const blindOut: MultiOutcome = { wins: accWins, margins: accMargins };
      if (!best || isBetterFor(blindOut, best, actor)) best = blindOut;
    }

    return best ?? terminalOutcome();
  }

  // Evaluate each root choice
  const activePool = topPool.length > 0 ? topPool : nextPool;
  const tailPool = topPool.length > 0 ? nextPool : [];
  const poolCounts = new Map<number, number>();
  for (const c of activePool) poolCounts.set(c, (poolCounts.get(c) ?? 0) + 1);
  const poolLen = activePool.length;
  const isLast = queue.length === 1;

  const outcomes: Outcome[] = [];

  for (let ri = 0; ri < choices.length; ri++) {
    const choice = choices[ri];
    let out: MultiOutcome;

    if (choice < 0) {
      // Blind pick
      const accWins = new Float64Array(nPlayers);
      const accMargins = new Float64Array(nPlayers);
      for (const [drawCard, count] of poolCounts) {
        const prob = count / poolLen;
        scores[rootSeat] += cardPoints[rootSeat][drawCard];
        const sub = isLast
          ? terminalOutcome()
          : expectimax(1, open, removeOne(activePool, drawCard), tailPool);
        scores[rootSeat] -= cardPoints[rootSeat][drawCard];
        for (let p = 0; p < nPlayers; p++) {
          accWins[p] += sub.wins[p] * prob;
          accMargins[p] += sub.margins[p] * prob;
        }
      }
      out = { wins: accWins, margins: accMargins };
    } else {
      const card = open[choice];
      scores[rootSeat] += cardPoints[rootSeat][card];
      if (isLast) {
        out = terminalOutcome();
      } else if (poolLen === 0) {
        out = expectimax(1, open.filter((_, idx) => idx !== choice), [], []);
      } else {
        const remVis = open.filter((_, idx) => idx !== choice);
        const accWins = new Float64Array(nPlayers);
        const accMargins = new Float64Array(nPlayers);
        for (const [drawCard, count] of poolCounts) {
          const prob = count / poolLen;
          const sub = expectimax(1, [...remVis, drawCard], removeOne(activePool, drawCard), tailPool);
          for (let p = 0; p < nPlayers; p++) {
            accWins[p] += sub.wins[p] * prob;
            accMargins[p] += sub.margins[p] * prob;
          }
        }
        out = { wins: accWins, margins: accMargins };
      }
      scores[rootSeat] -= cardPoints[rootSeat][card];
    }

    outcomes.push({ wins: out.wins[rootSeat], margin: out.margins[rootSeat] });
  }

  return outcomes;
}

function removeOne(arr: readonly number[], val: number): number[] {
  const out: number[] = [];
  let removed = false;
  for (let i = 0; i < arr.length; i++) {
    if (!removed && arr[i] === val) {
      removed = true;
      continue;
    }
    out.push(arr[i]);
  }
  return out;
}

export interface PartySearchOptions {
  /** Campaign coach only. A tie or a lead below this value means retry. */
  requiredMargin?: number;
  samples?: number;
  exactMaxPlies?: number;
  denialWeight?: number;
  greedyOnly?: boolean;
  blindRiskAversion?: number;
}

export interface RankedPartyOption {
  action: PickAction;
  choiceIndex: number; // -1 for blind
  ungraded?: boolean;
  immediatePoints: number;
  winProb: number;
  expectedMargin: number;
  nextRivalSeat: number;
  nextRivalGain: number;
  blindMean: number;
}

export function rankPartyGuestActions(
  observation: PublicObservation,
  actions: readonly GameAction[],
  opts: PartySearchOptions = {},
): RankedPartyOption[] {
  const roots = actions.filter((action): action is PickAction => action.type === "pickGuest");
  if (roots.length === 0) return [];
  const { players, openGuests, hiddenCounts, partyQueue, partyCursor } = observation;
  const maxRemaining = hiddenCounts.guests + openGuests.length;
  const queue = partyQueue.slice(partyCursor, partyCursor + maxRemaining);
  if (queue.length === 0) {
    return roots.map(r => ({ action: r, choiceIndex: -1, immediatePoints: 0, winProb: 0, expectedMargin: 0, nextRivalSeat: -1, nextRivalGain: 0, blindMean: 0 }));
  }

  const seat = queue[0];
  const nPlayers = players.length;
  const open = openGuests.map(g => GUEST_INDEX_BY_ID.get(g.id) ?? -1);
  const known: number[] = [...open];
  for (const p of players) {
    for (const g of p.guests) known.push(GUEST_INDEX_BY_ID.get(g.id) ?? -1);
  }
  const pools = known.includes(-1) ? null : buildPackPools(known, hiddenCounts.guests);

  const initialScores = new Int32Array(nPlayers);
  const cardPoints: Int32Array[] = players.map((p, idx) => {
    const counts = countRecipesByColor(p.completedRecipes);
    let gScore = 0;
    for (const g of p.guests) gScore += scoreGuestForPlayer(p, g, counts);
    // A resumed party may already include a subtotal. Match stageStatus
    // when reconstructing each public score for a campaign comparison.
    initialScores[idx] = p.score + gScore - (opts.requiredMargin !== undefined ? p.guestScore : 0);
    const pts = new Int32Array(LIB_SIZE);
    for (let i = 0; i < LIB_SIZE; i++) {
      pts[i] = scoreGuestForPlayer(p, GUEST_LIBRARY[i], counts);
    }
    return pts;
  });

  const choices = roots.map(r =>
    r.guestId === "blind" ? -1 : openGuests.findIndex(g => g.instanceId === r.guestId),
  );

  // Next rival in queue (for denial metadata & coaching!)
  let nextRivalSeat = -1;
  for (let k = 1; k < Math.min(queue.length, 4); k++) {
    if (queue[k] !== seat) { nextRivalSeat = queue[k]; break; }
  }
  const blindMean = pools && pools.topPack.length > 0
    ? pools.topPack.reduce((s, c) => s + cardPoints[seat][c], 0) / pools.topPack.length
    : (pools && pools.allPool.length > 0 ? pools.allPool.reduce((s, c) => s + cardPoints[seat][c], 0) / pools.allPool.length : 0);

  const computeMeta = (ri: number) => {
    const ch = choices[ri];
    const immediatePoints = ch < 0 ? blindMean : cardPoints[seat][open[ch]];
    let nextRivalGain = 0;
    if (ch >= 0 && nextRivalSeat >= 0) {
      const nrPts = cardPoints[nextRivalSeat];
      const nrMean = pools && pools.allPool.length > 0
        ? pools.allPool.reduce((s, c) => s + nrPts[c], 0) / pools.allPool.length
        : 0;
      let nrAlt = nrMean;
      for (let oi = 0; oi < open.length; oi++) {
        if (oi !== ch && nrPts[open[oi]] > nrAlt) nrAlt = nrPts[open[oi]];
      }
      nextRivalGain = Math.max(0, nrPts[open[ch]] - nrAlt);
    }
    return { ch, immediatePoints, nextRivalGain };
  };

  if (!pools || (roots.length === 1 && opts.requiredMargin === undefined)) {
    return roots.map((r, ri) => {
      const m = computeMeta(ri);
      return { action: r, choiceIndex: m.ch, ungraded: true, immediatePoints: m.immediatePoints, winProb: 0.5, expectedMargin: m.immediatePoints, nextRivalSeat, nextRivalGain: m.nextRivalGain, blindMean };
    });
  }

  // Greedy / low-tier difficulty mode (Sweet Breeze, Mild Stroll, Zesty Expedition, Spicy Adventure)
  if (opts.greedyOnly) {
    const denyW = opts.denialWeight ?? 0;
    const blindBias = -(opts.blindRiskAversion ?? 0);
    const scored = roots.map((r, ri) => {
      const m = computeMeta(ri);
      const val = m.immediatePoints + (m.ch < 0 ? blindBias : denyW * m.nextRivalGain);
      return {
        action: r,
        choiceIndex: m.ch,
        immediatePoints: m.immediatePoints,
        winProb: 0.5,
        expectedMargin: val,
        nextRivalSeat,
        nextRivalGain: m.nextRivalGain,
        blindMean,
      };
    });
    scored.sort((a, b) => b.expectedMargin - a.expectedMargin);
    return scored;
  }

  const exactMaxPlies = opts.exactMaxPlies ?? 3;
  // EXACT Expectimax for 1-ply, 2-ply, and (when deck small enough) 3-ply endgames!
  if (
    (queue.length === 1 && exactMaxPlies >= 1) ||
    (queue.length === 2 && exactMaxPlies >= 2) ||
    (queue.length === 3 && exactMaxPlies >= 3 && pools.topPack.length <= 14)
  ) {
    const exactOutcomes = solveExactEndgameOutcomes(
      queue,
      open,
      pools.topPack,
      pools.laterPacks[0] ?? [],
      Array.from(initialScores),
      cardPoints,
      choices,
      opts.requiredMargin,
    );
    const ranked: RankedPartyOption[] = roots.map((r, ri) => {
      const m = computeMeta(ri);
      return {
        action: r,
        choiceIndex: m.ch,
        immediatePoints: m.immediatePoints,
        winProb: exactOutcomes[ri].wins,
        expectedMargin: exactOutcomes[ri].margin,
        nextRivalSeat,
        nextRivalGain: m.nextRivalGain,
        blindMean,
      };
    });
    ranked.sort((a, b) => {
      const dw = b.winProb - a.winProb;
      if (Math.abs(dw) > 1e-9) return dw;
      return b.expectedMargin - a.expectedMargin;
    });
    return ranked;
  }

  // High-precision pack-aware paired Monte Carlo rollout!
  const defaultSamples = Math.max(64, Math.min(180, Math.floor(2400 / Math.max(4, queue.length))));
  const samples = opts.samples ?? defaultSamples;
  const seatDenialWeight = opts.denialWeight ?? 0.48;
  const seed = publicSearchSeed(observation);
  const rng = mulberry32(seed ^ 0x9e3779b1);

  // Precompute total remaining picks per player
  const initialPicks = new Int32Array(nPlayers);
  for (let i = 0; i < queue.length; i++) initialPicks[queue[i]]++;

  // Precompute initial hidden point sums (top pack + all packs)
  const initHiddenSum = new Float64Array(nPlayers);
  for (let p = 0; p < nPlayers; p++) {
    let s = 0;
    for (let i = 0; i < pools.allPool.length; i++) s += cardPoints[p][pools.allPool[i]];
    initHiddenSum[p] = s;
  }

  const wins = new Float64Array(roots.length);
  const margins = new Float64Array(roots.length);

  const deck = new Int32Array(pools.allPool.length);
  const total = new Int32Array(nPlayers);
  const remPicks = new Int32Array(nPlayers);
  const remHiddenSum = new Float64Array(nPlayers);
  const vis = new Int32Array(3);

  for (let sample = 0; sample < samples; sample++) {
    // Pack-aware shuffle: shuffle topPack into deck[0..topLen), then each laterPack into subsequent slices!
    let offset = 0;
    for (let i = 0; i < pools.topPack.length; i++) deck[offset + i] = pools.topPack[i];
    for (let i = pools.topPack.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = deck[offset + i]; deck[offset + i] = deck[offset + j]; deck[offset + j] = tmp;
    }
    offset += pools.topPack.length;
    for (let lp = 0; lp < pools.laterPacks.length; lp++) {
      const pack = pools.laterPacks[lp];
      for (let i = 0; i < pack.length; i++) deck[offset + i] = pack[i];
      for (let i = pack.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        const tmp = deck[offset + i]; deck[offset + i] = deck[offset + j]; deck[offset + j] = tmp;
      }
      offset += pack.length;
    }

    const deckLen = deck.length;

    for (let ri = 0; ri < choices.length; ri++) {
      total.set(initialScores);
      remPicks.set(initialPicks);
      remHiddenSum.set(initHiddenSum);
      let visLen = open.length;
      for (let i = 0; i < visLen; i++) vis[i] = open[i];
      let drawn = 0;

      for (let step = 0; step < queue.length; step++) {
        const actor = queue[step];
        const hiddenLeft = deckLen - drawn;
        let sel = choices[ri];

        if (step > 0) {
          const actorPts = cardPoints[actor];
          const blindMean = hiddenLeft > 0 ? remHiddenSum[actor] / hiddenLeft : -1e9;

          // Identify actor's biggest threatening rival among upcoming pickers
          let bestThreat = -1;
          let bestThreatProj = -1e9;
          const actorProj = total[actor] + remPicks[actor] * Math.max(0, blindMean);
          for (let p = 0; p < nPlayers; p++) {
            if (p === actor) continue;
            const pMean = hiddenLeft > 0 ? remHiddenSum[p] / hiddenLeft : 0;
            const proj = total[p] + remPicks[p] * Math.max(0, pMean);
            if (proj > bestThreatProj) {
              bestThreatProj = proj;
              bestThreat = p;
            }
          }

          // Check next rival in queue (for immediate denial!)
          let nextRival = -1;
          for (let k = step + 1; k < Math.min(queue.length, step + 4); k++) {
            if (queue[k] !== actor) { nextRival = queue[k]; break; }
          }

          // When on our last pick and every visible card guarantees a loss against an already-finished leader,
          // prefer blind draw for comeback upside!
          const isActorsLastPick = remPicks[actor] === 1;
          let maxFinishedRival = -1e9;
          for (let p = 0; p < nPlayers; p++) {
            if (p !== actor && remPicks[p] === 0 && total[p] > maxFinishedRival) maxFinishedRival = total[p];
          }
          let bestVal = blindMean;
          if (isActorsLastPick && actorProj < bestThreatProj - 1 && hiddenLeft > 0) {
            bestVal = blindMean + 0.45;
          }
          const requiredLead = actor === seat ? opts.requiredMargin ?? 0 : 0;
          // At the final invitation a guaranteed clear beats gambling on
          // a higher average. With no qualifying visible card, keep blind.
          if (requiredLead > 0 && step === queue.length - 1) bestVal = -Infinity;
          sel = -1;

          const denialWeight = actor === seat ? seatDenialWeight : (sample % 3 === 0 ? 0.15 : 0.42);
          for (let vi = 0; vi < visLen; vi++) {
            const card = vis[vi];
            if (isActorsLastPick && hiddenLeft > 0 && total[actor] + actorPts[card] < maxFinishedRival + requiredLead) {
              continue; // Guaranteed loss vs already-finished leader -> keep blind draw alive!
            }
            let v = actorPts[card];
            // Denial value against next rival (weighted by how close that rival is to winning!)
            if (nextRival >= 0 && denialWeight > 0) {
              const nrPts = cardPoints[nextRival];
              const nrMean = hiddenLeft > 0 ? remHiddenSum[nextRival] / hiddenLeft : 0;
              let nrAlt = nrMean;
              for (let oj = 0; oj < visLen; oj++) {
                if (oj !== vi && nrPts[vis[oj]] > nrAlt) nrAlt = nrPts[vis[oj]];
              }
              const nrGain = nrPts[card] - nrAlt;
              if (nrGain > 0) {
                const nrProj = total[nextRival] + remPicks[nextRival] * Math.max(0, nrMean);
                const gap = Math.abs(actorProj - nrProj);
                const closeness = 1 / (1 + gap / 10);
                // Extra weight if nextRival IS our top threat!
                const mult = nextRival === bestThreat ? 1.25 : 0.65;
                v += denialWeight * mult * closeness * nrGain;
              }
            }
            if (v > bestVal + 1e-9) {
              bestVal = v;
              sel = vi;
            }
          }
        }

        let picked: number;
        if (sel < 0) {
          picked = deck[drawn++];
          for (let p = 0; p < nPlayers; p++) remHiddenSum[p] -= cardPoints[p][picked];
        } else {
          picked = vis[sel];
          vis[sel] = vis[visLen - 1];
          visLen--;
          while (visLen < 3 && drawn < deckLen) {
            const nc = deck[drawn++];
            for (let p = 0; p < nPlayers; p++) remHiddenSum[p] -= cardPoints[p][nc];
            vis[visLen++] = nc;
          }
        }
        total[actor] += cardPoints[actor][picked];
        remPicks[actor]--;
      }

      // Compute finish share & margin directly without allocating
      let best = -Infinity;
      let second = -Infinity;
      let count = 0;
      for (let p = 0; p < nPlayers; p++) {
        const sc = total[p];
        if (sc > best) { second = best; best = sc; count = 1; }
        else if (sc === best) count++;
        else if (sc > second) second = sc;
      }
      const margin = total[seat] === best ? (count > 1 ? 0 : best - second) : total[seat] - best;
      margins[ri] += margin;
      wins[ri] += opts.requiredMargin !== undefined
        ? Number(margin >= opts.requiredMargin)
        : total[seat] === best ? 1 / count : 0;
    }
  }

  const winTol = opts.requiredMargin !== undefined ? 1e-9 : 0.002;
  const ranked: RankedPartyOption[] = roots.map((r, ri) => {
    const m = computeMeta(ri);
    return {
      action: r,
      choiceIndex: m.ch,
      immediatePoints: m.immediatePoints,
      winProb: wins[ri] / samples,
      expectedMargin: margins[ri] / samples,
      nextRivalSeat,
      nextRivalGain: m.nextRivalGain,
      blindMean,
    };
  });
  ranked.sort((a, b) => {
    const dw = b.winProb - a.winProb;
    if (Math.abs(dw) > winTol) return dw;
    return b.expectedMargin - a.expectedMargin;
  });
  return ranked;
}

export function choosePartyGuestAction(
  observation: PublicObservation,
  actions: readonly GameAction[],
  opts: PartySearchOptions = {},
): GameAction | null {
  const ranked = rankPartyGuestActions(observation, actions, opts);
  return ranked[0]?.action ?? null;
}
