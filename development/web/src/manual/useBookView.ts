import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import type { MouseEvent, PointerEvent as ReactPointerEvent, RefObject } from "react";
import { pageHeight, sections, widths, type Page, type Rect, type Section } from "./print";
import type { Edition } from "./Sheet";

type Zoom = "width" | "page" | number;
type View = { page: Page; edition: Edition; zoom: Zoom; typeSize: number };
type Bookmark = { view: View; left: number; top: number };
type Anchor = { x: number; y: number; screenX: number; screenY: number };
type Target = Anchor | Section | "top" | { left: number; top: number };
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));
const initial: View = { page: 1, edition: "en", zoom: "width", typeSize: 19 };
const limit = 4;

function paper(el: HTMLElement) {
  return el.querySelector<HTMLElement>(".book-sheet")!;
}

// A point in page space and its desired position in the scroll port.
// Holding both avoids a jump when a zoom creates the first scrollbar.
function anchor(el: HTMLElement, clientX?: number, clientY?: number): Anchor {
  const frame = el.getBoundingClientRect();
  const sheet = paper(el).getBoundingClientRect();
  const x = clientX ?? frame.left + el.clientLeft + el.clientWidth / 2;
  const y = clientY ?? frame.top + el.clientTop + el.clientHeight / 2;
  return {
    x: clamp((x - sheet.left) / sheet.width, 0, 1),
    y: clamp((y - sheet.top) / sheet.height, 0, 1),
    screenX: x - frame.left,
    screenY: y - frame.top,
  };
}

function restore(el: HTMLElement, where: Target) {
  if (where === "top") {
    el.scrollTo(0, 0);
  } else if (typeof where === "string") {
    const heading = el.querySelector<HTMLElement>(`#book-${where}`);
    if (!heading) return;
    const dy = heading.getBoundingClientRect().top - el.getBoundingClientRect().top;
    el.scrollTo(0, el.scrollTop + dy - 34);
    heading.focus({ preventScroll: true });
    if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      heading.animate([{ backgroundColor: "#ffe99d" }, { backgroundColor: "transparent" }],
        { duration: 1050, easing: "ease-out" });
    }
  } else if ("left" in where) {
    el.scrollTo(where.left, where.top);
  } else {
    const box = el.getBoundingClientRect();
    const sheet = paper(el).getBoundingClientRect();
    el.scrollBy(sheet.left - box.left + sheet.width * where.x - where.screenX,
      sheet.top - box.top + sheet.height * where.y - where.screenY);
  }
}

