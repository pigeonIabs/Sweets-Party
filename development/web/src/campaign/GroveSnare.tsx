import { useLayoutEffect, useMemo, useRef } from "react";
import { useVisualMotion } from "../components/useVisualMotion";
import type { GameSnapshot } from "../game/types";
import { drawSnare, SNARE_SIZE, WRAP_TIME } from "./groveClutch";

type Cue = { start?: number };
export type SnareGrip = { vine: number; pull: number; cue: Cue };

// The rules remove caught chips immediately. Retain their keyed images
// in the original holes for the pull, without adding them to the market.
// A restored game that already has a result has no pull to replay.
export function useSnareSlots(game: GameSnapshot) {
  const fight = game.campaign?.crown;
  const move = fight?.move;
  const active = fight?.arena === "grove" && move?.kind === "roots" &&
    !game.currentPlayerIndex && game.phase === "making";
  const key = active ? [game.initialSeed, fight.round, ...move.marks].join("/") : "";
  const resolved = Boolean(move?.result);
  // The three roots and the empty-slot recoil share one visible start.
  const cue = useMemo<Cue>(() => ({}), [key]);
  const seen = useRef<Cue | null>(null);
  useLayoutEffect(() => {
    if (!resolved) seen.current = active ? cue : null;
  }, [active, cue, resolved]);
  if (!active || (resolved && seen.current !== cue)) return;

  // marketGrid already reserves these places on the board. Use its
  // positions for the last visible frame as well as the live cue.
  const buried = fight.buried ?? [];
  const grips = new Map<string, SnareGrip>();
  const released: {id: string; vine: number}[] = [];
  move.marks.forEach((id, vine) => {
    const pull = buried.findIndex(chip => chip.id === id);
    if (!move.result || pull >= 0) grips.set(id, { vine, pull, cue });
    else if (!game.market.some(chip => chip.id === id)) released.push({ id, vine });
  });
  return { grips, released, cue, tokens: game.market.concat(buried) };
}

// When the player takes a marked piece its empty roots recoil in place.
export function SnaredChip({src, vine, pull, cue}: SnareGrip & {src?: string}) {
  const released = !src;
  const back = useRef<HTMLCanvasElement>(null);
  const front = useRef<HTMLCanvasElement>(null);
  const face = useRef<HTMLSpanElement>(null);
  const {theme, enabled} = useVisualMotion();
  const timing = useRef<{tug?: number}>({});
  useLayoutEffect(() => {
    const rear = back.current!.getContext("2d")!;
    const tips = front.current!.getContext("2d")!;
    const grip = face.current!;
    const root = grip.parentElement!;
    const clock = timing.current;
    if (pull < 0) clock.tug = undefined;
    else if (!enabled) clock.tug = -Infinity;
    else clock.tug ??= performance.now() + 75 * pull;
    let frame = 0, last = -100;
    function paint(now: number) {
      // The opening story covers an already mounted board. Wait for
      // its first visible frame, including when the entrance is skipped.
      if (cue.start === undefined && enabled && root.closest("[data-crown-entry]")) {
        frame = requestAnimationFrame(paint);
        return;
      }
      cue.start ??= now;
      // An immediate rescue retracts only the wood that has emerged so far.
      const elapsed = ((released ? clock.tug ?? now : now) - cue.start) / 1000;
      const age = enabled ? Math.min(WRAP_TIME, elapsed) : WRAP_TIME;
      const holding = age >= WRAP_TIME && pull < 0;
      const u = clock.tug === undefined ? 0 : Math.max(0, (now - clock.tug) / (released ? 400 : 780));
      if (u >= 1) {
        root.style.visibility = "hidden";
        return;
      }
      if (holding || now - last >= 15) {
        last = now;
        const pose = drawSnare(rear, tips, vine, age, u, theme === "dark", released);
        grip.style.clipPath = pose.clip;
        grip.style.setProperty("--grip-transform", pose.transform);
        root.style.visibility = "";
      }
      if (enabled && !holding) frame = requestAnimationFrame(paint);
    }
    paint(performance.now());
    return () => cancelAnimationFrame(frame);
  }, [enabled, theme, vine, pull, released, cue]);
  return (
    <span className="grove-snare" aria-hidden="true">
      <canvas width={SNARE_SIZE} height={SNARE_SIZE} ref={back} />
      <span className="grove-grasp" ref={face}>
        {src && <img src={src} alt="" />}
        <canvas width={SNARE_SIZE} height={SNARE_SIZE} ref={front} />
      </span>
    </span>
  );
}
