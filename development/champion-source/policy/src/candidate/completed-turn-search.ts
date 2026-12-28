import { publicProgressKey } from "./public-progress.js";
import { cloneSearchWorld, freezeSampledDecks } from "./search-world-clone.js";
import { GUEST_LIBRARY } from "../../../../web/src/game/data.js";
import { countRecipesByColor, scoreGuestForPlayer } from "../../../../web/src/game/logic.js";
import { generateLegalActionCandidates } from "../../../../web/src/game/legalActions.js";
import { applyGameActionInPlace } from "../../../../web/src/game/logic.js";
import type { GameAction, GameSnapshot, IngredientToken, RoomState } from "../../../../web/src/game/types.js";
import { actingSeat, legacyPublicGame, samplePublicWorld, type PublicObservation } from "../../fixed/public-game.js";
import { progressKey } from "../../fixed/planning.js";
import { ingredientMatchingCapacity } from "./resource-capacity.js";
import type { LegalActionCandidate } from "../../../../web/src/game/aiProtocol.js";

export type CompletedTurnOptions = {
  fallback: GameAction | null;
  orderedActions: readonly GameAction[];
  rootCandidates?: readonly LegalActionCandidate[];
  priorPublicStates?: readonly string[];
  chooseContinuation: (game: GameSnapshot, candidates: readonly LegalActionCandidate[]) => GameAction | null;
  admissibleCandidates: (game: GameSnapshot, candidates: readonly LegalActionCandidate[]) => readonly LegalActionCandidate[];
  subjectUid: string;
  includePublicReply?: boolean;
  maximumTransitions?: number;
  rootWidth?: number;
  samples?: number;
  stepsPerRoot?: number;
};
type Leaf = { completion?: "turn" | "reply" | "game"; complete: boolean; value: number | null; transitions: number; depth: number; reason: string };
export type CompletedTurnReport = {
  action: GameAction | null;
  override: boolean;
  transitions: number;
  pairedRoots: number;
  roots: Array<{ action: GameAction; leaves: Leaf[]; pairedGains: number[] }>;
};
const key = (action: GameAction | null) => JSON.stringify(action);

/** Compare completed legal turns on identical public belief worlds. Every
 * root receives the same declared transition allowance. A partial route is
 * unresolved and can never outscore a completed champion comparison.
 */
