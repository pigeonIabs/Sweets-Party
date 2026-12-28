import { useEffect, useRef } from "react";
import type { ProfileFlame } from "../game/types";
import { FIRE_RESOLUTION, RimFireSimulation } from "./rimFireSimulation";

type SharedFlame = {
  sim: RimFireSimulation;
  offscreen: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  image: ImageData;
  targets: Set<CanvasRenderingContext2D>;
  visible: Set<CanvasRenderingContext2D>;
  raf: number;
  last: number;
};

const sharedFlames = new Map<ProfileFlame, SharedFlame>();

function readPalette(canvas: HTMLCanvasElement) {
  const style = getComputedStyle(canvas);
  return ["shadow", "body", "light", "core"].map(name => {
    const hex = style.getPropertyValue(`--soul-fire-${name}`).trim().replace("#", "");
    return [0, 2, 4].map(start => parseInt(hex.slice(start, start + 2), 16) || 0);
  });
}

function paintShared(entry: SharedFlame) {
  entry.sim.draw(entry.image.data);
  entry.ctx.putImageData(entry.image, 0, 0);
  for (const target of entry.visible) {
    target.clearRect(0, 0, FIRE_RESOLUTION, FIRE_RESOLUTION);
    target.drawImage(entry.offscreen, 0, 0);
  }
}

function getSharedFlame(flame: ProfileFlame, sampleCanvas: HTMLCanvasElement): SharedFlame {
  let entry = sharedFlames.get(flame);
  if (!entry) {
    const offscreen = document.createElement("canvas");
    offscreen.width = FIRE_RESOLUTION;
    offscreen.height = FIRE_RESOLUTION;
    const ctx = offscreen.getContext("2d", { alpha: true })!;
    const image = ctx.createImageData(FIRE_RESOLUTION, FIRE_RESOLUTION);
    const sim = new RimFireSimulation(flame);
    sim.setPalette(readPalette(sampleCanvas));
    entry = { sim, offscreen, ctx, image, targets: new Set(), visible: new Set(), raf: 0, last: 0 };
    sharedFlames.set(flame, entry);
  }
  return entry;
}

export function SoulMelterExAvatarFlames({ flame = "mythic" }: { flame?: ProfileFlame }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const context = canvas?.getContext("2d", { alpha: true });
    if (!canvas || !context) return;
    const entry = getSharedFlame(flame, canvas);
    entry.targets.add(context);
    entry.sim.setPalette(readPalette(canvas));

    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const tick = (now: number) => {
      entry.raf = 0;
      if (!entry.visible.size || document.hidden || motion.matches) return;
      if (now - entry.last >= 1000 / 30 - 1) {
        entry.sim.step(Math.min((now - entry.last) / 1000, 0.1));
        entry.last = now;
        paintShared(entry);
      }
      entry.raf = requestAnimationFrame(tick);
    };
    const sync = () => {
      if (entry.visible.size && !document.hidden && !motion.matches) {
        if (!entry.raf) {
          entry.last = performance.now();
          entry.raf = requestAnimationFrame(tick);
        }
      } else if (entry.raf) {
        cancelAnimationFrame(entry.raf);
        entry.raf = 0;
      }
    };

    const drawStatic = () => {
      entry.sim.setPalette(readPalette(canvas));
      entry.sim.draw(entry.image.data);
      entry.ctx.putImageData(entry.image, 0, 0);
      context.clearRect(0, 0, FIRE_RESOLUTION, FIRE_RESOLUTION);
      context.drawImage(entry.offscreen, 0, 0);
    };
    drawStatic();

    const visibility = new IntersectionObserver(entries => {
      if (entries[0]?.isIntersecting) entry.visible.add(context);
      else entry.visible.delete(context);
      sync();
    });
    const theme = new MutationObserver(() => {
      entry.sim.setPalette(readPalette(canvas));
      paintShared(entry);
    });
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    visibility.observe(canvas);
    motion.addEventListener("change", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      entry.targets.delete(context);
      entry.visible.delete(context);
      if (!entry.targets.size && entry.raf) {
        cancelAnimationFrame(entry.raf);
        entry.raf = 0;
      }
      visibility.disconnect();
      theme.disconnect();
      motion.removeEventListener("change", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [flame]);
  return <canvas ref={ref} width={FIRE_RESOLUTION} height={FIRE_RESOLUTION} aria-hidden="true" className={`soul-melter-ex-flames flame-style-${flame} soul-fire`} />;
}
