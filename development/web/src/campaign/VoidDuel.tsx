import { useLayoutEffect, useRef, useState, type ComponentProps } from "react";
import { useGameSfx } from "../components/GameSfx";
import { useVisualMotion } from "../components/useVisualMotion";
import { VOID_BOSS_NAME, VOID_HP, type VoidBattle } from "../game/voidBattle";
import { bossPartyResult, isBossParty } from "../game/bossParty";
import type { GameSnapshot } from "../game/types";
import { BOARD_ASSETS, DECK_ART, playerBoardArtForSeat, recipeArt, tokenArt } from "../game/assets";
import type { StageStatus } from "../game/campaign";
import type { SoloPostgameReport } from "../game/soloExperience";
import { Invitations, PartyTotals, StageRewards } from "./StageGoal";
import { CrownStory } from "./CrownStory";
import { scenes, voidCall } from "./storyScript";
import { CrownCanvas } from "./CrownCanvas";
import { drawStory } from "./crownStoryArt";
import { VoidField } from "./VoidField";
import { castLead, SpellEffects } from "./SpellEffects";
import { ENTRY_END, FIRST_FOLD, HUD_SIZE, INTERVAL, paintSoul, REVEAL, STAGE, type Pose } from "./soulPainter";
import { ANSWER_AT, AWAKEN, canStartPickup, gestures } from "./soulMotion";
import sprite from "./art/magolor.webp?no-inline";
import type { GameSfxCue } from "../components/GameSfx";
import "./void.css";

type SoulProps = {
  battle?: VoidBattle;
  label?: string;
  castTime?: { current:number | null };
  attacking?: boolean;
  onEnter?: () => void;
  reading?: boolean;
  paused?: boolean;
};

const entryCues: [number, GameSfxCue][] = [[FIRST_FOLD-1.19, "void-twist"]];
const callCues: [number, GameSfxCue][] = [
  [.25, "story-knock"], [.58, "story-knock"], [.96, "story-knock"], [REVEAL, "void-strike"],
];
let atlas: HTMLImageElement | undefined;
function soulSprite() {
  if (!atlas) {
    atlas = new Image();
    atlas.src = sprite;
  }
  return atlas;
}
for (let hop=0;hop<3;hop++) {
  const start = FIRST_FOLD + hop*INTERVAL;
  entryCues.push([start, "void-fold"], [start+.50, "void-unfold"]);
}

