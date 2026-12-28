import type { GameAction, GameSnapshot } from "./types";
export const SOUL_MELTER_CHAMPION_EXPERIMENT = 1045;
export const SOUL_MELTER_CHAMPION_RATING = 1659.6605187139216;
// @ts-expect-error The qualified policy is generated JavaScript.
import * as champion from "./soulMelterChampionPolicy.mjs";
// @ts-expect-error The isolated public runtime is generated JavaScript.
import { createProductionPolicy } from "./soulMelterChampionRuntime.mjs";
export const chooseSoulMelterChampionAction = createProductionPolicy(champion, "programmed-baseline-v1@0121949dc0") as (game: GameSnapshot) => GameAction | null;
