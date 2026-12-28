import { blend, ease, pixel, pulse } from "./crownArt";
import { withdrawAt } from "./crownMotion";
import { burrow } from "./groveFloor";
import type { CardBox, StumpDeck } from "./groveDeck";
import { timber } from "./groveRoot";
import type { Step } from "./groveWood";

type Surface=CanvasRenderingContext2D;
const {min,max,abs,sin,cos,hypot,PI,round}=Math;
export const landAt=1.14;

// The stem coils beside the pile before the wave reaches the card.
// After the tip uncurls, the card coasts through the end of its arc.
export const release=.895;
export function dealPose(from:StumpDeck,to:CardBox,t:number) {
  const travel=ease((t-.505)/(landAt-.505));
  const lift=pulse((t-.30)/(landAt-.30))**2;
  const load=pulse((t-.26)/.44)**2;
  const turn=ease((t-.51)/.495);
  const tilt=blend(Math.acos(from.height/from.width),PI,turn);
  const width=blend(from.width,to.width,travel)*(1+.26*lift);
  const flat=blend(from.width,to.height,travel);
  const height=max(1.2,flat*abs(cos(tilt))*(1+.26*lift));
  const {side,span,size}=from.ground;
  const distance=hypot(to.x-from.x,to.y-from.y);
  const direction=Math.tanh((to.x-from.x)/62);
  const windup=min(17*size,span-abs(from.x)-from.width*.55);
  const x=blend(from.x,to.x,travel)-direction*load*windup
    +direction*min(22,distance*.057)*pulse((t-.515)/.59)**2;
  const y=blend(from.y,to.y,ease((t-.545)/(landAt-.545)))
    -load*17*size-lift*min(56,18+distance*.085);
  const angle=direction*(.17*load-.32*lift+.21*pulse((t-.8)/.34)**2);
  const gripX=x+side*cos(angle)*width*.49;
  const gripY=y+side*sin(angle)*width*.49;
  const skew=sin(tilt)*.36*lift*(cos(tilt)<0?-1:1);
  return {x,y,width,height,angle,gripX,gripY,skew,front:cos(tilt)<0,lift,travel};
}

function card(c:Surface,p:ReturnType<typeof dealPose>,art:HTMLImageElement,night:boolean){
  const {x,y,angle,width,height,lift,skew}=p;
  c.save();
  c.translate(x,y);c.rotate(angle);
  c.imageSmoothingEnabled=true;
  // Project the edges of the tilted card onto a trapezoid. The near edge
  // grows as the face rolls over, while the far edge recedes.
  const k=(v:number)=>1/(1+skew*v);
  const corner=(u:number,v:number)=>c.lineTo(u*width*k(v),v*height*k(v));
  c.beginPath();
  corner(-.5,-.5);corner(.5,-.5);corner(.5,.5);corner(-.5,.5);
  c.closePath();
  if(lift>.01){
    c.save();
    c.fillStyle="#31152922";
    for(let i=0;i<3;i++){
      c.translate(lift, lift*(i?4:9));c.fill();
    }
    c.restore();
  }
  c.fillStyle="#f8deb3";
  c.fill();
  c.strokeStyle="#ac6b51";c.lineWidth=1+lift;
  c.stroke();c.clip();
  if(art.naturalWidth){
    const rows=abs(skew)<.008?1:max(2,round(height*.6));
    for(let i=0;i<rows;i++){
      const v=i/rows-.5,next=(i+1)/rows-.5;
      const dy=height*v*k(v),w=width*k((v+next)/2);
      c.drawImage(art,0,art.naturalHeight*i/rows,art.naturalWidth,art.naturalHeight/rows,
        -w/2,dy,w,height*next*k(next)-dy+(rows>1?.6:0));
    }
  }
  if(!p.front && night){
    c.fillStyle="#47305837";c.fill();
  }
  c.restore();
}

function turf(c:Surface,ground:StumpDeck["ground"],t:number,night:boolean,over:boolean){
  const {x,y,size}=ground;
  const open=ease(t/.105)*(1-ease((t-1.62)/.14));
  const radius=12*size*open;
  if(radius<.5)return;
  if(!over){
    c.fillStyle=night?"#160e2d75":"#39213455";
    c.beginPath();c.ellipse(x,y,1.75*radius,.52*radius,0,0,2*PI);c.fill();
    c.fillStyle=night?"#18142b":"#49283b";
    c.beginPath();c.ellipse(x,y,1.16*radius,.37*radius,0,0,2*PI);c.fill();
    return;
  }
  burrow(c,x,y+1,radius,night,8);
  // Displaced soil rises on emergence and falls back into the opening.
  for(let i=0;i<9;i++){
    const u=(t-.045-i*.009)/.34;
    if(u<=0 || u>=1)continue;
    const dx=(i%2?-1:1)*(6+u*(13+i%4*4))*size;
    const dy=(2+4*u*(1-u)*(6+i%5*3))*size;
    const r=max(1,round(size*(1+i%3)*pulse(u)));
    pixel(c,x+dx,y-dy,night?"#55314c":"#74383a",r+1,r);
    pixel(c,x+dx,y-dy,night?"#ba7873":"#e8a768",r,1);
  }
}

