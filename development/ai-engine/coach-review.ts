import { HELPERS, INGREDIENTS, isRedRequirement } from "../web/src/game/data";
import { countRecipesByColor } from "../web/src/game/logic";
import { actionToken } from "../web/src/game/soloTally";
import type { CoachReview } from "../web/src/game/coachComparison";
import { stageStatus, type StageStatus } from "../web/src/game/campaign";
import { stageBonusProgress } from "../web/src/game/stages";
import type { GameAction, GameSnapshot, HelperType, IngredientType, PlayerState } from "../web/src/game/types";
import type { RankedPartyOption } from "./party-solver";
import type { PlannedStep, RankedCookingOption, TurnState } from "./fast-turn-solver";
import { HELPER_TO_IDX } from "./plan-step";
import { ING_TO_IDX } from "./eval-model";

const ingredients = (Object.keys(ING_TO_IDX) as IngredientType[]).sort((a,b) => ING_TO_IDX[a] - ING_TO_IDX[b]);
const helpers = (Object.keys(HELPER_TO_IDX) as HelperType[]).sort((a,b) => HELPER_TO_IDX[a] - HELPER_TO_IDX[b]);
const ingredient = (index: number) => INGREDIENTS[ingredients[index]].label;
const points = (n: number) => `${Number(n.toFixed(1))} ${n === 1 ? "point" : "points"}`;
const slots = (n: number) => `${n} ${n === 1 ? "slot" : "slots"}`;

function verdict(best: boolean, gap: number): CoachReview["verdict"] {
  if (best) return "best";
  if (Math.abs(gap) < 1e-8) return "tie";
  // Scores are internal estimates. Small differences can come from pruning.
  return gap < 0.5 ? "close" : "alternative";
}

export function partyReview(
  game: GameSnapshot, o: RankedPartyOption, top: RankedPartyOption, goal?: StageStatus["goal"],
): CoachReview {
  const guest = game.openGuests[o.choiceIndex];
  if (o.ungraded) return {
    label: guest ? `Invite ${guest.name}` : "Draw a hidden guest",
    outcome: "The coach has no reliable comparison for this invitation.",
    verdict: "unknown", difference: "",
  };
  const rival = game.players[o.nextRivalSeat];
  const counts = countRecipesByColor(game.players[game.currentPlayerIndex].completedRecipes);
  let scoring = "";
  if (guest) {
    const count = guest.type === "color" ? counts[guest.color] : guest.type === "pair"
      ? Math.min(counts[guest.colors[0]], counts[guest.colors[1]]) : counts[guest.colors[0]] + counts[guest.colors[1]];
    const what = guest.type === "pair" ? guest.colors.join("–") + " pair"
      : (guest.type === "color" ? guest.color : guest.colors.join(" or ")) + " sweet";
    scoring = ` ${count} ${what}${count === 1 ? "" : "s"} × ${points(guest.points)}.`;
  }
  const denial = rival && o.nextRivalGain > 0.05
    ? ` This guest is worth about ${points(o.nextRivalGain)} more to ${rival.displayName} than their best alternative now.` : "";
  const gap = (top.winProb - o.winProb) * 100;
  const margin = top.expectedMargin - o.expectedMargin;
  const tied = Math.abs(gap) < 1e-7 && (goal !== undefined || Math.abs(margin) < 1e-7);
  const chance = (probability: number) => `${Number((100 * probability).toFixed(1))}%`;
  const lastPick = game.partyCursor === game.partyQueue.length - 1;
  const difference = goal && lastPick && guest && goal.target > goal.value + o.immediatePoints
    ? `The last invitation needs ${points(goal.target - goal.value)}. ${guest.name} scores ${points(o.immediatePoints)}. ${top.choiceIndex < 0 ? "Drawing blind" : "The coach’s pick"} gives you an estimated ${chance(top.winProb)} chance to clear.`
    : goal ? `${goal.label}. Your estimated chance to clear rises from ${chance(o.winProb)} to ${chance(top.winProb)} with the coach’s pick.`
    : gap > 0.2
    ? `The coach projects a ${Number(gap.toFixed(1))} percentage point advantage in win chance across the remaining picks.`
    : margin > 0.05 ? `Win chances are close. The coach projects a final margin about ${points(margin)} better against the strongest rival.`
    : "The projected outcomes are very close. Small differences can come from the simulated draws.";
  return {
    label: guest ? `Invite ${guest.name}` : "Draw a hidden guest",
    outcome: `${points(o.immediatePoints)}${guest ? " now" : " on average"}.${scoring} Estimated ${goal ? "stage-clear" : "win"} chance ${chance(o.winProb)}.${denial}`,
    verdict: o === top ? "best" : tied ? "tie" : Math.abs(gap) < 1 && Math.abs(margin) < 0.5 ? "close" : "alternative",
    difference: o === top || tied ? "" : difference,
  };
}

