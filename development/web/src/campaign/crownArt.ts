import { outstretched, type Boughs } from "./groveTree";
import { DECK_ART } from "../game/assets";
import groveBark from "./groveBark.json";
import { hallView } from "./castleHall";
import { deeIdle } from "./deeIdle";
import dayMask from "./banquet/daySky.png";
import nightMask from "./banquet/nightSky.png";
import starArt from "./banquet/star.png";
import room from "./castleRoom.json";
import sheetURL from "./art/crown-actors.webp?no-inline";
import catalog from "./art/crown-actors.json";
import soulURL from "./art/magolor.webp?no-inline";
import kirby from "./art/kirby.webp";
import groveDay from "./art/grove-day.webp?no-inline";
import groveNight from "./art/grove-night.webp?no-inline";
import trunkDay from "./art/grove-trunk-day.webp?no-inline";
import trunkNight from "./art/grove-trunk-night.webp?no-inline";
import vergeDay from "./art/grove-verge-day.webp?no-inline";
import vergeNight from "./art/grove-verge-night.webp?no-inline";
import castleDay from "./art/castle-day.webp?no-inline";
import castleNight from "./art/castle-night.webp?no-inline";
import summitDay from "./art/summit-day.webp?no-inline";
import summitNight from "./art/summit-night.webp?no-inline";
import { paintSoul, FIRST_FOLD, FRAME, STAGE, type Pose } from "./soulPainter";
import type { CrownArena } from "../game/crown";
import {blend,clamp,ease,step} from "./crownMotion";

export { kirby };
export const scenery = {
  grove:[groveDay,groveNight], verge:[vergeDay,vergeNight], trunk:[trunkDay,trunkNight],
  summit:[summitDay,summitNight], castle:[castleDay,castleNight]
};
const frames: Record<string, number[]> = catalog;
type Context = CanvasRenderingContext2D;
export type Point = {x:number; y:number};
export {blend,clamp,ease,step};
export const pulse = (v:number) => Math.sin(Math.PI*clamp(v));
export const mix = (a:Point,b:Point,u:number,arc=0) => ({x:blend(a.x,b.x,u),y:blend(a.y,b.y,u)-arc*pulse(u)});
export const loop = (n:number,len:number) => len-1-Math.abs(step(n,len*2-2)-len+1);
const {round,sin,cos,PI} = Math;

const cache = new Map<string,HTMLImageElement>();
export function texture(url:string) {
  let img=cache.get(url);
  if (!img) {
    img=new Image();
    img.src=url;
    cache.set(url,img);
  }
  return img;
}
export function loadPaint(arena:CrownArena | undefined, night:boolean, story=false) {
  const layers=[sheetURL,soulURL];
  if(arena)layers.push(scenery[arena][+night]);
  if(arena==="grove")layers.push(scenery.verge[+night],scenery.trunk[+night],DECK_ART.sweetBack);
  if(story && arena==="grove")layers.push(kirby);
  if(story && arena==="summit")layers.push(scenery.castle[+night]);
  return Promise.all(layers.map(url => {
    const img=texture(url);
    return img.complete && img.naturalWidth ? Promise.resolve() : img.decode().catch(()=>{});
  }));
}
function buffer(w:number,h:number) {
  const canvas=document.createElement("canvas");
  canvas.width=w;
  canvas.height=h;
  const ctx=canvas.getContext("2d")!;
  ctx.imageSmoothingEnabled=false;
  return ctx;
}

export function pixel(c:Context,x:number,y:number,color:string,w=1,h=w) {
  c.fillStyle=color;
  c.fillRect(round(x),round(y),round(w),round(h));
}
export function flare(c:Context,x:number,y:number,r:number,col="#ffed9a") {
  if (r<.5) return;
  r=round(r);
  const rx=round(x), ry=round(y);
  c.fillStyle=col;
  c.fillRect(rx-r,ry,2*r+1,1);
  c.fillRect(rx,ry-r,1,2*r+1);
  if (r>3) {
    c.fillRect(rx-1,ry-2,3,5);
    c.fillRect(rx-2,ry-1,5,3);
  }
  c.fillStyle="#fff";
  c.fillRect(rx,ry,1,1);
}
const glowSprites = new Map<string, HTMLCanvasElement>();
export function glow(c:Context,x:number,y:number,r:number,col:string) {
  if(r<1)return;
  let sprite=glowSprites.get(col);
  if(!sprite) {
    sprite=document.createElement("canvas");
    sprite.width=sprite.height=64;
    const g=sprite.getContext("2d")!;
    const grad=g.createRadialGradient(32,32,0,32,32,32);
    grad.addColorStop(0,col);
    grad.addColorStop(1,col.slice(0,7)+"00");
    g.fillStyle=grad;
    g.fillRect(0,0,64,64);
    if(glowSprites.size>48)glowSprites.clear();
    glowSprites.set(col,sprite);
  }
  const d=r*2;
  c.drawImage(sprite,x-r,y-r,d,d);
}

