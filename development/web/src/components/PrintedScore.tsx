import type { CSSProperties } from "react";
import { canonicalRecipeId } from "../game/compat";
import type { CompletedRecipe } from "../game/types";

// Center, width and height (% of the printed face), and median ink color.
// These describe the WebP illustrations only, independent of board layout.
type Print = [x: number, y: number, width: number, height: number, ink: string];
const prints: Record<string, Print> = {
  1: [82.68, 41.85, 8.19, 20.00, "#2e201c"],
  2: [83.06, 42.21, 15.00, 20.59, "#301f1a"],
  3: [83.80, 42.01, 15.37, 21.19, "#2c1e19"],
  4: [83.24, 42.22, 15.54, 20.74, "#36241d"],
  5: [82.99, 42.59, 15.43, 21.11, "#35251d"],
  6: [83.52, 41.76, 16.67, 20.56, "#37271f"],
  7: [82.69, 42.66, 15.00, 20.26, "#31241d"],
  8: [83.49, 42.22, 14.63, 20.00, "#3b2720"],
  9: [82.78, 42.43, 14.44, 20.19, "#37251d"],
  10: [83.18, 42.87, 15.06, 20.19, "#32231b"],
  11: [82.87, 42.21, 15.37, 20.96, "#36251c"],
  12: [82.69, 42.50, 14.63, 19.81, "#322219"],
  13: [83.15, 42.41, 15.08, 20.74, "#30231b"],
  14: [82.22, 42.66, 15.19, 20.26, "#33221b"],
  15: [83.61, 41.94, 16.48, 20.19, "#2f2019"],
  16: [82.03, 42.41, 14.71, 19.63, "#33221a"],
  17: [82.41, 42.01, 15.19, 20.82, "#34251d"],
  18: [83.06, 42.29, 16.48, 20.26, "#31211a"],
  19: [83.49, 42.04, 15.66, 21.11, "#322621"],
  20: [83.43, 42.13, 14.63, 20.19, "#2b1f1c"],
  21: [83.49, 41.30, 16.60, 20.37, "#302320"],
  22: [83.02, 41.85, 15.30, 20.37, "#302320"],
  23: [83.70, 41.64, 15.56, 21.56, "#312520"],
  24: [83.30, 41.20, 16.70, 20.56, "#312520"],
  25: [84.06, 42.22, 16.79, 20.37, "#342620"],
  26: [82.34, 42.41, 8.41, 20.37, "#372a25"],
  27: [83.58, 41.94, 15.47, 20.56, "#2c221e"],
  28: [83.40, 42.22, 16.42, 20.00, "#30201a"],
  29: [83.52, 42.41, 14.71, 20.00, "#36261e"],
  30: [83.74, 42.04, 15.98, 20.74, "#32211a"],
  31: [83.62, 42.22, 16.57, 20.00, "#372721"],
  32: [83.68, 42.96, 15.38, 20.37, "#34231c"],
  33: [83.24, 41.57, 15.37, 20.93, "#34241c"],
  34: [82.59, 41.74, 15.19, 20.78, "#36251e"],
  35: [83.52, 42.22, 15.36, 20.37, "#30211a"],
  36: [83.52, 41.85, 16.57, 20.37, "#32211b"],
};

// The eight printed numerals have round terminals, heavier lower strokes
// and a closed 4. Keep the outlines sharp as the award grows.
const digits: Record<number, [width: number, height: number, path: string]> = {
  1: [44, 108, "M25 1 Q39 -3 39 8 V51 L44 99 Q45 108 31 108 Q16 108 17 99 L22 50 V23 L9 27 Q-3 27 1 15 Q4 11 25 1Z"],
  2: [81, 111, "M2 33 C5 -10 78 -12 79 31 C80 57 43 65 24 80 Q16 88 28 88 H75 C83 88 83 111 75 111 H10 Q0 111 0 94 C0 61 63 55 62 31 C62 10 26 8 19 33 Q17 40 8 39 Q1 39 2 33Z"],
  3: [83, 114, "M5 24 C13 -9 78 -9 78 27 Q78 41 65 48 C97 62 85 114 41 114 Q5 114 0 82 C-2 68 11 64 17 76 C27 96 65 90 65 72 Q65 56 35 56 C24 56 24 41 35 41 Q61 41 61 28 C61 12 31 10 21 26 C16 35 3 33 5 24Z"],
  4: [89, 110, "M49 6 Q54 -1 63 0 Q74 0 74 11 L76 67 Q76 71 81 71 Q89 71 89 82 Q89 94 78 94 V101 Q78 110 66 110 Q54 110 54 102 V94 H12 Q0 94 0 78 Q0 70 5 63Z M55 25 L25 66 Q22 70 28 70 L56 69 L58 27 Q58 21 55 25Z"],
  5: [82, 110, "M18 0 H70 C79 0 79 15 70 15 H27 Q24 15 23 19 L20 36 C52 23 82 39 82 70 C82 119 12 125 1 82 C-3 69 10 64 17 73 C31 92 65 86 65 64 C65 46 40 41 18 55 Q2 60 3 48 L7 12 Q8 0 18 0Z"],
  6: [81, 112, "M18 43 C45 23 81 38 81 73 Q81 112 42 112 Q0 112 0 56 Q0 0 44 0 Q66 0 77 18 C82 27 70 34 64 26 C49 6 20 14 18 43Z M18 68 C18 92 64 95 64 68 C64 43 18 44 18 68Z"],
  7: [79, 109, "M7 0 H67 Q79 0 79 13 C79 33 47 54 41 98 Q40 109 29 109 Q11 109 16 92 C25 57 48 44 60 20 Q63 15 56 15 L7 16 C-2 16 -2 0 7 0Z"],
  8: [85, 112, "M16 47 C-8 30 5 0 42 0 C79 0 92 30 67 47 Q85 57 85 76 Q85 112 42 112 Q0 112 0 76 Q0 57 16 47Z M20 28 C20 46 63 46 63 28 C63 10 20 10 20 28Z M17 71 C17 93 67 93 67 71 C67 50 17 50 17 71Z"],
};

export function PrintedScore({ recipe }: { recipe: CompletedRecipe }) {
  const [x, y, w, h, ink] = prints[canonicalRecipeId(recipe) ?? recipe.id] ?? [83, 42, 16, 20, "#32231c"];
  const digit = digits[recipe.points];
  if (!digit) return null;
  const [width, height, path] = digit;
  // Only the numeral overlaps the print at takeoff. Center the whole
  // expression, including the space reserved for the +, at the apex.
  const prefix = 80;
  const prefixWidth = w * prefix / width;
  return (
    <span className="recipe-finish__points" style={{
      "--score-x": `${x - 50 - prefixWidth / 2}%`,
      "--score-y": `${y - 50}%`,
    } as CSSProperties}>
      <svg width={`${w + prefixWidth}%`} height={`${h}%`} viewBox={`-${prefix} 0 ${width + prefix} ${height}`}
        preserveAspectRatio="none" fill={ink} strokeLinejoin="round" paintOrder="stroke">
        <path className="recipe-finish__plus" d="M-79 55 Q-79 45 -69 45 H-56 V32 Q-56 22 -46 22 Q-36 22 -36 32 V45 H-23 Q-13 45 -13 55 Q-13 65 -23 65 H-36 V78 Q-36 88 -46 88 Q-56 88 -56 78 V65 H-69 Q-79 65 -79 55Z" />
        <path fillRule="evenodd" d={path} />
      </svg>
    </span>
  );
}
