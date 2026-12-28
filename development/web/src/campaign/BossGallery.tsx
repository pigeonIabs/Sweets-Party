import { useLayoutEffect, useRef, useState, type KeyboardEventHandler, type Ref } from "react";
import { RUSH_ROUTE } from "../game/bossRush";
import { stageById } from "../game/stages";
import { VoidField } from "./VoidField";
import groveDay from "./art/grove-day.webp?no-inline";
import groveNight from "./art/grove-night.webp?no-inline";
import hallDay from "./art/summit-day.webp?no-inline";
import hallNight from "./art/summit-night.webp?no-inline";
import "./bossGallery.css";

const paintings = {
  keep: { day: groveDay, night: groveNight },
  peak: { day: hallDay, night: hallNight },
};
const pictures = (["day", "night"] as const).flatMap(time => RUSH_ROUTE.map(id => ({
  id, time, title: stageById(id)!.title,
})));
type Picture = typeof pictures[number];

function Artwork({ picture: { id, time } }: { picture: Picture }) {
  return id === "dark" ? <VoidField fighting still={time} />
    : <img src={paintings[id][time]} alt="" draggable={false} />;
}

function Viewer({ start, close }: { start: number; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const [index, select] = useState(start);
  const [zoom, setZoom] = useState(false);
  const picture = pictures[index];
  const title = picture.title + " · " + (picture.time === "day" ? "Day" : "Night");
  function step(by: number) {
    setZoom(false);
    select(i => (i + by + pictures.length) % pictures.length);
  }
  useLayoutEffect(() => {
    const sheet = dialog.current!;
    sheet.showModal();
    return () => sheet.close();
  }, []);
  useLayoutEffect(() => {
    const box = frame.current!;
    box.scrollLeft = (box.scrollWidth - box.clientWidth) / 2;
    box.scrollTop = (box.scrollHeight - box.clientHeight) / 2;
  }, [zoom, index]);
  return <dialog ref={dialog} className="art-viewer" aria-label={title}
    onCancel={event => { event.preventDefault(); event.stopPropagation(); close(); }}
    onKeyDown={event => {
      if (zoom || event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        event.preventDefault();
        step(event.key === "ArrowLeft" ? -1 : 1);
      }
    }}>
    <div className="art-frame" ref={frame} data-zoom={zoom} data-stage={picture.id}>
      <button type="button" aria-label={zoom ? "Fit picture" : "Zoom in"} onClick={() => setZoom(!zoom)}>
        <Artwork picture={picture} />
      </button>
    </div>
    <div className="art-controls">
      <button type="button" className="book-action" aria-label="Previous background" onClick={() => step(-1)}>‹</button>
      <span aria-live="polite">{title}</span>
      <button type="button" className="book-action" aria-label="Next background" onClick={() => step(1)}>›</button>
    </div>
    <div className="art-tools">
      <button type="button" className="collection-close" aria-label={zoom ? "Zoom out" : "Enlarge picture"}
        onClick={() => setZoom(!zoom)}>
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
          <circle cx="10" cy="10" r="7.5" />
          <path d="M16 16l6 6M7 10h6" />
          {!zoom && <path d="M10 7v6" />}
        </svg>
      </button>
      <button type="button" className="collection-close" aria-label="Close picture" onClick={close}>×</button>
    </div>
  </dialog>;
}

export function BossGallery({ grid, onKeyDown }: {
  grid: Ref<HTMLDivElement>; onKeyDown: KeyboardEventHandler<HTMLDivElement>;
}) {
  const [open, setOpen] = useState<number | null>(null);
  return <section className="collection-layout collection-tray boss-gallery" aria-label="Art Gallery">
    <h3>Boss backgrounds</h3>
    <div className="art-prints" ref={grid} onKeyDown={onKeyDown}>
      {pictures.map((picture, i) =>
        <button key={picture.id + picture.time} type="button" aria-haspopup="dialog" data-sfx="card"
          onClick={() => setOpen(i)}>
          <Artwork picture={picture} />
          <span>{picture.title}
            <small>{picture.time === "day" ? "Day" : "Night"}</small>
          </span>
        </button>)}
    </div>
    {open !== null && <Viewer start={open} close={() => setOpen(null)} />}
  </section>;
}
