import { pixel, rootedTree, scenery, stamp, texture, type TreePose } from "./crownArt";
import { wrapBoard } from "./groveGrips";
import { fruitHeight, type Boughs } from "./groveTree";
import type { Stand } from "./CrownSupports";

type Surface=CanvasRenderingContext2D;
const {abs,cos,sin,max,min,round,ceil,floor}=Math;
const meadow=[
  ["#dbfd83","#d1f977","#c7f46b","#bdf05e","#b2eb55","#a5e54e","#99df48","#8cd942",
    "#80d044","#74c746","#68be48","#5eb149","#55a349","#4b9449","#42874a","#3a7c4b"],
  ["#82c5a6","#74baa0","#66af9a","#58a494","#4e998f","#468f8b","#3f8587","#377a82",
    "#32707f","#2c657b","#275a77","#255170","#244869","#233f61","#223759","#1f2f52"],
];
const grass=[
  ["#154844","#216748","#238b47","#4cb449","#80da48","#baf470","#fcffac"],
  ["#10203c","#123551","#135569","#1b7378","#309684","#59b898","#98efbc"],
];

function oval(c:Surface,x:number,y:number,rx:number,ry:number,col:string) {
  const h=max(1,round(ry));
  for(let i=-h;i<=h;++i) {
    const dx=round(rx*Math.sqrt(1-(i/h)**2));
    pixel(c,x-dx,y+i,col,1+2*dx,1);
  }
}

function hexAbgr(hex: string): number {
  const v = parseInt(hex.slice(1, 7), 16);
  const a = hex.length >= 9 ? parseInt(hex.slice(7, 9), 16) : 255;
  return ((a << 24) | ((v & 0xff) << 16) | (v & 0xff00) | ((v >> 16) & 0xff)) >>> 0;
}
const meadowU32 = meadow.map(ramp => ramp.map(hexAbgr));

function randomSource(seed:number) {
  return ()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
}

// Use one continuous crop down past both feet and all their undergrowth.
function clearing(c:Surface,forest:HTMLImageElement,foot:number,night:boolean,inset:number) {
  const w=c.canvas.width,h=c.canvas.height-inset;
  const rand=randomSource(8229),rampU32=meadowU32[+night];
  const z=foot/174;
  // The outer trees end behind Whispy. Leave a strip of receding lawn
  // between their roots and the much darker foreground contact shadow.
  const depth=round(foot*.68);
  const vertical=max(.46,min(1.45,z*1.04));
  const width=max(w,round(832*vertical*.83));
  const distant=round(depth-285*vertical);
  const join=round(distant+320*vertical);
  if(forest.naturalWidth) {
    // Reveal the upper part of the same trees behind the wind-blown leaves.
    // On tall stacked headers, keep the far edge above the first row.
    const top=min(distant,-inset);
    c.drawImage(forest,0,0,832,320,round((w-width)/2),inset+top,width,join-top);
    // Atmospheric colour fades out on the grass, before the actor layer.
    const air=c.createLinearGradient(0,inset,0,inset+join);
    air.addColorStop(0,night?"#5686bc55":"#ade6db66");
    air.addColorStop(.63,night?"#5486b62e":"#b5eddb38");
    air.addColorStop(1,night?"#5486b600":"#b5eddb00");
    c.fillStyle=air;
    c.fillRect(0,0,w,inset+join);
  }
  const startY=max(0,join);
  const length=max(1,h-join);
  const bandH=h-startY;
  if(bandH<=0 || w<=0)return;
  // Rasterize lawn stripes and speckles directly into an ImageData buffer
  // instead of issuing 30,000+ individual Canvas2D fillRect calls.
  const img=c.createImageData(w,bandH);
  const u32=new Uint32Array(img.data.buffer);
  const tone=(y:number)=>min(15,max(7,8+floor((y-join)/length*7.8)));
  for(let y=startY;y<h;y++){
    const row=(y-startY)*w;
    const baseT=tone(y);
    u32.fill(rampU32[baseT],row,row+w);
    const fade=min(1,(y-join)/36);
    for(let x=0;x<w;x+=6) {
      const shade=sin(.017*x+.053*y)+cos(.043*x-.077*y)+sin(.022*x+.081*y);
      const offset=round((shade+rand()*.5)*fade);
      if (offset) {
        const col=rampU32[max(5,min(15,baseT+offset))];
        const end=min(w,x+6);
        for(let k=x;k<end;k++) u32[row+k]=col;
      }
    }
  }
  const speckCount=w*length/150;
  for(let i=0;i<speckCount;i++) {
    const y=join+rand()*length, x=rand()*w;
    const iy=round(y);
    const t=tone(y);
    const col=rampU32[max(5,min(15,t+(rand()<.56?-1:1)))];
    const sw=round(1+rand()*6);
    if(iy>=startY && iy<h){
      const row=(iy-startY)*w;
      const x0=max(0,round(x)), x1=min(w,x0+sw);
      for(let k=x0;k<x1;k++) u32[row+k]=col;
    }
  }
  c.putImageData(img,0,inset+startY);
}

