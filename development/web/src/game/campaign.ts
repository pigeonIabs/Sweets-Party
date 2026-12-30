import { countRecipesByColor, scoreGuestForPlayer } from "./logic";
import { STAGES, originalChallenge, stageBonusProgress, stageById, type Stage, type StageGoal, type StageId } from "./stages";
import { isBossParty, scoreMargin } from "./bossParty";
import { crownBattle } from "./crown";
import type { ServiceTally } from "./soloTally";
import type { GameSnapshot, PlayerState } from "./types";
import { voidBattle } from "./voidBattle";

export const STAGE_BOOKMARK_KEY = "ksp-campaign-bookmark";

export type Passage = "peak" | "dark";
export type Passages = Partial<Record<Passage, boolean>>;

// Older saves use the map flag for rewards too. An edit can separate the two.
export type StageResult = { cleared: boolean; earnedClear?: boolean; attempts: number; best: number };
export type StageProgress = Partial<Record<StageId, StageResult>>;
// Use door clears, including older saves, so replays can't farm wounds.
export function brokenLinks(stages: StageProgress) {
  return (stages.keep?.cleared ? 1 : 0) + (stages.peak?.cleared ? 2 : 0);
}
export type StageEdits = Partial<Record<StageId, boolean>>;
export type StageStatus = {
  stage: Stage;
  remaining?: Stage;
  goal: StageGoal & { done: boolean; progress: string; value: number };
};

export function readStages(value: unknown): StageProgress {
  const stages: StageProgress = {};
  if (!value || typeof value !== "object") return stages;
  const count = (n: unknown) => typeof n === "number" && Number.isSafeInteger(n) && n > 0 ? n : 0;
  for (const { id } of STAGES) {
    const result = (value as StageProgress)[id];
    if (!result || typeof result !== "object") continue;
    stages[id] = {
      cleared: result.cleared === true,
      ...(typeof result.earnedClear === "boolean" ? { earnedClear: result.earnedClear } : {}),
      attempts: count(result.attempts), best: count(result.best),
    };
  }
  return stages;
}

export function cleared(stages: StageProgress, stage: Stage) {
  return stages[stage.id]?.cleared === true;
}

export function campaignComplete(stages: StageProgress) {
  return STAGES.every(stage => cleared(stages, stage));
}

export function earnedClear(stages: StageProgress, id: StageId) {
  return stages[id]?.earnedClear ?? stages[id]?.cleared ?? false;
}

export function editStageClears(stages: StageProgress, edits: StageEdits): StageProgress {
  const next = { ...stages };
  for (const stage of STAGES) {
    const { id } = stage;
    const value = edits[id];
    if (value === undefined || value === cleared(stages, stage)) continue;
    const previous = stages[id];
    const earned = earnedClear(stages, id);
    if (!value && !earned && !previous?.attempts && !previous?.best) {
      delete next[id];
      continue;
    }
    next[id] = {
      cleared: value,
      ...(earned !== value ? { earnedClear: earned } : {}),
      attempts: previous?.attempts ?? 0,
      best: previous?.best ?? 0,
    };
  }
  return next;
}

export function available(stages: StageProgress, stage: Stage) {
  // Attempts and earned rewards survive edits. Only current clears open doors.
  return cleared(stages, stage) || nextStage(stages).id === stage.id;
}

export function nextStage(stages: StageProgress, from?: Stage) {
  return STAGES.find(stage => !cleared(stages, stage)) ?? from ?? STAGES[STAGES.length - 1];
}

export function finishStages(stages: StageProgress): StageProgress {
  return Object.fromEntries(STAGES.map(({ id }) => [
    id, { cleared: true, attempts: Math.max(1, stages[id]?.attempts ?? 0), best: stages[id]?.best ?? 0 },
  ]));
}

// The score track waits for the party to end. Count invitations already
// accepted by each player while the last round is still in progress.
function partyScore(player: PlayerState) {
  const colors = countRecipesByColor(player.completedRecipes);
  return player.score - player.guestScore +
    player.guests.reduce((sum, guest) => sum + scoreGuestForPlayer(player, guest, colors), 0);
}

