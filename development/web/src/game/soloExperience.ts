import { actionToken, emptyTally, tallyAction, type ServiceTally } from "./soloTally";
import { INVITATIONS, MENUS, menuStamps, stops } from "./pinBook";
import { STAGES, stageById, type Stage, type StageGoal } from "./stages";
import { STAGE_BOOKMARK_KEY, available, cleared, earnedClear, finishStages, readStages, recordStage, stageStatus, type Passages, type StageProgress, type StageStatus } from "./campaign";
import { importChapters, migratedPieceId, migratedPrizeKey, owns, PRIZES, wonPrizes } from "./souvenirs";
import { normalizeRoomCode } from "./roomCode";
import { hashText } from "./random";
import { formatCount } from "./formatCount";
import { learningActionKey, type LearningOption } from "./ai";
import { findCoachOption } from "./coachComparison";
import { canonicalHeartColors, HELPERS, INGREDIENTS } from "./data";
import type { ActionEffects } from "./actionEffects";
import { activePlayer, countRecipesByColor, scoreGuestForPlayer, setupDraftForPlayer } from "./logic";
import { voidBattle } from "./voidBattle";
import { crownBattle } from "./crown";
import type {
  AiDifficulty,
  CharacterTokenId,
  GameAction,
  GameMode,
  GameSnapshot,
  HelperType,
  PlayerState,
} from "./types";

export type SoloRoute = "free" | "campaign" | "challenge";
export type SoloPace = "relaxed" | "brisk" | "instant";
export type SoloObjectiveKind = StageGoal["kind"] | "hearts" | "score" | "helpers" | "gifts" | "guests" | "accuracy";

export type SoloPreferences = {
  route: SoloRoute;
  campaignId: string;
  challengeId: string;
  pace: SoloPace;
  adaptiveCoach: boolean;
};

export type SoloContentDefinition = {
  id: string;
  title: string;
  kicker: string;
  description: string;
  objective: { kind: SoloObjectiveKind; target: number; label: string };
  gameMode: GameMode;
  totalPlayers: number;
  difficulty: AiDifficulty;
  rivals?: readonly CharacterTokenId[];
  seedSalt: string;
};

export type SoloMetrics = ServiceTally & {
  strategicMoves: number;
  optimalMoves: number;
};

export type SoloDecisionRecord = {
  actionKey: string;
  chosenLabel: string;
  recommendedLabel: string;
  chosenRank: number;
  scoreGap: number;
  phase: GameSnapshot["phase"];
  recommendationReasons: string[];
};

export type SoloSession = {
  version: 1;
  albumVersion?: SoloProgress["version"];
  seed: number;
  route: SoloRoute;
  contentId: string | null;
  startedAt: number;
  finalized: boolean;
  ownedAtStart?: string[];
  stageAvailableAtStart?: boolean;
  voidEntranceSeen?: boolean;
  crownEntranceSeen?: boolean;
  ownedAtPause?: string[];
  newPrizes?: string[];
  previouslyCleared?: boolean;
  metrics: SoloMetrics;
  decisions: SoloDecisionRecord[];
};

export type SoloProgress = {
  version: 4;
  // A stored puzzle piece from a retired milestone is separate from a
  // real guest signature or a completed menu.
  keptPieces?: string[];
  lastService?: { key: string; previouslyCleared?: boolean; newPrizes: string[] };
  stageCredit?: { key: string; counts: Record<string, number> };
  gamesPlayed: number;
  wins: number;
  completedRecipes: number;
  heartsCreated: number;
  helpersUsed: number;
  ingredientsTaken: number;
  giftPoints: number;
  conversions: number;
  universalDropsSpent: number;
  guestsInvited: number;
  guestPoints: number;
  totalScore: number;
  stages: StageProgress;
  passages?: Passages;
  carried: string[];
  challengeBest: Record<string, number>;
  strategicMoves: number;
  optimalMoves: number;
  totalScoreGap: number;
  achievementPuzzleSlots: Record<string, number>;
  unlockedAchievementIds: string[];
  achievementResets?: Record<string, AchievementReset>;
};

// Restart a goal without rewriting the lifetime stats shared by other goals.
// Single-game records track a fresh best. Stage goals wait for another clear.
type AchievementReset = { start?: number; best?: number };
export type AchievementEdits = { resetAll: boolean; changes: Record<string, boolean> };

export type SoloAchievement = {
  id: string;
  title: string;
  description: string;
  group: "service" | "campaign" | "mastery" | "sweets" | "guests";
  isUnlocked: (progress: SoloProgress) => boolean;
  progressLabel: (progress: SoloProgress) => string;
  baseline?: (progress: SoloProgress) => AchievementReset;
};

export type SoloOutcome = {
  passed: boolean;
  objectiveLabel: string;
  value: number;
  target: number;
  progressLabel: string;
};

export type SoloPostgameReport = {
  outcome: SoloOutcome | null;
  accuracy: number;
  measuredDecisions: number;
  pivotal: SoloDecisionRecord[];
  headline: string;
  summary: string;
  stageStatus: StageStatus | null;
  newPrizes: string[];
  previouslyCleared?: boolean;
  stats: Array<{ label: string; value: string; note: string }>;
};

const SOLO_PREFERENCES_KEY = "ksp-solo-experience";
// Keep previous editions intact. Older cached builds must not overwrite
// stage progress or claim a prize for a stage that has never been played.
const LEGACY_PROGRESS_KEY = "ksp-solo-progress";
const V2_PROGRESS_KEY = "ksp-solo-progress-v2";
const V3_PROGRESS_KEY = "ksp-solo-progress-v3";
const SOLO_PROGRESS_KEY = "ksp-solo-progress-v4";
const SOLO_SESSION_PREFIX = "ksp-solo-session:";
export type SavedStage = { code: string; stage: Stage };

// The title's Continue slot can point to a different table than the campaign bookmark.
export function resumableSoloCode(code: string, stages: StageProgress) {
  const session = code ? loadSoloSession(code) : null;
  const stage = session?.route === "campaign" ? stageById(session.contentId) : undefined;
  return stage && !available(stages, stage) ? "" : code;
}

export function loadSavedStage(lastSolo: string, stages: StageProgress): SavedStage | null {
  let bookmark = "";
  try { bookmark = window.localStorage.getItem(STAGE_BOOKMARK_KEY) ?? ""; }
  catch { /* Continue can still recover the most recent solo room. */ }
  for (const code of new Set([bookmark, lastSolo].map(normalizeRoomCode))) {
    const session = code ? loadSoloSession(code) : null;
    const stage = session?.route === "campaign" && !session.finalized ? stageById(session.contentId) : undefined;
    if (stage && available(stages, stage)) return { code, stage };
  }
  return null;
}

