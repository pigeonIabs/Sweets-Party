import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { aiDifficultyProfile } from "../game/aiConfig";
import { characterTokenArt, recipeArt } from "../game/assets";
import { retryAdvice, type StageResult, type StageStatus } from "../game/campaign";
import { printedPoints } from "../game/serving";
import { characterTokenLabel } from "../game/customization";
import { RECIPE_BY_ID } from "../game/data";
import type { SoloPostgameReport } from "../game/soloExperience";
import type { PlayerState } from "../game/types";
import { stops } from "../game/pinBook";
import { prizesForStage, souvenirByKey } from "../game/souvenirs";
import { STAGES, type Stage, type StageId } from "../game/stages";
import { letterPixels, textWidth } from "./trail/type";
import { summitHealth } from "../game/crown";
import { bossDeckSize } from "../game/bossParty";
import { entryHp, RUSH_HP, VOID_HP, type RushState } from "../game/battleHealth";
import { Pin, PrizeArt } from "./Prizes";
import { useSouvenirs } from "./wardrobe";
import { chooseGroveScene, groveScenes, useGroveScene } from "./groveScenery";
import soulPortrait from "./art/soul-portrait.webp?no-inline";

export function Sheet({ title, children, close, pause = false }: {
  pause?: boolean;
  title: string; children: ReactNode; close: () => void;
}) {
  const id = useId();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const sheet = ref.current!;
    sheet.showModal();
    return () => sheet.close();
  }, []);
  return <dialog ref={ref} className={pause ? "campaign-sheet trail-pause" : "campaign-sheet stage-sheet"} aria-labelledby={id}
    onKeyDown={e => {
      if (pause && e.code === "KeyM" && !e.repeat && !e.currentTarget.querySelector(".settings-window")) close();
    }}
    onCancel={e => { e.preventDefault(); close(); }}
    onClick={e => {
      if (e.target !== e.currentTarget) return;
      const bounds = e.currentTarget.getBoundingClientRect();
      if (e.clientX < bounds.left || e.clientX > bounds.right || e.clientY < bounds.top || e.clientY > bounds.bottom) close();
    }}>
    <header>
      <h2 id={id}>{title}</h2>
      <button type="button" aria-label="Close" onClick={close} data-sfx="modal-close">×</button>
    </header>
    {children}
  </dialog>;
}

function isSoul(stage:Stage) {
  return stage.id==="dark" && stage.rivals[0]==="magolor";
}

export function Invitations({players,extra=0}:{players:PlayerState[];extra?:number}) {
  return <div className="boss-invites">
    <strong>Party invitations</strong>
    {players.map((p,i)=><span key={p.uid} data-invite-seat={p.seat}>
      <b>{i===0?"You":p.displayName}</b>
      <span>{p.hearts>0 && <small>{p.hearts} ♥</small>}{i===1 && extra>0 && <small>+{extra} Dee</small>}
        {3+p.hearts+(i===1?extra:0)}</span>
    </span>)}
  </div>;
}

export function PartyTotals({players}:{players:PlayerState[]}) {
  const best=Math.max(...players.map(p=>p.score));
  return <table className="boss-totals" aria-label="Party scores">
    <thead><tr><th scope="col">Player</th><th scope="col">Cooking</th><th scope="col">Guests</th><th scope="col">Total</th></tr></thead>
    <tbody>{players.map((p,i)=><tr key={p.uid} data-leader={p.score===best}>
      <th scope="row">{i===0?"You":p.displayName}</th>
      <td>{p.score-p.guestScore}<small className="boss-printed">{printedPoints(p.completedRecipes)} printed</small></td><td>+{p.guestScore}</td><td>{p.score}</td>
    </tr>)}</tbody>
  </table>;
}
export function stageRivals(stage:Stage) {
  return isSoul(stage) ? "Magolor Soul" : stage.rivals.map(characterTokenLabel).join(" & ");
}
export function StageFaces({stage}:{stage:Stage}) {
  if (isSoul(stage))return <img alt="" src={soulPortrait} />;
  if(!stage.rivals[1])return <img alt="" src={characterTokenArt(stage.rivals[0])} />;
  return <i className="stage-pair">{stage.rivals.map(id=><img key={id} alt="" src={characterTokenArt(id)} />)}</i>;
}