export function useBookView(port: RefObject<HTMLDivElement | null>) {
  const [view, setView] = useState<View>(initial);
  const [space, setSpace] = useState({ w: 0, h: 0 });
  const [trail, setTrail] = useState<Bookmark[]>([]);
  const [detail, setDetail] = useState<{ from: Bookmark; area: Rect } | null>(null);
  const pending = useRef<Target | null>(null);
  const { page, edition, zoom, typeSize } = view;
  const reading = edition === "text";
  const width = widths[page - 1];
  const fullWidth = Math.min(1100, space.w || width) / width;
  const wholePage = Math.min(fullWidth, (space.h || pageHeight) / pageHeight);
  const scale = zoom === "width" ? fullWidth : zoom === "page" ? wholePage : clamp(zoom, wholePage, limit);
  const atFit = scale <= wholePage + .001;
  const fullSize = atFit && Math.abs(wholePage - fullWidth) < .001 && fullWidth < 1;
  const canPan = !reading && scale * width > space.w + 1;

  useLayoutEffect(() => {
    const el = port.current!;
    const measure = () => {
      const pad = parseFloat(getComputedStyle(el).getPropertyValue("--gutter-size")) || 0;
      const w = Math.max(1, el.clientWidth - 2 * pad);
      const h = Math.max(1, el.clientHeight - 2 * pad);
      setSpace(old => old.w === w && old.h === h ? old : { w, h });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [port]);

  useLayoutEffect(() => {
    if (!port.current || !pending.current) return;
    const target = pending.current;
    pending.current = null;
    restore(port.current, target);
  }, [port, view]);

  function bookmark(): Bookmark {
    return { view, top: port.current!.scrollTop, left: port.current!.scrollLeft };
  }

  function change(next: View, target: Target) {
    pending.current = target;
    setView({ ...next });
    setDetail(null);
  }

  function turn(n: number) {
    if (n < 1 || n > 4) return;
    setTrail([]);
    change({ ...view, page: n as Page, zoom: zoom === "page" ? "page" : "width" }, "top");
  }

  function jump(section: Section) {
    const previous = bookmark();
    setTrail(items => [...items.slice(-11), previous]);
    change({ ...view, page: sections[section], zoom: "width", edition: reading ? "text" : "en" }, section);
  }

  function back() {
    const previous = detail?.from ?? trail.at(-1);
    if (!previous) return;
    if (!detail) setTrail(items => items.slice(0, -1));
    change(previous.view, previous);
    port.current?.focus({ preventScroll: true });
  }

  function language(next: Edition) {
    if (edition === next) return;
    if (!reading && next !== "text") {
      // The scans have identical registration. No rescaling, scroll reset
      // or history change is needed to inspect the Japanese at this spot.
      setView({ ...view, edition: next });
      if (detail) setDetail({ ...detail, from: { ...detail.from, view: { ...detail.from.view, edition: next } } });
      return;
    }
    const el = port.current!;
    const point = anchor(el);
    change({ ...view, zoom: "width", edition: next },
      el.scrollTop < 4 ? "top" : { ...point, x: .5 });
  }

  function magnify(factor: number, point?: Anchor) {
    const next = reading ? { ...view, typeSize: clamp(typeSize + Math.sign(factor - 1) * 2, 15, 31) }
      : { ...view, zoom: clamp(scale * factor, wholePage, limit) };
    change(next, point ?? anchor(port.current!));
  }

  function fit() {
    if (reading) change({ ...view, typeSize: initial.typeSize }, anchor(port.current!));
    else if (detail) back();
    else if (fullSize) change({ ...view, zoom: 1 }, "top");
    else change({ ...view, zoom: atFit || canPan ? "width" : "page" }, "top");
  }

  function enlarge(area: Rect) {
    if (area === detail?.area) return back();
    const el = port.current!;
    const [x, y, w, h] = area;
    const next = Math.min(limit, Math.max(scale * 1.32, Math.min(space.w / (w + 18), space.h / (h + 18))));
    pending.current = {
      x: (x + w/2) / width, y: (y + h/2) / pageHeight,
      screenX: el.clientLeft + el.clientWidth/2, screenY: el.clientHeight/2,
    };
    setDetail({ from: detail?.from ?? bookmark(), area });
    setView({ ...view, zoom: next });
  }

  function onDoubleClick(event: MouseEvent) {
    if (reading || (event.target as Element).closest("a,button,.book-ink")) return;
    if (detail) return back();
    if (canPan) return fit();
    const el = port.current!;
    const focus = anchor(el, event.clientX, event.clientY);
    change({ ...view, zoom: Math.min(limit, Math.max(fullWidth, scale * 2)) },
      { ...focus, screenX: el.clientLeft + el.clientWidth / 2, screenY: el.clientHeight / 2 });
  }

  // Leave ordinary trackpad and finger scrolling to the browser. Pinching
  // zooms this one sheet, keeping the point between the fingers stationary.
  const wheel = useEffectEvent((e: WheelEvent) => {
    if (!(e.ctrlKey || e.metaKey) || reading) return;
    e.preventDefault();
    magnify(Math.exp(clamp(-e.deltaY, -105, 105) * .004), anchor(port.current!, e.clientX, e.clientY));
  });
  const getPinchScale = useEffectEvent(() => reading ? 0 : scale);
  const pinch = useEffectEvent((size: number, spot: Anchor) => {
    change({ ...view, zoom: clamp(size, wholePage, limit) }, spot);
  });
  useEffect(() => {
    const el = port.current!;
    let start: { span: number; scale: number; spot: Anchor } | null = null;
    const touch = (event: TouchEvent) => {
      if (event.touches.length !== 2 || !getPinchScale()) {
        start = null;
        return;
      }
      if (event.cancelable) event.preventDefault();
      const [a, b] = event.touches;
      const x = (a.clientX + b.clientX) / 2;
      const y = (a.clientY + b.clientY) / 2;
      const span = Math.max(1, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY));
      if (!start) start = { span, scale: getPinchScale(), spot: anchor(el, x, y) };
      const frame = el.getBoundingClientRect();
      pinch(start.scale * span / start.span, { ...start.spot, screenX: x - frame.left, screenY: y - frame.top });
    };
    el.addEventListener("wheel", wheel, { passive: false });
    el.addEventListener("touchstart", touch, { passive: false });
    el.addEventListener("touchmove", touch, { passive: false });
    el.addEventListener("touchend", touch);
    el.addEventListener("touchcancel", touch);
    return () => {
      el.removeEventListener("wheel", wheel);
      el.removeEventListener("touchstart", touch);
      el.removeEventListener("touchmove", touch);
      el.removeEventListener("touchend", touch);
      el.removeEventListener("touchcancel", touch);
    };
  }, [port]);

  // Begin mouse capture only after a real drag. Taps on diagrams and
  // links should still work, even at high magnification.
  const drag = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
  function onPointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    if (!canPan || e.pointerType !== "mouse" || e.button || e.shiftKey) return;
    const el = e.currentTarget;
    if (e.target === el) return;
    drag.current = { x: e.clientX, y: e.clientY, left: el.scrollLeft, top: el.scrollTop };
  }
  function onPointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    if (!drag.current || !(e.buttons & 1)) return;
    const el = e.currentTarget;
    const { x, y, left, top } = drag.current;
    if (!el.hasPointerCapture(e.pointerId)) {
      if (Math.hypot(e.clientX - x, e.clientY - y) < 5) return;
      el.setPointerCapture(e.pointerId);
      el.dataset.grabbing = "";
    }
    el.scrollTo(left + x - e.clientX, top + y - e.clientY);
  }
  function release(e: ReactPointerEvent<HTMLDivElement>) {
    drag.current = null;
    delete e.currentTarget.dataset.grabbing;
  }

  return {
    page, edition, reading, scale, typeSize, canPan, atFit, fullSize,
    canGoBack: Boolean(detail || trail.length), enlarged: detail?.area,
    canShrink: reading ? typeSize > 15 : !atFit, canGrow: reading ? typeSize < 31 : scale < limit,
    turn, jump, back, language, magnify, enlarge, fit,
    gestures: { onDoubleClick, onPointerDown, onPointerMove, onPointerUp: release,
      onLostPointerCapture: release, onPointerCancel: release },
  };
}
