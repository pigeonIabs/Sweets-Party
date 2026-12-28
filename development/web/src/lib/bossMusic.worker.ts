import { loadWasmAccel } from "./wasmAccel";

export type SynthTrackId = "grove" | "void";

self.onmessage = async ({ data }: MessageEvent<{ id: number; track: SynthTrackId; sampleRate?: number }>) => {
  const { id, track } = data;
  try {
    const wasm = await loadWasmAccel();
    if (!wasm) throw new Error("WASM synthesizer unavailable");
    const srcRate = 32000;
    const dstRate = data.sampleRate && data.sampleRate >= 8000 && data.sampleRate <= 192000
      ? Math.round(data.sampleRate)
      : srcRate;
    const srcFrames = track === "grove" ? wasm.windfall_frames() : wasm.after_door_frames();
    const srcBytes = srcFrames * 2 * 4;
    const srcPtr = wasm.alloc(srcBytes, 4);
    try {
      if (track === "grove") wasm.synth_windfall(srcPtr);
      else wasm.synth_after_the_door(srcPtr);

      if (dstRate === srcRate) {
        const left = new Float32Array(srcFrames);
        const right = new Float32Array(srcFrames);
        const view = new Float32Array(wasm.memory.buffer, srcPtr, srcFrames * 2);
        left.set(view.subarray(0, srcFrames));
        right.set(view.subarray(srcFrames, srcFrames * 2));
        self.postMessage(
          { id, sampleRate: srcRate, left, right },
          { transfer: [left.buffer, right.buffer] },
        );
      } else {
        const dstFrames = Math.round((srcFrames * dstRate) / srcRate);
        const dstBytes = dstFrames * 2 * 4;
        const dstPtr = wasm.alloc(dstBytes, 4);
        try {
          wasm.resample_planar_loop(srcPtr, srcFrames, dstPtr, dstFrames);
          const left = new Float32Array(dstFrames);
          const right = new Float32Array(dstFrames);
          const view = new Float32Array(wasm.memory.buffer, dstPtr, dstFrames * 2);
          left.set(view.subarray(0, dstFrames));
          right.set(view.subarray(dstFrames, dstFrames * 2));
          self.postMessage(
            { id, sampleRate: dstRate, left, right },
            { transfer: [left.buffer, right.buffer] },
          );
        } finally {
          wasm.dealloc(dstPtr, dstBytes, 4);
        }
      }
    } finally {
      wasm.dealloc(srcPtr, srcBytes, 4);
    }
  } catch {
    self.postMessage({ id, error: true });
  }
};
