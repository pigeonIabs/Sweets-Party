import { GUEST_LIBRARY } from "../web/src/game/data";
import { countRecipesByColor, scoreGuestForPlayer } from "../web/src/game/logic";
import type { GameAction } from "../web/src/game/types";
import { randomStream, type PublicObservation } from "../champion-source/policy/fixed/public-game";
import { finishShare, guestPoints, scoreMargin } from "./position-value";
import { publicSearchSeed } from "./public-random";
import type { PlannerTuning } from "./tuning";

type Pick = Extract<GameAction, { type: "pickGuest" }>;
type Outcome = { wins: number; margin: number };
const guestIndices = new Map(GUEST_LIBRARY.map((guest, index) => [guest.id, index]));

export function chooseGuestDraftAction(observation: PublicObservation, actions: readonly GameAction[], budget: number, tuning: PlannerTuning): GameAction | null {
  const roots = actions.filter((action): action is Pick => action.type === "pickGuest");
  if (roots.length < 2) return roots[0] ?? null;
  const { players, openGuests, hiddenCounts, partyQueue, partyCursor } = observation;
  const queue = partyQueue.slice(partyCursor, partyCursor + hiddenCounts.guests + openGuests.length);
  if (!queue.length) return roots[0];
  const seat = queue[0];
  const open = openGuests.map(guest => guestIndices.get(guest.id) ?? -1);
  const known = [...open, ...players.flatMap(player => player.guests.map(guest => guestIndices.get(guest.id) ?? -1))];
  if (known.includes(-1)) return roots[0];
  const copies = Math.ceil((known.length + hiddenCounts.guests) / GUEST_LIBRARY.length);
  const counts = GUEST_LIBRARY.map(() => copies);
  for (const index of known) counts[index]--;
  if (counts.some(count => count < 0)) return roots[0];
  const pool = counts.flatMap((count, index) => Array<number>(count).fill(index));
  const scores = players.map(player => {
    const colors = countRecipesByColor(player.completedRecipes);
    return { initial: player.score + guestPoints(player, player.guests, colors),
      cards: GUEST_LIBRARY.map(guest => scoreGuestForPlayer(player, guest, colors)) };
  });
  const initial = scores.map(score => score.initial);
  const cardPoints = scores.map(score => score.cards);
  const hiddenPoints = cardPoints.map(values => pool.reduce((sum, card) => sum + values[card], 0));
  const picks = players.map((_, index) => queue.filter(picker => picker === index).length);
  const choices = roots.map(root => root.guestId === "blind" ? -1 : openGuests.findIndex(guest => guest.instanceId === root.guestId));
  const results: Outcome[] = roots.map(() => ({ wins: 0, margin: 0 }));

  if (queue.length === 1) {
    for (const [root, choice] of choices.entries()) {
      const cards = choice < 0 ? pool : [open[choice]];
      for (const card of cards) {
        const final = [...initial];
        final[seat] += cardPoints[seat][card];
        results[root].wins += finishShare(final, seat) / cards.length;
        results[root].margin += scoreMargin(final, seat) / cards.length;
      }
    }
    return roots[bestOutcome(results, 1, 1e-9)];
  }

  const samples = Math.max(2, Math.min(32, Math.floor(budget * 10 / (queue.length * roots.length))));
  const seed = publicSearchSeed(observation);
  for (let sample = 0; sample < samples; sample++) {
    const deck = [...pool];
    const next = randomStream((seed + Math.imul(sample + 1, 0x9e3779b1)) >>> 0);
    for (let index = deck.length - 1; index > 0; index--) {
      const other = Math.floor(next() * (index + 1));
      [deck[index], deck[other]] = [deck[other], deck[index]];
    }
    for (const [root, choice] of choices.entries()) {
      const total = [...initial];
      const visible = [...open];
      const remainingPoints = [...hiddenPoints];
      const remainingPicks = [...picks];
      let drawn = 0;
      const draw = () => {
        const card = deck[drawn++];
        for (let player = 0; player < players.length; player++) remainingPoints[player] -= cardPoints[player][card];
        return card;
      };
      for (let step = 0; step < queue.length; step++) {
        const actor = queue[step];
        const hidden = deck.length - drawn;
        const mean = hidden > 0 ? remainingPoints[actor] / hidden : -Infinity;
        let selection = choice;
        if (step > 0) {
          const nextRival = queue.slice(step + 1, step + 4).find(picker => picker !== actor);
          const denial = actor === seat ? tuning.guestDenial : sample % 2 === 0 ? 0.30 : 0;
          let best = mean - 0.20;
          selection = -1;
          for (const [index, card] of visible.entries()) {
            let value = cardPoints[actor][card];
            if (nextRival !== undefined && denial > 0) {
              const rivalMean = hidden > 0 ? remainingPoints[nextRival] / hidden : 0;
              const alternative = Math.max(rivalMean, ...visible.filter((_, other) => other !== index).map(guest => cardPoints[nextRival][guest]));
              const projectedActor = total[actor] + remainingPicks[actor] * Math.max(0, mean);
              const projectedRival = total[nextRival] + remainingPicks[nextRival] * rivalMean;
              const pressure = 1 / (1 + Math.abs(projectedActor - projectedRival) / 12);
              value += denial * pressure * Math.max(0, cardPoints[nextRival][card] - alternative);
            }
            if (value > best) { best = value; selection = index; }
          }
        }
        const picked = selection < 0 ? draw() : visible.splice(selection, 1)[0];
        total[actor] += cardPoints[actor][picked];
        remainingPicks[actor]--;
        if (selection >= 0) while (visible.length < 3 && drawn < deck.length) visible.push(draw());
      }
      results[root].wins += finishShare(total, seat);
      results[root].margin += scoreMargin(total, seat);
    }
  }
  return roots[bestOutcome(results, samples, tuning.draftWinTolerance)];
}

function bestOutcome(results: Outcome[], samples: number, tolerance: number): number {
  // Fractional first place is the objective. For noisy near-ties, prefer the
  // stronger score margin over a difference driven by a single sampled draft.
  let best = 0;
  const top = Math.max(...results.map(result => result.wins));
  let bestMargin = -Infinity;
  for (const [index, result] of results.entries()) {
    if (top - result.wins > tolerance) continue;
    const margin = result.margin / samples;
    if (margin > bestMargin + 1e-9) { best = index; bestMargin = margin; }
  }
  return best;
}
