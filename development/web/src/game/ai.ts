import { normalizeAiDifficulty } from "./aiConfig";
import { activePlayer, defaultOpeningCardIds } from "./logic";
import { analyzeLearningOptionsWorker, chooseSoulMelterAction } from "./soulMelterPlanner";
import type { AiDifficulty, GameAction, GameSnapshot, PlayerSetupDraftState, PlayerState } from "./types";

export type LearningOption = import("../../../ai-engine/learning-coach").CoachOption;

// The planner ranks all three pairs. Respect any sweets the player already picked.
export function openingDraftGuide(draft: PlayerSetupDraftState, options: LearningOption[]) {
  for (const { action, reasons, comparisons, rank } of options) {
    if (action.type !== "autoChooseOpeningCards") continue;
    const ids = action.cardIds;
    if (ids?.length !== 2 || ids[0] === ids[1] || !draft.selectedIds.every(id => ids.includes(id))) continue;
    const pair = draft.choices.filter(card => ids.includes(card.instanceId));
    if (pair.length !== 2) continue;
    return {
      pair,
      rank,
      comparisons,
      nextCard: ids.find(id => !draft.selectedIds.includes(id)),
      reason: reasons[0] || `Finish ${pair[0].name} and ${pair[1].name} for ${pair[0].points + pair[1].points} points.`,
    };
  }
}

export function getAiTurnPlayer(game: GameSnapshot): PlayerState | null {
  if (game.phase === "openingDraft" && game.setupDraft) {
    const player = game.players[game.setupDraft.playerIndex];
    return player?.controller === "ai" ? player : null;
  }
  if (game.phase === "making" || game.phase === "party") {
    const player = activePlayer(game);
    return player?.controller === "ai" ? player : null;
  }
  return null;
}

// Human toggles and coach results can restart the UI effect while the same
// CPU hand is being evaluated. Share that decision until it settles.
const openingDecisions = new Map<string, Promise<GameAction>>();

async function planOpening(game: GameSnapshot, difficulty: AiDifficulty): Promise<GameAction> {
  const choices = game.setupDraft!.choices;
  try {
    const action = await chooseSoulMelterAction(game, difficulty);
    const ids = action?.type === "autoChooseOpeningCards" && action.cardIds;
    if (ids && ids.length === 2 && ids[0] !== ids[1] && ids.every(id => choices.some(card => card.instanceId === id))) {
      return action;
    }
  } catch (error) {
    console.warn("CPU opening planner failed. Using the default pair.", error);
  }
  // Keep explicit IDs so a late reply can never choose for a different seat.
  return { type: "autoChooseOpeningCards", cardIds: defaultOpeningCardIds(choices) };
}

export async function chooseAiActionAsync(game: GameSnapshot): Promise<GameAction | null> {
  const aiPlayer = getAiTurnPlayer(game);
  if (!aiPlayer) return null;
  const difficulty = normalizeAiDifficulty(aiPlayer.aiDifficulty);
  if (game.phase !== "openingDraft" || !game.setupDraft) return chooseSoulMelterAction(game, difficulty);
  const key = JSON.stringify([game.initialSeed, game.gameMode, aiPlayer.uid, difficulty,
    game.setupDraft.choices.map(card => [card.instanceId, card.id])]);
  let pending = openingDecisions.get(key);
  if (!pending) {
    pending = planOpening(game, difficulty).finally(() => openingDecisions.delete(key));
    openingDecisions.set(key, pending);
  }
  return pending;
}

export async function analyzeLearningOptionsAsync(game: GameSnapshot): Promise<LearningOption[]> {
  const player = game.phase === "openingDraft" && game.setupDraft
    ? game.players[game.setupDraft.playerIndex]
    : game.phase === "making" || game.phase === "party"
      ? activePlayer(game)
      : null;
  if (!player || player.controller !== "human") return [];
  return analyzeLearningOptionsWorker(game);
}

export function learningActionKey(action: GameAction): string {
  return stableValue(action);
}

function stableValue(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableValue).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, entry]) => `${JSON.stringify(key)}:${stableValue(entry)}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}