export function chooseCompletedTurnPlan(observation: PublicObservation, options: CompletedTurnOptions): CompletedTurnReport {
  const report: CompletedTurnReport = { action: options.fallback, override: false, transitions: 0, pairedRoots: 0, roots: [] };
  if (!options.fallback || observation.phase !== "making"
    || observation.players[actingSeat(observation)]?.uid !== options.subjectUid) return report;
  const scoringView = publicScoringViewFactory(observation);
  const publicGame = options.rootCandidates ? null : legacyPublicGame(observation);
  const legal = options.rootCandidates ?? options.admissibleCandidates(publicGame!, generateLegalActionCandidates(publicGame!));
  const legalByKey = new Map<string, LegalActionCandidate>();
  for (const candidate of legal) {
    const actionKey = key(candidate.action);
    if (!legalByKey.has(actionKey)) legalByKey.set(actionKey, candidate);
  }
  const fallbackKey = key(options.fallback);
  if (!legalByKey.has(fallbackKey)) return report;
  const width = Math.max(2, Math.min(6, Math.floor(options.rootWidth ?? 4)));
  const roots = [options.fallback];
  const rootKeys = new Set([fallbackKey]);
  const families = new Set<string>();
  const stop = legal.find(candidate => candidate.kind === "end" || candidate.kind === "pass")?.action;
  const stopKey = stop ? key(stop) : fallbackKey;
  const reserveStop = stop && stopKey !== fallbackKey ? 1 : 0;
  const candidates = options.orderedActions.map(action => ({ action, key: key(action) }))
    .filter(entry => legalByKey.has(entry.key) && entry.key !== stopKey);
  for (const entry of candidates) {
    if (roots.length >= width - reserveStop) break;
    const action = entry.action;
    const candidate = legalByKey.get(entry.key)!;
    const target = "playerUid" in action ? action.playerUid === options.subjectUid ? "own" : "rival" : "none";
    const family = candidate.kind + "/" + target;
    if (families.has(family) || rootKeys.has(entry.key)) continue;
    families.add(family); roots.push(action); rootKeys.add(entry.key);
  }
  for (const entry of candidates) {
    if (roots.length >= width - reserveStop) break;
    if (!rootKeys.has(entry.key)) { roots.push(entry.action); rootKeys.add(entry.key); }
  }
  if (stop && !rootKeys.has(stopKey)) roots.push(stop);
  if (roots.length < 2) return report;
  const samples = Math.max(1, Math.min(3, Math.floor(options.samples ?? 2)));
  const maximum = Math.max(1, Math.min(256, Math.floor(options.maximumTransitions ?? 128)));
  const quota = Math.min(Math.floor(options.stepsPerRoot ?? 8), Math.floor(maximum / (roots.length * samples)) - (options.includePublicReply ? 1 : 0));
  if (quota < 2) return report;
  report.roots = roots.map(action => ({ action, leaves: [], pairedGains: [] }));
  for (let sample = 0; sample < samples; sample++) {
    let world: RoomState;
    try { world = samplePublicWorld(observation, publicSeed(observation, sample)); }
    catch { return report; }
    freezeSampledDecks(world);
    for (const root of report.roots) {
      const leaf = completeRoute(world, root.action, options, quota, scoringView);
      root.leaves.push(leaf); report.transitions += leaf.transitions;
    }
  }
  const champion = report.roots[0];
  if (champion.leaves.some(leaf => leaf.reason === "visited-real-root")) {
    const resolved = report.roots.filter(root => root.leaves.every(leaf => leaf.complete && leaf.value !== null && (leaf.completion ?? "turn") === (root.leaves[0]?.completion ?? "turn")));
    const coherentCompletion = new Set(resolved.map(root => root.leaves[0]?.completion ?? "turn")).size <= 1;
    resolved.sort((left,right) => Math.min(...right.leaves.map(leaf => leaf.value!)) - Math.min(...left.leaves.map(leaf => leaf.value!)));
    const safe = (coherentCompletion ? resolved[0] : undefined) ?? report.roots.find(root => key(root.action) === stopKey)
      ?? report.roots.find(root => root.leaves.every(leaf => leaf.reason !== "visited-real-root"));
    if (safe) { report.action = safe.action; report.override = key(safe.action) !== fallbackKey; }
    return report;
  }
  const completion = champion.leaves[0]?.completion ?? "turn";
  if (champion.leaves.some(leaf => !leaf.complete || (leaf.completion ?? "turn") !== completion)) return report;
  let bestMinimumGain = 0.1;
  for (const root of report.roots.slice(1)) {
    for (let sample = 0; sample < samples; sample++) {
      const base = champion.leaves[sample];
      const leaf = root.leaves[sample];
      if (base?.complete && leaf?.complete && base.value !== null && leaf.value !== null && (leaf.completion ?? "turn") === completion) root.pairedGains.push(leaf.value - base.value);
    }
    if (root.pairedGains.length !== samples) continue;
    report.pairedRoots++;
    const minimumGain = Math.min(...root.pairedGains);
    if (minimumGain > bestMinimumGain) {
      report.action = root.action; report.override = true; bestMinimumGain = minimumGain;
    }
  }
  return report;
}

