import { report } from "./castleArrival";
import { seizure } from "./magolorSeizure";
import { appleAnchor, groveActor, rootLine, treeGround } from "./groveFloor";
import type { CrownArena } from "../game/crown";
import type { Frame } from "./CrownCanvas";
import {
  backdrop, blend, calmFace, clamp, ease, escargoon, fitting, flare, fragment, ghost, glow, king, kirby, knight,
  loop, mix, pixel, pulse, rootedTree, shadow, shatter, stamp, step, streak, groveBark, texture, type Point,
} from "./crownArt";
import { action, fracture, strike, type Shot } from "./storyScript";
const {cos,sin,PI,round}=Math;
type Context=CanvasRenderingContext2D;
type Scene={c:Context; t:number; a:number; night:boolean; arena:CrownArena; width:number};
const groveFoot=262;

function voidSky({c,t,width}:Scene,rings=false) {
  const l=-width/2;
  c.fillStyle="#08051c";
  c.fillRect(round(l),0,round(width),360);
  glow(c,0,115,240,"#69216a99");
  glow(c,-180,240,150,"#32178775");
  glow(c,238,179,193,"#36159968");
  c.fillStyle="#643b86";
  for(let i=0;i<145;i++) {
    if(!(i%8) || i%5===1) continue;
    const a=i*2.4+t*(.03+i%4*.005);
    const r=(i%15*29+10+t*8)%550;
    c.fillRect(round(cos(a)*r),round(150+sin(a)*r*.59),i%4?1:2,1);
  }
  c.fillStyle="#946bc4";
  for(let i=1;i<145;i+=5) {
    if(!(i%8)) continue;
    const a=i*2.4+t*(.03+i%4*.005);
    const r=(i%15*29+10+t*8)%550;
    c.fillRect(round(cos(a)*r),round(150+sin(a)*r*.59),i%4?1:2,1);
  }
  for(let i=0;i<145;i+=8) {
    const a=i*2.4+t*(.03+i%4*.005);
    const r=(i%15*29+10+t*8)%550;
    flare(c,cos(a)*r,150+sin(a)*r*.59,1.7+sin(t*3+i),"#ead2ff");
  }
  if(!rings)return;
  c.fillStyle="#a27aff5c";
  for (let j=0;j<5;j++) {
    const rx=100+j*31;
    for(let i=0;i<144;i++){
      if (sin(i*.09)<-.45)continue;
      const a=i*.044+t*.2+j*2;
      c.fillRect(round(cos(a)*rx),round(233+sin(a)*rx*.16),2,1);
    }
  }
}

function grove({c,t,night,width}:Scene,face:number,crowned:boolean,x=0,recoil=0) {
  // Keep the roots on the grass and extend the canopy to the far edge
  // of the shot even when Magolor shares the frame.
  const scale=Math.min(1.28,(width/2-Math.abs(x))/112);
  return groveActor(c,t,night,{x,top:groveFoot-rootLine*scale,scale,face,crowned,recoil},width+2*Math.abs(x));
}

function land(s:Scene) {
  const {c,t,a,night,width}=s;
  const hit=a-strike.hit;
  const roots=a-action.roots;
  const kick=14*pulse(hit/.18)-6*pulse((hit-.18)/.24)+2*pulse((hit-.42)/.31);
  const face=hit<0?calmFace(t+1):hit<.48?4:hit<1.64?3:hit<1.99?4:9;
  const knot=grove(s,face,hit>=0,0,kick);
  const u=(a-strike.start)/(strike.hit-strike.start);
  // Match the departing piece's rightward motion. Enter through the
  // canopy between the title and the controls, clear of both overlays.
  const start={x:-Math.min(width*.23,169),y:-20};
  if(u>0 && u<1.82)streak(c,start,knot,u);
  if(u>0 && u<1) {
    const p=mix(start,knot,u);
    glow(c,p.x,p.y,47,"#fff28abf");
    fragment(c,"bough",p.x,p.y,blend(1.57,knot.size,u),t,-.85*(1-u)-.48,night);
  }
  if(hit>=0) {
    lockFlash(c,knot,hit,1.72);
    // Splinters fly down and to the left, leaving the gold in the trunk.
    for(let i=0;i<19;i++) {
      const v=clamp(hit/(.48+.042*(i%8)));
      if(v===1)continue;
      const x=knot.x+(.32+sin(i*2.4))*-v*(67+7*(i%9));
      const y=knot.y+v*v*134-pulse(v)*(12+(i*19)%43);
      const r=1+(i%5)*(1-v);
      pixel(c,x,y,"#682736",r+2,2.8);
      pixel(c,x+1,y,"#ffce78",r,1.4);
    }
    for(let i=0;i<9;i++) {
      const v=clamp((hit-i*.021)/(1.05+i*.121));
      if(!v || v>=1)continue;
      const x=knot.x+(i%2?-1:1)*(23+9*i)*(1-(1-v)**3)+11*sin(v*11+i);
      stamp(c,"leaf"+step(v*15+i,5),x,knot.y+v*179-58*pulse(v),1.06*(1-v**6),i%2?1:-1,v*5+i,night);
    }
    // The last pulse travels down the bark before the roots break ground.
    const light=clamp((hit-1.06)/1.44);
    if(light>0 && light<1) {
      const y=blend(knot.y,247,ease(light));
      const x=blend(knot.x,38,ease(light))+8*sin(light*10);
      glow(c,x,y,31*pulse(light),"#ffe268c2");
      flare(c,x,y,4*pulse(light));
    }
  }
  blockade(s,roots,true);
}

