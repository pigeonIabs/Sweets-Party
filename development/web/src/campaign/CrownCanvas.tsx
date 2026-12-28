import { useLayoutEffect, useRef, type CSSProperties } from "react";
import { useVisualMotion } from "../components/useVisualMotion";
import type { CrownArena } from "../game/crown";
import { backdrop, clamp, ease, escargoon, fragment, ghost, glow, king, knight, link, loadPaint, loop, shadow, stamp, step, rootedTree, calmFace } from "./crownArt";
import { rootLine, treeGround } from "./groveFloor";

export type Frame = {
  c:CanvasRenderingContext2D;
  t:number;
  time:number;
  night:boolean;
  motion:boolean;
  w:number;
  h:number;
};

// Render at the art's native pixel pitch. All coordinates in a frame share
// the same snapped transform. Inactive tabs stop the clock, including cues.
export function CrownCanvas({ arena, draw, className, style, scale, animateStill=false, active=true }: {
  arena?:CrownArena;
  draw:(f:Frame)=>void;
  className:string;
  style?:CSSProperties;
  scale:(width:number,height:number)=>number;
  animateStill?:boolean;
  active?:boolean;
}) {
  const ref=useRef<HTMLCanvasElement>(null);
  const {enabled,theme}=useVisualMotion();
  const elapsed=useRef(0);
  const render=useRef({draw,scale});
  const sync=useRef<()=>void>(()=>{});
  useLayoutEffect(()=>{
    render.current={draw,scale};
    sync.current();
  });
  useLayoutEffect(()=>{
    const canvas=ref.current!;
    const c=canvas.getContext("2d")!;
    if(!active) {
      if(canvas.width && canvas.height) c.clearRect(0,0,canvas.width,canvas.height);
      sync.current=()=>{};
      return;
    }
    const night=theme==="dark";
    let last=0,id=0,live=true,loaded=false;
    const frame=(ms:number)=>{
      if (!live || document.hidden || !loaded) return;
      if (last) elapsed.current+=clamp((ms-last)/1000);
      last=ms;
      const w=canvas.width,h=canvas.height;
      c.setTransform(1,0,0,1,0,0);
      c.imageSmoothingEnabled=false;
      c.clearRect(0,0,w,h);
      c.save();
      render.current.draw({c,w,h,t:enabled?elapsed.current:0,time:elapsed.current,night,motion:enabled});
      c.restore();
    };
    const refresh=()=>{
      const {clientWidth:w,clientHeight:h}=canvas;
      if(!w || !h)return;
      const z=Math.max(.25,render.current.scale(w,h));
      const width=Math.round(w/z),height=Math.round(h/z);
      if(canvas.width!==width || canvas.height!==height) {
        canvas.width=width;
        canvas.height=height;
        if (className==="crown-actors")canvas.dispatchEvent(new Event("crown-resize"));
      }
      if (!id) frame(performance.now());
    };
    const tick=(ms:number)=>{
      id=0;
      if (!live)return;
      if (document.hidden)last=0;
      else if (!last || ms-last>=1000/60-1)frame(ms);
      if(live && (enabled || animateStill))id=requestAnimationFrame(tick);
    };
    const resize=new ResizeObserver(refresh);
    resize.observe(canvas);
    if(!enabled)canvas.addEventListener("crown-redraw",refresh);
    sync.current=()=>{ if(!id)refresh(); };
    const onVisibility=()=>{ last=0; refresh(); };
    document.addEventListener("visibilitychange",onVisibility);
    void loadPaint(arena,night,className==="crown-film").then(()=>{
      if (!live)return;
      loaded=true;
      refresh();
      if(enabled||animateStill)id=requestAnimationFrame(tick);
    });
    return ()=>{
      live=false;
      sync.current=()=>{};
      resize.disconnect();
      canvas.removeEventListener("crown-redraw",refresh);
      document.removeEventListener("visibilitychange",onVisibility);
      cancelAnimationFrame(id);
    };
  },[theme,enabled,arena,animateStill,className,active]);
  return <canvas ref={ref} className={className} aria-hidden="true" style={style} />;
}

