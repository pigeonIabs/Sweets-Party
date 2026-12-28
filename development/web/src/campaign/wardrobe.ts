import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { isBoardColor } from "../game/customization";
import { isPinId, type PinId } from "../game/pins";
import { SOLO_ACHIEVEMENTS, type SoloProgress } from "../game/soloExperience";
import { canWear, migratedPrizeKey, SOUVENIRS, souvenirByKey, wonPrizes, type Souvenir } from "../game/souvenirs";
import { TRAILS } from "../game/pinBook";
import { stageById } from "../game/stages";
import type { BoardColor } from "../game/types";

const KEY = "ksp-collection";
const PREVIOUS_KEY = "ksp-souvenir-case";
type Accessories = { pin: PinId | null; board?: BoardColor; seen: string[] };

function read(progress: SoloProgress): Accessories {
  try {
    const current = localStorage.getItem(KEY);
    const saved = JSON.parse(current ?? localStorage.getItem(PREVIOUS_KEY) ?? "{}");
    const seen = new Set<string>(Array.isArray(saved.seen) ? saved.seen.map(migratedPrizeKey) : []);
    const owned = wonPrizes(progress);
    if (!current) {
      // Don't announce an entire back catalogue on first opening an older
      // profile. Preserve unviewed, directly imported items from its case.
      for (const key of owned) {
        if (!saved.seen || !progress.carried.includes(key)) seen.add(key);
      }
    }
    return {
      board: isBoardColor(saved.board) && canWear(progress, "board", saved.board) ? saved.board : undefined,
      pin: isPinId(saved.pin) && canWear(progress, "pin", saved.pin) ? saved.pin : null,
      seen: owned.filter(key => seen.has(key)),
    };
  } catch { return { pin: null, seen: [] }; }
}

export function requirement(item: Souvenir) {
  const { source } = item;
  switch (source.kind) {
    case "stage":
    case "trail": return "Clear " + stageById(source.kind === "stage" ? source.id : TRAILS[source.id])!.title + ".";
    case "achievement": return SOLO_ACHIEVEMENTS.find(a => a.id === source.id)!.description;
    case "mural": return "Complete the achievement puzzle.";
    case "starter": return "Available from the start.";
  }
}

export function lockHint(kind: Souvenir["kind"], id: string) {
  const item = souvenirByKey(kind + "/" + id);
  return item ? requirement(item) : "";
}

export function useWardrobe(progress: SoloProgress) {
  const [gear, setGear] = useState(() => read(progress));
  const [stored, setStored] = useState(true);
  const [selected, select] = useState<Souvenir | null>(null);
  const last = useRef<string | null>(null);
  const fresh = useMemo(() => wonPrizes(progress).filter(key => !gear.seen.includes(key)), [progress, gear.seen]);

  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(gear));
      setStored(true);
    } catch { setStored(false); }
  }, [gear]);

  const remember = useCallback((update: Partial<Accessories>) => {
    setGear(previous => ({ ...previous, ...update }));
  }, []);
  const show = useCallback((key?: string) => {
    const choice = key ?? fresh[0] ?? last.current ?? (gear.pin ? "pin/" + gear.pin : "pin/bandana");
    const item = souvenirByKey(choice) ?? SOUVENIRS[0];
    if (fresh.includes(item.key)) setGear(previous => previous.seen.includes(item.key) ? previous
      : { ...previous, seen: [...previous.seen, item.key] });
    last.current = item.key;
    select(item);
  }, [fresh, gear.pin]);
  const close = useCallback(() => select(null), []);
  return useMemo(() => ({ gear, fresh, stored, remember, selected, show, close }), [gear, fresh, stored, remember, selected, show, close]);
}

export const Wardrobe = createContext<ReturnType<typeof useWardrobe> | null>(null);
export function useSouvenirs() {
  const wardrobe = useContext(Wardrobe);
  if (!wardrobe) throw new Error("The collection needs a player profile.");
  return wardrobe;
}
