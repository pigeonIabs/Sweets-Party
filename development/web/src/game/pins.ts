// The keys are part of shared profiles and old saves. Keep them stable even
// when a design changes. The collection and both pin atlases use this order.
import PIN_NAMES from "./pins.json";
export { PIN_NAMES };

export type PinId = keyof typeof PIN_NAMES;
export const PIN_IDS = Object.keys(PIN_NAMES) as PinId[];
export function isPinId(value: unknown): value is PinId {
  return typeof value === "string" && Object.hasOwn(PIN_NAMES, value);
}
