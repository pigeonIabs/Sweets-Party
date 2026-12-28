import { groveActor } from "./groveFloor";
import { glade } from "./groveGlade";
import type { GroveScene } from "./groveScenery";
import type { CrownBattle, CrownMove } from "../game/crown";
import type { Frame } from "./CrownCanvas";
import { deeLetter, deeStand } from "./deeIdle";
import { calmFace, ease, escargoon, flare, glow, king, knight, link, loop, pulse, shadow, shatter, stamp, step, type Point } from "./crownArt";

export type Reaction={
  scenery?:GroveScene;
  spares?:number;
  released?:CrownMove;
  fruitSide?:number;
  age:number;
  hurt:number[];
  freed:number[];
  order:number;
  strike:number;
  pick:number;
  turn:number;
};
const {sin,cos,min}=Math;

export function stagePoints(w:number,h:number) {
  // Below 640 native pixels the stage has its own row above the text.
  const z=min(1.1,w/(w<640?354:1020));
  // Centre the entire court between the two HUD columns. All travel
  // endpoints, including the outgoing letter, use this same origin.
  const center=w/2+36*z;
  const floor=h*.84;
  const courier={x:center-139*z,y:floor+8*z};
  return {
    floor,z,steward:{x:center-180*z,y:floor-4*z},
    mouth:{x:w/2,y:h*.7},
    king:{x:center-56*z,y:floor-32*z},
    courier,letter:{x:courier.x,y:courier.y-28*z},
    knight:{x:center+63*z,y:floor-55*z},
    hammer:{x:center+z,y:floor-14*z},
    launch:{x:center+15*z,y:floor-56*z},
  };
}
// Both couriers have the same carpet and pixel pitch as the king.
// Their hands pass the letter to the effects layer, never their bodies.
function couriers(c:CanvasRenderingContext2D,stage:ReturnType<typeof stagePoints>,t:number,night:boolean,party:boolean,release?:number) {
  const {courier,z,king}=stage;
  const d=release??0;
  // Walk upstage into the shadow of the king's robe. The king is
  // painted last, so the couriers can actually disappear behind him.
  for (let i=1;i>=0;i--) {
    const exit=ease((d-.72+i*.13)/.42);
    const upstage=ease((d-.55+i*.13)/.33);
    const x=courier.x+i*25*z;
    const u=x+exit*(king.x-x),v=courier.y-(i*4+upstage*22)*z;
    const waiting=!i && party && release===undefined;
    const raised=!i && release!==undefined && (party?d>.055&&d<.18:d>.36&&d<.64);
    const pose=upstage?"deeStep"+step(d*18+i*3,8):raised?"deeCarry0":
      waiting?deeLetter(t):deeStand(t,i*2.69);
    shadow(c,u,v,12*z,night);
    stamp(c,pose,u,v,z,1,0,night);
  }
}

// Acknowledge Dedede, direct the two couriers and wait for the handoff.
// When the letter has gone, Escargoon can unfold the guest list again.
function courierCue(motion:boolean,order:number,release?:number) {
  if(!motion)return "order";
  if(release!==undefined) {
    if(release<.19)return "order";
    return release<.58?"ready":"list";
  }
  if(order<.23)return "ready";
  if(order<.72)return "bow";
  return order<1.72?"order":"ready";
}

