import { blend, clamp, ease, step, withdrawAt } from "../campaign/crownMotion";
import { lip, type Fabric } from "./pouchModel";

export type Setting = "table" | "grove" | "summit" | "void";
export type Point = { x: number; y: number };
export type Piece = Point & { size: number; angle: number };
export type Pouch = Piece & Fabric;
export type Tile = Piece & { pitch: number; lift: number; travel: number };

// In seconds, relative to a single pickup. Two Bandana tiles leave the
// same opening in succession. The grove carries both under one curled tip.
export const timing = {
  table:  { start: 0,   duration: .75, spacing: .13,  rest: 0 },
  void:   { start: 0,   duration: .96, spacing: .15,  rest: 0 },
  grove:  { start: .21, duration: .91, spacing: .073, rest: withdrawAt },
  summit: { start: .47, duration: .55, spacing: .095, rest: 1.54 },
};

export function dropProgress(setting: Setting, elapsed: number, index: number) {
  const { start, duration, spacing } = timing[setting];
  if (elapsed >= start + duration + index * spacing) return 1;
  return clamp((elapsed - start - index * spacing) / duration);
}

const pulse = (v: number) => v > 0 && v < 1 ? Math.sin(Math.PI * v) : 0;
const { abs, min, max, sin, cos, hypot } = Math;

// Both lifted paws stay under the base, even on the two low running frames.
// The server carries the pouch down the same lane as the sweet trolley.
export function porter(home: Piece, laneX: number, t: number) {
  const { x, y, size } = home;
  const out = ease((t - .075) / .48);
  const back = ease((t - 1.02) / .52);
  const reach = (laneX - x) * .82;
  const direction = Math.sign(reach) || 1;
  const stride = Number.isFinite(t) ? step(t * 17, 8) : 0;
  const running = abs(reach) > size * .18 && ((out > 0 && out < 1) || (back > 0 && back < 1));
  const pass = out - back;
  const jump = pulse((t - .49) / .26);
  const bob = running && stride % 4 === 0 ? 1 : 0;
  const foot = { x: x + reach * pass, y: y - jump * size * .115 };
  const lift = (24 - bob) * .018;
  return {
    ...foot, floor: y, jump, pose: running ? "deeRun" + stride : "deeCarry0",
    face: back === 1 || t < .075 ? 1 : back > 0 ? -direction : direction,
    bag: {
      x: foot.x, y: foot.y - size * lift, size: size * .565,
      angle: (running ? .055 * sin(t * 24) : 0) + direction * jump * .12,
    },
  };
}

export function pouchPose(home: Piece, t: number, setting: Setting, count = 1): Pouch {
  const laid = setting === "table";
  const {spacing, duration} = timing[setting];
  const last = t - max(count-1,0)*spacing/duration;
  const opening = ease(t / .16) * (1 - ease((last - .34) / .28));
  const tug = pulse((t - .065) / .24) - .62 * pulse((last - .305) / .23);
  // The supply is unlimited. Only the drawstring and collar move.
  // Sample the cloth and the occluding edge at the same phase.
  return {
    ...home, laid, open: Math.round(opening*12)/12,
    angle: home.angle + (laid ? 0 : .056 * tug),
  };
}

// Start just behind the projected lip. The chip's long axis follows the
// drawstring channel, then rolls face up as it clears the bag.
export function mouth(p: Pouch) {
  const [x,y] = lip(p).centre;
  const size = p.size * .321;
  const angle = p.angle + (p.laid ? -1.047 : .04);
  const tucked = size * (p.laid ? .79 : .63);
  return {
    x: p.x + (cos(p.angle)*x - sin(p.angle)*y)*p.size - sin(angle)*tucked,
    y: p.y + (sin(p.angle)*x + cos(p.angle)*y)*p.size + cos(angle)*tucked,
    size, angle, laid:p.laid,
  };
}

// One beat to uncinch the cord, one to lift the chip clear of the lip, then
// the throw. The second chip fans out before following its own target.
export function dropPose(from: Piece & {laid?:boolean}, to: Piece, t: number, fan: number, floating = false): Tile {
  if (t <= 0) return { ...from, lift: 0, pitch: 0, travel: 0 };
  if (t >= 1) return { ...to, lift: 0, pitch: 0, travel: 1 };
  const phase = clamp((t - .32) / .68);
  const travel = ease(phase);
  const arc = pulse(phase);
  const span = hypot(to.x - from.x, to.y - from.y);
  const side = Math.tanh((to.x - from.x) / 48);
  // On its side the bag opens along a diagonal. Slide the whole tile
  // through the rim before changing its angle or spreading a pair.
  const lift = (from.laid ? ease((t - .078) / .158) : ease((t - .10) / .26)) * (1 - travel);
  const turn = from.laid ? ease((t - .21) / .15) * (1 - travel) : lift;
  const slide = from.laid ? from.size * 1.30 * lift : 0;
  const swing = fan * .76 + (floating ? -.62 : -.23) * side;
  const size = blend(from.size, to.size, travel)
    + turn * max(from.size * .51, min(to.size, 42) - from.size) + arc * min(14, span * .032);
  const height = min(120, max(38, span * .23), max(0, (from.y + to.y) / 2 - size * .8));
  const rise = min(from.size * (from.laid ? 1.20 : 1.85), max(0, from.y - cos(from.angle) * slide - size * .65));
  return {
    x: blend(from.x, to.x, travel) + sin(from.angle) * slide + swing * size * turn + (floating ? side * arc * height * .47 : 0),
    y: blend(from.y, to.y, travel) - cos(from.angle) * slide - rise * turn - arc * height,
    size, angle: blend(from.angle, to.angle, travel) + (from.laid ? .96*turn : 0) + swing * turn * .54 + side * arc * .37,
    pitch: (.44 * turn - .69 * arc) * (floating ? 1.36 : 1),
    lift, travel,
  };
}

// The second chip slips under the first as it clears the hem. Both are
// gripped by the same hook until the fingers uncurl for the final toss.
export function heldPair(lead: Tile, other: Tile, t: number, release: number, side: number): Tile {
  const hold = ease((t - .37) / .14) * (1 - ease((t - release) / .24));
  return {
    ...other,
    x: blend(other.x, lead.x + side * .41 * lead.size, hold),
    y: blend(other.y, lead.y - .38 * lead.size, hold),
    size: blend(other.size, lead.size, hold),
    angle: blend(other.angle, lead.angle + side * .26, hold),
    pitch: blend(other.pitch, lead.pitch, hold),
  };
}