function originalCompleteRoute(world: RoomState, root: GameAction, options: CompletedTurnOptions, quota: number,
  scoringView: (game: GameSnapshot) => GameSnapshot): Leaf {
  const room = cloneSearchWorld(world);
  const visited = new Set<string>();
  let action: GameAction | null = root;
  let transitions = 0;
  while (room.game && transitions < quota) {
    const game = room.game;
    if (game.phase === "party") return { complete: false, value: null, transitions, depth: transitions, reason: "unresolved-party" };
    if (game.phase === "finished" || (transitions > 0 && game.players[actingSeat(game)]?.uid !== options.subjectUid)) {
      return { complete: true, value: stateValue(game, options.subjectUid), transitions, depth: transitions, reason: "completed-turn" };
    }
    if (game.phase !== "making") return { complete: false, value: null, transitions, depth: transitions, reason: "unresolved-phase" };
    if (transitions === 1 && options.priorPublicStates?.includes(publicProgressKey(game))) {
      return { complete: false, value: null, transitions, depth: transitions, reason: "visited-real-root" };
    }
    const state = progressKey(game);
    if (visited.has(state)) return { complete: false, value: null, transitions, depth: transitions, reason: "repeated-state" };
    visited.add(state);
    // Root actions were admitted on this exact public observation before sampling.
    // Every later state receives a newly generated and admitted action set.
    if (transitions > 0) {
      const publicGame = scoringView(game);
      const legal = options.admissibleCandidates(publicGame, generateLegalActionCandidates(publicGame));
      action = options.chooseContinuation(publicGame, legal);
      // Close the route inside its equal quota when an explicit stop is legal.
      if (transitions === quota - 1) action = legal.find(candidate => candidate.kind === "end" || candidate.kind === "pass")?.action ?? action;
      if (!action || (!legal.some(candidate => candidate.action === action)
        && !legal.some(candidate => key(candidate.action) === key(action)))) {
        return { complete: false, value: null, transitions, depth: transitions, reason: "unresolved-action" };
      }
    }
    if (!action) {
      return { complete: false, value: null, transitions, depth: transitions, reason: "unresolved-action" };
    }
    const actor = game.players[actingSeat(game)];
    try {
      if (!applyGameActionInPlace(room, actor.uid, action, transitions + 1)) break;
    } catch { break; }
    transitions++;
  }
  const game = room.game;
  const complete = Boolean(game && game.phase !== "party" && (game.phase === "finished" || game.players[actingSeat(game)]?.uid !== options.subjectUid));
  return { complete, value: complete && game ? stateValue(game, options.subjectUid) : null,
    transitions, depth: transitions, reason: complete ? "completed-turn" : "unresolved-budget" };
}

/** A synchronous read-only scoring facade. The whitelist comes from the
 * authoritative public observation. Hidden contents and engine identity fields
 * come exclusively from its placeholder adapter, never from the sampled world.
 * The caller's scorer reads the facade before the engine mutates the branch.
 */
export function publicScoringViewFactory(observation: PublicObservation) {
  const fields = Object.keys(observation).filter(key => key !== "hiddenCounts") as Array<keyof GameSnapshot>;
  let maximumTemplate: GameSnapshot | undefined;
  const placeholders = new Map<string, Pick<GameSnapshot,"bag"|"recipeDeck"|"setupReturnedRecipes"|"guestDeck">>();
  return (game: GameSnapshot): GameSnapshot => {
    const counts = { recipes: game.recipeDeck.length, guests: game.guestDeck.length,
      returnedRecipes: game.setupReturnedRecipes.length, bag: game.bag.length };
    if (!maximumTemplate || counts.recipes > maximumTemplate.recipeDeck.length
      || counts.guests > maximumTemplate.guestDeck.length || counts.returnedRecipes > maximumTemplate.setupReturnedRecipes.length
      || counts.bag > maximumTemplate.bag.length) {
      maximumTemplate = legacyPublicGame({ ...observation, hiddenCounts: {
        recipes: Math.max(counts.recipes, maximumTemplate?.recipeDeck.length ?? observation.hiddenCounts.recipes),
        guests: Math.max(counts.guests, maximumTemplate?.guestDeck.length ?? observation.hiddenCounts.guests),
        returnedRecipes: Math.max(counts.returnedRecipes, maximumTemplate?.setupReturnedRecipes.length ?? observation.hiddenCounts.returnedRecipes),
        bag: Math.max(counts.bag, maximumTemplate?.bag.length ?? observation.hiddenCounts.bag),
      } });
    }
    const cacheKey = JSON.stringify(counts);
    let decks = placeholders.get(cacheKey);
    if (!decks) {
      decks = { recipeDeck: maximumTemplate.recipeDeck.slice(0,counts.recipes),
        guestDeck: maximumTemplate.guestDeck.slice(0,counts.guests),
        setupReturnedRecipes: maximumTemplate.setupReturnedRecipes.slice(0,counts.returnedRecipes),
        bag: maximumTemplate.bag.slice(0,counts.bag) };
      placeholders.set(cacheKey,decks);
    }
    const view = { ...maximumTemplate, ...decks };
    for (const field of fields) (view as any)[field] = game[field];
    view.players = game.players.map(player => ({ uid: player.uid, seat: player.seat,
      controller: player.controller, displayName: "Player " + (player.seat + 1), score: player.score,
      reserve: player.reserve, activeRecipes: player.activeRecipes, completedRecipes: player.completedRecipes,
      guests: player.guests, guestQuota: player.guestQuota, hearts: player.hearts, guestScore: player.guestScore }));
    view.log = game.log.map(({title, body}) => ({title, body}));
    view.setupDraft = game.setupDraft ? { playerIndex: game.setupDraft.playerIndex,
      choices: game.setupDraft.choices, selectedIds: game.setupDraft.selectedIds } : null;
    return view;
  };
}