function blockade(s:Scene, growth:number, dust=false) {
  if(growth<=0)return;
  const {c,t,night,width}=s;
  const ink=groveBark[+night];
  const reach=Math.min(158,width*.43);
  for(let i=0;i<9;i++) {
    const dir=i%2?1:-1;
    const u=ease((growth-.035*i)/.72);
    const x=round((i-4)*reach/4);
    const h=round((24+(i*31)%39)*u);
    for(let j=0;j<h;j++) {
      const v=j/h;
      const r=round((12+i%5)*u*(1-v)**.66);
      const center=x+dir*round(u*(15*v+7*sin(v*5)+v*sin(3*t+i)));
      const y=272-j;
      pixel(c,center-r-1,y,ink[0],2*r+3,1);
      if(r<1)continue;
      pixel(c,center-r,y,ink[2],2*r,1);
      pixel(c,center-round(r*.55),y,ink[4],round(1.32*r),1);
      pixel(c,center+round(r*.26),y,ink[6],Math.max(1,round(r*.28)),1);
      if(r>5)pixel(c,center-round(r*.19+sin(j/5)),y,ink[3]);
    }
    if(dust&&u>0&&u<1&&i%2===0)stamp(c,"puff"+step(4*u,4),x,270-9*pulse(u),.49,dir,0,night);
  }
}

function traveller(s:Scene,x:number,y:number,z:number,pose:number,dir=1) {
  const friend=texture(kirby);
  if(!friend.naturalWidth)return;
  const {c,night}=s;
  shadow(c,x,267,12*z,night);
  c.save();
  c.translate(round(x),round(y));
  c.scale(dir*z,z);
  c.drawImage(friend,(pose%8)*96,(pose>>3)*48,96,48,-48,-40,96,48);
  c.restore();
}

function offer(s:Scene,x:number,face:number,drop:number,catchAt:Point) {
  const {c,night,t,width}=s;
  const scale=Math.min(1.28,(width/2-Math.abs(x))/112);
  const top=round(groveFoot-rootLine*scale);
  const span=(width+2*Math.abs(x))/scale;
  const stem=appleAnchor(span,-1,0);
  const lift=8*pulse((drop+.46)/.48);
  treeGround(c,x,groveFoot,scale,night);
  rootedTree(c,t,night,{x,top,scale,face,crowned:false,reach:Math.max(201,span/2+42),
    branches:{reach:-stem.x,lift,side:-1}});
  const other=appleAnchor(span,1,0);
  stamp(c,"apple",x+other.x*scale,top+other.y*scale,1.18*scale,1,.1*sin(t*2),night);
  const catchTime=clamp(drop/.64);
  const start={x:x+stem.x*scale,y:top+(stem.y-lift)*scale};
  const p=mix(start,catchAt,catchTime,6);
  stamp(c,"apple",p.x,p.y,1.18*scale,-1,.1*sin(t*2)*(1-catchTime)+.19*pulse(catchTime),night);
}

function apple(s:Scene) {
  const {a,width}=s;
  const x=Math.min(104,width*.205),scale=Math.min(1,width/460);
  const treeScale=Math.min(1.28,(width/2-x)/112);
  const kx=-149*scale;
  const end={x:kx+34*scale,y:265-28*treeScale};
  offer(s,x,13,a-.59,end);
  traveller(s,kx,267-12*pulse((a-1.34)/.45),1.52*scale,0);
}

