import { useEffect, useLayoutEffect, useRef, useState, type SyntheticEvent } from "react";
import { recipeArt } from "../game/assets";
import { canonicalRecipeId } from "../game/compat";
import type { RecipeSlotGroup } from "../game/recipeSlots";
import type { RecipeCard, RecipeSlot } from "../game/types";

// Bounds of just the ink on the original WebPs, in native pixels. The ×
// stays in the scan. Ingredient targets are separate, user-calibrated data.
// A few narrower gaps need different kerning or a tighter zero.
type Numeral = [
  value: 1 | 2, x: number, y: number, width: number, height: number,
  ink: string, zeroShift?: number, zeroWidth?: number,
];
type Print = Partial<Record<RecipeSlot["type"], Numeral>>;
const prints: Record<string, Print> = {
   1: { sugar: [1, 202, 82, 16, 40, "#482c27"], herb: [1, 402, 81, 16, 41, "#432f2c"] },
   2: { herb: [1, 207, 85, 16, 40, "#482f2d"], berry: [1, 401, 85, 16, 40, "#4b2f2d"] },
   3: { sugar: [1, 154, 78, 16, 42, "#3f2b28"], berry: [1, 308, 79, 16, 41, "#422e25"], fruit: [2, 465, 79, 29, 41, "#402c28"] },
   4: { sugar: [2, 168, 82, 28, 41, "#52352d"], milk: [1, 316, 83, 16, 40, "#543230"], berry: [1, 463, 83, 16, 40, "#4f3029", -1] },
   5: { sugar: [1, 151, 85, 16, 41, "#45312b"], berry: [1, 303, 84, 16, 41, "#45302d"], fruit: [1, 467, 84, 16, 41, "#4c332b", -1, 25] },
   6: { sugar: [1, 151, 81, 16, 42, "#48332d"], milk: [1, 310, 80, 16, 42, "#4e322f"], berry: [1, 467, 79, 17, 42, "#4f332d"] },
   7: { sugar: [1, 147, 84, 16, 40, "#412c27"], milk: [1, 312, 83, 16, 41, "#402e2b"], butter: [1, 464, 83, 16, 41, "#41332f"] },
   8: { berry: [2, 166, 81, 29, 40, "#52322e"], egg: [1, 326, 81, 16, 41, "#52352a"], butter: [1, 463, 81, 16, 41, "#50342f"] },
   9: { herb: [1, 171, 82, 16, 40, "#57372b"], chocolate: [2, 315, 82, 28, 39, "#4f342b"], egg: [2, 459, 80, 29, 41, "#4d302a"] },
  10: { sugar: [1, 148, 86, 17, 41, "#493029"], herb: [2, 318, 85, 29, 40, "#47312d"], berry: [1, 466, 84, 17, 41, "#47312d", -1] },
  11: { chocolate: [2, 204, 84, 29, 40, "#4f3635"], butter: [1, 401, 83, 16, 40, "#4d3330"] },
  12: { milk: [2, 162, 85, 28, 40, "#4f332e"], egg: [2, 303, 84, 29, 41, "#4a312f"], butter: [1, 466, 84, 16, 41, "#4b332e", -1, 26] },
  13: { sugar: [1, 153, 86, 16, 41, "#4d332e"], herb: [1, 309, 85, 16, 41, "#492f2a"], berry: [2, 459, 84, 28, 41, "#452e2a"] },
  14: { chocolate: [2, 221, 83, 28, 41, "#4d3231"], milk: [1, 394, 83, 16, 41, "#4b322d"] },
  15: { berry: [1, 164, 82, 16, 41, "#482f2e"], fruit: [1, 312, 82, 17, 41, "#47312e"], egg: [1, 468, 82, 16, 40, "#472d28", -1] },
  16: { herb: [2, 172, 88, 27, 39, "#4c302d"], chocolate: [1, 316, 88, 16, 39, "#4c2f2d"], fruit: [1, 457, 87, 15, 39, "#4a322f", -1] },
  17: { chocolate: [1, 146, 82, 16, 41, "#4b322f"], berry: [1, 301, 82, 16, 40, "#51332d"], fruit: [1, 464, 81, 16, 40, "#4c302e", -1, 25] },
  18: { chocolate: [1, 154, 83, 16, 40, "#4d302a"], egg: [1, 294, 83, 16, 40, "#503129"], butter: [1, 465, 83, 16, 40, "#4d3430", -1] },
  19: { sugar: [1, 211, 83, 16, 40, "#4f312b"], egg: [2, 389, 82, 28, 40, "#4c302b"] },
  20: { sugar: [2, 154, 83, 29, 41, "#49312f"], herb: [1, 312, 83, 17, 41, "#452f2c"], milk: [2, 462, 81, 29, 41, "#482e29"] },
  21: { milk: [1, 154, 75, 16, 42, "#512f27"], fruit: [1, 304, 76, 16, 41, "#512f30"], egg: [1, 464, 77, 16, 41, "#4c2d29"] },
  22: { sugar: [1, 166, 79, 16, 41, "#4f332e"], chocolate: [1, 324, 79, 16, 41, "#4e3432"], milk: [1, 464, 79, 16, 41, "#51322c", -1] },
  23: { sugar: [1, 169, 79, 16, 41, "#492f2a"], chocolate: [1, 313, 79, 16, 40, "#452e29"], butter: [1, 469, 78, 16, 41, "#4a2f27"] },
  24: { milk: [1, 155, 76, 16, 41, "#51302a"], berry: [1, 317, 76, 16, 42, "#4d2e2b"], fruit: [2, 462, 76, 28, 41, "#51322d"] },
  25: { sugar: [1, 147, 83, 16, 41, "#51322a"], egg: [1, 309, 82, 16, 41, "#4f3328"], butter: [1, 462, 82, 16, 41, "#523230", -1] },
  26: { herb: [1, 206, 86, 16, 41, "#50312c"], berry: [1, 399, 86, 16, 40, "#543230"] },
  27: { milk: [1, 153, 83, 16, 40, "#472d26"], berry: [2, 309, 82, 28, 40, "#402b28"], egg: [1, 462, 81, 16, 41, "#452d29", -1, 26] },
  28: { herb: [1, 160, 86, 17, 40, "#49302d"], chocolate: [2, 294, 84, 29, 41, "#4a312e"], milk: [1, 461, 83, 16, 41, "#4b312b"] },
  29: { chocolate: [1, 167, 84, 17, 41, "#4c3431"], fruit: [2, 304, 83, 29, 41, "#4e3532"], butter: [2, 460, 81, 29, 41, "#4b3530"] },
  30: { sugar: [1, 170, 83, 17, 41, "#44312d"], herb: [2, 306, 82, 28, 40, "#47312d"], milk: [2, 457, 81, 29, 40, "#47332d"] },
  31: { chocolate: [1, 150, 85, 16, 40, "#52332b"], berry: [1, 317, 84, 16, 41, "#4d332f"], fruit: [1, 461, 84, 16, 41, "#4f3530", -1] },
  32: { herb: [1, 169, 86, 17, 40, "#4c322e"], milk: [1, 327, 85, 17, 40, "#49302c"], butter: [1, 465, 84, 16, 40, "#4d332d", -1, 26] },
  33: { herb: [1, 162, 81, 16, 41, "#4d342e"], chocolate: [1, 322, 80, 16, 41, "#513230", 2], butter: [1, 466, 79, 17, 41, "#4b342e"] },
  34: { herb: [2, 168, 79, 29, 41, "#4e3332"], berry: [1, 317, 80, 16, 41, "#513230"], fruit: [1, 462, 80, 16, 41, "#56332d"] },
  35: { berry: [1, 158, 82, 16, 41, "#472f2c"], egg: [1, 313, 82, 16, 41, "#49302e"], butter: [2, 459, 81, 28, 41, "#482e2a"] },
  36: { fruit: [1, 169, 81, 16, 40, "#4f332e"], egg: [2, 302, 81, 28, 40, "#503834"], butter: [1, 465, 81, 16, 40, "#4f3127", -1] },
};