function stateValue(game: GameSnapshot, uid: string): number {
  const own = game.players.find(player => player.uid === uid)!;
  const opposition = Math.max(...game.players.filter(player => player.uid !== uid).map(player => player.score));
  const margin = own.score - opposition;
  if (game.phase === "finished") {
    const tiedWinners = game.players.filter(player => player.score === own.score).length;
    return margin + (margin >= 0 ? 1000 / tiedWinners : -1000);
  }
  const open = own.activeRecipes.flatMap(recipe => recipe.slots.filter(slot => !slot.filled));
  const resources = [...own.reserve, ...game.market].filter((token): token is IngredientToken => token.kind === "ingredient");
  // One physical allocation across all commitments, always owned by our seat
  // after the actor changes. Another seat's turn hand is never our resource.
  return publicTerminalMargin(game, uid) + ingredientMatchingCapacity(open, resources) * 0.15;
}

function publicSeed(observation: PublicObservation, sample: number): number {
  const source = JSON.stringify({ sample, mode: observation.gameMode, seat: actingSeat(observation),
    market: observation.market.map(token => token.id), players: observation.players.map(player => [player.uid, player.score]) });
  let hash = 2166136261;
  for (const character of source) hash = Math.imul(hash ^ character.charCodeAt(0), 16777619);
  return hash >>> 0;
}

const publicGuestOfferProfiles = new Map<string, number>();
function expectedPublicGuestOffer(player: GameSnapshot["players"][number], copies: number): number {
  const counts = countRecipesByColor(player.completedRecipes);
  const key = [counts.pink, counts.blue, counts.yellow, counts.brown, copies].join("/");
  const cached = publicGuestOfferProfiles.get(key);
  if (cached !== undefined) return cached;
  const base = GUEST_LIBRARY.map(guest => scoreGuestForPlayer(player, guest));
  const scores = Array.from({ length: copies }, () => base).flat().sort((a,b) => a-b);
  const n = scores.length;
  // Each unordered three-card offer is equally likely in the canonical public
  // pool. The probability its greatest sorted index is i is C(i,2)/C(n,3).
  const denominator = n * (n - 1) * (n - 2);
  let value = 0;
  for (let index = 2; index < n; index++) value += scores[index] * 3 * index * (index - 1) / denominator;
  publicGuestOfferProfiles.set(key,value);
  if (publicGuestOfferProfiles.size > 256) publicGuestOfferProfiles.delete(publicGuestOfferProfiles.keys().next().value!);
  return value;
}
function publicTerminalMargin(game: GameSnapshot, uid: string): number {
  // Deck length is a public count. The sampled deck's identities and order are
  // excluded from this analytic value. Quotas use the engine's current hearts.
  const copies = Math.max(1, Math.ceil(game.guestDeck.length / GUEST_LIBRARY.length));
  const values = game.players.map(player => ({ uid: player.uid,
    value: player.score + (3 + player.hearts) * expectedPublicGuestOffer(player,copies) + ownedCompletionPoints(player) }));
  const own = values.find(player => player.uid === uid)!;
  return own.value - Math.max(...values.filter(player => player.uid !== uid).map(player => player.value));
}

/** Attained whole-recipe points from one physical allocation of our current
 * visible reserve. Market ingredients belong to no seat and are excluded.
 * The bounded frontier returns only feasible subsets, including on exhaustion.
 */
