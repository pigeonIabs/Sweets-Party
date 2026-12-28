import type { Hand } from "./soulHands";

// Only the wisps behind the mantle lag the rise and fall.
export function idleMotion(time: number) {
  const t = time % 9.6;
  const phase = t * 2 * Math.PI / 3.2;
  const hover = -Math.round(3 * Math.sin(phase));
  const trail = Math.round(2 * Math.sin(phase + .22));
  const shimmer = .21 + .075 * Math.sin(phase);

  // Quick close, short hold, softer reopening. Keep a narrow line
  // visible so a blink never reads as the eyeless Soul form.
  const elapsed = t - (t < 5 ? 2.25 : 7.55);
  const closing = elapsed < .075 ? elapsed/.075 : 1 - (elapsed-.1)/.125;
  const u = Math.max(0, Math.min(1, closing));
  return { hover, trail, shimmer, blink: u*u*(3-2*u) };
}

// Separate paths in scene space. Over 19.2 seconds the body rises six times,
// the left glove four and the right five. Ease the timing of each turn.
export function idleHand(side: number, time = 0): Hand {
  const cycle = (time % 19.2) * (2*Math.PI / 19.2);
  const left = side < 0;
  const phase = left
    ? 4*cycle + .32*Math.sin(cycle)
    : 5*cycle - .27*Math.sin(2*cycle);
  const lift = left ? -5.5*Math.sin(phase) : 5*Math.sin(phase);
  // Follow a narrow arc, giving the cuffs clearance near the mantle.
  const drift = left ? 3 + .95*Math.sin(3*cycle) + .5*lift
                     : 1.3*Math.sin(2*cycle) + .35*lift;

  return {
    x: side*(136 + drift),
    y: (left ? 52 : 35) - lift,
    angle: 0,
    shape: side<0 ? "cup" : "fan",
    open: 7,
    scale: 1,
  };
}
