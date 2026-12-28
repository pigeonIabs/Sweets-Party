import { owns, prizeForAchievement, type Souvenir } from "../game/souvenirs";
import { available, nextStage } from "../game/campaign";
import { stageById } from "../game/stages";
import { stops } from "../game/pinBook";
import { PrizeArt } from "../campaign/Prizes";
import { memo, useEffect, useLayoutEffect, useRef, useMemo, useState, type KeyboardEvent, type MouseEvent } from "react";
import {
  SOLO_ACHIEVEMENTS,
  unlockedSoloAchievements,
  type SoloAchievement,
  type SoloProgress,
} from "../game/soloExperience";
import "./AchievementGallery.css";
import { useVisualMotion } from "./useVisualMotion";

import { mural, cuts, BOARD_WIDTH, BOARD_HEIGHT, scale, FLIGHT_MS, type Cut, type Placements, type Tile } from "../cottage/jigsaw";
const ACHIEVEMENT_ART_SOURCE = "https://www.newgrounds.com/art/view/rk-d/kirby-30th-anniversary-orange-ocean";
const ACHIEVEMENT_ART_LICENSE = "https://creativecommons.org/licenses/by-nc-sa/3.0/";
type Target={slot:number;loose:boolean};
const frameSize=204;

export function pieceDetails(goal: SoloAchievement, progress: SoloProgress, fitted: boolean) {
  const prize = prizeForAchievement(goal.id);
  const reward = prize ? (owns(progress, prize) ? "Earned " : "Unlocks ") + prize.label : "";
  // A piece imported from an older campaign does not clear its replacement.
  const kept = fitted && ((goal.group === "campaign" && !goal.isUnlocked(progress)) || progress.keptPieces?.includes(goal.id));
  const stage = prize?.source.kind === "stage" && stageById(prize.source.id);
  const hidden = stage && !available(progress.stages, stage) && !owns(progress, prize!);
  const title = hidden ? "Campaign stage " + stage.number : goal.title;
  const description = hidden ? "Clear stage " + nextStage(progress.stages).number + " first." : goal.description;
  const status = kept ? "Piece kept · " + goal.progressLabel(progress)
    : fitted ? "Piece fitted" : goal.progressLabel(progress);
  return { title, description, prize: hidden ? undefined : prize, reward, status,
    summary: reward && !hidden ? status + " · " + reward : status };
}

function useMural(){
  const [ready,set]=useState(mural.naturalWidth>0);
  useEffect(()=>{
    if(mural.naturalWidth) set(true);
    else {
      const loaded=()=>set(true);
      mural.addEventListener("load",loaded);
      return ()=>mural.removeEventListener("load",loaded);
    }
  },[]);
  return ready;
}

// Only the notification and the active focus ring use the 2D canvas.
// The pieces, their shadows and the grooves beneath them render in WebGL.
function printPiece(ctx:CanvasRenderingContext2D, {path}:Cut) {
  ctx.save();
  ctx.translate(-.7,4);
  ctx.fillStyle="#7a3b27";
  ctx.shadowColor="#4a211da6"; ctx.shadowBlur=5; ctx.shadowOffsetX=-3; ctx.shadowOffsetY=4;
  ctx.fill(path);
  ctx.restore();
  ctx.save();
  ctx.clip(path);
  ctx.drawImage(mural,0,0,BOARD_WIDTH,BOARD_HEIGHT);
  ctx.restore();
  ctx.lineJoin="round";
  ctx.strokeStyle="#fff4dada";
  ctx.lineWidth=2.4;
  ctx.stroke(path);
}

const SinglePiece=memo(function SinglePiece({slot,highlight}:{
  slot:number; highlight?:"loose"|"home"
}){
  const ref=useRef<HTMLCanvasElement>(null),cut=cuts[slot],ready=useMural();
  useLayoutEffect(()=>{
    if(!ready)return;
    const ctx=ref.current!.getContext("2d")!;
    ctx.clearRect(0,0,frameSize,frameSize);
    ctx.save();
    ctx.translate(frameSize/2-cut.cx,frameSize/2-cut.cy);
    if(highlight){
      ctx.fillStyle=highlight==="home" ? "#fff69a78" : "#fff79955";
      ctx.fill(cut.path);
      ctx.shadowColor="#ffad27";
      ctx.shadowBlur=8;
      ctx.lineWidth=5;
      ctx.lineJoin="round";
      ctx.strokeStyle="#fffbb5";
      ctx.stroke(cut.path);
    } else printPiece(ctx,cut);
    ctx.restore();
  },[ready,cut,highlight]);
  const {home,loose,turn}=cut;
  const point=highlight==="loose" ? loose : home;
  const style={
    width:frameSize*scale/19.6+"%",
    left:point.x/19.6+"%",top:point.y/11.2+"%",
  };
  if(highlight) return <canvas ref={ref} className="puzzle-highlight" aria-hidden="true"
    width={frameSize} height={frameSize}
    style={{...style,rotate:highlight==="loose" ? turn+"rad" : undefined}}/>;
  return <canvas ref={ref} aria-hidden="true" className="achievement-toast__piece"
    width={frameSize} height={frameSize}/>;
});