export function saveStageBookmark(saved: SavedStage | null) {
  try {
    if (saved) window.localStorage.setItem(STAGE_BOOKMARK_KEY, saved.code);
    else window.localStorage.removeItem(STAGE_BOOKMARK_KEY);
    return true;
  } catch { return false; }
}

export const SOLO_PACE_OPTIONS: ReadonlyArray<{ id: SoloPace; label: string; description: string; aiDelayMs: number }> = [
  { id: "relaxed", label: "Relaxed", description: "Rivals pause between decisions", aiDelayMs: 420 },
  { id: "brisk", label: "Brisk", description: "Rivals make decisions quickly", aiDelayMs: 120 },
  { id: "instant", label: "Instant", description: "Rivals make decisions immediately", aiDelayMs: 0 },
];

export const SCENARIO_CHALLENGES: readonly SoloContentDefinition[] = [
  {
    id: "heart-parade",
    title: "Heart Parade",
    kicker: "Color challenge",
    description: "Build a long connected chain while a Heart Baker races for the same colors.",
    objective: { kind: "hearts", target: 3, label: "Create 3 hearts" },
    gameMode: "classic",
    totalPlayers: 2,
    difficulty: "sizzling-threat",
    seedSalt: "challenge-heart-parade",
  },
  {
    id: "helper-harmony",
    title: "Helper Harmony",
    kicker: "Timing challenge",
    description: "Use every helper opportunity to build a high-tempo extended match.",
    objective: { kind: "helpers", target: 4, label: "Activate 4 helpers" },
    gameMode: "extended",
    totalPlayers: 3,
    difficulty: "fiery-showdown",
    seedSalt: "challenge-helper-harmony",
  },
  {
    id: "generous-genius",
    title: "Generous Genius",
    kicker: "Table challenge",
    description: "Earn points from carefully chosen gifts while preserving control of the table.",
    objective: { kind: "gifts", target: 10, label: "Earn 10 points from rival placements" },
    gameMode: "extended",
    totalPlayers: 4,
    difficulty: "infernal-crisis",
    seedSalt: "challenge-generous-genius",
  },
  {
    id: "perfect-service",
    title: "Perfect Service",
    kicker: "Decision challenge",
    description: "Play a complete match with precise choices under a demanding rival table.",
    objective: { kind: "accuracy", target: 70, label: "Reach 70 percent move accuracy" },
    gameMode: "extended",
    totalPlayers: 3,
    difficulty: "soul-melter",
    seedSalt: "challenge-perfect-service",
  },
] as const;

const stageAchievements = STAGES.map((stage): SoloAchievement => {
  const id = "campaign-" + stage.id;
  const isUnlocked = (p: SoloProgress) => !p.achievementResets?.[id] && earnedClear(p.stages, stage.id);
  return {
    id, group: "campaign", title: stops[stage.id][1],
    description: `${stage.title} · ${stage.goal.label}.`,
    isUnlocked,
    progressLabel: p => {
      const tries = p.stages[stage.id]?.attempts ?? 0;
      return isUnlocked(p) ? "Cleared" : `Stage ${stage.number} · ${tries} ${tries === 1 ? "try" : "tries"}`;
    },
  };
});

// Single-table feats use visible board results, independent of the coach.
const soloFeats = [
  { id: "rainbow-menu", title: "Rainbow Menu", target: 4, label: "Serve all 4 sweet colors" },
  { id: "matching-set", title: "Matching Set", target: 3, label: "Serve 3 sweets of the same color" },
  { id: "double-act", title: "Double Act", target: 2, label: "Call 2 different helpers" },
  { id: "five-guests", title: "Room for Five", target: 5, label: "Invite 5 guests" },
  { id: "six-point-guest", title: "Star Guest", target: 6, label: "Score 6 points from one guest" },
  { id: "heart-chain", title: "Warp Star Express", target: 3, label: "Link 3 consecutive sweets with 2 hearts" },
  { id: "midnight-snack", title: "Midnight Snack", target: 2, label: "Serve Meta Knight’s Late-Night Secret Parfait and invite a blue guest" },
  { id: "one-point-win", title: "By a Whisker", target: 1, label: "Win by exactly 1 point" },
] as const;

function singleGameAchievement(id: string, title: string, description: string, target: number, recordId = id): SoloAchievement {
  const best = (p: SoloProgress) => {
    const reset = p.achievementResets?.[id];
    return reset ? reset.best ?? 0 : p.challengeBest[recordId] ?? 0;
  };
  return {
    id, title, group: "mastery", description,
    isUnlocked: p => best(p) >= target,
    progressLabel: p => `${Math.min(best(p), target)} / ${target}`,
  };
}

const featAchievements = soloFeats.map(({ id, title, target, label }) =>
  singleGameAchievement(id, title, `${label} in one solo game.`, target));

function longestChain(player: PlayerState) {
  const hearts = player.completedRecipes.map(canonicalHeartColors);
  let best = 0, run = 0;
  for (let i = 0; i < hearts.length; i++) {
    run = i && hearts[i - 1][1] === hearts[i][0] ? run + 1 : 1;
    best = Math.max(best, run);
  }
  return best;
}

function featValues(player: PlayerState, metrics: SoloMetrics, margin: number): Record<typeof soloFeats[number]["id"], number> {
  const colors = countRecipesByColor(player.completedRecipes);
  return {
    "rainbow-menu": Object.values(colors).filter(count => count > 0).length,
    "matching-set": Math.max(...Object.values(colors)),
    "double-act": Object.values(metrics.helperCounts).filter(count => count > 0).length,
    "five-guests": player.guests.length,
    "six-point-guest": Math.max(0, ...player.guests.map(guest => scoreGuestForPlayer(player, guest, colors))),
    "heart-chain": longestChain(player),
    "midnight-snack": Number(player.completedRecipes.some(card => card.id === "22"))
      + Number(player.guests.some(card => card.type === "color" && card.color === "blue")),
    "one-point-win": Number(margin === 1),
  };
}

const menuAchievements = MENUS.map(({ id, cards, title }): SoloAchievement => ({
  id, title, group: "sweets",
  description: "Serve these sweets across solo games. " + cards.map(card => card.name).join(", ") + ".",
  isUnlocked: p => menuStamps(p, id) === 7,
  progressLabel: p => countProgress(cards.filter((_, i) => menuStamps(p, id) & (1 << i)).length, 3, "sweets"),
}));
const invitationAchievements = INVITATIONS.map(({ id, title, goal }): SoloAchievement => ({
  ...singleGameAchievement(id, title, goal, 1), group: "guests",
  progressLabel: p => menuStamps(p, id) ? "Guest scored" : "Score at least 1 point from this guest.",
}));

