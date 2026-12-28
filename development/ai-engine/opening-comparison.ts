import { GUEST_LIBRARY, INGREDIENTS } from "../web/src/game/data";
import { scoreGuestForPlayer } from "../web/src/game/logic";
import type { GameSnapshot, RecipeCard } from "../web/src/game/types";
import type { RankedOpeningOption } from "./opening-solver";

const positions = ["Left", "Center", "Right"];
const points = (n: number) => `${n} point${n === 1 ? "" : "s"}`;
const links = (o: RankedOpeningOption) => Number(o.linkAB) + Number(o.linkBA);
const slots = (o: RankedOpeningOption) => o.pair[0].slots.length + o.pair[1].slots.length;
const total = (o: RankedOpeningOption) => o.pair[0].points + o.pair[1].points;

// Count the shared sweet's needs first. One visible chip cannot fill both recipes.
function marketFit(game: GameSnapshot, common: RecipeCard, card: RecipeCard) {
  const available = game.market.filter(t => t.kind === "ingredient").map(t => t.type);
  const missing: string[] = [];
  for (const recipe of [common, card]) {
    for (const slot of recipe.slots) {
      const i = available.indexOf(slot.type);
      if (i >= 0) available.splice(i, 1);
      else if (recipe === card) missing.push(INGREDIENTS[slot.type].short);
    }
  }
  return { matched: card.slots.length - missing.length, missing };
}

function guestTrade(game: GameSnapshot, option: RankedOpeningOption, cost: number) {
  const counts = { pink: 0, blue: 0, yellow: 0, brown: 0 };
  for (const card of option.pair) counts[card.color]++;
  const player = game.players[game.setupDraft!.playerIndex];
  // A concrete scoring example, independent of the hidden guest order or future sweets.
  const guests = GUEST_LIBRARY.map(guest => ({
    name: guest.name, score: scoreGuestForPlayer(player, guest, counts),
  })).sort((a, b) => b.score - a.score);
  const winners = guests.filter(g => g.score > cost);
  if (winners.length) {
    const best = winners[0];
    const colors = option.sameColor ? `two ${option.pair[0].color} sweets` : "these two sweets";
    return `With ${colors}, ${winners.length} of ${guests.length} guests beat that gap. If you invite ${best.name}, you score ${best.score} for a net gain of ${points(best.score - cost)}.`;
  }
  const example = GUEST_LIBRARY.find(g => g.type === "color" && counts[g.color] && g.points === 2);
  const threshold = `You need ${cost + 1}+ from that guest to pull ahead.`;
  if (example?.type !== "color") return threshold;
  const needed = Math.floor(cost / example.points) + 1;
  return `${threshold} For example, ${example.name} scores ${needed * example.points} if you finish ${needed} ${example.color} sweets.`;
}

function compare(game: GameSnapshot, better: RankedOpeningOption, other: RankedOpeningOption) {
  const side = (card: RecipeCard) => positions[game.setupDraft!.choices.findIndex(c => c.instanceId === card.instanceId)];
  const keep = other.returned;
  const skip = better.returned;
  const common = better.pair.find(c => c.instanceId !== keep.instanceId)!;
  const a = side(keep), b = side(skip);
  const delta = keep.points - skip.points;
  const heart = links(better), rivalHeart = links(other);
  const parts: string[] = [];
  if (delta === 0) {
    const x = marketFit(game, common, keep), y = marketFit(game, common, skip);
    const missing = y.missing.find(name => !x.missing.includes(name));
    parts.push(`Set aside ${side(common)}’s ingredients and the board covers ${x.matched}/${keep.slots.length} slots for ${a} vs ${y.matched}/${skip.slots.length} for ${b}.`);
    if (missing && x.missing.length < y.missing.length) parts.push(`${b} still needs ${missing}.`);
  }
  if (better.score === other.score) return [...parts, "I rate these pairs equally."].join(" ");
  if (heart && !rivalHeart) {
    parts.push(delta < 0 ? `${a} trades ${points(-delta)} for an extra guest.`
      : `Only ${a} forms a heart with ${side(common)}${delta ? ` and adds ${points(delta)}` : ""}.`);
    if (delta < 0) parts.push(guestTrade(game, better, -delta));
    return parts.join(" ");
  }
  if (delta > 0) {
    if (heart && rivalHeart) parts.push("Both pairs can earn a heart.");
    parts.push(`${a} adds ${points(delta)}` +
      (heart > rivalHeart ? " and lets you finish in either order." :
        rivalHeart && !heart ? `, though ${b} could earn an extra guest.` :
        slots(better) < slots(other) ? " with fewer ingredients." : "."));
    return parts.join(" ");
  }
  if (delta < 0) parts.push(`${b} is worth ${points(-delta)} more.`);
  if (heart > rivalHeart) {
    parts.push(`${a} earns a heart in either order. ${b} needs a specific order.`);
  } else if (better.sameColor && !other.sameColor) {
    parts.push(`${a} doubles the score of each ${keep.color} guest from these sweets.`);
  } else if (better.lololo && !other.lololo) {
    parts.push(`${a} makes a pink and blue pair worth 5 if you invite Lololo & Lalala.`);
  } else if (slots(better) < slots(other)) {
    parts.push(`${a} needs ${keep.slots.length} ingredients instead of ${skip.slots.length}.`);
  } else if (better.jointMatch > other.jointMatch) {
    if (delta) parts.push(`With ${a}, the center matches ${better.jointMatch} slots instead of ${other.jointMatch}.`);
  } else if (better.clashCount < other.clashCount && game.gameMode === "extended") {
    parts.push(`${a} faces less competition for matching guests.`);
  } else if (better.redCount > other.redCount && game.players.length >= 3) {
    parts.push(`${a} gives rivals more red slots to fill for you.`);
  } else if (better.nextHeartChance > other.nextHeartChance) {
    const pct = (o: RankedOpeningOption) => Math.round(100 * o.nextHeartChance);
    parts.push(`More unseen sweets can link next with ${a} (${pct(better)}% vs ${pct(other)}%).`);
  } else if (better.guestValue > other.guestValue) {
    parts.push(`I expect more guest points from ${a}’s color.`);
  } else if (better.turnOneValue > other.turnOneValue) {
    parts.push(`I found a stronger first turn with ${a} using the center ingredients.`);
  } else if ((better.canFinishAT1 || better.canFinishBT1) && !(other.canFinishAT1 || other.canFinishBT1)) {
    parts.push(`With ${a}, you could finish a sweet on your first turn.`);
  } else {
    parts.push(`I’d take ${a} after weighing ingredient needs and guest scores together.`);
  }
  return parts.join(" ");
}

export function openingComparisons(game: GameSnapshot, ranked: RankedOpeningOption[], current: number) {
  return ranked.flatMap((option, index) => index === current ? [] : [{
    rank: index + 1,
    points: total(option),
    cardIds: option.pair.map(c => c.instanceId),
    reason: compare(game, ranked[Math.min(current, index)], ranked[Math.max(current, index)]),
  }]);
}
