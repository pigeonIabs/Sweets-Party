import { lazy, Suspense, useLayoutEffect, useRef, useState } from "react";
import { Charm } from "../cottage/Cottage";
import { DraftArena } from "./CrownCanvas";
import type { MapVisit, Travel } from "./trail/CampaignTrail";
import { useGameSfx } from "../components/GameSfx";
import { recipeArt, recipeDisplayName } from "../game/assets";
import { printedPoints, servingPair } from "../game/serving";
import type { GameAction, PlayerSetupDraftState } from "../game/types";
import { available, cleared, nextStage } from "../game/campaign";
import { aiDifficultyProfile } from "../game/aiConfig";
import type { SoloProgress } from "../game/soloExperience";
import { finishingMenu, owns, prizesForStage } from "../game/souvenirs";
import { stageById, type Stage } from "../game/stages";
import { CaseButton, Pin, PrizeArt } from "./Prizes";
import { entryHp, type RushState } from "../game/battleHealth";
import { Sheet, StageFaces, StageGuide, StageLettering, stageRivals } from "./StageGoal";
import { useSouvenirs } from "./wardrobe";
import "./map.css";

const CampaignTrail = lazy(() => import("./trail/CampaignTrail"));
const DraftScenery = lazy(() => import("./trail/CampaignTrail").then(({ DraftScenery }) => ({ default: DraftScenery })));
const Soul = lazy(() => import("./VoidDuel").then(({ Soul }) => ({ default: Soul })));

type MapProps = {
  visit: MapVisit;
  onRush?: () => void;
  selectedId: string;
  progress: SoloProgress;
  busy: boolean;
  savedStage?: Stage;
  onSelect: (stage: Stage) => void;
  onStart: (stage: Stage) => void;
  onResume: () => void;
  onBack: () => void;
};

function StageAbout({ stage, onGuide, rush }: { stage: Stage; onGuide: () => void; rush?: RushState }) {
  const name = stageRivals(stage);
  return <div className="stage-about" aria-live="polite" aria-atomic="true">
    <button className="stage-opponent" type="button" aria-haspopup="dialog" data-sfx="modal-open"
      aria-label={"Stage details. Play against " + name} title={"Play against " + name + ". View stage details"}
      onClick={onGuide}>
      <span><StageFaces stage={stage} /><b aria-hidden="true">?</b></span>
    </button>
    <div>
      <h1 aria-label={stage.title}><StageLettering title={stage.title} /></h1>
      <p>{rush ? `${rush.practice ? "Unranked practice" : "Boss Rush " + (rush.clears.length + 1) + "/3"} · ${entryHp(rush)} HP` : stage.goal.label}</p>
      <small className="stage-tier">Difficulty {stage.tier} · {aiDifficultyProfile(stage.difficulty).label}</small>
    </div>
  </div>;
}