// A short inward snap, a reflection on the setting, then just the
// seated gold. Reserve the expanding burst for when a piece breaks.
function lockFlash(c:Context,p:Point,dt:number,size:number) {
  if(dt<0 || dt>.54)return;
  const u=ease(dt/.22);
  glow(c,p.x,p.y,27*size*(1-u),"#fff9b7cd");
  if(u<1)for(let i=0;i<7;i++) {
    const angle=i*2*PI/7;
    const r=size*(24-16*u);
    flare(c,p.x+r*cos(angle),p.y+r*sin(angle),size*(2.5-2*u),"#fff8a1");
  }
  flare(c,p.x-3*size,p.y-4*size,4*size*pulse((dt-.08)/.46),"#ffffd9");
}

function audience(s:Scene) {
  const {c,t,a,night,width}=s;
  const z=Math.min(1,width/421);
  const march=ease(a/1.25);
  const raise=ease((a-1.13)/.7);
  const present=ease((a-action.show)/.87);
  const inspect=ease((a-action.show-.94)/.89)*(1-ease((a-action.guess-.44)/.66));
  const wonder=pulse((a-action.guess-.31)/2.25);
  const nod=pulse((a-action.inspect-.12)/.61);
  const claim=a-action.claim;
  const handoff=ease((claim-2.44)/.49);
  const take=ease((claim-2.86)/.84);
  const stepUp=ease((claim-1.78)/.86);
  const foot=257;
  const ex=blend(-width/2-89,(-112+16*present-13*take)*z,march);
  const ey=foot-6*(1-march)*Math.abs(sin(t*13));
  const dx=(97-17*inspect-25*stepUp+23*take)*z;
  const talk=a>=1.34 && a<action.inspect || a>action.guess && a<action.claim;
  const duty=take>.24?"bow":talk?"order":"ready";
  escargoon(c,ex,ey,2.35*z,t,night,duty);
  const lean=inspect>.51 || claim>2.25 && claim<3.23;
  const demand=claim>1.92 && claim<2.25;
  const pose=demand?"call"+step((claim-1.92)*13,5):lean?"duck"+loop(t*4,3):"stand"+loop(t*4,4);
  shadow(c,dx,foot,79*z,night);
  king(c,pose,dx,foot+5*nod*z,3.05*z,t,night,false,-1);
  // Escargoon carries the band low, then holds it up. Dedede only takes
  // its weight on "Give it here", once both hands have met.
  const show=ex+(57+10*raise)*z;
  const handY=ey-(51+22*raise+9*present-13*wonder+3*sin(t*2.7))*z;
  const p=mix({x:show,y:handY},{x:dx-83*z,y:foot-(74+34*take)*z},handoff,4*z);
  const angle=(.13*sin(t*3.2)+.44*wonder-.19*inspect)*(1-handoff)+.31*take;
  fragment(c,"band",p.x,p.y,1.52*z,t,angle,night);
  flare(c,p.x-8*z,p.y-16*z,7*z*pulse((a-1.67)/.79),"#ffffaf");
  flare(c,p.x+9*z,p.y+6*z,4*z*pulse((a-action.show-.28)/.61));
  if(handoff>0)stamp(c,"grip",blend(dx-57*z,p.x+12*z,handoff),p.y+13*z,2.87*z,-1,.19,night);
}

// The puller rocks back on planted feet. The other character skids
// towards the grip. At the fracture the two hands have one common pivot.
function wrestle(a:number) {
  const left=pulse((a-.02)/.76)+.58*pulse((a-1.51)/.66);
  const right=pulse((a-.71)/.88);
  const strain=ease((a-1.68)/.76);
  return {left,right,strain,x:-25*left+29*right+strain*2.1*sin(a*57),
    y:-8*left-5*right-4*strain,angle:-.36*left+.39*right-.14*strain};
}

function dimThrone(s:Scene,amount:number) {
  if(amount<=0)return;
  const {c,width}=s;
  c.save();
  c.globalAlpha=.51*amount;
  pixel(c,-width/2,-400,"#130934",width,1200);
  c.restore();
}

