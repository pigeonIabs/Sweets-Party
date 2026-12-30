import bark from "./groveBark.json";
import { project, type Sample, type Step } from "./groveWood";
import { getWasmAccel } from "../lib/wasmAccel";

type Surface = CanvasRenderingContext2D;
const {sin,cos,min,max,floor,ceil,round,sqrt}=Math;
const clamp=(v:number)=>max(0,min(1,v));
const ease=(v:number)=>clamp(v)**2*(3-2*clamp(v));
export const SNARE_SIZE=88;
const n=SNARE_SIZE,k=n/100;

// Each course starts below a split at the lower left, rolls over the
// rim of the disc, turns underneath it and comes back across the print.
// Positive Z lies in front of the ingredient. The finer shoot winds over
// the main strand. Both the fork and the leaf bud are joints on that strand.
const courses:{bud:number;fork:number;main:Step[];shoot:Step[]}[]=[
  { bud:21, fork:4, main:[
    [-31,44,-12,7],[-34,33,-9,7.2],[-37,27,-6,7.2],[-38,23,1.5,6.4],
    [-31,20,4,5.7],[-18,24,5,5.4],[-8,22,5,4.8],[3,16,5.4,4.3],
    [15,13,5.5,4.6],[25,5,5,4.1],[35,2,4.4,4.2],[41.35,-4,1,5.1],
    [42.35,-11,-6,5],[38,-19,-10,4.4],[23,-32,-11,4.4],[1,-37,-11,3.8],
    [-14,-42,-6,4.4],[-21,-38,-0.5,4.2],[-21,-34,3.4,4.1],[-8,-27,4.6,3.7],
    [6,-23,5.1,3.8],[13,-15,5,3.2],[21,-8,5.5,4.3],[25.2,5,12.9,3.4],
    [31.5,12,5.7,3.65],[37,16.75,2.3,3.3],[39.3,17.7,-3.7,3.45],[34,15,-10,2.45],
    [24,9,-10,0.5]
  ], shoot:[
    [-31,20,4,4],[-28,13,6,3.45],[-21,13,5.7,2.8],[-13,22,12,2.55],
    [-5,25,5.5,2.3],[2,20,1,1.45]
  ] },
  { bud:9, fork:6, main:[
    [-32,43,-13,7],[-36,33,-10,8.1],[-39,26,-5,7.8],[-38,20,1,6.5],
    [-30,24,4.4,6.2],[-20,25,5,5.1],[-8,24,5.5,4.45],[5,17,5.4,4.25],
    [16,14,5.6,4.85],[30,6,4.3,4],[39,-3,4,4.8],[42,-9,1.1,5.2],
    [42,-16,-5.6,5.1],[37,-23,-9,4.8],[29,-32,-8,4.5],[20,-39,-4.9,4.4],
    [16,-41,-0.6,4.3],[9,-38,2.9,4],[-1,-29,4.6,4.2],[-10,-23,5,3.75],
    [-22,-18,4.9,3.65],[-29,-7,4.85,3.85],[-31.5,3,4.9,4.25],[-30,13,7,3.25],
    [-24,23,12.2,3.09],[-25,31,4.6,3.55],[-28,33,-1,3.25],[-30,31,-7,2.75]
  ], shoot:[
    [-8,24,5.5,3.7],[0,23,5.3,3.35],[10,22,5.2,2.6],[18,19,6,2.65],
    [21,11,11.7,2.3],[27,6,5.2,1.7],[32,6,1.5,0.5]
  ] },
  { bud:8, fork:17, main:[
    [-32,43,-13,7],[-36,34,-11,8],[-39,26,-6,7.4],[-39,20,1,6.9],
    [-35,8,4.6,5.5],[-31,-1,4.95,4.4],[-20,-13,5.1,4.5],[-8,-19,5.6,4.45],
    [5,-21,5,3.95],[14,-28,5,4.3],[24,-34,2,4.2],[30,-32,-2,4.2],
    [32,-27,-7,4.5],[40,-17,-10,4.5],[41.65,-5,-7,5.1],[41.65,2,-0.7,5.4],
    [39,6,3,4.4],[26,10,5.3,4.3],[16,16,5.5,4.6],[4,22.4,5.1,4],
    [-7,24,5.1,3.8],[-18,18,5.7,3.9],[-31,9,12.2,3.3],[-38,6,5,3.6],
    [-41.9,4.8,0.8,3.65],[-43,4,-5.6,3],[-32,5,-10,0.6]
  ], shoot:[
    [26,10,5.3,3.7],[19,8,5.3,3.3],[12,11,6.2,2.6],[6,22,12.1,2.65],
    [-2,27,5.4,2.2],[-12,22,1,1]
  ] }
];

