import { AI_DIFFICULTY_PROFILES } from "./aiConfig";
import type { CrownArena } from "./crown";
import type { AiDifficulty, CharacterTokenId, HelperType, IngredientType, PlayerState, RecipeDefinition } from "./types";

export type StageGoal = {
  kind: "sweetPoints" | "recipes" | "placements" | "win" | "damage";
  target: number;
  bonus?: "heart" | "colors" | "gifts";
  label: string;
};

// Invitations can change the margin, but only cooking can earn these bonuses.
// Use the same condition to judge the finish and to advise on party choices.
export function stageBonusProgress(
  goal: StageGoal, player: Pick<PlayerState, "hearts" | "completedRecipes">, opponentPlacements = 0,
) {
  switch (goal.bonus) {
    case "heart": return { count: player.hearts, target: 1, label: "heart" };
    case "gifts": return { count: opponentPlacements, target: 2, label: "gifts" };
    case "colors": return { count: new Set(player.completedRecipes.map(card => card.color)).size, target: 2, label: "colors" };
    default: return null;
  }
}

type StagePlan = {
  id: string;
  title: string;
  rivals: readonly [CharacterTokenId] | readonly [CharacterTokenId, CharacterTokenId];
  arena?: CrownArena;
  opening: readonly [number, number, number];
  ingredient?: Exclude<IngredientType, "wild">;
  helper?: HelperType;
  goal: StageGoal;
  tip: string;
};

const plans = [
  {
    id: "hills", title: "Green Greens", rivals: ["bandana"],
    // All three recipes take berries. The tea and Star Drops need only one more ingredient.
    opening: [2, 26, 6], ingredient: "berry",
    goal: { kind: "recipes", target: 2, label: "Finish 2 sweets" },
    tip: "All three sweets use your Mixed Berries. Serve the tea first, then either other sweet to match the Waddle Dee faces and earn a heart.",
  },
  {
    id: "creek", title: "Candy Creek", rivals: ["rick"],
    opening: [7, 18, 12], ingredient: "butter",
    goal: { kind: "sweetPoints", target: 9, label: "Earn 9 points from finished sweets" },
    tip: "Only printed points count. Serve Honey Toast immediately before Choco Bun for 5 + 4 points and a heart. Each heart adds one invitation.",
  },
  {
    id: "shore", title: "Honeycomb Hollow", rivals: ["kine"],
    opening: [5, 9, 34], helper: "bandana",
    goal: { kind: "placements", target: 3, label: "Place 3 ingredients on Kine’s sweets" },
    tip: "Give Kine one ingredient, then Bandana Waddle Dee’s two Universal Drops. You earn 3 points for a red slot or 2 otherwise. Kine scores the sweet if you finish it.",
  },
  {
    id: "keep", title: "Whispy Woods", rivals: ["whispy"], arena: "grove",
    opening: [27, 13, 8],
    goal: { kind: "win", target: 1, label: "Outscore Whispy Woods at the party" },
    tip: "Watch the marked spot on your sweet. On pick three the apple knocks off any ingredient there.",
  },
  {
    id: "clouds", title: "Cloudy Park", rivals: ["meta"],
    // Each pair links if served in this order.
    opening: [9, 23, 14], ingredient: "chocolate",
    goal: { kind: "win", target: 1, bonus: "heart", label: "Beat Meta Knight with a heart" },
    tip: "Match the right friend to the next sweet’s left friend. If you pick Citrus Wave, serve it first. Otherwise serve the pretzel first.",
  },
  {
    id: "cay", title: "Pinwheel Pastures", rivals: ["shadow-kirby"],
    opening: [11, 13, 28],
    goal: { kind: "win", target: 1, label: "Defeat Shadow Kirby" },
    tip: "Serve the donut and mocktail back to back in either order for a heart. Both are yellow, so a yellow guest scores twice.",
  },
  {
    id: "pier", title: "Skyway Crossing", rivals: ["coo"],
    opening: [6, 23, 11],
    goal: { kind: "win", target: 3, label: "Beat Coo by 3 or more points" },
    tip: "Choose two and serve them in this order for an extra invitation. Shaved ice comes before pretzel, and donut comes last. Win by at least 3.",
  },
  {
    id: "peak", title: "Castle Dedede", rivals: ["dedede", "meta"], arena: "summit",
    opening: [15, 22, 17],
    goal: { kind: "win", target: 1, label: "Outscore both rivals at the party" },
    tip: "Click the running Waddle Dee or his letter before he escapes. A delivery gives Dedede an extra invitation and powers Royal Launch.",
  },
  {
    id: "gate", title: "Sluice Gate", rivals: ["waddle-doo"],
    opening: [19, 21, 25],
    goal: { kind: "win", target: 1, label: "Beat Waddle Doo" },
    tip: "All three sweets are blue and need eggs. A blue guest worth 2 per sweet scores 4 for two blue sweets. You need a lead of at least 1.",
  },
  {
    id: "clock", title: "The Pump Room", rivals: ["blue-kirby"],
    opening: [5, 15, 17],
    goal: { kind: "win", target: 1, bonus: "gifts", label: "Beat Blue Kirby with 2 gifts" },
    tip: "Place two ingredients on Blue Kirby’s sweets. Aim for red slots and leave the last slot open.",
  },
  {
    id: "city", title: "Starlight Spillway", rivals: ["kirby"],
    opening: [8, 27, 35],
    goal: { kind: "win", target: 3, label: "Beat Kirby by 3 or more points" },
    tip: "Serve Kirby’s Fluffy Pancake immediately before Strawberry Star Donut. Match the two Cappy faces for a heart and another invitation.",
  },
  {
    id: "dark", title: "The Void", rivals: ["magolor"],
    opening: [14, 22, 27],
    goal: { kind: "win", target: 1, label: "Outscore Magolor Soul at the party" },
    tip: "Black Hole closes the row and column of your first pick. Plan all three picks. Magolor earns a fourth only if you take a beam chip.",
  },
] as const satisfies readonly StagePlan[];

