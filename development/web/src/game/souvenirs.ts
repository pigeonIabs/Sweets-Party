import { earnedClear } from "./campaign";
import { BOARD_COLOR_OPTIONS, CHARACTER_TOKEN_OPTIONS } from "./customization";
import type { Place } from "../campaign/trail/routes";
import { INVITATIONS, MENUS, SPECIALS, TRAILS, menuStamps, stops } from "./pinBook";
import { PIN_NAMES, type PinId } from "./pins";
import type { StageId } from "./stages";
import type { SoloProgress } from "./soloExperience";
import type { BoardColor, CharacterTokenId } from "./types";

type Source =
  | { kind: "stage"; id: StageId }
  | { kind: "achievement"; id: string }
  | { kind: "trail"; id: Place }
  | { kind: "mural" }
  | { kind: "starter" };

export type Souvenir = {
  label: string;
  source: Source;
  key: string;
} & (
  | { kind: "pin"; id: PinId }
  | { kind: "character"; id: CharacterTokenId }
  | { kind: "board"; id: BoardColor }
);

const achievement = (id: string): Source => ({ kind: "achievement", id });
const stage = (id: StageId): Source => ({ kind: "stage", id });
const starter: Source = { kind: "starter" };

const portraits: Partial<Record<CharacterTokenId, Source>> = {
  "waddle-doo": stage("hills"),
  "shadow-kirby": stage("keep"),
  "yellow-kirby": achievement("opening-time"),
  "blue-kirby": achievement("wins-3"),
  "green-kirby": achievement("helpers-10"),
  "purple-kirby": achievement("score-1500"),
};
const boards: Partial<Record<BoardColor, Source>> = {
  emerald: stage("shore"),
  "royal-purple": stage("clouds"),
  fuchsia: achievement("hearts-15"),
};

const pin = (id: PinId, source: Source): Souvenir => ({
  key: "pin/" + id, kind: "pin", id, label: PIN_NAMES[id], source,
});

// Route order doubles as presentation priority for multi-reward results.
export const SOUVENIRS: readonly Souvenir[] = [
  ...(Object.keys(stops) as StageId[]).map(id => pin(stops[id][0], stage(id))),
  ...MENUS.map(item => pin(item.pin, achievement(item.id))),
  ...INVITATIONS.map(item => pin(item.pin, achievement(item.id))),
  ...(Object.keys(TRAILS) as Place[]).map(id => pin(id, { kind: "trail", id })),
  ...(Object.keys(SPECIALS) as (keyof typeof SPECIALS)[]).map(id => pin(id, achievement(SPECIALS[id]))),
  pin("puzzle", { kind: "mural" }),
  ...CHARACTER_TOKEN_OPTIONS.map(({ id, label }): Souvenir =>
    ({ key: "character/" + id, kind: "character", id, label, source: portraits[id] ?? starter })),
  ...BOARD_COLOR_OPTIONS.map(({ id, label }): Souvenir =>
    ({ key: "board/" + id, kind: "board", id, label: label + " board", source: boards[id] ?? starter })),
];

export const PRIZES = SOUVENIRS.filter(item => item.source.kind !== "starter");
export const MURAL_PIECES = 75;

export function souvenirByKey(key: string) {
  return SOUVENIRS.find(item => item.key === key);
}

export function prizeForAchievement(id: string) {
  return PRIZES.find(({ source }) => source.kind === "stage"
    ? id === "campaign-" + source.id
    : source.kind === "achievement" && source.id === id);
}

export function prizesForStage(id: StageId) {
  return PRIZES.filter(item => item.source.kind === "stage" && item.source.id === id);
}