// Trace the wood in the disc's local coordinates once. Bending the
// disc during a pull must not slide the grain or the branch joints.
function trace(seed:number) {
  const course=courses[seed];
  const samples:Sample[]=[];
  let bud=0,fork=0;
  project(course.main,1,0,(sample,station)=>{
    if(station===course.bud)bud=samples.length;
    if(station===course.fork)fork=sample.distance;
    samples.push(sample);
  });
  const split=samples.length;
  const length=samples[split-1].distance;
  project(course.shoot,1,fork+27,s=>samples.push(s));
  const pose=samples.map(s=>({...s,z:s.z*k}));
  return {samples,pose,bud,split,length};
}
type Vine=ReturnType<typeof trace>;
const vines:Vine[]=[];
// Reusable ImageData buffers and WASM linear-memory scratch slots so snare
// frames issue a single putImageData per canvas with zero per-frame garbage.
const depth=new Float32Array(n*n);
const surface=new Int32Array(n*n);
let snareBackImg: ImageData | null = null;
let snareFrontImg: ImageData | null = null;
let snareBackU32: Uint32Array | null = null;
let snareFrontU32: Uint32Array | null = null;
let snareWasmBack = 0, snareWasmFront = 0, snareWasmLip = 0, snareWasmSamples = 0, snareWasmCap = 0;
let snareWasmMemBuf: ArrayBufferLike | null = null;
let snareWasmBackView: Uint32Array | null = null;
let snareWasmFrontView: Uint32Array | null = null;
let snareWasmLipView: Int16Array | null = null;
let snareWasmSamplesView: Float32Array | null = null;
const reusableLip = new Int16Array(n);

function parseHexAbgr(hex: string): number {
  const v = parseInt(hex.slice(1, 7), 16);
  const a = hex.length >= 9 ? parseInt(hex.slice(7, 9), 16) : 255;
  return ((a << 24) | ((v & 0xff) << 16) | (v & 0xff00) | ((v >> 16) & 0xff)) >>> 0;
}
const BARK_U32 = [
  [...bark[0].map(parseHexAbgr), parseHexAbgr("#ffe497")],
  [...bark[1].map(parseHexAbgr), parseHexAbgr("#ecb975")],
];
const TIMBER_U32 = [
  ["#35182a","#562536","#854037","#b46b48","#de945c","#ffdc96"].map(parseHexAbgr),
  ["#251229","#4b2437","#673445","#9b5b53","#e29b6c","#ffd58e"].map(parseHexAbgr),
];
function ensureSnareImages(ctx: Surface) {
  if (!snareBackImg) {
    snareBackImg = ctx.createImageData(n, n);
    snareFrontImg = ctx.createImageData(n, n);
    snareBackU32 = new Uint32Array(snareBackImg.data.buffer);
    snareFrontU32 = new Uint32Array(snareFrontImg.data.buffer);
  }
}
function fillCol(u32: Uint32Array, x: number, y0: number, h: number, col: number) {
  const start = max(0, y0), end = min(n, y0 + h);
  for (let y = start; y < end; y++) u32[y * n + x] = col;
}
const stagger=.042;
const cast=.565;
export const WRAP_TIME=cast+2*stagger+.096;