// These nine addresses predate the twelve-door route. Never infer them
// from today's order, which would shuffle existing chapter/region pieces.
const replacementPieceIds = ["campaign-hills", "campaign-shore", "campaign-clouds", "campaign-keep",
  "rainbow-menu", "matching-set", "double-act", "five-guests", "six-point-guest"];
export function currentAchievementId(id: string) {
  return migratedPieceId(id, replacementPieceIds);
}

export const SOLO_ACHIEVEMENTS: readonly SoloAchievement[] = [
  ...stageAchievements,
  ...menuAchievements,
  ...invitationAchievements,
  ...milestoneAchievements("service", "services", [
    [1, "Opening Time", "Finish a solo game.", "opening-time"],
    [5, "Café Regular", "Finish 5 solo games.", "cafe-regular"],
    [10, "Table by the Window", "Finish 10 solo games.", "sweet-streak"],
  ], p => p.gamesPlayed, "game", "games"),
  ...milestoneAchievements("service", "wins", [
    [1, "First Place", "Win a solo game.", "table-champion"],
    [3, "Blue Ribbon", "Win 3 solo games."],
    [10, "Dream Land Champion", "Win 10 solo games."],
  ], p => p.wins, "win", "wins"),
  ...milestoneAchievements("service", "recipes", [
    [3, "First Tray", "Complete 3 sweets."],
    [50, "Seconds for Kirby", "Complete 50 sweets."],
    [100, "Still Hungry?", "Complete 100 sweets."],
  ], p => p.completedRecipes, "sweet", "sweets"),
  ...milestoneAchievements("service", "hearts", [
    [15, "Friend Hearts", "Create 15 heart links."],
  ], p => p.heartsCreated, "heart", "hearts"),
  ...milestoneAchievements("service", "helpers", [
    [1, "Helping Hand", "Activate 1 helper."],
    [10, "Friendly Faces", "Activate 10 helpers."],
    [50, "Everyone’s Here", "Activate 50 helpers."],
  ], p => p.helpersUsed, "helper", "helpers"),
  ...milestoneAchievements("service", "ingredients", [
    [25, "Stock the Pantry", "Take 25 ingredients."],
  ], p => p.ingredientsTaken, "ingredient", "ingredients"),
  ...milestoneAchievements("service", "gifts", [
    [75, "On the House", "Earn 75 points from rival placements."],
  ], p => p.giftPoints, "gift point", "gift points"),
  ...milestoneAchievements("service", "conversions", [
    [1, "A Drop of Magic", "Complete an ingredient exchange."],
  ], p => p.conversions, "exchange", "exchanges"),
  ...milestoneAchievements("service", "guests", [
    [1, "First Invitation", "Invite 1 guest."],
  ], p => p.guestsInvited, "guest", "guests"),
  ...milestoneAchievements("service", "guest-points", [
    [10, "Party Favor", "Earn 10 guest points."],
  ], p => p.guestPoints, "guest point", "guest points"),
  ...milestoneAchievements("service", "score", [
    [100, "Triple Digits", "Earn 100 total points."],
    [1500, "Purple Star", "Earn 1,500 total points."],
  ], p => p.totalScore, "point", "points"),
  ...featAchievements,
  ...SCENARIO_CHALLENGES.filter(c => c.objective.kind !== "accuracy").map(({ id, title, objective }) =>
    singleGameAchievement(`mastery-${id}`, title, `${objective.label} in a single solo game.`, objective.target, id)),
] as const;

export function unlockedSoloAchievements(progress: SoloProgress) {
  const permanentlyUnlocked = new Set(progress.unlockedAchievementIds);
  return SOLO_ACHIEVEMENTS.filter((achievement) => permanentlyUnlocked.has(achievement.id) || achievement.isUnlocked(progress));
}

export function editSoloAchievements(
  progress: SoloProgress, { resetAll, changes }: AchievementEdits, live = progress,
): SoloProgress {
  const unlocked = new Set(progress.unlockedAchievementIds);
  const resets = { ...progress.achievementResets };
  for (const goal of SOLO_ACHIEVEMENTS) {
    if (changes[goal.id] === true) {
      unlocked.add(goal.id);
      delete resets[goal.id];
    } else if (resetAll || changes[goal.id] === false) {
      unlocked.delete(goal.id);
      resets[goal.id] = goal.baseline?.(live) ?? {};
    }
  }
  const keptPieces = progress.keptPieces?.filter(id => !resetAll && changes[id] === undefined);
  const next = { ...progress, keptPieces, unlockedAchievementIds: [...unlocked], achievementResets: resets };
  // Keep earned cosmetics (including equipped items and the completed mural pin).
  const retained = PRIZES.filter(prize => owns(progress, prize) && !owns(next, prize));
  if (retained.length) next.carried = [...progress.carried, ...retained.map(prize => prize.key)];
  return next;
}

export function createHundredPercentSoloProgress(progress: SoloProgress): SoloProgress {
  const challengeBest = {
    ...progress.challengeBest,
    ...Object.fromEntries(MENUS.map(({ id }) => [id, 7])),
    ...Object.fromEntries(INVITATIONS.map(({ id }) => [id, 1])),
    ...Object.fromEntries(soloFeats.map(({ id, target }) => [id, Math.max(progress.challengeBest[id] ?? 0, target)])),
    ...Object.fromEntries(
      SCENARIO_CHALLENGES.map((challenge) => [
        challenge.id,
        Math.max(progress.challengeBest[challenge.id] ?? 0, challenge.objective.target),
      ]),
    ),
  };
  const unlockedAchievementIds = [...new Set([
    ...progress.unlockedAchievementIds,
    ...SOLO_ACHIEVEMENTS.map((achievement) => achievement.id),
  ])];

  return assignAchievementPuzzleSlots({
    ...progress,
    gamesPlayed: Math.max(progress.gamesPlayed, 50),
    wins: Math.max(progress.wins, 30),
    completedRecipes: Math.max(progress.completedRecipes, 200),
    heartsCreated: Math.max(progress.heartsCreated, 60),
    helpersUsed: Math.max(progress.helpersUsed, 100),
    ingredientsTaken: Math.max(progress.ingredientsTaken, 600),
    giftPoints: Math.max(progress.giftPoints, 150),
    conversions: Math.max(progress.conversions, 50),
    universalDropsSpent: Math.max(progress.universalDropsSpent, 25),
    guestsInvited: Math.max(progress.guestsInvited, 50),
    guestPoints: Math.max(progress.guestPoints, 125),
    totalScore: Math.max(progress.totalScore, 7500),
    stages: finishStages(progress.stages),
    keptPieces: undefined,
    challengeBest,
    strategicMoves: Math.max(progress.strategicMoves, 250),
    optimalMoves: Math.max(progress.optimalMoves, 250),
    achievementResets: undefined,
    unlockedAchievementIds,
  });
}