export function owns(progress: SoloProgress, item: Souvenir) {
  if (progress.carried.includes(item.key)) return true;
  const { source } = item;
  switch (source.kind) {
    // Players can keep a puzzle piece from an earlier edition without having
    // played the new stage. Only a real clear earns its new reward.
    case "stage": return earnedClear(progress.stages, source.id);
    case "trail": return earnedClear(progress.stages, TRAILS[source.id]);
    case "achievement": return progress.unlockedAchievementIds.includes(source.id) && !progress.keptPieces?.includes(source.id);
    case "mural": return progress.unlockedAchievementIds.length === MURAL_PIECES;
    case "starter": return true;
  }
}

export function wonPrizes(progress: SoloProgress) {
  return PRIZES.filter(item => owns(progress, item)).map(item => item.key);
}

export function canWear(progress: SoloProgress, kind: Souvenir["kind"], id: string) {
  const item = souvenirByKey(kind + "/" + id);
  return !!item && owns(progress, item);
}

// An offer can show a pin without granting it. Count only the last
// missing sweet, or an invitation that would actually score.
export function finishingMenu(progress: SoloProgress | undefined, recipeId: string) {
  if (!progress) return;
  return MENUS.find(menu => {
    const index = menu.cards.findIndex(card => card.id === recipeId);
    return index >= 0 && menuStamps(progress, menu.id) === (7 ^ (1 << index)) && !canWear(progress, "pin", menu.pin);
  });
}

export function scoringInvitation(progress: SoloProgress | undefined, guestId: string, points: number) {
  if (!progress || points <= 0) return;
  const entry = INVITATIONS.find(({ card }) => card.id === guestId);
  return entry && !canWear(progress, "pin", entry.pin) ? entry : undefined;
}

// Save imports. Keep both former sets of nine puzzle pieces in their exact
// slots, including pieces still waiting to be shown in the cottage.
const chapters = [
  ["sunrise-service", "character/yellow-kirby"],
  ["welcome-table", "character/blue-kirby"],
  ["linked-hearts", "character/green-kirby"],
  ["helper-rush", "character/purple-kirby"],
  ["shared-table", "board/emerald"],
  ["guest-gala", "board/fuchsia"],
  ["midnight-service", "board/royal-purple"],
  ["soul-melter-service", "character/waddle-doo"],
  ["royal-encore", "character/shadow-kirby"],
] as const;
const regions = [
  ["valley", ["shortcake", "honey", "picnic", "cherry"], "character/waddle-doo", "honey"],
  ["bay", ["lime", "sorbet", "shell", "beacon"], "board/emerald", "soda"],
  ["woods", ["maple", "truffle", "cider", "teatree"], "board/royal-purple", "cider"],
  ["alps", ["snowcap", "summit", "moon", "castle"], "character/shadow-kirby", "frost"],
] as const;
const formerPieces = [
  ...regions.flatMap(([name]) => ["terminus-" + name, "every-stop-" + name]),
  "star-conductor",
];
const replacementPins = new Map([
  ["engine/honey", "pin/rainbow"], ["engine/soda", "pin/stack"],
  ["engine/cider", "pin/duet"], ["engine/frost", "pin/bloom"], ["engine/royal", "pin/gem"],
]);

export function migratedPrizeKey(key: string) {
  return replacementPins.get(key) ?? key;
}