export function drawSnare(back:Surface,front:Surface,seed:number,age:number,u:number,night:boolean,release=false) {
  const vine=vines[seed]??=trace(seed);
  ensureSnareImages(front);
  const backU32=snareBackU32!, frontU32=snareFrontU32!;
  const wasm=getWasmAccel();
  const count=vine.pose.length;
  let useWasm=false;
  // Older cached modules prepare only 512 samples, then trap when a later
  // sample is visible. Choose the complete JS path before touching the buffers.
  if(wasm && count <= (wasm.grove_snare_capacity?.() ?? 512)) {
    if(!snareWasmBack) {
      snareWasmBack=wasm.alloc(n*n*4,4);
      snareWasmFront=wasm.alloc(n*n*4,4);
      snareWasmLip=wasm.alloc(n*2,2);
    }
    if(snareWasmCap<count) {
      if(snareWasmSamples) wasm.dealloc(snareWasmSamples,snareWasmCap*32,4);
      snareWasmSamples=wasm.alloc(count*32,4);
      snareWasmCap=count;
      snareWasmMemBuf=null;
    }
    if(snareWasmMemBuf!==wasm.memory.buffer) {
      snareWasmMemBuf=wasm.memory.buffer;
      snareWasmBackView=new Uint32Array(snareWasmMemBuf,snareWasmBack,n*n);
      snareWasmFrontView=new Uint32Array(snareWasmMemBuf,snareWasmFront,n*n);
      snareWasmLipView=new Int16Array(snareWasmMemBuf,snareWasmLip,n);
      snareWasmSamplesView=new Float32Array(snareWasmMemBuf,snareWasmSamples,snareWasmCap*8);
    }
    useWasm=true;
  }
  const seamTarget=useWasm?snareWasmBackView!:backU32;
  seamTarget.fill(0);
  if(useWasm) snareWasmFrontView!.fill(0); else frontU32.fill(0);
  // Losing its purchase lets the whole coil spring back toward the heel.
  const escape=release?1-(1-clamp(u/.89))**1.58:0;
  if(release)u=0;
  const tighten=ease(u/.28),sink=ease((u-.23)/.54);
  const close=release?ease((escape-.7)/.3):ease((u-.595)/.375);
  const flex=tighten*(1-sink);
  const elapsed=age-seed*stagger;
  const tug=Math.sin(Math.PI*clamp((elapsed-cast+.108)/.204))*(1-tighten)*(1-escape);
  const x=-1.3*flex+sink*1.5-1.43*tug, y=-2.2*flex+70*sink+1.44*tug;
  const turn=.105*flex-.17*sink-.047*tug;
  const sx=1-.17*sink,sy=1-.12*tighten-.5*sink-.028*tug;
  const transform=`translate(${x/.9}%,${y/.9}%) rotate(${turn}rad) scale(${sx},${sy})`;
  const plant=max(tighten,ease(elapsed/.07));
  const {lip,clip}=seamU32(seamTarget,night,seed,tighten,close,plant,release);
  if(sink>.95 || escape>.96){
    if(useWasm){ backU32.set(snareWasmBackView!); frontU32.fill(0); }
    back.putImageData(snareBackImg!,0,0);
    front.putImageData(snareFrontImg!,0,0);
    return {transform,clip:"inset(100% 0 0)"};
  }
  const a=cos(turn),b=sin(turn);
  const pace=clamp(elapsed/cast);
  const reach=max(tighten,pace-.034*sin(pace*2*Math.PI));
  const travel=(12*plant+(vine.length+4)*reach)*(1-escape);
  const slack=release?.5*ease(escape/.65):0;
  for(let i=0;i<vine.samples.length;i++){
    const s=vine.samples[i],p=vine.pose[i];
    const left=travel-s.distance;
    if(left<=0){p.r=0;continue;}
    const hold=ease(s.distance/28);
    const pressure=(.195*flex+.062*tug)*ease(s.z/4);
    const dx=s.x*sx,dy=s.y*sy*(1-pressure*(1-(s.x/44)**2));
    const px=s.x+(x+dx*a-dy*b-s.x-(s.x+34)*slack)*hold;
    const py=s.y+(y+dx*b+dy*a-s.y+(33-s.y)*slack)*hold+sink*22*(1-hold);
    p.x=(50+px)*k;
    p.y=(50+py)*k;
    p.r=max(.85,k*s.r*(1-.31*sink)*min(1,left/16));
  }
  if(useWasm) {
    snareWasmLipView!.set(lip);
    const packed=snareWasmSamplesView!;
    for(let i=0;i<count;i++){
      const p=vine.pose[i], o=i*8;
      packed[o]=p.x; packed[o+1]=p.y; packed[o+2]=p.z; packed[o+3]=p.r;
      packed[o+4]=p.distance; packed[o+5]=p.ux; packed[o+6]=p.uy; packed[o+7]=0;
    }
    wasm!.render_grove_snare(snareWasmBack,snareWasmFront,snareWasmLip,snareWasmSamples,count,vine.split,night?1:0,sink);
    backU32.set(snareWasmBackView!);
    frontU32.set(snareWasmFrontView!);
    back.putImageData(snareBackImg!,0,0);
    front.putImageData(snareFrontImg!,0,0);
  } else {
    paintWoodU32(vine,lip,night,frontU32,backU32,sink);
    back.putImageData(snareBackImg!,0,0);
    front.putImageData(snareFrontImg!,0,0);
  }
  const joint=vine.pose[vine.bud];
  const growth=ease((travel-joint.distance-5)/21);
  if(growth>0)leaf(front,joint,growth*(1-sink*.5),night,seed===2);
  return {clip,transform};
}

