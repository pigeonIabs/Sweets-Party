import { actionToken } from "./soloTally";
import { applyGameActionInPlace } from "./logic";
import type { GameAction, GameSnapshot, RoomState } from "./types";
import type { LearningOption } from "./ai";

export type CoachReview = {
  label: string;
  outcome: string;
  followUp?: string[];
  turn?: { points: number; hearts: number; rivalPoints: number; finished: string[] };
  verdict: "best" | "tie" | "close" | "alternative" | "unknown";
  difference: string;
};

// The planner represents identical chips and repeated slots with one move.
// Preserve source, bonus eligibility and wildcard destination when matching.
export function comparisonKey(game: GameSnapshot, action: GameAction): string {
  if (action.type === "autoChooseOpeningCards") {
    return JSON.stringify([action.type, [...(action.cardIds ?? [])].sort()]);
  }
  if (action.type === "pickGuest") return JSON.stringify([action.type, action.guestId]);
  if (!("tokenId" in action) || !action.tokenId) return action.type;
  const token = actionToken(game, action);
  const source = "source" in action ? action.source
    : game.market.some(t => t.id === action.tokenId) ? "market"
    : game.turnHand.some(t => t.id === action.tokenId) ? "hand" : "reserve";
  // An apple can target a specific socket and a beam can mark just one
  // of two matching chips. The planner cannot swap those destinations.
  const spell = game.campaign?.voidMagic?.spell;
  const move = game.campaign?.crown?.move;
  const positional = (spell && !spell.result) || (move && !move.result);
  const key = [action.type, source, !positional && token?.kind === "ingredient" ? token.type : action.tokenId,
    game.pickedThisTurnTokenIds.includes(action.tokenId), game.conversionTokenIds.includes(action.tokenId)];
  if ("recipeId" in action && "slotId" in action) {
    const card = game.players.find(p => p.uid === action.playerUid)?.activeRecipes.find(r => r.instanceId === action.recipeId);
    key.push(action.playerUid, action.recipeId, positional ? action.slotId : card?.slots.find(s => s.slotId === action.slotId)?.type ?? action.slotId);
  }
  return JSON.stringify(key);
}

// A pruned move can still have a useful continuation. Never inspect newly
// drawn cards or a future market, or send this position to the room store.
export function continuationPosition(room: RoomState, action: GameAction) {
  const before = room.game;
  if (!before || before.phase !== "making") return null;
  const copy = structuredClone(room);
  const actor = before.players[before.currentPlayerIndex];
  try {
    if (!applyGameActionInPlace(copy, actor.uid, action, before.turnStartedAt + 1)) return null;
  } catch {
    return null;
  }
  const after = copy.game!;
  if (after.phase !== "making" || after.currentPlayerIndex !== before.currentPlayerIndex ||
      after.turnStartedAt !== before.turnStartedAt || after.recipeDeck.length !== before.recipeDeck.length) return null;
  return after;
}

// A follow-up search begins *after* the proposed action. Add its immediate
// effects back before comparing full turns, without comparing search scores.
export function compareContinuation(before: GameSnapshot, after: GameSnapshot, mine: CoachReview, follow: CoachReview, best: CoachReview): CoachReview {
  const plan = follow.turn;
  const coach = best.turn;
  if (!plan || !coach) return mine;
  const seat = before.currentPlayerIndex;
  const player = after.players[seat];
  const start = before.players[seat];
  const points = plan.points + player.score - start.score;
  const hearts = plan.hearts + player.hearts - start.hearts;
  const rivalPoints = plan.rivalPoints + after.players.reduce((sum, rival, i) =>
    i === seat ? sum : sum + rival.score - before.players[i].score, 0);
  const finished = [...plan.finished, ...player.completedRecipes.slice(start.completedRecipes.length).map(r => r.name)];
  const missed = coach.finished.find(name => !finished.includes(name));
  const score = (n: number) => n + (n === 1 ? " point" : " points");
  const diff = points === coach.points ? `Both plans score ${score(points)} this turn.`
    : `Your plan scores ${score(points)} this turn. The coach’s scores ${score(coach.points)}.`;
  const reason = hearts !== coach.hearts
    ? `${hearts > coach.hearts ? "Your plan" : "The coach’s plan"} earns an extra guest through a friendship heart.`
    : rivalPoints > coach.rivalPoints ? `Your plan gives rivals ${score(rivalPoints - coach.rivalPoints)} more.`
    : missed ? `Only the coach’s plan finishes ${missed}.` : "";
  return {
    ...mine,
    difference: [diff, reason, "The coach checked your follow-up separately, so there’s no head-to-head rating."].filter(Boolean).join(" "),
    outcome: mine.outcome + " " + follow.outcome,
    followUp: [follow.label, ...(follow.followUp ?? [])],
  };
}

export function findCoachOption(game: GameSnapshot, options: LearningOption[], action: GameAction) {
  const key = comparisonKey(game, action);
  return options.find(option => comparisonKey(game, option.action) === key);
}
