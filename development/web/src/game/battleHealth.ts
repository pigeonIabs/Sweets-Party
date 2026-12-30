// The player keeps the original 76 HP pool across all three encounters.
// Store the HP at each cleared door, never a second copy of live damage.
export const groveHealth = [22,18,0] as const;
export const summitHealth = [34,14,12] as const;
export const VOID_HP = 32;
export const RUSH_MAGOLOR_HP = 2 * VOID_HP;
export const RUSH_HP = groveHealth[1] + summitHealth[1] + summitHealth[2] + VOID_HP;

export interface RushState {
  clears: number[];
  assisted?: boolean;
  entranceSeen?: boolean;
  /** A replay of one failed door. It never advances or replaces the saved run. */
  practice?: boolean;
}

export function entryHp(rush: RushState) {
  return rush.clears.at(-1) ?? RUSH_HP;
}