function zeroLeft([value, x, , width, , , shift = 0, zeroWidth = 27]: Numeral) {
  return x + shift + (value === 2 ? (width - zeroWidth) / 2 : 0);
}

// The headers contain only ones and twos. Form a zero with the rounded
// shoulders of the 2 and the eight-pixel stem weight of the 1.
function printZero(ctx: CanvasRenderingContext2D, image: HTMLImageElement, mark: Numeral, one: Numeral) {
  const [value, , y, , height, ink, , zeroWidth = 27] = mark;
  ctx.save();
  ctx.translate(zeroLeft(mark), y);
  ctx.scale(zeroWidth / 27, height / 41);
  ctx.beginPath();
  ctx.moveTo(13.5, 0);
  ctx.bezierCurveTo(3.6, 0, 0, 7.4, 0, 20.6);
  ctx.bezierCurveTo(0, 34, 3.8, 41, 13.6, 41);
  ctx.bezierCurveTo(23.5, 41, 27, 33.7, 27, 20.3);
  ctx.bezierCurveTo(27, 7.1, 23.3, 0, 13.5, 0);
  ctx.moveTo(13.5, 7.3);
  ctx.bezierCurveTo(17.8, 7.3, 19.1, 11.2, 19.1, 20.5);
  ctx.bezierCurveTo(19.1, 29.7, 17.9, 33.5, 13.6, 33.5);
  ctx.bezierCurveTo(9.4, 33.5, 7.9, 29.7, 7.9, 20.6);
  ctx.bezierCurveTo(7.9, 11.4, 9.3, 7.3, 13.5, 7.3);
  ctx.fillStyle = ink;
  ctx.fill("evenodd");
  // Blend the grain from inside a solid printed stem into the local ink.
  const [, sx, sy, sw, sh] = value === 1 ? mark : one;
  ctx.save();
  ctx.clip("evenodd");
  ctx.globalAlpha = 0.65;
  ctx.drawImage(image, sx + sw - 6, sy + 4, 4, sh - 8, 0, 0, 27, 41);
  ctx.restore();
  ctx.strokeStyle = "#ac9c96";
  ctx.lineWidth = 0.7;
  ctx.stroke();
  ctx.restore();
}

