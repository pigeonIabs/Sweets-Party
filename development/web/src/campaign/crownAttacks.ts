import type { CrownMove } from "../game/crown";
import { ingredientArt } from "../game/assets";
import type { IngredientType } from "../game/types";
import {
  blend, clamp, ease, envelope, flare, glow, knight, link, loop, mix, pixel, pulse,
  shatter, stamp, step, texture, type Point,
} from "./crownArt";
import type { Targets } from "./crownTargets";
import { heldLetter } from "./deeIdle";

type Context=CanvasRenderingContext2D;
const {min,max,cos,sin,PI,round}=Math;
const ripeSwing=(t:number)=>.165*sin(t*9);
const unit=(target:Targets,move:CrownMove)=>move.kind==="apple" && target.apple.size
  ? target.apple.size : max(.87,min(3.6,target.hero.size/228));

function chip(c:Context,p:Point,s:number,type:IngredientType,angle=0) {
  const art=texture(ingredientArt(type));
  if(!art.naturalWidth || s<.08)return;
  c.save();
  c.translate(round(p.x),round(p.y));
  c.rotate(angle);
  const size=round(31*s);
  c.imageSmoothingEnabled=true;
  c.drawImage(art,-size/2,-size/2,size,size);
  c.restore();
}
function pointer(c:Context,p:Point,s:number,t:number) {
  const y=p.y-3*s*sin(t*6);
  for(let i=0;i<9;i++) {
    pixel(c,p.x-s*(9-i),y+s*i,"#5c2043",max(1,2*s*(9-i)),s*1.5);
    if(i>0&&i<7)pixel(c,p.x-s*(7-i),y+s*i,"#ffe87d",max(1,2*s*(7-i)),s*1.28);
  }
}
export function markAttack(c:Context,move:CrownMove,field:Targets,picks:number,t:number,night:boolean,growth=1) {
  const s=unit(field,move);
  const {table,hero,apple,market,loot}=field;
  const {kind,marks}=move;
  if(kind==="apple" && loot && apple.size) {
    const age=min(2,picks);
    const key=["bud","fruit","apple"][age];
    const size=s*[1.52,1.46,1.28][age]*(.68+.32*ease(growth));
    const sway=age===2?ripeSwing(t):.105*sin(t*3);
    const y=apple.y+31*s-[10,15,24][age]*size;
    pointer(c,{x:loot.x,y:loot.y-loot.size/2-6*s},s*.58,t);
    if(age===2)glow(c,apple.x,y+18*s,24*s,"#ff75407a");
    stamp(c,key,apple.x,y,size,1,sway,night);
    flare(c,apple.x-s*7,y+s*7,(age===2?2.3:1.32)*s);
  }
  if(kind==="hammer") {
    for(const id of marks) {
      const p=market[id];
      if(!p)continue;
      // Keep the little mallet clear of the demand counters.
      const x=p.x-p.size*.32,y=p.y-p.size*.30;
      const size=min(p.size*.013,s*.51);
      glow(c,x,y,23*size,"#ffc134fb");
      stamp(c,"mallet",x,y+15*size,size,1,.16*sin(t*4),night);
      flare(c,p.x+p.size*.42,p.y-p.size*.41,s*(2.5+sin(t*4)));
    }
  }
  if(kind==="raid" && !move.party && loot) {
    // The stationary ring lives on the actual chip, including in still mode.
    // Keep the sparkle on its rim so it never points to the chip above.
    flare(c,loot.x+loot.size*.31,loot.y-loot.size*.31,min(loot.size*.07,s*(2.4+.55*sin(t*4))),"#fff8b9");
  }
  if(kind==="gust" || kind==="tornado" && !move.party) {
    const x=table.x-hero.size*.24;
    if(kind==="gust")stamp(c,"wind"+loop(t*4,4),x,table.y+s*6,.73*s);
    else stamp(c,"vortex"+step(t*8,7),x,table.y+s*11,.62*s,1,0,night);
    for(let i=0;i<3;i++) {
      const u=(t*.61+i*.33)%1;
      const px=x+u*hero.size*.45, py=table.y+hero.size*.085+sin(t*8+i*3)*2*s;
      pixel(c,px,py,"#ecfff9",s*8,s*1.5);
    }
  }
}

