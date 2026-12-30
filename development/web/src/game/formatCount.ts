/** English labels for regular units such as “point” or “pink sweet”. */
export function formatCount(count: number, unit: string): string {
  return `${count} ${unit}${count === 1 ? "" : "s"}`;
}
