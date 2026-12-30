import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useGameSfx } from "../components/GameSfx";
import { entryHp, groveHealth, RUSH_HP, RUSH_MAGOLOR_HP, summitHealth, VOID_HP } from "../game/battleHealth";
import { RUSH_ROUTE, rushStatus, type RushSlot } from "../game/bossRush";
import { stageById } from "../game/stages";
import { available, type StageProgress } from "../game/campaign";
import { CrownCanvas, type Frame } from "./CrownCanvas";
import { backdrop, calmFace, flare, ghost, glow, king, knight, loop, pixel, shadow, shatter, step } from "./crownArt";
import { groveActor, rootLine } from "./groveFloor";
import { Pin } from "./Prizes";
import "./rush.css";

const bosses = ["Whispy Woods", "Dedede & Meta Knight", "Magolor"];
const HANDOFF = 4200;

function fightSummary(run: ReturnType<typeof rushStatus>) {
  const [first, second] = run.rivals;
  const enemy = run.soulForm ? "Magolor Soul" : bosses[run.index];
  const remaining = run.outcome === "draw" ? "Both sides reached 0 HP."
    : second !== undefined ? `Dedede had ${first} HP left and Meta Knight had ${second}.`
    : `${enemy} had ${first} HP left.`;
  return `${remaining} You dealt ${run.dealt} damage and lost ${run.lost} HP.`;
}

// Each slice is painted at the same pixel pitch as the matching door.
// Foliage, faces, hands and wing cycles are the battle animations.
function scene({ c, w, h, t, night, motion }: Frame, index: number, health: readonly number[], justCleared: boolean, soulForm: boolean) {
  const x = w / 2, y = h * .44;
  const burst = motion && justCleared ? (t - .28) / .85 : 1;
  const free = !health[0] && burst >= 0;
  if (index === 0) {
    const scale = .93, foot = y + 73;
    backdrop(c, "grove", night, t, foot);
    const knot = groveActor(c, t, night, {
      x, top: foot - rootLine * scale, scale, face: free ? 13 : calmFace(t + 1), crowned: !free,
    }, w);
    shatter(c, knot.x, knot.y, burst, 1.38);
  } else if (index === 1) {
    backdrop(c, "summit", night, t, y+62);
    const hover = Math.sin(t * 3);
    shadow(c, x - 47, y + 62, 41, night);
    shadow(c, x + 56, y + 62, 24 + 2 * hover, night);
    const band = king(c, "stand" + loop(t * 5, 4), x - 47, y + 62, 1.56, t, night, !free);
    const knightY = y + 29 + hover * 4;
    const plume = knight(c, "wings" + step(t * 6, 4), x + 56, knightY, 1.53, t, night, !!health[1] || burst < 0);
    shatter(c, band.x, band.y, burst, 1.17);
    shatter(c, plume.x, plume.y, burst, 1.17);
  } else {
    pixel(c, 0, 0, night ? "#0d0927" : "#211245", w, h);
    glow(c, x, y, 162, night ? "#7a35d8d0" : "#ad44eee8");
    for (let i = 0; i < 56; i++) {
      flare(c, (i * 103.2) % w, h - (i * 53.7 + t * (3 + i % 3)) % h,
        1.13 + Math.sin(t * 2 + i * 5), i % 3 ? "#ff93d6" : "#afcaff");
    }
    ghost(c, x, y - 2, 248, t + 1, free ? "hurt" : "idle", free ? .24 : t, night, soulForm);
    shatter(c, x, y - 34, burst, 1.62);
  }
}

