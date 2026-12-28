import { useLayoutEffect, useRef } from "react";
import { useVisualMotion } from "../components/useVisualMotion";
import type { CrownArena } from "../game/crown";
import { scenery, texture } from "./crownArt";
import { castleHall } from "./castleHall";
import { groveAdvance, groveFloor } from "./groveFloor";

type Box = { x:number; top:number; bottom:number; width:number };
export type Stand = Box & {
  seat:number; shelf?:Box; cart?:boolean;
  cardLayer?:HTMLCanvasElement|null;
  tipLayer?:HTMLCanvasElement|null;
};
const { round, ceil, min, max } = Math;

// All measurements are relative to the stage. Ordinary scrolling moves
// boards and supports together, including the two-tier phone layout.
export function CrownSupports({arena, rows}:{arena:CrownArena; rows:string}) {
  const ref=useRef<HTMLCanvasElement>(null);
  const {theme}=useVisualMotion();
  useLayoutEffect(()=>{
    const canvas=ref.current!;
    const field=canvas.closest(".c1u")!;
    const hud=canvas.parentElement!;
    const table=field.querySelector(".adaptive-table");
    if (!table) return;
    const labels=table.querySelectorAll(".cm .cd,.local-end-turn-button");
    const faces = Array.from(table.querySelectorAll<HTMLElement>(".ct .c1c, .cu .ch, .adaptive-opponent-position .ch"));
    const shelves = faces.map(face=>face.closest(".ct, .cm")?.querySelector(".completed-sweets-flat, .sweets-deck .sweets-deck__stack"));
    const decks = shelves.map(shelf=>shelf?.closest<HTMLElement>(".sweets-deck"));
    const night=theme==="dark";
    const scene=arena==="grove" ? texture(scenery.grove[+night]) : null;
    const verge=scene?texture(scenery.verge[+night]):null;
    const hall=scene ? null : texture(scenery.summit[+night]);
    let groveLayout="";
    function draw() {
      const stage=hud.getBoundingClientRect();
      const room=field.getBoundingClientRect();
      if (hall) canvas.style.top=(room.top-stage.top)+"px";
      const origin=canvas.getBoundingClientRect();
      const top=scene?stage.top:origin.top;
      const height=ceil(room.bottom-top);
      if (!origin.width || height<=0 || !faces.length) return;
      // Sample at the same pitch as the pixel backgrounds. Never change
      // a board transform or the calibrated coordinates inside its face.
      const pitch=hall?max(1,origin.width/1280,height/1050):max(1,origin.width/900,height/600);
      // Extend the same forest behind the toolbar in whole canvas rows.
      // Keep the original pixel pitch and the stage's position on screen.
      const bodyRows=max(1,round(height/pitch));
      const inset=scene?max(0,ceil((stage.top-room.top)*bodyRows/height)):0;
      function box(node:Element):Box {
        const r=node.getBoundingClientRect();
        return {x:(r.x+.5*r.width-origin.x)/pitch,top:inset+(r.y-top)/pitch,
          bottom:inset+(r.bottom-top)/pitch,width:r.width/pitch};
      }
      function shelfBox(shelf:Element|null|undefined) {
        if (!shelf) return;
        const cards=Array.from(shelf.querySelectorAll(".sweet-sequence-card"),box);
        if (!cards.length) return box(shelf);
        const left=min(...cards.map(card=>card.x-card.width/2));
        const right=max(...cards.map(card=>card.x+card.width/2));
        return {x:(left+right)/2,top:min(...cards.map(card=>card.top)),
          bottom:max(...cards.map(card=>card.bottom)),width:right-left};
      }
      const stands=faces.map((node,i)=>({
        ...box(node),seat:Number(node.closest<HTMLElement>("[data-crown-seat]")?.dataset.crownSeat ?? -1),
        cardLayer:scene && node.querySelector<HTMLCanvasElement>(".grove-under-cards"),
        tipLayer:scene && node.querySelector<HTMLCanvasElement>(".grove-tips"),
        // Keep space for the trolley even when its last card has been
        // served. Only a visible stack should cast a rectangular shadow.
        cart:!!decks[i]?.dataset.cart,
        shelf:decks[i]?.classList.contains("is-empty")&&!decks[i]?.dataset.cart?undefined:shelfBox(shelves[i]),
      })).filter(b=>b.width>0);
      const actor=hud.querySelector<HTMLCanvasElement>(".crown-actors");
      const actorBox=actor && box(actor);
      // Only the bottom third of the grove canvas is the stage. Measure
      // its height independently of the offset applied on the last draw.
      const foot=actorBox?(actorBox.bottom-actorBox.top)/3:stage.height/pitch;
      let advance=0;
      // Layout observers fire once on subscription, again for font and
      // label changes. Only repaint the grove if its geometry or art moved.
      if(scene) {
        const tops=stands.map(b=>(b.top-inset)*pitch);
        for(const label of labels){
          const r=label.getBoundingClientRect();
          if(r.width && r.height)tops.push(r.top-stage.top);
        }
        advance=groveAdvance(origin.width,foot*pitch,min(...tops));
        const signature=JSON.stringify([origin.width,height,inset,scene.naturalWidth,verge?.naturalWidth,foot,advance,
          stands.map(b=>[b.seat,b.x,b.top,b.width,b.bottom,b.shelf])]);
        if(signature===groveLayout)return;
        groveLayout=signature;
      }
      const extra=inset*height/bodyRows;
      if(scene)canvas.style.top=-extra+"px";
      canvas.style.height=(height+extra)+"px";
      canvas.width=round(origin.width/pitch);
      canvas.height=bodyRows+inset;
      const c=canvas.getContext("2d")!;
      c.imageSmoothingEnabled=false;
      if (scene) {
        hud.style.setProperty("--grove-height",height+"px");
        // Both the stage advance and a taller toolbar can move the gust
        // origin without resizing the actor canvas.
        actor?.style.setProperty("--grove-advance",advance+"px");
        actor?.dispatchEvent(new Event("crown-resize"));
        groveFloor(c,scene,stands,foot,night,advance/pitch,inset);
      } else if (actorBox && hall) {
        const frame=castleHall(c,hall,night,actorBox,stands);
        const scale=height/canvas.height;
        hud.style.setProperty("--hall-top",(frame.top*scale+origin.top-stage.top)+"px");
        hud.style.setProperty("--hall-size",frame.height*scale+"px");
      }
    }
    const resize=new ResizeObserver(draw);
    // Switching to or from reduced motion leaves the anchor the same size.
    const cartChange=new MutationObserver(draw);
    for(const deck of decks)if(deck)cartChange.observe(deck,{attributes:true,attributeFilter:["data-cart"]});
    // The rows above the grove can wrap while the stage stays the same size.
    if(scene)for(const row of field.querySelectorAll(".c21,.cs,.cs>div,.cb,.helper-reminder"))
      resize.observe(row);
    for (const node of [field,hud,hud.querySelector(".crown-actors"),table,...faces,...shelves,...labels,...table.querySelectorAll(".sweet-sequence-card")])
      if(node)resize.observe(node);
    (scene??hall)?.addEventListener("load",draw);
    verge?.addEventListener("load",draw);
    window.addEventListener("resize",draw);
    draw();
    return ()=>{
      window.removeEventListener("resize",draw);
      (scene??hall)?.removeEventListener("load",draw);
      verge?.removeEventListener("load",draw);
      resize.disconnect();
      cartChange.disconnect();
    };
  },[arena,rows,theme]);
  return <canvas className="crown-supports" ref={ref} aria-hidden="true"/>;
}
