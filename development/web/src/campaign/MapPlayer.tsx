import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { useGameSfx } from "../components/GameSfx";
import { inhaleTarget, MapWalk, type Action, type Shape } from "./walk";
import type { WorldId } from "../game/stages";
import { closeVoidEye, voidPainter } from "./voidPainter";
import type { Passage } from "../game/campaign";
import layouts from "./landscape.json";

export type MapControls = {
  visit: (door: number, enter?: () => void) => void;
  inhale: () => void;
};

type PlayerProps = {
  controls: RefObject<MapControls | null>;
  frame: { shape: Shape; style: { width: number; height: number; top: number; left: number } };
  world: WorldId;
  start: number;
  aim: number;
  saved: boolean;
  blocked: boolean;
  motion: boolean;
  night: boolean;
  exitOpen: boolean;
  onExit: () => void;
  passage?: Passage;
  onOpen: (passage: Passage) => void;
  onUpper: (upper: boolean) => void;
  onApproach: (door: number) => void;
  onEnter: (door: number) => void;
};

const bindings: Record<string, Action> = {
  ArrowLeft: "left", KeyA: "left", ArrowRight: "right", KeyD: "right",
  KeyZ: "jump", Space: "jump", KeyX: "inhale",
  ArrowDown: "down", KeyS: "down", ArrowUp: "door", KeyW: "door", Enter: "door",
};
const overlays = "dialog[open], [aria-modal=true], .settings-window";
const interactive = "button, a, [role=button]";
// Each 96 × 48 cell is anchored at (48,40) between the soles. Prefer whole
// device pixels so that both eyes retain the same width on scaled displays.
function spriteGrid(zoom: number) {
  const ratio = window.devicePixelRatio || 1;
  const pixel = Math.min(zoom * .7, Math.max(1, Math.round(zoom * ratio * .55)) / ratio);
  const snap = (value: number) => Math.round(value * ratio) / ratio;
  return {
    size: { width: 96 * pixel, height: 48 * pixel },
    transform: (x: number, y: number, face = 1) =>
      `translate3d(${snap(x * zoom - 48 * pixel)}px,${snap(y * zoom - 40 * pixel)}px,0) scaleX(${face})`,
  };
}

function stamp(element: HTMLElement, frame: number, transform: string) {
  element.style.transform = transform;
  element.style.backgroundPosition = (frame % 8) * 100/7 + "% " + (frame >> 3) * 100/7 + "%";
}