let moonSheet: HTMLCanvasElement|undefined;
function actors(night:boolean) {
  const img=texture(sheetURL);
  if(!night || !img.naturalWidth) return img;
  if(!moonSheet) {
    const c=buffer(img.naturalWidth,img.naturalHeight);
    c.drawImage(img,0,0);
    c.globalCompositeOperation="source-atop";
    pixel(c,0,0,"#5131a333",img.naturalWidth,img.naturalHeight);
    moonSheet=c.canvas;
  }
  return moonSheet;
}
export function stamp(c:Context,key:string,x:number,y:number,s=1,dir=1,angle=0,night=false) {
  const img=actors(night);
  if(!img.width || s<=0 || !frames[key]) return;
  const [a,b,w,h,u,v]=frames[key];
  c.save();
  c.translate(round(x),round(y));
  if(angle)c.rotate(angle);
  c.scale(dir,1);
  c.drawImage(img,a,b,w,h, -round(u*s),-round(v*s),round(w*s),round(h*s));
  c.restore();
}

type Duty="list"|"order"|"startled"|"bow"|"ready"|"speak";
export function escargoon(c:Context,x:number,foot:number,z:number,t:number,night:boolean,duty:Duty) {
  const speaking=(t*3.3)%2<.91;
  const pose=duty==="order"?(speaking?"call":"point"):
    duty==="speak"?(speaking?"speak":"list"):
    duty==="list" && t%3.75>3.6?"blink":duty;
  shadow(c,x-2*z,foot,19*z,night);
  stamp(c,"escargoon_"+pose,x,foot,z,1,0,night);
}

export function backdrop(c:Context,arena:CrownArena,night:boolean,t:number,foot?:number,zoom?:number) {
  const img=texture(scenery[arena][+night]);
  const {width:w,height:h}=c.canvas;
  if (arena==="summit") {
    const scale=zoom??h/room.frameHeight,base=foot??h*.72;
    const view=hallView(c,img,night,base,scale);
    if(!view.height)return;
    const pitch=view.height/room.frameHeight;
    c.save();
    c.translate(w/2,view.top);
    c.scale(pitch,pitch);
    hallLife(c,night,t,w/(2*pitch));
    c.restore();
    return;
  } else if (img.naturalWidth && foot!==undefined) {
    // In a tall shot, filling the screen from the centre puts the roots
    // above the clearing. Keep the forest in proportion down to the lawn
    // and let only the grass below the last roots fill the foreground.
    const z=Math.max(w/832,foot/262);
    const width=Math.ceil(832*z),left=round((w-width)/2);
    const top=round(foot-262*z),lawn=round(foot+22*z);
    c.drawImage(img,0,0,832,284,left,top,width,lawn-top);
    if(lawn<h)c.drawImage(img,0,284,832,76,left,lawn,width,h-lawn);
  } else if (img.naturalWidth) {
    const z=Math.max(w/832,h/360);
    c.drawImage(img,round((w-832*z)/2),round((h-360*z)/2),Math.ceil(832*z),Math.ceil(360*z));
  }
  atmosphere(c,arena,night,t,w,h);
}
// The buffet staff take staggered breaks on the same clock as the
// parapet actors. Motion disabled holds everyone at a neutral first pose.
const flight=1.52, tail=.3, speed=110
export const meteorDuration=flight+tail
let skyLayer:Context|undefined

// Cross the extra width of panoramic views behind the roof. Once in the
// arch the speed and the point where the star meets the ridge stay fixed.
export function meteorPoint(age:number,reach:number){
  const arch=400, entry=.24
  const start=Math.max(reach+16,504)
  const behindRoof=Math.max(0,1-age/entry)
  const distance=speed*(age-entry)-(start-arch-speed*entry)*behindRoof**2
  return {x:arch-distance,y:72+.54*distance+.00037*Math.max(0,distance)**2}
}

