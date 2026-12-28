import { useState } from "react";
import { INGREDIENTS } from "../game/data";
import { pantry } from "./Turns";
import { position, type Page, type Rect, type Section } from "./print";

type Detail = { area: Rect; label: string } & (
  | { jump: Section }
  | { enlarge: true }
  | { show: Rect[]; heart?: true }
);

// The anchors are all in printed page space. Nothing is drawn over the
// illustrations until the reader points to one or focuses it.
const details: Record<Page, Detail[]> = {
  1: [
    { area: [766, 218, 123, 163], label: "Kirby with his whisk", enlarge: true },
    { area: [339, 522, 135, 65], label: "See the ingredients", jump: "ingredients" },
    { area: [411, 529, 511, 512], label: "the four-player setup", enlarge: true },
    { area: [730, 1055, 184, 74], label: "Inviting guests", jump: "party" },
    { area: [708, 1216, 142, 139], label: "Meet the helpers", jump: "helpers" },
  ],
  2: [
    { area: [30, 112, 249, 194], label: "the Twinkle Peach Cookie card", enlarge: true },
    ...pantry.map(({ id, chip: [x, y] }, i): Detail => ({
      area: [x-34, y-34, 68, 68],
      label: `Find ${id === "wild" ? "Universal Drop" : INGREDIENTS[id].label} in Today’s Ingredients`,
      show: [[373, 359 + 23.1 * i, i < 6 ? 562 : 482, 21]],
    })),
    { area: [304, 615, 172, 121], label: "Guest scoring", jump: "scoring" },
  ],
  3: [
    { area: [527, 74, 169, 129], label: "the Whispy Herb example", enlarge: true },
    { area: [732, 177, 72, 74], label: "Giving the red-circled Mixed Fruits earns 3 points",
      show: [[730, 136, 76, 24], [756, 261, 33, 33]] },
    { area: [835, 177, 72, 74], label: "Giving Rich Butter for this sweet earns 2 points",
      show: [[833, 136, 76, 24], [848, 261, 33, 33]] },
    { area: [616, 428, 313, 100], label: "the three Table spaces and the Universal Drop exchange", enlarge: true },
    { area: [847, 536, 69, 69], label: "What’s a Universal Drop?", jump: "ingredients" },
    { area: [779, 951, 147, 225], label: "the finished Marshmallow Hot Chocolate", enlarge: true },
  ],
  4: [
    { area: [613, 175, 327, 116], label: "the faceup Guest Cards and the deck", enlarge: true },
    { area: [27, 546, 235, 74], label: "both friendship icons", enlarge: true },
    { area: [441, 558, 71, 75], label: "Two Bronto Burts make a heart", show: [], heart: true },
    { area: [631, 556, 76, 76], label: "Waddle Dee and Cappy don’t match", show: [[636, 564, 67, 67]] },
    { area: [755, 748, 87, 122], label: "Lololo & Lalala need both colors", show: [[26, 761, 708, 54]] },
    { area: [851, 748, 87, 122], label: "Key Dee scores both colors separately", show: [[26, 816, 696, 23]] },
    { area: [125, 855, 77, 107], label: "Magolor. No blue sweets, so no points.", show: [[530, 901, 329, 24]] },
    { area: [203, 855, 77, 107], label: "Waddle Doo. The yellow sweet earns 2 points.",
      show: [[530, 928, 329, 24], [368, 977, 143, 142]] },
    { area: [281, 855, 77, 107], label: "Blade Knight. The brown sweet earns 2 points.",
      show: [[530, 955, 329, 24], [224, 977, 143, 142]] },
    { area: [401, 855, 77, 107], label: "Key Dee. 1 point each for yellow and brown.",
      show: [[530, 1010, 329, 51], [224, 977, 143, 142], [368, 977, 143, 142]] },
    { area: [332, 1056, 71, 72], label: "Here, the matching Bouncy icons let you invite Key Dee as an extra guest.",
      show: [[401, 855, 77, 107], [530, 983, 407, 24]], heart: true },
  ],
};

export function Illustrations({ page, onJump, onZoom, enlarged }: {
  page: Page; onJump: (section: Section) => void; onZoom: (area: Rect) => void; enlarged?: Rect;
}) {
  const [selected, select] = useState<Detail | null>(null);
  return (
    <div className="book-illustrations" role="group" aria-label="Explore the pictures">
      {details[page].map(detail => {
        const [x, y] = detail.area;
        const zoom = "enlarge" in detail;
        const isLarge = detail.area === enlarged;
        const name = zoom ? (isLarge ? "Return to the page" : `Enlarge ${detail.label}`) : detail.label;
        return (
          <button key={detail.label} type="button"
            className={`book-detail${zoom ? isLarge ? " shrink" : " enlarge" : ""}`}
            style={position(detail.area)} title={name} aria-label={name}
            aria-pressed={"show" in detail ? selected === detail : undefined}
            onPointerEnter={e => { if (e.pointerType === "mouse" && selected !== detail) select(null); }}
            onBlur={() => select(null)}
            onClick={() => {
              if (zoom) onZoom(detail.area);
              else if ("jump" in detail) onJump(detail.jump);
              else select(selected === detail ? null : detail);
            }}>
            {"show" in detail && detail.show.map(([left, top, w, h], i) =>
              <span key={i} className="book-trace" style={position([left-x, top-y, w, h])} />)}
            {"heart" in detail && <svg viewBox="0 0 72 66" className="book-heart" aria-hidden="true">
              <path d="M36 60 C26 50 4 39 4 22 C4 4 26 -2 36 14 C46 -2 68 4 68 22 C68 39 46 50 36 60Z" />
            </svg>}
          </button>
        );
      })}
    </div>
  );
}
