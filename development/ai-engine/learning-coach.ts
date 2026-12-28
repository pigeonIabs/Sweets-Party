import { observeGame } from "../champion-source/policy/fixed/public-game";
import { canonicalHeartColors } from "../web/src/game/data";
import { generateLegalActionCandidates } from "../web/src/game/legalActions";
import { activePlayer, INGREDIENT_ORDER } from "../web/src/game/logic";
import type {
  GameAction,
  GameSnapshot,
  HeartColor,
  RecipeCard,
  SweetColor,
} from "../web/src/game/types";
import {
  DEFAULT_REGIME_WEIGHTS,
  HEART_TO_IDX,
} from "./eval-model";
import { rankCookingActions } from "./fast-turn-solver";
import { cookingReviews, partyReview, unsearchedReview } from "./coach-review";
import type { CoachReview } from "../web/src/game/coachComparison";
import { rankOpeningDraftActions, type RankedOpeningOption } from "./opening-solver";
import { openingComparisons } from "./opening-comparison";
import { rankPartyGuestActions } from "./party-solver";

export interface CoachOption {
  review?: CoachReview;
  action: GameAction;
  actionKey: string;
  rank: number;
  score: number;
  scoreGapFromBest: number;
  reasons: string[];
  comparisons?: ReturnType<typeof openingComparisons>;
}

const HEART_LABELS = ["Bronto Burt", "Waddle Dee", "Cappy", "Bouncy"] as const;
const COLOR_LABELS: Record<SweetColor, string> = {
  pink: "Pink",
  blue: "Blue",
  yellow: "Yellow",
  brown: "Brown",
};

