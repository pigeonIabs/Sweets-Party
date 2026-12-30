import wasmUrl from "./sweets_accel.wasm?url";

export interface WasmAccelExports {
  memory: WebAssembly.Memory;
  alloc: (size: number, align: number) => number;
  dealloc: (ptr: number, size: number, align: number) => void;
  windfall_frames: () => number;
  synth_windfall: (outPtr: number) => number;
  after_door_frames: () => number;
  synth_after_the_door: (outPtr: number) => number;
  resample_planar_loop: (srcPtr: number, srcFrames: number, dstPtr: number, dstFrames: number) => void;
  render_void_eyes: (
    outPtr: number,
    bufW: number,
    bufH: number,
    px: number,
    py: number,
    seconds: number,
    night: number,
    scene: number,
  ) => void;
  render_rim_fire: (outPtr: number, palettePtr: number, time: number, soul: number) => void;
  decode_cel_mesh: (
    bytesPtr: number,
    length: number,
    size: number,
    pointsPtr: number,
    indicesPtr: number,
  ) => void;
  grove_snare_capacity?: () => number;
  render_grove_snare: (
    backPtr: number,
    frontPtr: number,
    lipPtr: number,
    samplesPtr: number,
    sampleCount: number,
    split: number,
    night: number,
    sink: number,
  ) => void;
}

let loaded: WasmAccelExports | null = null;
let loading: Promise<WasmAccelExports | null> | null = null;

export function getWasmAccel(): WasmAccelExports | null {
  if (!loaded && !loading) {
    void loadWasmAccel();
  }
  return loaded;
}

export function loadWasmAccel(): Promise<WasmAccelExports | null> {
  if (loaded) return Promise.resolve(loaded);
  if (loading) return loading;
  loading = (async () => {
    try {
      const response = await fetch(wasmUrl);
      if (!response.ok) return null;
      let instance: WebAssembly.Instance;
      if (typeof WebAssembly.instantiateStreaming === "function") {
        try {
          ({ instance } = await WebAssembly.instantiateStreaming(response.clone(), {}));
        } catch {
          const bytes = await response.arrayBuffer();
          ({ instance } = await WebAssembly.instantiate(bytes, {}));
        }
      } else {
        const bytes = await response.arrayBuffer();
        ({ instance } = await WebAssembly.instantiate(bytes, {}));
      }
      loaded = instance.exports as unknown as WasmAccelExports;
      return loaded;
    } catch {
      return null;
    }
  })();
  return loading;
}
