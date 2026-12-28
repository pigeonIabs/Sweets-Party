import type { CSSProperties } from "react";
import { recipeArt } from "../game/assets";
import { canonicalRecipeId } from "../game/compat";
import type { CompletedRecipe } from "../game/types";
import "./FriendshipHeart.css";

// Measured on each scan at a reference height of 540. Each seam passes
// through the bright outline at the heart notch and bottom point. Its Y
// coordinate is their midpoint. Scale normalizes the printed card size.
type PrintEdges = [
  width: number, scale: number,
  leftTrim: number, leftY: number, rightTrim: number, rightY: number,
];
const printEdges: Record<string, PrintEdges> = {
  1: [537, 1.0068, 14.4, 454.2, 13.8, 453.9],
  2: [541, 0.9950, 12.7, 457.1, 17.0, 459.5],
  3: [542, 0.9897, 11.5, 456.2, 12.0, 459.2],
  4: [534, 1.0045, 11.5, 454.0, 15.7, 456.1],
  5: [538, 0.9952,  9.9, 460.3, 16.8, 458.0],
  6: [540, 0.9877,  9.6, 459.3, 14.9, 455.8],
  7: [542, 1.0006, 14.9, 455.8, 20.0, 455.8],
  8: [533, 1.0005,  8.5, 455.5, 13.5, 456.1],
  9: [545, 0.9965, 14.9, 458.4, 19.6, 456.9],
 10: [538, 0.9975, 14.4, 459.8, 15.2, 456.5],
 11: [541, 1.0007, 15.5, 457.2, 19.1, 454.3],
 12: [540, 1.0018, 13.3, 457.1, 19.9, 455.4],
 13: [537, 0.9989, 13.2, 457.3, 17.4, 455.8],
 14: [542, 0.9984, 13.5, 454.6, 21.0, 457.0],
 15: [540, 1.0020, 14.8, 455.8, 14.6, 454.5],
 16: [537, 1.0355, 22.5, 449.1, 23.1, 448.4],
 17: [542, 0.9997, 12.5, 455.8, 20.4, 454.5],
 18: [542, 1.0018, 13.5, 455.0, 17.5, 457.5],
 19: [530, 0.9994,  7.5, 456.3, 12.1, 456.2],
 20: [540, 0.9880, 11.2, 460.3, 13.5, 456.6],
 21: [536, 1.0011,  7.5, 450.3, 12.9, 454.8],
 22: [536, 1.0020,  9.5, 452.0, 14.5, 454.2],
 23: [542, 0.9898, 11.5, 457.2, 12.8, 456.0],
 24: [539, 0.9979,  6.5, 453.1, 14.7, 454.8],
 25: [530, 0.9977,  8.9, 457.7, 10.4, 456.4],
 26: [535, 1.0019, 11.1, 456.5, 16.0, 455.9],
 27: [530, 1.0046,  8.1, 454.9, 11.1, 453.1],
 28: [536, 1.0018, 13.5, 458.5, 16.4, 454.0],
 29: [537, 0.9949, 12.5, 461.0, 13.9, 455.6],
 30: [532, 1.0127, 13.3, 456.7, 15.5, 450.2],
 31: [531, 1.0037, 11.5, 454.3, 15.5, 454.5],
 32: [533, 0.9988, 13.8, 460.5, 12.3, 456.6],
 33: [540, 0.9999, 12.9, 456.3, 15.9, 451.8],
 34: [541, 1.0013,  9.5, 454.1, 19.6, 454.8],
 35: [534, 1.0086, 11.7, 453.6, 14.5, 452.9],
 36: [537, 1.0031, 12.5, 454.8, 15.9, 454.5],
};

const referenceHeight = 540;
const heartCenter = 456;

type SweetPrintProps = {
  recipe: Pick<CompletedRecipe, "id" | "name">;
  alt: string;
  matchLeft?: boolean;
  matchRight?: boolean;
};

export function SweetPrint({ recipe, alt, matchLeft, matchRight }: SweetPrintProps) {
  const src = recipeArt(recipe);
  const [width, scale, left, leftY, right, rightY] =
    printEdges[canonicalRecipeId(recipe) ?? recipe.id] ?? [540, 1, 0, heartCenter, 0, heartCenter];
  const start = matchLeft ? left : 0;
  const end = matchRight ? right : 0;
  const visible = width - start - end;

  // Register the whole print, including the pulsing corners, in one pass.
  // Only a card joining two neighbors needs a slight tilt between anchors.
  const joined = matchLeft || matchRight;
  const zoom = joined ? scale : 1;
  const anchor = matchLeft ? leftY : rightY;
  const slope = matchLeft && matchRight ? (leftY - rightY) / visible : 0;
  const offset = heartCenter - zoom * (anchor + slope * start);
  const stretch = width / visible;
  const translate = `translate(${-100 * start / visible}%, ${100 * offset / referenceHeight}%)`;
  const style = {
    aspectRatio: `${visible * zoom} / ${referenceHeight}`,
    "--print-transform": joined ? `${translate} matrix(${stretch}, ${slope * stretch}, 0, ${zoom}, 0, 0)` : "none",
    "--left-seam": `${100 * start / width}% ${100 * leftY / referenceHeight}%`,
    "--right-seam": `${100 * (width - end) / width}% ${100 * rightY / referenceHeight}%`,
  } as CSSProperties;

  return (
    <div className="sweet-print" style={style} data-left={matchLeft || undefined} data-right={matchRight || undefined}>
      <div className="sweet-print-art">
        <img src={src} alt={alt} draggable={false} />
        {/* During a beat, magnify just the printed corner of this same scan. */}
        {matchLeft && <img className="heart-print heart-print-left" src={src} alt="" draggable={false} />}
        {matchRight && <img className="heart-print heart-print-right" src={src} alt="" draggable={false} />}
      </div>
    </div>
  );
}
