import calibrationJson from "../../../../data/alignment-calibration.json";
import { calibrationBox, type CalibrationBox, type CalibrationBoxTuple, type CalibrationPointTuple } from "./boardCalibration";

// User-authored production coordinates. AGENTS.md locks these values against
// automated cleanup, normalization, sharing, rounding, or regeneration.

export type RecipeTargetCount = "2" | "3";

export type AlignmentCalibration = {
  recipeTargets: Record<RecipeTargetCount, CalibrationBoxTuple[]>;
  recipeCardTargets: Record<string, CalibrationBoxTuple[]>;
  board: Record<string, CalibrationBoxTuple>;
  boardTargets: Record<string, CalibrationBoxTuple>;
  scoreTrack: CalibrationPointTuple[];
};

export const ALIGNMENT_CALIBRATION = calibrationJson as unknown as AlignmentCalibration;

export function recipeTargetBoxes(recipeId: string, count: number): readonly CalibrationBox[] {
  const savedCard = ALIGNMENT_CALIBRATION.recipeCardTargets?.[recipeId];
  if (savedCard) {
    return savedCard.map(calibrationBox);
  }
  if (count === 2 || count === 3) {
    return ALIGNMENT_CALIBRATION.recipeTargets[String(count) as RecipeTargetCount].map(calibrationBox);
  }
  return [];
}
