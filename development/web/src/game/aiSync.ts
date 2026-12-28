import { chooseDifficultyAction } from "../../../ai-engine/difficulty-ladder";
import { normalizeAiDifficulty } from "./aiConfig";
import { getAiTurnPlayer } from "./aiCore";
import { chooseConfiguredPlannerAction } from "./soulMelterConfigured";
import { soulMelterRequest } from "./soulMelterRequest";
import { chooseVoidFinish } from "./voidStrategy";
import { crownTactic } from "./crownStrategy";
import type { GameAction, GameSnapshot } from "./types";

export function chooseAiAction(game: GameSnapshot): GameAction | null {
  const aiPlayer = getAiTurnPlayer(game);
  if (!aiPlayer) return null;

  const difficulty = normalizeAiDifficulty(aiPlayer.aiDifficulty);
  const request = soulMelterRequest(game);
  if (difficulty === "soul-melter" || difficulty === "soul-melter-ex") {
    return crownTactic(game, chooseVoidFinish(game, chooseConfiguredPlannerAction(request)));
  }
  return crownTactic(game, chooseDifficultyAction(request, difficulty));
}
