// Shared by the court painter and the courier's screen-space path.
export const clamp = (x:number) => Math.min(1, Math.max(0,x));
export const ease = (v:number) => clamp(v)**2*(3-2*clamp(v));
export const blend = (a:number,b:number,u:number) => a+(b-a)*u;
export const step = (n:number,len:number) => Math.floor(Math.max(0,n))%len;

// Both card and drop flights claim the branch on this particular stage.
// An incoming request speeds up the return, without delaying a game action.
export const withdrawAt = 1.76;
export type DeliveryClock = { start: number; hurryAt?: number };
const branches = new WeakMap<HTMLCanvasElement, DeliveryClock>();
const hurry = 5;

export function finishSoon(clock: DeliveryClock, now: number) {
  clock.hurryAt ??= Math.max(now, clock.start);
  return clock.hurryAt + (clock.start + withdrawAt * 1000 - clock.hurryAt) / hurry;
}

export function startDelivery(now: number, stage?: HTMLCanvasElement | null): DeliveryClock {
  const previous = stage && branches.get(stage);
  const start = previous ? Math.max(now, finishSoon(previous, now)) : now;
  const clock = {start};
  if (stage) branches.set(stage, clock);
  return clock;
}

export function deliveryTime(clock: DeliveryClock, now: number) {
  const extra = Math.max(0, now - (clock.hurryAt ?? now)) * (hurry - 1);
  return (now - clock.start + extra) / 1000;
}