function Lineup({run, result, stages, reached}: {
  run?: ReturnType<typeof rushStatus>; result: boolean; stages: StageProgress; reached: number;
}) {
  const cleared = run?.cleared ?? 0;
  const full = [[groveHealth[1]], [summitHealth[1], summitHealth[2]], [RUSH_MAGOLOR_HP]];
  return <ol className="rush-lineup" aria-label="Fight order">
    {RUSH_ROUTE.map((id, index) => {
      const stage = stageById(id)!;
      // Starting the first fight shouldn't preview the later opponents.
      // A returning player keeps the portraits earned in either mode.
      if (index > reached && !available(stages, stage)) return <li key={id}>
        <span className="rush-number" aria-hidden="true">0{index+1}</span>
        <span className="rush-unknown" aria-hidden="true">?</span>
        <div className="rush-caption"><strong>Fight {index+1}</strong><span>Opponent unknown</span></div>
      </li>;
      const free = index < cleared || (!!run?.practice && run.index === index && run.outcome === "win");
      const here = !!run && index === cleared && !free;
      const losses = run?.rush.clears ?? [];
      const lost = index < losses.length ? (losses[index - 1] ?? RUSH_HP) - losses[index] : run?.lost;
      const label = free ? "Clear" : here ? run.between ? "Up next" : run.canResume ? "In progress" : "HP left" : "";
      const health = free ? [0,0] : here && !run.between ? run.rivals : full[index];
      const soul = id==="dark" && !!run?.soulForm;
      const bars = id==="dark" && health[0]>VOID_HP ? [health[0]-VOID_HP,VOID_HP] : health;
      const justCleared = result && free && index === run?.index;
      return <li key={id} data-cleared={free} data-burst={justCleared} aria-current={here ? "step" : undefined}>
        <CrownCanvas className="rush-scene" arena={stage.arena} scale={(w,h) => Math.min(w/251,h/213)}
          draw={frame => scene(frame, index, health, justCleared, soul)} />
        <span className="rush-number" aria-hidden="true">{free ? "✓" : "0" + (index + 1)}</span>
        <div className="rush-caption">
          <strong>{soul ? "Magolor Soul" : bosses[index]}</strong>
          <span>{label && <b>{label}</b>}
            {free ? lost ? `You lost ${lost} HP` : "No damage" : bars.join(" + ") + (here && !run.canResume ? "" : " HP")}
          </span>
        </div>
      </li>;
    })}
  </ol>;
}

function Life({ hp }: { hp: number }) {
  return <div className="rush-life" data-low={hp <= RUSH_HP / 4}>
    <div><i aria-hidden="true" /><strong>{hp}</strong><span>/ {RUSH_HP} HP</span></div>
    <div className="rush-gauge" role="meter" aria-label="Your HP" aria-valuemin={0} aria-valuemax={RUSH_HP} aria-valuenow={hp}>
      <i style={{ width: hp / RUSH_HP * 100 + "%" }} />
    </div>
  </div>;
}