export function soloProgressWithActiveSession(
  progress: SoloProgress,
  session: SoloSession | null,
  game: GameSnapshot | null,
  humanUid: string | null,
  roomCode?: string,
): SoloProgress {
  if (!game || game.campaign?.rush || !session || session.finalized || session.seed !== game.initialSeed) return progress;
  const player = game.players.find((entry) => entry.uid === humanUid);
  if (!player) return progress;
  const tally = game.campaign?.tally ?? session.metrics;
  const totals = {
    completedRecipes: player.completedRecipes.length,
    heartsCreated: player.hearts,
    helpersUsed: tally.helpersUsed,
    ingredientsTaken: tally.ingredientsTaken,
    giftPoints: tally.opponentPlacementPoints,
    conversions: tally.conversions,
    universalDropsSpent: tally.universalDropsSpent,
    guestsInvited: player.guests.length,
    guestPoints: player.guestScore,
    totalScore: player.score,
    strategicMoves: session.metrics.strategicMoves,
    optimalMoves: session.metrics.optimalMoves,
    totalScoreGap: session.decisions.reduce((sum, decision) => sum + decision.scoreGap, 0),
  };
  // A saved stage can coexist with a Free Play game. Count each action once,
  // even when the player earns more rewards elsewhere before resuming it.
  const stageKey = roomCode && game.campaign ? serviceKey(roomCode, game) : null;
  if (stageKey && stageKey === progress.lastService?.key) return progress;
  const credited = stageKey && progress.stageCredit?.key === stageKey ? progress.stageCredit.counts : {};
  const next = { ...progress };
  let changed = false;
  for (const stat of Object.keys(totals) as Array<keyof typeof totals>) {
    const difference = totals[stat] - (credited[stat] ?? 0);
    if (!Number.isFinite(difference) || difference === 0) continue;
    next[stat] += difference;
    changed = true;
  }
  if (stageKey) {
    if (!changed) return progress;
    next.stageCredit = { key: stageKey, counts: totals };
  }
  return next;
}

export function assignAchievementPuzzleSlots(progress: SoloProgress): SoloProgress {
  const pieceCount = SOLO_ACHIEVEMENTS.length;
  const validAchievementIds = new Set(SOLO_ACHIEVEMENTS.map((achievement) => achievement.id));
  const usedSlots = new Set<number>();
  const achievementPuzzleSlots: Record<string, number> = {};

  for (const [achievementId, slot] of Object.entries(progress.achievementPuzzleSlots ?? {})) {
    if (!validAchievementIds.has(achievementId) || !Number.isInteger(slot) || slot < 0 || slot >= pieceCount || usedSlots.has(slot)) continue;
    achievementPuzzleSlots[achievementId] = slot;
    usedSlots.add(slot);
  }

  const openSlots = Array.from({ length: pieceCount }, (_, index) => index).filter((slot) => !usedSlots.has(slot));
  for (const achievement of SOLO_ACHIEVEMENTS) {
    if (achievementPuzzleSlots[achievement.id] !== undefined) continue;
    const randomIndex = Math.floor(Math.random() * openSlots.length);
    const [slot] = openSlots.splice(randomIndex, 1);
    achievementPuzzleSlots[achievement.id] = slot;
  }

  return { ...progress, achievementPuzzleSlots };
}

export function loadSoloPreferences(): SoloPreferences {
  const fallback: SoloPreferences = {
    route: "free",
    campaignId: STAGES[0].id,
    challengeId: SCENARIO_CHALLENGES[0].id,
    pace: "brisk",
    adaptiveCoach: true,
  };
  const parsed = readJson<Partial<SoloPreferences>>(SOLO_PREFERENCES_KEY);
  if (!parsed) return fallback;
  return {
    route: ["free", "campaign", "challenge"].includes(parsed.route ?? "") ? parsed.route as SoloRoute : fallback.route,
    campaignId: stageById(parsed.campaignId)?.id ?? fallback.campaignId,
    challengeId: SCENARIO_CHALLENGES.some((entry) => entry.id === parsed.challengeId) ? parsed.challengeId! : fallback.challengeId,
    pace: SOLO_PACE_OPTIONS.some((entry) => entry.id === parsed.pace) ? parsed.pace! : fallback.pace,
    adaptiveCoach: parsed.adaptiveCoach ?? true,
  };
}

export function saveSoloPreferences(preferences: SoloPreferences) {
  window.localStorage.setItem(SOLO_PREFERENCES_KEY, JSON.stringify(preferences));
}

type StoredProgress = Partial<Omit<SoloProgress, "version">> & { campaignCompleted?: unknown; travel?: unknown; mapStars?: Record<string, unknown> };

// Preserve pins earned on the old maps without carrying pickup data into new saves.
const oldStarCounts = { grove: 17, hill: 18, drain: 20, void: 5 };

function readProgress(key: string) {
  const value = readJson<StoredProgress>(key);
  return value && typeof value === "object" && !Array.isArray(value) ? value : null;
}

function savedPrizes(keys: unknown) {
  return [...new Set(stringArray(keys).map(migratedPrizeKey).filter(key => PRIZES.some(prize => prize.key === key)))];
}

function readAchievementResets(saved: SoloProgress["achievementResets"]) {
  if (!saved || typeof saved !== "object") return;
  const resets: Record<string, AchievementReset> = {};
  for (const { id } of SOLO_ACHIEVEMENTS) {
    const entry = saved[id];
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const reset: AchievementReset = {};
    if (entry.start !== undefined) reset.start = positiveInteger(entry.start);
    if (entry.best !== undefined) {
      reset.best = positiveInteger(entry.best);
      if (id.startsWith("menu-") && reset.best > 7) reset.best = 0;
    }
    resets[id] = reset;
  }
  return resets;
}