export function Soul({ battle, attacking = false, onEnter, label = VOID_BOSS_NAME, castTime, reading, paused }: SoulProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const { play, prepareVoid } = useGameSfx();
  const { enabled, theme } = useVisualMotion();
  const current = useRef({ battle, attacking, theme, enabled, onEnter });
  const spell = battle?.defending && battle.magic?.spell;
  const folding = spell && spell.kind==="vortex" && spell.grid;
  const initial = spell && !folding && !spell.result && !battle?.picks ? spell.kind : "idle";
  const action = useRef<{ pose: Pose; start: number; next?: { pose: Pose; start: number } }>({
    pose: onEnter ? (reading ? "call" : "entrance") : battle?.result ?? initial, start: 0,
  });
  const clock = useRef(0);
  useLayoutEffect(() => {
    const last = current.current.battle;
    current.current = { battle, attacking, theme, enabled, onEnter };
    if (!last || !battle) return;
    const hit = battle.hero.score > last.hero.score;
    const hurt = battle.boss.score > last.boss.score;
    const waking = !last.awake && battle.awake;
    const cast = spell && !spell.result && (folding
      ? spell.pivot && !last.magic?.spell?.pivot
      : last.magic?.round !== battle.magic?.round);
    const outcome = battle.magic?.spell?.result;
    const counter = outcome && last.magic?.spell?.result !== outcome;
    let pose: Pose | undefined;
    if (counter && outcome !== "blocked") pose = "take";
    else if (attacking && battle.picks>last.picks) pose = "take";
    if (hurt) { pose = "attack"; play("void-strike", { volume: .6 }); }
    if (hit) { pose = "hurt"; play("void-hit", { volume: .6 }); }
    if (counter && outcome === "blocked") play("void-counter");
    if (counter && outcome === "stolen") play("void-fold", { pitch: .68, volume: .74 });
    if (waking && !battle.result) {
      pose = "awaken";
      play("void-twist", { pitch: .77, volume: .82 });
    }
    if (last.result !== battle.result && battle.result) {
      pose = battle.result;
      if (battle.result === "win") play("void-break");
      else play("void-door", { volume: .55, pitch: .71 });
    }
    // Let the first form fall before another gesture takes over.
    const age = clock.current-action.current.start;
    const opening = action.current.pose === "awaken" && battle.awake && age < AWAKEN;
    if (pose==="take" && !canStartPickup(action.current.pose,age)) pose=undefined;
    if (pose && (!opening || battle.result)) action.current = { pose, start: clock.current };
    // An EX pick can score, deal damage, and change turns in one action.
    // Finish the strike before the next windup. Input is never locked.
    if (cast && !battle.result) {
      const {pose:active,start}=action.current;
      const earliest = active==="awaken" ? start+AWAKEN
        : !folding && (active==="hurt" || active==="attack" || active==="take") ? start+gestures[active] : 0;
      action.current.next = { pose: spell.kind, start: Math.max(earliest,clock.current+(folding ? 0 : castLead(battle.magic!.round))) };
    }
  }, [battle, attacking, theme, enabled, onEnter, play, spell, folding]);
  useLayoutEffect(() => {
    if (paused) return;
    const surface = canvas.current!;
    const ctx = surface.getContext("2d")!;
    const image = soulSprite();
    prepareVoid();
    const audio = new AbortController();
    const cues = reading ? callCues : entryCues;
    const requestedAt = performance.now();
    let frame = 0, then = requestedAt, sound = 0;
    // Pausing cancels queued audio. Only reschedule cues still to come.
    if (onEnter && clock.current > 0) {
      while (sound < cues.length && cues[sound][0] <= clock.current) sound++;
      if (!enabled && !reading) sound = cues.length;
    }
    let lastConfig: typeof current.current | null = null;
    function step(now: number) {
      frame = 0;
      if (document.hidden) return;
      const opts = current.current;
      if (!image.complete) {
        then = now;
        frame = requestAnimationFrame(step);
        return;
      }
      clock.current += Math.max(0,Math.min(.18,(now-then)/1000));
      then = now;
      const next = action.current.next;
      if (next && clock.current >= next.start) action.current = next;
      const { pose, start } = action.current;
      const age = clock.current-start;
      if (castTime) {
        const cast = action.current.next ?? action.current;
        castTime.current = cast.pose===opts.battle?.magic?.spell?.kind ? clock.current-cast.start : null;
      }
      if (opts.onEnter) {
        if (opts.enabled || reading) {
          while (sound<cues.length && age+.1>=cues[sound][0]) {
            const [at,cue] = cues[sound++];
            play(cue, { delay: Math.max(0,at-age), signal: audio.signal,
              volume: reading ? (cue==="story-knock" ? .31 : .46) : 1 });
          }
        } else if (!sound) {
          play("void-unfold", { volume: .42 });
          sound = cues.length;
        }
        // Reduced motion can omit the warps, but still needs the full line.
        const short = !opts.enabled && !reading;
        if (reading && age>=ANSWER_AT) surface.closest("dialog")?.toggleAttribute("data-answer",true);
        if (short || age>=REVEAL) surface.closest("dialog")?.toggleAttribute("data-revealed",true);
        if (age >= (short ? 1.35 : ENTRY_END)) {
          opts.onEnter();
          return;
        }
      }
      if (image.naturalWidth && (opts.enabled || lastConfig !== opts)) {
        // Campaign keeps the same name across phases. Entrance and draft
        // have no battle yet and always show the two glowing eyes.
        paintSoul(ctx,image,pose,clock.current,age,opts.battle?.awake ?? false,opts.theme === "dark",opts.enabled);
        lastConfig = opts;
      }
      if (opts.enabled || opts.onEnter) {
        frame = requestAnimationFrame(step);
      }
    }
    function visible() {
      then = performance.now();
      if (!document.hidden && !frame) frame = requestAnimationFrame(step);
    }
    if (image.complete) step(performance.now());
    else visible();
    document.addEventListener("visibilitychange",visible);
    return () => {
      audio.abort();
      cancelAnimationFrame(frame);
      document.removeEventListener("visibilitychange",visible);
    };
  }, [play, prepareVoid, enabled, theme, battle, attacking, onEnter, castTime, reading, paused]);
  if (onEnter) return <canvas ref={canvas} className="void-soul" width={3*STAGE[0]} height={3*STAGE[1]} role="img" aria-label={label} />;
  return <div className="void-soul">
    <canvas ref={canvas} width={3*HUD_SIZE} height={3*HUD_SIZE} role="img" aria-label={battle?.formName ?? label} />
  </div>;
}

