import { GUEST_LIBRARY, RECIPE_LIBRARY } from "./data";
import { canonicalGuestId, canonicalRecipeId, normalizeCompatKey } from "./compat";
import { defaultBoardColorForSeat } from "./customization";
import whispy from "../campaign/art/whispy-portrait.webp?no-inline";
import type { BoardColor, CharacterTokenId, CompletedRecipe, GuestCard, HelperType, IngredientToken, IngredientType, RecipeCard, SweetColor, Token } from "./types";

const warnedMissingAssets = new Set<string>();
const colorFolder: Record<SweetColor | "special", string> = { pink: "Pink", blue: "Blue", yellow: "Yellow", brown: "Brown", special: "Special" };

export const BOARD_ASSETS = {
  mainFront: "/Board%20Assets/main-board-front.webp",
  playerPink: "/Board%20Assets/player-board-pink.webp",
  playerBlue: "/Board%20Assets/player-board-blue.webp",
  playerYellow: "/Board%20Assets/player-board-yellow.webp",
  playerGreen: "/Board%20Assets/player-board-green.webp",
  playerRoyalPurple: "/Board%20Assets/player-board-royal-purple.webp",
  playerRed: "/Board%20Assets/player-board-red.webp",
  playerOrange: "/Board%20Assets/player-board-orange.webp",
  playerCobaltBlue: "/Board%20Assets/player-board-cobalt-blue.webp",
  playerEmerald: "/Board%20Assets/player-board-emerald.webp",
  playerLime: "/Board%20Assets/player-board-lime.webp",
  playerFuchsia: "/Board%20Assets/player-board-fuchsia.webp",
} as const;

const PLAYER_BOARD_ART: Record<BoardColor, string> = {
  pink: BOARD_ASSETS.playerPink,
  teal: BOARD_ASSETS.playerBlue,
  yellow: BOARD_ASSETS.playerYellow,
  green: BOARD_ASSETS.playerGreen,
  "royal-purple": BOARD_ASSETS.playerRoyalPurple,
  red: BOARD_ASSETS.playerRed,
  orange: BOARD_ASSETS.playerOrange,
  blue: BOARD_ASSETS.playerCobaltBlue,
  emerald: BOARD_ASSETS.playerEmerald,
  lime: BOARD_ASSETS.playerLime,
  fuchsia: BOARD_ASSETS.playerFuchsia,
};

const CHARACTER_TOKEN_ART: Record<CharacterTokenId, string> = {
  whispy,
  kirby: "/Helper%20Characters/kirby-front.webp",
  bandana: "/Helper%20Characters/bandana-front.webp",
  dedede: "/Helper%20Characters/dedede-front.webp",
  meta: "/Helper%20Characters/meta-front.webp",
  magolor: "/Character%20Tokens/magolor.webp?v=20260909-3",
  susie: "/Character%20Tokens/susie.webp?v=20260909-3",
  rick: "/Character%20Tokens/rick.webp?v=20260909-3",
  coo: "/Character%20Tokens/coo.webp?v=20260909-3",
  kine: "/Character%20Tokens/kine.webp?v=20260909-3",
  "waddle-doo": "/Character%20Tokens/waddle-doo.webp?v=20260909-3",
  "yellow-kirby": "/Character%20Tokens/yellow-kirby.webp?v=20260909-3",
  "blue-kirby": "/Character%20Tokens/blue-kirby.webp?v=20260909-3",
  "green-kirby": "/Character%20Tokens/green-kirby.webp?v=20260909-3",
  "purple-kirby": "/Character%20Tokens/purple-kirby.webp?v=20260909-3",
  "shadow-kirby": "/Character%20Tokens/shadow-kirby.webp?v=20260909-3",
};

export const DECK_ART = {
  guestBack: "/Guest%20Cards/guest-card-back.webp",
  sweetBack: "/Sweets%20Cards/sweets-card-back.webp",
} as const;

export type MedalTier = "bronze" | "silver" | "gold" | "platinum";

const MEDAL_ART: Record<MedalTier, string> = {
  bronze: "/Medals/bronze.webp",
  silver: "/Medals/silver.webp",
  gold: "/Medals/gold.webp",
  platinum: "/Medals/platinum.webp",
};

const scoreMarkerHelpers: HelperType[] = ["kirby", "dedede", "meta", "bandana"];
// Use an ASCII artwork filename for the accented display name.
const recipeArtSlugs: Partial<Record<string, string>> = {
  "12": "drawcias-dress-crepe",
};
const recipeArtPath = (recipe: { id: string; name: string; color: SweetColor }) =>
  `/Sweets%20Cards/Images/${colorFolder[recipe.color]}/${recipe.id}-${recipeArtSlugs[recipe.id] ?? normalizeCompatKey(recipe.name)}.webp`;
const guestArtPath = (guest: GuestCard) => {
  const assetId = guest.id === "lololo-lalala" ? "lololo-and-lalala" : guest.id;
  return `/Guest%20Cards/${colorFolder[guest.type === "color" ? guest.color : "special"]}/${assetId}.webp`;
};
const recipeArtExact = buildExactCardLookup(RECIPE_LIBRARY, recipeArtPath);
const guestArtExact = buildExactCardLookup(GUEST_LIBRARY, guestArtPath);
const recipeNameExact = buildExactCardLookup(RECIPE_LIBRARY, (recipe) => recipe.name);
const recipeArtLookup = buildCardLookup(RECIPE_LIBRARY, recipeArtPath);
const guestArtLookup = buildCardLookup(GUEST_LIBRARY, guestArtPath);
const recipeNameLookup = buildNameLookup(RECIPE_LIBRARY);

export function ingredientArt(type: IngredientType): string {
  return `/Ingredients/${type === "chocolate" ? "choco" : type}.webp`;
}

