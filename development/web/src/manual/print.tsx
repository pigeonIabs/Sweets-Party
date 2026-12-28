import type { CSSProperties, ReactNode } from "react";
import { RECIPE_BY_ID } from "../game/data";

export const pageHeight = 1400;
export const widths = [949, 949, 965, 964] as const;
export type Page = 1 | 2 | 3 | 4;
export type Rect = readonly [x: number, y: number, width: number, height: number];

export const sections = {
  intro: 1, setup: 1, cards: 2, ingredients: 2, guests: 2, turn: 2, take: 2, helpers: 2,
  use: 3, share: 3, table: 3, refill: 3, pass: 3, finish: 3, end: 3,
  party: 4, friendship: 4, scoring: 4, example: 4, reminders: 4,
} as const satisfies Record<string, Page>;

export type Section = keyof typeof sections;

type CopyProps = {
  x: number;
  y: number;
  size?: number;
  gap?: number;
  center?: boolean;
  role?: "h1" | "h2" | "h3" | "h4" | "p" | "div";
  kind?: string;
  section?: Section;
  number?: number;
  angle?: number;
  // The proofing script checks the longest line against the available ink width.
  width?: number;
  children: ReactNode;
};

// Coordinates describe the center of the first line, measured from the top
// of the sheet. The same DOM reads in normal flow in the large-type edition.
export function Copy({
  x, y, size = 17, gap = 26.5, width, center, role: Tag = "p", kind = "",
  section, number, angle = 0, children,
}: CopyProps) {
  return (
    <Tag className={`book-ink ${kind}${center ? " centered" : ""}`}
      id={section && `book-${section}`} tabIndex={section ? -1 : undefined}
      data-measure={width}
      style={{ "--x": x, "--y": y, "--type": size, "--gap": gap,
        "--measure": width, "--angle": `${angle}deg` } as CSSProperties}>
      {number && <span className="book-ordinal">({number}) </span>}
      {children}
    </Tag>
  );
}

export function Heading({ x, y, section, color = "mint", children }: {
  x: number; y: number; section: Section; color?: "mint" | "pink" | "lilac"; children: ReactNode;
}) {
  return <Copy x={x + 3} y={y} role="h2" section={section} size={24} kind={`heading ${color}`}>{children}</Copy>;
}

// A space for reflow, a hand-chosen break at print size.
export function Break() {
  return <> <br /></>;
}

export function Ref({ to, children }: { to: Section; children: ReactNode }) {
  return <a className="book-ref" href={`#book-${to}`} data-section={to}>{children}</a>;
}

export function Nameplate({ id, x, y, size = 8, angle, width }: {
  id: number; x: number; y: number; size?: number; angle?: number; width: number;
}) {
  const recipe = RECIPE_BY_ID.get(String(id))!;
  return (
    <Copy x={x} y={y} size={size} gap={size} angle={angle} width={width} center kind="recipe-name">
      {recipe.name.replaceAll("'", "’")}
    </Copy>
  );
}

export function position([x, y, w, h]: Rect): CSSProperties {
  return { "--x": x, "--y": y, "--w": w, "--h": h } as CSSProperties;
}

// Large-type figures use the very same press sheet, with a clipping window.
// The plain-language alt text also describes the illustration in print mode.
export function Figure({ box: [x, y, w, h], alt, scale = 1, children }: {
  box: Rect; alt: string; scale?: number; children?: ReactNode;
}) {
  return (
    <div className="book-figure" role={alt ? "img" : undefined} aria-label={alt || undefined} aria-hidden={!alt}
      style={{ "--crop-x": x, "--crop-y": y, "--w": w, "--h": h,
        "--figure-scale": scale, aspectRatio: `${w}/${h}` } as CSSProperties}>
      {children}
    </div>
  );
}