// Share one lazy boundary so a loaded entrance also makes the meters and
// ending available on the very first frame of their respective phases.
type LayerProps = ({ part: "scene" } & ComponentProps<typeof VoidScene>)
  | ({ part: "health" } & ComponentProps<typeof VoidHUD>)
  | ({ part: "ending" } & ComponentProps<typeof VoidEnding>);
export default function VoidLayer(props: LayerProps) {
  if (props.part === "scene") return <VoidScene {...props} />;
  if (props.part === "health") return <VoidHUD {...props} />;
  return <VoidEnding {...props} />;
}

function VoidScene({ game, fighting, enter }: { game: GameSnapshot; fighting: boolean; enter?: () => void }) {
  // Keep decoded references through the draft, including the rival's three
  // possible sweets. No need to inspect or preload the replacement deck.
  const deal = useRef(game);
  useLayoutEffect(() => {
    const first = deal.current;
    const urls = new Set([
      BOARD_ASSETS.mainFront, DECK_ART.sweetBack,
      ...first.players.map(p => playerBoardArtForSeat(p.seat,p.boardColor)),
      ...first.players.flatMap(p => p.activeRecipes.map(recipeArt)),
      ...first.market.map(tokenArt),
      ...(first.setupDraft?.playerDrafts?.flatMap(p => p.choices.map(recipeArt)) ?? []),
    ]);
    const sheets = [soulSprite(), ...Array.from(urls, url => {
      const img = new Image();
      img.src = url;
      return img;
    })];
    for (const img of sheets) void img.decode().catch(() => {});
    return () => { sheets.length = 0; };
  }, []);
  if (isBossParty(game) && bossPartyResult(game) === "win") {
    const last = scenes.epilogue.at(-1)!;
    const rest = last.offset + last.still;
    return <div className="void-homecoming" role="img" aria-label={last.description}>
      <CrownCanvas className="crown-film" arena="grove" scale={(w,h)=>Math.max(w/1050,h/720)}
        draw={frame=>drawStory({...frame,h:frame.h*.49,t:rest+frame.t},"grove",last.shot,rest,rest)} />
    </div>;
  }
  return <>
    <VoidField fighting={fighting} />
    {enter && <VoidEntrance enter={enter} story={isBossParty(game)} links={game.campaign?.rush ? game.campaign.brokenLinks : undefined} />}
  </>;
}