function stepLabel(game: GameSnapshot, step: PlannedStep, previous?: PlannedStep): string {
  switch (step.kind) {
    case "helper": return `Take ${HELPERS[helpers[step.h]].label}`;
    case "convert": return "Trade three ingredients for a Universal Drop";
    case "stageRes": case "takeStage": return `Set aside ${ingredient(step.t)} for exchange`;
    case "storeHand": case "take": return `Store ${ingredient(step.t)}`;
    case "returnHand": return `Return ${ingredient(step.t)}`;
    case "end": return "End your turn";
    default: {
      const player = game.players[step.seat];
      const card = player.activeRecipes.find(r => r.instanceId === step.recId);
      const owner = step.seat === game.currentPlayerIndex ? "" : player.displayName + "’s ";
      const source = step.kind === "placeRes" ? " from storage" : step.kind === "placeHand" ? " from hand" : " from the center";
      const wild = step.t === ING_TO_IDX.wild ? ` as ${ingredient(step.st)}` : "";
      const sameCard = previous && "recId" in previous && previous.recId === step.recId;
      const target = sameCard ? "the same sweet" : owner + (card?.name ?? "the sweet");
      return `Place ${ingredient(step.t)}${source}${wild} on ${target}`;
    }
  }
}

export function unsearchedReview(game: GameSnapshot, action: GameAction): CoachReview {
  const token = actionToken(game, action);
  const name = token?.kind === "helper" ? HELPERS[token.helper].label : token ? INGREDIENTS[token.type].label : "the ingredient";
  let label = "Your move";
  let outcome = "There’s no reliable score for this move.";
  if (action.type === "placeToken" || action.type === "takeAndPlaceMarketToken") {
    const owner = game.players.find(p => p.uid === action.playerUid)!;
    const card = owner.activeRecipes.find(r => r.instanceId === action.recipeId)!;
    const slot = card.slots.find(s => s.slotId === action.slotId)!;
    const own = owner.seat === game.currentPlayerIndex;
    const remaining = card.slots.filter(s => !s.filled).length - 1;
    const bonus = action.type === "takeAndPlaceMarketToken" || game.pickedThisTurnTokenIds.includes(action.tokenId)
      ? game.helperEffect.turnBonusHelper : null;
    const gain = own ? (bonus === "dedede" ? 2 : 0) : (bonus === "meta" || isRedRequirement(card, slot.type) ? 3 : 2);
    label = `Place ${name}${token?.kind === "ingredient" && token.type === "wild" ? " as " + INGREDIENTS[slot.type].label : ""} on ${own ? "" : owner.displayName + "’s "}${card.name}`;
    outcome = (gain ? `You earn ${points(gain)} for placing it. ` : "") +
      (remaining ? `${slots(remaining)} left on ${card.name}.` : `${own ? "You earn" : owner.displayName + " earns"} ${points(card.points)} for completing it.`);
  } else if (action.type === "takeMarketToken") {
    label = `Take ${name}`;
    if (token?.kind === "ingredient") outcome = "This spends one center pick and uses one storage space.";
  } else if (action.type === "stageConversionToken" || action.type === "takeAndStageMarketToken") {
    label = `Set aside ${name} for exchange`;
    outcome = `That fills ${game.conversionTokenIds.length + 1} of the 3 exchange slots.`;
  } else if (action.type === "unstageConversionToken" || action.type === "storeHandToken") label = `Store ${name}`;
  else if (action.type === "returnToken") label = `Return ${name}`;
  else if (action.type === "convertReserve") label = "Trade three ingredients for a Universal Drop";
  else if (action.type === "endTurn") label = "End your turn";
  else if (action.type === "passBlockedTurn") label = "Pass this turn";
  return { label, outcome, verdict: "unknown", difference: "The coach skipped this move in its original search. You can compare outcomes, but there’s no reliable ranking." };
}

