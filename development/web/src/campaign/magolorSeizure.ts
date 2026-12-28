import { blend, clamp, ease, flare, fragment, ghost, glow, mix, pixel, pulse, shadow, shatter, stamp, streak, type Point } from "./crownArt";
import { action, scatter } from "./storyScript";

type Context = CanvasRenderingContext2D;
const {sin,cos,round,PI}=Math;
const floor=240;

// The floor stays fixed as the hands take weight. Rasterize its fine
// stonework once at native size, including the widest camera framing.
let floorArt:HTMLCanvasElement|undefined;
function dais(c:Context) {
  if(!floorArt) {
    floorArt=document.createElement("canvas");
    floorArt.width=940;floorArt.height=259;
    const ink=floorArt.getContext("2d")!;
    ink.translate(470,-187);
    stone(ink,floorArt.width);
  }
  c.drawImage(floorArt,-470,187);
}

function stone(c:Context,width:number) {
  const left=-width/2;
  pixel(c,left,188,"#140f2e",width,174);
  const edges=[188,196,211,235,274,340,445];
  const stones=["#342656","#2c234d","#372859","#352859","#30264f"];
  for(let row=0;row<edges.length-1;row++) {
    const y=edges[row],depth=edges[row+1]-y;
    for(let j=0;j<depth-2;j++) {
      const span=52+(j+y-188)*.74;
      for(let i=-11;i<11;i++) {
        const edge=round(span*(i+.31*(row%2)-.18));
        const w=round(span*(i+1+.31*(row%2)-.18))-edge-2;
        const col=stones[(row*19+(i+12)*13)%5];
        pixel(c,edge,y+j,j===0?"#7560a3":j===depth-3?"#1e193d":col,w,1);
        if(j>0)pixel(c,edge,y+j,"#493771",2,1);
      }
    }
  }
  pixel(c,left,187,"#bc8dff",width,1);
  // Edges split open behind the crown and beside the drag marks.
  for(const [x,y,dir] of [[-92,188,-1],[15,196,1],[190,235,1],[-242,211,1],[-56,235,-1],[137,188,-1]]) {
    for(let j=0;j<29;j++) {
      const a=x+dir*round(j*1.5+Math.abs(j-12)+7*sin(j*.44));
      pixel(c,a,y+j,"#191035",6,1);
      pixel(c,a+5,y+j,"#534171",3,1);
    }
  }
  for(let i=0;i<45;i++) {
    const x=(i*277%823)-410,y=197+(i*63%84)+i%9,r=2+i%4;
    pixel(c,x-r,y,"#161235",r*3,2);
    pixel(c,x-r+1,y-r+1,"#241942",2*r,r);
    pixel(c,x,y-r,"#624675",r,2);
  }
  glow(c,0,178,188,"#b97bef25");
  pixel(c,left,275,"#120d293e",width,87);
}

// A hand reaches, plants and stays in place while the body catches up.
// The other hand trails, then makes the next reach.
function crawl(c:Context,t:number,night:boolean) {
  const stride=1.52;
  const cycle=clamp((t-scatter.crawl)/(stride*3))*3;
  const n=Math.min(2,Math.floor(cycle)),u=cycle-n;
  const pull=ease((u-.29)/.56);
  const strideX=37;
  const skid=1-clamp(t/scatter.impact);
  const x=8+strideX*(n+pull)-32*skid**2;
  const rise=pulse((u-.2)/.72);
  const z=3.1;
  const prone=t<scatter.crawl || (t>4.94 && t<action.pursuit+1.23);
  const y=floor-5*rise-1.7*sin(5.4*t);
  shadow(c,x-3,floor,67,true);
  if(prone) {
    stamp(c,"prone",x,floor-9*skid,3.12,1,.13*skid-.022*sin(t*5),night);
  } else {
    const front=x+18+strideX*(ease(u/.29)-pull);
    const back=x+26-strideX*pull;
    const reaching=n%2===0;
    const up=15*pulse(u/.29);
    stamp(c,"mitt1",reaching?front:back,floor-21-(reaching?up:0),2.8,1,-.18,night);
    stamp(c,(u>.4 && u<.81)?"crawl1":"crawl0",x,y,z,1,-.08*rise,night);
    stamp(c,"mitt0",reaching?back:front,floor-10-(reaching?0:up),2.95,1,.16*rise,night);
    if(rise>0)for(let i=0;i<6;i++) {
      const d=clamp((u-.32-.052*i)/.48);
      const r=(1-d)*3;
      if(d>0 && r>.5)pixel(c,x-47-d*37-i*2,floor-3-pulse(d)*(6+i),"#ae92ca",r*2,r);
    }
  }
  return {x:x+11,y:y-59};
}