function meteor(stage:Context,age:number,night:boolean,reach:number){
  if(age<0||age>meteorDuration)return
  const sky=texture(night?nightMask:dayMask),spark=texture(starArt)
  if(!sky.naturalWidth||!spark.naturalWidth)return
  if(!skyLayer){
    const layer=document.createElement('canvas')
    layer.width=sky.width
    layer.height=sky.height
    skyLayer=layer.getContext('2d')!
  }
  const c=skyLayer
  c.clearRect(0,0,sky.width,sky.height)
  c.save()
  c.translate(-192,0)
  // Follow the same trajectory with delayed samples, including after
  // the head is hidden. Nothing fades out in front of the mountains.
  const samples=Math.ceil(tail*speed)
  for(let i=samples;i>=0;i--){
    const f=i/samples,t=age-tail*f
    if(t<0||t>flight)continue
    const p=meteorPoint(t,reach)
    c.globalAlpha=(1-f)**1.5
    pixel(c,round(p.x),round(p.y),night?'#ffc356':'#ff9447',2,2)
    pixel(c,round(p.x),round(p.y),'#fffbd7',2,1)
  }
  for(let i=0;i<10;i++){
    const birth=.25+i*.1, d=(age-birth)/tail
    if(d<0||d>1)continue
    const p=meteorPoint(birth,reach)
    c.globalAlpha=pulse(d)*.85
    flare(c,p.x+2*d,p.y+sin(3.5*i)*4+d*3,i%3? .7:1.3,'#fffcdc')
  }
  c.globalAlpha=1
  if(age<=flight){
    const p=meteorPoint(age,reach)
    glow(c,p.x,p.y,8,night?'#fff385d0':'#ffb639df')
    c.save()
    c.translate(p.x,p.y);c.rotate(.27+age*2.2)
    c.drawImage(spark,-3.5,-3.5,7,7)
    c.restore()
  }
  // Mask only the moving light. Repainting the scenery here would cause
  // pixel edges to shift when the court is scaled by a fractional amount.
  c.globalCompositeOperation='destination-in'
  c.drawImage(sky,192,0)
  c.restore()
  stage.drawImage(c.canvas,192,0)
}

function hallLife(c:Context,night:boolean,t:number,reach:number) {
  if(t>0&&reach>220)meteor(c,t%11-2,night,reach);
  const glint=sin(t*1.46-.8);
  if(glint>.8)flare(c,-11,57,(glint-.8)*18,"#fffacd");
  for(const side of [-1,1]){
    for(const [x,y,r] of room.stars) {
      if(x>reach+48)break;
      const wave=sin(t*1.9+x*side);
      glow(c,x*side,y,r*(1.9+.17*wave),night?"#ffae455c":"#ffde6235");
      if(wave>.44)flare(c,(x-3)*side,y-4,(wave-.44)*5,"#fffbac");
    }
    // Glints in the sliver of water between the island and the rail.
    for(let j=0;j<5;j++) {
      const f=sin(t*2.4+j*7.51+side);
      if(f>.5)flare(c,side*(249+31*j),175+j%4,(f-.5)*4,"#fff7da");
    }
    if(reach>room.tables[0]-153) {
      const x=side*(room.tables[0]-134),foot=room.tableHeight;
      shadow(c,x,foot,14,night);
      stamp(c,deeIdle(t,side===1?1.4:15.7),x,foot,1,-side,0,night);
    }
  }
  if(reach<229)return;
  // Over the sea, one catches the breeze. The hand stays on the handle
  // while the canopy turns. The other ferries an apple along the parapet.
  const drift=sin(t*.49-.68);
  const x=-274+18*drift,y=151+10*sin(t*1.1);
  stamp(c,"parasol"+loop(t*4,3),x-4,y-21,1,1,0,night);
  stamp(c,"deeFloat",x,y,1,1,0,night);

  const cycle=(t+1.6)%12;
  const dir=cycle<6?-1:1;
  const distance=Math.min(1,(cycle%6)/4.4);
  const u=dir===-1?373-118*distance:255+118*distance;
  const n=distance===1?0:loop(t*7,3);
  shadow(c,u,181,12,night);
  stamp(c,"deeCarry"+n,u,181,1,dir,0,night);
  stamp(c,"apple",u,135+Number(n!==0),1,dir,0,night);
}

