import type { AiDifficulty } from "./types";

export type AiDifficultyProfile = {
  id: AiDifficulty;
  label: string;
  meterLabel: string;
  shortLabel: string;
  summary: string;
  advantage: string | null;
  imageSrc: string;
  adapterIndex: number;
  bracket: AiSkillBracket;
};

export type AiSkillBracket = "gentle" | "competitive" | "melter";

export const DEFAULT_AI_DIFFICULTY: AiDifficulty = "spicy-adventure";

export const AI_DIFFICULTY_PROFILES: readonly AiDifficultyProfile[] = [
  {
    id: "sweet-breeze",
    label: "Sweet Breeze",
    meterLabel: "1",
    shortLabel: "Carefree",
    summary: "Cozy, easygoing personality that grabs obvious visible matches and skips conversions or sabotage.",
    advantage: null,
    imageSrc: "/ultimate-choice/sweet-breeze.webp",
    adapterIndex: 0,
    bracket: "gentle",
  },
  {
    id: "mild-stroll",
    label: "Mild Stroll",
    meterLabel: "2",
    shortLabel: "Finisher",
    summary: "Tunnel-visioned finisher that focuses on completing its own fast sweets first and avoids helping rivals.",
    advantage: null,
    imageSrc: "/ultimate-choice/mild-stroll.webp",
    adapterIndex: 1,
    bracket: "gentle",
  },
  {
    id: "zesty-expedition",
    label: "Zesty Expedition",
    meterLabel: "3",
    shortLabel: "Focused",
    summary: "Methodical route-builder that matches center ingredients across both sweets and avoids handing rivals easy finishes.",
    advantage: null,
    imageSrc: "/ultimate-choice/zesty-expedition.webp",
    adapterIndex: 2,
    bracket: "gentle",
  },
  {
    id: "spicy-adventure",
    label: "Spicy Adventure",
    meterLabel: "4",
    shortLabel: "Opportunist",
    summary: "Aggressive point-hunter that chases high-value sweets, +3 red slots on rivals, and immediate cooking points.",
    advantage: null,
    imageSrc: "/ultimate-choice/spicy-adventure.webp",
    adapterIndex: 3,
    bracket: "competitive",
  },
  {
    id: "sizzling-threat",
    label: "Sizzling Threat",
    meterLabel: "5",
    shortLabel: "Baker",
    summary: "Dedicated sweet craftsman that builds mono-color sets, chains friendship hearts, and crafts wild drops for big Party scores.",
    advantage: null,
    imageSrc: "/ultimate-choice/sizzling-threat.webp",
    adapterIndex: 4,
    bracket: "competitive",
  },
  {
    id: "fiery-showdown",
    label: "Fiery Showdown",
    meterLabel: "6",
    shortLabel: "Planner",
    summary: "Disciplined whole-turn strategist that plans storage, conversions, helper combos, and table-size pacing ahead of time.",
    advantage: null,
    imageSrc: "/ultimate-choice/fiery-showdown.webp",
    adapterIndex: 5,
    bracket: "competitive",
  },
  {
    id: "infernal-crisis",
    label: "Infernal Crisis",
    meterLabel: "7",
    shortLabel: "Saboteur",
    summary: "Ruthless anti-leader tactician that denies key center draws, breaks rival heart chains, and blocks the leader in Party.",
    advantage: null,
    imageSrc: "/ultimate-choice/infernal-crisis.webp",
    adapterIndex: 6,
    bracket: "melter",
  },
  {
    id: "soul-melter",
    label: "Soul Melter",
    meterLabel: "S",
    shortLabel: "Champion",
    summary: "Grandmaster all-rounder combining whole-turn search, bad-draw lookahead, heart engines, and exact Party endgame play.",
    advantage: null,
    imageSrc: "/ultimate-choice/soul-melter.webp",
    adapterIndex: 7,
    bracket: "melter",
  },
  {
    id: "soul-melter-ex",
    label: "Soul Melter EX",
    meterLabel: "EX",
    shortLabel: "Cheating",
    summary: "Uses the full Grandmaster Champion brain with 1 extra center pick on every cooking turn.",
    advantage: "Starts every cooking turn with 1 extra market pick.",
    imageSrc: "/ultimate-choice/soul-melter-ex.webp",
    adapterIndex: 7,
    bracket: "melter",
  },
] as const;

const AI_DIFFICULTY_IDS = new Set<AiDifficulty>(AI_DIFFICULTY_PROFILES.map((profile) => profile.id));

export function isAiDifficulty(value: unknown): value is AiDifficulty {
  return typeof value === "string" && AI_DIFFICULTY_IDS.has(value as AiDifficulty);
}

export function normalizeAiDifficulty(value: unknown): AiDifficulty {
  return isAiDifficulty(value) ? value : DEFAULT_AI_DIFFICULTY;
}

export function aiDifficultyProfile(value: unknown): AiDifficultyProfile {
  const difficulty = normalizeAiDifficulty(value);
  return AI_DIFFICULTY_PROFILES.find((profile) => profile.id === difficulty)
    ?? AI_DIFFICULTY_PROFILES.find((profile) => profile.id === DEFAULT_AI_DIFFICULTY)
    ?? AI_DIFFICULTY_PROFILES[0];
}
