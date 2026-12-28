import { characterTokenArt, playerBoardArtForSeat } from "../game/assets";
import { PIN_IDS, PIN_NAMES, isPinId, type PinId } from "../game/pins";
import type { Souvenir } from "../game/souvenirs";
import { useSouvenirs } from "./wardrobe";

export function Pin({ id }: { id: PinId }) {
  const index = PIN_IDS.indexOf(id);
  return <i className="souvenir-pin" aria-hidden="true" style={{
    backgroundPosition: (index % 8 * 100 / 7) + "% " + (Math.floor(index / 8) * 100 / 6) + "%",
  }} />;
}

export function WornPin({ id }: { id?: PinId | null }) {
  return isPinId(id) ? <i className="souvenir-worn" title={PIN_NAMES[id]}><Pin id={id} /></i> : null;
}

export function PrizeArt({ item }: { item: Souvenir }) {
  if (item.kind === "pin") return <Pin id={item.id} />;
  return <img alt="" draggable={false} src={item.kind === "board" ? playerBoardArtForSeat(0, item.id) : characterTokenArt(item.id)} />;
}

export function CaseButton({ className = "" }: { className?: string }) {
  const { show, fresh, gear } = useSouvenirs();
  return <button className={"room-ticket souvenir-open " + className} type="button" aria-haspopup="dialog"
    title={gear.pin ? "Collection · Wearing " + PIN_NAMES[gear.pin] : "Collection"}
    aria-label={fresh.length ? "Collection, " + fresh.length + " new" : "Collection"} onClick={() => show()} data-sfx="modal-open">
    <Pin id={gear.pin ?? "bloom"} /><span>Collection</span>
    {fresh.length > 0 && <b aria-hidden="true">{fresh.length}</b>}
  </button>;
}