// Retired achievements trade one-for-one with new puzzle slots. The
// 21 entries that used to give pins still point to the same wearable key.
// A kept puzzle piece never invents a guest invitation or a campaign win.
const retiredPrizes = {
  "services-3": "menu-maple", "recipes-25": "menu-shortcake", "ingredients-75": "menu-honey",
  "universal-drops-10": "menu-sorbet", "hearts-30": "menu-teatree", "recipes-10": "menu-whisk",
  "universal-drops-1": "menu-candy", "gifts-30": "menu-truffle", "conversions-10": "menu-lime",
  "hearts-5": "menu-cherry", "hearts-1": "menu-heart", "score-500": "menu-snowcap",
  "guests-10": "invite-chip", "wins-30": "invite-magolor", "star-server": "invite-squishy",
  "guest-points-50": "invite-broom-hatter", "thinking-ahead": "invite-hot-head",
  "legendary-host": "invite-blade-knight", "full-house": "invite-grand-dee",
  "helpers-25": "invite-rick", "gifts-10": "invite-key-dee",
};
const retired: Record<string, string> = {
  ...retiredPrizes,
  "ingredients-150": "invite-chuchu", "ingredients-300": "invite-kine", "conversions-25": "invite-susie",
  "conversions-50": "invite-chilly", "universal-drops-25": "invite-coo", "guests-25": "invite-grizzo",
  "guests-50": "invite-sir-kibble", "guest-points-125": "invite-waddle-doo", "score-3000": "invite-kabu",
  "decisions-100": "invite-scarfy", "optimal-50": "invite-lololo-lalala",
  "services-50": "campaign-creek", "recipes-200": "campaign-cay", "hearts-60": "campaign-pier",
  "helpers-100": "campaign-peak", "ingredients-600": "campaign-gate", "gifts-150": "campaign-clock",
  "score-7500": "campaign-city", "decisions-250": "campaign-dark",
};

export function migratedPieceId(id: string, replacements: readonly string[]) {
  // The coach no longer grades collection goals. Keep the same pieces
  // and the Warp Star and Midnight Parfait of anyone who earned them.
  if (id === "perfect-rhythm") return "heart-chain";
  if (id === "sweet-instinct") return "one-point-win";
  if (id === "mastery-perfect-service") return "midnight-snack";
  if (Object.hasOwn(retired, id)) return retired[id];
  const chapter = chapters.findIndex(([name]) => id === "campaign-" + name);
  const index = chapter >= 0 ? chapter : formerPieces.indexOf(id);
  if (index < 0) return id;
  // The two former sets interleaved region clears with optional completions.
  const position = index === 8 ? 8 : index % 2 === 0 ? index / 2 : 4 + Math.floor(index / 2);
  return replacements[position] ?? id;
}

export function importChapters(
  completed: readonly string[], earned: readonly string[], slots: Record<string, number>,
  replacements: readonly string[], previousTravel?: unknown,
) {
  const remap = (id: string) => migratedPieceId(id, replacements);
  const pieces = new Set(earned.map(remap));
  const carried: string[] = [];
  const keptPieces: string[] = [];
  for (const id of earned) {
    if (!Object.hasOwn(retired, id)) continue;
    const next = retired[id];
    if (next.startsWith("campaign-")) continue;
    if (!earned.includes(next)) keptPieces.push(next);
    const prize = prizeForAchievement(next);
    if (prize && Object.hasOwn(retiredPrizes, id)) carried.push(prize.key);
  }
  for (const [name, key] of chapters) {
    const id = "campaign-" + name;
    if (completed.includes(name) || earned.includes(id)) {
      carried.push(key);
      pieces.add(remap(id));
    }
  }
  if (previousTravel && typeof previousTravel === "object") {
    // The old save computed ownership from three booleans per visit. Copy all
    // earned items before dropping those records, including optional pins.
    const visits = previousTravel as Record<string, { stars?: unknown }>;
    let total = 0;
    for (const [, stops, prize, skin] of regions) {
      let count = 0;
      for (const id of stops) {
        const stars = visits[id]?.stars;
        if (!Array.isArray(stars)) continue;
        total += stars.slice(0, 3).filter(value => value === true).length;
        if (stars[0] !== true) continue;
        carried.push("pin/" + id);
        if (id === stops[3]) carried.push(prize);
        count++;
      }
      if (count === stops.length) carried.push(migratedPrizeKey("engine/" + skin));
    }
    if (total >= 36) carried.push(migratedPrizeKey("engine/royal"));
    if (total === 48) carried.push("pin/comet");
  }
  return {
    carried, keptPieces,
    pieces: [...pieces],
    slots: Object.fromEntries(Object.entries(slots).map(([id, index]) => [remap(id), index])),
  };
}
