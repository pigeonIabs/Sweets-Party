import type { ProfileFlame } from "../game/types";
import { getWasmAccel } from "../lib/wasmAccel";

export const FIRE_RESOLUTION = 208;
const N = FIRE_RESOLUTION;
const RIM = N / 3.48; // Canvas spans 174% of the avatar.
const TAU = Math.PI * 2;
const clamp = (v: number) => Math.max(0, Math.min(1, v));

type FireCellTables = {
  count: number;
  offsets: Uint32Array;
  angles: Float32Array;
  lifts: Float32Array;
  bases: Float32Array;
  bends: Float32Array;
  fades: Float32Array;
  field: Float32Array;
};

let tables: FireCellTables | null = null;
let wasmOutPtr = 0;
let wasmPalPtr = 0;
let wasmMemBuf: ArrayBufferLike | null = null;
let wasmOutView: Uint8ClampedArray | null = null;
let wasmPalView: Uint8Array | null = null;
let wasmPalOwner: RimFireSimulation | null = null;
let wasmPalVersion = -1;

// Lazily build SoA lookup tables on first flame render instead of at module import.
function ensureTables(): FireCellTables {
  if (tables) return tables;
  const offsets: number[] = [];
  const angles: number[] = [];
  const lifts: number[] = [];
  const bases: number[] = [];
  const bends: number[] = [];
  const fades: number[] = [];
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const dx = x + 0.5 - N / 2, dy = y + 0.5 - N / 2;
      const radius = Math.hypot(dx, dy);
      const height = 30 * (radius / RIM - 1);
      if (height < -2 || height > 22) continue;
      const up = -dy / radius;
      const reach = 13 + up * 5.5;
      const lift = Math.max(0, height) / reach;
      if (lift >= 1.35) continue;
      const angle = Math.atan2(dx, -dy) + dx / radius * (0.15 * lift + 0.09 * lift * lift);
      offsets.push(y * N + x);
      angles.push(angle / TAU);
      lifts.push(lift);
      bases.push(0.54 - lift * 0.8 + 0.2 * clamp(1 - height / 2.3));
      bends.push(0.24 + lift * (0.73 + up * 0.2));
      fades.push(clamp(height + 2) * clamp((22 - height) / 3) * clamp((1.35 - lift) * 4));
    }
  }
  const field = Float32Array.from({ length: 256 * 256 }, () => Math.random() * 2 - 1);
  tables = {
    count: offsets.length,
    offsets: Uint32Array.from(offsets),
    angles: Float32Array.from(angles),
    lifts: Float32Array.from(lifts),
    bases: Float32Array.from(bases),
    bends: Float32Array.from(bends),
    fades: Float32Array.from(fades),
    field,
  };
  return tables;
}

function noise(field: Float32Array, x: number, y: number, mask: number) {
  const ix = Math.floor(x), iy = Math.floor(y);
  const a = ix & mask, b = (ix + 1) & mask;
  const row = (iy & 255) << 8, next = ((iy + 1) & 255) << 8;
  let u = x - ix, v = y - iy;
  u *= u * (3 - 2 * u);
  v *= v * (3 - 2 * v);
  return (field[row + a] * (1 - u) + field[row + b] * u) * (1 - v)
    + (field[next + a] * (1 - u) + field[next + b] * u) * v;
}

export class RimFireSimulation {
  private readonly soul: boolean;
  private time = Math.random() * 100;
  private colors = new Uint8ClampedArray(256 * 4);
  private paletteVersion = 0;
  private sparks = Array.from({ length: 14 }, (_, i) => ({
    angle: (i / 13 - 0.5) * 4.2 + (Math.random() - 0.5) * 0.2,
    rate: 1.25 + Math.random(),
    phase: Math.random(),
  }));

  constructor(flame: ProfileFlame) {
    this.soul = flame === "mythic";
  }

  setPalette([shadow, body, light, core]: number[][]) {
    const stops = this.soul ? [0, 0.24, 0.31, 0.41, 0.69, 0.84, 1] : [0, 0.25, 0.36, 0.56, 0.8, 1];
    const colors = this.soul
      ? [shadow, shadow, shadow, body, body, light, core]
      : [body, shadow, body, light, core, [255, 255, 245]];
    const opacity = this.soul ? [0, 98, 242, 255, 255, 255, 255] : [0, 120, 246, 255, 255, 255];
    let band = 0;
    for (let i = 0; i < 256; i++) {
      const t = i / 255;
      if (t > stops[band + 1]) band++;
      const f = (t - stops[band]) / (stops[band + 1] - stops[band]);
      for (let c = 0; c < 3; c++) {
        this.colors[4 * i + c] = colors[band][c] * (1 - f) + colors[band + 1][c] * f;
      }
      this.colors[4 * i + 3] = opacity[band] * (1 - f) + opacity[band + 1] * f;
    }
    this.paletteVersion++;
  }