export function atmosphere(c:Context,arena:CrownArena,night:boolean,t:number,w:number,h:number) {
  if(arena==="summit"){
    c.save();
    c.translate(round(w/2),0);
    hallLife(c,night,t,w/2);
    c.restore();
    return;
  }
  for (let i=0;i<33;i++) {
    const x=(343+i*117.3+t*(6+i%4))%w, y=(i*54+t*3.6)%h+6*sin(i+t);
    if (i%5===0) stamp(c,"leaf"+loop(t*5+i,5),x,y,.65,i%2?1:-1,.35*sin(t*2+i),night);
    else {
      const flicker=(1+sin(t*2+i*7))/2;
      glow(c,x,y,6*flicker,night?"#8dfbda80":"#fffaba9a");
      flare(c,x,y,flicker*1.7,night?"#b4fff7":"#fffedf");
    }
  }
}

// A tether narrows as the two ends pull apart. Batch fills by color
// so a 200-pixel tether does 4 fillStyle changes instead of 600+.
let linkScratchX = new Int16Array(512);
let linkScratchY = new Int16Array(512);
let linkScratchV = new Float32Array(512);
export function link(c:Context,a:Point,b:Point,t:number,charge=1,color="#ff5cae") {
  const steps=Math.max(1,Math.ceil(Math.hypot(b.x-a.x,b.y-a.y)));
  if (steps + 1 > linkScratchX.length) {
    const cap = Math.max(steps + 1, linkScratchX.length * 2);
    linkScratchX = new Int16Array(cap);
    linkScratchY = new Int16Array(cap);
    linkScratchV = new Float32Array(cap);
  }
  const dx = b.x - a.x, dy = b.y - a.y, inv = 1 / steps;
  for(let i=0;i<=steps;i++) {
    const u=i*inv;
    linkScratchX[i]=round(a.x+dx*u);
    linkScratchY[i]=round(a.y+dy*u);
    linkScratchV[i]=sin(u*PI)*(4*sin(t*3+u*7)+2*sin(u*17-t*5));
  }
  const prevAlpha = c.globalAlpha;
  c.globalAlpha *= clamp(charge);
  c.fillStyle="#4a165b9c";
  for(let i=0;i<=steps;i++) c.fillRect(linkScratchX[i]-1,round(linkScratchY[i]+linkScratchV[i])-1,3,3);
  c.fillStyle=color;
  for(let i=0;i<=steps;i++) c.fillRect(linkScratchX[i],round(linkScratchY[i]+linkScratchV[i]),1,2);
  c.fillStyle="#ffafc7";
  for(let i=1;i<=steps;i+=2) c.fillRect(linkScratchX[i],round(linkScratchY[i]-linkScratchV[i]),1,1);
  c.fillStyle="#fffde8";
  const phase = t*1.4+1;
  for(let i=0;i<=steps;i++) {
    if((phase-i*inv)%1<.11) c.fillRect(linkScratchX[i],round(linkScratchY[i]+linkScratchV[i]),2,2);
  }
  c.globalAlpha = prevAlpha;
}
export type CrownPiece="crown"|"crest"|"bough"|"band"|"plume"|"barb";
export function fragment(c:Context,key:CrownPiece,x:number,y:number,s:number,t:number,spin=0,night=false,dir=1,crumble=0) {
  if(s<.06)return;
  if(crumble>0) {
    // Scatter the actual pixels of the released band. Its motion starts at
    // the same rotation and pivot as the last frame on the tether.
    if(crumble>=1)return;
    const img=actors(night);
    if(!img.width)return;
    const [a,b,w,h,u,v]=frames[key];
    const spread=1-(1-crumble)**3;
    c.save();
    c.translate(round(x),round(y+crumble**2*58*s));
    c.rotate(spin);
    c.scale(s*dir,s);
    c.globalAlpha*=1-ease((crumble-.25)/.75);
    for(let j=0;j<h;j+=5)for(let i=0;i<w;i+=5) {
      const dx=i-u,dy=j-v;
      const px=dx+spread*(dx*.83+11*sin(i*7+j));
      const py=dy+spread*(dy*.57+9*cos(i-j*5));
      const sw=Math.min(w-i,5),sh=Math.min(h-j,5);
      c.drawImage(img,a+i,b+j,sw,sh,round(px),round(py),sw,sh);
    }
    c.restore();
    return;
  }
  const emerald=key==="crown"||key==="crest";
  glow(c,x,y,s*(emerald?34:22),emerald?"#2affaf72":"#ffc23b82");
  stamp(c,key,x,y,s,dir,spin,night);
  if(emerald) {
    const u=-5*s*dir,v=-9*s;
    flare(c,x+u*cos(spin)-v*sin(spin),y+v*cos(spin)+u*sin(spin),s*(1.4+sin(t*4.8)),"#deffff");
  }
}
// The blast and the strike at Whispy leave the same tapered trail.
export function streak(c:Context,from:Point,to:Point,u:number) {
  for(let i=0;i<4;i++) {
    const v=u-.04*i;
    const start=mix(from,to,clamp(v-.69));
    const end=mix(from,to,clamp(v));
    const y=i===0?0:(i%2?-1:1)*(8+3*i);
    const r=i===0?8:1.2;
    c.fillStyle=i?"#ffe583":"#e97c1a";
    c.beginPath();
    c.moveTo(start.x,start.y+y);
    c.lineTo(end.x,end.y+y-r);
    c.lineTo(end.x,end.y+y+r);
    c.fill();
    if(i===0) {
      c.fillStyle="#fffac8";
      c.beginPath();
      c.moveTo(start.x,start.y);
      c.lineTo(end.x,end.y-r*.64);
      c.lineTo(end.x,end.y+r*.64);
      c.fill();
    }
  }
}