export function MapPlayer(props: PlayerProps) {
  const { frame, controls } = props;
  const { width, height } = layouts[frame.shape];
  const grid = spriteGrid(frame.style.width / width);
  const { play } = useGameSfx();
  const [actor] = useState<MapWalk>(() => new MapWalk(frame.shape, props.start, props.aim, props.saved, cue =>
    play(cue === "door" ? actor.trip?.door === 3 ? props.world === 3 ? "void-door" : "crown-link" : "stage-play" : `map-${cue}`,
      { volume: cue === "door" ? .7 : .58 }), props.world));
  const [initial] = useState(() => grid.transform(actor.x, actor.y, actor.face));
  const current = useRef({ ...props, grid });
  const hero = useRef<HTMLSpanElement>(null);
  const shutter = useRef<HTMLCanvasElement>(null);
  const shadow = useRef<HTMLSpanElement>(null);
  const effect = useRef<HTMLSpanElement>(null);
  const pad = useRef<HTMLDivElement>(null);
  const refresh = useRef<() => void>(null);

  useLayoutEffect(() => {
    current.current = { ...props, grid };
  });

  useLayoutEffect(() => {
    const toolbar = hero.current!.closest(".stage-select")!.querySelector<HTMLElement>(".stage-tools")!;
    const scale = frame.style.width / width;
    const margin = Math.max(10, 10 - Math.floor(frame.style.left / scale));
    const top = Math.ceil((toolbar.offsetTop + toolbar.offsetHeight + 6 - frame.style.top) / scale);
    const extraRight = Math.max(0, Math.round(frame.style.left / scale));
    actor.resize(frame.shape, margin, Math.min(88, Math.max(22, top + 22)), extraRight, props.exitOpen);
  }, [actor, frame, width, props.exitOpen]);

  useLayoutEffect(() => {
    refresh.current?.();
  }, [frame, props.blocked, props.motion, props.night, props.passage, props.exitOpen]);

  useLayoutEffect(() => {
    const body = hero.current!, shade = shadow.current!, fx = effect.current!, keys = pad.current!;
    const field = keys.closest<HTMLElement>(".stage-view")!;
    const canvas = field.querySelector<HTMLCanvasElement>(".void-eyes");
    const paint = canvas && voidPainter(canvas);
    let upstairs = false, blinkTimer = 0;
    let seeking: Passage | undefined;
    let pull: { item: Passage; elapsed: number } | undefined;
    const held = new Set<Action>();
    const sources = new Map<string, Action>();
    const buttons = Array.from(keys.querySelectorAll<HTMLButtonElement>("[data-walk]"));
    let arriving: (() => void) | undefined;
    let timer = 0, lastMs = 0, near = actor.near, departed = false;

    function drawEyes() {
      const { motion, night } = current.current;
      paint?.(actor.x, actor.y + actor.rise - 9, motion ? performance.now()/1000 : -1, night);
    }
    function drawVoid() {
      const { motion, onUpper, frame } = current.current;
      const camera = actor.camera;
      const height = camera / actor.rise;
      const scale = frame.style.width / actor.world.width;
      field.style.setProperty("--camera", Math.round(camera * scale) + "px");
      field.style.setProperty("--city-light", String(Math.min(1, Math.max(0, (.88-height)*4))));
      field.style.setProperty("--void-light", String(Math.min(1, height*6)));
      const high = height > .78;
      if (high !== upstairs) { upstairs = high; onUpper(high); }
      const progress = departed ? 1 : actor.doorProgress;
      const lid = shutter.current;
      if (lid) {
        lid.hidden = !(motion && actor.floor === 3 && progress > 0);
        if (!lid.hidden) closeVoidEye(lid, frame.style.left/scale + actor.x,
          frame.style.top/scale + actor.y + camera - 13, scale, progress, current.current.night);
      }
      if (camera > 0) drawEyes();
      if (camera > 0 && motion && !document.hidden) {
        if (!blinkTimer) blinkTimer = window.setInterval(() => {
          if (!timer && !document.hidden) drawEyes();
        }, 62);
      } else if (blinkTimer) {
        clearInterval(blinkTimer);
        blinkTimer = 0;
      }
    }

    function inReach(item: Passage) {
      const { x,y } = inhaleTarget(actor.world.shape,item);
      return actor.canInhale && Math.hypot(actor.x-x, actor.y-10-y) <= 58;
    }

    function beginPull(item: Passage) {
      releaseAll();
      seeking = undefined;
      const { x } = inhaleTarget(actor.world.shape,item);
      actor.face = Math.sign(x - actor.x) || 1;
      actor.vx = 0;
      actor.press("inhale");
      pull = { item, elapsed: 0 };
    }

    function inhale(assist: boolean) {
      if (pull || arriving || seeking || (!assist && !actor.canInhale)) return;
      const item = current.current.passage;
      if (!item) { actor.press("inhale"); return; }
      if (inReach(item)) beginPull(item);
      else if (assist) {
        releaseAll();
        seeking = item;
        const { door, approach } = inhaleTarget(actor.world.shape,item);
        actor.travel(door, false, !current.current.motion, approach);
      } else {
        actor.press("inhale");
        if (current.current.motion) field.querySelector(".map-obstacle")?.animate(
          [{ translate:"0" }, { translate:"-8%" }, { translate:"5%" }, { translate:"0" }],
          { duration:260, easing:"steps(4,end)" },
        );
      }
    }

    function pullItem() {
      if (!pull) return;
      const marker = field.querySelector<HTMLElement>(".map-obstacle");
      const { item, elapsed } = pull;
      const t = current.current.motion ? Math.min(1, elapsed / .36) : 1;
      if (marker) {
        const { x,y } = inhaleTarget(actor.world.shape,item);
        const zoom = current.current.frame.style.width / actor.world.width;
        const dx = actor.x + actor.face*7 - x;
        const dy = actor.y - 10 - y;
        marker.style.transform = `translate(${dx*zoom*t*t}px,${(dy*t*t-6*Math.sin(Math.PI*t))*zoom}px) scale(${1-t*t})`;
      }
      if (t === 1) {
        pull = undefined;
        play("stage-play", { volume: .55 });
        // Don't let the roof underneath the star steal the new selection.
        if (item === "dark") near = actor.near;
        current.current.onOpen(item);
      }
    }

    function draw() {
      if (canvas) drawVoid();
      if (pull) pullItem();
      const { motion, onApproach, grid } = current.current;
      const pose = actor.pose;
      body.hidden = departed;
      stamp(body, pose, grid.transform(actor.x, actor.y, actor.face));
      const rest = motion && actor.resting ? pose >= 40 ? "swim" : "idle" : "";
      if (body.dataset.rest !== rest) body.dataset.rest = rest;
      const ground = actor.groundBelow();
      const depth = ground - actor.y;
      shade.style.transform = `translate3d(${(Math.round(actor.x)-7)*100/14}%,${(ground-1)*100/3}%,0) scaleX(${Math.max(.42,1-depth/105)})`;
      shade.style.opacity = departed || ground === actor.world.water || pose >= 51 ? "0" : String(Math.max(.12,.32-depth/350));
      const specks = motion && actor.effect;
      fx.hidden = !specks;
      if (specks) stamp(fx, specks.first + Math.min(3,Math.floor(specks.age*20)), grid.transform(specks.x, specks.y));
      if (!seeking && !pull && near !== actor.near) {
        near = actor.near;
        onApproach(near);
      }
    }

    function schedule() {
      if (timer || document.hidden) return;
      lastMs = performance.now();
      timer = requestAnimationFrame(tick);
    }

    // Sleep completely at rest. Short substeps keep a frame drop from
    // sending the player through a platform.
    function tick(nowMs: number) {
      timer = 0;
      // Animation timestamps are milliseconds. Physics and pose timers use seconds.
      let dt = Math.min(64, Math.max(0, nowMs - lastMs)) / 1000;
      lastMs = Math.max(lastMs, nowMs);
      let entered = false;
      while (dt > 0) {
        const step = Math.min(dt, 1/120);
        if (pull) pull.elapsed += step;
        if (actor.step(step, held) >= 0) { entered = true; break; }
        dt -= step;
      }
      if (seeking && !actor.trip) {
        const item = seeking;
        seeking = undefined;
        if (current.current.passage === item) beginPull(item);
      } else if (!pull && actor.inhaling && held.has("inhale") && current.current.passage && inReach(current.current.passage)) {
        beginPull(current.current.passage);
      }
      // Do not pop back into the doorway while the table is being created.
      if (entered) departed = true;
      if (actor.checkExit(nowMs, held) && canPlay()) {
        releaseAll();
        play("stage-play", { volume: .6 });
        current.current.onExit();
        return;
      }
      draw();
      if (entered) {
        const start = arriving;
        arriving = undefined;
        start?.();
        return;
      }
      if ((held.size || actor.active || pull || seeking) && !timer) timer = requestAnimationFrame(tick);
    }

    function syncKeys() {
      held.clear();
      for (const action of sources.values()) held.add(action);
      // Reset immediately even when a release and a new press share a frame.
      actor.checkExit(performance.now(), held);
      for (const button of buttons) button.toggleAttribute("data-held", held.has(button.dataset.walk as Action));
    }
    function releaseAll() {
      sources.clear();
      syncKeys();
    }
    function release(id: string) {
      if (sources.delete(id)) { syncKeys(); schedule(); }
    }
    function canPlay() {
      return !current.current.blocked && !arriving && !document.hidden &&
        !field.closest("[data-ready=false]") && !document.querySelector(overlays);
    }
    function press(id: string, action: Action) {
      if (sources.has(id) || pull) return;
      seeking = undefined;
      if (action === "inhale" && current.current.passage) {
        sources.set(id, action);
        syncKeys();
        inhale(false);
        schedule();
        return;
      }
      // The Up key and the arrow on the touch pad double as a second jump
      // control away from a door. Enter always requires a nearby door.
      if (action === "door" && actor.near < 0 && id !== "Enter") action = "jump";
      if (action === "door") {
        if (actor.near >= 0) current.current.onEnter(actor.near);
        return;
      }
      if (!held.has(action)) actor.press(action);
      sources.set(id,action);
      syncKeys();
      schedule();
    }

    function keyDown(e: KeyboardEvent) {
      const action = bindings[e.code];
      if (e.repeat && sources.has(e.code)) { e.preventDefault(); return; }
      if (!action || e.defaultPrevented || e.metaKey || e.altKey || e.ctrlKey || !canPlay()) return;
      if (e.target instanceof Element) {
        if (e.target.closest("input, textarea, select, [contenteditable=true]")) return;
        if ((e.code === "Enter" || e.code === "Space") && e.target.closest(interactive)) return;
      }
      e.preventDefault();
      if (e.repeat) return;
      field.focus({ preventScroll:true });
      press(e.code, action);
    }
    function keyUp(e: KeyboardEvent) { release(e.code); }
    function pointerDown(e: PointerEvent) {
      const button = (e.target as Element).closest<HTMLButtonElement>("[data-walk]");
      if (!button || e.button !== 0 || !canPlay()) return;
      e.preventDefault();
      button.setPointerCapture(e.pointerId);
      field.focus({ preventScroll:true });
      press("p" + e.pointerId, button.dataset.walk as Action);
    }
    function slide(e: PointerEvent) {
      const id = "p" + e.pointerId;
      const from = sources.get(id);
      if (from !== "left" && from !== "right") return;
      const over = document.elementFromPoint(e.clientX,e.clientY)?.closest<HTMLElement>("[data-walk]");
      const to = over?.dataset.walk;
      if (from !== to && (to === "left" || to === "right")) {
        release(id);
        press(id,to);
      }
    }
    function pointerUp(e: PointerEvent) { release("p" + e.pointerId); }
    function virtualClick(e: MouseEvent) {
      const button = (e.target as Element).closest<HTMLButtonElement>("[data-walk]");
      if (e.detail || ("pointerType" in e && e.pointerType) || !button || !canPlay()) return;
      press("tap", button.dataset.walk as Action);
      release("tap");
    }
    function leave(e: Event) {
      if (e.target instanceof Node && !field.contains(e.target)) releaseAll();
    }
    function pause() {
      releaseAll();
      cancelAnimationFrame(timer);
      timer = 0;
    }
    function visibility() { if (document.hidden) pause(); else schedule(); }

    refresh.current = () => {
      if (current.current.blocked) releaseAll();
      else departed = false;
      draw();
    };
    controls.current = {
      inhale() {
        if (canPlay()) {
          field.focus({ preventScroll:true });
          inhale(true);
          schedule();
        }
      },
      visit(index, enter) {
        if (arriving) return;
        seeking = undefined;
        if (pull) {
          pull = undefined;
          const marker = field.querySelector<HTMLElement>(".map-obstacle");
          if (marker) marker.style.transform = "";
        }
        releaseAll();
        arriving = enter;
        actor.travel(index, !!enter, !current.current.motion);
        schedule();
      }
    };
    draw();
    keys.addEventListener("pointerdown",pointerDown);
    keys.addEventListener("pointermove",slide);
    keys.addEventListener("pointerup",pointerUp);
    keys.addEventListener("pointercancel",pointerUp);
    keys.addEventListener("lostpointercapture",pointerUp);
    keys.addEventListener("click",virtualClick);
    document.addEventListener("focusin",leave);
    document.addEventListener("pointerdown",leave,true);
    document.addEventListener("visibilitychange",visibility);
    window.addEventListener("blur",pause);
    window.addEventListener("focus",visibility);
    window.addEventListener("keydown",keyDown);
    window.addEventListener("keyup",keyUp);
    return () => {
      pause();
      clearInterval(blinkTimer);
      controls.current = refresh.current = null;
      keys.removeEventListener("pointerdown",pointerDown);
      keys.removeEventListener("pointermove",slide);
      keys.removeEventListener("pointerup",pointerUp);
      keys.removeEventListener("pointercancel",pointerUp);
      keys.removeEventListener("lostpointercapture",pointerUp);
      keys.removeEventListener("click",virtualClick);
      document.removeEventListener("focusin",leave);
      document.removeEventListener("pointerdown",leave,true);
      document.removeEventListener("visibilitychange",visibility);
      window.removeEventListener("blur",pause);
      window.removeEventListener("focus",visibility);
      window.removeEventListener("keydown",keyDown);
      window.removeEventListener("keyup",keyUp);
    };
  }, [actor, controls]);

  return <>
    {props.world === 3 && createPortal(
      <canvas ref={shutter} hidden aria-hidden="true" className="void-shutter" />, document.body)}
    <div className="map-motion" style={frame.style} aria-hidden="true">
      <span ref={shadow} className="map-shadow" style={{ width: 1400/width + "%", height: 300/height + "%" }} />
      <span ref={effect} className="map-sprite" style={grid.size} hidden />
      <span ref={hero} className="map-sprite" style={{...grid.size,transform:initial}} />
    </div>
    <div ref={pad} role="group" aria-label="Move Kirby" className="map-pad" inert={props.blocked}>
      <div>
        <button type="button" data-walk="left" title="Move left (Left or A)" aria-label="Move left"
          aria-keyshortcuts="ArrowLeft a"><i className="stage-arrow" /></button>
        <button type="button" data-walk="right" title="Move right (Right or D)" aria-label="Move right"
          aria-keyshortcuts="ArrowRight d"><i className="stage-arrow" /></button>
        <span>Move</span>
      </div>
      <div>
        <button type="button" data-walk="jump" title="Jump, hold to float (Space or Z)"
          aria-label="Jump, hold to float" aria-keyshortcuts="Space z"><kbd>Space</kbd><b>Jump<small>Hold to float</small></b></button>
        <span>Jump · Hold to float</span>
      </div>
      <div>
        <button type="button" data-walk="inhale" title="Inhale (X)" aria-keyshortcuts="x"
          aria-label="Inhale"><kbd>X</kbd><b>Inhale</b></button>
        <span>Inhale</span>
      </div>
      <div>
        <button type="button" data-walk="door" aria-label="Enter door" aria-keyshortcuts="ArrowUp w Enter"
          title="Enter a door (Up or Enter)"><i className="stage-arrow" /></button>
        <span>Enter</span>
      </div>
    </div>
  </>;
}
