import { observeGame } from "../../../champion-source/policy/fixed/public-game";
import { publicProgressKey } from "../../../champion-source/policy/src/candidate/public-progress";
import { framework } from "../../../champion-source/policy/fixed/framework-config";
import { inferStarContextFromGame } from "../../../ai-engine/star-wasm";
import type { PlannerRequest } from "../../../ai-engine/policy";
import type { GameSnapshot } from "./types";

type Progress = { turn: number; states: Set<string>; last?: string; exhausted: boolean };

export function createSoulMelterRequests(): (game: GameSnapshot) => PlannerRequest {
  const games = new Map<string, Progress>();
  return game => requestForGame(game, games);
}

export const soulMelterRequest = createSoulMelterRequests();

function requestForGame(game: GameSnapshot, games: Map<string, Progress>): PlannerRequest {
  const observation = observeGame(game);
  const request: PlannerRequest = { observation, prior: [], forceProgress: false,
    budget: framework.planning.maximumTransitionsPerDecision,
    starContext: inferStarContextFromGame(game) };
  if (observation.phase !== "making") return request;
  // Engine identity routes the local history. It never reaches the planner.
  const identity = JSON.stringify([game.initialSeed, game.gameMode, game.players.map(player => player.uid), game.currentPlayerIndex]);
  let progress = games.get(identity);
  if (!progress || progress.turn !== game.turnStartedAt) {
    progress = { turn: game.turnStartedAt, states: new Set(), exhausted: false };
    games.delete(identity);
    games.set(identity, progress);
    if (games.size > 32) games.delete(games.keys().next().value!);
  }
  const state = publicProgressKey(observation);
  if (progress.last !== state) {
    progress.exhausted ||= progress.states.has(state) || progress.states.size >= 96;
    if (!progress.exhausted) progress.states.add(state);
    progress.last = state;
  }
  request.prior = [...progress.states];
  request.forceProgress = progress.exhausted;
  return request;
}
