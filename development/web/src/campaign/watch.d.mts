export type WatchLayout = readonly (readonly [x:number, y:number, scale:number, tilt:number])[];
export function watch(dot: (x: number, y: number, color: string) => void,
  width: number, height: number, playerX: number, playerY: number, seconds: number, night: boolean,
  scene?: boolean | "draft", layout?: WatchLayout): void;
