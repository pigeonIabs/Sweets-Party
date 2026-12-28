import { GUEST_LIBRARY, RECIPE_LIBRARY } from "./data";

type Fields = Record<string, unknown>;
const catalog = (cards: { id: string }[]) => new Map(cards.map(card => [card.id, {
  json: JSON.stringify(card),
  card: card as Fields,
  fields: Object.fromEntries(Object.entries(card).map(([k, v]) => [k, JSON.stringify(v)])),
}]));
const recipes = catalog(RECIPE_LIBRARY), guests = catalog(GUEST_LIBRARY);

// Store catalog references and mutable differences. Legacy full cards still load.
export function stringifySnapshot(value: unknown): string {
  return JSON.stringify(value, (_, card) => {
    if (!card || typeof card !== "object" || !("id" in card)) return card;
    const id = String(card.id);
    const kind = "friends" in card ? ("requirements" in card ? "recipe" : "sweet") : "instanceId" in card && "points" in card ? "guest" : null;
    const entry = kind === "guest" ? guests.get(id) : kind && recipes.get(id);
    if (!entry) return card;
    const diff: Fields = { $card: kind, id };
    for (const key of Object.keys(card)) {
      if (key === "id") continue;
      const field = card[key];
      if ((typeof field !== "object" && field === entry.card[key]) || JSON.stringify(field) === entry.fields[key]) continue;
      if (key === "__proto__") Object.defineProperty(diff, key, { value: field, enumerable: true });
      else diff[key] = field;
    }
    return diff;
  });
}

export function parseSnapshot<T>(text: string): T {
  return JSON.parse(text, (_, value) => {
    if (!value || typeof value !== "object" || !("$card" in value)) return value;
    const { $card, ...card } = value;
    const entry = ($card === "guest" ? guests : recipes).get(String(card.id));
    if (!entry) throw new Error("That saved card is missing from the catalog.");
    const restored = { ...JSON.parse(entry.json), ...card };
    if ($card === "sweet") { delete restored.primary; delete restored.requirements; }
    return restored;
  }) as T;
}
