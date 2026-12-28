import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { BorderBeam } from "border-beam";
import { recipeArt, type MedalTier } from "../game/assets";
import type { CompletedRecipe, GameSnapshot } from "../game/types";
import { PrintedScore } from "./PrintedScore";
import { recipePose } from "./recipePose";
import { useVisualMotion } from "./useVisualMotion";
import "./GameMoments.css";

type RecipeFinish = {
  key: string;
  art: string;
  recipe: CompletedRecipe;
  angle: number;
  bounds: DOMRect;
  grove?: ReturnType<typeof recipePose>["grove"];
};

// Measure the existing recipe elements. All placement continues to come from
// their saved calibration, including each individual card's ingredient targets.
export function RecipeFinishLayer(props: { game: GameSnapshot; roomCode: string }) {
  const { enabled } = useVisualMotion();
  const [finishes, setFinishes] = useState<RecipeFinish[]>([]);
  const previous = useRef<{ game: GameSnapshot; roomCode: string } | null>(null);
  const positions = useRef(new Map<string, ReturnType<typeof recipePose>>());
  const removalTimers = useRef(new Set<number>());

  useEffect(() => () => {
    removalTimers.current.forEach((timer) => window.clearTimeout(timer));
  }, []);

  useEffect(() => {
    if (enabled) return;
    setFinishes([]);
    removalTimers.current.forEach((timer) => window.clearTimeout(timer));
    removalTimers.current.clear();
  }, [enabled]);

  const measure = () => {
    const next = new Map<string, ReturnType<typeof recipePose>>();
    document.querySelectorAll<HTMLElement>("[data-recipe-instance-id]").forEach((element) => {
      const id = element.dataset.recipeInstanceId;
      const pose = recipePose(element);
      const bounds = pose.rect;
      if (id && bounds.width > 0 && bounds.height > 0 && bounds.right > 0 && bounds.bottom > 0
        && bounds.left < window.innerWidth && bounds.top < window.innerHeight
        && bounds.width > (next.get(id)?.rect.width ?? 0)) next.set(id, pose);
    });
    positions.current = next;
  };

  useEffect(() => {
    let raf = 0;
    const scheduleMeasure = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        measure();
      });
    };
    const onSwap = (event: AnimationEvent) => {
      if (event.animationName === "recipe-swap-travel" && event.target instanceof HTMLElement && event.target.classList.contains("recipe-slot-0")) scheduleMeasure();
    };
    const onFaceChange = (event: Event) => {
      if (event.target instanceof Element && event.target.matches(event.type === "load"
        ? "[data-crown=grove] .recipe-art-panel > img" : "[data-crown=grove] .recipe-sheet")) scheduleMeasure();
    };
    document.addEventListener("animationend", onSwap);
    document.addEventListener("transitionend", onFaceChange);
    document.addEventListener("load", onFaceChange, true);
    window.addEventListener("resize", scheduleMeasure);
    window.addEventListener("scroll", scheduleMeasure, true);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener("animationend", onSwap);
      document.removeEventListener("transitionend", onFaceChange);
      document.removeEventListener("load", onFaceChange, true);
      window.removeEventListener("resize", scheduleMeasure);
      window.removeEventListener("scroll", scheduleMeasure, true);
    };
  }, []);

  useLayoutEffect(() => {
    const before = previous.current;
    previous.current = { game: props.game, roomCode: props.roomCode };
    const arrivals: RecipeFinish[] = [];
    if (enabled && before?.roomCode === props.roomCode && before.game.initialSeed === props.game.initialSeed
      && before.game.gameMode === props.game.gameMode && before.game.phase === "making" && props.game.phase === "making") {
      for (const player of props.game.players) {
        const oldPlayer = before.game.players.find((entry) => entry.uid === player.uid);
        if (!oldPlayer) continue;
        const completedIds = new Set(oldPlayer.completedRecipes.map((recipe) => recipe.id));
        for (const recipe of player.completedRecipes) {
          if (completedIds.has(recipe.id)) continue;
          const oldRecipe = oldPlayer.activeRecipes.find((entry) => entry.id === recipe.id);
          if (!oldRecipe) continue;
          const pose = positions.current.get(oldRecipe.instanceId);
          if (!pose) continue;
          arrivals.push({ key: `${player.uid}-${oldRecipe.instanceId}`, art: recipeArt(recipe), recipe, bounds: pose.rect, angle: pose.angle, grove: pose.grove });
        }
      }
    }
    measure();
    if (!arrivals.length) return;
    setFinishes((current) => [...current, ...arrivals]);
    const timer = window.setTimeout(() => {
      const keys = new Set(arrivals.map((arrival) => arrival.key));
      setFinishes((current) => current.filter((entry) => !keys.has(entry.key)));
      removalTimers.current.delete(timer);
    }, 1200);
    removalTimers.current.add(timer);
  }, [enabled, props.game, props.roomCode]);

  if (!enabled || !finishes.length) return null;
  return createPortal(
    <div className="recipe-finish-layer" aria-hidden="true">
      {finishes.map((finish) => (
        <div className="recipe-finish" key={finish.key} style={{
          left: finish.bounds.left,
          top: finish.bounds.top,
          width: finish.bounds.width,
          height: finish.bounds.height,
          transform: `rotate(${finish.angle}rad)`,
          "--finish-star-size": `${Math.max(9, Math.min(16, finish.bounds.width * 0.07))}px`,
        } as CSSProperties}>
          {finish.grove?.host.isConnected
            ? createPortal(<img className="recipe-finish__art" src={finish.art} alt="" style={finish.grove.style} />, finish.grove.host)
            : <img className="recipe-finish__art" src={finish.art} alt="" />}
          <PrintedScore recipe={finish.recipe} />
          {[[-.56, -.32, -12], [.57, -.4, 15], [-.57, .31, -18], [.55, .34, 24], [0, -.67, 8]].map(([x, y, rotation], index) => (
            <svg className="recipe-finish__star" key={index} viewBox="0 0 24 24" style={{
              "--finish-x": `${x * finish.bounds.width}px`,
              "--finish-y": `${y * finish.bounds.height}px`,
              "--finish-rotation": `${rotation}deg`,
              "--finish-delay": `${index * 22}ms`,
            } as CSSProperties}>
              <path d="m12 1 2.7 7.3 7.8.4-6.1 4.9 2 7.6-6.4-4.3-6.4 4.3 2-7.6L1.5 8.7l7.8-.4Z" fill="currentColor" />
            </svg>
          ))}
        </div>
      ))}
    </div>, document.body,
  );
}