export function DoorShadow({style,duo,memory}: {style:CSSProperties;duo:boolean;memory:boolean}) {
  return <CrownCanvas className="crown-watcher" style={style} scale={w=>w/216} draw={({c,t,motion,night})=>{
    // A replay is a memory of the fight. Show his silhouette at the door
    // even on an old completed save, without restoring the broken gold.
    const fade=(motion ? ease(t/.53) : 1)*(memory ? .58 : 1);
    c.globalAlpha=fade;
    const y=72+Math.sin(t*1.8)*3;
    glow(c,94,y,88,"#190735e6");
    glow(c,94,y-3,72,"#a3149cc7");
    const shards=memory?[]:duo?[{x:134,y:151},{x:191,y:141}]:[{x:148,y:154}];
    for(const p of shards)link(c,{x:102,y:y+10},p,t,.85);
    c.globalAlpha=fade*(.8+.08*Math.sin(t*2));
    ghost(c,94,y,170+8*fade,t,"idle",t,night);
    c.globalAlpha=fade;
    shards.forEach((p,i)=>fragment(c,duo?(i?"barb":"plume"):"bough",p.x,p.y,.78,t,i?2.8:-.4,night));
  }} />;
}

// The regular guest table owns all input and scoring. Keep its header's
// picture slot, carrying the rivals through to the last invitation.
export function PartyRivals({arena,invited}:{arena?:CrownArena;invited:number}) {
  const roll=useRef({count:invited,at:-1});
  // Whispy needs his trunk before the first frame, including a still
  // portrait restored directly to the party. The other portraits use the atlas.
  return <CrownCanvas className="party-rivals" arena={arena==="grove"?arena:undefined}
    scale={(w,h)=>Math.max(w/540,h/232)}
    draw={({c,w,h,t,night,motion})=>{
      if (!arena) {
        ghost(c,w/2,h/2,Math.min(w,h*4/3),t,"idle",t,night);
        return;
      }
      c.translate(Math.round(w/2),h);
      const z=Math.min(w/(arena==="grove"?270:334),h/(arena==="grove"?232:147));
      c.scale(z,z);
      if (arena==="grove") {
        c.translate(0,-177);
        treeGround(c,0,rootLine,1,night);
        rootedTree(c,t,night,{x:0,face:calmFace(t),crowned:true});
      } else {
        // The steward acknowledges each guest as the count advances.
        if(roll.current.count!==invited)roll.current={count:invited,at:t};
        const greeting=motion && t-roll.current.at<.62;
        escargoon(c,-124,-17,1.38,t,night,greeting?"bow":"list");
        shadow(c,-18,-14,54,night);
        shadow(c,98,-14,38,night);
        king(c,"stand"+loop(t*4,4),-18,-14,1.9,t,night);
        knight(c,"wings"+step(t*6,4),98,-42+Math.sin(t*4)*5,1.82,t,night);
      }
    }}/>;
}

export function DraftArena({arena}:{arena:CrownArena}) {
  return <CrownCanvas className="crown-draft" arena={arena} scale={(w,h)=>arena==="grove" ? h/229 : Math.max(w/832,h/360)}
    draw={({c,w,h,t,night})=>{
      if(arena==="grove") {
        backdrop(c,arena,night,t);
        const x=Math.max(34,Math.round(w*.095)),floor=Math.round(h*.88);
        treeGround(c,x,floor,1,night);
        rootedTree(c,t,night,{x,top:floor-rootLine,face:calmFace(t),crowned:true,reach:Math.max(201,w-x+8)});
        if (w>352) {
          const b=w*.89;
          shadow(c,b,h*.78,17,night);
          stamp(c,"apple",b,h*.65+Math.sin(t*2)*4,1.08,1,.08*Math.sin(t),night);
        }
      } else {
        const floor=h*.79;
        backdrop(c,arena,night,t,floor,h/332);
        const scale=Math.min(h/260,w/545);
        const k=w*.095,m=w*.90;
        shadow(c,k,floor,27*scale,night);
        shadow(c,m,floor,16*scale,night);
        king(c,"stand"+loop(t*5,4),k,floor,1.4*scale,t,night);
        knight(c,"wings"+step(6*t,4),m,floor-(27+4*Math.sin(t*3))*scale,1.51*scale,t,night);
      }
    }} />;
}