export function loadSoloProgress(): SoloProgress {
  const current = readProgress(SOLO_PROGRESS_KEY) ?? readProgress(V3_PROGRESS_KEY);
  const parsed = current ?? readProgress(V2_PROGRESS_KEY) ?? readProgress(LEGACY_PROGRESS_KEY);
  const previous = importChapters(
    stringArray(parsed?.campaignCompleted), stringArray(parsed?.unlockedAchievementIds),
    numberRecord(parsed?.achievementPuzzleSlots), replacementPieceIds, current ? undefined : parsed?.travel,
  );
  const mapPins = Object.entries(oldStarCounts).flatMap(([id, count]) =>
    current?.mapStars?.[id] === 2 ** count - 1 ? ["pin/" + id] : []);
  const progress = assignAchievementPuzzleSlots({
    version: 4,
    keptPieces: [...new Set([...previous.keptPieces, ...stringArray(parsed?.keptPieces)])]
      .filter(id => previous.pieces.includes(id) && (id.startsWith("invite-") || id.startsWith("menu-"))),
    gamesPlayed: positiveInteger(parsed?.gamesPlayed),
    wins: positiveInteger(parsed?.wins),
    completedRecipes: positiveInteger(parsed?.completedRecipes),
    heartsCreated: positiveInteger(parsed?.heartsCreated),
    helpersUsed: positiveInteger(parsed?.helpersUsed),
    ingredientsTaken: positiveInteger(parsed?.ingredientsTaken),
    giftPoints: positiveInteger(parsed?.giftPoints),
    conversions: positiveInteger(parsed?.conversions),
    universalDropsSpent: positiveInteger(parsed?.universalDropsSpent),
    guestsInvited: positiveInteger(parsed?.guestsInvited),
    guestPoints: positiveInteger(parsed?.guestPoints),
    totalScore: positiveInteger(parsed?.totalScore),
    stages: readStages(current?.stages),
    passages: { peak: current?.passages?.peak === true, dark: current?.passages?.dark === true },
    stageCredit: typeof current?.stageCredit?.key === "string" ? {
      key: current.stageCredit.key, counts: numberRecord(current.stageCredit.counts),
    } : undefined,
    lastService: typeof parsed?.lastService?.key === "string" ? {
      key: parsed.lastService.key,
      previouslyCleared: parsed.lastService.previouslyCleared === true,
      newPrizes: savedPrizes(parsed.lastService.newPrizes),
    } : undefined,
    carried: savedPrizes([...stringArray(parsed?.carried), ...previous.carried, ...mapPins]),
    challengeBest: numberRecord(parsed?.challengeBest),
    strategicMoves: positiveInteger(parsed?.strategicMoves),
    optimalMoves: positiveInteger(parsed?.optimalMoves),
    totalScoreGap: positiveNumber(parsed?.totalScoreGap),
    achievementPuzzleSlots: previous.slots,
    unlockedAchievementIds: previous.pieces,
    achievementResets: readAchievementResets(current?.achievementResets),
  });
  for (const { id } of MENUS) {
    const bits = progress.challengeBest[id];
    if (!Number.isInteger(bits) || bits < 0 || bits > 7) delete progress.challengeBest[id];
  }
  return { ...progress, unlockedAchievementIds: unlockedSoloAchievements(progress).map(a => a.id) };
}

export function saveSoloProgress(progress: SoloProgress): boolean {
  try {
    window.localStorage.setItem(SOLO_PROGRESS_KEY, JSON.stringify(progress));
    return true;
  } catch { return false; }
}

export function loadSoloSession(roomCode: string): SoloSession | null {
  const parsed = readJson<SoloSession>(soloSessionKey(roomCode));
  if (parsed?.version !== 1 || !parsed.metrics || !Array.isArray(parsed.decisions)) return null;
  if (parsed.newPrizes) parsed.newPrizes = savedPrizes(parsed.newPrizes);
  if (parsed.ownedAtStart) parsed.ownedAtStart = savedPrizes(parsed.ownedAtStart);
  if (parsed.ownedAtPause) parsed.ownedAtPause = savedPrizes(parsed.ownedAtPause);
  // The latest solo room can still contain a table from an older edition.
  // Let the player finish it without claiming or replacing a new stage.
  if (parsed.route === "campaign" && !stageById(parsed.contentId)) {
    return { ...parsed, route: "free", contentId: null };
  }
  return parsed;
}

export function saveSoloSession(roomCode: string, session: SoloSession | null) {
  try {
    if (session) window.localStorage.setItem(soloSessionKey(roomCode), JSON.stringify(session));
    else window.localStorage.removeItem(soloSessionKey(roomCode));
    return true;
  } catch { return false; }
}

// A reload between the progress write and the room-session write must not
// count this service twice. Save the receipt with the stage result.
function serviceKey(roomCode: string, game: GameSnapshot) {
  return [roomCode, game.initialSeed, game.campaign?.id ?? "solo"].join("/");
}

export function restoreSoloSession(
  roomCode: string, game: GameSnapshot, progress: SoloProgress, preferences: SoloPreferences, createdAt?: number,
) {
  const saved = loadSoloSession(roomCode);
  const stored = saved?.seed === game.initialSeed ? saved : null;
  const stage = stageById(game.campaign?.id);
  const desired = stage?.id ?? null;
  const prior = stored?.route === "campaign" ? stored.contentId : null;
  const restored = stored && desired === prior ? stored
    : stored && !desired ? { ...stored, route: "free" as const, contentId: null }
      : createSoloSession({
          ...preferences, route: desired ? "campaign" : "free", campaignId: desired ?? preferences.campaignId,
        }, game.initialSeed, progress, createdAt);
  // The first results render precedes the progress write. A resumed table
  // also needs to know whether this is a replay before starting its ending.
  if (stage && !restored.finalized) restored.previouslyCleared = cleared(progress.stages, stage);
  if (game.campaign?.tally) restored.metrics = { ...restored.metrics, ...game.campaign.tally };
  if (restored.albumVersion !== progress.version) {
    // A migration can complete the mural or award new stage and map
    // pins while a table is saved. Count these as owned before resuming.
    const before = new Set(restored.ownedAtStart ?? wonPrizes(progress));
    for (const prize of PRIZES) {
      const { source } = prize;
      if (source.kind === "achievement" && SOLO_ACHIEVEMENTS.some(a => a.id === source.id && a.group === "service")) continue;
      if (owns(progress, prize)) before.add(prize.key);
    }
    restored.ownedAtStart = [...before];
    restored.albumVersion = progress.version;
  }
  if (desired && stored?.ownedAtPause && game.phase !== "finished") {
    // Exclude rewards earned at other tables during the pause, while
    // retaining the ones earned here before saving.
    const before = new Set(stored.ownedAtPause);
    const away = wonPrizes(progress).filter(key => !before.has(key));
    restored.ownedAtStart = [...new Set([...(restored.ownedAtStart ?? []), ...away])];
    delete restored.ownedAtPause;
  }
  if (game.phase === "finished" && progress.lastService?.key === serviceKey(roomCode, game)) {
    restored.finalized = true;
    restored.previouslyCleared = progress.lastService.previouslyCleared;
    restored.newPrizes = progress.lastService.newPrizes;
  }
  return restored;
}

export function createSoloSession(preferences: SoloPreferences, seed: number, progress: SoloProgress, now = Date.now()): SoloSession {
  const stage = preferences.route === "campaign" && stageById(preferences.campaignId);
  return {
    version: 1,
    albumVersion: progress.version,
    seed: seed >>> 0,
    route: preferences.route,
    contentId: selectedSoloContent(preferences)?.id ?? null,
    startedAt: now,
    finalized: false,
    ownedAtStart: wonPrizes(progress),
    ...(stage ? {
      stageAvailableAtStart: available(progress.stages, stage),
      previouslyCleared: cleared(progress.stages, stage),
    } : {}),
    metrics: emptySoloMetrics(),
    decisions: [],
  };
}