export function shatter(c:Context,x:number,y:number,t:number,s=1) {
  if(t<0||t>=1)return;
  glow(c,x,y,46*s*(1-t),"#fff7bcec");
  for(let i=0;i<23;i++) {
    const a=i*2.4;
    const r=(1-(1-t)**3)*(14+(i*17)%41)*s;
    const px=x+cos(a)*r,py=y+sin(a)*r+t*t*s*22;
    const col=["#fff6c7","#ff8cca","#fee358"][i%3];
    if(i%4)flare(c,px,py,(1-t)*s*(1+i%4),col);
    else pixel(c,px,py,col,Math.max(1,(1-t)*3*s));
  }
}

let field:Context|undefined, fold:Context|undefined;
// Share the Void's actual pose renderer and the first out-warp with the
// encounters in Dream Land and Star Sea. Stop on the last empty frame.
export function ghost(c:Context,x:number,y:number,width:number,t:number,pose:Pose="idle",age=t,night=false,soulForm=false) {
  const soul=texture(soulURL);
  if(!soul.naturalWidth||width<1)return;
  const folding=pose==="entrance";
  if(folding && age>FIRST_FOLD+.394)return;
  const ctx=folding ? (fold??=buffer(...STAGE)) : (field??=buffer(...FRAME));
  paintSoul(ctx,soul,pose,t,age,soulForm,night,true);
  const z=width/FRAME[0]/(folding?1.17:1);
  const w=round(ctx.canvas.width*z),h=round(ctx.canvas.height*z);
  c.drawImage(ctx.canvas,round(x-w/2),round(y-h/2),w,h);
}

// The native canopy has a 64px repeat and a shallower end over the eyes.
// Keep those pixels intact. The rounded portrait sprite is already warped
// to fit its silhouette, so it only belongs in the small standalone shots.
const foliage: ({back:HTMLCanvasElement; brow:HTMLCanvasElement; spray:HTMLCanvasElement} | undefined)[]=[];
function leafLayers(night:boolean) {
  const cached=foliage[+night];
  if(cached)return cached;
  const sheet=texture(sheetURL);
  if(!sheet.naturalWidth)return;
  const [a,b,w,h]=frames.canopy;
  function leaves(start:number,width:number) {
    const g=buffer(width,h);
    g.drawImage(sheet,a+start,b,width,h,0,0,width,h);
    g.globalCompositeOperation="source-atop";
    const shade=g.createLinearGradient(0,8,0,h);
    shade.addColorStop(0,night?"#09103ce6":"#07302cc4");
    shade.addColorStop(.57,night?"#122557a1":"#0f554464");
    shade.addColorStop(1,night?"#15305454":"#124b2612");
    g.fillStyle=shade;
    g.fillRect(0,0,width,h);
    return g;
  }

  const brow=leaves(101,w-101);
  const spray=leaves(82,160);
  // Trim along the dark outlines of the outside leaves. The two ends
  // tuck behind the upper layer without a straight vertical cut.
  for(let y=0;y<h;y++) {
    const left=round(Math.max(0,(y-18)*.68+2*sin(y*.65)));
    const right=round(Math.max(0,(y-16)*.83+2*sin(y*.5)));
    spray.clearRect(0,y,left,1);
    spray.clearRect(spray.canvas.width-right,y,right,1);
  }
  const back=buffer(1024,384);
  const row=leaves(0,128).canvas;
  for(let y=back.canvas.height-h,i=0;y>-h;y-=32,i++) {
    for(let x=-(i*43%128);x<back.canvas.width;x+=128)back.drawImage(row,x,y);
  }
  return foliage[+night]={back:back.canvas,brow:brow.canvas,spray:spray.canvas};
}

