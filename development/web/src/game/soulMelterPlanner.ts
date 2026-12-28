import type { AiDifficulty, GameAction, GameSnapshot } from "./types";
import type { LearningOption } from "./ai";
import { chooseLivePlannerAction } from "./soulMelterConfigured";
import { soulMelterRequest } from "./soulMelterRequest";
import { chooseVoidFinish } from "./voidStrategy";
import { crownTactic } from "./crownStrategy";

type Decision = { resolve: (value: unknown) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> };
let worker: Worker | null | undefined;
let sequence = 0;
const pending = new Map<number, Decision>();

function stopWorker(instance: Worker) {
  if (instance !== worker) return;
  instance.terminate();
  worker = undefined;
  for (const decision of pending.values()) {
    clearTimeout(decision.timer);
    decision.reject(new Error("AI planner worker stopped."));
  }
  pending.clear();
}

function createWorker(): Worker {
  const instance = new Worker(new URL("./soulMelterPlanner.worker.ts", import.meta.url), { type: "module" });
  instance.onmessage = ({ data }: MessageEvent<{ id: number; action?: GameAction | null; options?: LearningOption[]; error?: boolean }>) => {
    const decision = pending.get(data.id);
    if (!decision) return;
    clearTimeout(decision.timer);
    pending.delete(data.id);
    if (data.error) decision.reject(new Error("AI planner could not resolve the position."));
    else decision.resolve("options" in data ? data.options : data.action);
  };
  instance.onerror = instance.onmessageerror = () => stopWorker(instance);
  return instance;
}

function postToWorker<T>(payload: Record<string, unknown>, timeoutMs = 15_000): Promise<T> {
  if (worker === undefined) {
    worker = null;
    worker = createWorker();
  }
  if (!worker) return Promise.reject(new Error("AI planner worker is unavailable."));
  const target = worker;
  const id = ++sequence;
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => stopWorker(target), timeoutMs);
    pending.set(id, { resolve: resolve as (v: unknown) => void, reject, timer });
    try { target.postMessage({ ...payload, id }); }
    catch (error) { clearTimeout(timer); pending.delete(id); reject(error); }
  });
}

export async function chooseSoulMelterAction(
  game: GameSnapshot,
  difficulty: AiDifficulty = "soul-melter",
): Promise<GameAction | null> {
  return crownTactic(game, chooseVoidFinish(game, await planAction(game, difficulty)));
}

export async function analyzeLearningOptionsWorker(game: GameSnapshot): Promise<LearningOption[]> {
  try {
    return await postToWorker<LearningOption[]>({ type: "coach", game });
  } catch {
    try {
      const { analyzeGrandmasterLearningOptions } = await import("../../../ai-engine/learning-coach");
      return analyzeGrandmasterLearningOptions(game);
    } catch {
      return [];
    }
  }
}

async function planAction(game: GameSnapshot, difficulty: AiDifficulty): Promise<GameAction | null> {
  const request = soulMelterRequest(game);
  try {
    const action = await postToWorker<GameAction | null>(
      { type: "plan", request, difficulty }, game.phase === "openingDraft" ? 1500 : undefined,
    );
    if (action) return action;
  } catch {
    // A blocked, missing or unresponsive worker must not stall the table.
  }
  return chooseLivePlannerAction(request, difficulty, new URL("../lib/sweets_ai.wasm", import.meta.url).href);
}