export function needsDecisionAnalysis(
  session: SoloSession,
  game: GameSnapshot,
  action: GameAction,
  humanUid: string,
  effects: ActionEffects | undefined,
): boolean {
  if (!effects || session.finalized || session.seed !== game.initialSeed || activePlayer(game).uid !== humanUid) return false;
  return Boolean(normalizeStrategicAction(game, action, humanUid));
}

export function applySoloDecision(
  session: SoloSession,
  game: GameSnapshot,
  action: GameAction,
  humanUid: string,
  options: LearningOption[],
  requestedBy?: SoloSession,
): SoloSession {
  // A worker can finish after the last invite. Only a request that was
  // already in flight for this match may add a grade to a closed review.
  // Never re-open the match or re-apply its rewards and action counters.
  if (session.seed !== game.initialSeed || !options.length) return session;
  if (requestedBy ? requestedBy.finalized || session.startedAt !== requestedBy.startedAt
      || session.seed !== requestedBy.seed || session.route !== requestedBy.route || session.contentId !== requestedBy.contentId
    : session.finalized) return session;
  const normalizedAction = normalizeStrategicAction(game, action, humanUid);
  if (!normalizedAction) return session;
  const actionKey = learningActionKey(normalizedAction);
  const chosen = findCoachOption(game, options, normalizedAction);
  const recommended = options[0];
  if (!chosen || !recommended) return session;
  const review = chosen.review;
  // A placeholder score shouldn't turn into a postgame mistake.
  if (review?.verdict === "unknown" || recommended.review?.verdict === "unknown") return session;
  const tied = review?.verdict === "tie";
  const followUp = recommended.review?.followUp?.[0];
  const reason = review?.difference && followUp
    ? `${review.difference} Then ${followUp[0].toLowerCase()}${followUp.slice(1)}.` : review?.difference;
  const decision: SoloDecisionRecord = {
    actionKey,
    chosenLabel: describeSoloAction(game, chosen.action),
    recommendedLabel: describeSoloAction(game, recommended.action),
    chosenRank: tied ? 1 : chosen.rank,
    scoreGap: tied ? 0 : chosen.scoreGapFromBest,
    phase: game.phase,
    recommendationReasons: reason ? [reason] : recommended.reasons,
  };
  return {
    ...session,
    metrics: {
      ...session.metrics,
      strategicMoves: session.metrics.strategicMoves + 1,
      optimalMoves: session.metrics.optimalMoves + (decision.chosenRank === 1 ? 1 : 0),
    },
    decisions: [...session.decisions, decision],
  };
}

export function captureSoloAction(
  session: SoloSession,
  game: GameSnapshot,
  action: GameAction,
  humanUid: string,
  effects: ActionEffects | undefined,
  learningOptions?: LearningOption[],
): SoloSession {
  if (!effects || session.finalized || session.seed !== game.initialSeed || activePlayer(game).uid !== humanUid) return session;
  const metrics = { ...session.metrics, helperCounts: { ...session.metrics.helperCounts } };
  tallyAction(metrics, game, action, humanUid, effects);
  const next = { ...session, metrics };
  if (!learningOptions?.length) return next;
  return applySoloDecision(next, game, action, humanUid, learningOptions);
}

export function selectedSoloContent(preferences: SoloPreferences) {
  if (preferences.route === "campaign") {
    const stage = stageById(preferences.campaignId);
    if (!stage) return null;
    return {
      id: stage.id, title: stage.title, kicker: `Stage ${stage.number}`, description: stage.tip,
      objective: stage.goal, gameMode: stage.gameMode, totalPlayers: stage.totalPlayers,
      difficulty: stage.difficulty, rivals: stage.rivals, seedSalt: "campaign-" + stage.id,
    };
  }
  if (preferences.route === "challenge") {
    return SCENARIO_CHALLENGES.find((entry) => entry.id === preferences.challengeId) ?? SCENARIO_CHALLENGES[0];
  }
  return null;
}

export function soloMatchSeed(preferences: SoloPreferences): number | undefined {
  const content = selectedSoloContent(preferences);
  if (!content) return undefined;
  return hashText(`${content.seedSalt}-${Date.now()}-${Math.random()}`);
}

export function aiDelayForPace(pace: SoloPace) {
  return SOLO_PACE_OPTIONS.find((entry) => entry.id === pace)?.aiDelayMs ?? 120;
}