// Cut in on the instant of impact. All three paths start at the flash,
// with the two tips already clear of the jewel on the first frame.
const origin={x:-72,y:118};
function burst(c:Context,width:number,t:number,night:boolean) {
  if(t>=scatter.settle)return;
  const flash=1-clamp(t/scatter.impact);
  glow(c,origin.x,origin.y,148*flash,"#ffa026e8");
  shatter(c,origin.x,origin.y,.1+.9*t/scatter.settle,2.35);
  flare(c,origin.x,origin.y,64*flash**2,"#fffbdd");
  for(const side of [-1,1]) {
    const left=side<0;
    const end={x:side*(width/2+48),y:left?68:42};
    const first=45/Math.abs(end.x-origin.x);
    const flight=blend(first,1,(t-scatter.launch)/(scatter.gone-scatter.launch));
    const trail=1-ease((t-scatter.gone+.08)/.19);
    c.save();
    c.globalAlpha*=trail;
    streak(c,origin,end,flight);
    c.restore();
    if(flight>=1)continue;
    const p=mix(origin,end,flight);
    fragment(c,left?"band":"bough",p.x,p.y,1.19,t,side*(.79+flight*4.2),night);
  }
}

// Each tendril starts inside the cut edges of the central fragment.
function tendril(c:Context,root:Point,head:Point,t:number,which:number) {
  const growth=clamp((t-.36-which*.14)/(1.94-which*.055));
  if(!growth)return;
  const grab=ease((t-2.1)/.38);
  const seat=ease((t-3.31)/.39);
  const side=which===0?1:-1;
  const bend=[-94,68,-45][which]*(1-grab*.68)*(1-seat);
  const curl=which===2?.74:1;
  const to={x:head.x+side*40*curl,y:head.y+(which===2?-14:2)};
  // Draw back into the jewel when it catches. Leave just the broken
  // center on the hood for the last half second before the flash.
  const reach=(growth*.77+clamp((growth-.83)/.17)*.23)*(1-ease((t-3.4)/.23));
  if(reach<=0)return;
  const path:{x:number;y:number;r:number}[]=[];
  // Sample densely enough to keep the one-pixel outline continuous even
  // during the fastest part of the lunge.
  const samples=Math.ceil(1.9*Math.hypot(to.x-root.x,to.y-root.y)+300);
  for(let i=0;i<=samples*reach;i++) {
    const f=i/samples;
    const u=clamp(f/.79);
    const b=sin(PI*u);
    const wave=sin(u*PI*3.5-t*6.3+which*2.64)*(18-grab*11);
    const p=mix(root,to,u);
    let x=p.x+(wave*.52+side*20)*b;
    let y=p.y+(bend+wave)*b;
    const coil=clamp((f-.79)/.21);
    x-=side*40*curl*(1-cos(coil*1.23));
    y+=sin(coil*1.23)*(which===2?-15:which===0?-26:16);
    const r=(6.5-2.9*f)*(1-.36*seat)*clamp((reach-f)*12+.18);
    path.push({x:round(x),y:round(y),r});
  }
  // Stack the rim, bronze underside, gold and moving specular highlight.
  for(let k=0;k<4;k++) {
    let prev=-1,py=-1;
    const color=["#4a1928","#c66810","#ffbd27","#fff3a2"][k];
    c.fillStyle=color;
    for(const {x,y,r} of path) {
      if(x===prev && y===py)continue;
      prev=x;py=y;
      const radius=round([r+1,r,r*.76,r*.26][k]);
      if(radius<0)continue;
      const top=round(y-(k===3?.48:k===2?.16:0)*r);
      c.fillRect(x-radius,top-radius,2*radius+1,2*radius+1);
    }
  }
  const tip=path[path.length-1];
  flare(c,tip.x,tip.y,3*(1-seat));
  const shine=path[Math.floor(((t*.86+which*.27)%1)*path.length)];
  if(shine)flare(c,shine.x,shine.y-2,2.7);
}

