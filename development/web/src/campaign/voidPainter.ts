import { getWasmAccel } from "../lib/wasmAccel";
import { watch } from "./watch.mjs";

// Close one last eyelid around the actual doorway as the walking sprite
// steps through it. Keep the aperture on the map's native pixel grid.
export function closeVoidEye(canvas: HTMLCanvasElement, x: number, y: number, zoom: number, progress: number, night: boolean) {
  const w = Math.ceil(innerWidth/zoom), h = Math.ceil(innerHeight/zoom);
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#040109";
  ctx.fillRect(0,0,w,h);
  if (progress >= 1) return;
  const open = 1-progress;
  const extent = Math.max(x,w-x,y,h-y);
  const rx = 1.9*extent*open;
  const ry = 1.6*extent*open*open;
  ctx.fillStyle = night ? "#442061" : "#622d83";
  for (let i=Math.max(0,Math.floor(x-rx));i<Math.min(w,x+rx);i++) {
    const d = (i+.5-x)/rx;
    const r = Math.round(ry*(1-d*d));
    if (r<=0) continue;
    const top = Math.round(y)-r;
    ctx.fillRect(i,top-2,1,2*r+4);
    ctx.clearRect(i,top,1,2*r);
  }
}

let wasmBufPtr = 0;
let wasmBufBytes = 0;
let wasmViewBuf: ArrayBufferLike | null = null;
let wasmViewLen = 0;
let wasmOutView: Uint8ClampedArray | null = null;

// Keep the bitmap at the same resolution as the world paintings, including
// their half-screen bleed. Only repaint while the void is visible.
export function voidPainter(canvas: HTMLCanvasElement, scene: "map" | "draft" | "battle" = "map") {
  const ctx = canvas.getContext("2d")!;
  const colors = new Map<string,number>();
  const sceneCode = scene === "map" ? 0 : scene === "draft" ? 1 : 2;
  let buffer = ctx.createImageData(Math.max(1, canvas.width), Math.max(1, canvas.height));
  let pixels = new Uint32Array(buffer.data.buffer);
  function dot(x:number, y:number, color:string) {
    let value = colors.get(color);
    if (value === undefined) {
      const rgb = parseInt(color,16);
      value = (0xff000000 | (rgb & 255) << 16 | rgb & 0xff00 | rgb >> 16) >>> 0;
      colors.set(color,value);
    }
    if (scene !== "map") {
      if (x>=0 && x<buffer.width && y>=0 && y<buffer.height) pixels[y*buffer.width+x] = value;
    } else pixels[(y+buffer.height/4)*buffer.width+x+buffer.width/4] = value;
  }
  return (x:number,y:number,seconds:number,night:boolean) => {
    const bw = canvas.width, bh = canvas.height;
    if (bw <= 0 || bh <= 0) return;
    const wasm = getWasmAccel();
    if (wasm) {
      const need = bw * bh * 4;
      if (wasmBufBytes < need) {
        if (wasmBufPtr) wasm.dealloc(wasmBufPtr, wasmBufBytes, 4);
        wasmBufPtr = wasm.alloc(need, 4);
        wasmBufBytes = need;
      }
      wasm.render_void_eyes(wasmBufPtr, bw, bh, x, y, seconds, night ? 1 : 0, sceneCode);
      if (buffer.width !== bw || buffer.height !== bh) {
        buffer = ctx.createImageData(bw, bh);
        pixels = new Uint32Array(buffer.data.buffer);
      }
      if (wasmViewBuf !== wasm.memory.buffer || wasmViewLen !== need) {
        wasmViewBuf = wasm.memory.buffer;
        wasmViewLen = need;
        wasmOutView = new Uint8ClampedArray(wasmViewBuf, wasmBufPtr, need);
      }
      buffer.data.set(wasmOutView!);
      ctx.putImageData(buffer, 0, 0);
      return;
    }
    if (buffer.width !== bw || buffer.height !== bh) {
      buffer = ctx.createImageData(bw, bh);
      pixels = new Uint32Array(buffer.data.buffer);
    }
    pixels.fill(0);
    const scale = scene === "map" ? 2 : 1;
    watch(dot,bw/scale,bh/scale,x,y,seconds,night,scene === "draft" ? "draft" : scene === "battle");
    ctx.putImageData(buffer,0,0);
  };
}