function turnResult(game: GameSnapshot, actor: PlayerState, option: RankedCookingOption) {
  const end = option.endState;
  const me = end.players[actor.seat];
  const gain = me.score - actor.score;
  const hearts = me.hearts - actor.hearts;
  const finished: string[] = [];
  const progress: string[] = [];
  const gifts: string[] = [];
  let rivalPoints = 0;
  let rivalHearts = 0;
  for (const before of game.players) {
    const after = end.players[before.seat];
    const own = before.seat === actor.seat;
    if (!own) {
      rivalPoints += after.score - before.score;
      rivalHearts += after.hearts - before.hearts;
    }
    for (const card of before.activeRecipes) {
      const left = after.activeRecipes.find(r => r.instanceId === card.instanceId)?.openCount ?? 0;
      if (left === card.slots.filter(s => !s.filled).length) continue;
      if (own) {
        if (!left) finished.push(card.name);
        else progress.push(`${card.name} has ${slots(left)} left`);
      } else if (!left) gifts.push(`${before.displayName} gets ${points(card.points)} for ${card.name}`);
      else gifts.push(`${before.displayName} needs ${slots(left)} to finish ${card.name}`);
    }
  }
  const first = option.planSteps[0];
  const detail: string[] = [
    finished.length ? `Finish ${finished.join(" and ")}` : "",
    gain || hearts ? `You gain ${points(gain)}${hearts ? " and " + hearts + (hearts === 1 ? " heart" : " hearts") : ""}` : "",
    ...progress, ...gifts,
  ].filter(Boolean);
  if (!finished.length && !progress.length && !gifts.length) detail.push(`You keep ${end.resTotal} ${end.resTotal === 1 ? "ingredient" : "ingredients"} in storage`);
  const helper = first?.kind === "helper" ? HELPERS[helpers[first.h]].summary + " " : "";
  return { gain, hearts, finished, rivalPoints, rivalHearts, wilds: me.reserve[ING_TO_IDX.wild], outcome: helper + detail.join(". ") + "." };
}

