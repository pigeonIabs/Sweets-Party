import { useLayoutEffect, useRef, useState } from "react";
import { useGameSfx, type GameSfxCue } from "../components/GameSfx";
import { useVisualMotion } from "../components/useVisualMotion";
import { DropPouch } from "../components/DropPouch";
import { hammerDeflected, type CrownAttack, type CrownBattle, type CrownMove } from "../game/crown";
import type { GameSnapshot } from "../game/types";
import { ingredientArt } from "../game/assets";
import { CrownCanvas } from "./CrownCanvas";
import { texture } from "./crownArt";
import { paintActors } from "./crownActors";
import { groveActorPitch } from "./groveFloor";
import { useGroveScene } from "./groveScenery";
import { impact, markAttack } from "./crownAttacks";
import { locate, type Targets } from "./crownTargets";

const cues: Record<CrownAttack,[GameSfxCue,number]> = {
  apple:["crown-apple",0], gust:["crown-wind",0], roots:["crown-root",0],
  raid:["crown-dee",.12], hammer:["crown-metal",.345], slash:["crown-blade",.16],
  tornado:["crown-wind",.08], launch:["crown-metal",.32],
};
const now=()=>performance.now()/1000;
type Release={move:CrownMove;start:number;outgoing?:Targets};
export function CrownEffects({game,battle}:{game:GameSnapshot;battle:CrownBattle}) {
  const {play}=useGameSfx();
  const {enabled}=useVisualMotion();
  const scenery=useGroveScene();
  const previous=useRef({game,battle});
  const marks=useRef<Targets|undefined>(undefined);
  const actionBox=useRef<DOMRect|null>(null);
  // A result ends the warning in this render. Keep the overlay alive
  // through contact even if auto-pass already gave the rival its turn.
  const [release,setRelease]=useState<Release>();
  useLayoutEffect(()=>{
    if(!release)return;
    const timer=window.setTimeout(()=>setRelease(undefined),1600);
    return ()=>window.clearTimeout(timer);
  },[release]);
  const reaction=useRef({
    appleRound:-1, appleAge:-1, appleTime:-100,
    strike:-100,pick:-100,order:-100,orderRound:-1,
    hurt:[-100,-100,-100],freed:[-100,-100,-100],
  });
  const move=battle.fight.move;
  useLayoutEffect(()=>{
    const last=previous.current;
    const old=last.battle.fight.move;
    const same=last.battle.fight.round===battle.fight.round;
    const event=reaction.current;
    const start=now();
    if(same && move?.result && !old?.result) {
      if(enabled)setRelease({move,start,outgoing:move.kind==="roots" ? undefined : marks.current});
      if(move.result.outcome!=="cancel") {
        const [cue,delay]=cues[move.kind];
        play(cue,{delay:enabled?delay:0,volume:.77,pitch:move.kind==="tornado"?.67:1});
        if(move.result.outcome==="safe")play("crown-parry",{delay:enabled?.57:0,volume:.74});
        if(move.kind!=="roots")move.result.chips?.forEach(chip=>texture(ingredientArt(chip.type)));
      }
    }
    for (let seat=0;seat<game.players.length;seat++) {
      if (battle.party) {
        if (game.players[seat].score<=last.game.players[seat].score) continue;
        if (seat===0) {
          // React to the scoring placement without tracking a second score.
          const hit = battle.fight.arena==="summit" && game.turnPlacements.at(-1)?.targetPlayerUid===game.players[2].uid ? 2 : 1;
          event.hurt[hit]=start;
          play("void-hit",{volume:.45,pitch:1.21});
        } else {
          event.strike=start;
          play("void-strike",{volume:.43});
        }
        continue;
      }
      if(battle.hp[seat]>=last.battle.hp[seat])continue;
      event.hurt[seat]=start;
      if(seat===0)event.strike=start;
      if(!battle.hp[seat]) {
        event.freed[seat]=start;
        play("crown-link");
      } else play(seat===0?"void-strike":"void-hit",{volume:.58,pitch:battle.fight.arena==="grove"?1.48:1.11});
    }
    if(game.currentPlayerIndex && game.drawActionsTaken>last.game.drawActionsTaken)event.pick=start;
    if(!same)marks.current=undefined;
    previous.current={game,battle};
    // The snare is attached to the chip. It needs neither viewport
    // coordinates nor a full-screen overlay while the player is choosing.
    if(move?.kind==="roots")return;
    const table=document.querySelector(".cottage-app[data-crown] .adaptive-table");
    const hud=document.querySelector(".cottage-app[data-crown] .crown-hud");
    const actors=hud?.querySelector(".crown-actors");
    const action=hud?.querySelector(".crown-action");
    function measure() {
      if(move)marks.current=locate(game,move,marks.current);
      if(action)actionBox.current=action.getBoundingClientRect();
      // A still canvas doesn't have a frame loop. Redraw after a layout
      // change so the warning follows its chip even on a scrolled phone.
      if(!enabled)action?.dispatchEvent(new Event("crown-redraw"));
    }
    measure();
    const resize=new ResizeObserver(measure);
    if(table)resize.observe(table);
    if(hud)resize.observe(hud);
    window.addEventListener("resize",measure);
    window.addEventListener("scroll",measure,true);
    table?.addEventListener("animationend",measure);
    actors?.addEventListener("crown-resize",measure);
    return ()=>{
      resize.disconnect();
      window.removeEventListener("resize",measure);
      window.removeEventListener("scroll",measure,true);
      table?.removeEventListener("animationend",measure);
      actors?.removeEventListener("crown-resize",measure);
    };
  },[game,enabled,play]);
  return <>
    <CrownCanvas className="crown-actors" arena={battle.fight.arena}
      scale={(w,h)=>battle.fight.arena==="grove" ? groveActorPitch(w,h/3) : h/174}
      draw={frame=>{
        // Keep the stage bottom fixed as the grove camera moves closer.
        frame.c.translate(0,frame.h-174);
        const r=reaction.current;
        // The table mounts behind the entrance story. Start this order
        // on its first visible frame, including after a skipped entrance.
        if(move?.kind==="raid" && battle.defending && !move.result && r.orderRound!==battle.fight.round) {
          if(frame.motion && frame.c.canvas.closest("[data-crown-entry]"))return;
          r.orderRound=battle.fight.round;
          r.order=now();
        }
        const elapsed=(v:number)=>frame.motion?now()-v:99;
        paintActors({...frame,h:174},battle,{
          scenery,spares:game.recipeDeck.length,
          released:release?.move,age:elapsed(release?.start??-100),strike:elapsed(r.strike),turn:game.currentPlayerIndex,
          order:elapsed(r.order),fruitSide:release?.outgoing?.apple.side,
          pick:elapsed(r.pick),hurt:r.hurt.map(elapsed),freed:r.freed.map(elapsed),
        });
      }} />
    {battle.fight.arena==="grove" && <DropPouch game={game} setting="grove" scene={scenery}/>}
    {move?.kind!=="roots" && <CrownCanvas className="crown-action"
      active={Boolean(release || (move && !move.result && battle.defending && !battle.result))}
      scale={(w,h)=>battle.fight.arena==="grove"
      ? Math.max(1,w/1280,h/720) : Math.max(1,Math.min(w/860,h/472))}
      draw={({c,motion,t,w,h,night})=>{
        const event=release;
        const d=event?now()-event.start:Infinity;
        if((!motion || !event) && (!move || move.result))return;
        const box=actionBox.current ?? (actionBox.current=c.canvas.getBoundingClientRect());
        if(!box.width || !box.height)return;
        c.scale(w/box.width,h/box.height);
        c.translate(-box.x,-box.y);
        if(event?.outgoing && d<1.53 && motion)impact(c,event.move,event.outgoing,d,night,t);
        if(move && !move.result && battle.defending && !battle.result && !hammerDeflected(game,move)) {
          if(!marks.current || (move.recipe && document.querySelector(".cu .c11.is-swapping"))) {
            marks.current=locate(game,move,marks.current);
          }
          if(!marks.current)return;
          const reactionState=reaction.current;
          if(move.kind==="apple" && (reactionState.appleRound!==battle.fight.round || reactionState.appleAge!==battle.picks)) {
            if(motion && c.canvas.closest("[data-crown-entry]"))return;
            reactionState.appleRound=battle.fight.round;
            reactionState.appleAge=battle.picks;
            reactionState.appleTime=now();
          }
          markAttack(c,move,marks.current,battle.picks,t,night,
            motion ? (now()-reactionState.appleTime)/.24 : 1);
        }
      }} />}
  </>;
}
