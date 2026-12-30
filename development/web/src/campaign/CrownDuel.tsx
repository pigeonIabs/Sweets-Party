import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ComponentProps, CSSProperties } from "react";
import { useGameSfx } from "../components/GameSfx";
import { useVisualMotion } from "../components/useVisualMotion";
import { attackNames, castleRetryTip, hammerDeflected, moveName, partyWarning, warning, whispyRetryTip, type CrownBattle, type CrownSeat } from "../game/crown";
import { launchForecast } from "../game/partyMoves";
import { raidTime } from "./banquet/courier";
import { magolorHP } from "../game/voidBattle";
import { canEndMakingTurn, canPassBlockedTurn } from "../game/logic";
import type { GameAction, GameSnapshot } from "../game/types";
import type { StageStatus } from "../game/campaign";
import type { SoloPostgameReport } from "../game/soloExperience";
import { Invitations, PartyTotals, StageRewards } from "./StageGoal";
import { CrownSupports } from "./CrownSupports";
import { CrownStory } from "./CrownStory";
import { CrownCanvas } from "./CrownCanvas";
import { CrownEffects } from "./CrownEffects";
import { atmosphere, backdrop, scenery, escargoon, king, knight, loop, rootedTree, shadow, step } from "./crownArt";
import { rootLine, treeGround } from "./groveFloor";
import "./crown.css";

type Props=({part:"field"} & ComponentProps<typeof Field>) | ({part:"battle"} & ComponentProps<typeof Battle>)
  | ({part:"ending"} & ComponentProps<typeof Ending>);
export default function CrownDuel(props:Props) {
  if(props.part==="field")return <Field {...props}/>;
  if(props.part==="ending")return <Ending {...props}/>;
  return <Battle {...props}/>;
}

function Field({battle,enter}:{battle:CrownBattle;enter?:()=>void}) {
  const {theme}=useVisualMotion();
  const arena=battle.fight.arena;
  return <>
    <div className="crown-field" aria-hidden="true" style={{backgroundImage:'url("'+scenery[arena][+(theme==="dark")]+'")'}} />
    {enter && <CrownStory arena={arena} onDone={enter} />}
  </>;
}

function Health({battle,seat,aim,busy}:{
  battle:CrownBattle;seat:0|CrownSeat;aim?:(seat:CrownSeat)=>void;busy?:boolean;
}) {
  const {max,hp,fight}=battle;
  const life=hp[seat];
  const name=seat===0?(battle.rush ? `Rush ${battle.rush.clears.length+1}/3` : "You"):fight.arena==="grove"?"Whispy Woods":seat===1?"King Dedede":"Meta Knight";
  const previous=useRef(life);
  const [change,setChange]=useState({diff:0,id:0});
  useLayoutEffect(()=>{
    const diff=life-previous.current;
    previous.current=life;
    if (diff<0)setChange(old=>({diff,id:old.id+1}));
  },[life]);
  const css={"--life":100*life/max[seat]+"%"} as CSSProperties;
  const freeing=seat!==0 && !life;
  const active=seat===fight.focus && !freeing;
  const text=(seat===0 && battle.rush ? "Your health, " : "")+name+(freeing?" is free":", "+life+" of "+max[seat]+" HP");
  const body=<>
    <span className="crown-health-line">
      {aim && <kbd aria-hidden="true">{freeing?"✓":seat}</kbd>}
      <b>{name}</b>
      {aim && active && <span className="crown-aim">Target</span>}
      <strong>{freeing?"Free":<>{life}<small> / {max[seat]} HP</small></>}</strong>
    </span>
    <span className="crown-meter"><i /><i /></span>
    {change.diff<0 && <em key={change.id} aria-hidden="true">{change.diff}</em>}
  </>;
  if(aim && seat!==0)return <button type="button" className="crown-health" style={css} data-seat={seat} data-freed={freeing}
    aria-pressed={active} aria-label={freeing?text:"Aim at "+text} title={freeing?text:"Aim your sweets at "+name+" ("+seat+")"}
    data-sfx="card" disabled={busy || freeing || !battle.defending} onClick={()=>aim(seat)}>{body}</button>;
  return <div className="crown-health" style={css} data-seat={seat} role="meter" aria-label={text}
    aria-valuemin={0} aria-valuemax={max[seat]} aria-valuenow={life}>{body}</div>;
}