// Keep the cut and its socket visible together, even at opposite ends
// of the tray. Work in the local coordinates of the recessed puzzle.
function positionGoal(label:HTMLElement,tile:Tile,at:Target) {
  const tray=label.parentElement!, w=tray.clientWidth,h=tray.clientHeight;
  const width=label.offsetWidth,height=label.offsetHeight;
  const x=width/2,y=height/2,m=w*.014;
  const stamp={x:w*.058,y:h*.103};
  const toScreen=({x,y}:Cut["loose"])=>({x:x*w/1960,y:y*h/1120});
  const locked=tile.seated ? [toScreen(tile.home)] : [toScreen(tile.home),toScreen(tile.loose)];
  const p=locked[at.loose ? 1 : 0] ?? locked[0];
  let best=Infinity, left=p.x, top=p.y;
  const nearbyX=locked.flatMap(q=>[q.x-x-stamp.x,q.x+x+stamp.x]);
  const nearbyY=locked.flatMap(q=>[q.y-y-stamp.y,q.y+y+stamp.y]);
  for(const u of [p.x,...nearbyX,0,w]){
    for(const v of [p.y,...nearbyY,h,0]){
      const a=Math.max(m+x,Math.min(w-m-x,u)),b=Math.max(m+y,Math.min(h*.91-y,v));
      let cost=Math.hypot(a-p.x,b-p.y);
      for(const q of locked){
        const overlapX=Math.max(0,x+stamp.x-Math.abs(a-q.x));
        const overlapY=Math.max(0,y+stamp.y-Math.abs(b-q.y));
        cost+=overlapX*overlapY;
      }
      if(cost<best){
        best=cost;
        left=a;
        top=b-y;
      }
    }
  }
  label.style.setProperty("--anchor",left+"px");
  label.style.setProperty("--baseline",top+"px");
}

function focusSlot(root:HTMLElement,slot:number){
  root.querySelector<HTMLButtonElement>(`button[data-cut="${slot}"]`)?.focus({preventScroll:true});
}