function VoidEntrance({ enter, story, links }: { enter: () => void; story: boolean; links?:number }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [paused, pause] = useState(false);
  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);
  return <dialog ref={dialog} aria-label="Entering the Void" className="void-entrance"
    onCancel={e => { e.preventDefault(); enter(); }}>
    <Soul onEnter={enter} label={links!==undefined ? "Magolor" : VOID_BOSS_NAME} reading={story} paused={paused} />
    {story && <p className="void-call"><strong>Magolor</strong>{voidCall}</p>}
    {!!links && <p className="void-soul-links">{links} soul {links===1?"link":"links"} broken <b>Two forms · {VOID_HP} HP each</b></p>}
    <h2><small>The Void</small>{links ? "Magolor" : "Magolor Soul"}</h2>
    <div className="void-controls">
      {story && <button type="button" onClick={()=>pause(value=>!value)}>{paused?"Resume":"Pause"}</button>}
      <button type="button" onClick={enter} data-sfx="card">Skip</button>
    </div>
  </dialog>;
}

function Health({ taken, max, boss, rush = false, hp = Math.max(0,max-taken), bossName, form }: {
  taken: number; max: number; boss: boolean; rush?: boolean; hp?:number; bossName?:string; form?:1|2;
}) {
  const previous = useRef(taken);
  const [damage, setDamage] = useState({ amount: 0, id: 0 });
  useLayoutEffect(() => {
    const amount = taken-previous.current;
    previous.current = taken;
    if (amount>0) setDamage(prev => ({ amount, id: prev.id+1 }));
  }, [taken]);
  const name = boss ? bossName ?? "Magolor" : rush ? "Rush 3/3" : "You";
  const width = 100*hp/max+"%";
  return <div className="void-health" data-side={boss ? "boss" : "hero"} data-low={hp <= max/4}>
    <div className="void-label">
      <strong>{name}</strong>
      <span>{hp}<small> / {max} HP</small></span>
    </div>
    {form ? <div className="void-forms" role="group" aria-label="Magolor’s two forms">
      {([1,2] as const).map(n=>{
        const left = n < form ? 0 : n > form ? max : hp;
        const fill = 100*left/max+"%";
        return <div key={n} className="void-meter" data-active={n===form} role="meter"
          aria-label={n===1 ? "Magolor, form 1 of 2" : "Magolor Soul, form 2 of 2"}
          aria-valuemin={0} aria-valuemax={max} aria-valuenow={left}>
          <i style={{width:fill}}/><i style={{width:fill}}/>
        </div>;
      })}
      <small>Form {form} of 2</small>
    </div> : <div className="void-meter" role="meter" aria-label={rush ? "Your health, " + name : name + " HP"} aria-valuemin={0} aria-valuenow={hp} aria-valuemax={max}>
      <i style={{ width }} /><i style={{ width }} />
    </div>}
    {damage.amount>0 && <b aria-hidden="true" key={damage.id}>−{damage.amount}</b>}
  </div>;
}