  step(seconds: number) {
    this.time += seconds;
  }

  draw(pixels: Uint8ClampedArray) {
    const wasm = getWasmAccel();
    if (wasm) {
      if (!wasmOutPtr) {
        wasmOutPtr = wasm.alloc(N * N * 4, 4);
        wasmPalPtr = wasm.alloc(256 * 4, 4);
      }
      if (wasmMemBuf !== wasm.memory.buffer) {
        wasmMemBuf = wasm.memory.buffer;
        wasmOutView = new Uint8ClampedArray(wasmMemBuf, wasmOutPtr, N * N * 4);
        wasmPalView = new Uint8Array(wasmMemBuf, wasmPalPtr, 256 * 4);
        wasmPalOwner = null;
      }
      if (wasmPalOwner !== this || wasmPalVersion !== this.paletteVersion) {
        wasmPalView!.set(this.colors);
        wasmPalOwner = this;
        wasmPalVersion = this.paletteVersion;
      }
      wasm.render_rim_fire(wasmOutPtr, wasmPalPtr, this.time, this.soul ? 1 : 0);
      pixels.set(wasmOutView!);
      return;
    }

    const { count, offsets, angles, lifts, bases, bends, fades, field } = ensureTables();
    const time = this.time;
    const colors = this.colors;
    const u32 = new Uint32Array(pixels.buffer, pixels.byteOffset, N * N);
    u32.fill(0);
    for (let k = 0; k < count; k++) {
      const angle = angles[k], lift = lifts[k];
      const flow = time * 5 - lift * 2.6;
      const curl = noise(field, angle * 16, flow, 15);
      const ripple = noise(field, angle * 32, flow * 1.8, 31);
      const u = angle + (curl * 0.032 + ripple * 0.011) * bends[k];
      const position = u * 16;
      const center = Math.round(position);
      const fuel = noise(field, center, time * 3.4 - lift * 1.25 + 87, 15);
      const distance = Math.abs(position - center);
      const tongue = Math.max(0, 1 - distance * (2 + 0.65 * lift));
      const detail = noise(field, u * 64, flow * 2.5, 63);
      let heat = bases[k] + tongue * (0.45 + fuel * 0.34) + ripple * 0.15 + detail * 0.135;
      if (this.soul) {
        heat += clamp((heat - 0.46) * 6) * tongue * lift * (0.42 + 0.24 * curl);
      }
      const halo = 0.21 - lift * 0.2 + curl * 0.04;
      const i = Math.round(clamp(Math.max(heat, halo)) * 255) * 4;
      const a = (colors[i + 3] * fades[k]) | 0;
      u32[offsets[k]] = ((a << 24) | (colors[i + 2] << 16) | (colors[i + 1] << 8) | colors[i]) >>> 0;
    }
    this.drawSparks(pixels);
  }

  private drawSparks(pixels: Uint8ClampedArray) {
    for (const { angle, rate, phase } of this.sparks) {
      const age = (this.time * rate + phase) % 1;
      const glow = Math.sin(Math.PI * age);
      const radius = RIM + 9 + age * 16;
      const cx = N / 2 + Math.sin(angle) * radius + 3 * Math.sin(this.time * 9 + angle * 3);
      const cy = N / 2 - Math.cos(angle) * radius - age * 16;
      const color = 4 * Math.round(this.soul ? 202 + glow * 53 : 130 + glow * 90);
      for (let y = Math.floor(cy) - 3; y <= cy + 3; y++) {
        if (y < 0 || y >= N) continue;
        for (let x = Math.floor(cx) - 2; x <= cx + 2; x++) {
          if (x < 0 || x >= N) continue;
          const i = (y * N + x) * 4;
          const d = Math.abs(x + 0.5 - cx) * 0.55 + Math.abs(y + 0.5 - cy) * 0.32;
          const alpha = clamp((glow - d) * 1.8);
          if (!alpha) continue;
          const behind = pixels[i + 3] / 255 * (1 - alpha);
          for (let c = 0; c < 3; c++) {
            pixels[i + c] = (this.colors[color + c] * alpha + pixels[i + c] * behind) / (alpha + behind);
          }
          pixels[i + 3] = 255 * (alpha + behind);
        }
      }
    }
  }
}
