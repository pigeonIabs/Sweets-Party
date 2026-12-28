import { cloneSearchWorld, freezeSampledDecks } from "./search-world-clone.js";
import { generateLegalActionCandidates } from "../../../../web/src/game/legalActions.js";
import { applyGameActionInPlace } from "../../../../web/src/game/logic.js";
import type { GameAction, GameSnapshot } from "../../../../web/src/game/types.js";
import type { LegalActionCandidate } from "../../../../web/src/game/aiProtocol.js";
import { actingSeat, samplePublicWorld, type PublicObservation } from "../../fixed/public-game.js";
import { publicScoringViewFactory } from "./completed-turn-search.js";

export type CompletedPartyOptions = {
  fallback: GameAction | null;
  orderedActions: readonly GameAction[];
  chooseContinuation(game: GameSnapshot, candidates: readonly LegalActionCandidate[]): GameAction | null;
  subjectUid: string;
  maximumTransitions?: number;
};
type DraftLeaf = { complete: boolean; value: number | null; firstPlace: number | null; transitions: number };
export function chooseCompletedPartyPlan(observation: PublicObservation, options: CompletedPartyOptions) {
  const report = { action: options.fallback, override: false, transitions: 0, pairedRoots: 0,
    roots: options.orderedActions.map(action => ({ action, leaves: [] as DraftLeaf[], gains: [] as number[] })) };
  if (observation.phase !== "party" || !options.fallback || report.roots.length < 2
    || observation.players[actingSeat(observation)]?.uid !== options.subjectUid) return report;
  const maximum = Math.max(0, Math.min(256, Math.floor(options.maximumTransitions ?? 256)));
  const quota = Math.min(32, Math.floor(maximum / (2 * report.roots.length)));
  const remaining = Math.min(observation.partyQueue.length - observation.partyCursor,
    observation.hiddenCounts.guests + observation.openGuests.length);
  if (!Number.isFinite(quota) || quota < 1 || remaining > quota) return report;
  const uid = options.subjectUid;
  const view = publicScoringViewFactory(observation);
  const publicKey = JSON.stringify({ mode: observation.gameMode, cursor: observation.partyCursor,
    players: observation.players.map(player => [player.uid, player.score, player.guests.map(guest => guest.instanceId)]),
    guests: observation.openGuests.map(guest => guest.instanceId) });
  let seed = 2166136261;
  for (const char of publicKey) seed = Math.imul(seed ^ char.charCodeAt(0), 16777619);
  for (let sample = 0; sample < 2; sample++) {
    let world;
    try { world = samplePublicWorld(observation, (seed + Math.imul(sample + 1, 0x9e3779b1)) >>> 0); }
    catch { return report; }
    freezeSampledDecks(world);
    for (const root of report.roots) {
      const room = cloneSearchWorld(world);
      let action: GameAction | null = root.action;
      let steps = 0;
      while (room.game?.phase === "party" && steps < quota) {
        const game = room.game;
        if (steps > 0) {
          const publicGame = view(game);
          const legal = generateLegalActionCandidates(publicGame);
          action = options.chooseContinuation(publicGame, legal);
          if (!action || !legal.some(choice => choice.action === action)) break;
        }
        if (!action) break;
        try { if (!applyGameActionInPlace(room, game.players[actingSeat(game)].uid, action, room.version + 1)) break; }
        catch { break; }
        steps++;
      }
      report.transitions += steps;
      const game = room.game!;
      const own = game.players.find(player => player.uid === uid)!;
      const complete = game.phase === "finished";
      const best = Math.max(...game.players.map(player => player.score));
      const tied = game.players.filter(player => player.score === best).length;
      const firstPlace = complete ? (own.score === best ? 1 / tied : 0) : null;
      const margin = own.score - Math.max(...game.players.filter(player => player.uid !== uid).map(player => player.score));
      root.leaves.push({ complete, firstPlace, value: complete ? margin + (firstPlace! > 0 ? 1000 * firstPlace! : -1000) : null, transitions: steps });
    }
  }
  let bestMinimum = 0.1;
  for (const root of report.roots.slice(1)) {
    for (let sample = 0; sample < 2; sample++) {
      const base = report.roots[0].leaves[sample];
      const leaf = root.leaves[sample];
      if (base.complete && leaf.complete) root.gains.push(leaf.value! - base.value!);
    }
    if (root.gains.length !== 2) continue;
    report.pairedRoots++;
    const minimum = Math.min(...root.gains);
    if (minimum > bestMinimum) { report.action = root.action; report.override = true; bestMinimum = minimum; }
  }
  return report;
}
