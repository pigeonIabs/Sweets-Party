import type { PublicObservation } from "./public-game.js";
import type { GameAction, GameSnapshot } from "../../../web/src/game/types.js";
import type { PublicEvent, PublicSeat } from "./policy-runtime.js";
export type Policy = {
  id: string;
  label: string;
  fixedRating?: number;
  createSession?(identity?: PublicSeat): Policy;
  fork?(): Policy;
  observe?(event: PublicEvent): void;
  choose(game: GameSnapshot): GameAction | null;
  chooseObservation?(observation: PublicObservation): GameAction | null;
  explain?(game: GameSnapshot, action: GameAction | null): unknown;
};