function scatter(c:Context,from:Point,s:number,type:IngredientType,u:number,dir:number) {
  if(u<0||u>=1)return;
  const pos=mix(from,{x:from.x+74*s*dir,y:from.y+82*s},u,52*s);
  chip(c,pos,s*(1-ease((u-.63)/.37)),type,u*5*dir);
}
function puff(c:Context,a:Point,b:Point,t:number,s:number,night:boolean) {
  // Keep the exhale visible at the mouth as the leading edge crosses
  // the table, including when the tray is empty and the gust misses.
  if(t<.56) {
    const u=t/.56;
    c.save();
    c.globalAlpha*=1-ease((u-.52)/.48);
    stamp(c,"puff"+Math.floor(u*4),a.x,a.y+(13+20*u)*s,s*(.45+.33*u),1,0,night);
    c.restore();
  }
  for(let i=0;i<4;i++){
    const u=(t-i*.091)/.66;
    if(u<0||u>=1)continue;
    const p=mix(a,b,u,19*s*sin(i*2.5));
    const y=p.y+12*s;
    c.save();
    c.globalAlpha*=sin(PI*u)**.5;
    stamp(c,"wind"+min(3,Math.floor(u*5)),p.x,y,s*(.4+u*.92),b.x>a.x?1:-1,0,night);
    stamp(c,"leaf"+loop(t*11+i,5),p.x+sin(u*12)*22*s,y-17*s,.56*s,1,u*5);
    c.restore();
  }
}
function wave(c:Context,point:Point,s:number,u:number) {
  if(u<0 || u>1)return;
  const r=(11+67*ease(u))*s;
  c.save();
  c.globalAlpha*=1-u;
  for(let i=0;i<84;i++) {
    const a=i*2*PI/84;
    const {x,y}=point;
    pixel(c,x+r*cos(a),y+r*sin(a)*.36,i%3?"#ffe878":"#fffeb0",4*s,2*s);
  }
  c.restore();
}

