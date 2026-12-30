import { useLayoutEffect, useRef, type ReactNode, type RefObject } from "react";
import { stageById, type Stage, type StageId } from "../../game/stages";
import type { SoloProgress } from "../../game/soloExperience";
import { CampaignPath, locationOf, stageAt } from "./campaignPath";
import { mountPreview } from "./preview";
import { isPassage, type Place } from "./routes";
import { Tour } from "./tour";
import { trailFrame } from "./camera";
import { paintDraft } from "./paint";
import { loadDraftImages } from "./sprites";
import { useVisualMotion } from "../../components/useVisualMotion";
import { useGameSfx } from "../../components/GameSfx";

export function DraftScenery({stage}:{stage:Stage}){
  const canvas=useRef<HTMLCanvasElement>(null);
  const {theme}=useVisualMotion();
  const {place,index}=locationOf(stage);
  useLayoutEffect(()=>{
    const element=canvas.current!;
    const out=element.getContext("2d");
    if(!out)return;
    let disposed=false;
    let observer:ResizeObserver|undefined;
    loadDraftImages(place,theme==="dark").then(art=>{
      if(disposed)return;
      const scene=new Tour(place,()=>{},true);
      scene.load(place,index);
      scene.night=theme==="dark";
      observer=new ResizeObserver(([entry])=>{
        const {width,height}=entry.contentRect;
        if(!width||!height)return;
        const {w,h}=trailFrame(width/height,width>=960);
        scene.resize(w,h);
        paintDraft(out,art,scene);
      });
      observer.observe(element);
    }).catch(error=>{if(!disposed)console.error(error);});
    return ()=>{disposed=true;observer?.disconnect();};
  },[place,index,theme]);
  return <canvas ref={canvas} className="draft-scenery" aria-hidden="true" />;
}

export type MapVisit = {
  tools:ReactNode;
  reveal?:StageId;
  albumVisit?:StageId;
  onLocated?:()=>void;
  paused:boolean;
  onSeen:()=>void;
  night:boolean;
  setNight:(night:boolean)=>void;
};

export type Travel = { worlds:()=>void; go:(stage:Stage,enter:boolean)=>void; passage:()=>void };
type Props = {
  stage:Stage;
  visit:MapVisit;
  saved?:Stage;
  progress:SoloProgress;
  paused:boolean;
  volume:number;
  controls:RefObject<Travel|null>;
  onSelect:(stage:Stage)=>void;
  onEnter:(stage:Stage)=>void;
  onBack:()=>void;
  onPassage:(label:string)=>void;
  onDoor:(stage:Stage|undefined)=>void;
  onMenu:()=>void;
};

export default function CampaignTrail(props:Props){
  const {play,prepareVoid}=useGameSfx();
  const root=useRef<HTMLDivElement>(null);
  const latest=useRef(props);
  const syncProgress=useRef<()=>void>(null);
  useLayoutEffect(()=>{
    latest.current=props;
    syncProgress.current?.();
  });
  useLayoutEffect(()=>{
    const initial=latest.current;
    const map=new CampaignPath(initial.progress,initial.saved,
      stage=>{
        // The player can choose a different door while an entry is paused.
        if(!latest.current.visit.albumVisit)latest.current.onEnter(stage);
      });
    let lastPlace:Place|undefined, lastDoor=-1;
    function update(s:Tour,force=false){
      if(s.event||s.actor.trip){
        if(lastDoor>=0){
          lastDoor=-1;
          latest.current.onDoor(undefined);
          latest.current.onPassage("");
        }
        return;
      }
      // An explicit trip from the book waits for any door animation.
      // Ordinary stage changes while walking never move the player.
      const target=stageById(latest.current.visit.albumVisit);
      if(target){
        const destination=locationOf(target);
        if(map.canVisit(destination.place))s.load(destination.place,destination.index);
        latest.current.visit.onLocated?.();
        lastDoor=-1;
      }
      const place=s.route.id,index=s.near;
      if(!force&&lastPlace===place&&lastDoor===index)return;
      const current=latest.current;
      const door=stageAt(place,index);
      current.onDoor(door);
      const dest=door??(place!==lastPlace?stageAt(place,place==="void"?1:0):undefined);
      lastPlace=place;lastDoor=index;
      if(dest&&current.stage.id!==dest.id)current.onSelect(dest);
      const passage=index>=0&&isPassage(s.route,index);
      current.onPassage(!passage?"":s.gateLocked?s.gateHint:s.portalLocked?"Clear Door 3":place==="void"?"Return":"Enter");
    }
    const dispose=mountPreview(root.current!,"grove",()=>latest.current.onBack(),{
      mount(s,worlds,refreshWorlds){
        syncProgress.current=()=>{
          const current=latest.current;
          const changed=map.progress.stages!==current.progress.stages||map.saved!==current.saved;
          map.progress=current.progress;
          map.saved=current.saved;
          if(!changed)return;
          // A paused door reveal or warp still carries the old unlock state.
          if(s.event||!map.canVisit(s.route.id)){
            const stage=map.mount(s,current.stage);
            if(stage.id!==current.stage.id)current.onSelect(stage);
          }else{
            map.sync(s);
            if(s.actor.x>s.end)s.load(s.route.id,s.bossDoor);
          }
          update(s,true);
          refreshWorlds();
        };
        const stage=map.mount(s,initial.stage,initial.visit.reveal);
        if(s.clue?.kind==="pipe")prepareVoid();
        lastPlace=s.route.id;
        if(stage.id!==initial.stage.id)initial.onSelect(stage);
        if(initial.visit.reveal)initial.visit.onSeen();
        initial.controls.current={
          worlds,
          go(item,enter){
            if(s.event||s.actor.trip)return;
            const {place,index}=locationOf(item);
            if(!map.canVisit(place))return;
            if(s.route.id!==place||!enter)s.load(place,index);
            if(enter)s.enter(index);
          },
          passage(){if(s.near>=0&&isPassage(s.route,s.near))s.enter(s.near);},
        };
      },
      update,
      paused:()=>latest.current.paused||latest.current.visit.paused,
      volume:()=>latest.current.volume,
      knock:(volume,signal)=>play("story-knock",{volume,signal}),
      night:()=>latest.current.visit.night,
      setNight:value=>latest.current.visit.setNight(value),
      menu:()=>latest.current.onMenu(),
    });
    return ()=>{
      initial.controls.current=null;
      syncProgress.current=null;
      dispose();
    };
  },[play,prepareVoid]);
  return <div className="campaign-trail" ref={root}/>;
}