export function finalizeSoloMatch(
  progress: SoloProgress,
  session: SoloSession,
  game: GameSnapshot,
  humanUid: string,
  roomCode: string,
): { progress: SoloProgress; session: SoloSession; outcome: SoloOutcome | null } {
  if (game.campaign?.rush) return { progress, session, outcome: null };
  if (session.finalized || game.phase !== "finished" || session.seed !== game.initialSeed) {
    return { progress, session, outcome: evaluateSoloOutcome(session, game, humanUid) };
  }
  if (progress.lastService?.key === serviceKey(roomCode, game)) {
    const { previouslyCleared, newPrizes } = progress.lastService;
    return {
      progress, session: { ...session, previouslyCleared, newPrizes, finalized: true },
      outcome: evaluateSoloOutcome(session, game, humanUid),
    };
  }
  const player = game.players.find((entry) => entry.uid === humanUid);
  const highScore = Math.max(...game.players.map((entry) => entry.score));
  const duel = voidBattle(game) ?? crownBattle(game);
  // Campaign ties are retries. Free play still awards shared first place.
  const won = duel ? duel.result === "win" : Boolean(player && player.score === highScore &&
    (!game.campaign || game.players.every(p => p === player || p.score < highScore)));
  if (game.campaign?.tally) session = { ...session, metrics: { ...session.metrics, ...game.campaign.tally } };
  const outcome = evaluateSoloOutcome(session, game, humanUid);
  const nextProgress: SoloProgress = {
    ...soloProgressWithActiveSession(progress, session, game, humanUid, roomCode),
    gamesPlayed: progress.gamesPlayed + 1,
    wins: progress.wins + (won ? 1 : 0),
    challengeBest: { ...progress.challengeBest },
    achievementResets: progress.achievementResets && { ...progress.achievementResets },
  };
  const status = player && session.route === "campaign" && game.campaign?.id === session.contentId
    ? stageStatus(game, player, session.metrics) : null;
  const previouslyCleared = status ? cleared(progress.stages, status.stage) : undefined;
  if (status && player) {
    // Editing prerequisites during a match can relock this stage.
    nextProgress.stages = recordStage(progress.stages, status, player.score);
    if (status.goal.done && nextProgress.stages !== progress.stages) {
      delete nextProgress.achievementResets?.["campaign-" + status.stage.id];
    }
    delete nextProgress.stageCredit;
  }
  function recordBest(id: string, value: number, goalId = id) {
    nextProgress.challengeBest[id] = Math.max(nextProgress.challengeBest[id] ?? 0, value);
    const resets = nextProgress.achievementResets;
    if (resets?.[goalId]) resets[goalId] = { best: Math.max(resets[goalId].best ?? 0, value) };
  }
  if (player) {
    // Only settled, human results stamp the album. A parked table,
    // rejected guest or rival's recipe cannot fill a space.
    const served = new Set(player.completedRecipes.map(card => card.id));
    for (const { id, cards } of MENUS) {
      const bits = cards.reduce((mask, card, i) => served.has(card.id) ? mask | (1 << i) : mask, 0);
      if (!bits) continue;
      nextProgress.challengeBest[id] = (nextProgress.challengeBest[id] ?? 0) | bits;
      const reset = nextProgress.achievementResets?.[id];
      if (reset) nextProgress.achievementResets![id] = { best: (reset.best ?? 0) | bits };
    }
    const colors = countRecipesByColor(player.completedRecipes);
    for (const { id, card } of INVITATIONS) {
      if (player.guests.some(guest => guest.id === card.id && scoreGuestForPlayer(player, guest, colors) > 0)) {
        recordBest(id, 1);
      }
    }
    nextProgress.keptPieces = progress.keptPieces?.filter(id => !SOLO_ACHIEVEMENTS.find(a => a.id === id)?.isUnlocked(nextProgress));
    // Old boss saves track damage instead of a party score.
    const margin = duel && !duel.party ? 0 : player.score - Math.max(...game.players.filter(p => p.uid !== humanUid).map(p => p.score));
    for (const [id, value] of Object.entries(featValues(player, session.metrics, margin))) {
      recordBest(id, value);
    }
    for (const achievement of SCENARIO_CHALLENGES) {
      const value = objectiveValue(achievement.objective.kind, session, game, player);
      recordBest(achievement.id, value, "mastery-" + achievement.id);
    }
  }
  nextProgress.unlockedAchievementIds = unlockedSoloAchievements(nextProgress).map(a => a.id);
  const alreadyOwned = new Set(session.ownedAtStart ?? wonPrizes(progress));
  const newPrizes = wonPrizes(nextProgress).filter(key => !alreadyOwned.has(key));
  nextProgress.lastService = { key: serviceKey(roomCode, game), newPrizes, previouslyCleared };
  return {
    progress: nextProgress,
    session: { ...session, previouslyCleared, newPrizes, finalized: true },
    outcome,
  };
}

export function buildSoloPostgameReport(
  game: GameSnapshot,
  humanUid: string,
  session: SoloSession | null,
): SoloPostgameReport | null {
  const player = game.players.find((entry) => entry.uid === humanUid);
  if (!player || !session) return null;
  const decisions = session.decisions;
  const accuracy = session.metrics.optimalMoves / Math.max(1, session.metrics.strategicMoves);
  const pivotal = decisions
    .filter((decision) => decision.chosenRank > 1 && decision.scoreGap > 0.16)
    .sort((left, right) => right.scoreGap - left.scoreGap)
    .slice(0, 3);
  const recipePoints = player.completedRecipes.reduce((sum, recipe) => sum + recipe.points, 0);
  const pointsPerSweet = recipePoints / Math.max(1, player.completedRecipes.length);
  const outcome = evaluateSoloOutcome(session, game, humanUid);
  const headline = session.metrics.strategicMoves === 0
    ? "Your coaching report is ready"
    : pivotal.length === 0
      ? "Your move review"
    : pivotal.length === 1
      ? "One decision shaped the service"
      : `${pivotal.length} decisions shaped the service`;
  const measured = `${session.metrics.optimalMoves} of ${formatCount(session.metrics.strategicMoves, "measured choice")}`;
  const summary = session.metrics.strategicMoves === 0
    ? "No moves in this game had a reliable comparison."
    : `You matched the coach on ${measured}. Tied choices count as matches. Ungraded moves are left out.`;
  return {
    outcome,
    accuracy,
    measuredDecisions: session.metrics.strategicMoves,
    pivotal,
    headline,
    summary,
    stageStatus: session.route === "campaign" ? stageStatus(game, player, session.metrics) : null,
    newPrizes: session.newPrizes ?? [],
    previouslyCleared: session.previouslyCleared,
    stats: [
      { label: "Move accuracy", value: session.metrics.strategicMoves ? `${Math.round(accuracy * 100)}%` : "—", note: measured },
      { label: "Recipe efficiency", value: pointsPerSweet.toFixed(1), note: "recipe points per completed sweet" },
      { label: "Heart links", value: String(player.hearts), note: `Longest chain of sweets · ${longestChain(player)}` },
      { label: "Helper timing", value: String(session.metrics.helpersUsed), note: helperBreakdown(session.metrics.helperCounts) },
      { label: "Table points", value: String(session.metrics.opponentPlacementPoints), note: formatCount(session.metrics.opponentPlacements, "rival placement") },
      { label: "Pantry control", value: String(session.metrics.conversions), note: `${session.metrics.returnedIngredients} returned and ${formatCount(session.metrics.unusedDraws, "unused draw")}` },
      { label: "Guest finish", value: String(player.guestScore), note: `${formatCount(player.guests.length, "guest")} invited` },
      { label: "Final score", value: String(player.score), note: `${formatCount(recipePoints, "point")} printed on completed sweets` },
    ],
  };
}

export function evaluateSoloOutcome(session: SoloSession, game: GameSnapshot, humanUid: string): SoloOutcome | null {
  const player = game.players.find((entry) => entry.uid === humanUid);
  if (!player || session.route === "free") return null;
  if (session.route === "campaign") {
    const main = stageStatus(game, player, session.metrics)?.goal;
    return main ? {
      passed: main.done, objectiveLabel: main.label, value: main.value, target: main.target, progressLabel: main.progress,
    } : null;
  }
  const content = SCENARIO_CHALLENGES.find(entry => entry.id === session.contentId);
  if (!content) return null;
  const objective = content.objective;
  const value = objectiveValue(objective.kind, session, game, player);
  const passed = value >= objective.target;
  const suffix = objective.kind === "accuracy" ? "%" : "";
  return {
    passed,
    objectiveLabel: objective.label,
    value,
    target: objective.target,
    progressLabel: `${formatMetric(value)}${suffix} of ${objective.target}${suffix}`,
  };
}