export function paintActors({c,w,h,t,night,motion}:Frame,battle:CrownBattle,r:Reaction) {
  const {fight,hp,defending,picks}=battle;
  const {age:d,hurt,freed,turn,strike,pick}=r;
  const casting=(d<1.16 && r.released?.result?.outcome!=="cancel")?r.released:undefined;
  const armed=defending && !fight.move?.result && !casting ? fight.move?.kind : undefined;
  const stage=stagePoints(w,h);
  const {z,floor,king:k,knight:m,steward}=stage;
  if(fight.arena==="grove") {
    const hit=pulse(hurt[1]/.52);
    const recoil=sin(hurt[1]*55)*hit*5;
    const puff=casting?.kind==="gust" && d<.56;
    const anger=armed==="roots" || armed==="apple" && picks>=2;
    const face=puff?10:hit>.1?4:armed==="gust"?11:
      casting?.kind==="apple"||casting?.kind==="roots"?9:anger?11:turn===1 && (pick<.48 || strike<.42)?9:calmFace(t);
    const lift=casting?.kind==="apple"?4.7*sin(15*d)*Math.exp(-4.9*d):0;
    const gustAge=motion && casting?.kind==="gust"?d:Infinity;
    glade(c,w,night,t,gustAge,r.scenery,r.spares);
    const knot=groveActor(c,t,night,{x:w/2,recoil,face,crowned:true},w,{lift,side:r.fruitSide,gust:pulse(gustAge/1.16)});
    if(hit>0)shatter(c,knot.x,knot.y,hurt[1]/.54,.81);
    return;
  }
  const alive1=battle.party || hp[1]>0,alive2=battle.party || hp[2]>0;
  const together=(armed==="launch" || casting?.kind==="launch");
  const swing=(casting?.kind==="hammer" || casting?.kind==="launch");
  const roar=turn===1 && strike<.52;
  const slash=casting?.kind==="slash" || (turn===2 && strike<.57);
  const slashing=casting?.kind==="slash"?d:strike;
  const reel1=pulse(hurt[1]/.47);
  const reel2=pulse(hurt[2]/.47);
  const dropped1=freed[1],dropped2=freed[2];
  const rx=k.x+(turn===1?9*pulse(pick/.5):0)-9*reel1;
  const ry=floor-7*reel1;
  const mx=m.x-(turn===2?11*pulse(pick/.48):0)+13*reel2;
  const hover=sin(t*3.17);
  const my=floor-32*z+hover*4*z-6*reel2;
  const dispatch=armed==="raid" || casting?.kind==="raid";
  const calling=(armed==="raid" && r.order<.53) || (casting?.kind==="raid" && d<.42);
  const ready=armed==="hammer"||together;
  let cap:Point|undefined;
  if(together && alive1 && alive2) {
    for(let i=0;i<5;i++) {
      const a=2*t+i*1.26;
      flare(c,(k.x+m.x)/2+cos(a)*78*z,floor-65*z+sin(a)*58*z,1.8+sin(3*a));
    }
  }
  // Freed rivals recoil, lose their crown piece and retreat. Their surviving
  // teammate stays in the original lane for the rest of the fight.
  if(alive1 || dropped1<1.42) {
    const leave=alive1?0:ease((dropped1-.48)/.86);
    c.save();
    c.globalAlpha=1-leave;
    const x=rx-leave*88,y=ry-pulse(leave)*39;
    shadow(c,x,floor,39*z,night);
    const pose=!alive1||reel1>.1?"reel"+min(4,step(hurt[1]*10,5)):
      swing?"swing"+min(5,Math.floor(d*14)):
      ready?"raise"+loop(t*4,4):
      calling||roar?"call"+loop(t*7,5):
      turn===1&&pick<.68?"walk"+step(t*10,8):"stand"+loop(t*4.4,4);
    const handoff=casting?d:undefined;
    const startled=!alive1 || reel1>.1 || (swing && d<.68);
    const duty=startled?"startled":dispatch?courierCue(motion,r.order,handoff):roar?"bow":"list";
    escargoon(c,steward.x,steward.y,1.1*z,t,night,duty);
    if(dispatch)couriers(c,stage,t,night,!!battle.party,handoff);
    cap=king(c,pose,x,y,1.49*z,t,night,alive1);
    if(!alive1)shatter(c,cap.x,cap.y,dropped1,1.24);
    if(swing)shatter(c,x+57*z,floor-14*z,(d-.345)/.54,1.23);
    c.restore();
  }
  if(alive2 || dropped2<1.42) {
    let x=mx,y=my;
    let pose="wings"+step(t*6,4);
    const leave=alive2?0:ease((dropped2-.44)/.91);
    c.save();
    c.globalAlpha=1-leave;
    if(!alive2||reel2>.1) {
      x+=leave*83;
      y+=21*ease(dropped2/.3)*Number(!alive2)-pulse(leave)*34;
      // The two bare-faced frames belong after the mask is freed.
      pose="dazed"+(alive2?loop(hurt[2]*6,2):loop(t*11,5));
    } else if (together) {
      const wind=swing?ease(d/.26)*(1-ease((d-.79)/.31)):0;
      x+=(stage.launch.x-x)*wind;
      y+=(floor-56*z-y)*wind;
      pose="dive"+step(t*8,4);
    } else if(slash) {
      pose="slash"+min(5,Math.floor(slashing*14));
      x-=pulse(slashing/.48)*24*z;
      y+=pulse(slashing/.55)*17*z;
    } else if(armed==="tornado"||casting?.kind==="tornado") {
      pose="spin"+step(t*(casting?22:9),14);
      y=floor-14+sin(t*5)*4;
      if(armed)stamp(c,"vortex"+step(t*7,7),x+29*z,y+9,.72*z,1,0,night);
    } else if(armed==="slash") {
      pose="guard"+loop(t*6,4);
      y=floor;
      const px=x-35*z,py=y-43*z;
      glow(c,px,py,23*z,"#fff37e84");
      flare(c,px,py,5+2*sin(t*6));
    } else if(turn===2 && pick<.41) {
      pose="dash"+min(2,step(pick*7,3));
    }
    const flying=swing && together && d>=.32 && d<1.10;
    // The in-flight knight transfers to the foreground projectile canvas.
    if(!flying) {
      const hovering=pose.startsWith("wings");
      const shade=hovering?24+hover*2:pose.startsWith("guard")?21:26;
      shadow(c,x,floor,shade*z,night);
      const size=hovering?1.59:1.87;
      const mask=knight(c,pose,x,y,size*z,t,night,alive2);
      if(cap && together && alive1 && alive2) {
        c.save();
        c.globalCompositeOperation="destination-over";
        link(c,cap,mask,t,swing?1-ease(d/.29):.94);
        c.restore();
      }
      if(!alive2)shatter(c,mask.x,mask.y,dropped2,1.22);
    }
    c.restore();
  }
}