// A decorative sibling preserves the printed control's bounds, input events,
// and focus ring. The brief beam is limited to a newly available conversion.
export function ReadyCollectCue(props: { ready: boolean; style: CSSProperties }) {
  const { enabled, theme } = useVisualMotion();
  const wasReady = useRef(props.ready);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    const becameReady = props.ready && !wasReady.current;
    wasReady.current = props.ready;
    if (!enabled || !props.ready) setPlaying(false);
    if (!becameReady || !enabled) return;
    setPlaying(true);
    const timer = window.setTimeout(() => setPlaying(false), 2800);
    return () => window.clearTimeout(timer);
  }, [enabled, props.ready]);

  if (!playing || !enabled || !props.ready) return null;
  return (
    <BorderBeam
      aria-hidden="true"
      className="conversion-collect-cue"
      style={{ ...props.style, position: "absolute", zIndex: 6, pointerEvents: "none", borderRadius: 0 }}
      size="pulse-inner"
      colorVariant="sunset"
      theme={theme}
      strength={0.42}
      borderRadius={0}
      active
    >
      <span className="conversion-collect-cue__surface" />
    </BorderBeam>
  );
}

function MedalSpark() {
  return (
    <path
      className="medal-halo__spark"
      d="M0 -16 C2 -5 3 -3 12 0 C3 3 2 5 0 16 C-2 5 -3 3 -12 0 C-3 -3 -2 -5 0 -16Z"
      fill="var(--spark-core)" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round"
    />
  );
}

export function MedalHalo({ tier }: { tier: Exclude<MedalTier, "bronze"> }) {
  if (tier === "silver") {
    return (
      <svg className="medal-halo" viewBox="-100 -100 200 200" aria-hidden="true" focusable="false">
        <g transform="translate(-62 -45) scale(.74)"><MedalSpark /></g>
        <g transform="translate(70 29) scale(.56)"><MedalSpark /></g>
      </svg>
    );
  }
  const full = tier === "platinum";
  return (
    <svg className="medal-halo" viewBox="-100 -100 200 200" aria-hidden="true" focusable="false">
      {(full ? [0, 90, 180, 270] : [0, 180]).map((angle, i) => (
        <g key={angle} transform={`rotate(${angle + 32})`}>
          {/* The crescent tapers away from the light at its leading edge. */}
          <path d="M16 -76 A78 78 0 0 1 76 -18 Q61 -63 16 -76" fill="currentColor" />
          {full && <circle cx="28" cy="-83" r="1.9" fill="currentColor" />}
          {full && <circle cx="74" cy="-39" r="1.35" fill="currentColor" />}
          <g transform={`translate(0 -78) scale(${full && i % 2 === 0 ? 1 : 0.66})`}>
            <MedalSpark />
          </g>
        </g>
      ))}
    </svg>
  );
}

export function MedalGlint(props: { art: string; hoverKey: number }) {
  const { enabled } = useVisualMotion();
  const arrival = useRef(Date.now() + 3800);
  const previousHoverKey = useRef(props.hoverKey);
  const stopTimer = useRef<number | null>(null);
  const [pass, setPass] = useState(0);

  const play = useCallback(() => {
    if (stopTimer.current !== null) window.clearTimeout(stopTimer.current);
    setPass((current) => current + 1);
    stopTimer.current = window.setTimeout(() => {
      setPass(0);
      stopTimer.current = null;
    }, 1000);
  }, []);

  useEffect(() => () => {
    if (stopTimer.current !== null) window.clearTimeout(stopTimer.current);
  }, []);

  useEffect(() => {
    if (!enabled) {
      if (stopTimer.current !== null) window.clearTimeout(stopTimer.current);
      stopTimer.current = null;
      setPass(0);
      return;
    }
    if (Date.now() > arrival.current) return;
    const start = window.setTimeout(play, arrival.current - Date.now());
    return () => window.clearTimeout(start);
  }, [enabled, play]);

  useEffect(() => {
    const entered = previousHoverKey.current !== props.hoverKey;
    previousHoverKey.current = props.hoverKey;
    if (entered && enabled) play();
  }, [enabled, play, props.hoverKey]);

  if (!enabled || pass === 0) return null;
  return <span className="final-results__medal-glint" aria-hidden="true" style={{
    "--medal-glint-art": `url("${props.art}")`,
  } as CSSProperties}><span key={pass} /></span>;
}
