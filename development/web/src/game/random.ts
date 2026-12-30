export function freshSeed(): number {
  return Math.floor(Math.random() * 0x100000000);
}

export function hashText(value: string, seed = 2166136261): number {
  for (let index = 0; index < value.length; index += 1) {
    seed = Math.imul(seed ^ value.charCodeAt(index), 16777619);
  }
  return seed >>> 0;
}

export function nextSeed(seed: number): number {
  return (Math.imul(seed, 1664525) + 1013904223) >>> 0;
}

export function randomInt(seed: number, max: number): { value: number; seed: number } {
  const next = nextSeed(seed);
  return {
    value: max <= 1 ? 0 : next % max,
    seed: next,
  };
}

// Version 1 used the short cycles of the low bits for deck swaps and
// ingredients. Each version consumes exactly one step per swap or chip.
export type DealVersion = 1 | 2;
export const CURRENT_DEAL_VERSION: DealVersion = 2;

export function drawIndex(rolledSeed: number, count: number, version: DealVersion): number {
  return version === 1 ? rolledSeed % count : Math.floor(rolledSeed / 0x100000000 * count);
}

export function shuffleWithSeed<T>(items: T[], seed: number, version: DealVersion = CURRENT_DEAL_VERSION): { value: T[]; seed: number } {
  const copy = [...items];
  let currentSeed = seed;
  for (let index = copy.length - 1; index > 0; index -= 1) {
    currentSeed = nextSeed(currentSeed);
    const swap = drawIndex(currentSeed, index + 1, version);
    [copy[index], copy[swap]] = [copy[swap], copy[index]];
  }
  return { value: copy, seed: currentSeed };
}
