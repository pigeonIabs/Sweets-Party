import {useLayoutEffect,useRef} from "react";
import {texture} from "../crownArt";
import {recipePose} from "../../components/recipePose";
import {landing,service,sneak,type Cue} from "./service";
import {advanceCourier,courierFrame,courierTarget,type Crossing} from "./courier";
import type {GameAction} from "../../game/types";
import {dealTime} from "./chalk";
import star from "./star.png";

export type ServiceState={remaining:number,raid?:number,outcome?:string,paused:boolean,onAction:(action:GameAction)=>Promise<void>};
export type Order={sheet:HTMLElement,front:string,back:string,started:number,count:number};
const tempo=1.6;

// Keep the server on the deck's actual baseline across table layouts. The
// same CSS-pixel transform takes the card all the way to the rotated slot.
export function BanquetService({state,order,night,enabled}:{state:ServiceState,order?:Order,night:boolean,enabled:boolean}){
  const canvas=useRef<HTMLCanvasElement>(null);
  const targetButton=useRef<HTMLButtonElement>(null);
  const mounted=useRef(performance.now());
  const raid=useRef<Crossing|undefined>(undefined);
  function resolve(caught:boolean){
    const runner=raid.current;
    if(!runner || runner.pending || runner.end!==undefined || state.outcome || state.paused)return;
    runner.pending=true;
    if(targetButton.current)targetButton.current.hidden=true;
    void state.onAction({type:"resolveCourier",round:runner.round,caught}).finally(()=>{runner.pending=false;});
  }
  useLayoutEffect(()=>{
    if(!enabled)return;
    const surface=canvas.current!;
    const c=surface.getContext("2d");
    const deck=document.querySelector<HTMLElement>('[data-crown="summit"] .sweets-deck');
    if(!c||!deck)return;
    const now=performance.now();
    if(raid.current?.round!==state.raid){
      raid.current=state.raid!=null&&!state.outcome?{round:state.raid,start:0,time:0}:undefined;
    }
    const runner=raid.current;
    if(runner&&state.outcome)runner.end??=runner.time;
    let last=now;
    const art={star:texture(star),front:order&&texture(order.front),back:order&&texture(order.back)};
    let frame=0;
    function show(){
      if(order?.sheet.dataset.dealing==="summit")delete order.sheet.dataset.dealing;
    }
    const render=(time:number)=>{
      const delta=time-last;
      last=time;
      const button=targetButton.current;
      const w=innerWidth,h=innerHeight,dpr=Math.min(devicePixelRatio||1,2);
      if(surface.width!==Math.round(w*dpr)||surface.height!==Math.round(h*dpr)){
        surface.width=Math.round(w*dpr);surface.height=Math.round(h*dpr);
      }
      c.setTransform(dpr,0,0,dpr,0,0);
      c.clearRect(0,0,w,h);
      const box=deck.getBoundingClientRect();
      if(!box.width||!box.height||!deck.isConnected){
        if(button)button.hidden=true;
        show();delete deck.dataset.cart;
        frame=requestAnimationFrame(render);return;
      }
      if(!deck.dataset.cart)deck.dataset.cart="true";
      const z=Math.min(box.width/80,box.height/78,(h-box.top)/87);
      if(z<=0){if(button)button.hidden=true;show();delete deck.dataset.cart;frame=requestAnimationFrame(render);return;}
      const cart=Math.round(box.left+box.width*.45);
      const feet=Math.min(h-9*z,box.bottom-5*z);
      const target={x:Math.max(z*40,cart-142*z),y:feet-100*z,s:z*120};
      const layout={w,cart,lane:91*z,service:feet,scale:z,ui:z,boards:[target,target]};
      const idle=(time-mounted.current)/1000;
      const age=order?(time-order.started)*tempo/1000:Infinity;
      const pose=order&&age<dealTime&&order.sheet.isConnected?recipePose(order.sheet):undefined;
      const dest=pose?.rect;
      const deal=order&&pose&&dest?.width&&dest.height?{count:order.count,x:dest.left+dest.width/2,
        y:dest.top+dest.height/2,s:dest.width,angle:pose.angle}:undefined;
      if(order&&deal&&age<landing)order.sheet.dataset.dealing="summit";
      else show();
      const paused=runner && !state.outcome && (state.paused || document.hidden ||
        !!document.querySelector("[data-crown-entry],.settings-window,[aria-modal=true],dialog[open],.cottage-app[data-jukebox]"));
      if(runner && advanceCourier(runner,delta,!!paused))resolve(false);
      const chase=runner && !paused ? courierFrame(runner,runner.time,state.outcome==="hit") : undefined;
      if(button){
        button.hidden=chase?.kind!=="raid" || !!runner?.pending;
        if(!button.hidden && chase){
          const b=courierTarget(layout,chase.age);
          button.style.transform=`translate(${b.left}px,${b.top}px)`;
          button.style.width=b.width+"px";
          button.style.height=b.height+"px";
        }
      }
      const cue:Cue=deal?{kind:"deal",age}:chase&&chase.kind==="raid"?chase:{kind:"idle",age:idle};
      service(c,layout,art as Record<string,HTMLImageElement>,night,idle,state.remaining,deal,cue,
        order?2:idle,Math.max(0,idle-age/tempo),false);
      if(chase)sneak(c,layout,chase,night,chase.elapsed,false);
      frame=requestAnimationFrame(render);
    };
    render(now);
    return ()=>{cancelAnimationFrame(frame);show();delete deck.dataset.cart;};
  },[state.remaining,state.raid,state.outcome,state.paused,state.onAction,order,night,enabled]);
  if(!enabled)return null;
  return <>
    <canvas ref={canvas} aria-hidden="true" style={{position:"absolute",inset:0,width:"100%",height:"100%"}}/>
    {state.raid!=null && !state.outcome && <button ref={targetButton} className="courier-catch" hidden type="button" aria-label="Catch Waddle Dee’s invitation"
      style={{position:"absolute",left:0,top:0,pointerEvents:"auto",touchAction:"none",cursor:"pointer",background:"transparent",border:0,padding:0}}
      onPointerDown={e=>{if(e.button===0){e.preventDefault();e.stopPropagation();resolve(true);}}}
      onClick={e=>{e.stopPropagation();resolve(true);}}/>}
  </>;
}