function struggle(s:Scene,shot:"warning"|"tug"|"split") {
  const {c,t,a,night,width}=s;
  const warning=shot==="warning",tug=shot==="tug",split=shot==="split";
  const side=Math.min(1,width/478);
  const z=1.96*side,maskZ=z*1.22;
  const dt=split?a-fracture.break:-1;
  const recoil=ease(dt/.34);
  const pull=warning?ease((a-action.reach-1.62)/.89):1;
  const enter=warning?ease(a/.77):1;
  const refuse=warning?pulse((a-action.refuse-.24)/1.32):0;
  const {left,right,strain,x,y,angle}=wrestle(tug?a:split?2.53:0);
  const snatch=x-13*refuse;
  const foot=257;
  const kingX=(snatch-57-19*(1-pull)-40*recoil-15*pulse(dt/.61)+15*left-4*strain)*side;
  const knightX=blend(width/2+68,(snatch+48+66*(1-pull)+48*recoil+24*pulse(dt/.73)-14*right+4*strain)*side,enter);
  const capHit=split?a-fracture.king:-1;
  const maskHit=split?a-fracture.knight:-1;
  const kingY=foot-(30*pulse(dt/.58)+8*pulse(capHit/.21)+4*right)*side;
  const knightY=foot-(36*pulse(dt/.63)+10*pulse(maskHit/.21)+7*left+
    (1-pull)*(75*(1-enter)+32+4*sin(t*5)))*side;
  const turn=warning && a<.37;
  const capReel=dt>=0 && capHit<-.11,maskReel=dt>=0 && maskHit<-.12;
  const pose=capReel?"reel"+Math.min(4,Math.floor(dt*7.5))
    :turn?"duck0":split && capHit<.37?"duck1":"stand"+loop(t*5,4);
  const mk=pull<.92?"wings"+step(t*7,4)
    :maskReel?"dazed"+[0,1,4,1][step(dt*4.8,4)]:split && maskHit<.41?"dazed4":"guard"+loop(t*4,4);
  const attendant=(-175-21*recoil-9*refuse)*side;
  dimThrone(s,split?1-ease((a-1.49)/.95):tug?ease((a-1.43)/1.1):0);
  escargoon(c,attendant,foot-3,1.34*side,t,night,enter<.17?"bow":warning&&a>1.46&&a<action.refuse?"ready":"startled");
  shadow(c,kingX,foot,28*z,night);
  shadow(c,knightX,foot,20*z,night);
  const grasp=pull>=.92 && dt<0;
  if(grasp) {
    stamp(c,"lean",kingX,kingY-10*left*side,z,1,-.216*left+.06*right+.06*strain,night);
    stamp(c,"brace",knightX,knightY,maskZ,-1,.31*right-.065*left-.04*strain,night);
    for(const [force,skid,dir] of [[right,kingX,-1],[left,knightX,1]]) {
      if(force>.18)stamp(c,"puff"+step(force*3.9,4),skid+dir*43*side,foot-5*side,.32*side*force,dir,0,night);
    }
  } else {
    king(c,pose,kingX,kingY,z,t,night,capHit>=0,turn?-1:1);
    knight(c,mk,knightX,knightY,maskZ,t,night,maskHit>=0);
  }
  const turning=warning?ease((a-.19)/.39):1;
  const hands={x:blend(kingX-53*side,(snatch-21*(1-pull))*side,turning),
    y:foot+(-52-18*(1-pull)+y-8*left-7*refuse+4*pulse(turning))*side};
  const tilt=angle+.24*(1-pull)-.17*refuse;
  const bandSize=1.22*side;
  if(dt<0) {
    fragment(c,"band",hands.x,hands.y,bandSize,t,tilt,night);
    const crack=split?1:tug?ease((a-1.67)/.63):0;
    if(crack>0) {
      c.save();
      c.globalAlpha=crack;
      stamp(c,"splitLine",hands.x,hands.y,bandSize,1,tilt);
      glow(c,hands.x,hands.y,49*crack,"#ffe2739f");
      flare(c,hands.x,hands.y,crack*5);
      c.restore();
    }
    stamp(c,"grip",hands.x+(1-turning*2)*14*side,hands.y+(grasp?4:9)*side,z,turn?-1:1,.15,night);
    if(grasp) {
      const fist={x:hands.x+12*side,y:hands.y+12*side};
      const arm={x:knightX-11*maskZ,y:knightY-13*maskZ};
      c.save();
      c.lineCap="round";
      for(const [i,color] of ["#130528","#4a1374","#9080ee"].entries()) {
        c.strokeStyle=color;c.lineWidth=(14-4*i)*side;
        c.beginPath();
        c.moveTo(arm.x,arm.y);c.lineTo(fist.x,fist.y);c.stroke();
      }
      c.restore();
      stamp(c,"glove",fist.x,fist.y,z,-1,-.18,night);
    }
    return;
  }
  // Keep the halves over the dark seat and track the precise inlays on
  // the hat and mask. Each recoils on its own contact frame.
  const cap=fitting(pose,kingX,kingY,z,1);
  const mask=fitting(mk,knightX,knightY,maskZ,-1);
  for(const [i,end] of [cap,mask].entries()) {
    const contact=i?maskHit:capHit;
    if(contact<0) {
      const u=clamp(dt/((i?fracture.knight:fracture.king)-fracture.break));
      const dy=(i?11:-11)*bandSize;
      const start={x:hands.x-sin(tilt)*dy,y:hands.y+cos(tilt)*dy};
      const target=i?fitting("dazed4",knightX,foot,maskZ,-1):fitting("duck1",kingX,foot,z,1);
      const p=mix(start,target,u,(48+i*21)*side);
      const spin=blend(tilt,i?PI:-2*PI,ease(u));
      const flip=cos(PI*ease((u-(i?.34:.1))/.45));
      fragment(c,i?"barb":"plume",p.x,p.y,blend(bandSize,(i?1.25:1.31)*side,u),t,spin,night,flip);
    }
    lockFlash(c,end,contact,1.34*side);
  }
  shatter(c,hands.x,hands.y,dt/.77,1.34);
}