function replaceDigit(ctx: CanvasRenderingContext2D, image: HTMLImageElement, mark: Numeral, one: Numeral, remaining: number) {
  const [value, x, y, width, height] = mark;
  ctx.fillStyle = "#fff";
  if (value === 1) {
    // Leave the spoon tip above the flag and the × beside the stem intact.
    ctx.fillRect(x + 4, y - 3, width - 1, height + 6);
    ctx.fillRect(x - 2, y + 2, 7, 14);
  } else {
    ctx.fillRect(x - 2, y - 3, width + 4, height + 6);
  }

  if (remaining === 0) {
    printZero(ctx, image, mark, one);
  } else {
    // Every card with a 2 has a real 1. Copy from the unmodified scan,
    // even if that other ingredient is already complete.
    const [, sx, sy, sw, sh] = one;
    ctx.drawImage(image, sx - 2, sy - 2, sw + 4, sh + 4, x - 3, y + height - sh - 2, sw + 4, sh + 4);
  }
}

// Clip a full-size copy of the print so that a small digit never has to
// round its own position or scale independently of the rest of the card.
function digitHopStyle(image: HTMLImageElement, mark: Numeral, remaining: number) {
  const [, x, y, , height, , , zeroWidth = 27] = mark;
  const left = remaining === 1 ? x - 1 : zeroLeft(mark);
  // Leave room for the widest scanned 1 and clip the corners clear of the spoon.
  const w = remaining === 1 ? 17 : zeroWidth;
  const radius = remaining === 1 ? 4 : 12;
  const right = image.naturalWidth - left - w;
  const bottom = image.naturalHeight - y - height;
  const px = (n: number) => n / image.naturalWidth * 100 + "%";
  const py = (n: number) => n / image.naturalHeight * 100 + "%";
  return {
    "--digit-face": `url("${image.currentSrc}")`,
    "--digit-crop": `inset(${py(y - 2)} ${px(right - 2)} ${py(bottom - 2)} ${px(left - 2)} round ${px(radius)})`,
    "--digit-base": `${px(left + w / 2)} ${py(y + height)}`,
  };
}

