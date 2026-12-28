import type { IngredientToken, IngredientType } from "../../../../web/src/game/types.js";

type Requirement = { type: Exclude<IngredientType, "wild"> };

/** Exact matching for ingredient compatibility. Each ordinary ingredient has
 * edges only to its own type, and every wildcard reaches every requirement.
 * Match each type first, then use wildcards for the remaining requirements.
 * Physical IDs remain unique even when several views contain the same token.
 */
export function ingredientMatchingCapacity(open: readonly Requirement[], tokens: readonly IngredientToken[]): number {
  const requirements = new Map<IngredientType, number>();
  const supply = new Map<IngredientType, number>();
  const physical = new Map<string, IngredientType>();
  for (const slot of open) requirements.set(slot.type, (requirements.get(slot.type) ?? 0) + 1);
  for (const token of tokens) {
    const previous = physical.get(token.id);
    // Inconsistent aliases belong to malformed input. Preserve the generic
    // matching path instead of treating one ID as two physical resources.
    if (previous !== undefined && previous !== token.type) return genericCapacity(open, tokens);
    if (previous !== undefined) continue;
    physical.set(token.id, token.type);
    supply.set(token.type, (supply.get(token.type) ?? 0) + 1);
  }
  let ordinary = 0;
  for (const [type, count] of requirements) ordinary += Math.min(count, supply.get(type) ?? 0);
  return ordinary + Math.min(open.length - ordinary, supply.get("wild") ?? 0);
}

function genericCapacity(open: readonly Requirement[], tokens: readonly IngredientToken[]): number {
  const assigned = new Map<string, number>();
  const augment = (index: number, seen: Set<string>): boolean => {
    const slot = open[index];
    if (!slot) return false;
    for (const token of tokens) {
      if (seen.has(token.id) || (token.type !== "wild" && token.type !== slot.type)) continue;
      seen.add(token.id);
      const previous = assigned.get(token.id);
      if (previous === undefined || augment(previous, seen)) { assigned.set(token.id, index); return true; }
    }
    return false;
  };
  let matched = 0;
  for (let index = 0; index < open.length; index++) if (augment(index, new Set<string>())) matched++;
  return matched;
}
