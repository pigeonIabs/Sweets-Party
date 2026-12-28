import { chooseDifficultyAction } from "../../../ai-engine/difficulty-ladder";
import { choosePlannerAction, createPlannerPolicy, DEFAULT_TUNING, type PlannerRequest } from "../../../ai-engine/policy";
import { initStarWasmBrowser } from "../../../ai-engine/star-wasm";
import type { AiDifficulty } from "./types";

function configuredPlanner() {
  // Vite resolves the optional bundle at build time. Standalone Node callers
  // can still use the source planner without Vite's import.meta extension.
  try {
    const installed = import.meta.glob<{ chooseCertifiedAction: typeof choosePlannerAction }>("./soulMelterQualified.mjs", { eager: true });
    return installed["./soulMelterQualified.mjs"]?.chooseCertifiedAction ?? choosePlannerAction;
  } catch (error) {
    if (typeof import.meta.glob === "function") throw error;
    return choosePlannerAction;
  }
}

export const chooseConfiguredPlannerAction = configuredPlanner();

let startup: Promise<void> | undefined;
let fallback: typeof choosePlannerAction | undefined;

// Wait only on the first request. If the download is slow, later decisions
// automatically pick up the loaded model without paying another timeout.
async function startStarNet(wasmUrl: string, timeoutMs: number) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      initStarWasmBrowser(wasmUrl),
      new Promise<void>(resolve => { timer = setTimeout(resolve, timeoutMs); }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

// The worker and its local fallback must use the same model and draft budget.
export async function chooseLivePlannerAction(request: PlannerRequest, difficulty: AiDifficulty, wasmUrl: string) {
  if (difficulty !== "soul-melter" && difficulty !== "soul-melter-ex") {
    return chooseDifficultyAction(request, difficulty);
  }
  const opening = request.observation.phase === "openingDraft";
  startup ??= startStarNet(wasmUrl, opening ? 350 : 1500);
  await startup;
  // Evaluate all three pairs against the same sampled deals. Leave the
  // full search budget intact for cooking, parties and offline evaluation.
  if (fallback) return fallback(request);
  try {
    return chooseConfiguredPlannerAction(opening ? { ...request, openingWorlds: 3 } : request);
  } catch (error) {
    if (!(error instanceof WebAssembly.RuntimeError)) throw error;
    console.warn("StarNet stopped. Switching to the TypeScript solver.", error);
    fallback = createPlannerPolicy(DEFAULT_TUNING, undefined, false);
    return fallback(request);
  }
}
