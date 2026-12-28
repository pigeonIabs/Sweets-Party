import { aiDifficultyProfile } from "./aiConfig";
import type {
  AiDifficulty,
  CompletedRecipe,
  GameAction,
  GameMode,
  GameSnapshot,
  GuestCard,
  HelperType,
  IngredientType,
  LogEntry,
  RecipeCard,
  SweetColor,
  Token,
} from "./types";

export const AI_OBSERVATION_SCHEMA_VERSION = 1;
export const AI_MODEL_MANIFEST_VERSION = 1;

export type PublicAiToken = {
  id: string;
  kind: "ingredient" | "helper";
  type?: IngredientType;
  helper?: HelperType;
  bonusHelper?: "dedede" | "meta" | null;
};

export type PublicAiRecipe = {
  id: string;
  instanceId: string;
  name: string;
  color: SweetColor;
  points: number;
  primary: Exclude<IngredientType, "wild">;
  friends: readonly string[];
  slots: Array<{
    slotId: string;
    type: Exclude<IngredientType, "wild">;
    primary: boolean;
    filled: null | { type: IngredientType; usedWild: boolean };
  }>;
};

export type PublicAiGuest = {
  id: string;
  instanceId: string;
  name: string;
  type: GuestCard["type"];
  color?: SweetColor;
  colors?: readonly SweetColor[];
  points: number;
};

export type PublicAiPlayer = {
  uid: string;
  seat: number;
  relativeSeat: number;
  score: number;
  reserve: PublicAiToken[];
  activeRecipes: PublicAiRecipe[];
  completedRecipes: CompletedRecipe[];
  guests: PublicAiGuest[];
  guestQuota: number;
  hearts: number;
  guestScore: number;
};

export type PublicAiObservation = {
  schemaVersion: number;
  phase: GameSnapshot["phase"];
  gameMode: GameMode;
  actingPlayerUid: string;
  actingSeat: number;
  playerCount: number;
  players: PublicAiPlayer[];
  market: PublicAiToken[];
  bagCount: number;
  wildStock: number;
  recipeDeckCount: number;
  guestDeckCount: number;
  openGuests: PublicAiGuest[];
  partyCursor: number;
  partyQueueLength: number;
  turnHand: PublicAiToken[];
  drawAllowance: number;
  drawActionsTaken: number;
  pickedThisTurnTokenIds: string[];
  conversionTokenIds: string[];
  helperEffect: {
    turnBonusHelper: "dedede" | "meta" | null;
    notes: string[];
  };
  usedHelpers: HelperType[];
  openingChoices: PublicAiRecipe[];
  openingSelectedIds: string[];
  publicHistory: LogEntry[];
};

export type LegalActionKind =
  | "opening"
  | "take"
  | "take-place"
  | "take-stage"
  | "place"
  | "store"
  | "return"
  | "stage"
  | "unstage"
  | "convert"
  | "end"
  | "pass"
  | "guest";

export type LegalActionCandidate = {
  id: string;
  kind: LegalActionKind;
  action: GameAction;
  source?: "market" | "hand" | "reserve" | "open-guest" | "guest-deck";
  tokenType?: IngredientType;
  helper?: HelperType;
  targetRelativeSeat?: number;
  recipeId?: string;
  slotType?: Exclude<IngredientType, "wild">;
  guestId?: string;
  openingRecipeIds?: string[];
};

export type AiDecisionRequest = {
  requestId: string;
  difficulty: AiDifficulty;
  adapterIndex: number;
  observation: PublicAiObservation;
  candidates: LegalActionCandidate[];
};

export type AiDecisionResponse = {
  requestId: string;
  candidateId: string;
  modelVersion: string;
  value: number;
  rankPrediction: number;
  scorePrediction: number;
  inferenceMs: number;
};

export type AiModelManifest = {
  manifestVersion: number;
  modelVersion: string;
  observationSchemaVersion: number;
  modelPath: string;
  quantization: "int8";
  parameterCount: number;
  architecture?: string;
  hiddenSize: number;
  transformerBlocks: number;
  attentionHeads: number;
  latentCount?: number;
  latentBlocks?: number;
  maxEntities: number;
  maxHistory: number;
  maxActions: number;
  featureDimensions: {
    entity: number;
    history: number;
    action: number;
  };
  adapterIds: AiDifficulty[];
  championAdapterIndex: number;
  trainingLineage: string;
  sha256: string;
};