function seamU32(u32:Uint32Array,night:boolean,seed:number,open:number,close:number,plant:number,release:boolean) {
  const timber=TIMBER_U32[+night];
  const lip=reusableLip;
  const span=release?48:48*(1-close*close);
  for(let i=n-1;i>=0;i--){
    const x=(i+.5)/k-50;
    const t=clamp(1-(x/max(1,span))**2);
    const nick=.64*cos(i*1.25+seed)+.9*sin(i*.65);
    const y=min(n-4,round(k*(78+t*(19-11*open)+nick-close*4)));
    const delay=.54*ease((x+41)/81);
    const split=ease((open-delay)/(1-delay));
    const corner=ease((x+47)/10)*(1-ease((x+34)/11));
    const h=round(k*((1-split)*corner*14*plant+split*(23+3*cos(i*.12)+nick))*sqrt(t)*(1-close));
    lip[i]=h?y-round(split*1.5):n;
    if(!h)continue;
    fillCol(u32,i,y-h,h,timber[0]);
    fillCol(u32,i,y-h-1,1+floor(.2*h),timber[1]);
    fillCol(u32,i,y-3,4,timber[2]);
    fillCol(u32,i,y,2,timber[3]);
    if(nick<.55) fillCol(u32,i,y+1,1,timber[nick<0?4:5]);
  }
  const border=["0 0","100% 0"];
  for(let i=n-1;i>=0;){
    const right=i+1,level=lip[i];
    while(i>=0 && lip[i]===level)i--;
    border.push(right/k+"% "+level/k+"%",(i+1)/k+"% "+level/k+"%");
  }
  return {lip,clip:"polygon("+border.join(",")+")"};
}