function VoidHUD({ battle, attacking }: { battle: VoidBattle; attacking: boolean }) {
  const { enabled } = useVisualMotion();
  const castTime=useRef<number | null>(null);
  const [showSoul, setShowSoul] = useState(battle.soulForm);
  useLayoutEffect(() => {
    if (!enabled || !battle.soulForm || battle.result) {
      setShowSoul(battle.soulForm);
      return;
    }
    const timer = window.setTimeout(() => setShowSoul(true),660);
    return () => window.clearTimeout(timer);
  },[battle.soulForm,battle.result,enabled]);
  // The backdrop catches up with the awakening animation. HP and the
  // active segment change with the hit, including any overflow damage.
  const form = battle.twoForms ? battle.soulForm ? 2 : 1 : undefined;
  if (battle.party && battle.result === "win") return null;
  if (battle.party) return <div className="void-hud" data-awake={battle.awake} data-party-boss="">
    <Soul battle={battle} attacking={attacking} castTime={castTime} />
    {!battle.result && <>
      {battle.deckEmpty && <div className="void-last-sweets" role="status">
        <strong>{battle.partyNext ? "Party after this turn" : "Sweets deck empty"}</strong>
        {battle.beamExpired ? "Rift Beam can’t give Magolor another pick."
          : battle.partyNext ? "Any remaining moves still count."
          : "The party starts when someone ends a turn with no sweets left."}
      </div>}
      <Invitations players={[battle.hero,battle.boss]}/>
      {!battle.beamExpired && <SpellEffects battle={battle} castTime={castTime} />}
    </>}
  </div>;
  return <div className="void-hud" aria-label="Duel health" role="group" data-awake={showSoul}>
    <Health taken={battle.heroMax - battle.heroHp} max={battle.heroMax} boss={false} rush={!!battle.rush} />
    <Soul battle={battle} attacking={attacking} castTime={castTime} />
    <Health taken={battle.hero.score} max={battle.formMax} hp={battle.formHp}
      boss bossName={battle.formName} form={form} />
    <SpellEffects battle={battle} castTime={castTime} />
    <span className="void-readout" role="status" aria-atomic="true">
      You have {battle.heroHp} HP. {battle.formName} has {battle.formHp} HP.
      {battle.twoForms && ` Form ${battle.soulForm ? 2 : 1} of 2. ${battle.bossHp} HP total.`}
    </span>
  </div>;
}

function VoidEnding({ battle, status, report, finalHit, onRematch, onReturnToLobby, onLeaveRoom, busy }: {
  battle: VoidBattle; status: StageStatus; report: SoloPostgameReport | null; finalHit?: string;
  onRematch: () => Promise<void>; onReturnToLobby: () => Promise<void>; onLeaveRoom: () => Promise<void>; busy: boolean;
}) {
  const result = useRef<HTMLElement>(null);
  const won = battle.result === "win";
  const rescued = won && battle.party && !battle.rush;
  const firstRescue = rescued && !report?.previouslyCleared;
  const [story, watch] = useState(firstRescue);
  const { play } = useGameSfx();
  useLayoutEffect(() => {
    if (story) return;
    result.current?.focus({ preventScroll: true });
    if (rescued) play("victory", {volume:.65});
  }, [story, rescued, play]);
  if (story) return <CrownStory arena="grove" ending epilogue onDone={()=>watch(false)} />;
  return <section ref={result} tabIndex={-1} className="void-ending" data-rescued={rescued} aria-labelledby="void-outcome">
    <h2 id="void-outcome">
      <small>{won ? status.remaining ? "Stage clear" : "All clear" : "The Void"}</small>
      {rescued ? "Magolor is free!" : won ? battle.formName+" defeated" : battle.result === "draw" ? (battle.party ? "Tied at the party" : "Double knockout") : battle.formName+" wins"}
    </h2>
    {battle.party ? <PartyTotals players={[battle.hero,battle.boss]}/> : <p>{battle.max-battle.bossHp} damage dealt{battle.hero.score>battle.max && ` (+${battle.hero.score-battle.max} overkill)`}
      <span aria-hidden="true">✦</span>{battle.heroMax-battle.heroHp} taken{battle.boss.score>battle.heroMax && ` (+${battle.boss.score-battle.heroMax} overkill)`}
      {finalHit && <small><b>Final hit</b> {finalHit}</small>}
    </p>}
    {report && <StageRewards report={report} status={status} />}
    <div className="void-actions">
      {firstRescue && <button type="button" disabled={busy} onClick={onReturnToLobby}>Stage select</button>}
      <button type="button" disabled={busy} onClick={onRematch} data-sfx="void-door">{won ? "Replay" : "Try again"}</button>
      {!firstRescue && <button type="button" disabled={busy} onClick={onReturnToLobby}>Stage select</button>}
      {rescued && <button type="button" disabled={busy} onClick={()=>watch(true)}>Replay scene</button>}
      <button type="button" disabled={busy} onClick={onLeaveRoom}>Exit game</button>
    </div>
  </section>;
}