function Tell({battle,game,onAction,busy}:ComponentProps<typeof Battle>) {
  const {enabled}=useVisualMotion();
  const {fight,picks,hp,players}=battle;
  if(battle.result)return <div className="crown-tell" data-state={battle.result==="win"?"safe":"hit"} role="status">
    <span><strong>{battle.result==="win"?"Soul link broken":battle.result==="draw"?"Double knockout":"Knockout"}</strong></span>
    <p>{battle.dealt} damage dealt · {Math.min(battle.taken,battle.max[0])} taken</p>
  </div>;
  const move=fight.move;
  if(!move)return null;
  const {kind,result,due}=move;
  const left=Math.max(0,due-picks);
  if (move.party && fight.arena==="summit") {
    const cut=battle.defending && kind==="slash" && result?.outcome==="hit";
    const end=cut && canEndMakingTurn(game);
    const pass=cut && !end && canPassBlockedTurn(game);
    const catchStill=!enabled && battle.defending && kind==="raid" && move.castle && !result;
    const forecast=launchForecast(fight);
    const picksLeft=Math.max(0,game.drawAllowance-picks);
    const caption = result ? result.outcome==="hit" ? "Landed" : "Safe"
      : kind==="raid" && move.castle && enabled ? "Catch · "+raidTime+"s"
      : move.castle && kind==="launch" ? (move.castle.counter==="locked" ? "Locked in"
        : move.castle.charge===3 ? "2 rivals" : move.castle.charge ? "1 rival" : "Stopped")
      : kind==="slash" || kind==="roots" ? left===1 ? "1 pick" : left+" picks" : "This turn";
    const message=cut ? end ? "Lost 1 pick. Use your tray or end your turn."
      : pass ? "Lost 1 pick. Make tray space or pass."
      : game.turnHand.length ? "Lost 1 pick. Place, store or return your drop."
      : "Lost 1 pick. "+picksLeft+" market "+(picksLeft===1?"pick":"picks")+" left."
      : catchStill ? "Catch this turn, finish your sweet or fill two slots on one of yours. Miss and Dedede gets +1 invitation." : partyWarning(move);
    return <div className="crown-tell" role="status" data-state={result?.outcome ?? "armed"} aria-atomic="true">
      <span><strong>{moveName(move)}</strong>
        {end || pass ? <button type="button" disabled={busy} onClick={()=>void onAction({type:end?"endTurn":"passBlockedTurn"})}>
          {end?"End turn":"Pass"}</button>
          : catchStill ? <button type="button" disabled={busy} onClick={()=>void onAction({type:"resolveCourier",round:fight.round,caught:true})}>Catch</button>
          : <b>{caption}</b>}
      </span>
      <p>{message}</p>
      {forecast && <small className="launch-charge">{forecast}</small>}
    </div>;
  }
  const protectedCard=move.recipe && !players[0].activeRecipes.some(r=>r.instanceId===move.recipe);
  const parried=kind==="slash" && fight.damage[2]>move.startKnight || kind==="launch" && players[0].score-move.startScore>=3;
  const rescued=kind==="raid" && (move.type ? !players[0].reserve.some(ch=>move.marks.includes(ch.id))
    : !move.recipe && !game.market.some(ch=>move.marks.includes(ch.id)));
  const blocked=hammerDeflected(game,move);
  const safe=protectedCard||parried||rescued||blocked;
  let message=warning(move,game);
  if(!result){
    if(protectedCard)message="Sweet finished · The new card is safe";
    else if(parried)message="Attack parried";
    else if(rescued && move.marks.length)message="Chip rescued";
    else if(blocked)message="Hammer deflected";
    else if(kind==="launch") {
      const n=3-(players[0].score-move.startScore);
      message="Deal "+n+(n===3?"":" more")+" damage this turn or take 3";
    } else if(kind==="hammer" && players[1].reserve.length>=3) {
      message="Take a marked chip or take 2 damage";
    }
  }
  const freedSeat=fight.arena==="summit" && (!hp[1]||!hp[2]);
  const caption=result ? result.outcome==="hit"?"Hit":result.outcome==="cancel"?"Broken":"Dodged" : safe?"Safe":left===1?"1 pick":left+" picks";
  return <div className="crown-tell" data-state={result?.outcome??(safe?"safe":"armed")} role="status" aria-atomic="true">
    <span><strong>{attackNames[kind]}</strong><b>{caption}</b></span>
    <p>{freedSeat && result?.outcome==="cancel"?"One rival left · Three picks each":message}</p>
  </div>;
}