// Two short sprays fan out from the point of contact, leaving the card
// print in view as soon as the fruit bounces.
function appleSplash(c:Context,p:Point,s:number,u:number,night:boolean) {
  if(u<0 || u>=1)return;
  const rim=night?"#a4c1fc":"#ffbf69";
  c.save();
  c.globalAlpha*=1-ease((u-.3)/.7);
  for(const side of [-1,1]){
    const reach=side*(10+19*u)*s;
    for(let i=0;i<8;i++){
      const v=i/8;
      const x=p.x+reach*(1-v*.54);
      const y=p.y+s*(5-u*6+3*v*v);
      pixel(c,x,y,rim,2*s,2*s);
      pixel(c,x,y-s,"#fff6d5",2*s,s);
    }
    const y=p.y+s*(5-18*u+10*u*u);
    flare(c,p.x+reach,y,(1-u)*2.2*s,"#fff49a");
    pixel(c,p.x+.73*reach,y-s*6,night?"#d9ebff":"#fffbc0",1.75*s);
  }
  c.restore();
}
export function impact(c:Context,move:CrownMove,field:Targets,d:number,night:boolean,t:number) {
  const s=unit(field,move);
  const {recipe,hero,table,health,market,king,knight:m,launch,apple}=field;
  const result=move.result;
  if(!result || result.outcome==="cancel" || d>1.53)return;
  const hit=result.outcome==="hit";
  const chipList=result.chips??[];
  const first=chipList[0];
  const fromSlot=(slot?:string)=> slot ? field.slots[slot] : undefined;
  c.save();
  c.globalAlpha*=1-ease((d-1.25)/.26);
  switch(move.kind) {
    case "apple": {
      const end=fromSlot(move.slot);
      if(!end || !apple.size)break;
      // The rules have removed the chip already. Hold it at its old
      // position until contact, then send that same ingredient flying.
      if(first && d<.415)chip(c,end,end.size/31,first.type);
      // The sprite's pivot is at the stem. On release, follow its centre
      // of mass instead, carrying the pendulum angle into the fall.
      const release=t-d,angle=ripeSwing(release);
      const from={x:apple.x-14*1.28*s*sin(angle),y:apple.y+14*1.28*s*cos(angle)};
      const landing={x:end.x,y:end.y-9*s};
      const travel=clamp(d/.415),drop=travel*travel;
      const bounce=clamp((d-.415)/.55);
      const p=d<.415 ? {x:blend(from.x,landing.x,travel),y:blend(from.y,landing.y,drop)}
        : mix(landing,{x:landing.x-53*s,y:end.y+36*s},bounce,68*s);
      const scale=blend(1.28,1.55,drop)*(1-ease((bounce-.56)/.44));
      const spin=angle+1.485*cos(release*9)*min(d,.415)-bounce*2.2;
      const shadow=drop*(1-bounce);
      if(shadow>.04) {
        c.save();
        c.globalAlpha*=.36*shadow;
        c.fillStyle=night?"#201333":"#5c1531";
        c.beginPath();
        c.ellipse(end.x,end.y+5*s,17*s*shadow,4*s*shadow,0,0,2*PI);
        c.fill();
        c.restore();
      }
      stamp(c,"apple",p.x+14*scale*s*sin(spin),p.y-14*scale*s*cos(spin),scale*s,1,spin,night);
      if(d>=.415) {
        appleSplash(c,end,s,(d-.415)/.36,night);
        if(first)scatter(c,end,end.size/31,first.type,(d-.415)/.77,1);
        else shatter(c,end.x,end.y,(d-.41)/.56,.82*s);
      }
      break;
    }
    case "gust": {
      const point=first ? field.tray[first.id] ?? field.emptyTray ?? table : table;
      puff(c,field.mouth,point,d,s,night);
      if(first) {
        const u=clamp((d-.54)/.62);
        chip(c,mix(point,{x:point.x+hero.size*.57,y:point.y-hero.size*.18},u,55*s),s*(1-u*u),first.type,u*8);
      }
      break;
    }
    case "raid": {
      const hands=field.letter;
      if (move.party) {
        // On a miss the king gets the unsent letter back.
        const goal=hit?field.courier:king;
        const lift=ease(d/.105);
        const u=ease((d-.105)/.825);
        const arc=min(59*s,Math.abs(goal.x-hands.x)*.19);
        const start=mix(heldLetter(hands,field.actorScale),hands,lift);
        const p=mix(start,goal,u,arc);
        // The letter clears the knight on its way to the invitation tally.
        if(hit)p.y-=arc*.36*pulse(2*u);
        if(u<1) {
          const size=blend(field.actorScale*(.72+.28*lift),s,u)*(1-.42*u);
          c.save();
          c.translate(p.x,p.y);
          c.rotate(-.28*sin(Math.PI*2*u));
          envelope(c,{x:0,y:0},size);
          c.restore();
          if(u>.07)flare(c,p.x-11*size,p.y+3*size,2*size);
        }
        shatter(c,goal.x,goal.y,(d-.88)/.46,s*.58);
        break;
      }
      // In Boss Rush the marked ingredient flies to the waiting Dee.
      // Pause in the raised hands before it lands on Dedede's board.
      const pick=field.loot??recipe??market[move.marks[0]]??table;
      const goal=hit?field.kingTable:king;
      const catchAt=ease(d/.44),send=ease((d-.62)/.44);
      const p=send?mix(hands,goal,send,30*s):mix(pick,hands,catchAt,35*s);
      if(first && d<1.06)chip(c,p,blend(s,field.actorScale*.82,catchAt-send),first.type);
      shatter(c,goal.x,goal.y,(d-1)/.46,s*.7);
      break;
    }
    case "hammer": {
      const p=field.hammer;
      wave(c,p,s,(d-.35)/.59);
      const u=clamp((d-.39)/.71);
      // The pouch bearer delivers a forged drop. Only direct damage or
      // points travel from the hammer itself.
      if(first)glow(c,p.x,p.y,s*32*pulse(u),"#ffe473cd");
      else if(hit)link(c,p,mix(p,move.party ? field.kingScore : health,u),d,pulse(u),"#ffce66");
      shatter(c,p.x,p.y,(d-.36)/.61,s);
      break;
    }
    case "slash": {
      const end=hit?(move.party ? field.board : health):{x:(m.x+health.x)/2,y:m.y};
      const u=clamp((d-.22)/.49);
      if(d>.21 && u<1) {
        for(let j=2;j>=0;j--) {
          const p=mix(m,end,Math.max(0,u-j*.062),16*s);
          c.save(); c.globalAlpha*=1-j*.32;
          stamp(c,"crescent"+Number(u>.38),p.x,p.y+s*24,s*1.69,-1,.11);
          c.restore();
        }
      }
      shatter(c,end.x,end.y,(d-.67)/.56,s);
      break;
    }
    case "tornado": {
      const u=clamp(d/.79);
      if (move.party) {
        const end=hit ? field.knightScore : m;
        const p=mix(hit?hero:field.knight,end,ease(u),35*s);
        if (u<1) {
          stamp(c,"vortex"+step(d*14,7),p.x,p.y+14*s,s*(.5+.28*pulse(u)),1,0,night);
          if (hit) flare(c,p.x,p.y,5*s,"#fff4a5");
        }
        shatter(c,end.x,end.y,(d-.77)/.47,.57*s);
        break;
      }
      const p=mix(m,table,u,48*s);
      const size=s*(.3+u*1.5)*(1-ease((d-.86)/.41));
      stamp(c,"vortex"+step(d*14,7),p.x,p.y+21*size,size,1,0,night);
      chipList.forEach((token,i)=>scatter(c,field.tray[token.id]??table,s,token.type,(d-.69-i*.041)/.54,i%2?-1:1));
      break;
    }
    case "launch": {
      const u=clamp((d-.32)/.47);
      const destination=move.party ? field.board : health;
      const goal=hit?destination:mix(launch,destination,.62);
      const size=field.actorScale;
      const land={x:m.x,y:m.y+23*size};
      const p=d<.79?mix(launch,goal,u,38*s):mix(goal,land,ease((d-.79)/.31),-33*s);
      if(d>=.32 && d<1.1) {
        link(c,launch,p,d,.83,"#ffcf5f");
        for(let i=0;i<4;i++){
          const angle=18*d+i*1.57;
          flare(c,p.x+32*s*cos(angle),p.y+29*s*sin(angle),3*s);
        }
        const zoom=blend(1.87*size,1.41*s,pulse((d-.32)/.78));
        knight(c,"dive"+step(d*11,4),p.x,p.y,zoom,d,night,true,d<.79 || d>1.04?-1:1);
      }
      wave(c,goal,s,(d-.79)/.6);
      shatter(c,goal.x,goal.y,(d-.79)/.62,s*1.12);
      if (move.party && hit && d>.79) {
        for(const [i,end] of [field.kingScore,field.knightScore].entries()) {
          if(move.castle && !(move.castle.charge & (i+1))) continue;
          const q=mix(goal,end,ease((d-.79)/.55),48*s);
          flare(c,q.x,q.y,7*s*pulse((d-.79)/.62));
        }
      }
      break;
    }
  }
  c.restore();
}