function compareProgress(game: GameSnapshot, actor: PlayerState, best: RankedCookingOption, mine: RankedCookingOption): string {
  const theirs = best.endState.players[actor.seat];
  const ours = mine.endState.players[actor.seat];
  const left = (n: number) => n === 1 ? "one ingredient" : n + " ingredients";
  for (const target of theirs.activeRecipes) {
    const card = actor.activeRecipes.find(c => c.instanceId === target.instanceId);
    const other = ours.activeRecipes.find(c => c.instanceId === target.instanceId);
    if (!card || !other) continue;
    const missing = (r: typeof target, reserve: Uint8Array) => {
      const needed = r.openByType.reduce((n, count, i) => n + Math.max(0, count - reserve[i]), 0);
      return Math.max(0, needed - reserve[ING_TO_IDX.wild]);
    };
    const a = missing(target, theirs.reserve);
    const b = missing(other, ours.reserve);
    if (a < b) {
      const need = a ? `you still need ${left(a)}` : "you have everything you need";
      return `Counting storage, ${need} to finish ${card.name} with the coach’s plan. Yours leaves you short by ${left(b)}.`;
    }
    if (target.openCount < other.openCount) {
      return `The coach leaves ${slots(target.openCount)} open on ${card.name}. Your plan leaves ${other.openCount} open.`;
    }
  }
  for (const rival of game.players) {
    if (rival.seat === actor.seat) continue;
    for (const r of mine.endState.players[rival.seat].activeRecipes) {
      const other = best.endState.players[rival.seat].activeRecipes.find(c => c.instanceId === r.instanceId);
      const card = rival.activeRecipes.find(c => c.instanceId === r.instanceId);
      if (card && other && other.openCount > r.openCount) {
        return `Your plan leaves ${rival.displayName} only ${left(r.openCount)} away from ${points(r.points)} for ${card.name}. The coach leaves ${slots(other.openCount)} open.`;
      }
    }
  }
  for (let i = 0; i < 8; i++) {
    if (theirs.reserve[i] <= ours.reserve[i]) continue;
    const card = actor.activeRecipes.find(c => theirs.activeRecipes.some(r => r.instanceId === c.instanceId && r.openByType[i]));
    if (card) return `The coach keeps ${ingredient(i)} for an open slot on ${card.name}. Your plan saves less of it.`;
    const next = game.players[(actor.seat + 1) % game.players.length];
    const threat = next.activeRecipes.find(c => c.slots.some(s => !s.filled && s.type === ingredients[i]));
    if (threat && mine.endState.marketCounts[i] && !best.endState.marketCounts[i]) {
      return `Your plan leaves ${ingredient(i)} in the center. The coach takes the last one, which ${next.displayName} needs for ${threat.name}.`;
    }
  }
  return "The search favors the coach’s position, but the visible results don’t show a clear advantage.";
}

function finishDifference(game: GameSnapshot, actor: PlayerState, finish: string, mine: RankedCookingOption) {
  const card = actor.activeRecipes.find(c => c.name === finish);
  const first = mine.planSteps[0];
  const picks = game.drawAllowance - game.drawActionsTaken;
  if (card && picks > 0 && card.slots.filter(s => !s.filled).length === picks &&
      actor.reserve.length === 0 && game.turnHand.length === 0 && !game.market.some(t => t.kind === "helper") &&
      ((first.kind === "takePlace" && first.recId !== card.instanceId) || first.kind === "takeStage")) {
    return `Finishing ${finish} takes ${picks === 1 ? "your last pick" : picks === 2 ? "both remaining picks" : "all " + picks + " remaining picks"}. Spending one elsewhere leaves it unfinished.`;
  }
  return `The coach finishes ${finish} this turn. Your plan leaves it unfinished.`;
}

// Compare only visible sockets. The search removes a completed sweet and
// records a replacement count without exposing the next card in the deck.
export function cookingGoal(game: GameSnapshot, actor: PlayerState) {
  if (!game.campaign) return;
  const goal = stageStatus(game, actor)?.goal;
  if (!goal || goal.done || goal.kind === "damage") return;
  const gifts = game.campaign.tally?.opponentPlacements ?? 0;
  const bonus = stageBonusProgress(goal, actor, gifts);
  if (goal.kind === "win" && (!bonus || bonus.count >= bonus.target)) return;
  const target = bonus?.target ?? goal.target;
  const label = bonus?.label ?? (goal.kind === "recipes" ? "sweets" : goal.kind === "sweetPoints" ? "printed points" : "gifts");
  const count = (state: TurnState) => {
    const player = state.players[actor.seat];
    if (goal.kind === "recipes") return player.completedCount;
    if (goal.kind === "sweetPoints") return goal.value + actor.activeRecipes.reduce((total, card) =>
      total + (player.activeRecipes.some(c => c.instanceId === card.instanceId) ? 0 : card.points), 0);
    if (goal.bonus === "heart") return player.hearts;
    if (goal.bonus === "colors") return player.colorCounts.filter(n => n > 0).length;
    let count = gifts;
    for (const rival of game.players) {
      if (rival === actor) continue;
      for (const card of rival.activeRecipes) {
        const after = state.players[rival.seat].activeRecipes.find(c => c.instanceId === card.instanceId);
        count += card.slots.filter(s => !s.filled).length - (after?.openCount ?? 0);
      }
    }
    return count;
  };
  const progress = (state: TurnState) => Math.min(target, count(state));
  const keepsLink = (state: TurnState) => {
    const me = state.players[actor.seat];
    return me.activeRecipes.some(next => me.lastHeartOut === next.heartIn ||
      me.activeRecipes.some(first => first !== next && first.heartOut === next.heartIn));
  };
  const score = (state: TurnState, tableValue: number) => {
    const n = progress(state);
    // Completing the whole tutorial is equally good by any route. Otherwise
    // use the table estimate only to break ties in objective progress.
    if (goal.kind !== "win" && n === target && state.completedTurn) return target + 1;
    const table = 0.5 + Math.atan(tableValue) / Math.PI;
    // Serving the pretzel before Citrus Wave breaks their only link.
    // Prefer a still-visible path to the required heart over hoping the
    // replacement sweet happens to match.
    if (goal.bonus === "heart" && n < target) return (Number(keepsLink(state)) + table) / 2;
    return n + table;
  };
  return { target, label, progress, score, keepsLink: goal.bonus === "heart" ? keepsLink : undefined };
}