// Horizontal coordinates are relative to the centre of the actor stage.
// The marked sweet can move under a fixed branch, including during a swap.
export function appleAnchor(w:number,lane:number,board:number) {
  const reach=round(min(max(87,w*.066),125,max(68,w*.315)));
  return {x:lane<0?-reach:reach,y:fruitHeight(lane),size:min(1.52,max(.76,board/228),w*.0024)};
}

export const rootLine=151;
// The board paints its ground and attacking fruit on separate layers.
// Standalone scenes use the same branches and hang one apple on each stem.
export function groveActor(c:Surface,t:number,night:boolean,
  pose:Omit<TreePose,"branches"|"reach">,width:number,board?:Omit<Boughs,"reach">) {
  const {x,top=0,scale=1}=pose;
  const span=width/scale;
  const branches={reach:appleAnchor(span,1,0).x,lift:0,...board};
  if(!board)treeGround(c,round(x),round(top)+rootLine*scale,scale,night);
  const knot=rootedTree(c,t,night,{...pose,reach:max(201,span/2+42),branches});
  if(board)return knot;
  c.save();
  c.translate(round(x),round(top));
  c.scale(scale,scale);
  for(const side of [-1,1]) {
    const stem=appleAnchor(span,side,0);
    stamp(c,"apple",stem.x,stem.y,1.18,side,.11*sin(t*1.8+side),night);
  }
  c.restore();
  return knot;
}

// A torn shelf of earth buries the root at the grass line. The broken
// ends of the shelf are lower-contrast than the cut through the soil.
export function burrow(c:Surface,x:number,y:number,r:number,night:boolean,seed:number) {
  const leaves=grass[+night];
  const earth=night?["#101834","#412842","#754355","#a06661"]:["#39202b","#623734","#98533b","#dc8d4c"];
  const dir=seed%2?1:-1;
  const spread=round(1.33*r);
  const lift=(i:number)=>round(-1+sin(i*.72+seed)*.73-.87*cos(i*.43+seed*.17)-.82*abs(i/spread));
  for(let i=-spread;i<=spread;i++){
    const u=abs(i/spread),v=lift(i);
    if(u>.8) {
      pixel(c,x+i,y+v+1,leaves[2],1,2);
      pixel(c,x+i,y+v+2,leaves[3]);
      continue;
    }
    pixel(c,x+i,y+v,earth[0],1,max(2,2-v));
    const lip=round(max(0,r*.27*(1-u)));
    pixel(c,x+i,y+v+1,earth[1],1,1+lip);
    if(lip>0 && sin(i*.44+seed)>.09)pixel(c,x+i,y+v+2,earth[sin(i*.67)>.69?3:2]);
    if(u>.44 || cos(i*1.13+seed)>.29){
      pixel(c,x+i,y+2,leaves[1]);
      pixel(c,x+i,y+1,leaves[sin(i*.68)>.21?3:2]);
    }
  }
  // A few torn blades on one side. Their stalks end at the actual
  // height of the displaced earth, including at reduced pixel pitches.
  function blade(offset:number,lean:number,height:number){
    const i=dir*round(r*offset),px=x+i,py=y+lift(i)+2;
    const n=ceil(max(2,r*height));
    let last=0;
    for(let k=0;k<=n;k++){
      const t=k/n,dx=round(lean*dir*r*t*t);
      const col=leaves[k===0?2:t>.8?5:t>.51?4:3];
      pixel(c,px+min(dx,last),py-k,col,1+abs(dx-last),1);
      if(t<.54)pixel(c,px+dx+dir,py-k,leaves[2]);
      last=dx;
    }
  }
  if(seed%3===0){
    blade(-.83,-.27,.49);blade(-.72,.11,.33);
    blade(1.08,.28,.32);
  }else if(seed%3===1){
    blade(.69,-.21,.48);blade(.87,.08,.72);blade(.98,.4,.36);
  }else{
    blade(-.72,-.31,.31);blade(-.51,.09,.35);
    blade(.74,.29,.34);blade(.92,.16,.53);
  }
}

