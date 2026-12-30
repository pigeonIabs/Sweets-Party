import type { ServiceTally } from "./soloTally";
import type { VoidMagic } from "./voidMagic";
import type { CrownFight, CrownSeat } from "./crown";
import type { PinId } from "./pins";
import type { StageId, WorldId } from "./stages";
import type { IngredientSelection, SelectionAction, RecipeOrderAction } from "./roomVisuals";
import type { ActionEffects } from "./actionEffects";
export type RoomStatus = "lobby" | "active" | "finished";
export type RoomPhase = "lobby" | "openingDraft" | "making" | "party" | "finished";
export type RoomMode = "solo" | "multiplayer";
export type GameMode = "classic" | "extended";
export type ExtendedStorageMode = "classic" | "expanded";

export type PlayerController = "human" | "ai";
export type AiDifficulty =
  | "sweet-breeze"
  | "mild-stroll"
  | "zesty-expedition"
  | "spicy-adventure"
  | "sizzling-threat"
  | "fiery-showdown"
  | "infernal-crisis"
  | "soul-melter"
  | "soul-melter-ex";

export type ProfileFlame = "mythic" | "rose" | "azure";

export interface RoomSettings {
  mode: RoomMode;
  turnDurationMs: number | null;
  extendedExtraRecipeCards: number | null;
  extendedStorageMode: ExtendedStorageMode;
}

export type IngredientType =
  | "sugar"
  | "herb"
  | "berry"
  | "fruit"
  | "milk"
  | "egg"
  | "butter"
  | "chocolate"
  | "wild";

export type HelperType = "kirby" | "dedede" | "meta" | "bandana";
export type CharacterTokenId =
  | HelperType
  | "whispy"
  | "magolor"
  | "susie"
  | "rick"
  | "coo"
  | "kine"
  | "waddle-doo"
  | "yellow-kirby"
  | "blue-kirby"
  | "green-kirby"
  | "purple-kirby"
  | "shadow-kirby";
export type BoardColor =
  | "pink"
  | "teal"
  | "yellow"
  | "green"
  | "royal-purple"
  | "red"
  | "orange"
  | "blue"
  | "emerald"
  | "lime"
  | "fuchsia";
export type TurnBonusHelper = Extract<HelperType, "dedede" | "meta">;
export type SweetColor = "pink" | "blue" | "yellow" | "brown";
export type HeartColor = "bronto" | "waddle" | "cappy" | "bouncy" | "g" | "o" | "pu" | "pi";

export interface IngredientToken {
  id: string;
  kind: "ingredient";
  type: IngredientType;
  bonusHelper?: TurnBonusHelper | null;
}

export interface HelperToken {
  id: string;
  kind: "helper";
  helper: HelperType;
}

export type Token = IngredientToken | HelperToken;

export interface RecipeDefinition {
  id: string;
  name: string;
  color: SweetColor;
  points: number;
  primary: Exclude<IngredientType, "wild">;
  requirements: Partial<Record<Exclude<IngredientType, "wild">, number>>;
  friends: [HeartColor, HeartColor];
}

export interface RecipeSlot {
  slotId: string;
  type: Exclude<IngredientType, "wild">;
  primary: boolean;
  filled: null | {
    tokenId: string;
    type: IngredientType;
    usedWild: boolean;
  };
}

export interface RecipeCard extends RecipeDefinition {
  instanceId: string;
  slots: RecipeSlot[];
}

export interface CompletedRecipe {
  id: string;
  name: string;
  color: SweetColor;
  points: number;
  friends: [HeartColor, HeartColor];
}

export interface GuestColorCard {
  id: string;
  instanceId: string;
  name: string;
  type: "color";
  color: SweetColor;
  points: number;
}

export interface GuestPairCard {
  id: string;
  instanceId: string;
  name: string;
  type: "pair";
  colors: [SweetColor, SweetColor];
  points: number;
}

export interface GuestMixedCard {
  id: string;
  instanceId: string;
  name: string;
  type: "mixed";
  colors: [SweetColor, SweetColor];
  points: 1;
}

export type GuestCard = GuestColorCard | GuestPairCard | GuestMixedCard;

export interface RoomMember {
  uid: string;
  controller: PlayerController;
  aiDifficulty?: AiDifficulty;
  cpuName?: string;
  displayName: string;
  avatarCharacter?: CharacterTokenId;
  avatarImage?: string;
  profileFlame?: ProfileFlame;
  profilePin?: PinId;
  soulMelterExFlames?: boolean;
  avatarHelper?: HelperType;
  boardColor?: BoardColor;
  joinedAt: number;
  isHost: boolean;
  presence: "active" | "away";
  connectionState?: "online" | "reconnecting";
}

export interface PlayerState {
  uid: string;
  controller: PlayerController;
  aiDifficulty?: AiDifficulty;
  seat: number;
  displayName: string;
  avatarCharacter?: CharacterTokenId;
  avatarImage?: string;
  profileFlame?: ProfileFlame;
  profilePin?: PinId;
  soulMelterExFlames?: boolean;
  avatarHelper?: HelperType;
  boardColor?: BoardColor;
  score: number;
  reserve: IngredientToken[];
  activeRecipes: RecipeCard[];
  completedRecipes: CompletedRecipe[];
  guests: GuestCard[];
  guestQuota: number;
  hearts: number;
  guestScore: number;
}

export interface SetupDraftState {
  playerIndex: number;
  choices: RecipeCard[];
  selectedIds: string[];
  playerDrafts?: PlayerSetupDraftState[];
}

export interface PlayerSetupDraftState {
  playerUid: string;
  choices: RecipeCard[];
  selectedIds: string[];
  confirmed: boolean;
}

export type TokenSource = "hand" | "reserve";

