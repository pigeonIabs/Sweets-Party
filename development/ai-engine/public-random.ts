import type { PublicObservation } from "../champion-source/policy/fixed/public-game";

export function publicSearchSeed(observation: PublicObservation): number {
  const state = JSON.stringify([
    observation.gameMode, observation.currentPlayerIndex, observation.drawActionsTaken, observation.partyCursor,
    observation.market.map(token => token.kind === "ingredient" ? token.type : token.helper),
    observation.openGuests.map(guest => guest.id), observation.hiddenCounts,
    observation.players.map(player => [player.score, player.hearts, player.reserve.map(token => token.type),
      player.activeRecipes.map(recipe => [recipe.id, recipe.slots.map(slot => slot.filled?.type)]),
      player.completedRecipes.map(recipe => recipe.id), player.guests.map(guest => guest.id)]),
  ]);
  let hash = 2166136261;
  for (let index = 0; index < state.length; index++) hash = Math.imul(hash ^ state.charCodeAt(index), 16777619);
  return hash >>> 0;
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