export function StageSelect({ selectedId, busy, progress, savedStage, onSelect, onStart, onResume, onBack, onRush, visit }: MapProps) {
  const [modal, setModal] = useState<"guide" | Stage | null>(null);
  const [menu,setMenu] = useState(false);
  const [door,setDoor] = useState<Stage>();
  const [passage,setPassage] = useState("");
  const { show, selected } = useSouvenirs();
  const { muted, volume } = useGameSfx();
  const controls = useRef<Travel>(null);
  const { stages } = progress;
  const recommended = nextStage(stages);
  const stage = stageById(selectedId) ?? recommended;
  const locked = !available(stages, stage);
  const resuming = !locked && stage.id === savedStage?.id;
  const lockedInfo = locked && <span>
    <strong>Stage {stage.number} locked</strong>
    <small>Clear stage {recommended.number} first</small>
  </span>;
  const beaten = cleared(stages, stage);
  const prizes = prizesForStage(stage.id);
  const closeMenu = () => setMenu(false);
  useLayoutEffect(() => {
    if (visit.paused || selected || modal) setMenu(false);
  }, [visit.paused, selected, modal]);

  function enter(item: Stage) {
    if (busy || !available(stages,item)) return;
    onSelect(item);
    if (savedStage) setModal(item);
    else onStart(item);
  }

  function play() {
    closeMenu();
    if (passage) controls.current?.passage();
    else if (locked) controls.current?.go(recommended,false);
    else if (resuming) onResume();
    else controls.current?.go(stage,true);
  }

  return <main className="stage-select stage-travel" data-world={stage.world} aria-label="Café Campaign" aria-busy={busy}>
    <Suspense fallback={<div className="campaign-loading">Drawing the map…</div>}>
      <CampaignTrail controls={controls} stage={stage} visit={visit} progress={progress} saved={savedStage}
        paused={busy || menu || !!modal || !!selected} volume={muted?0:volume}
        onSelect={onSelect} onEnter={enter} onBack={onBack} onMenu={() => setMenu(true)} onPassage={setPassage} onDoor={setDoor} />
    </Suspense>
    <div className="map-controls" inert={menu || busy}>
      <nav aria-label="Campaign shortcuts">
        <button type="button" aria-label="Back" title="Back to menu" className="room-ticket" onClick={onBack}>
          <Charm name="back" /><span>Back</span>
        </button>
        <CaseButton />
        {onRush && <button type="button" aria-label="Boss Rush" title="Boss Rush" className="room-ticket" onClick={onRush} aria-haspopup="dialog">
          <Pin id="eclipse" /><span>Boss Rush</span>
        </button>}
      </nav>
      <div className="map-actions">
        {!menu && visit.tools}
        <button type="button" className="room-ticket map-pause" aria-label="Campaign menu" title="Campaign menu (Esc)"
          onClick={() => setMenu(true)} aria-haspopup="dialog"><i /></button>
      </div>
    </div>
    {door?.id === stage.id && !menu && !busy && <div className="door-info" aria-label="Stage details">
      {locked ? <span className="room-ticket door-guide">{lockedInfo}</span> :
      <button className="room-ticket door-guide" type="button" onClick={() => setModal("guide")} aria-haspopup="dialog">
        <StageFaces stage={stage} />
        <span><strong>{stage.title}</strong><small>{stage.goal.label}</small></span>
      </button>}
      <button type="button" className="room-ticket berry-ticket door-play" onClick={play}>
        <Charm name="play" />
        {locked ? "Go to " + recommended.number : resuming ? "Continue" : beaten ? "Replay" : "Play"}
      </button>
    </div>}
    {menu && <Sheet pause title="Café Campaign" close={closeMenu}>
      <div className="pause-stage">
        {locked ? lockedInfo : <button className="pause-goal" type="button" onClick={() => setModal("guide")}
          aria-label={"Stage details for " + stage.title} aria-haspopup="dialog" data-sfx="modal-open">
          <span className="pause-faces"><StageFaces stage={stage} /></span>
          <span>
            <StageLettering title={stage.title} />
            <strong>{stage.goal.label}</strong>
            <small>Difficulty {stage.tier} · {aiDifficultyProfile(stage.difficulty).label}</small>
          </span>
          <b aria-hidden="true">?</b>
        </button>}
        <div className="pause-actions">
          {!locked && prizes.map(prize => <button key={prize.key} type="button" className="pause-prize" onClick={() => show(prize.key)} aria-haspopup="dialog" data-sfx="modal-open">
            <PrizeArt item={prize} />
            <span><small>{owns(progress, prize) ? "Earned" : "Reward"}</small>{prize.label}</span>
          </button>)}
          <button type="button" className="pause-play" disabled={busy} onClick={play} data-sfx="card">
            {passage || (locked ? "Go to stage " + recommended.number : resuming ? "Continue" : beaten ? "Replay" : "Play")}
          </button>
          {resuming && !passage && <button type="button" className="pause-new" disabled={busy}
            aria-haspopup="dialog" data-sfx="modal-open" onClick={() => setModal(stage)}>New game</button>}
        </div>
      </div>
      <nav className="pause-links" aria-label="Campaign options">
        <button type="button" onClick={() => { closeMenu(); controls.current?.worlds(); }}>Worlds &amp; controls</button>
        <CaseButton />
        {onRush && <button type="button" aria-haspopup="dialog" disabled={busy} onClick={onRush} data-sfx="modal-open">
          <Pin id="eclipse" />Boss Rush
        </button>}
      </nav>
      <div className="pause-foot">
        <button type="button" disabled={busy} onClick={onBack}>Back to menu</button>
        {visit.tools}
        <button type="button" className="pause-resume" onClick={closeMenu}>Resume</button>
      </div>
    </Sheet>}
    {modal === "guide" && !locked && <StageGuide stage={stage} history={stages[stage.id]} close={() => setModal(null)} />}
    {modal && modal !== "guide" && savedStage && <Sheet
      title={modal.id === savedStage.id ? savedStage.title : "Replace saved game?"} close={() => setModal(null)}>
      <p>{modal.id === savedStage.id
        ? "Starting a new game replaces your unfinished match at this stage."
        : <>Starting <strong>{modal.title}</strong> replaces your unfinished match at <strong>{savedStage.title}</strong>.</>}
        {" "}You keep all stage clears and rewards.</p>
      <footer>
        <button type="button" className="stage-go" data-sfx="card" disabled={busy}
          onClick={() => onResume()}>
          {modal.id === savedStage.id ? "Continue" : "Continue " + savedStage.title}
        </button>
        <button type="button" className="stage-go stage-new" disabled={busy} data-sfx="card"
          onClick={() => onStart(modal)}>
          {modal.id === savedStage.id ? "New game" : "Play " + modal.title}
        </button>
      </footer>
    </Sheet>}
  </main>;
}