export type StageId = typeof plans[number]["id"];
export const WORLDS = [
  { id: 1, name: "Applewood Grove", tiers: [1, 2, 3, 6], map: "doors", art: "" },
  { id: 2, name: "Breezy Downs", tiers: [5, 6, 7, 8], map: "starDoors", art: "stars-" },
  { id: 3, name: "Moonflow Sewers", tiers: [8, 8, 8, 9], map: "cityDoors", art: "midnight-" },
] as const;
export type WorldId = typeof WORLDS[number]["id"];
export type Stage = StagePlan & {
  id: StageId; number: number; world: WorldId; door: number;
  tier: number; difficulty: AiDifficulty; gameMode: "classic"; totalPlayers: 2 | 3;
};

export const STAGES: readonly Stage[] = plans.map((plan, index) => {
  const size = WORLDS[0].tiers.length;
  const world = WORLDS[Math.floor(index / size)];
  const door = index % size;
  const tier = world.tiers[door];
  return {
    ...plan, number: index + 1, world: world.id, door, tier,
    difficulty: AI_DIFFICULTY_PROFILES[tier - 1].id, gameMode: "classic", totalPlayers: plan.rivals.length===2 ? 3 : 2,
  };
});

export function hasReveal(stage:Stage) {
  return stage.door===3||stage.id==="clock"||stage.id==="city";
}

export function stageById(id: unknown) {
  return STAGES.find(stage => stage.id === id);
}

// A game already dealt at either door must retain its old win condition.
export function originalChallenge(stage: Stage): Stage {
  if (stage.id === "keep") return { ...stage, arena: undefined, title: "Castle Dedede", rivals: ["dedede"], opening:[30,22,8],
    goal: { kind:"win", target:4, label:"Beat Dedede by 4 or more points" },
    tip: "Dedede can catch up at the party. Check which guests score for both of you before you invite one." };
  if (stage.id === "peak") return { ...stage, arena: undefined, title: "Sugar Peak", totalPlayers: 2, rivals: ["susie"], opening:[15,22,35],
    goal: { kind:"win", target:1, bonus:"colors", label:"Beat Susie with 2 sweet colors" },
    tip: "Finish at least two colors. All three opening sweets are different colors, so pick a pair that also makes a heart." };
  return stage;
}

// Seat one drafts first. Move its three cards to the front without changing
// the order of the rival's remaining choices or advancing the random seed.
export function stageDeck(stage: Stage, shuffled: RecipeDefinition[]) {
  if (stage.arena || stage.id === "dark") {
    // Reserve the first slot of each CPU hand before dealing the human's three.
    const signatures = stage.arena === "summit" ? ["30", "22"] : [stage.arena ? "27" : "29"];
    const deck = shuffled.filter(card => !signatures.includes(card.id));
    signatures.forEach((id, index) => deck.splice(3 * (index + 1), 0, shuffled.find(card => card.id === id)!));
    return deck;
  }
  const opening = stage.opening.map(id => shuffled.find(card => card.id === String(id))!);
  return [...opening, ...shuffled.filter(card => !opening.includes(card))];
}