function paintWoodU32(vine:Vine,lip:Int16Array,night:boolean,front:Uint32Array,back:Uint32Array,sink:number) {
  depth.fill(-100);
  surface.fill(-1);
  const samples=vine.pose;
  for(let index=0;index<samples.length;index++){
    const s=samples[index];
    if(!s.r)continue;
    const l=max(0,ceil(s.x-s.r)),r=min(n-1,floor(s.x+s.r));
    for(let j=max(0,ceil(s.y-s.r));j<=min(n-1,floor(s.y+s.r));j++){
      const rr=s.r*s.r-(j-s.y)**2;
      for(let i=l;i<=r;i++){
        if(j>=lip[i] || (s.distance<20 && lip[i]===n && j>n*.82))continue;
        const d=rr-(i-s.x)**2;
        if(d<0)continue;
        const q=j*n+i,z=s.z+sqrt(d);
        if(z<=depth[q])continue;
        depth[q]=z;
        surface[q]=index;
      }
    }
  }
  const sh1=parseHexAbgr(night?"#310e352f":"#73271133");
  const sh2=parseHexAbgr(night?"#270d289a":"#4519218b");
  for(let q=0;q<surface.length;q++) {
    if(surface[q]<0||depth[q]<0)continue;
    if((q+n>=surface.length||depth[q+n]<0)||(q+1>=surface.length||depth[q+1]<0)){
      const x=q%n, y=floor(q/n);
      if(x+1<n) for(let dy=1;dy<=3&&y+dy<n;dy++) front[(y+dy)*n+x+1]=sh1;
      if(y+1<n) front[(y+1)*n+x]=sh2;
    }
  }
  const wood=BARK_U32[+night];
  for(let q=0;q<surface.length;q++){
    if(surface[q]<0)continue;
    const i=q%n,j=floor(q/n);
    const {x:cx,y:cy,z,r,ux,uy,distance:t}=samples[surface[q]];
    const nx=(i-cx)/r,ny=(j-cy)/r,nz=(depth[q]-z)/r;
    const vein=(ux*ny-uy*nx)+.13*sin(t*.25);
    const light=-.38*nx-.67*ny+.56*nz+.1*cos(vein*10+t*.21)+.033*sin(t*.56);
    const near=depth[q]>=0;
    const boundary=(other:number)=>{
      const id=surface[other];
      if(id===undefined || id<0)return true;
      if(near && depth[other]<0 && depth[q]>1)return true;
      const lower=samples[id];
      const crossing=Math.abs(t-lower.distance)>42 || (surface[q]>=vine.split)!==(id>=vine.split);
      return crossing && z-lower.z>2;
    };
    const edge=boundary(q+1)||boundary(q-1)||boundary(q+n)||boundary(q-n);
    let shade=light>.82?6:light>.64?5:light>.38?4:light>.10?3:2;
    if(Math.abs(vein-.16)<.14 && sin(t*.23)>-.31)shade-=2;
    if(Math.abs(vein+.48)<.11 && cos(t*.13)>.2)shade--;
    if(!near || j>lip[i]-4)shade-=2;
    else if(z<1.85*k)shade--;
    else if(nz<.52 || j>lip[i]-10)shade--;
    const above=samples[surface[q-n]],over=samples[surface[q-2*n]];
    if((above && above.z-z>2) || (over && over.z-z>3))shade-=2;
    if(Math.abs(vein-.68)<.15 && sin(t*.31)>.18)shade-=2;
    if(Math.abs(vein+.1)<.14 && sin(t*.24+.6)>.24)shade-=1;
    const shine=z>2 && !edge && shade>4 && light>.79 && sin(t*.24+vein*.4)>-.29;
    const tone=shine?7:edge?0:max(1,shade);
    (near?front:back)[q]=wood[tone];
  }
  if(sink>0){
    for(let j=0;j<7;j++){
      const a=min(255,round((7-j)*.097*sink*255));
      const col=((a<<24)|(29<<16)|(15<<8)|50)>>>0;
      for(let i=3;i<n-3;i++) if(lip[i]<n && lip[i]-1-j>=0) front[(lip[i]-1-j)*n+i]=col;
    }
  }
}

function leaf(c:Surface,at:{x:number;y:number},grow:number,night:boolean,flip:boolean){
  const ink=night?["#123138","#1e5350","#2f805a","#75bd61","#c0e969"]:["#17362b","#275f30","#55932a","#91ce30","#ddf667"];
  const mask=[
   "            00    ",
   "         00330    ",
   "        034320    ",
   "       0343220    ",
   "       033120     ",
   " 00   032120  0000",
   " 030  02110 003430",
   " 0230 011003343220",
   " 0233002024321220 ",
   " 012230103111200  ",
   "  01220111200     ",
   "   00101100       ",
   "     0110         ",
   "     010          ",
   "      0           ",
  ];
  const dir=flip?-1:1;
  for(let j=0;j<mask.length;j++)for(let i=0;i<mask[j].length;i++){
    if(mask[j][i]===" ")continue;
    c.fillStyle=ink[+mask[j][i]];
    c.fillRect(round(at.x+dir*(i-6)*grow),round(at.y+(j-14)*grow),1,1);
  }
}
