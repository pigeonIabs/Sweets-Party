import type { GameSnapshot, Token } from "./types";

// Keep the last deal's IDs in their holes until a replacement arrives.
// The market list itself stays in draw order for rules and AI decisions.
export function marketGrid(game: Pick<GameSnapshot, "market" | "marketSlots" | "campaign">, reserved?: Token[]) {
  const grid = [...(game.marketSlots ?? game.campaign?.voidMagic?.spell?.grid ?? [])];
  const chips = reserved?.length ? [...game.market, ...reserved] : game.market;
  let occupied: Set<string> | undefined;
  for (const chip of chips) {
    if (grid.includes(chip.id)) continue;
    // Most calls inspect an unchanged grid. Only a new chip can need a hole.
    const inPlay = occupied ??= new Set(chips.map(t => t.id));
    const hole = grid.findIndex(id => !inPlay.has(id));
    if (hole < 0) grid.push(chip.id);
    else grid[hole] = chip.id;
  }
  return grid;
}