function caught(c:Context,t:number,night:boolean) {
  const a=t-action.pursuit;
  const drag=ease((a-2.39)/.96);
  const bite=pulse((a-2.29)/.27);
  const seat=ease((a-3.22)/.37);
  const recoil=pulse((a-3.59)/.29);
  const stir=ease((a-.02)/.93);
  const lift=ease((a-1.45)/1.92);
  const z=blend(1.55,1.07,seat);
  // The heavier center drops out of the burst, bounces once, then
  // stays put until the tendrils start growing.
  const drop=clamp(t/scatter.impact);
  const bounce=clamp((t-scatter.impact)/(scatter.settle-scatter.impact));
  const hop=4*bounce*(1-bounce);
  const floorX=blend(origin.x-6,-139,drop)-13*bounce;
  const x=blend(floorX,0,lift)+stir*(1-lift)*sin(t*4)*4;
  const y=blend(origin.y+15,196,.32*drop+.68*drop*drop)-14*hop
    -76*stir-53*lift+46*seat+8*recoil;
  const spin=-.29*(1-stir)+.11*sin(5*t)*stir*(1-lift)+1.43*(1-drop)-.3*hop;
  const roots=[{x:x+9*z,y:y-4*z},{x:x-9*z,y:y+4*z},{x,y:y+12*z}];
  shadow(c,x,floor,31-12*stir-16*(1-drop)-5*hop,true);
  if(t<scatter.crawl) {
    const contact=pulse((t-scatter.impact)/.16);
    flare(c,x+7,floor-6,12*contact);
  }
  const v=stir*(.8+.15*sin(t*11));
  glow(c,x,y,102*v,"#ffb42499");
  if(a<2.29) {
    const head=crawl(c,t,night);
    for(let i=0;i<roots.length;i++)tendril(c,roots[i],head,a,i);
  } else {
    const jolt=sin(a*51)*3*pulse((a-2.29)/1.28);
    const px=blend(126,0,drag)+jolt-9*bite;
    const py=blend(193,155,drag)-9*bite-21*pulse(drag)+9*recoil;
    shadow(c,px,floor,61-25*drag,true);
    const head={x:px,y:py-15};
    tendril(c,roots[0],head,a,0);
    if(a<2.6 || a>3.58)stamp(c,"flinch",px,py,3.08,1,-.13*bite,night);
    else stamp(c,"clutch",px,py,3.08,1,-.1*sin(a*9),night);
    tendril(c,roots[1],head,a,1);
    tendril(c,roots[2],head,a,2);
    if(a>=3.59) {
      glow(c,0,122,86*pulse((a-3.59)/.56),"#ffe560c9");
      for(let i=0;i<11;i++) {
        const f=clamp((a-3.59)/.41),r=42+66*f;
        flare(c,r*cos(i*2.4),119+r*sin(i*2.4)*.52,5*(1-f));
      }
    }
  }
  fragment(c,"crest",x,y,z,t,spin,night);
  flare(c,x,y,8*pulse((a-.06)/.81),"#bdffca");
}

function transform(c:Context,width:number,t:number,night:boolean) {
  const a=t-action.roar;
  // Fade the hood and the gold together. The opening pose of the roar
  // meets them at the brow, then rises to full size in its own colors.
  const change=ease((a+.31)/.31);
  if(change<1) {
    c.save();
    c.globalAlpha*=1-change;
    caught(c,t,night);
    c.restore();
  }
  const dark=ease((a+.41)/.67);
  pixel(c,-width/2,-105,"rgba(7,2,28,"+dark*.79+")",width,620);
  if(!change)return;
  const grow=ease((a+.26)/.62);
  const rumble=pulse(a/1.54);
  const x=3*rumble*sin(a*61),y=blend(116,146,grow)+rumble*2*cos(a*69);
  const flash=pulse((a+.31)/.42);
  glow(c,x,y,211*grow+84*flash,"#a6128d9a");
  for(let i=0;i<34;i++) {
    const angle=i*2.4+a*.31;
    const v=(a*1.6+i*.153)%1;
    const r=50+v*(95+(i%5)*16);
    flare(c,x+cos(angle)*r,y+sin(angle)*r*.66,rumble*pulse(v)*3.2,"#ff9ceb");
  }
  c.save();
  c.globalAlpha*=change;
  // Reuse the roar, but keep Magolor's eyes until the fight's final phase.
  ghost(c,x,y,blend(209,347,grow),t,"awaken",Math.max(0,a),night);
  c.restore();
  glow(c,x,y-4,96*flash,"#ffcdfae3");
}

export function seizure(c:Context,width:number,t:number,night:boolean) {
  const q=Math.min(1,width/520);
  c.save();
  c.translate(0,round((1-q)*198));
  c.scale(q,q);
  dais(c);
  burst(c,width/q,t,night);
  if(t<action.roar-.41)caught(c,t,night);
  else transform(c,width/q,t,night);
  c.restore();
}

