import calibrationJson from "../../../../data/ai-slider-calibration.json";
import type { AiDifficulty } from "./types";
import { calibrationBox, type CalibrationBox, type CalibrationBoxTuple } from "./boardCalibration";

export type AiSliderCalibration = {
  sliderTargets: Record<string, CalibrationBoxTuple>;
};

export const AI_SLIDER_CALIBRATION = calibrationJson as unknown as AiSliderCalibration;

export function aiSliderBox(difficulty: AiDifficulty): CalibrationBox {
  const key = difficulty === "soul-melter-ex" ? "ex" : difficulty.split("-")[0];
  return calibrationBox(AI_SLIDER_CALIBRATION.sliderTargets[key]);
}