export function buildPublicAiObservation(game: GameSnapshot): PublicAiObservation {
  const actor = game.players[game.currentPlayerIndex];
  const actingSeat = actor?.seat ?? 0;
  const relativeSeat = (seat: number) => (seat - actingSeat + game.players.length) % game.players.length;
  const openingChoices = game.phase === "openingDraft" && game.setupDraft?.playerIndex === game.currentPlayerIndex
    ? game.setupDraft.choices.map(publicRecipe)
    : [];

  return {
    schemaVersion: AI_OBSERVATION_SCHEMA_VERSION,
    phase: game.phase,
    gameMode: game.gameMode,
    actingPlayerUid: actor?.uid ?? "",
    actingSeat,
    playerCount: game.players.length,
    players: game.players.map((player) => ({
      uid: player.uid,
      seat: player.seat,
      relativeSeat: relativeSeat(player.seat),
      score: player.score,
      reserve: player.reserve.map(publicToken),
      activeRecipes: player.activeRecipes.map(publicRecipe),
      completedRecipes: player.completedRecipes.map((recipe) => ({ ...recipe, friends: [...recipe.friends] })),
      guests: player.guests.map(publicGuest),
      guestQuota: player.guestQuota,
      hearts: player.hearts,
      guestScore: player.guestScore,
    })),
    market: game.market.map(publicToken),
    bagCount: game.bag.length,
    // The v1 model expects the original full-availability feature here.
    // The game itself no longer keeps or decrements an inventory.
    wildStock: 8,
    recipeDeckCount: game.recipeDeck.length,
    guestDeckCount: game.guestDeck.length,
    openGuests: game.openGuests.map(publicGuest),
    partyCursor: game.partyCursor,
    partyQueueLength: game.partyQueue.length,
    turnHand: game.turnHand.map(publicToken),
    drawAllowance: game.drawAllowance,
    drawActionsTaken: game.drawActionsTaken,
    pickedThisTurnTokenIds: [...game.pickedThisTurnTokenIds],
    conversionTokenIds: [...game.conversionTokenIds],
    helperEffect: {
      turnBonusHelper: game.helperEffect.turnBonusHelper,
      notes: [...game.helperEffect.notes],
    },
    usedHelpers: game.usedHelpers.map((token) => token.helper),
    openingChoices,
    openingSelectedIds: game.phase === "openingDraft" && game.setupDraft?.playerIndex === game.currentPlayerIndex
      ? [...game.setupDraft.selectedIds]
      : [],
    publicHistory: game.log.map((entry) => ({ id: entry.id, title: entry.title, body: entry.body })),
  };
}

export function makeAiDecisionRequest(
  game: GameSnapshot,
  difficulty: AiDifficulty,
  candidates: LegalActionCandidate[],
  requestId: string,
): AiDecisionRequest {
  return {
    requestId,
    difficulty,
    adapterIndex: aiDifficultyProfile(difficulty).adapterIndex,
    observation: buildPublicAiObservation(game),
    candidates,
  };
}

function publicToken(token: Token): PublicAiToken {
  return token.kind === "helper"
    ? { id: token.id, kind: "helper", helper: token.helper }
    : {
        id: token.id,
        kind: "ingredient",
        type: token.type,
        bonusHelper: token.bonusHelper ?? null,
      };
}

function publicRecipe(recipe: RecipeCard): PublicAiRecipe {
  return {
    id: recipe.id,
    instanceId: recipe.instanceId,
    name: recipe.name,
    color: recipe.color,
    points: recipe.points,
    primary: recipe.primary,
    friends: [...recipe.friends],
    slots: recipe.slots.map((slot) => ({
      slotId: slot.slotId,
      type: slot.type,
      primary: slot.primary,
      filled: slot.filled ? { type: slot.filled.type, usedWild: slot.filled.usedWild } : null,
    })),
  };
}

function publicGuest(guest: GuestCard): PublicAiGuest {
  if (guest.type === "color") {
    return {
      id: guest.id,
      instanceId: guest.instanceId,
      name: guest.name,
      type: guest.type,
      color: guest.color,
      points: guest.points,
    };
  }
  return {
    id: guest.id,
    instanceId: guest.instanceId,
    name: guest.name,
    type: guest.type,
    colors: [...guest.colors],
    points: guest.points,
  };
}
