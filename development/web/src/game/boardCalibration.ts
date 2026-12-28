import type { CSSProperties } from "react";
import { BOARD_ASSETS, playerBoardDeskewForColor, playerBoardDeskewForSeat } from "./assets";
import type { BoardColor } from "./types";
import calibrationJson from "../../../../data/alignment-calibration.json";

export type CalibrationBox = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type CalibrationBoxTuple = readonly [x: number, y: number, width: number, height: number];

export type CalibrationPoint = {
  x: number;
  y: number;
};

export type CalibrationPointTuple = readonly [x: number, y: number];

export type CalibrationRegionId =
  | "main-market"
  | "storage-left"
  | "storage-right"
  | "recipe-1"
  | "recipe-2"
  | "convert";

export type CalibrationRegion = {
  id: CalibrationRegionId;
  label: string;
  board: "main" | "player";
  image: string;
  box: CalibrationBox;
  columns: number;
  rows: number;
  columnGap?: number;
  rowGap?: number;
};

export type BoardCalibration = Record<CalibrationRegionId, CalibrationRegion> & {
  scoreTrack: readonly CalibrationPointTuple[];
};

const savedCalibration = calibrationJson as unknown as {
  board: Record<CalibrationRegionId, CalibrationBoxTuple>;
  boardTargets: Record<string, CalibrationBoxTuple>;
  scoreTrack: CalibrationPointTuple[];
};

export const SCORE_TRACK_POINTS: readonly CalibrationPointTuple[] = savedCalibration.scoreTrack;

export const DEFAULT_BOARD_CALIBRATION: BoardCalibration = {
  scoreTrack: SCORE_TRACK_POINTS,
  "main-market": {
    id: "main-market",
    label: "Main cooking area",
    board: "main",
    image: BOARD_ASSETS.mainFront,
    box: calibrationBox(savedCalibration.board["main-market"]),
    columns: 3,
    rows: 3,
  },
  "storage-left": {
    id: "storage-left",
    label: "Left storage block",
    board: "player",
    image: BOARD_ASSETS.playerPink,
    box: calibrationBox(savedCalibration.board["storage-left"]),
    columns: 3,
    rows: 2,
    columnGap: 0.544844928751,
    rowGap: 0.416666666667,
  },
  "storage-right": {
    id: "storage-right",
    label: "Right storage block",
    board: "player",
    image: BOARD_ASSETS.playerPink,
    box: calibrationBox(savedCalibration.board["storage-right"]),
    columns: 3,
    rows: 2,
    columnGap: 0.628667225482,
    rowGap: 0.666666666667,
  },
  "recipe-1": {
    id: "recipe-1",
    label: "Left recipe area",
    board: "player",
    image: BOARD_ASSETS.playerPink,
    box: calibrationBox(savedCalibration.board["recipe-1"]),
    columns: 1,
    rows: 1,
  },
  "recipe-2": {
    id: "recipe-2",
    label: "Right recipe area",
    board: "player",
    image: BOARD_ASSETS.playerPink,
    box: calibrationBox(savedCalibration.board["recipe-2"]),
    columns: 1,
    rows: 1,
  },
  convert: {
    id: "convert",
    label: "Universal drop area",
    board: "player",
    image: BOARD_ASSETS.playerPink,
    box: calibrationBox(savedCalibration.board.convert),
    columns: 3,
    rows: 1,
  },
};

export function targetBox(targetId: string): CalibrationBox {
  const calibration = DEFAULT_BOARD_CALIBRATION;

  if (savedCalibration.boardTargets[targetId]) {
    return calibrationBox(savedCalibration.boardTargets[targetId]);
  }

  if (targetId.startsWith("market-")) {
    return dividedBox(calibration["main-market"], Number(targetId.slice(7)) - 1);
  }

  if (targetId.startsWith("reserve-")) {
    const index = Number(targetId.slice(8)) - 1;
    const column = index % 6;
    const row = Math.floor(index / 6);
    const region = calibration[column < 3 ? "storage-left" : "storage-right"];
    return dividedBox(region, row * 3 + column % 3);
  }

  if (targetId === "recipe-1" || targetId === "recipe-2") {
    return calibration[targetId].box;
  }

  return calibration.convert.box;
}

export function calibrationBox([x, y, width, height]: CalibrationBoxTuple): CalibrationBox {
  return { x, y, width, height };
}

export function playerTargetBox(targetId: string, seat: number, color?: BoardColor): CalibrationBox {
  const box = targetBox(targetId);
  const baseTransform = playerBoardDeskewForSeat(0);
  const transform = playerBoardDeskewForColor(color, seat);
  const centerX = box.x + box.width / 2;
  const centerY = box.y + box.height / 2;
  const originalCenter = invertPlayerDeskewPoint(centerX, centerY, baseTransform);
  const movedCenter = applyPlayerDeskewPoint(originalCenter.x, originalCenter.y, transform);
  const relativeScale = transform.scale / baseTransform.scale;
  const width = box.width * relativeScale;
  const height = box.height * relativeScale;
  return {
    x: movedCenter.x - width / 2,
    y: movedCenter.y - height / 2,
    width,
    height,
  };
}

function applyPlayerDeskewPoint(x: number, y: number, transform: ReturnType<typeof playerBoardDeskewForSeat>): CalibrationPoint {
  const radians = transform.rotationDeg * Math.PI / 180;
  const cosine = Math.cos(radians);
  const sine = Math.sin(radians);
  const pixelX = (x - 50) * transform.width / 100;
  const pixelY = (y - 50) * transform.height / 100;
  const movedX = transform.scale * (cosine * pixelX - sine * pixelY);
  const movedY = transform.scale * (sine * pixelX + cosine * pixelY);
  return {
    x: 50 + movedX * 100 / transform.width,
    y: 50 + movedY * 100 / transform.height,
  };
}

function invertPlayerDeskewPoint(x: number, y: number, transform: ReturnType<typeof playerBoardDeskewForSeat>): CalibrationPoint {
  const radians = transform.rotationDeg * Math.PI / 180;
  const cosine = Math.cos(radians);
  const sine = Math.sin(radians);
  const movedX = (x - 50) * transform.width / 100;
  const movedY = (y - 50) * transform.height / 100;
  const pixelX = (cosine * movedX + sine * movedY) / transform.scale;
  const pixelY = (-sine * movedX + cosine * movedY) / transform.scale;
  return {
    x: 50 + pixelX * 100 / transform.width,
    y: 50 + pixelY * 100 / transform.height,
  };
}

export function boxStyle(box: CalibrationBox): CSSProperties {
  return {
    left: `${box.x}%`,
    top: `${box.y}%`,
    width: `${box.width}%`,
    height: `${box.height}%`,
  };
}

export function scoreTrackPoint(score: number): CalibrationPointTuple {
  const integerScore = Number.isFinite(score) ? Math.trunc(score) : 0;
  const index = Math.max(0, Math.min(SCORE_TRACK_POINTS.length - 1, integerScore));
  return SCORE_TRACK_POINTS[index];
}

function dividedBox(region: CalibrationRegion, index: number): CalibrationBox {
  const column = index % region.columns;
  const row = Math.floor(index / region.columns);
  const columnGap = region.columnGap ?? 0;
  const rowGap = region.rowGap ?? 0;
  const width = (region.box.width - columnGap * (region.columns - 1)) / region.columns;
  const height = (region.box.height - rowGap * (region.rows - 1)) / region.rows;
  return {
    x: region.box.x + column * (width + columnGap),
    y: region.box.y + row * (height + rowGap),
    width,
    height,
  };
}