export interface LegacySelectedToken {
  source: "pool" | "reserve";
  tokenId: string;
}

export interface HelperEffectState {
  turnBonusHelper: TurnBonusHelper | null;
  notes: string[];
  pendingBonusHelper?: TurnBonusHelper | null;
  pendingBonusCount?: number;
}

export interface TurnPlacementRecord {
  tokenId: string;
  targetPlayerUid: string;
  redRequirement: boolean;
}

export interface LogEntry {
  id?: string;
  title: string;
  body: string;
  summary?: string;
}

export interface CardMovementEvent {
  id: string;
  kind: "sweet" | "guest";
  source: "sweetDeck" | "guestDeck" | "openGuest";
  sourceIndex?: number;
  cardId: string;
  cardName: string;
  targetPlayerUid: string;
  targetInstanceId?: string;
}

export interface GameSnapshot {
  campaign?: {
    id: StageId; world?: WorldId; tally: ServiceTally;
    voidHp?: number; voidMagic?: VoidMagic;
    crown?: CrownFight; brokenLinks?: number;
    partyBoss?: boolean;
    rush?: import("./battleHealth").RushState;
  };
  phase: Exclude<RoomPhase, "lobby">;
  gameMode: GameMode;
  extendedStorageMode: ExtendedStorageMode;
  /** Absent on version 1 deals. Never change this on a resumed table. */
  dealVersion?: import("./random").DealVersion;
  rngSeed: number;
  initialSeed: number;
  nextId: number;
  players: PlayerState[];
  market: Token[];
  marketSlots?: string[];
  bag: Token[];
  /** Older saves counted unused Universal Drops. The pouch is unlimited. */
  wildStock?: number;
  recipeDeck: RecipeDefinition[];
  guestDeck: GuestCard[];
  /** Still in this pack, but unavailable to the current drafter. */
  heldGuests?: { guest: GuestCard; position: number }[];
  openGuests: GuestCard[];
  partyQueue: number[];
  partyCursor: number;
  turnHand: IngredientToken[];
  selectedHandTokenId: string | null;
  selectedReserveTokenId: string | null;
  currentPlayerIndex: number;
  drawAllowance: number;
  drawActionsTaken: number;
  pickedThisTurnTokenIds: string[];
  turnPlacements: TurnPlacementRecord[];
  conversionTokenIds: string[];
  turnStartedAt: number;
  helperEffect: HelperEffectState;
  usedHelpers: HelperToken[];
  log: LogEntry[];
  lastCardMovement: CardMovementEvent | null;
  setupDraft: SetupDraftState | null;
  setupReturnedRecipes: RecipeDefinition[];
  lastCompleterIndex: number;
  winner: string | null;
  activePool?: IngredientToken[];
  selected?: LegacySelectedToken | null;
}

export interface RoomState {
  selection?: IngredientSelection | null;
  recipeOrders?: Record<string, (string | null)[]>;
  lastAction?: ActionEffects;
  code: string;
  schemaVersion?: number;
  gameMode: GameMode;
  settings: RoomSettings;
  version: number;
  hostUid: string;
  inviteKey?: string;
  locked?: boolean;
  createdAt: number;
  updatedAt: number;
  status: RoomStatus;
  members: RoomMember[];
  game: GameSnapshot | null;
}

export type GameAction =
  | SelectionAction
  | RecipeOrderAction
  | { type: "aimBoss"; seat: CrownSeat }
  | { type: "resolveCourier"; round: number; caught: boolean }
  | { type: "toggleOpeningChoice"; cardId: string }
  | { type: "confirmOpeningChoice" }
  | { type: "autoChooseOpeningCards"; cardIds?: string[] }
  | { type: "takeMarketToken"; tokenId: string }
  | { type: "takeAndPlaceMarketToken"; tokenId: string; playerUid: string; recipeId: string; slotId: string }
  | { type: "takeAndStageMarketToken"; tokenId: string }
  | { type: "storeHandToken"; tokenId: string }
  | { type: "storeSelected" }
  | { type: "keepSelectedInStorage"; tokenId?: string }
  | { type: "returnSelected" }
  | { type: "returnToken"; source: TokenSource; tokenId: string }
  | { type: "stageConversionToken"; tokenId: string }
  | { type: "unstageConversionToken"; tokenId: string }
  | { type: "convertReserve" }
  | { type: "placeToken"; source: TokenSource; tokenId: string; playerUid: string; recipeId: string; slotId: string }
  | { type: "placeSelected"; playerUid: string; recipeId: string; slotId: string }
  | { type: "endTurn" }
  | { type: "passBlockedTurn" }
  | { type: "timeoutTurn"; turnStartedAt: number }
  | { type: "pickGuest"; guestId: string | "blind" }
  | { type: "cheatAddIngredient"; playerUid: string; ingredient: IngredientType; count: number }
  | { type: "cheatAddScore"; playerUid: string; points: number }
  | { type: "cheatSetScore"; playerUid: string; score: number }
  | { type: "cheatAddRecipe"; playerUid: string; recipeId: string; instanceId?: string }
  | { type: "cheatReplaceRecipe"; playerUid: string; recipeId: string; slotIndex: number; instanceId?: string }
  | { type: "cheatRemoveRecipe"; playerUid: string; recipeId: string }
  | { type: "cheatRestoreRecipe"; playerUid: string; recipe: RecipeCard; slotIndex: number }
  | { type: "cheatCompleteRecipe"; playerUid: string; recipeId: string }
  | { type: "cheatRefillMarket" }
  | { type: "cheatResetTurn" }
  | { type: "cheatAdvanceTurn" }
  | { type: "cheatStartParty" }
  | { type: "cheatFinishGame" };

export interface LegalPlacementTarget {
  playerUid: string;
  recipeId: string;
  slotId: string;
}
