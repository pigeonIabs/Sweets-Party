import type { Place } from "../campaign/trail/routes";
import { GUEST_LIBRARY, RECIPE_BY_ID } from "./data";
import { PIN_NAMES, type PinId } from "./pins";
import type { SoloProgress } from "./soloExperience";
import type { StageId } from "./stages";

// The name on a pin is the subject of the illustration. The achievement
// title and the back of the pin tell the story of the table that earned it.
export const stops = {
  hills: ["bandana", "Berry Good Morning", "Bandana Waddle Dee saved you the first pick of the berry patch."],
  creek: ["dewdrop", "Toast for Two", "Rick packed toast and a Warp Star bun. Together they’re worth exactly nine."],
  shore: ["kine", "A Helping Fin", "Kine needed three ingredients. Good thing a certain Waddle Dee brought two Universal Drops."],
  keep: ["whispy", "An Apple a Turn", "The wind has died down. Whispy can finally drop an apple where he meant to."],
  clouds: ["mask", "A Heart Behind the Mask", "Meta Knight will admit to losing the match. He won’t admit who ordered the parfait."],
  cay: ["wafer", "Sweet Reflection", "Two Kirbys at one table. Only one shadow under it."],
  pier: ["anchor", "A Head Start on Coo", "Even with a tailwind, Coo couldn’t catch you."],
  peak: ["peak", "The King’s Last Course", "Two rivals, two shards. The king would still like another slice."],
  gate: ["key", "Eye on the Prize", "Waddle Doo kept one eye on the blue sweets. That’s all of them."],
  clock: ["watch", "Two for Blue", "Two gifts for Blue Kirby, delivered before the pumps started up again."],
  city: ["prism", "One More Bite", "Kirby came for the berries and stayed for the entire party."],
  dark: ["eclipse", "Beyond the Rift", "Whispy saved one last apple for Magolor."],
} as const satisfies Record<StageId, readonly [PinId, string, string]>;

// Each sweet belongs to one menu. The three stamps can come from
// different finished tables, in any order, without needing duplicates.
const menu = [
  ["maple", "Pancake Breakfast", [8, 15, 19]],
  ["shortcake", "Royal Table", [30, 22, 17]],
  ["honey", "Building Blocks", [7, 16, 3]],
  ["sorbet", "Fire and Ice", [6, 4, 31]],
  ["teatree", "Afternoon Tea", [2, 13, 5]],
  ["whisk", "A Day at the Beach", [24, 9, 34]],
  ["candy", "Drop by Drop", [20, 1, 26]],
  ["truffle", "After Dark", [29, 28, 14]],
  ["lime", "Donut Trio", [11, 33, 35]],
  ["cherry", "Jewel Garden", [32, 27, 10]],
  ["heart", "Peaches and Stars", [25, 36, 21]],
  ["snowcap", "Flight to Nutty Noon", [18, 23, 12]],
] as const satisfies readonly (readonly [PinId, string, readonly [number, number, number]])[];

export const MENUS = menu.map(([pin, title, ids]) => ({
  id: "menu-" + pin, pin, title, cards: ids.map(id => RECIPE_BY_ID.get(String(id))!),
}));

// Match by the canonical card ID, independent of deck order or instance ID.
const invitations = {
  picnic: "chip", chuchu: "chuchu", fish: "kine", susie: "susie",
  chilly: "chilly", owl: "coo", crown: "magolor", shell: "squishy",
  pot: "broom-hatter", grizzo: "grizzo", beacon: "hot-head", kibble: "sir-kibble", doo: "waddle-doo",
  castle: "blade-knight", summit: "grand-dee", kabu: "kabu", cider: "rick", scarfy: "scarfy",
  twins: "lololo-lalala", parcel: "key-dee",
} as const satisfies Partial<Record<PinId, string>>;

export const INVITATIONS = (Object.keys(invitations) as (keyof typeof invitations)[]).map(pin => {
  const card = GUEST_LIBRARY.find(guest => guest.id === invitations[pin])!;
  const match = card.type === "color" ? "a " + card.color + " sweet"
    : card.type === "pair" ? "both a pink and a blue sweet" : "a yellow or brown sweet";
  return { pin, card, id: "invite-" + card.id, title: "A seat for " + PIN_NAMES[pin],
    goal: "Invite " + PIN_NAMES[pin] + " and serve " + match + " in the same solo game." };
});

export const SPECIALS = {
  rainbow: "rainbow-menu", stack: "matching-set", duet: "double-act", bloom: "five-guests",
  gem: "six-point-guest", comet: "heart-chain", moon: "midnight-snack",
} as const satisfies Partial<Record<PinId, string>>;

export const TRAILS = { grove: "hills", hill: "clouds", drain: "gate", void: "dark" } as const satisfies Record<Place, StageId>;

export function menuStamps(progress: SoloProgress, id: string) {
  const reset = progress.achievementResets?.[id];
  const value = (reset ? reset.best : progress.challengeBest[id]) ?? 0;
  return Number.isInteger(value) && value >= 0 && value <= 7 ? value : 0;
}