export function canopy(c:Context,x:number,y:number,reach:number,t:number,night:boolean,fruit=0,gust=0) {
  if(reach<200) {
    stamp(c,"crownLeaves",x,y+2+round(1.6*sin(t*1.4)),1,1,0,night);
    return;
  }
  const layers=leafLayers(night);
  if(!layers)return;
  const {back,brow,spray}=layers;
  c.save();
  c.translate(round(x),round(y));
  c.drawImage(brow,-130,-4+round(1.5*sin(t*1.4)));
  c.save();
  c.scale(-1,1);
  c.drawImage(brow,-139,-3+round(1.5*sin(t*1.3)));
  c.restore();
  // Move whole overlapping boughs on the breeze. Only their placement
  // follows the apple stems as the stage changes width.
  for(const side of [-1,1]) {
    c.save();
    c.scale(side,1);
    for(let i=0,at=fruit||87;at<reach+100;i++,at+=116) {
      const phase=side*1.7+i*2.4;
      const size=i===0 ? (side<0?1:1.12) : 1+.11*sin(phase);
      const drop=i===0 ? (side<0?65:70) : 46+9*sin(phase);
      const sway=round(2*sin(t*1.24+phase)+sin(t*.75+phase));
      c.save();
      c.translate(round(at+gust*(i?8:2)),drop+sway+round(2*gust*sin(18*t+phase)));
      c.scale(i%2?size:-size,size);
      c.drawImage(spray,-100,-spray.height);
      c.restore();
    }
    c.restore();
  }
  const count=Math.ceil(reach/110);
  for(let i=-count;i<=count;i++) {
    const phase=i*2.14;
    const size=1.04+.14*sin(i*3.56);
    c.save();
    c.translate(i*110+23+round(gust*7*Math.sign(i)),round(36+6*sin(phase)+2*sin(t*.95+phase)+4*gust*sin(t*15+phase)));
    c.scale(i%2?size:-size,size);
    c.drawImage(spray,-80,-spray.height);
    c.restore();
  }
  // Cover the straight tops of the sprays, including in taller story shots.
  const drift=round(2*sin(t*.93));
  for(let left=-Math.ceil(reach/back.width)*back.width;left<reach;left+=back.width)
    c.drawImage(back,left,drift-back.height+22);
  c.restore();
}
// Same peach and cinnamon inks as the original bark frame and its
// moonlit tint. Keep a deep outline for the underground creases.
export { groveBark };

// Enlarge every pose about the same nose bridge, including the separate
// smile. The packed face pivots place the bridge four left and two down.
function treeFace(c:Context,x:number,y:number,face:number,night:boolean) {
  c.save();
  c.translate(x-4,y+2);
  c.scale(1.15,1.15);
  stamp(c,face===13?"relieved":"face"+face,4,-2,1,1,0,night);
  if(face===13)stamp(c,"smile",4,14,1,1,0,night);
  c.restore();
}

// The trunk and its flared roots share one continuous relief, painted
// in grove-trunks.mjs. Only the upper trunk moves when struck.
export type TreePose = {
  x:number; top?:number; scale?:number; recoil?:number;
  face:number; crowned:boolean; reach?:number; branches?:Boughs;
};

function localKnot(recoil=0) {
  return {x:round(recoil*.83)+23,y:26,size:.8};
}