export function stageStatus(
  game: GameSnapshot, player: PlayerState, fallback?: Pick<ServiceTally, "opponentPlacements">, book?: StageProgress,
): StageStatus | null {
  let stage = stageById(game.campaign?.id);
  if (!stage) return null;
  // A returning player may finish the route at one of the inserted doors.
  const remaining = book ? STAGES.find(other => other !== stage && !cleared(book, other)) : STAGES[stage.number];
  const tally = game.campaign?.tally ?? fallback;
  if (isBossParty(game)) {
    const gap = scoreMargin(game.players, game.phase === "party" ? partyScore : p => p.score);
    const progress = game.phase === "openingDraft" ? "After guests"
      : gap === 0 ? "Tied" : gap > 0 ? "Ahead by " + gap : "Behind by " + -gap;
    return { stage, remaining, goal: { ...stage.goal, progress, value:gap,
      done:game.phase === "finished" && gap > 0 } };
  }
  const crown = crownBattle(game);
  if (crown) {
    const grove = crown.fight.arena === "grove";
    stage = { ...stage, goal:{kind:"damage", target:crown.total, label:grove ? "Free Whispy Woods" : "Free Dedede and Meta Knight"},
      tip:grove ? "Leave the marked spot empty or finish its sweet by pick three." : "Aim with the rival bars or keys 1 and 2. Gifts hit their recipient." };
    return { stage, remaining, goal: { ...stage.goal, target:crown.total,
      done:game.phase==="finished" && crown.result==="win",
      progress:crown.dealt+" / "+crown.total,value:crown.dealt } };
  }
  if (stage.arena) stage = originalChallenge(stage);
  const duel = voidBattle(game);
  if (duel) {
    stage = { ...stage, tip:"Rift Beam changes in Rush. Take a marked chip first to block damage. Magolor always gets four picks.",
      goal: { kind:"damage", target:duel.max, label:duel.twoForms ? "Defeat both forms of Magolor" : `Deal ${duel.max} damage to Magolor Soul` } };
    const value = duel.max - duel.bossHp;
    const done = game.phase === "finished" && duel.result === "win";
    const progress = duel.result === "draw" ? "Double knockout" : `${value} / ${duel.max}`;
    return { stage, remaining, goal: { ...stage.goal, target: duel.max, done, progress, value } };
  }
  if (stage.id === "dark") {
    stage = { ...stage, goal: { kind: "win", target: 1, label: "Defeat Magolor" },
      tip: "Finish ahead of Magolor after guest points. Serve the parfait before the mousse for an extra guest." };
  }
  const { goal } = stage;
  if (goal.kind === "win") {
    const rival = game.players.find(other => other.uid !== player.uid);
    if (!rival) return null;
    // An unfinished table keeps the seats it was dealt, even after the
    // two rivals changed places. New games always use the current route.
    if (stage.id === "cay" && rival.avatarCharacter === "magolor") {
      stage = { ...stage, rivals: ["magolor"], goal: { ...goal, label: "Defeat Magolor" } };
    } else if (stage.id === "dark" && rival.avatarCharacter === "shadow-kirby") {
      stage = { ...stage, rivals: ["shadow-kirby"], goal: { ...goal, label: "Defeat Shadow Kirby" },
        tip: stage.tip.replace("Magolor", "Shadow Kirby") };
    }
    const gap = game.phase === "party" ? partyScore(player) - partyScore(rival) : player.score - rival.score;
    const bonus = stageBonusProgress(goal, player, tally?.opponentPlacements);
    const done = game.phase === "finished" && gap >= goal.target && (!bonus || bonus.count >= bonus.target);
    // Spillway teaches a specific pair. Once served, coach the lost margin
    // instead of asking the player to repeat a link they already made.
    if (stage.id === "city" && game.phase === "finished" && !done &&
        player.completedRecipes.some((sweet, i, served) => sweet.id === "35" && served[i - 1]?.id === "8")) {
      const guestGap = rival.guestScore - player.guestScore;
      const next = guestGap > 0
        ? `Kirby earned ${guestGap} more guest ${guestGap === 1 ? "point" : "points"}. Take high-scoring guests you both want first.`
        : "Aim for the red slots on Kirby’s sweets to earn 3 points per gift.";
      stage = { ...stage, tip: "You earned the Cappy heart. " + next };
    }
    const margin = gap === 0 ? "Tied" : gap > 0 ? `Ahead by ${gap}` : `Behind by ${-gap}`;
    const progress = game.phase === "openingDraft" ? "At finish" : !bonus ? margin
      : `${margin} · ${Math.min(bonus.count, bonus.target)}/${bonus.target} ${bonus.label}`;
    return { stage, remaining, goal: { ...stage.goal, done, progress, value: gap } };
  }

  const value = goal.kind === "sweetPoints" ? player.completedRecipes.reduce((sum, sweet) => sum + sweet.points, 0)
    : goal.kind === "recipes" ? player.completedRecipes.length
    : tally?.opponentPlacements ?? 0;
  const progress = `${Math.min(value, goal.target)} / ${goal.target}`;
  return { stage, remaining, goal: { ...goal, done: value >= goal.target, progress, value } };
}

export function retryAdvice({stage,goal}: StageStatus) {
  if (goal.kind !== "win" || goal.done) return stage.tip;
  const short = goal.target - goal.value;
  if (short <= 0) return stage.tip;
  const needed = short === 1 ? "one more point" : `${short} more points`;
  const margin = goal.value === 0 ? `Tied. You needed ${needed}.`
    : goal.value > 0 ? `You led by ${goal.value} and needed ${needed}.`
    : `You needed ${needed} to ${goal.target > 1 ? "clear the stage" : "win"}.`;
  // A straight tie is the whole explanation. Keep any extra objective
  // and encounter-specific advice when it also matters.
  return goal.value === 0 && !goal.bonus && goal.target === 1 && !stage.arena && stage.id !== "dark"
    ? margin : margin + " " + stage.tip;
}

export function recordStage(
  stages: StageProgress, { stage, goal }: StageStatus, score: number,
): StageProgress {
  if (!available(stages, stage)) return stages;
  const previous = stages[stage.id];
  return {
    ...stages,
    [stage.id]: {
      cleared: previous?.cleared || goal.done,
      ...(!goal.done && previous?.earnedClear !== undefined ? { earnedClear: previous.earnedClear } : {}),
      attempts: (previous?.attempts ?? 0) + 1,
      best: Math.max(previous?.best ?? 0, score),
    },
  };
}