export default function BossRush({ slot, stages, result, notice, invalid, finalHit, onClose, onStart, onContinue, onPractice }: {
  slot: RushSlot | null;
  stages: StageProgress;
  result: boolean;
  invalid?: boolean;
  notice?: string;
  finalHit?: string;
  onClose: () => void;
  onStart: () => void;
  onContinue: () => void;
  onPractice: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const main = useRef<HTMLButtonElement>(null);
  const [confirm, setConfirm] = useState(false);
  const [pause, setPause] = useState(false);
  const heading = useId(), copy = useId(), hitId = useId();
  const saved = slot && rushStatus(slot.room.game!);
  const run = saved && (result || saved.canResume || saved.canPractice) ? saved : undefined;
  const practiceWin = !!run?.practice && run.outcome === "win";
  const next = result && !!run?.between;
  const finished = result && !next;
  const exchange = run?.canPractice && !practiceWin ? slot?.finalHit : finished ? finalHit : undefined;
  const { play } = useGameSfx();

  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  useLayoutEffect(() => { main.current?.focus({ preventScroll: true }); }, [confirm]);
  useEffect(() => {
    if (result) play(next || practiceWin ? "success" : run?.complete ? "victory" : "stage-retry", { volume: .7 });
  }, [result, next, practiceWin, run?.complete, play]);

  // Only count visible time. Moving focus to Save & exit holds the door.
  useEffect(() => {
    if (!next || pause) return;
    const bar = ref.current!.querySelector<HTMLElement>(".rush-countdown")!;
    let timer = 0;
    const update = () => {
      window.clearTimeout(timer);
      bar.style.animation = "none";
      if (document.hidden) return;
      void bar.offsetWidth;
      bar.style.animation = `rush-tick ${HANDOFF}ms linear both`;
      timer = window.setTimeout(onContinue, HANDOFF);
    };
    update();
    document.addEventListener("visibilitychange", update);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, [next, onContinue, pause]);

  const cancel = () => confirm ? setConfirm(false) : onClose();
  const resume = !!run?.canResume;
  const title = confirm ? "Start over?" : next ? `Fight ${run!.cleared} clear!`
    : finished ? practiceWin ? "Practice clear!" : run?.complete ? "Rush clear!" : run?.outcome === "draw" ? "Double KO!" : "Knockout!" : "Boss Rush";
  const message = confirm ? "This replaces your saved rush. Your campaign and best clear stay safe."
    : next ? `${bosses[run!.cleared]} up next. You carry ${run!.hp} HP into the fight.`
    : practiceWin ? `You cleared fight ${run!.index + 1} with ${run!.hp} HP. Your saved rush and best are unchanged.`
    : finished ? run?.complete ? "All three fights cleared on one health bar!" : fightSummary(run!)
    : run?.canPractice ? `Last run · Fight ${run.index + 1} · ${fightSummary(run)}`
    : resume ? `Fight ${run!.cleared + 1} of 3 · ${run!.soulForm ? "Magolor Soul" : bosses[run!.cleared]}. Your run is saved on this device.`
    : "Three fights, one health bar. Your HP carries over with no healing between fights.";
  const action = confirm ? "Keep run" : next ? "Next fight" : resume ? "Continue run"
    : finished ? run?.complete ? "Run again" : "Retry rush" : "Start rush";
  return createPortal(<dialog className="rush-screen" ref={ref} aria-labelledby={heading} aria-describedby={exchange ? copy + " " + hitId : copy}
    onCancel={event => { event.preventDefault(); cancel(); }}>
    <section className="rush-board">
      <header>
        {!confirm && !result && <button type="button" onClick={onClose} data-sfx="modal-close">Back</button>}
        <h2 id={heading}><Pin id="eclipse" />{title}</h2>
        <Life hp={run?.hp ?? RUSH_HP} />
      </header>
      <Lineup run={run} result={result} stages={stages} reached={slot?.best ? RUSH_ROUTE.length : saved?.cleared ?? 0} />
      <div className="rush-detail">
        <p id={copy} aria-live="polite">{message}</p>
        {exchange && <p id={hitId} className="rush-exchange"><b>Final exchange</b> {exchange}</p>}
        {notice && <p role="alert">{notice}</p>}
        {run?.canPractice && <small>Unranked practice · Same deal · Start with {entryHp(run.rush)} HP</small>}
        {run?.rush.assisted && !run.practice ? <small>Trainer used · Unranked run</small> : !!slot?.best &&
          <small><Pin id="comet" />{result && slot.newBest ? "New best" : "Best clear"} · {slot.best} HP</small>}
      </div>
      <footer data-practice={!!run?.canPractice}>
        {confirm ? <button type="button" onClick={onStart} data-sfx="stage-play">Replace run</button> : result &&
          <button type="button" onClick={onClose} data-sfx="modal-close"
            onFocus={() => setPause(true)} onBlur={() => setPause(false)}>{next ? "Save & exit" : run?.practice ? "Exit practice" : "Exit rush"}</button>}
        {!confirm && !result && resume &&
          <button type="button" onClick={() => setConfirm(true)}>New run</button>}
        {!confirm && run?.canPractice && <button type="button" className="rush-practice" onClick={onPractice} data-sfx="stage-play">
          {run.practice ? "Practice again" : "Practice this fight"}
        </button>}
        <button type="button" ref={main} className="rush-go" data-sfx={confirm ? "modal-close" : "stage-play"}
          onClick={confirm ? cancel : resume ? onContinue : invalid ? () => setConfirm(true) : onStart}>
          {action}<i aria-hidden="true" />
          {next && !pause && <span className="rush-countdown" />}
        </button>
      </footer>
    </section>
  </dialog>, document.body);
}