function release(s:Scene) {
  const {c,a,t,arena,night,width}=s;
  const off=Math.min(width*.205,104);
  const z=Math.min(1,width/460);
  const dt=a-1.48;
  const ends:{point:Point; key:"bough"|"plume"|"barb"; size:number; angle:number}[]=[];
  if(arena==="grove") {
    const point=grove(s,dt<0?4:dt<.66?12:13,a<.32,off);
    ends.push({point,key:"bough",size:point.size,angle:-.48});
    blockade(s,1-ease(dt/.92));
    const walk=ease((a-1.71)/1.26);
    traveller(s,blend(-width/2-41,-149*z,walk),267,1.52*z,walk<1?8+step(t*10,8):0);
  } else {
    dimThrone(s,1-ease((dt-.18)/1.1));
    escargoon(c,-192*z,259,1.22*z,t,night,dt<.41?"startled":"ready");
    for(const i of [-1,1])shadow(c,off*i,256,39*z,night);
    const cap=king(c,dt<.88?"reel3":"stand"+loop(t*4,4),-off,256,1.77*z,t,night,a<.32);
    const mask=knight(c,dt<.88?"dazed1":"guard"+loop(t*3,4),off,256,2.16*z,t,night,a<.53);
    ends.push({point:cap,key:"plume",size:1.18*z,angle:.36},{point:mask,key:"barb",size:1.13*z,angle:PI});
  }
  ends.forEach(({point:end,key,size,angle},i)=>{
    const lift=a-.32-i*.21;
    const rise=ease(lift/(1.16-i*.21));
    const p=mix(end,{x:end.x*.67,y:end.y-(arena==="grove"?31:51)},rise);
    if(lift>=0)fragment(c,key,p.x,p.y,size*(1+.23*rise),t,angle+rise*.65,night,key==="bough"?1:-1,dt/.68);
    const glint=pulse((lift+.1)/.24);
    if(glint>.01) {
      glow(c,end.x,end.y,21*size*glint,"#ffe892cc");
      flare(c,end.x,end.y,6*size*glint,"#fffac5");
    }
    shatter(c,p.x,p.y,dt/.85,1.35);
  });
}

function depart(s:Scene) {
  const {c,a,t,night,width}=s;
  const z=Math.min(1,width/460);
  const x=Math.min(width*.205,104);
  const leave=ease((a-.42)/1.17);
  escargoon(c,-192*z,259,1.22*z,t,night,"ready");
  shadow(c,-x,256,39*z,night);
  shadow(c,x,256,39*z*(1-leave),night);
  king(c,"stand"+loop(t*4,4),-x,256,1.77*z,t,night,false);
  knight(c,"wings"+step(t*7,4),blend(x,width/2+96,leave),256-77*ease(a/.69)-112*leave,2.16*z,t,night,false,a<.46?-1:1);
}