function stableValue(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map((entry) => stableValue(entry)).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, entry]) => entry !== undefined)
      .sort(([left], [right]) => left.localeCompare(right));
    return `{${entries.map(([key, entry]) => `${JSON.stringify(key)}:${stableValue(entry)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

function heartLabel(h: HeartColor): string {
  return HEART_LABELS[HEART_TO_IDX[h]] ?? "Friendship";
}

function describeOpeningReasons(
  game: GameSnapshot,
  opt: RankedOpeningOption,
  runnerUp: RankedOpeningOption | undefined,
): string[] {
  const [a, b] = opt.pair;
  const reasons: string[] = [];
  const totalPts = a.points + b.points;
  const totalSlots = a.slots.length + b.slots.length;
  const sweet = (card: RecipeCard) => `${card.name} (${card.points} ${card.points === 1 ? "pt" : "pts"})`;
  const pair = `${sweet(a)} and ${sweet(b)}`;

  if (opt.linkAB && opt.linkBA) {
    reasons.push(
      `Finish ${pair} back to back in either order to earn a friendship heart and invite an extra guest.`,
    );
  } else if (opt.linkAB || opt.linkBA) {
    const first = opt.linkAB ? a : b;
    const second = opt.linkAB ? b : a;
    const h = heartLabel(canonicalHeartColors(first)[1]);
    reasons.push(
      `Finish ${sweet(first)} and then ${sweet(second)} back to back. Their ${h} heart lets you invite an extra guest.`,
    );
  } else if (opt.sameColor) {
    const col = COLOR_LABELS[a.color];
    reasons.push(
      `Finish ${pair} for ${totalPts} points. Both count toward each ${col} guest’s score at the party.`,
    );
  } else if (opt.lololo) {
    reasons.push(
      `Finish ${pair} for ${totalPts} points. Invite Lololo & Lalala to score 5 more for this pink and blue pair.`,
    );
  } else {
    reasons.push(
      `${pair} are worth ${totalPts} points for ${totalSlots} ingredients.` +
      (opt.jointMatch ? ` The center already matches ${opt.jointMatch} of those slots.` : ""),
    );
  }

  if ((opt.returned.points === a.points || opt.returned.points === b.points)
      && new Set(INGREDIENT_ORDER).size === INGREDIENT_ORDER.length) {
    reasons[0] += ` Each regular ingredient has the same 1 in ${INGREDIENT_ORDER.length} refill odds.`;
  }
  const extraDetails: string[] = [];
  if (opt.canFinishAT1 || opt.canFinishBT1) {
    const finishName = opt.canFinishAT1 ? a.name : b.name;
    extraDetails.push(`The starting center already holds enough ingredients to complete ${finishName} on Turn 1.`);
  } else if (opt.jointMatch >= 3) {
    extraDetails.push(`The visible center board already matches ${opt.jointMatch} of your opening slots, giving you a fast start without relying on lucky refills.`);
  }
  if (game.players.length >= 3 && opt.redCount >= 2) {
    extraDetails.push(`These sweets carry ${opt.redCount} red requirement slots, inviting other players to fill your board for free while they chase +3 bonuses.`);
  }
  if (opt.clashCount === 0 && runnerUp && runnerUp.clashCount > 0 && game.players.length === 2) {
    extraDetails.push(`Choosing these colors also avoids fighting your opponent over the same guest cards in Party.`);
  } else if (game.gameMode === "classic") {
    extraDetails.push(`Returning ${opt.returned.name} (${opt.returned.points} pts, ${opt.returned.slots.length} slots) keeps the cleaner pair in your starting hand.`);
  }
  if (extraDetails.length > 0) reasons.push(extraDetails.slice(0, 2).join(" "));
  return reasons;
}

export function analyzeGrandmasterLearningOptions(game: GameSnapshot): CoachOption[] {
  const actor = game.phase === "openingDraft" && game.setupDraft
    ? game.players[game.setupDraft.playerIndex] ?? null
    : (game.phase === "making" || game.phase === "party" ? activePlayer(game) : null);
  if (!actor || actor.controller !== "human") return [];

  const observation = observeGame(game);

  if (game.phase === "openingDraft") {
    const ranked = rankOpeningDraftActions(observation, DEFAULT_REGIME_WEIGHTS);
    if (ranked.length === 0) return [];
    const best = ranked[0].score;
    return ranked.map((opt, idx) => ({
      action: opt.action,
      actionKey: stableValue(opt.action),
      rank: idx + 1,
      score: opt.score,
      scoreGapFromBest: Math.max(0, best - opt.score),
      reasons: describeOpeningReasons(game, opt, ranked[idx + 1]),
      comparisons: openingComparisons(game, ranked, idx),
    }));
  }

  if (game.phase === "party") {
    const legal = generateLegalActionCandidates(game);
    const ranked = rankPartyGuestActions(observation, legal.map(c => c.action));
    if (ranked.length === 0) return [];
    const bestScore = ranked[0].winProb * 100 + ranked[0].expectedMargin * 0.1;
    return ranked.map((opt, idx) => {
      const sc = opt.winProb * 100 + opt.expectedMargin * 0.1;
      const review = partyReview(game, opt, ranked[0]);
      return {
        action: opt.action,
        actionKey: stableValue(opt.action),
        rank: idx + 1,
        score: sc,
        scoreGapFromBest: Math.max(0, bestScore - sc),
        review,
        reasons: [`${review.label}. ${review.outcome}`],
      };
    });
  }

  if (game.phase === "making") {
    const legal = generateLegalActionCandidates(game);
    if (legal.length === 0) return [];
    const ranked = rankCookingActions(observation, game, DEFAULT_REGIME_WEIGHTS, {
      // Keep UI synchronous analysis super snappy (~4-6ms!) while retaining full Grandmaster accuracy!
      beamWidth: game.players.length <= 2 ? 18 : 14,
      replySamples: game.players.length <= 2 ? 3 : 2,
    }, legal);
    if (ranked.length === 0) return [];

    const reviews = cookingReviews(game, actor, ranked);
    const best = ranked[0].value;
    const seenKeys = new Set<string>();
    const options: CoachOption[] = [];
    for (let idx = 0; idx < ranked.length; idx++) {
      const opt = ranked[idx];
      const ak = stableValue(opt.action);
      if (seenKeys.has(ak)) continue;
      seenKeys.add(ak);
      options.push({
        action: opt.action,
        actionKey: ak,
        rank: options.length + 1,
        score: opt.value,
        scoreGapFromBest: Math.max(0, best - opt.value),
        review: reviews[idx],
        reasons: [`${reviews[idx].label}. ${reviews[idx].outcome}`, ...(reviews[idx].followUp ?? [])],
      });
    }

    // Include any unexpanded legal actions at the bottom so captureSoloAction always finds the human's chosen move!
    const floorScore = options.length > 0 ? options[options.length - 1].score - 3.0 : -10;
    for (const cand of legal) {
      const ak = stableValue(cand.action);
      if (seenKeys.has(ak)) continue;
      seenKeys.add(ak);
      options.push({
        action: cand.action,
        actionKey: ak,
        rank: options.length + 1,
        score: floorScore,
        scoreGapFromBest: Math.max(0, best - floorScore),
        review: unsearchedReview(game, cand.action),
        reasons: ["The coach didn’t evaluate this move fully."],
      });
    }
    return options;
  }

  return [];
}