function CampaignRules({stage}:{stage:Stage}) {
  if (stage.arena==="grove") return <CrownRules stage={stage} />;
  if (stage.arena==="summit") return <div className="crown-rules">
    <p><b>King Dedede</b> sends a courier on your fourth turn and every nine turns after that. Tap the glowing letter coming from the right within 4.6 seconds. With reduced motion, use Catch before your turn ends. You can also finish your sweet or fill two slots on the same one before delivery. During Hammer Feast, use the marked ingredient on your board or Meta Knight’s to deny Dedede 2 points.</p>
    <p><b>Meta Knight</b> cuts one market pick unless you place an ingredient on his sweet before or with your second pick. If he hits, you can still use your tray or end your turn once your picks run out. During Mach Tornado, place ingredients on two different boards or he scores 2. Stored ingredients count.</p>
    <p><b>Royal Launch</b> follows each pair of moves. Each rival you missed gets an extra pick. Form a heart on launch turn to cancel both bonuses. If the cards and ingredients at the start of your turn can’t make a heart, finish one of your sweets instead. “Locked in” means neither sweet can be finished with what you have.</p>
  </div>;
  return <div className="crown-rules">
    <p><b>Black Hole</b> closes the row and column of your first pick. The lanes stay closed until you return every pick or end your turn.</p>
    <p><b>Crown thorns</b> give Magolor 2 points per thorn at the end of your turn. Return a marked chip to remove its pending points. With four or fewer sweets in the deck, up to four chips grow thorns.</p>
    <p><b>Rift Beam</b> marks chips to avoid. Taking even one gives Magolor a fourth pick if cooking continues. Return all marked picks to cancel the bonus.</p>
  </div>;
}

function CrownRules({stage}:{stage:Stage}) {
  if(stage.arena==="grove")return <div className="crown-rules">
    <p><b>Apple drop</b> knocks a chip off the marked spot on pick three or when your turn ends. Leave the spot empty or finish the sweet to dodge it. You can also store a matching chip on pick three, let the apple fall, then replace the lost chip from your tray before ending your turn.</p>
    <p><b>Air puff</b> blows one chip off your tray after pick two. Use your stored ingredients first.</p>
    <p><b>Root snare</b> pulls marked chips underground after pick one. Take your favorite first.</p>
  </div>;
  return <div className="crown-rules">
    <p><b>King Dedede</b> sends a Waddle Dee after a circled chip. By pick two, take the marked market chip, spend the marked tray chip or finish the outlined sweet. For Hammer Slam, take either marked chip by pick two to stop Dedede forging a Universal Drop or dealing 2 damage.</p>
    <p><b>Meta Knight</b> can cut a pick away. Hit him by pick two to stop his crescent. During a tornado, place your first pick directly or the wind empties your tray.</p>
    <p><b>Royal launch</b> deals 3 damage unless you score 3 points first. Free either rival to end their team attacks. The survivor gets a third pick.</p>
  </div>;
}