function Battle({battle,game,onAction,busy}:{
  battle:CrownBattle;game:GameSnapshot;onAction:(action:GameAction)=>Promise<void>;busy:boolean;
}) {
  const duo=battle.fight.arena==="summit";
  function aim(seat:CrownSeat) {
    if(!busy && battle.defending && battle.hp[seat] && battle.fight.focus!==seat)
      void onAction({type:"aimBoss",seat});
  }
  useEffect(()=>{
    if(battle.party || !duo || !battle.defending)return;
    function target(e:KeyboardEvent) {
      if(e.defaultPrevented || e.repeat || e.metaKey || e.altKey || e.ctrlKey || e.shiftKey ||
        (e.key!=="1"&&e.key!=="2") || document.querySelector("dialog[open]") ||
        (e.target as HTMLElement).closest?.("input,textarea,select,[contenteditable=true],[role=dialog]"))return;
      e.preventDefault();
      aim(e.key==="1"?1:2);
    }
    window.addEventListener("keydown",target);
    return ()=>window.removeEventListener("keydown",target);
  },[battle.party,duo,battle.defending,busy,battle.hp,battle.fight.focus,onAction]);
  return <section className="crown-hud" aria-label={duo?"Tag team battle":"Whispy Woods battle"}>
    <CrownSupports arena={battle.fight.arena}
      rows={game.players.map(p=>p.completedRecipes.length).join("/")+"-"+Number(!!game.recipeDeck.length)}/>
    <CrownCanvas className={duo?"crown-weather hall-lights":"crown-weather grove-weather"} arena={battle.fight.arena}
      scale={(w,h)=>duo?h/360:Math.max(1,w/832,h/500)}
      draw={({c,t,w,h,night})=>atmosphere(c,battle.fight.arena,night,t,w,h)}/>
    <CrownEffects game={game} battle={battle} />
    <div className="crown-player">
      {!battle.party && <Health battle={battle} seat={0} />}
      <Tell battle={battle} game={game} onAction={onAction} busy={busy} />
    </div>
    <div className="crown-rivals">
      {battle.party ? <>
        <Invitations players={battle.players} extra={battle.fight.invitations}/>
        {duo && !game.recipeDeck.length && <small className="castle-empty" role="status">
          Deck empty · Party after someone clears their board and ends their turn.
        </small>}
      </> : <>
        <Health battle={battle} seat={1} aim={duo?aim:undefined} busy={busy} />
        {duo && <Health battle={battle} seat={2} aim={aim} busy={busy} />}
      </>}
    </div>
  </section>;
}

