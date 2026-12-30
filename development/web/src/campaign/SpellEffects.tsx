import { useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { useGameSfx } from "../components/GameSfx";
import { useVisualMotion } from "../components/useVisualMotion";
import type { VoidBattle } from "../game/voidBattle";
import { HUD_LIFT, HUD_SIZE } from "./soulPainter";
import { releasePoint, releaseTime } from "./soulMotion";
import type { SpellKind } from "../game/voidMagic";

type Point = { x: number; y: number };
type Target = { el: HTMLElement; at: Point; width: number; image?: HTMLImageElement };
const clamp = (x: number) => Math.max(0,Math.min(1,x));
const ease = (x: number) => clamp(x)**2*(3-2*clamp(x));
const tau = Math.PI*2;
const colors = {
  beam: ["#1b0b49","#5434b2","#26b8ff","#adfcff"],
  thorns: ["#210826","#9f184a","#ff5276","#ffbc91"],
  vortex: ["#0d0620","#5731a2","#c764fe","#e8bdff"],
  counter: ["#112944","#0f927d","#7dffa1","#eaffbd"],
};

export const castLead = (round: number) => round > 1 ? .52 : 0;

function centre(el: Element, scale: number): Point {
  const r=el.getBoundingClientRect();
  return { x: (r.left+r.width/2)/scale, y: (r.top+r.height/2)/scale };
}

// Short-lived, transparent pixel layer. Anchor the particles to real,
// transformed chips. Never intercept a click or delay a legal move.
export function SpellEffects({ battle, castTime }: { battle: VoidBattle; castTime: { current:number | null } }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const targets = useRef<Target[]>([]);
  const { play } = useGameSfx();
  const { enabled } = useVisualMotion();
  const spell = battle.magic?.spell;
  const round = battle.magic?.round;
  const kind = spell?.kind, result = spell?.result;
  const folding = kind === "vortex" && !!spell?.grid;
  const pivot = folding ? spell.pivot ?? spell.picks?.[0] : undefined;
  const defending = battle.defending;
  const previous = useRef<{ round?: number; result?: string; pivot?: string } | null>(null);
  // A player can wait, resize, scroll or let the board drift before
  // answering. Sample the marked chips on release, before React removes
  // them or repacks the market. No layout polling while the player thinks.
  useLayoutEffect(() => {
    if (!enabled || !defending || !kind || result || pivot) return;
    // The player chooses the origin of Black Hole. Keep the whole grid
    // until the first committed pick, without singling out any chip.
    const selector = folding ? '[data-learning-token-source="market"]' : "[data-void-target]";
    const remember = () => {
      targets.current = Array.from(document.querySelectorAll<HTMLElement>(selector), el => ({
        el, at: centre(el,1), width:el.getBoundingClientRect().width, image: el.querySelector("img") ?? undefined,
      }));
    };
    remember();
    window.addEventListener("pointerup",remember,true);
    window.addEventListener("click",remember,true);
    return () => {
      window.removeEventListener("pointerup",remember,true);
      window.removeEventListener("click",remember,true);
    };
  }, [defending,kind,result,round,enabled,folding,pivot]);
  useLayoutEffect(() => {
    const last = previous.current;
    previous.current = { round, result, pivot };
    if (!kind || !spell || !defending || !round || (folding && !pivot) || document.hidden) return;
    // Record hidden turns above, so returning to a tab never repeats a cue.
    // A restored turn with picks or a result has already played its cast.
    if (!last && (result || battle.picks>0)) return;
    if (last && last.round===round && result===last.result && pivot===last.pivot) return;
    if (folding && (last?.pivot || last?.round !== round)) return;
    const playCast = () => play(`void-${kind}`, {volume:folding ? .72 : .79});
    // Keep the cue when motion is reduced, without creating a frame loop or
    // waiting for a wrist pose. Block and impact cues belong to the HUD.
    if (!enabled) {
      if (!result) playCast();
      return;
    }
    const stage = canvas.current!;
    const ctx = stage.getContext("2d")!;
    const source = document.querySelector(".void-hud .void-soul");
    if (!source) return;
    const unit = Math.max(1.25,innerWidth/714,innerHeight/500);
    stage.width = Math.ceil(innerWidth/unit);
    stage.height = Math.ceil(innerHeight/unit);
    ctx.imageSmoothingEnabled=false;
    const list = targets.current;
    if (!list.length) return;
    const hit = result==="hit", stolen = result==="stolen";
    const meter = document.querySelector(".void-health[data-side=hero] .void-meter");
    const target = stolen ? document.querySelector<HTMLElement>(
      '.adaptive-opponent-position [data-learning-token-id="'+CSS.escape(spell.targets[0])+'"] img'
    ) : null;
    const t0=performance.now()+(result || folding ? 0 : 1000*castLead(round));
    const draw = makeBrush(ctx,result==="blocked" ? "counter" : kind);
    let frame = 0, sounded = false;
    const picked = pivot ?? spell.picks?.at(-1);
    const mark = list.find(t=>t.el.dataset.learningTokenId===picked) ?? list[Math.floor(list.length/2)];
    const origin = { x: mark.at.x/unit, y: mark.at.y/unit };
    const sealed = folding ? list.filter(t=>spell.sealed?.some(chip=>chip.id===t.el.dataset.learningTokenId)) : [];
    const release = releaseTime(kind);
    const end = folding ? release+.22 : result ? .72 : release+.74;
    const restore = () => target?.classList.remove("void-in-flight");
    const onscreen = (p: Point) => p.y>0 && p.y<stage.height;
    if (target && onscreen(origin)) target.classList.add("void-in-flight");
    function step(now: number) {
      const t = result ? (now-t0)/1000 : castTime.current ?? (now-t0)/1000;
      ctx.clearRect(0,0,stage.width,stage.height);
      if (t>=.5 || document.hidden || !source?.isConnected) restore();
      if (t>end || document.hidden || !source?.isConnected) return;
      if (t<0) { frame=requestAnimationFrame(step); return; }
      if (folding) {
        if (!sounded) { playCast(); sounded=true; }
        if (onscreen(origin)) draw.collapse(origin,sealed,t,unit,release);
      } else if (!result) {
        const marks = list.filter(item=>item.el.isConnected).map(item=>centre(item.el,unit));
        if(!sounded && t>release-.04) { playCast(); sounded=true; }
        const active = marks.filter(onscreen);
        if (active.length) {
          const from=centre(source,unit);
          const scale=source.getBoundingClientRect().width/(unit*HUD_SIZE);
          const release=(i:number) => {
            const [x,y]=releasePoint(kind!,i);
            return { x:from.x+x*scale, y:from.y+(y-HUD_LIFT)*scale };
          };
          draw.cast(from,active,t,release);
        }
      } else {
        const dest = target?.isConnected ? centre(target,unit) : hit && meter ? centre(meter,unit) : centre(source,unit);
        const landingSize = target?.isConnected ? target.getBoundingClientRect().width/unit : 0;
        if (onscreen(origin)) draw.respond(origin,dest,t,stolen?mark.image:undefined,hit,landingSize);
      }
      frame = requestAnimationFrame(step);
    }
    frame = requestAnimationFrame(step);
    return () => {
      restore();
      cancelAnimationFrame(frame);
      ctx.clearRect(0,0,stage.width,stage.height);
    };
  }, [defending,kind,result,round,enabled,play,folding,pivot,castTime]);
  return createPortal(<canvas className="void-magic" ref={canvas} aria-hidden="true" />,document.body);
}

function makeBrush(ctx: CanvasRenderingContext2D, kind: SpellKind | "counter") {
  const [ink,deep,mid,bright] = colors[kind];
  function dot(x: number,y: number,r: number,c: string) {
    ctx.fillStyle=c;
    ctx.fillRect(Math.round(x)-r,Math.round(y)-r,2*r+1,2*r+1);
  }
  function disc(p: Point,r: number,c: string) {
    ctx.fillStyle=c;
    const radius=Math.round(r);
    for(let y=-radius;y<=radius;y++) {
      const half=Math.round(Math.sqrt(radius**2-y*y));
      ctx.fillRect(Math.round(p.x)-half,Math.round(p.y)+y,2*half+1,1);
    }
  }
  function star(p: Point, r: number, c=bright) {
    for(let i=-Math.round(r);i<=r;i++) {
      const size=Math.floor((1-Math.abs(i)/(r+.001))**3*r*.58);
      dot(p.x+i,p.y,size,c);
      dot(p.x,p.y+i,size,c);
    }
    dot(p.x,p.y,1,"#fff");
  }
  function path(start: Point, finish: Point, u: number, lift: number) {
    return { x:start.x+(finish.x-start.x)*u, y:start.y+(finish.y-start.y)*u-4*u*(1-u)*lift };
  }
  function trail(start: Point,finish: Point,u: number,lift: number) {
    for(let j=18;j>=0;j--) {
      const v=u-.013*j;
      if (v<0 || v>1) continue;
      const p=path(start,finish,v,lift);
      const r=Math.round(3*(1-j/18));
      dot(p.x,p.y,r+1,j>9?deep:mid);
      dot(p.x,p.y,r,j>5?bright:"#fff");
      if (!(j%3)) dot(p.x+Math.sin(j*2)*4,p.y+j*.55,0,bright);
    }
  }
  function shatter(p: Point, t: number) {
    if (t<=0 || t>=1) return;
    for(let i=0;i<17;i++) {
      const a=i*2.4;
      const r=(1-(1-t)**3)*(14+(i*17)%16);
      dot(p.x+Math.cos(a)*r,p.y+Math.sin(a)*r+t*t*7,t<.4?1:0,[mid,bright,"#fff"][i%3]);
    }
  }
  function hole(p: Point, t: number, r: number) {
    disc(p,r+1,deep); disc(p,r,ink);
    for(let arm=0;arm<4;arm++) for(let i=0;i<18;i++) {
      const d=r*(1.19-i*.034), a=arm*tau/4+6*t-i*.11;
      dot(p.x+d*Math.cos(a),p.y+d*Math.sin(a),i<12?1:0,i>11?deep:i>6?mid:bright);
    }
    disc(p,r*.55,"#080311");
  }
  function collapse(p: Point, chips: Target[], t: number, unit: number, release: number) {
    const u=ease(t/(release+.05)), angle=u*1.35;
    if (t<release+.13) hole(p,t,14*Math.sin(Math.PI*ease(t/(release+.13)))**.5);
    for (const chip of chips) {
      if (u>=1) break;
      const x=(chip.at.x/unit-p.x)*(1-u), y=(chip.at.y/unit-p.y)*(1-u);
      const cx=p.x+x*Math.cos(angle)-y*Math.sin(angle), cy=p.y+y*Math.cos(angle)+x*Math.sin(angle);
      const size=chip.width/unit*(1-u);
      if (chip.image?.naturalWidth && size>=1) {
        ctx.save();
        ctx.translate(cx,cy); ctx.rotate(angle);
        ctx.drawImage(chip.image,-size/2,-size/2,size,size);
        ctx.restore();
      }
      dot(cx+size*.4,cy-size*.25,1,bright);
    }
    shatter(p,(t-release)/.22);
  }
  function thorn(p: Point,u: number) {
    const amount = Math.sin(clamp(u)*Math.PI);
    const len = Math.round(amount*33);
    for(const side of [-1,1]) for(let i=0;i<len;i++) {
      const x=p.x+side*(11+Math.sin(i/len*Math.PI)*4),y=p.y+9-i;
      const r=Math.floor(4*(1-i/len));
      dot(x,y,r+1,ink); dot(x,y,r,i>len*.72?bright:mid);
      dot(x-side*r,y,0,i>len*.6?"#fff":deep);
    }
  }
  function cast(from: Point,marks: Point[],t: number,release:(index:number)=>Point) {
    if (kind==="counter") return;
    const elapsed=t-releaseTime(kind);
    const progress=clamp(t/(releaseTime(kind)+.1));
    const charge = Math.sin(Math.PI*progress);
    if (charge>0) {
      for(let i=0;i<14;i++) {
        const a=i*2.4+7*t, r=(1-ease(progress))*(20+(i*17)%32);
        dot(from.x+r*Math.cos(a),from.y-11+r*Math.sin(a),i%2,i%2?mid:bright);
      }
      star({x:from.x,y:from.y-12},6*charge);
    }
    if (elapsed<0) return;
    const target=marks[Math.floor(marks.length/2)];
    const start = release(0);
    if (kind==="beam") {
      const u = elapsed/.28;
      if (u<=1.23) trail(start,target,u,-23);
      if (u>=.79) {
        const amount = Math.sin(Math.PI*clamp((elapsed-.22)/.48));
        const outer = marks.at(-1)!;
        const end = {x:outer.x+16,y:outer.y};
        const line = {x:marks[0].x-16,y:marks[0].y};
        if (elapsed<.47) for(let i=0;i<=130;i++) {
          const r=path(line,end,i/130,0);
          dot(r.x,r.y,Math.round(3*amount),deep);
          dot(r.x,r.y,Math.round(1.5*amount),bright);
        }
        marks.forEach(p=>{
          star(p,Math.round(10*amount));
          shatter(p,(elapsed-.32)/.39);
        });
      }
    } else if (kind==="vortex") {
      const u=elapsed/.42;
      const p=path(start,target,ease(u),-42);
      const r=Math.sin(Math.PI*clamp(elapsed/.69));
      hole(p,t,15*r);
      shatter(target,(elapsed-.46)/.24);
    } else marks.forEach((p,i)=>{
      const u=(t-releaseTime("thorns",i))/.32;
      if (u<0) return;
      if (u<=1.23) trail(release(i),p,u,-29-i*17);
      if (u>.9) {
        thorn(p,(u-.9)/.94);
        shatter(p,(u-1)/.91);
      }
    });
  }
  function respond(start: Point,finish: Point,t: number,chip: HTMLImageElement|undefined,hit: boolean,landingSize: number) {
    const u=ease(t/.5);
    const p=path(start,finish,u,-35);
    if (chip) {
      if (t<.46) hole(start,t,15*(1-u));
      if (chip.naturalWidth && t<.50) {
        const size=30-11*u+(landingSize-19)*ease((t-.38)/.12);
        ctx.save();
        ctx.translate(p.x,p.y); ctx.rotate(-1.6*Math.sin(Math.PI*u));
        ctx.drawImage(chip,-size/2,-size/2,size,size);
        ctx.restore();
      }
    } else if (hit) {
      trail(start,finish,t/.39,-18);
    } else {
      shatter(start,t/.46);
      if (t<=.28) star(start,9*(1-ease(t/.28)),"#b4ff86");
      return;
    }
    shatter(finish,(t-(chip?.naturalWidth ? .43 : .35))/.29);
  }
  return { cast, respond, collapse };
}