export function StageGuide({ stage, status, history, close, rush }: {
  stage: Stage; status?: StageStatus; history?: StageResult; close: () => void;
  rush?: RushState;
}) {
  const partyBoss = (stage.arena || isSoul(stage)) && stage.goal.kind==="win";
  const singleForm = isSoul(stage) && stage.goal.kind === "damage" && stage.goal.target === VOID_HP;
  const scenery = useGroveScene();
  return <Sheet title={stage.title} close={close}>
    <section className="stage-guide">
      <div>
        <StageFaces stage={stage} />
        <div><strong>{stageRivals(stage)}</strong><p>{"Level " + stage.tier + " · " + aiDifficultyProfile(stage.difficulty).label}</p></div>
        {history && <span>Best score <b>{history.best}</b></span>}
      </div>
      {stage.arena === "grove" && <label className="grove-choice">Picnic placement
        <select value={scenery} onChange={event => chooseGroveScene(event.target.value)}>
          {Object.entries(groveScenes).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
      </label>}
      <h3>{stage.goal.label}{status && <span> {status.goal.progress}</span>}</h3>
      {!rush && <div className="guide-prizes" aria-label="Stage rewards">
        {prizesForStage(stage.id).map(item => <span key={item.key}><PrizeArt item={item} />
          {item.label}{item.kind === "pin" ? " pin" : item.kind === "character" ? " portrait" : ""}</span>)}
      </div>}
      {!partyBoss && !(rush && isSoul(stage)) && <p>{stage.tip}</p>}
      {history?.cleared && trailNotes[stage.id] && <p className="guide-note"><b>Trail note</b> {trailNotes[stage.id]}</p>}
      {partyBoss ? <CampaignRules stage={stage} /> : stage.arena && <CrownRules stage={stage} />}
      {!partyBoss && isSoul(stage) && <div className="crown-rules">
        <p><b>Rift Beam</b> marks shields in Rush. Take one first to block the hit. Magolor still gets four picks.</p>
        <p><b>Crown thorns</b> hurt on either of your first two picks. Taking an unmarked Kirby helper first dodges the entire attack.</p>
        <p><b>Black Hole</b> steals the marked chip unless you take it first. Returning a pick can reopen a blocked attack.</p>
      </div>}
      {stage.arena || isSoul(stage) ? (
        <p>Choose 2 of 3 randomly dealt sweets. Each boss starts with a signature sweet and one other sweet.</p>
      ) : <div className="stage-hand" aria-label="Opening sweets">
        {stage.opening.map(id => {
          const card = RECIPE_BY_ID.get(String(id))!;
          return <img key={id} alt={card.name} title={card.name} src={recipeArt(card)} />;
        })}
      </div>}
      <p>{rush ? `${rush.practice ? "Unranked practice" : "Boss Rush"} · Fight ${rush.clears.length + 1} of 3. You entered with ${entryHp(rush)} of ${RUSH_HP} HP. ` +
        (stage.arena === "summit" ? `Dedede has ${summitHealth[1]} HP and Meta Knight has ${summitHealth[2]}. Aim with their bars or keys 1 and 2. `
          : singleForm ? `Magolor Soul has ${VOID_HP} HP. `
          : isSoul(stage) ? `Magolor and Magolor Soul have ${VOID_HP} HP each. `
          : `${stageRivals(stage)} has ${stage.goal.target} HP. `) +
        "Each point deals 1 damage. " + (rush.practice ? "Only this fight is replayed. Your saved run and best stay unchanged." : "Your HP carries over. A knockout or double knockout ends the run.")
        : partyBoss ? `${bossDeckSize(stage.id)} sweets in play. When the deck runs out and someone clears their board, finish the turn and host the party. Each heart adds a guest to your three invitations. Finish ahead of every rival after guest points. A tie means a retry.`
        : stage.goal.kind === "win" ? "The final margin includes guest points. A tie does not count." : "Meet the goal and finish the match. Either place counts."}</p>
    </section>
  </Sheet>;
}

export function GoalTracker({ status, rush, showMargin=false }: { status: StageStatus; rush?: RushState; showMargin?:boolean }) {
  const [open, setOpen] = useState(false);
  const { stage, goal } = status;
  const boss = stage.arena || isSoul(stage);
  return <>
    <button type="button" aria-haspopup="dialog" data-sfx="modal-open" className="stage-tracker"
      aria-label={stage.title + ". " + goal.label + ". " + goal.progress + ". View stage details."}
      onClick={() => setOpen(true)} data-complete={goal.done} title={goal.label + ". View stage details"}>
      <Pin id={stops[stage.id][0]} /><span>{boss ? "Boss guide" : goal.label}</span>
      {(!boss || showMargin) && <strong>{goal.progress}</strong>}
    </button>
    {open && <StageGuide stage={stage} status={status} rush={rush} close={() => setOpen(false)} />}
  </>;
}

// Match the map lettering without depending on a baked list of stage names.
export function StageLettering({title}:{title:string}){
  const width=textWidth(title);
  let path="";
  letterPixels(title,0,0,(x,y)=>{path+="M"+x+" "+y+"h1v1h-1z";});
  return <svg aria-hidden="true" className="stage-lettering" viewBox={`0 0 ${width} 9`}
    shapeRendering="crispEdges" style={{aspectRatio:width+"/9"}}>
    <path fill="currentColor" d={path} />
  </svg>;
}

export function StageFinish({ status }: { status: StageStatus }) {
  const { stage, goal } = status;
  const outcome = !goal.done ? 2 : status.remaining ? 0 : 1;
  const title = !goal.done ? "Try again" : outcome ? "All clear!" : "Stage clear!";
  return <header className="stage-finish" data-venue={stage.id}>
    <h2 id="final-results-heading" aria-label={stage.title + ". " + title}>
      <StageLettering title={stage.title} />
      <span className="stage-sign" style={{ backgroundPositionY: outcome * 100 / (STAGES.length + 2) + "%" }} />
    </h2>
  </header>;
}

// Leave clues on the untimed results screen between the three encounters.
// No extra interruption on a retry, a replay or an out-of-order old save.
const trailNotes: Partial<Record<StageId,string>> = {
  hills: "Two streaks of gold cross the sky above the picnic.",
  creek: "Rick saw one vanish into the clouds. The other went over the woods.",
  shore: "A flock of birds scatters above the grove.",
  clouds: "Above the clouds, Kirby catches sight of the second glint of gold.",
  cay: "A streak of scorched grass ends at the footpath.",
  pier: "Coo saw someone pick up a piece of gold on the path to the castle.",
  gate: "Waddle Doo opens the sluice. The water drops below the mouth of the tunnel.",
  clock: "The pumps stop. Kirby hears three knocks against the pipe.",
  city: "The pipe ends at a tear in the tunnel wall. Kirby leans in to knock back.",
};

export function StageRewards({ report, status }: { report: SoloPostgameReport; status: StageStatus | null }) {
  const { newPrizes, previouslyCleared } = report;
  const { show } = useSouvenirs();
  if (!status && !newPrizes.length) return null;
  const next = status?.remaining;
  const note = status?.goal.done && !previouslyCleared && next?.number === status.stage.number + 1
    && status.stage.rivals[0] === STAGES[status.stage.number - 1]?.rivals[0] && trailNotes[status.stage.id];
  const awards = status ? prizesForStage(status.stage.id).map(item => item.key) : [];
  const prizes = [...awards.filter(key => newPrizes.includes(key)), ...newPrizes.filter(key => !awards.includes(key))];
  return <section className="stage-results" aria-label="Goals and rewards">
    {status && <div className="stage-result">
      <button className="result-pin" type="button" aria-haspopup="dialog" data-sfx="modal-open"
        aria-label={"View " + status.stage.title + " pin"} onClick={() => show(awards[0])}>
        <Pin id={stops[status.stage.id][0]} />
      </button>
      <div>
        {status.goal.done && <strong className="stage-achievement">{stops[status.stage.id][1]}</strong>}
        <h3>{status.goal.label} {(!status.goal.done && status.goal.kind==="win" && !status.goal.bonus && status.goal.value===0)
          ? null : <span>{status.goal.progress}</span>}</h3>
        <p>{!status.goal.done ? retryAdvice(status)
          : !next && !previouslyCleared ? "Boss Rush unlocked! Find it on the campaign map."
          : !next ? "You cleared all twelve stages!"
          : previouslyCleared ? "Stage complete!"
          : status.stage.id === "keep" && next.world === 2 ? "Hold right at the edge of Whispy’s grove to reach World 2."
          : status.stage.id === "peak" && next.world === 3 ? "The guards are opening the sewer gate below the cliff."
          : next.id === "dark" ? "Follow the rift at the end of Moonflow Sewers to Magolor."
          : (next.world !== status.stage.world ? "World " + next.world + " · " : "") + next.title + " is open!"}</p>
      </div>
    </div>}
    {note && <p className="stage-note">
      <svg aria-hidden="true" viewBox="0 0 20 14" shapeRendering="crispEdges">
        <path fill="#572348" d="M0 0h20v14H0z"/>
        <path fill="#ffedb8" d="M1 1h18v12H1z"/>
        <path fill="#fffef5" d="M1 1h18L10 8z"/>
        <path fill="none" stroke="#d78654" d="m1 2 9 6 9-6M1 12l7-5m4 0 7 5"/>
        <path fill="#cc305a" d="M8 6h4v4H8z"/>
        <path fill="#ff99a6" d="M9 6h2v2H9z"/>
      </svg>
      {note}
    </p>}
    {newPrizes.length > 0 && <div className="stage-unlocks">
      <strong>{newPrizes.length === 1 ? "New reward" : "New rewards"}</strong>
      {prizes.map(key => {
        const prize = souvenirByKey(key);
        const label = prize && "View " + prize.label + " in Collection";
        return prize && <button key={key} type="button" aria-haspopup="dialog" aria-label={label}
          title={label} onClick={() => show(key)} data-sfx="modal-open">
          <PrizeArt item={prize} />{prize.label}
        </button>;
      })}
    </div>}
  </section>;
}