export function StageDraft({ stage, draft, busy, onAction, onSave, rush, album }: {
  album?: SoloProgress;
  rush?: RushState;
  stage: Stage;
  draft: PlayerSetupDraftState;
  busy: boolean;
  onAction: (action: GameAction) => Promise<void>;
  onSave: () => Promise<void>;
}) {
  const [guide, setGuide] = useState(false);
  const count = draft.selectedIds.length;
  const exit = rush?.practice ? "Exit practice" : "Save and exit";
  const kept = draft.choices.filter(card=>draft.selectedIds.includes(card.instanceId));
  const pair = !rush && servingPair(kept);
  const heart = pair && (pair.either ? "Serve in either order" : `Serve ${recipeDisplayName(pair.first)} then ${recipeDisplayName(pair.second)}`);
  const total = stage.goal.kind === "sweetPoints" ? `${printedPoints(kept)} printed points. ` : "";

  return <main className="stage-select stage-pick" data-world={stage.world} aria-label={stage.title + " opening sweets"}>
    <nav className="stage-tools" aria-label="Campaign menu">
      <button type="button" aria-label={exit} title={exit} disabled={busy} onClick={() => void onSave()}>
        <i aria-hidden="true" className="stage-arrow" /><span>{rush?.practice ? exit : "Save & exit"}</span>
      </button>
    </nav>
    <div className="stage-view">
      {stage.arena ? <DraftArena arena={stage.arena} />
        : stage.id==="dark" && stage.rivals[0]==="magolor" ? <Soul label={rush ? "Magolor" : undefined} />
        : <DraftScenery stage={stage} />}
      <h2 className="stage-pick-title" aria-label="Keep 2 sweets" />
      <div className="stage-choices" role="group" aria-label="Keep 2 sweets">
        {draft.choices.map(card => {
          const selected = draft.selectedIds.includes(card.instanceId);
          const menu = finishingMenu(album, card.id);
          const order = selected && pair && (pair.either ? "Either order" : card===pair.first ? "Serve first" : "Serve next");
          const hint = [order && order + " for a heart and an extra invitation.",
            menu && "Serve this sweet to finish " + menu.title + " and earn its pin."].filter(Boolean).join(" ") || undefined;
          return <button type="button" key={card.instanceId} aria-pressed={selected} aria-label={recipeDisplayName(card)}
            title={hint} aria-description={hint}
            data-sfx="card" disabled={busy || (count === 2 && !selected)}
            onClick={() => void onAction({ type: "toggleOpeningChoice", cardId: card.instanceId })}>
            <img src={recipeArt(card)} draggable="false" alt="" />
            {order && <b className="draft-heart" aria-hidden="true">♥ {order}</b>}
            {menu && <Pin id={menu.pin} />}
            <span>{recipeDisplayName(card)}</span>
          </button>;
        })}
      </div>
    </div>
    <section className="stage-strip" aria-label="Stage goal">
      <div className="stage-row">
        <StageAbout stage={stage} rush={rush} onGuide={() => setGuide(true)} />
        <p className="stage-tip" aria-live="polite">
          {heart ? <>{total}{heart}. <strong>♥ +1 invitation</strong></>
            : count === 2 && total ? <>{total}These sweets don’t link. Serve Honey Toast then Choco Bun for a heart.</>
            : stage.tip}
        </p>
        <div className="stage-action">
          <button type="button" className="stage-go" data-sfx={stage.id === "dark" ? "void-door" : "stage-play"} disabled={busy || count !== 2}
            onClick={() => void onAction({ type: "confirmOpeningChoice" })}>
            <span aria-live="polite">{count}/2</span> Confirm
          </button>
        </div>
      </div>
    </section>
    {guide && <StageGuide stage={stage} rush={rush} close={() => setGuide(false)} />}
  </main>;
}
