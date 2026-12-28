import { useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { loadPaint, texture } from "../campaign/crownArt";
import { deliveryTime, finishSoon, startDelivery, type DeliveryClock } from "../campaign/crownMotion";
import { deckTop, groveFrame, stumpPouch } from "../campaign/groveDeck";
import type { GroveScene } from "../campaign/groveScenery";
import { ingredientArt } from "../game/assets";
import { newDrops } from "../game/dropSupply";
import type { GameSnapshot } from "../game/types";
import { dropProgress, timing, type Piece, type Setting } from "./dropMotion";
import { paintSupply } from "./dropService";
import { recipePose } from "./recipePose";
import { useVisualMotion } from "./useVisualMotion";
import "./DropPouch.css";

type Arrival = { id: string; node: HTMLElement };
type Pickup = { arrivals: Arrival[]; clock?: DeliveryClock; lane?: number };

function target(id: string) {
  const selector = '[data-drop-id~="' + CSS.escape(id) + '"]';
  // Extended sweets count down requirements instead of showing loose chips.
  return document.querySelector<HTMLElement>(".adaptive-table img" + selector)
    ?? document.querySelector<HTMLElement>(".adaptive-table .c3" + selector);
}

function position(node: HTMLElement): Piece {
  const {rect, angle} = recipePose(node);
  return {x: rect.left + rect.width / 2, y: rect.top + rect.height / 2, size: Math.min(rect.width,rect.height), angle};
}

function reveal({node}: Arrival) {
  if (node.dataset.dropFlying !== undefined) delete node.dataset.dropFlying;
}

function conceal({node}: Arrival) {
  if (node.tagName === "IMG" && node.dataset.dropFlying === undefined) node.dataset.dropFlying = "";
}

// Only the small resting canvas exists at full resolution between handoffs.
// It rides on the measured deck, or on the same actor pixels as the stump.
export function DropPouch({game, setting, scene = "clearing"}: {
  game: GameSnapshot; setting: Setting; scene?: GroveScene;
}) {
  const source = useRef<HTMLSpanElement>(null);
  const layer = useRef<HTMLCanvasElement>(null);
  const queue = useRef<Pickup[]>([]);
  const previous = useRef(game);
  const {enabled, theme} = useVisualMotion();
  const night = theme === "dark";
  const grove = setting === "grove";
  const size = grove ? 62 : setting === "summit" ? 112 : 320;
  const resolution = Math.round(size * 1.56);

  useLayoutEffect(() => {
    const bag = source.current!;
    const canvas = bag.querySelector("canvas")!;
    const c = canvas.getContext("2d");
    if (!c) return;
    const art = texture(ingredientArt("wild"));
    const hud = bag.parentElement!;
    const actors = grove ? hud.querySelector<HTMLCanvasElement>(".crown-actors") : null;
    const still = () => {
      if (!canvas.isConnected) return;
      let angle = setting === "void" ? -.18 : 0;
      if (actors) {
        const frame = groveFrame(actors);
        const box = hud.getBoundingClientRect();
        const prop = stumpPouch(frame.span, scene);
        const width = prop.size * frame.sx;
        bag.style.width = width + "px";
        bag.style.left = (frame.left - box.left + prop.x * frame.sx - width / 2) + "px";
        bag.style.top = (frame.top - box.top + prop.y * frame.sy - width * .94) + "px";
        angle = prop.angle;
      }
      c.clearRect(0,0,resolution,resolution);
      paintSupply(c, { x: resolution / 2, y: resolution / 2 + size * .44, size, angle },
        {setting, night, art});
    };
    still();
    const resize = actors && new ResizeObserver(still);
    if (actors) resize?.observe(actors);
    actors?.addEventListener("crown-resize", still);
    let active = true;
    const ready = () => { if (active) still(); };
    if (setting === "summit") void loadPaint(undefined, night).then(ready);
    return () => {
      active = false;
      resize?.disconnect();
      actors?.removeEventListener("crown-resize", still);
    };
  }, [setting, grove, scene, night, size, resolution]);

  useLayoutEffect(() => {
    const before = previous.current;
    previous.current = game;
    const bag = source.current!;
    const canvas = layer.current!;
    const jobs = queue.current;
    const c = canvas.getContext("2d");
    const actors = grove ? bag.parentElement!.querySelector<HTMLCanvasElement>(".crown-actors") : null;
    const release = () => {
      for (const job of jobs) job.arrivals.forEach(reveal);
      jobs.length = 0;
      delete bag.dataset.inTransit;
      if (!canvas.hidden) {
        canvas.hidden = true;
        canvas.width = canvas.height = 1;
        delete canvas.dataset.delivering;
      }
    };
    if (!enabled || !c || (grove && !actors) || before.initialSeed !== game.initialSeed) {
      release();
      return;
    }

    // Follow a chip from a hand to storage or a recipe even mid-flight.
    // Retire it if it was spent, raided off the table or returned already.
    for (const job of jobs) {
      job.arrivals = job.arrivals.filter(arrival => {
        const dest = target(arrival.id);
        if (!dest) return false;
        arrival.node = dest;
        return true;
      });
    }
    while (jobs.length && !jobs[0].arrivals.length) jobs.shift();
    if (jobs.length > 1 && !jobs[1].arrivals.length) jobs.pop();

    const arrivals = newDrops(before, game).flatMap(id => {
      const node = target(id);
      return node ? [{id, node}] : [];
    });
    if (arrivals.length) {
      if (setting === "summit") {
        const box = bag.getBoundingClientRect();
        const distance = (a: Arrival) => Math.abs(position(a.node).x - box.left - box.width / 2);
        arrivals.sort((a,b) => distance(b) - distance(a));
      }
      // Rapid AI actions share a single waiting pickup. Finish the active
      // throw quickly so the courier never trails behind several turns.
      if (jobs[0]?.clock) finishSoon(jobs[0].clock, performance.now());
      if (jobs.length > 1) jobs[1].arrivals.push(...arrivals);
      else jobs.push({arrivals});
    }
    if (!jobs.length) {
      release();
      return;
    }
    const art = texture(ingredientArt("wild"));
    let raf = 0;
    jobs[1]?.arrivals.forEach(conceal);
    const draw = (now: number) => {
      const job = jobs[0];
      const elapsed = Math.max(0, deliveryTime(job.clock ??= startDelivery(now, actors), now));
      const {duration,spacing,start,rest} = timing[setting];
      const end = Math.max(rest, start + duration + (job.arrivals.length - 1) * spacing + .24);
      if (elapsed >= end) {
        job.arrivals.forEach(reveal);
        jobs.shift();
        if (!jobs.length) return release();
        return draw(now);
      }
      const box = bag.getBoundingClientRect();
      const frame = actors ? groveFrame(actors) : null;
      const {sx,sy,left,top} = frame ?? {sx:1,sy:1,left:0,top:0};
      if (!box.width || !box.height || !sx || !sy) {
        return release();
      }
      const dpr = grove ? 1 : Math.min(devicePixelRatio, 2);
      const w = Math.round(innerWidth * dpr), h = Math.round(innerHeight * dpr);
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      c.resetTransform();
      c.clearRect(0,0,w,h);
      c.setTransform(sx*dpr,0,0,sy*dpr,left*dpr,top*dpr);
      const home = frame ? stumpPouch(frame.span,scene) : {
        x: box.left + box.width / 2, y: box.top + box.height * .94,
        size: box.width, angle: setting === "void" ? -.18 : 0,
      };
      const goals = job.arrivals.map(arrival => {
        const {x,y,size,angle} = position(arrival.node);
        return {x:(x-left)/sx, y:(y-top)/sy, size:size/sx, angle};
      });
      job.arrivals.forEach((arrival, i) => {
        if (dropProgress(setting, elapsed, i) >= 1) reveal(arrival);
        else conceal(arrival);
      });
      // The chip follows a moving target. The server keeps the same run
      // back to his cart even if that chip is immediately placed or stolen.
      if (setting === "summit") job.lane ??= goals[0].x / innerWidth;
      const laneX = job.lane === undefined ? undefined : job.lane * innerWidth;
      if (canvas.hidden) {
        bag.dataset.inTransit = "";
        canvas.hidden = false;
      }
      if (canvas.dataset.delivering !== String(goals.length)) canvas.dataset.delivering = String(goals.length);
      paintSupply(c,home,{setting,night,art,laneX},elapsed,goals,
        frame ? deckTop(frame.span,scene,0).ground : undefined);
      raf = requestAnimationFrame(draw);
    };
    draw(performance.now());
    return () => {
      cancelAnimationFrame(raf);
      for (const job of jobs) job.arrivals.forEach(reveal);
    };
  }, [game, enabled, grove, setting, scene, night]);

  return <>
    <span ref={source} className="drop-pouch"
      data-setting={setting} role="img" aria-label="Universal Drop pouch">
      <canvas width={resolution} height={resolution} />
    </span>
    {createPortal(<canvas ref={layer} hidden width={1} height={1} className="drop-handoff" aria-hidden="true" />, document.body)}
  </>;
}
