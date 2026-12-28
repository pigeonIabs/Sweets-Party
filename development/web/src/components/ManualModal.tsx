import { useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { Illustrations } from "../manual/Illustrations";
import { sections, widths, type Section } from "../manual/print";
import { pages, Sheet } from "../manual/Sheet";
import { useBookView } from "../manual/useBookView";
import "../manual/Reader.css";

export function ManualModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  return open ? <Reader onClose={onClose} /> : null;
}

function Reader({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const port = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState("");
  const [reload, setReload] = useState(0);

  useLayoutEffect(() => {
    const el = dialog.current!;
    el.showModal();
    port.current?.focus({ preventScroll: true });
    return () => el.close();
  }, []);

  const view = useBookView(port);
  const { page, reading, edition, scale, typeSize } = view;
  const chapter = pages[page - 1];
  const fitLabel = reading ? "Reset text size" : view.enlarged ? "Return to page"
    : view.canPan ? "Fit width" : view.atFit ? (view.fullSize ? "Actual size" : "Fit width") : "Fit page";
  const imageId = page + edition;

  function navigate(e: MouseEvent) {
    const ref = (e.target as Element).closest<HTMLAnchorElement>("a[data-section]");
    const section = ref?.dataset.section;
    if (section && Object.hasOwn(sections, section)) {
      e.preventDefault();
      view.jump(section as Section);
    }
  }

  function keyDown(e: KeyboardEvent) {
    // Keep the game's single-key shortcuts out of the dialog.
    e.stopPropagation();
    if (e.metaKey || e.ctrlKey) return;
    switch (e.key) {
      case "ArrowLeft":
      case "ArrowRight":
        if (view.canPan && !e.altKey) return;
        view.turn(page + (e.key === "ArrowLeft" ? -1 : 1));
        break;
      case "Backspace": if (view.canGoBack) view.back(); break;
      case "+": case "=": view.magnify(1.23); break;
      case "-": view.magnify(1 / 1.23); break;
      case "0": view.fit(); break;
      default: return;
    }
    e.preventDefault();
  }

  return (
    <dialog ref={dialog} className="book-reader" aria-label="Kirby’s Sweets Party instruction booklet"
      aria-modal="true" onKeyDown={keyDown} onCancel={e => { e.preventDefault(); onClose(); }}
      onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <header className="book-toolbar">
        {view.canGoBack && (
          <div className="book-tools book-history">
            <button type="button" className="book-return" aria-label="Back to previous position"
              title="Back to previous position (Backspace)" onClick={view.back}><Icon name="back" /></button>
          </div>
        )}
        <nav className="book-tabs" aria-label="Booklet pages">
          {pages.map(({ number, title, short }) =>
            <button key={number} type="button" data-sfx="card"
              aria-current={number === page ? "page" : undefined}
              aria-label={`Page ${number}. ${title}`} onClick={() => view.turn(number)}>
              <span className="book-tab-number">{number}</span>
              <span className="book-long">{title}</span><span className="book-short">{short}</span>
            </button>
          )}
        </nav>
        <div className="book-tools">
          <div className="book-language" role="group" aria-label="Booklet edition">
            <button type="button" aria-label="English" aria-pressed={edition === "en"} onClick={() => view.language("en")}>
              <span className="book-english">English</span><span className="book-en">EN</span>
            </button>
            <button type="button" lang="ja" aria-label="Japanese original" title="Japanese original"
              aria-pressed={edition === "ja"} onClick={() => view.language("ja")}>日本語</button>
            <button type="button" className="book-text-mode" aria-label="Large text"
              aria-pressed={reading} title="Large text" onClick={() => view.language(reading ? "en" : "text")}>
              <span className="book-type-icon">Aa</span><span className="book-text-caption"> Text</span>
            </button>
          </div>
          <div role="group" className="book-zoom" aria-label={reading ? "Text size" : "Page zoom"}>
            <button type="button" aria-label={reading ? "Smaller text" : "Zoom out"} title={reading ? "Smaller text" : "Zoom out (−)"}
              onClick={() => view.magnify(1 / 1.23)} disabled={!view.canShrink}><Icon name="minus" /></button>
            <button type="button" onClick={view.fit} title={fitLabel + " (0)"} aria-label={fitLabel}>
              <Icon name={reading ? "back" : view.canPan || view.atFit ? "width" : "page"} />
            </button>
            <button type="button" aria-label={reading ? "Larger text" : "Zoom in"} title={reading ? "Larger text" : "Zoom in (+)"}
              onClick={() => view.magnify(1.23)} disabled={!view.canGrow}><Icon name="plus" /></button>
          </div>
          <button type="button" className="book-close" aria-label="Close booklet" title="Close (Esc)"
            data-sfx="modal-close" onClick={onClose}><Icon name="close" /></button>
        </div>
      </header>

      <div className="book-port" ref={port} tabIndex={0} role="region" aria-label="Read the booklet"
        data-pan={view.canPan} data-reading={reading} onClick={navigate} {...view.gestures}>
        <div className="book-mat">
          <div className="book-leaf" key={page}
            style={{ width: reading ? "min(100%, 790px)" : widths[page - 1] * scale, fontSize: typeSize }}>
            <Sheet key={reload} page={page} edition={edition} onError={() => setFailed(imageId)}>
              {edition === "en" && <Illustrations page={page} onZoom={view.enlarge}
                enlarged={view.enlarged} onJump={view.jump} />}
            </Sheet>
          </div>
        </div>
        {(!view.atFit || reading) &&
          <nav className="book-footer" aria-label="Turn the page">
            {page > 1 && <button type="button" data-sfx="card" onClick={() => view.turn(page-1)}>
              <Icon name="left" /> {pages[page - 2].title}
            </button>}
            {page !== 4 && <button type="button" className="book-next" data-sfx="card" onClick={() => view.turn(page+1)}>
              {pages[page].title} <Icon name="right" />
            </button>}
          </nav>}
      </div>

      {failed === imageId &&
        <div className="book-failed" role="alert">
          This illustration couldn’t load.
          <button type="button" onClick={() => { setFailed(""); setReload(n => n+1); }}>Try again</button>
          <button type="button" onClick={() => view.language("text")}>Read the text</button>
        </div>}
      <span className="book-announcement" aria-live="polite" aria-atomic="true">
        Page {page} of 4. {chapter.title}. {edition === "ja" ? "Japanese" : "English"}.
        {reading ? `Text size ${typeSize}` : `Zoom ${Math.round(scale * 100)}%`}
      </span>
    </dialog>
  );
}

const paths = {
  back: "M9 5 3 11 9 17 M4 11h11a6 6 0 0 1 6 6v1",
  left: "m14.5 5-7 7 7 7",
  right: "m9 5 7 7-7 7",
  plus: "M4.5 12h15 M12 4.5v15",
  minus: "M4.5 12h15",
  page: "M7 3H3v4 M17 3h4v4 M3 17v4h4 M17 21h4v-4 M8.5 7h7v10h-7Z",
  width: "M2 4v16 M22 4v16 M6 12h12 M9 9l-3 3 3 3 M15 9l3 3-3 3",
  close: "M5 5l14 14 M19 5 5 19",
};

function Icon({ name }: { name: keyof typeof paths }) {
  return <svg viewBox="0 0 24 24" width="20" height="20" fill="none" aria-hidden="true"
    stroke="currentColor" strokeWidth={name === "close" ? 3 : 2.2} strokeLinejoin="round" strokeLinecap="round">
    <path d={paths[name]} />
  </svg>;
}