const treeGroundCache = new Map<string, { canvas: HTMLCanvasElement; ox: number; oy: number }>();

// The trunk and roots are a single plate in the actor layer. Cache the
// rasterized shadow plate per (scale, night) so 60 FPS scenes blit it in 1 call.
export function treeGround(c:Surface,x:number,y:number,z:number,night:boolean) {
  const key = `${round(z * 100)}:${night ? 1 : 0}`;
  let entry = treeGroundCache.get(key);
  if (!entry) {
    const halfW = round(120 * z);
    const minY = round(z * -9) - 1;
    const maxY = round(z * 23) + 2;
    const cw = halfW * 2 + 1;
    const ch = maxY - minY + 1;
    const canvas = document.createElement("canvas");
    canvas.width = cw;
    canvas.height = ch;
    const g = canvas.getContext("2d")!;
    const img = g.createImageData(cw, ch);
    const u32 = new Uint32Array(img.data.buffer);
    const cFade = hexAbgr(night ? "#15334358" : "#396b386b");
    const cDark = hexAbgr(night ? "#152032d6" : "#2e472fc9");
    const cMid = hexAbgr(night ? "#1b36459e" : "#4665359b");
    for (let col = -halfW; col <= halfW; col++) {
      const j = col / z, l = abs(j);
      const top = round(z * (-7 + 2 * sin(.136 * j)));
      const back = min(1, max(0, (l - 69) / 25));
      const extent = round(z * (19 - l * .092 + 2.13 * sin(j * .109) + .93 * sin(j * .4)
        - 9.6 * back * back * (3 - 2 * back) - max(0, l - 108) * .64));
      const px = col + halfW;
      for (let row = top; row <= extent; row++) {
        const py = row - minY;
        if (py < 0 || py >= ch) continue;
        const fade = row > extent - 2 || l > 112;
        const dark = row < extent - 4 && l < 88;
        u32[py * cw + px] = fade ? cFade : dark ? cDark : cMid;
      }
    }
    g.putImageData(img, 0, 0);
    entry = { canvas, ox: halfW, oy: -minY };
    if (treeGroundCache.size > 12) treeGroundCache.clear();
    treeGroundCache.set(key, entry);
  }
  c.drawImage(entry.canvas, round(x) - entry.ox, round(y) - entry.oy);
}

// Frame 158 of the 174 stage rows on roomy screens. Keep at least 680
// columns for the branches and side panels before adding any zoom.
export function groveActorPitch(width:number,stageHeight:number) {
  return max(stageHeight/174,min(stageHeight/158,width/680));
}

// Use the free lawn above the first board or nameplate. On stacked
// layouts keep the apple branch above the invitation totals as well.
export function groveAdvance(width:number,foot:number,limit:number) {
  const room=limit-foot-max(8,foot*.045);
  const distance=foot*min(.15,max(.045,(width/foot-2)*.06));
  return max(0,floor(min(room,distance)));
}

export function groveFloor(c:Surface,forest:HTMLImageElement,stands:Stand[],foot:number,night:boolean,advance=0,inset=0) {
  clearing(c,forest,foot,night,inset);
  const w=c.canvas.width;
  // Match the actor's bottom edge. The root contact is on row 151.
  const pitch=groveActorPitch(w,foot);
  const ground=inset+foot+advance-(174-rootLine)*pitch;
  oval(c,w/2,ground-3*pitch,109*pitch,19*pitch,night?"#121f4138":"#244f3530");
  treeGround(c,w/2,ground,pitch,night);
  // Lay down the boards' shadows before planting any climbing shoots.
  for(const b of stands) {
    const size=b.width;
    oval(c,b.x,b.bottom+1,size*.53,size*.055,"#112f4255");
    for(let i=0;i<3;i++) {
      const d=(3-i)*.007*size;
      pixel(c,b.x-size*.5-d,b.top+size*.018,"#16233726",size+d*2,b.bottom-b.top);
    }
    const s=b.shelf;
    if(s?.width)oval(c,s.x,s.bottom+1,s.width*.53,3,"#0d183b62");
  }

  for(const board of stands)wrapBoard(c,board,stands,night,burrow);
  const h=c.canvas.height;
  const bank=texture(scenery.verge[+night]);
  if(bank.naturalWidth) {
    const width=max(w,round(min(580,(h-inset)*1.2)));
    const height=round(width*bank.naturalHeight/bank.naturalWidth);
    c.drawImage(bank,round((w-width)/2),h-height,width,height);
  }
}
