import aiWasmUrl from "../lib/sweets_ai.wasm?url";
import { analyzeGrandmasterLearningOptions } from "../../../ai-engine/learning-coach";
import type { PlannerRequest } from "../../../ai-engine/policy";
import { chooseLivePlannerAction } from "./soulMelterConfigured";
import type { AiDifficulty, GameSnapshot } from "./types";

type WorkerMessage =
  | { type?: "plan"; id: number; request: PlannerRequest; difficulty?: AiDifficulty }
  | { type: "coach"; id: number; game: GameSnapshot };

self.onmessage = async ({ data }: MessageEvent<WorkerMessage>) => {
  const { id } = data;
  try {
    if (data.type === "coach") {
      const options = analyzeGrandmasterLearningOptions(data.game);
      self.postMessage({ id, options });
      return;
    }
    const { request, difficulty } = data;
    const action = await chooseLivePlannerAction(request, difficulty ?? "soul-melter", aiWasmUrl);
    self.postMessage({ id, action });
  } catch {
    self.postMessage({ id, error: true });
  }
};