export function cookingReviews(
  game: GameSnapshot, actor: PlayerState, ranked: RankedCookingOption[], goal?: ReturnType<typeof cookingGoal>,
): CoachReview[] {
  const results = ranked.map(o => turnResult(game, actor, o));
  const top = results[0];
  return ranked.map((o, index) => {
    if (!o.planSteps.length || !o.endState.completedTurn) return unsearchedReview(game, o.action);
    const mine = results[index];
    const extra = top.gain - mine.gain;
    const gifts = mine.rivalPoints - top.rivalPoints;
    const benefits: string[] = [];
    const finish = top.finished.find(name => !mine.finished.includes(name));
    if (finish) benefits.push(finishDifference(game, actor, finish, o));
    if (extra > 0) benefits.push(`The coach’s plan scores ${points(extra)} more this turn.`);
    if (top.hearts > mine.hearts) benefits.unshift("The coach links a friendship heart, letting you invite an extra guest at the party.");
    if (goal) {
      const best = goal.progress(ranked[0].endState);
      const yours = goal.progress(o.endState);
      if (best > yours) benefits.unshift(`The coach reaches ${best}/${goal.target} ${goal.label} this turn. Your plan reaches ${yours}/${goal.target}.`);
      else if (best < goal.target && goal.keepsLink?.(ranked[0].endState) && !goal.keepsLink(o.endState)) {
        benefits.unshift("The coach keeps a heart link available on your board. Your plan needs a new sweet to make a heart.");
      }
    }
    if (gifts > 0) benefits.push(`Your plan awards ${points(gifts)} more to rivals for completed sweets.`);
    if (mine.rivalHearts > top.rivalHearts) benefits.push("Your plan gives a rival an extra guest through a heart link.");
    if (top.wilds > mine.wilds) benefits.push("The coach saves an extra Universal Drop to fill any missing ingredient later.");
    const rating = verdict(index === 0, ranked[0].value - o.value);
    const prefix = extra < 0 ? `Your plan scores ${points(-extra)} more this turn. ` : "";
    const followUp = o.planSteps.slice(1).filter(s => s.kind !== "end").map((s,i) => stepLabel(game, s, o.planSteps[i]));
    return {
      label: stepLabel(game, o.planSteps[0]), outcome: mine.outcome, followUp,
      turn: index === 0 ? { points: mine.gain, hearts: mine.hearts, rivalPoints: mine.rivalPoints, finished: mine.finished } : undefined,
      verdict: rating,
      difference: rating === "best" || rating === "tie" ? "" : prefix + (benefits.slice(0, 2).join(" ") || compareProgress(game, actor, ranked[0], o)),
    };
  });
}