// A single unbroken tendril. The bend travels along its length, so the
// base starts the cast while the tip is still curled around the edge.
type Grip = Pick<ReturnType<typeof dealPose>, "gripX" | "gripY" | "lift" | "travel">;
function tendril(ground:StumpDeck["ground"],grip:(time:number)=>Grip,t:number) {
  const {x:bx,y:by,side,size,span}=ground;
  // Carry the tip's velocity through release, then bleed it off as the
  // card pulls away. The returning wave can start before the card lands.
  const tailTime=t<=release?t:release+.052*(1-Math.exp(-(t-release)/.052));
  const p=grip(tailTime);
  const unwind=ease((t-release)/.44);
  const follow=pulse((t-release)/.34)**2;
  const flex=pulse((t-.24)/1.23);
  const width=blend(size,1,p.travel);
  const tip=width*(1+.62*p.travel+.3*p.lift);
  const tension=ease((t-.23)/.105)*(1-ease((t-release+.04)/.11));
  const drift=side*width*(6-4*tension);
  const x=blend(p.gripX+drift,bx+side*13*size,unwind)
    +side*follow*13*width;
  const y=blend(p.gripY,by-42*size,unwind)+follow*13*width;
  const z=blend(136*p.travel+86*p.lift,12,unwind);
  const distance=hypot(x-bx,y-by);
  const extend=ease((distance-43*size)/150);
  const drop=ease((y-by+30)/118);
  const cast=side*Math.tanh((x-bx)*side/78);
  const amplitude=width*(4+flex*(13+extend*24));
  const arch=width*(53+extend*36+10*flex);
  const driftX=side*width*(29+extend*34);
  const bend=side*width*(39+extend*26);
  const outside=(v:number)=>{
    // Bend into the available space instead of flattening at the screen edge.
    const margin=span-10*width;
    const soft=24*width;
    const edge=margin-soft;
    return abs(v)<=edge?v:Math.sign(v)*(edge+soft*Math.tanh((abs(v)-edge)/soft));
  };
  const spine:Step[]=[[bx,by+7*size,-7,10*size]];
  for(let i=0;i<=24;i++){
    const u=i/24,v=1-u;
    const belly=sin(PI*u);
    const phase=2*PI*((t-.28)*1.62-u*.94);
    const wave=amplitude*belly*belly*sin(phase);
    // Both end tangents stay continuous through the cast and recoil.
    const px=bx*v*v*v+3*(bx+driftX)*u*v*v+3*(x+bend)*u*u*v+x*u*u*u;
    const py=by*v*v*v+3*(by-arch)*u*v*v+3*(y-arch*(.52+.49*drop))*u*u*v+y*u*u*u;
    const dx=wave*side*(.45+.54*drop)-cast*extend*belly*width*14;
    const dy=wave*(.58-.34*drop);
    const depth=z*ease(u)+belly*(22+flex*60+21*cos(phase));
    const radius=blend(9.6*size,2.55*width,u**1.15);
    const sx=blend(px+dx,outside(px+dx),ease(u*5));
    spine.push([sx,py+dy,depth,radius]);
  }
  const end=spine[spine.length-1];
  // The free tip slips across the card and winds into a short spiral.
  const hook:Step[]=[end];
  for(let i=1;i<=10;i++){
    const u=i/10;
    const a=u*(1.85+tension*1.55);
    const reach=tip*(5+5*tension);
    hook.push([end[0]-side*reach*(.95*sin(a*.76)+.26*u),
      y+reach*(.68*sin(a)-.45*u),z+6*sin(u*PI),width*(2.8-2.48*u)]);
  }
  return {spine,hook};
}

// Both kinds of delivery come out of the same hole in the lawn. Paint
// the object between the long stem and the curl holding its leading edge.
export function drawBranch(c:Surface,ground:StumpDeck["ground"],t:number,night:boolean,
  grip:(time:number)=>Grip,held:()=>void) {
  if(t<0 || t>=withdrawAt)return;
  const reach=ease((t-.025)/.235)*(1-ease((t-1.31)/.38));
  const curl=ease((t-.248)/.08)*(1-ease((t-1.24)/.10));
  const {spine,hook}=tendril(ground,grip,t);
  turf(c,ground,t,night,false);
  timber(c,ground,[spine],reach,night,2+grip(t).lift*4,true);
  turf(c,ground,t,night,true);
  held();
  if(curl>0)timber(c,ground,[hook],curl,night,1.2);
}

export function drawDelivery(c:Surface,from:StumpDeck,to:CardBox,t:number,night:boolean,
  back:HTMLImageElement,face:HTMLImageElement) {
  drawBranch(c,from.ground,t,night,time=>dealPose(from,to,time),()=>{
    if(t>=landAt)return;
    const p=dealPose(from,to,t);
    card(c,p,p.front && face.naturalWidth?face:back,night);
  });
}
