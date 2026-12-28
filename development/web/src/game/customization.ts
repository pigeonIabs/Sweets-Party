import type { BoardColor, CharacterTokenId, HelperType, ProfileFlame } from "./types";

export type BoardColorOption = {
  builtin: boolean;
  id: BoardColor;
  label: string;
  swatch: string;
};

export type CharacterTokenOption = {
  id: CharacterTokenId;
  label: string;
};

export type ProfileFlameOption = {
  id: ProfileFlame;
  label: string;
};

export const BOARD_COLOR_OPTIONS: readonly BoardColorOption[] = [
  { builtin: true, id: "pink", label: "Pink", swatch: "#f28aa1" },
  { builtin: false, id: "red", label: "Red", swatch: "#dc493f" },
  { builtin: false, id: "orange", label: "Orange", swatch: "#ef9938" },
  { builtin: true, id: "yellow", label: "Yellow", swatch: "#f3d641" },
  { builtin: false, id: "lime", label: "Lime", swatch: "#7de23c" },
  { builtin: true, id: "green", label: "Green", swatch: "#78c66b" },
  { builtin: false, id: "emerald", label: "Emerald", swatch: "#36c796" },
  { builtin: true, id: "teal", label: "Teal", swatch: "#53b9d2" },
  { builtin: false, id: "blue", label: "Blue", swatch: "#3768d7" },
  { builtin: false, id: "royal-purple", label: "Royal Purple", swatch: "#7650bb" },
  { builtin: false, id: "fuchsia", label: "Fuchsia", swatch: "#df3fb4" },
] as const;

export const CHARACTER_TOKEN_OPTIONS: readonly CharacterTokenOption[] = [
  { id: "kirby", label: "Kirby" },
  { id: "bandana", label: "Bandana Waddle Dee" },
  { id: "dedede", label: "King Dedede" },
  { id: "meta", label: "Meta Knight" },
  { id: "magolor", label: "Magolor" },
  { id: "susie", label: "Susie" },
  { id: "rick", label: "Rick" },
  { id: "coo", label: "Coo" },
  { id: "kine", label: "Kine" },
  { id: "waddle-doo", label: "Waddle Doo" },
  { id: "yellow-kirby", label: "Yellow Kirby" },
  { id: "blue-kirby", label: "Blue Kirby" },
  { id: "green-kirby", label: "Green Kirby" },
  { id: "purple-kirby", label: "Purple Kirby" },
  { id: "shadow-kirby", label: "Shadow Kirby" },
] as const;

export const PROFILE_FLAME_OPTIONS: readonly ProfileFlameOption[] = [
  { id: "mythic", label: "Mythic Flame" },
  { id: "rose", label: "Rose Flame" },
  { id: "azure", label: "Azure Flame" },
] as const;

const boardColorIds = new Set<BoardColor>(BOARD_COLOR_OPTIONS.map((option) => option.id));
// The forest keeper is a campaign seat, outside the profile catalogue.
const characterTokenIds = new Set<CharacterTokenId>([...CHARACTER_TOKEN_OPTIONS.map(option => option.id), "whispy"]);
const profileFlameIds = new Set<ProfileFlame>(PROFILE_FLAME_OPTIONS.map((option) => option.id));
const helperCharacters = new Set<HelperType>(["kirby", "bandana", "dedede", "meta"]);
const builtinBoardDefaults: readonly BoardColor[] = ["pink", "teal", "yellow", "green"];
const characterDefaults: readonly CharacterTokenId[] = ["kirby", "dedede", "meta", "bandana"];
const MAX_PROFILE_AVATAR_DATA_URL_LENGTH = 250_000;

export function isBoardColor(value: unknown): value is BoardColor {
  return typeof value === "string" && boardColorIds.has(value as BoardColor);
}

export function isCharacterTokenId(value: unknown): value is CharacterTokenId {
  return typeof value === "string" && characterTokenIds.has(value as CharacterTokenId);
}

export function isProfileFlame(value: unknown): value is ProfileFlame {
  return typeof value === "string" && profileFlameIds.has(value as ProfileFlame);
}

export function isProfileAvatarImage(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length <= MAX_PROFILE_AVATAR_DATA_URL_LENGTH &&
    /^data:image\/(?:jpeg|png|webp);base64,[a-z0-9+/=]+$/i.test(value)
  );
}

export function isHelperCharacter(value: CharacterTokenId): value is HelperType {
  return helperCharacters.has(value as HelperType);
}

export function boardColorLabel(color: BoardColor): string {
  return BOARD_COLOR_OPTIONS.find((option) => option.id === color)?.label ?? "Pink";
}

export function characterTokenLabel(character: CharacterTokenId): string {
  if (character === "whispy") return "Whispy Woods";
  return CHARACTER_TOKEN_OPTIONS.find((option) => option.id === character)?.label ?? "Kirby";
}

export function defaultBoardColorForSeat(seat: number): BoardColor {
  return builtinBoardDefaults[normalizeSeat(seat) % builtinBoardDefaults.length] ?? "pink";
}

export function whispyBoardColor(playerBoard?: BoardColor): BoardColor {
  return playerBoard === "green" ? "emerald" : "green";
}

export function defaultCharacterForSeat(seat: number): CharacterTokenId {
  return characterDefaults[normalizeSeat(seat) % characterDefaults.length] ?? "kirby";
}

export function firstAvailableCharacterForAiSeat(
  seat: number,
  takenCharacters: Iterable<CharacterTokenId>,
): CharacterTokenId {
  const taken = new Set(takenCharacters);
  const startIndex = normalizeSeat(seat) % CHARACTER_TOKEN_OPTIONS.length;
  for (let offset = 0; offset < CHARACTER_TOKEN_OPTIONS.length; offset += 1) {
    const option = CHARACTER_TOKEN_OPTIONS[(startIndex + offset) % CHARACTER_TOKEN_OPTIONS.length];
    if (option && !taken.has(option.id)) {
      return option.id;
    }
  }
  return defaultCharacterForSeat(seat);
}

export function firstAvailableBoardColor(seat: number, takenColors: Iterable<BoardColor>): BoardColor {
  const taken = new Set(takenColors);
  const preferred = defaultBoardColorForSeat(seat);
  if (!taken.has(preferred)) {
    return preferred;
  }
  const availableBuiltin = builtinBoardDefaults.find((color) => !taken.has(color));
  if (availableBuiltin) {
    return availableBuiltin;
  }
  // Eight starter colors cover a full room, even when nobody has earned a board.
  const extraStarters: BoardColor[] = ["red", "orange", "lime", "blue"];
  return extraStarters.find(color => !taken.has(color)) ?? preferred;
}

function normalizeSeat(seat: number): number {
  return Number.isFinite(seat) ? Math.max(0, Math.trunc(seat)) : 0;
}
