import GAME_DATA from "../../../../data/game-data.json";
import type {
  GuestCard,
  HeartColor,
  HelperType,
  IngredientType,
  RecipeDefinition,
  SweetColor,
} from "./types";

type RequirementType = Exclude<IngredientType, "wild">;
type CompactRecipe = [
  id: number,
  name: string,
  color: SweetColor,
  points: number,
  primary: RequirementType,
  requirements: Partial<Record<RequirementType, number>>,
  friends: [HeartColor, HeartColor],
];
type CompactGuest = [name: string, color: SweetColor, points: number] | [name: string, type: "pair" | "mixed", colors: [SweetColor, SweetColor], points: number];

export const PLAYER_ACCENTS = ["berry", "honey", "mint", "cocoa"] as const;

export const INGREDIENTS: Record<IngredientType, { label: string; short: string; css: string }> = {
  sugar: { label: "Twinkle Sugar", short: "Twinkle Sugar", css: "token-sugar" },
  herb: { label: "Whispy Herb", short: "Whispy Herb", css: "token-herb" },
  berry: { label: "Mixed Berries", short: "Mixed Berries", css: "token-berry" },
  fruit: { label: "Mixed Fruits", short: "Mixed Fruits", css: "token-fruit" },
  milk: { label: "Waddle Dee Farm Milk", short: "Waddle Dee Farm Milk", css: "token-milk" },
  egg: { label: "Morning-Fresh Eggs", short: "Morning-Fresh Eggs", css: "token-egg" },
  butter: { label: "Rich Butter", short: "Rich Butter", css: "token-butter" },
  chocolate: { label: "Meteor Chocolate", short: "Meteor Chocolate", css: "token-chocolate" },
  wild: { label: "Universal Drops", short: "Universal Drops", css: "token-wild" },
};

export const RED_REQUIREMENTS_BY_RECIPE: RequirementType[][] = [
  ["herb"],
  ["berry"],
  ["fruit"],
  ["sugar"],
  ["fruit"],
  ["berry"],
  ["milk", "butter"],
  ["berry", "egg"],
  ["herb"],
  ["herb"],
  ["butter"],
  ["butter"],
  ["berry"],
  ["chocolate"],
  ["egg"],
  ["herb"],
  ["fruit"],
  ["butter"],
  ["sugar"],
  ["milk"],
  ["egg"],
  ["sugar", "chocolate"],
  ["sugar"],
  ["berry"],
  ["egg"],
  ["berry"],
  ["egg"],
  ["milk"],
  ["chocolate", "butter"],
  ["sugar", "milk"],
  ["berry"],
  ["herb", "milk"],
  ["chocolate"],
  ["herb"],
  ["egg"],
  ["fruit"],
];

export function isRedRequirement(recipe: Pick<RecipeDefinition, "id" | "name">, type: RequirementType): boolean {
  const id = Number(recipe.id) || Number(RECIPE_BY_NAME.get(recipe.name)?.id);
  return RED_REQUIREMENTS_BY_RECIPE[id - 1]?.includes(type) ?? false;
}

export const HELPERS: Record<HelperType, { label: string; css: string; summary: string; activation: string; hover: string }> = {
  kirby: {
    label: "Kirby",
    css: "token-helper-kirby",
    summary: "Take every material still left on the main board.",
    activation: "Take every ingredient left on the main board.",
    hover: "When Kirby is active, take every ingredient left on the main board.",
  },
  dedede: {
    label: "King Dedede",
    css: "token-helper-dedede",
    summary: "Take 3 extra chips. Each chip taken from the main board this turn scores 2 points on your own sweets.",
    activation: "3 extra picks · 2 points per new board chip on your sweets. Trades give no bonus.",
    hover: "Take 3 extra chips. Score 2 points per chip you take from the main board this turn and use on your own sweets. Trades give no bonus.",
  },
  meta: {
    label: "Meta Knight",
    css: "token-helper-meta",
    summary: "Take 3 extra chips. Each chip taken from the main board this turn scores 3 points when you give it away.",
    activation: "3 extra picks · 3 points per new board chip you give away. Trades give no bonus.",
    hover: "Take 3 extra chips. Score 3 points per chip you take from the main board this turn and give away. Trades give no bonus.",
  },
  bandana: {
    label: "Bandana Waddle Dee",
    css: "token-helper-bandana",
    summary: "Take 2 Universal Drops from the pouch.",
    activation: "Gain 2 Universal Drops.",
    hover: "Bandana Waddle Dee gives you 2 Universal Drops from the pouch.",
  },
};

// The JSON stores cards as compact rows; hydrate here so the rules engine keeps
// the original explicit objects and saved-room IDs stay stable.
export const RECIPE_LIBRARY = (GAME_DATA.recipes as CompactRecipe[]).map(([id, name, color, points, primary, requirements, friends]) => ({
  id: String(id),
  name,
  color,
  points,
  primary,
  requirements,
  friends,
})) satisfies RecipeDefinition[];

export const RECIPE_BY_ID = new Map(RECIPE_LIBRARY.map((recipe) => [recipe.id, recipe]));
const RECIPE_BY_NAME = new Map(RECIPE_LIBRARY.map((recipe) => [recipe.name, recipe]));

export function canonicalHeartColors(
  recipe: Pick<RecipeDefinition, "id" | "name" | "friends">,
): [HeartColor, HeartColor] {
  const canonical = RECIPE_BY_ID.get(recipe.id) ?? RECIPE_BY_NAME.get(recipe.name);
  return canonical ? [...canonical.friends] : [...recipe.friends];
}

export const GUEST_LIBRARY = (GAME_DATA.guests as CompactGuest[]).map((row) => {
  const [name, kindOrColor, pointsOrColors, maybePoints] = row;
  const id = name === "Lololo & Lalala" ? "lololo-lalala" : cardId(name);
  if (row.length === 3) {
    return { id, instanceId: id, name, type: "color", color: kindOrColor, points: pointsOrColors } as GuestCard;
  }
  return { id, instanceId: id, name, type: kindOrColor, colors: pointsOrColors, points: maybePoints } as GuestCard;
});

function cardId(name: string): string {
  return name
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/(?:['\u2019]|\u00e2\u20ac\u2122)/g, "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}
