import { forcePublicProgressAction, needsForcedProgress, rememberedPublicProgress } from "../champion-source/policy/src/candidate/public-progress";
import { actingSeat, legacyOwnedObservation, type PublicObservation } from "../champion-source/policy/fixed/public-game";
import type { DecisionContext } from "../champion-source/policy/fixed/policy-runtime";
import { generateLegalActionCandidates } from "../web/src/game/legalActions";
import type { GameAction } from "../web/src/game/types";
import { regimeWeightsFromTuning, type EvalWeights, type GameRegime, type RegimeWeightTable } from "./eval-model";
import { createTurnPlanCache, solveCookingAction, type TurnPlanCache } from "./fast-turn-solver";
import { chooseOpeningDraftAction } from "./opening-solver";
import { choosePartyGuestAction } from "./party-solver";
import {
  createStarPlanCache,
  getStarWasmSync,
  solveCookingWithStarWasm,
  solveOpeningWithStarWasm,
  solvePartyWithStarWasm,
  type StarBossContext,
  type StarPlanCache,
} from "./star-wasm";
import { DEFAULT_TUNING, type PlannerTuning } from "./tuning";

export { createPublicProgressMemory as createCandidateMemory, observePublicProgressEvent as observeCandidateEvent }
  from "../champion-source/policy/src/candidate/public-progress";

export const CANDIDATE_ID = "star-engine-rust-wasm-v1";

export type PlannerRequest = {
  observation: PublicObservation;
  prior: readonly string[];
  forceProgress: boolean;
  budget: number;
  starContext?: StarBossContext;
  openingWorlds?: number;
};

export function plannerRequestFromContext(observation: PublicObservation, context: DecisionContext): PlannerRequest {
  const uid = context.controlledSeat?.uid ?? observation.players[actingSeat(observation)].uid;
  return {
    observation,
    prior: rememberedPublicProgress(context.memory, uid),
    forceProgress: needsForcedProgress(context.memory, uid),
    budget: context.simulationBudget,
  };
}

export function chooseCandidateDecision(observation: PublicObservation, context: DecisionContext): GameAction | null {
  return choosePlannerAction(plannerRequestFromContext(observation, context));
}

export function createPlannerPolicy(
  tuning: PlannerTuning,
  regimeOverrides?: Partial<Record<GameRegime, Partial<EvalWeights>>>,
  useStarWasm = true,
) {
  const table = regimeWeightsFromTuning(tuning, regimeOverrides);
  const cache = createTurnPlanCache();
  const starCache = createStarPlanCache();
  return (request: PlannerRequest) => chooseWithTable(request, table, cache, starCache, useStarWasm);
}

export const choosePlannerAction = createPlannerPolicy(DEFAULT_TUNING);

function chooseWithTable(
  { observation, forceProgress, starContext, openingWorlds }: PlannerRequest,
  table: RegimeWeightTable,
  cache: TurnPlanCache,
  starCache: StarPlanCache,
  useStarWasm: boolean,
): GameAction | null {
  const starReady = useStarWasm && getStarWasmSync() !== null;

  if (observation.phase === "openingDraft") {
    cache.contextKey = "";
    cache.queue = [];
    starCache.contextKey = "";
    starCache.queue = [];
    if (starReady) {
      const game = legacyOwnedObservation(observation);
      const action = solveOpeningWithStarWasm(observation, game, { worlds: openingWorlds }, starContext);
      if (action) return action;
    }
    return chooseOpeningDraftAction(observation, table);
  }
  if (observation.phase !== "making" && observation.phase !== "party") return null;

  const game = legacyOwnedObservation(observation);
  if (observation.phase === "party") {
    cache.contextKey = "";
    cache.queue = [];
    starCache.contextKey = "";
    starCache.queue = [];
    const legal = generateLegalActionCandidates(game).map(c => c.action);
    if (starReady) {
      const action = solvePartyWithStarWasm(observation, game, legal, {}, starContext);
      if (action) return action;
    }
    return choosePartyGuestAction(observation, legal);
  }

  if (forceProgress) {
    cache.contextKey = "";
    cache.queue = [];
    starCache.contextKey = "";
    starCache.queue = [];
    const legal = generateLegalActionCandidates(game);
    return forcePublicProgressAction(game, legal.map(c => c.action), legal) ?? legal[0]?.action ?? null;
  }

  if (starReady) {
    const action = solveCookingWithStarWasm(observation, game, starCache, {}, starContext);
    if (action) return action;
  }

  return solveCookingAction(observation, game, table, cache);
}

export { DEFAULT_TUNING } from "./tuning";
