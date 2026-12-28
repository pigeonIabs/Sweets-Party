import type { CSSProperties, ReactNode } from "react";
import { Setup } from "./Setup";
import { Turns } from "./Turns";
import { Making } from "./Making";
import { Party } from "./Party";
import { Copy, pageHeight, widths, type Page } from "./print";
import first from "./art/print-1.en.avif";
import second from "./art/print-2.en.avif";
import third from "./art/print-3.en.avif";
import fourth from "./art/print-4.en.avif";
import firstJP from "./art/print-1.ja.avif";
import secondJP from "./art/print-2.ja.avif";
import thirdJP from "./art/print-3.ja.avif";
import fourthJP from "./art/print-4.ja.avif";
import "./Sheet.css";

export const pages = [
  { number: 1, title: "Getting Ready", short: "Setup", Text: Setup, en: first, ja: firstJP },
  { number: 2, title: "Cards & Turns", short: "Turns", Text: Turns, en: second, ja: secondJP },
  { number: 3, title: "Making Sweets", short: "Sweets", Text: Making, en: third, ja: thirdJP },
  { number: 4, title: "Party & Scoring", short: "Party", Text: Party, en: fourth, ja: fourthJP },
] as const;

export type Edition = "en" | "ja" | "text";

export function Sheet({ page, edition, children, onError }: {
  page: Page; edition: Edition; children?: ReactNode; onError?: () => void;
}) {
  const { Text, title, en, ja } = pages[page - 1];
  const width = widths[page - 1];
  const japanese = edition === "ja";
  const reflow = edition === "text";
  return (
    <article className={`book-sheet${reflow ? " reflow" : ""}`} aria-label={`Page ${page}. ${title}`}
      lang={japanese ? "ja" : "en"} data-page={page}
      style={{ "--page-width": width, "--plate": `url("${en}")`,
        aspectRatio: reflow ? undefined : `${width} / ${pageHeight}` } as CSSProperties}>
      {!reflow && <img className="book-print" key={japanese ? ja : en} width={width} height={pageHeight}
        src={japanese ? ja : en} draggable={false} onError={onError}
        alt={japanese ? `Japanese instruction booklet, page ${page}. ${title}.` : ""} />}
      {!japanese && (
        <>
          <Text />
          <Copy x={width - (page === 1 ? 35 : 20)} y={1375} size={17} center kind="folio print-only">P{page}</Copy>
        </>
      )}
      {!reflow && children}
    </article>
  );
}