// Keep a single <img> on the board. Browsers downsample a visible canvas
// differently from the original image, especially on small opponent boards.
export function usePrintedRecipe(recipe: RecipeCard, groups?: readonly RecipeSlotGroup[]) {
  const src = recipeArt(recipe);
  const print = groups && (prints[recipe.id] ?? prints[canonicalRecipeId(recipe) ?? ""]);
  // Only changes to the printed quantities should trigger a new render.
  const changes = print && groups?.some(g => g.openSlots.length < g.slots.length)
    ? Object.entries(print).map(([type, [printed]]) => groups.find(g => g.type === type)?.openSlots.length ?? printed).join("")
    : "";
  const [imageData, setImageData] = useState<{ original: string; changes: string; blob: Blob } | null>(null);
  const [face, setFace] = useState<{ original: string; changes: string; url: string } | null>(null);

  useEffect(() => {
    if (!changes || !print) {
      setImageData(null);
      return;
    }
    const marks = Object.values(print);
    // Prefer the rightmost one to keep clear of the sugar spoon.
    const one = marks.filter(([n]) => n === 1).at(-1);
    if (!one) return;

    let cancelled = false;
    const image = new Image();
    image.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.drawImage(image, 0, 0);
      marks.forEach((mark, i) => {
        const remaining = Number(changes[i]);
        if (remaining < mark[0]) replaceDigit(ctx, image, mark, one, remaining);
      });
      canvas.toBlob(blob => {
        if (blob && !cancelled) setImageData({ original: src, changes, blob });
      }, "image/png");
    };
    image.src = src;
    return () => {
      cancelled = true;
      image.onload = null;
    };
  }, [src, print, changes]);

  // Keep the old face until the next is ready. Only allocate a URL after
  // React commits the blob, so a card removed mid-update cannot leak one.
  useLayoutEffect(() => {
    if (!imageData) {
      setFace(null);
      return;
    }
    const url = URL.createObjectURL(imageData.blob);
    setFace({ original: imageData.original, changes: imageData.changes, url });
    return () => URL.revokeObjectURL(url);
  }, [imageData]);

  const previous = useRef(changes);
  const [hops, setHops] = useState<ReturnType<typeof digitHopStyle>[]>([]);
  useLayoutEffect(() => {
    // A newly dealt card or restored position has no placement to animate.
    previous.current = changes;
  }, [recipe.instanceId, print]);
  useLayoutEffect(() => {
    if (!changes) previous.current = "";
    setHops(current => current.length ? [] : current);
  }, [changes, recipe.instanceId, print]);

  function onLoad({ currentTarget: image }: SyntheticEvent<HTMLImageElement>) {
    if (!print || !changes || face?.changes !== changes || image.currentSrc !== face.url) return;
    const before = previous.current;
    previous.current = changes;
    if (document.hidden || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const drops = Object.values(print).flatMap((mark, i) => {
      const remaining = Number(changes[i]);
      return remaining < Number(before[i] ?? mark[0]) ? [digitHopStyle(image, mark, remaining)] : [];
    });
    if (drops.length) setHops(drops);
  }
  return {
    src: changes && face?.original === src ? face.url : src,
    onLoad, hops, onHopEnd: () => setHops([]),
  };
}