function unravel(s:Scene) {
  const {c,a,t,night}=s;
  voidSky(s,true);
  ghost(c,0,140,286,t,"win",Math.max(0,a-.42),night,true);
  const u=ease((a-.68)/1.14);
  c.save();
  c.globalAlpha=u;
  const y=blend(135,189,u)-24*ease((a-2.01)/.65)+4*sin(t*2);
  stamp(c,"look",0,y,3.1,1,0,night);
  c.restore();
  // The gold becomes visible again only as it comes out of the model.
  const lift=ease(a/.42);
  const shardY=blend(115,79,lift)-39*u;
  fragment(c,"crest",0,shardY,1.36*ease(a/.35),t,.17*u,night,1,(a-.42)/1.15);
  shatter(c,0,shardY,(a-.42)/1.09,1.5);
  for(let i=0;i<7;i++) {
    const r=1-ease((a-1.24)/2.16);
    flare(c,(76+11*i)*r*cos(i*2.4),y+(76+11*i)*r*sin(i*2.4),pulse(r)*3);
  }
}

function home(s:Scene) {
  const {c,a,t,night,width}=s;
  const z=Math.min(1,width/506);
  const x=-111*z,treeX=69*z;
  const treeScale=Math.min(1.28,(width/2-treeX)/112);
  const dt=a-action.offer;
  const bow=ease((a-1.53)/.72)*(1-ease((dt+.07)/.72));
  const y=210-(29-12*bow)*z+3*sin(t*2);
  const apple={x:x+39*z,y:y-17*z};
  offer(s,treeX,dt<.84?calmFace(t):13,dt-.84,apple);
  c.save();
  c.globalAlpha=ease((a-.14)/.62);
  shadow(c,x,263,36*z,night);
  const arrive=1-ease((a-.12)/1.14);
  if(arrive>0)stamp(c,"drift"+loop(t*8,3),x-arrive*64*z,y-32*arrive,2.02*z,1,0,night);
  else {
    // Check the bare hood first. The hands lower to meet the apple.
    const check=ease((a-1.27)/.48)*(1-ease((a-2.24)/.43));
    const reach=ease((dt-.22)/1.26);
    stamp(c,"lift",x,y,2.02*z,1,0,night);
    if(bow<.67)stamp(c,"eyesOpen",x,y,2.02*z,1,0,night);
    const palm=apple.y+28*treeScale-3*z;
    stamp(c,"mitt0",blend(x-(21+4*check)*z,apple.x-14*z,reach),blend(y+(18-45*check)*z,palm,reach),1.9*z,1,.32*reach,night);
    stamp(c,"mitt1",blend(x+21*z,apple.x+12*z,reach),blend(y+(18-41*check)*z,palm,reach),1.9*z,1,-.36*reach,night);
  }
  c.restore();
}

export function drawStory(frame:Frame,arena:CrownArena,shot:Shot,age:number,still:number) {
  const {c,w,h,t,night,motion}=frame;
  // On a portrait display the camera pulls back far enough for both
  // characters and the full path of the shard to stay inside the frame.
  const k=Math.min(h/360,w/346);
  const width=Math.ceil(w/k);
  const a=motion?age:still;
  if(shot==="report") {
    report(frame,age,still);
    return;
  }
  const s={c,arena,t:motion?t:still,a,night,width};
  const rift=shot==="seize" || shot==="unravel";
  if(!rift)backdrop(c,arena,night,t,(h-360*k)*.38+(arena==="grove"?groveFoot:256)*k,k);
  if(h/k>360 && rift)pixel(c,0,0,"#08051c",w,h);
  c.translate(round(w/2),round((h-360*k)*.38));
  c.scale(k,k);
  switch(shot) {
    case "seize": voidSky(s);seizure(c,width,a,night);break;
    case "landing": land(s);break;
    case "apple": apple(s);break;
    case "stairs": depart(s);break;
    case "unravel": unravel(s);break;
    case "home": home(s);break;
    case "audience": audience(s);break;
    case "warning": case "tug": case "split": struggle(s,shot);break;
    case "free": release(s);break;
  }
  // Open directly on the burst. A fade would hide the flying pieces.
  if(motion && ["landing","free","home"].includes(shot)) {
    c.globalAlpha=1-ease(a/.29);
    pixel(c,-width/2,-h,"#0e0928",width,3*h);
  }
}