export const AchievementGallery = memo(function AchievementGallery(props: {
  active: boolean;
  goalRequest: { id: string } | null;
  progress: SoloProgress;
  revealIds: string[];
  onRevealed: (achievementIds: string[]) => void;
  onPlace: (state:Placements)=>void;
}) {
  const { active, progress, revealIds, onRevealed } = props;
  const loaded=useMural();
  const unlocked = useMemo(() => new Set(unlockedSoloAchievements(progress).map((a) => a.id)), [progress]);
  const goals = useMemo(() => {
    const bySlot: SoloAchievement[] = [];
    for (const goal of SOLO_ACHIEVEMENTS) bySlot[progress.achievementPuzzleSlots[goal.id]] = goal;
    return bySlot;
  }, [progress.achievementPuzzleSlots]);

  const { enabled } = useVisualMotion();
  const [flight, setFlight] = useState<string[]>([]);
  useLayoutEffect(() => {
    // An edit can put a piece back on the tray before its flight has ended.
    if (flight.some(id => !revealIds.includes(id))) setFlight([]);
  }, [flight, revealIds]);
  const [pinned, pin] = useState<Target | null>(null);
  const [hover, peek] = useState<Target | null>(null);
  const [cursor, setCursor] = useState(0);
  const gallery = useRef<HTMLElement>(null);
  const lastRequest = useRef<typeof props.goalRequest>(null);
  useEffect(() => {
    const request = props.goalRequest;
    if (!active || !request || !gallery.current || request === lastRequest.current) return;
    if (flight.length || revealIds.length) return;
    const slot = progress.achievementPuzzleSlots[request.id];
    if (slot === undefined) return;
    lastRequest.current = request;
    focusSlot(gallery.current, slot);
    peek(null);
    pin({ slot, loose: false });
  }, [active, flight, progress, props.goalRequest, revealIds]);
  const step = Math.min(295, 1700 / Math.max(flight.length - 1, 1));
  const tiles = useMemo(() => cuts.map((cut) => {
    const key = goals[cut.slot].id;
    return { ...cut, seated: unlocked.has(key) && !revealIds.includes(key), order: flight.indexOf(key) };
  }), [goals, unlocked, revealIds, flight]);

  // Wait for the camera. Once a batch starts, finish it even on the return
  // trip, and leave any newly earned pieces on the wood until their turn.
  useEffect(() => {
    if (!active) {
      pin(null);
      peek(null);
      return;
    }
    if (!loaded || flight.length || !revealIds.length) return;
    const ready = revealIds.filter((key) => unlocked.has(key));
    if (!ready.length) return;
    if (enabled) setFlight(ready);
    else onRevealed(ready);
  }, [active, loaded, unlocked, revealIds, enabled, flight, onRevealed]);

  useEffect(() => {
    if (!flight.length) return;
    const settle = () => {
      onRevealed(flight);
      setFlight([]);
    };
    if (!enabled) return settle();
    const timer = window.setTimeout(settle, FLIGHT_MS + (flight.length - 1) * step + 50);
    return () => window.clearTimeout(timer);
  }, [flight, enabled, step, onRevealed]);

  const complete = unlocked.size === goals.length && !revealIds.length;
  const target = active && !flight.length ? hover ?? pinned : null;
  const goal = target && goals[target.slot];
  const label=useRef<HTMLElement>(null);
  const toggle = (next: Target | null) => pin((old) => old?.slot === next?.slot ? null : next);

  const slot=target?.slot;
  useLayoutEffect(()=>{
    const element=label.current;
    if(!target || !element)return;
    const place=()=>positionGoal(element,tiles[target.slot],target);
    const observer=new ResizeObserver(place);
    observer.observe(element);
    observer.observe(element.parentElement!);
    place();
    return ()=>observer.disconnect();
  },[target,tiles]);

  useLayoutEffect(()=>{
    props.onPlace({tiles,step,start:performance.now()});
  },[props.onPlace,tiles,step]);

  function locate(event:MouseEvent<HTMLCanvasElement>):Target|null{
    if(!active || flight.length)return null;
    const canvas=event.currentTarget, rect=canvas.getBoundingClientRect();
    const x=(event.clientX-rect.x)*1960/rect.width,y=(event.clientY-rect.y)*1120/rect.height;
    const ctx=canvas.getContext("2d")!;
    for(let index=tiles.length-1;index>=0;index--){
      const cut=tiles[index], loose=!cut.seated;
      for(const atRest of loose ? [true,false] : [false]){
        const p=atRest ? cut.loose : cut.home;
        if(Math.abs(p.x-x)>108||Math.abs(p.y-y)>108)continue;
        const a=atRest ? cut.turn : 0, c=Math.cos(a)/scale, s=Math.sin(a)/scale;
        const hit=ctx.isPointInPath(cut.path, cut.cx+c*(x-p.x)+s*(y-p.y), cut.cy+c*(y-p.y)-s*(x-p.x));
        if(hit)return {slot:cut.slot,loose:atRest};
      }
    }
    return null;
  }

  const details = goal && pieceDetails(goal, progress, unlocked.has(goal.id));

  function handleKey(event: KeyboardEvent<HTMLDivElement>) {
    const seat=Number((event.target as HTMLButtonElement).dataset.cut);
    if (!Number.isInteger(seat) || event.altKey || event.metaKey || event.ctrlKey) return;
    const {row,cx,first,count}=cuts[seat];
    if(event.key==="Escape" && pinned){
      event.stopPropagation();
      pin(null);
      peek(null);
    } else if(event.key==="ArrowUp" || event.key==="ArrowDown"){
      const nextRow=row+(event.key==="ArrowUp" ? -1 : 1);
      const adjacent=cuts.filter(cut=>cut.row===nextRow);
      if(adjacent.length){
        const nearest=adjacent.reduce((a,b)=>Math.abs(a.cx-cx)<Math.abs(b.cx-cx) ? a : b);
        focusSlot(event.currentTarget,nearest.slot);
      }
    } else if(event.key==="Home" || event.key==="End"){
      focusSlot(event.currentTarget,event.key==="Home" ? first : first+count-1);
    } else if(event.key==="ArrowLeft" || event.key==="ArrowRight"){
      focusSlot(event.currentTarget,seat+(event.key==="ArrowLeft" ? -1 : 1));
    } else return; // Native buttons handle Enter and Space.
    event.preventDefault();
  }
  return (
    <section ref={gallery} className="tray-puzzle" inert={!active} aria-label="Achievement puzzle">
      <canvas className="puzzle-picture" width="1" height="1" aria-hidden="true"
        style={{cursor:hover?"pointer":"default"}}
        onPointerMove={event=>{
          if(event.pointerType==="touch")return;
          const item=locate(event);
          if(item?.slot!==hover?.slot||item?.loose!==hover?.loose)peek(item);
        }}
        onPointerLeave={()=>peek(null)}
        onClick={event=>{
          const item=locate(event);
          if(item) focusSlot(event.currentTarget.parentElement!,item.slot);
          if(event.nativeEvent instanceof PointerEvent && event.nativeEvent.pointerType==="touch")peek(null);
          toggle(item);
        }}
      />
      {slot!=null && <SinglePiece slot={slot} highlight="home"/>}
      {slot!=null && !unlocked.has(goals[slot].id) && <SinglePiece slot={slot} highlight="loose"/>}
      <div role="group" className="puzzle-seats" onKeyDown={handleKey} onBlur={()=>peek(null)}
        aria-label={`${unlocked.size} of ${goals.length} achievements complete. Use the arrow keys to explore and Enter to pin a goal.`}>
        {active && goals.map((item,index)=>{
          const info = pieceDetails(item, progress, unlocked.has(item.id));
          return (
          <button type="button" key={index} data-cut={index}
            style={{left:cuts[index].home.x/19.6+"%",top:cuts[index].home.y/11.2+"%"}}
            aria-label={`${info.title}. ${info.description} ${info.summary}`}
            aria-pressed={pinned?.slot===index} tabIndex={cursor===index?0:-1}
            onFocus={event=>{
              setCursor(index);
              if(event.currentTarget.matches(":focus-visible"))peek({slot:index,loose:false});
            }}
            onClick={()=>toggle({slot:index,loose:false})}/>
        );})}
      </div>
      {active && (
        <div className="puzzle-imprint">
          <a href={ACHIEVEMENT_ART_SOURCE} target="_blank" rel="noreferrer">Orange Ocean by RK-d</a>
          <a href={ACHIEVEMENT_ART_LICENSE} target="_blank" rel="noreferrer">CC BY-NC-SA 3.0</a>
        </div>
      )}
      {active && complete && <strong className="puzzle-complete" role="status">The picture is complete!</strong>}
      {goal && details && (
        <aside className="puzzle-goal" role="status" ref={label}>
          <strong>{details.title}</strong>
          <span>{details.description}</span>
          {details.prize && <span className="puzzle-reward"><PrizeArt item={details.prize} />
            {details.reward}
          </span>}
          <em>{details.status}</em>
        </aside>
      )}
    </section>
  );
});

export function AchievementToast(props: { count: number; reward?: Souvenir; achievement?: SoloAchievement; pieceIndex: number }) {
  const { count, reward, achievement } = props;
  const pieces = count === 1 ? "1 puzzle piece" : count + " puzzle pieces";
  const stage = reward?.source.kind === "stage" && stageById(reward.source.id);
  const label = stage ? stops[stage.id][1]
    : reward?.kind === "pin" ? "New pin" : reward ? "New reward" : count > 1 ? "Achievements" : "Achievement complete";
  return (
    <aside className="achievement-toast" role="status" aria-live="polite">
      {reward ? <span className="toast-art"><PrizeArt item={reward} /></span> : <SinglePiece slot={props.pieceIndex} />}
      <div>
        <small>{label}</small>
        <strong>{reward?.label ?? (count > 1 ? pieces + " earned" : achievement?.title)}</strong>
        <span>{!reward ? "Visit the puzzle by the bed." : !count ? "Added to your collection."
          : pieces + " earned · " + (reward.kind === "pin" ? "Wear it in Collection." : "Added to Collection.")}</span>
      </div>
    </aside>
  );
}