function Ending({battle,status,report,onRematch,onReturnToLobby,onLeaveRoom,busy}:{
  battle:CrownBattle;status:StageStatus;report:SoloPostgameReport|null;
  onRematch:()=>Promise<void>;onReturnToLobby:()=>Promise<void>;onLeaveRoom:()=>Promise<void>;busy:boolean;
}) {
  const won=battle.result==="win";
  const forest=battle.fight.arena==="grove";
  const {play}=useGameSfx();
  const root=useRef<HTMLElement>(null);
  const [story,watch]=useState(won && !report?.previouslyCleared);
  const {remaining}=status;
  const first=won && remaining && !report?.previouslyCleared && remaining.world===status.stage.world+1;
  useLayoutEffect(()=>{
    if(story)return;
    root.current?.focus({preventScroll:true});
    play(won?"victory":"stage-retry",{volume:.65});
  },[story,won,play]);
  if(story)return <CrownStory arena={battle.fight.arena} ending linksAtStart={battle.linksAtStart} onDone={()=>watch(false)} />;
  return <section ref={root} tabIndex={-1} className="crown-ending" data-arena={battle.fight.arena} aria-labelledby="crown-outcome">
    <CrownCanvas arena={battle.fight.arena} scale={(w,h)=>forest?w/340:h/174} className="crown-curtain"
      draw={({c,t,night,w,h})=>{
        if(forest) {
          const scale=Math.min(w/270,h/232);
          const top=Math.round(h-177*scale);
          treeGround(c,w/2,top+rootLine*scale,scale,night);
          rootedTree(c,t,night,{x:w/2,top,scale,face:won?13:9,crowned:!won});
        } else {
          const left=w/2-28, right=w/2+85, floor=h-32, bob=Math.sin(t*3.17);
          backdrop(c,"summit",night,t,floor,.57);
          escargoon(c,left-82,floor+1,1.04,t,night,won?"bow":"list");
          shadow(c,left,floor,36,night);
          shadow(c,right,floor,23+2*bob,night);
          king(c,"stand"+loop(t*4,4),left,floor,1.41,t,night,!won && (battle.party || !!battle.hp[1]));
          knight(c,"wings"+step(t*6,4),right,floor-30+4*bob,1.53,t,night,!won && (battle.party || !!battle.hp[2]));
        }
      }} />
    <h2 id="crown-outcome">
      <small>{won?(first?"World "+status.stage.world+" clear":"Stage clear"):status.stage.title}</small>
      {won?forest?"Whispy is free!":"Two rivals rescued!":battle.result==="draw"?(battle.party?"Tied at the party":"Double knockout"):"The Crown held on"}
    </h2>
    {battle.party ? <PartyTotals players={battle.players}/> :
      <p>{battle.dealt} damage dealt <i>✦</i> {Math.min(battle.taken,battle.max[0])} taken</p>}
    {won && !battle.party && <p className="crown-aftermath">{battle.linksOnWin===battle.linksAtStart
      ? forest ? "Link already broken" : "Both links already broken"
      : forest ? "Whispy’s shard broke" : "Two shards broke"}
      {battle.rush && <> · Magolor has {magolorHP(battle.linksOnWin)} HP</>}</p>}
    {report && <StageRewards report={report} status={!won && battle.party
      ? {...status,stage:{...status.stage,tip:forest ? whispyRetryTip(battle) : castleRetryTip(battle)}} : status} />}
    <div className="crown-actions">
      {won && <button type="button" disabled={busy} onClick={onReturnToLobby}>{first ? forest ? "Back to the grove" : "Open World "+remaining.world : "Stage select"}</button>}
      <button type="button" disabled={busy} onClick={onRematch} data-sfx="stage-play">{won?"Rematch":"Try again"}</button>
      {won?<button type="button" disabled={busy} onClick={()=>watch(true)}>Replay scene</button>
         :<button type="button" disabled={busy} onClick={onReturnToLobby}>Stage select</button>}
      <button type="button" disabled={busy} onClick={onLeaveRoom}>Exit game</button>
    </div>
  </section>;
}