function normalizeStrategicAction(game: GameSnapshot, action: GameAction, humanUid: string): GameAction | null {
  if (action.type === "resolveCourier") return null;
  // Once the tutorial target is secured, no further pick can change it.
  if (game.campaign && game.phase === "making" && stageStatus(game, activePlayer(game))?.goal.done) return null;
  if (action.type === "placeSelected") {
    const token = selectedTokenForAction(game);
    return token ? { type: "placeToken", source: token.source, tokenId: token.id, playerUid: action.playerUid, recipeId: action.recipeId, slotId: action.slotId } : null;
  }
  if (action.type === "returnSelected") {
    const token = selectedTokenForAction(game);
    return token ? { type: "returnToken", source: token.source, tokenId: token.id } : null;
  }
  if (action.type === "storeSelected") {
    const tokenId = game.selectedHandTokenId;
    return tokenId ? { type: "storeHandToken", tokenId } : null;
  }
  if (action.type === "confirmOpeningChoice") {
    const draft = setupDraftForPlayer(game, humanUid);
    return draft ? { type: "autoChooseOpeningCards", cardIds: [...draft.selectedIds] } : null;
  }
  if (action.type === "selectToken" || action.type === "toggleOpeningChoice" || action.type.startsWith("cheat")) return null;
  return action;
}

function selectedTokenForAction(game: GameSnapshot): { source: "hand" | "reserve"; id: string } | null {
  if (game.selectedHandTokenId) return { source: "hand", id: game.selectedHandTokenId };
  if (game.selectedReserveTokenId) return { source: "reserve", id: game.selectedReserveTokenId };
  return null;
}

function describeSoloAction(game: GameSnapshot, action: GameAction) {
  if (action.type === "autoChooseOpeningCards") {
    const names = game.setupDraft?.choices.filter(card => action.cardIds?.includes(card.instanceId)).map(card => card.name);
    return names?.length === 2 ? `keep ${names.join(" and ")}` : "keep the selected opening sweets";
  }
  if (action.type === "pickGuest") {
    const guest = game.openGuests.find((entry) => entry.instanceId === action.guestId);
    return guest ? `invite ${guest.name}` : "take the blind guest card";
  }
  if (action.type === "endTurn") return "end the turn";
  if (action.type === "passBlockedTurn") return "pass the blocked turn";
  if (action.type === "convertReserve") return "complete the Universal Drop exchange";
  const token = actionToken(game, action);
  const tokenName = token ? token.kind === "helper" ? HELPERS[token.helper].label : INGREDIENTS[token.type].label : "the selected ingredient";
  if (action.type === "takeMarketToken") return `take ${tokenName}`;
  if (action.type === "takeAndStageMarketToken" || action.type === "stageConversionToken") return `exchange ${tokenName}`;
  if (action.type === "unstageConversionToken") return `return ${tokenName} to storage`;
  if (action.type === "storeHandToken") return `store ${tokenName}`;
  if (action.type === "returnToken") return `return ${tokenName}`;
  if (action.type === "placeToken" || action.type === "takeAndPlaceMarketToken") {
    const owner = game.players.find((player) => player.uid === action.playerUid);
    const recipe = owner?.activeRecipes.find((entry) => entry.instanceId === action.recipeId);
    const slot = recipe?.slots.find(entry => entry.slotId === action.slotId);
    const as = token?.kind === "ingredient" && token.type === "wild" && slot ? ` as ${INGREDIENTS[slot.type].label}` : "";
    const source = action.type === "takeAndPlaceMarketToken" ? "the center" : action.source === "hand" ? "hand" : "storage";
    const who = owner && owner.seat !== game.currentPlayerIndex ? `${owner.displayName}’s ` : "";
    return `place ${tokenName} from ${source}${as} on ${who}${recipe?.name ?? "the selected sweet"}`;
  }
  return "take the highlighted action";
}

function objectiveValue(kind: SoloObjectiveKind, session: SoloSession, game: GameSnapshot, player: PlayerState) {
  if (kind === "damage") return player.score;
  if (kind === "win") return player.score === Math.max(...game.players.map((entry) => entry.score)) ? 1 : 0;
  if (kind === "score") return player.score;
  if (kind === "hearts") return player.hearts;
  if (kind === "sweetPoints") return player.completedRecipes.reduce((sum, sweet) => sum + sweet.points, 0);
  if (kind === "recipes") return player.completedRecipes.length;
  if (kind === "helpers") return session.metrics.helpersUsed;
  if (kind === "gifts") return session.metrics.opponentPlacementPoints;
  if (kind === "placements") return session.metrics.opponentPlacements;
  if (kind === "guests") return player.guestScore;
  return Math.round(session.metrics.optimalMoves / Math.max(1, session.metrics.strategicMoves) * 100);
}

function emptySoloMetrics(): SoloMetrics {
  return { ...emptyTally(), strategicMoves: 0, optimalMoves: 0 };
}

function helperBreakdown(counts: Record<HelperType, number>) {
  const used = (Object.entries(counts) as Array<[HelperType, number]>).filter(([, count]) => count > 0);
  return used.length > 0 ? used.map(([helper, count]) => `${HELPERS[helper].label} ${count}`).join(", ") : "helper opportunities still ahead";
}

function soloSessionKey(roomCode: string) {
  return `${SOLO_SESSION_PREFIX}${roomCode}`;
}

function formatMetric(value: number) {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

function countProgress(value: number, target: number, label: string) {
  return `${Math.min(value, target)} / ${target} ${label}`;
}

function milestoneAchievements(
  group: SoloAchievement["group"],
  prefix: string,
  milestones: ReadonlyArray<readonly [target: number, title: string, description: string, id?: string]>,
  value: (progress: SoloProgress) => number,
  singular: string,
  plural: string,
): SoloAchievement[] {
  return milestones.map(([target, title, description, id = `${prefix}-${target}`]) => {
    const count = (p: SoloProgress) => Math.max(0, value(p) - (p.achievementResets?.[id]?.start ?? 0));
    return {
      id, title, description, group,
      baseline: p => ({ start: value(p) }),
      isUnlocked: p => count(p) >= target,
      progressLabel: p => countProgress(count(p), target, target === 1 ? singular : plural),
    };
  });
}

function readJson<T>(key: string): T | null {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? JSON.parse(raw) as T : null;
  } catch {
    return null;
  }
}

function positiveInteger(value: unknown) {
  return typeof value === "number" && Number.isInteger(value) && value > 0 ? value : 0;
}

function positiveNumber(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;
}

function stringArray(value: unknown) {
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];
}

function numberRecord(value: unknown) {
  if (!value || typeof value !== "object") return {};
  return Object.fromEntries(Object.entries(value).filter(([, entry]) => typeof entry === "number" && Number.isFinite(entry))) as Record<string, number>;
}
