import { useEffectEvent, useLayoutEffect, useRef } from "react";
import { useVisualMotion } from "../components/useVisualMotion";
import { texture } from "./crownArt";
import { deckTop, groveFrame } from "./groveDeck";
import { drawDelivery, landAt } from "./groveDeal";
import { deliveryTime, startDelivery, withdrawAt, type DeliveryClock } from "./crownMotion";
import { useGroveScene } from "./groveScenery";

type Props={
  panel:HTMLElement;
  sheet:HTMLElement;
  remaining:number;
  front:string;
  back:string;
  onDone:()=>void;
};

export function GroveDelivery({panel,sheet,remaining,front,back,onDone}:Props) {
  const canvas=useRef<HTMLCanvasElement>(null);
  const scene=useGroveScene();
  const {theme,enabled}=useVisualMotion();
  const flight=useRef<DeliveryClock | null>(null);
  const done=useEffectEvent(onDone);
  useLayoutEffect(()=>{
    const actors=document.querySelector<HTMLCanvasElement>("[data-crown=grove] .crown-actors");
    const layer=canvas.current!;
    const c=layer.getContext("2d");
    if(!enabled || !actors || !c)return done();
    const face=texture(front),reverse=texture(back);
    const clock=flight.current??=startDelivery(performance.now(),actors);
    let raf=0;
    const reveal=()=>{ delete sheet.dataset.dealing; };
    const draw=(now:number)=>{
      c.resetTransform();
      c.clearRect(0,0,layer.width,layer.height);
      const t=deliveryTime(clock,now);
      if(t>=landAt)reveal();
      if(t>=withdrawAt || !panel.isConnected)return done();
      const {span,sx,sy,left,top}=groveFrame(actors);
      const slot=panel.getBoundingClientRect();
      if(!sx || !sy || !slot.width || !slot.height){
        reveal();
        return done();
      }
      const from=deckTop(span,scene,remaining+1);
      const to={
        x:(slot.left+slot.width/2-left)/sx, y:(slot.top+slot.height/2-top)/sy,
        width:slot.width/sx, height:slot.height/sy
      };
      if(layer.width!==innerWidth)layer.width=innerWidth;
      if(layer.height!==innerHeight)layer.height=innerHeight;
      c.setTransform(sx,0,0,sy,left,top);
      drawDelivery(c,from,to,t,theme==="dark",reverse,face);
      raf=requestAnimationFrame(draw);
    };
    sheet.dataset.dealing="grove";
    draw(performance.now());
    return ()=>{cancelAnimationFrame(raf);reveal();};
  },[panel,sheet,remaining,front,back,scene,theme,enabled]);
  return <canvas ref={canvas} style={{position:"absolute",inset:0}} aria-hidden="true"/>;
}