function ownedCompletionPoints(player: GameSnapshot["players"][number]): number {
  const resources=player.reserve.filter((token):token is IngredientToken=>token.kind==="ingredient");
  if(!resources.length)return 0;
  const frontier:Array<{open:Array<{type:Exclude<IngredientToken["type"],"wild">}>;points:number}>=[{open:[],points:0}];
  let best=0,work=0;
  for(const recipe of player.activeRecipes){
    const open=recipe.slots.filter(slot=>!slot.filled);
    if(!open.length)continue;
    const added:typeof frontier=[];
    for(const previous of frontier){
      if(work++>=256)return best;
      const requirements=[...previous.open,...open];
      if(requirements.length>resources.length || ingredientMatchingCapacity(requirements,resources)!==requirements.length)continue;
      const points=previous.points+recipe.points;best=Math.max(best,points);added.push({open:requirements,points});
    }
    frontier.push(...added);
  }
  return best;
}

function completeRoute(world:RoomState,root:GameAction,options:CompletedTurnOptions,quota:number,scoringView:(game:GameSnapshot)=>GameSnapshot):Leaf{
  return options.includePublicReply ? completePublicReplyRoute(world,root,options,quota,scoringView)
    : originalCompleteRoute(world,root,options,quota,scoringView);
}
function completePublicReplyRoute(world: RoomState, root: GameAction, options: CompletedTurnOptions, quota: number,
  scoringView: (game: GameSnapshot) => GameSnapshot): Leaf {
  const room = cloneSearchWorld(world);
  const visited = new Set<string>();
  let action: GameAction | null = root;
  let transitions = 0;
  while (room.game && transitions < quota + 1) {
    const game = room.game;
    if (game.phase === "finished") {
      return { completion: "game", complete: true, value: stateValue(game, options.subjectUid), transitions, depth: transitions, reason: "finished" };
    }
    if (game.phase === "party") return { complete: false, value: null, transitions, depth: transitions, reason: "unresolved-party" };
    if (game.phase !== "making") return { complete: false, value: null, transitions, depth: transitions, reason: "unresolved-phase" };
    if (transitions === 1 && options.priorPublicStates?.includes(publicProgressKey(game))) {
      return { complete: false, value: null, transitions, depth: transitions, reason: "visited-real-root" };
    }
    const state = progressKey(game);
    if (visited.has(state)) return { complete: false, value: null, transitions, depth: transitions, reason: "repeated-state" };
    visited.add(state);
    const actor = game.players[actingSeat(game)];
    const reply = transitions > 0 && actor.uid !== options.subjectUid;
    if (!reply && transitions >= quota) return { complete: false, value: null, transitions, depth: transitions, reason: "unresolved-budget" };
    if (transitions > 0) {
      const publicGame = scoringView(game);
      const legal = options.admissibleCandidates(publicGame, generateLegalActionCandidates(publicGame));
      action = options.chooseContinuation(publicGame, legal);
      // Keep the original complete-own-turn quota and use one otherwise unused
      // edge for the next player's reply inside the declared global allowance.
      if (!reply && transitions === quota - 1) action = legal.find(candidate => candidate.kind === "end" || candidate.kind === "pass")?.action ?? action;
      if (!action || (!legal.some(candidate => candidate.action === action)
        && !legal.some(candidate => key(candidate.action) === key(action)))) {
        return { complete: false, value: null, transitions, depth: transitions, reason: "unresolved-action" };
      }
    }
    if (!action) return { complete: false, value: null, transitions, depth: transitions, reason: "unresolved-action" };
    try {
      if (!applyGameActionInPlace(room, actor.uid, action, transitions + 1)) break;
    } catch { break; }
    transitions++;
    if (reply) {
      const following = room.game;
      const complete = Boolean(following && (following.phase === "making" || following.phase === "finished"));
      return { completion: following?.phase === "finished" ? "game" : "reply", complete, value: complete && following ? stateValue(following, options.subjectUid) : null,
        transitions, depth: transitions, reason: complete ? "completed-public-reply" : "unresolved-reply-phase" };
    }
  }
  const game = room.game;
  const complete = Boolean(game && game.phase === "finished");
  return { completion: "game", complete, value: complete && game ? stateValue(game, options.subjectUid) : null,
    transitions, depth: transitions, reason: complete ? "finished" : "unresolved-budget" };
}
