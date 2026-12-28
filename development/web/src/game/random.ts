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

export function shuffleWithSeed<T>(items: T[], seed: number): { value: T[]; seed: number } {
  const copy = [...items];
  let currentSeed = seed;
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const step = randomInt(currentSeed, index + 1);
    currentSeed = step.seed;
    [copy[index], copy[step.value]] = [copy[step.value], copy[index]];
  }
  return { value: copy, seed: currentSeed };
}
