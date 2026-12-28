import { GUEST_LIBRARY, canonicalHeartColors } from "../web/src/game/data";
import { countRecipesByColor, scoreGuestForPlayer, storageLimitForGame } from "../web/src/game/logic";
import type { GameSnapshot, GuestCard, IngredientToken, PlayerState, RecipeCard } from "../web/src/game/types";
import { ingredientMatchingCapacity } from "../champion-source/policy/src/candidate/resource-capacity";
import type { PlannerTuning } from "./tuning";

type ColorCounts = ReturnType<typeof countRecipesByColor>;
const offers = new Map<string, number>();

export function guestOfferValue(player: PlayerState, counts: ColorCounts): number {
  const key = [counts.pink, counts.blue, counts.yellow, counts.brown].join("/");
  const cached = offers.get(key);
  if (cached !== undefined) return cached;
  const values = GUEST_LIBRARY.map(guest => scoreGuestForPlayer(player, guest, counts)).sort((a, b) => a - b);
  const n = values.length;
  let bestOfThree = 0;
  for (let index = 2; index < n; index++) {
    bestOfThree += values[index] * 3 * index * (index - 1) / (n * (n - 1) * (n - 2));
  }
  const mean = values.reduce((sum, value) => sum + value, 0) / n;
  const value = 0.75 * bestOfThree + 0.25 * mean;
  if (offers.size >= 512) offers.delete(offers.keys().next().value!);
  offers.set(key, value);
  return value;
}

export function guestPoints(player: PlayerState, guests: readonly GuestCard[], counts: ColorCounts): number {
  return guests.reduce((sum, guest) => sum + scoreGuestForPlayer(player, guest, counts), 0);
}

export function finishShare(scores: readonly number[], seat: number): number {
  const best = Math.max(...scores);
  return scores[seat] === best ? 1 / scores.filter(score => score === best).length : 0;
}

export function scoreMargin(scores: readonly number[], seat: number): number {
  return scores[seat] - Math.max(...scores.filter((_, index) => index !== seat));
}

export function cookingPositionValue(game: GameSnapshot, seat: number, tuning: PlannerTuning, currentTurnBonus = 0): number {
  if (game.phase === "finished") {
    const scores = game.players.map(player => player.score);
    return 200 * finishShare(scores, seat) + scoreMargin(scores, seat);
  }
  const party = game.phase === "party";
  const remaining = party ? game.partyQueue.slice(game.partyCursor) : [];
  const scores = game.players.map((player, index) => {
    const counts = countRecipesByColor(player.completedRecipes);
    const offer = guestOfferValue(player, counts);
    if (party) {
      const picks = remaining.filter(picker => picker === index).length;
      const firstPick = remaining.indexOf(index);
      const initiative = firstPick < 0 ? 0 : offer * 0.12 / (firstPick + 1);
      return player.score + guestPoints(player, player.guests, counts) + tuning.guestProjection * (picks * offer + initiative);
    }
    const quota = 3 + player.hearts;
    return player.score + tuning.guestProjection * quota * offer + recipePotential(game, player, index, counts, offer, quota, tuning)
      + (index === game.currentPlayerIndex ? currentTurnBonus : 0);
  });
  const rivals = scores.filter((_, index) => index !== seat);
  const leader = Math.max(...rivals);
  const scale = 5 + game.recipeDeck.length * 0.23;
  // One threatening rival matters more than several seats far behind.
  return scores[seat] - leader - scale * Math.log(rivals.reduce((sum, score) => sum + Math.exp((score - leader) / scale), 0));
}

function recipePotential(game: GameSnapshot, player: PlayerState, seat: number, counts: ColorCounts, offer: number, quota: number, tuning: PlannerTuning): number {
  const isActor = game.currentPlayerIndex === seat;
  const resources: IngredientToken[] = [...player.reserve];
  if (isActor) resources.push(...game.turnHand);
  const latest = player.completedRecipes.at(-1);
  const outgoing = latest ? canonicalHeartColors(latest)[1] : null;
  const recipes = player.activeRecipes.map(recipe => {
    const open = recipe.slots.filter(slot => !slot.filled);
    const nextOffer = guestOfferValue(player, { ...counts, [recipe.color]: counts[recipe.color] + 1 });
    const heart = outgoing === canonicalHeartColors(recipe)[0] ? nextOffer * tuning.heartValue : 0;
    return { recipe, open, value: recipe.points + tuning.guestProjection * (quota * (nextOffer - offer) + heart) };
  }).filter(entry => entry.open.length > 0);

  // Try each of the nearest recipes as the allocation priority. A wildcard or
  // ordinary ingredient can fund only one slot across all the reservations.
  const priority = recipes.sort((a, b) => b.value / b.open.length - a.value / a.open.length);
  let best = 0;
  const deadline = game.recipeDeck.length === 0
    ? (game.players.some(rival => rival.activeRecipes.length <= 1) ? tuning.shortDeadline : 0.86)
    : 1;
  for (let first = 0; first < Math.min(priority.length, 3); first++) {
    const requirements: RecipeCard["slots"] = [];
    let previous = 0;
    let potential = 0;
    for (let index = 0; index < priority.length; index++) {
      const { recipe, open, value } = priority[(index + first) % priority.length];
      requirements.push(...open);
      const covered = ingredientMatchingCapacity(requirements, resources);
      const filled = recipe.slots.length - open.length;
      const progress = (filled + tuning.reserveReadiness * (covered - previous)) / recipe.slots.length;
      potential += value * progress ** tuning.readinessCurve * deadline;
      previous = covered;
    }
    const spare = Math.max(0, resources.length - previous);
    best = Math.max(best, potential + 0.16 * spare + 0.35 * Math.min(spare, resources.filter(token => token.type === "wild").length));
  }
  return best - 0.30 * Math.max(0, resources.length - storageLimitForGame(game) + 1);
}