export function helperArt(helper: HelperType): string {
  return `/Helper%20Characters/${helper}-front.webp`;
}

export function characterTokenArt(character: CharacterTokenId): string {
  return CHARACTER_TOKEN_ART[character] ?? CHARACTER_TOKEN_ART.kirby;
}

export function medalArt(tier: MedalTier): string {
  return MEDAL_ART[tier];
}

export function tokenArt(token: Token | IngredientToken): string {
  return "kind" in token && token.kind === "helper" ? helperArt(token.helper) : ingredientArt(token.type);
}

export function recipeArt(recipe: Pick<RecipeCard, "id" | "name"> | Pick<CompletedRecipe, "id" | "name">): string {
  const exact = recipeArtExact.get(recipe.id) ?? recipeArtExact.get(recipe.name);
  if (exact) {
    return exact;
  }
  return resolveLookup(recipeArtLookup, [canonicalRecipeId(recipe), recipe.id, recipe.name], DECK_ART.sweetBack, `recipe:${recipe.id ?? recipe.name ?? "unknown"}`);
}

export function guestArt(guest: Pick<GuestCard, "id" | "name">): string {
  const exact = guestArtExact.get(guest.id) ?? guestArtExact.get(guest.name);
  if (exact) {
    return exact;
  }
  return resolveLookup(guestArtLookup, [canonicalGuestId(guest), guest.id, guest.name], DECK_ART.guestBack, `guest:${guest.id ?? guest.name ?? "unknown"}`);
}

export function recipeDisplayName(recipe: Pick<RecipeCard, "id" | "name"> | Pick<CompletedRecipe, "id" | "name">): string {
  const exact = recipeNameExact.get(recipe.id) ?? recipeNameExact.get(recipe.name);
  if (exact) {
    return exact;
  }
  return resolveName(recipeNameLookup, [canonicalRecipeId(recipe), recipe.id, recipe.name], recipe.name ?? "Sweet");
}

export function scoreMarkerArtForSeat(seat: number): string {
  return helperArt(scoreMarkerHelpers[seat % scoreMarkerHelpers.length]);
}

export function playerBoardArtForSeat(seat: number, color?: BoardColor): string {
  const resolvedColor = color ?? defaultBoardColorForSeat(seat);
  return PLAYER_BOARD_ART[resolvedColor] ?? BOARD_ASSETS.playerPink;
}

export type PlayerBoardDeskew = {
  height: number;
  rotationDeg: number;
  scale: number;
  width: number;
};

const playerBoardDeskews: readonly PlayerBoardDeskew[] = [
  { height: 1200, rotationDeg: 0.17134511248, scale: 0.994562875377, width: 1193 },
  { height: 1200, rotationDeg: 0.637618777494, scale: 0.987396560647, width: 1193 },
  { height: 1199, rotationDeg: 0.321064137646, scale: 0.992107132886, width: 1200 },
  { height: 1200, rotationDeg: 0.676233869155, scale: 0.990916660961, width: 1193 },
];

export function playerBoardDeskewForSeat(seat: number): PlayerBoardDeskew {
  return playerBoardDeskews[seat % playerBoardDeskews.length] ?? { height: 1, rotationDeg: 0, scale: 1, width: 1 };
}

export function playerBoardDeskewForColor(color: BoardColor | undefined, seat: number): PlayerBoardDeskew {
  if (!color) {
    return playerBoardDeskewForSeat(seat);
  }
  if (color === "pink") {
    return playerBoardDeskewForSeat(0);
  }
  if (color === "yellow") {
    return playerBoardDeskewForSeat(2);
  }
  if (color === "green") {
    return playerBoardDeskewForSeat(3);
  }
  return playerBoardDeskewForSeat(1);
}

function buildCardLookup<T extends { id: string; name: string }>(cards: T[], pathFor: (card: T) => string): Map<string, string> {
  const lookup = new Map<string, string>();
  for (const card of cards) {
    const path = pathFor(card);
    lookup.set(normalizeCompatKey(card.id), path);
    lookup.set(normalizeCompatKey(card.name), path);
  }
  return lookup;
}

function buildExactCardLookup<T extends { id: string; name: string }>(cards: T[], valueFor: (card: T) => string): Map<string, string> {
  const lookup = new Map<string, string>();
  for (const card of cards) {
    const value = valueFor(card);
    lookup.set(card.id, value);
    lookup.set(card.name, value);
  }
  return lookup;
}

function buildNameLookup(cards: Array<{ id: string; name: string }>): Map<string, string> {
  const lookup = new Map<string, string>();
  for (const card of cards) {
    lookup.set(normalizeCompatKey(card.id), card.name);
    lookup.set(normalizeCompatKey(card.name), card.name);
  }
  return lookup;
}

function resolveLookup(lookup: Map<string, string>, candidates: Array<string | null | undefined>, fallback: string, warningKey: string): string {
  const found = lookupCandidates(lookup, candidates);
  if (found) {
    return found;
  }
  if (!warnedMissingAssets.has(warningKey)) {
    warnedMissingAssets.add(warningKey);
    console.warn(`Missing art fallback used for ${warningKey}`);
  }
  return fallback;
}

function resolveName(lookup: Map<string, string>, candidates: Array<string | null | undefined>, fallback: string): string {
  return lookupCandidates(lookup, candidates) ?? fallback;
}

function lookupCandidates(lookup: Map<string, string>, candidates: Array<string | null | undefined>): string | null {
  for (const candidate of candidates) {
    const normalized = normalizeCompatKey(candidate);
    if (normalized && lookup.has(normalized)) {
      return lookup.get(normalized) ?? null;
    }
  }
  return null;
}