// A flying shard and its seated sprite share the same pivot, even before
// the tree fades in and on the frame when the shard comes loose.
export function treeKnot({x,top=0,scale=1,recoil}:TreePose) {
  const knot=localKnot(recoil);
  return {x:round(x)+knot.x*scale,y:round(top)+knot.y*scale,size:knot.size*scale};
}

export function rootedTree(c:Context,t:number,night:boolean,pose:TreePose) {
  const {x,top=0,scale=1,recoil=0,face,crowned,reach=130,branches}=pose;
  const knot=treeKnot(pose);
  const trunk=texture(scenery.trunk[+night]);
  if(!trunk.naturalWidth)return knot;
  c.save();
  c.translate(round(x),round(top));
  c.scale(scale,scale);
  // The stems stay with the canopy while the trunk recoils in front.
  if(branches)outstretched(c,branches,groveBark[+night],night);
  if(Math.abs(recoil)<.5)c.drawImage(trunk,-128,0);
  else for(let y=0;y<trunk.height;y++) {
    c.drawImage(trunk,0,y,trunk.width,1,round(recoil*clamp(1-y/149))-128,y,trunk.width,1);
  }
  canopy(c,0,reach<200?-29:-22,reach,t,night,branches?.reach,branches?.gust);
  treeFace(c,round(recoil*.55),82,face,night);
  if(crowned)inlay(c,localKnot(recoil),t,night);
  c.restore();
  return knot;
}

// The moving fringe crosses the top pair of points. The gold and split
// bark below it move with the trunk, independently of the wind.
function inlay(c:Context,{x,y,size}:ReturnType<typeof localKnot>,t:number,night:boolean) {
  stamp(c,"inlay",x,y,size,1,0,night);
  stamp(c,"leaf1",x-10,y-9+sin(t*1.4),.94,1,0,night);
  stamp(c,"leaf3",x,y-11+sin(t*1.4),1,-1,0,night);
}
export function calmFace(t:number) {
  return [0,1,2,1,0][Math.floor(t%4.73*23)]??0;
}

// Pose-specific silhouettes include the contact shadow and foreground
// overlap. Use the same registration point for arrivals and departures.
export function fitting(key:string,x:number,y:number,s:number,dir:number):Point {
  const frame=frames["bound_"+key];
  return {x:round(x)+dir*round((frame?.[6]??0)*s),y:round(y)+round((frame?.[7]??0)*s)};
}
function bearer(c:Context,key:string,x:number,y:number,s:number,night:boolean,crowned:boolean,dir:number) {
  const bound="bound_"+key;
  stamp(c,crowned&&frames[bound]?bound:key,x,y,s,dir,0,night);
  return fitting(key,x,y,s,dir);
}
export function king(c:Context,key:string,x:number,y:number,s:number,_t:number,night:boolean,crowned=true,dir=1) {
  return bearer(c,key,x,y,s,night,crowned,dir);
}
export function knight(c:Context,key:string,x:number,y:number,s:number,_t:number,night:boolean,crowned=true,dir=-1) {
  return bearer(c,key,x,y,s,night,crowned,dir);
}
// A wax-sealed invitation for the couriers, visible even in still mode.
export function envelope(c:Context,p:Point,s:number) {
  pixel(c,p.x-9*s,p.y-6*s,"#572348",18*s,12*s);
  pixel(c,p.x-8*s,p.y-5*s,"#ffedb8",16*s,10*s);
  for(let i=-7;i<8;++i) {
    const y=p.y+(1-Math.abs(i)*.72)*s;
    pixel(c,p.x+i*s,y,"#d78654",Math.ceil(s),2*s);
    pixel(c,p.x+i*s,y-s,"#fffdeb",Math.ceil(s),s);
  }
  pixel(c,p.x-2*s,p.y-s,"#cc305a",4*s,4*s);
  pixel(c,p.x-s,p.y-s,"#ff99a6",2*s,s);
}

export function shadow(c:Context,x:number,y:number,w:number,night:boolean) {
  c.save();
  c.fillStyle=night?"#150e38a6":"#3a1e4d66";
  const h=Math.max(1,Math.round(w*.135));
  for(let i=-h;i<=h;i++) {
    const r=round(w*Math.sqrt(1-(i/h)**2));
    c.fillRect(round(x-r),round(y+i),2*r,1);
  }
  c.restore();
}
