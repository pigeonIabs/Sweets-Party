import type { Stand } from "./CrownSupports";
import groveBark from "./groveBark.json";
import { project, type Sample, type Step } from "./groveWood";

function parseAbgr(hex: string): number {
  const v = parseInt(hex.slice(1, 7), 16);
  const a = hex.length >= 9 ? parseInt(hex.slice(7, 9), 16) : 255;
  return ((a << 24) | ((v & 0xff) << 16) | (v & 0xff00) | ((v >> 16) & 0xff)) >>> 0;
}
const barkU32 = groveBark.map(row => row.map(parseAbgr));
let scratchDepth = new Float32Array(0);
let scratchSurface = new Int32Array(0);

function blendOver(u32: Uint32Array, idx: number, col: number) {
  const sa = (col >>> 24) & 0xff;
  if (sa === 0) return;
  const dst = u32[idx];
  const da = (dst >>> 24) & 0xff;
  if (da === 0 || sa === 255) { u32[idx] = col; return; }
  const inv = 255 - sa;
  const outA = sa + ((da * inv + 127) / 255 | 0);
  const r = (((col & 0xff) * sa + (((dst & 0xff) * da * inv) / 255 | 0)) / outA) | 0;
  const g = ((((col >>> 8) & 0xff) * sa + ((((dst >>> 8) & 0xff) * da * inv) / 255 | 0)) / outA) | 0;
  const b = ((((col >>> 16) & 0xff) * sa + ((((dst >>> 16) & 0xff) * da * inv) / 255 | 0)) / outA) | 0;
  u32[idx] = ((outA << 24) | (b << 16) | (g << 8) | r) >>> 0;
}

type Surface=CanvasRenderingContext2D;
type Root={spine:Step[];ground?:boolean;forks?:Step[][]};
type Soil=(c:Surface,x:number,y:number,r:number,night:boolean,seed:number)=>void;
const {abs,ceil,cos,floor,hypot,max,min,round,sin}=Math;

// x and y are measured on the board. Negative z goes behind it, the
// wood between the face and the recipes has z 0..4, and the fingers
// curling over the gold borders come forward past 4. Only the roots
// marked ground start in exposed soil. Others climb up the hidden back.
const market:Root[]=[
  {spine:[[7,29,-7,2.4],[.5,21,-6,3],[-2.2,13,-3.7,3.6],[-3.15,6,.38,3.52],
    [-1.42,2.15,4.2,3.12],[2.16,.04,5.5,2.65],[7,-1.12,3.7,2.33],[12.8,-2.58,-1,2],
    [17.4,-.34,-4,1.72],[22,6,-5,1.5]]},
  {ground:true,spine:[[107.72,96.48,-7.31,3.31],[105.44,91.21,-4.23,3.51],[102.72,91.23,1.17,3.45],
    [100.28,95.76,4.89,2.87],[97.28,98.07,5.91,2.44],[92.97,99.43,4.48,1.94],
    [89.1,100.42,.72,1.77],[86.14,100.22,-4.01,1.48],[84.3,96.31,-6.66,1.15]],
    forks:[[[102.69,92.89,-1.14,2.63],[101.76,88.51,-.48,2.42],[99.71,85.58,2.11,2.13],
      [98.64,82.71,3.42,1.52],[98.89,79.7,2.34,.93],[98.06,77.71,1.42,.18]]]},
  {ground:true,spine:[[-7.12,80.26,-7.6,3.36],[-4.79,75.3,-5.84,3.69],[-2.83,70.03,-4.4,3.91],
    [-3.41,64.1,-.3,3.62],[-1.66,59.6,4.04,3.15],[.51,56.22,5.86,1.99],
    [.84,52.25,3.73,1.62],[-.37,48.97,1.04,1.33],[-.46,45.32,-2.87,1.36],[2.95,41.32,-5,1.16]]},
];
const player:Root[]=[
  {ground:true,spine:[[-7.48,77.4,-7,3.6],[-4.1,70.63,-5.6,4.17],[-3.7,63.1,-2,3.9],
    [-3.2,58.8,2.5,3.8],[-.16,55.8,5.33,3.47],[4.72,53.34,7.3,2.66],
    [8.35,50.53,7.2,1.81],[9.56,47.61,6.12,1.05],[9.24,46.12,5.2,.18]],
    forks:[[[-2.71,59.3,.6,2.75],[-2.08,54.83,.47,2.61],[-1.6,49.3,.87,2.82],
      [1.42,46.16,.73,2.5],[7.6,43,.8,2],[10,38,.46,1.1]]]},
  {spine:[[90,5.6,-8.26,2.42],[99.1,13.38,-4.43,3.02],[101.87,18.6,-2.31,3.69],
    [102.05,22.63,-.22,3.5],[101.43,25.3,2.5,3.4],[100.64,28.93,4.51,3.5],[97.26,32.72,6.52,2.59],
    [93.98,34.33,6.11,1.99],[91.59,34.87,5.04,.96],[90.13,35.74,5.06,.14]],
    forks:[[[101.99,26.5,1.7,2.41],[102.27,31.3,.88,2.42],[100.4,36.13,.65,2.35],
      [96.59,38.43,.74,1.91],[91.09,40.11,.34,1.16]]]},
  {ground:true,spine:[[107.71,89.81,-7.3,3.58],[105.26,85.44,-4.57,3.43],[101.54,83.05,-.48,3.36],
    [98.7,81.6,3.74,3.44],[95.7,79.85,5.6,2.83],[93.86,77.7,5.9,1.74],
    [93.58,75.4,5.22,.82],[92.92,74.71,4.6,.19]],
    forks:[[[101.45,83,-1.94,2.42],[99.46,78.21,-4.81,2.81],[98.72,72.51,-4.68,2.47],
      [101.58,67.78,-1.91,2.74],[100.02,65.53,.56,2.81],[94.96,62.21,.89,2.72],[89,62,.1,1.12]]]},
];
const rival:Root[]=[
  {spine:[[6.8,28,-7.8,3.11],[.46,23.34,-5.4,3.58],[-2.3,17.02,-3.02,3.42],
    [-1.79,10.63,.55,3.76],[-.11,6.19,4.56,3.21],[3.15,2.37,5.19,2.55],
    [7.24,.33,4.23,1.95],[13.7,-1.53,1.01,2.39],[19.85,-1.99,-1.85,2.42],
    [25.14,.21,-4.52,2.02],[29.72,5.85,-6,1.23]],
    forks:[[[-2.63,19.58,-2.64,2.3],[-2.33,16.61,2.51,2.42],[.89,14.77,4.39,2.12],
      [2.91,10.64,5.94,1.74],[2.9,8.11,5.71,1.43],[4.85,4.1,4.56,1.18],[8.14,1.7,5,.36]]]},
  {ground:true,spine:[[107.21,83.7,-7,3.58],[103.61,77.05,-5.48,4.21],[100.33,72.79,-4.61,3.83],
    [99.92,68.48,-5.31,3.52],[102.04,62.56,-3.1,3.72],[103.71,59.37,2.3,3.92],
    [100.27,57.21,6.31,3.3],[96.87,57.54,7.3,2.51],[94.05,59.06,6.7,1.85],
    [92.32,61.03,5.24,1.04],[91.14,61.38,4.86,.29]],
    forks:[[[102.89,59.01,1.2,2.47],[102.57,54.9,.37,2.8],[100.1,49.68,.52,2.64],
      [95.11,47.35,.37,1.97],[91.82,46.01,.1,1.76],[89,42.17,.2,.33]]]},
  {ground:true,spine:[[-7.48,78.22,-8.32,3.74],[-5.88,72.57,-4.46,3.87],[-2.8,70.83,.49,3.81],
    [.14,74.32,1.34,3.16],[3.91,78.35,1.11,2.86],[8.73,78.62,.66,2.24],
    [14.87,77.87,.26,1.77],[20.03,72.9,.21,.9]],
    forks:[[[-3.61,71.24,-.81,2.51],[-2.23,73.06,2.48,2.68],[1.21,74.99,5.79,2.44],
      [4.27,75.31,6.68,1.83],[6.19,75.79,5.84,1.12],[7.39,75.46,5.39,.63],[7.97,74.93,4.56,.23]]]},
];

export function wrapBoard(c:Surface,b:Stand,stands:Stand[],night:boolean,burrow:Soil) {
  const w=c.canvas.width,h=c.canvas.height;
  const size=b.width,left=b.x-size/2,unit=size/100;
  const x0=max(0,floor(left-.14*size)),y0=max(0,floor(b.top-.14*size));
  const x1=min(w,ceil(left+1.14*size)),y1=min(h,ceil(b.bottom+.14*size));
  const width=max(1,x1-x0),height=max(1,y1-y0);
  function plate(canvas:HTMLCanvasElement) {
    canvas.width=width;
    canvas.height=height;
    canvas.style.left=(x0-left)/unit+"%";
    canvas.style.top=(y0-b.top)/unit+"%";
    canvas.style.width=width/unit+"%";
    canvas.style.height=height/unit+"%";
    return canvas.getContext("2d")!;
  }
  const over=b.tipLayer?plate(b.tipLayer):c;
  const middle=b.cardLayer?plate(b.cardLayer):over;
  // Keep the interior grip at the same coordinates even when a phone has
  // a much narrower strip of turf between adjacent boards.
  function outside(dir:number){
    let room=dir<0?left:w-left-size;
    for(const other of stands){
      if(other===b || other.top>=b.bottom || other.bottom<=b.top)continue;
      if(dir*(other.x-b.x)>0)room=min(room,(abs(b.x-other.x)-size/2-other.width/2)*.5);
    }
    const margin=room<8?2.5:1;
    return min(1,max(.12,(room-margin)/(11.75*unit)));
  }
  const l=outside(-1),r=outside(1);
  // A mouth of turf needs about eight percent of a board beside it.
  const underBoard=(room:number)=>room<.66;
  const place=([u,v,z,t]:Step):Step=>{
    const q=u<12?l:u>88?r:1;
    // Where the foot of a root would be squeezed between two faces,
    // wind the receding end entirely behind the wood instead.
    // A thick shaft has to clear more of the rim before it can turn
    // underneath. Turning at a fixed depth would slice its face square.
    const tuck=underBoard(q)?max(0,-z-t*.62)*.95:0;
    const clearance=q*11.75;
    const edge=min(1,max(0,-u,u-100)/4);
    const radius=t*(1-(1-q)*edge*.62);
    const toward=u<50?1:-1;
    const inner=min(u,100-u);
    const shaft=max(inner*q,inner)+tuck*min(1,(12-inner)/7);
    const trim=max(0,radius*1.13*35/(35-z)-clearance-shaft)*.5;
    const x=(toward>0?0:100)+toward*(shaft+trim);
    return [left-x0+x*unit,b.top-y0+v*unit,z*unit,max(.16,radius-trim)*unit];
  };
  const samples:Sample[]=[];
  const totalPx=width*height;
  if (scratchDepth.length < totalPx) {
    scratchDepth = new Float32Array(totalPx);
    scratchSurface = new Int32Array(totalPx);
  }
  const depth=scratchDepth.subarray(0,totalPx).fill(-Infinity);
  const surface=scratchSurface.subarray(0,totalPx).fill(-1);
  const occupied:number[]=[];
  function add(sample:Sample) {
    const {x,y,z,r}=sample;
    const index=samples.push(sample)-1;
    const xa=max(0,ceil(x-r)),xb=min(width-1,floor(x+r));
    const ya=max(0,ceil(y-r)),yb=min(height-1,floor(y+r));
    for(let j=ya;j<=yb;j++){
      const rr=r*r-(j-y)**2;
      for(let i=xa;i<=xb;i++){
        const q=rr-(i-x)**2;
        if(q<0)continue;
        const d=z+Math.sqrt(q),p=j*width+i;
        if(d<=depth[p])continue;
        if(surface[p]<0)occupied.push(p);
        depth[p]=d;
        surface[p]=index;
      }
    }
  }
  const roots=b.seat===-1?market:b.seat?rival:player;
  const mouths:Step[]=[];
  for(const [i,root] of roots.entries()){
    const seed=(b.seat+2)*31+i*37;
    const path=root.spine.map(place);
    if(root.ground){
      const fromLeft=root.spine[0][0]<0;
      if(underBoard(fromLeft?l:r)){
        // Bury the entire first section including the width of its cut
        // end. This also works in the gap between two different boards.
        for(const knot of path.slice(0,2)){
          const margin=knot[3]+2;
          knot[0]=fromLeft?max(knot[0],left-x0+margin):min(knot[0],left-x0+size-margin);
        }
      }else{
        const [x,y,,base]=path[0],radius=max(1,base*1.03);
        // The lifted sod spreads farther than the shaft. Turn the foot
        // inwards before the blade tips would reach a viewport edge.
        const inset=ceil(1.4*radius)+2;
        const center=max(inset,min(w-1-inset,x+x0));
        path[0][0]=center-x0;
        mouths.push([round(center),round(y)+y0,seed,radius]);
      }
    }
    project(path,unit,seed,add);
    for(const fork of root.forks??[])project(fork.map(place),unit,seed+23,add);
  }
  // Cut off the submerged half of each section before projecting its
  // shadow. A buried end cannot cast a round shadow onto the lawn.
  for(const [x,y,,r] of mouths){
    for(let i=-ceil(r*1.34);i<=ceil(r*1.34);i++){
      const col=x-x0+i;
      if(col<0 || col>=width)continue;
      for(let j=0;j<=ceil(r*1.12);j++)surface[(y-y0+j)*width+col]=-1;
    }
  }
  // Shade only the outside of the united silhouette using direct ImageData
  // writes instead of tens of thousands of 1x1 Canvas2D fillRect calls.
  const bark=barkU32[+night];
  const shadow=parseAbgr(night?"#140d2c69":"#5214335c");
  const shadow2=parseAbgr(night?"#110a2e83":"#45132d88");
  // Never read the lawn back. A privacy-protected canvas may return noise
  // for the entire rectangle, including every gap between the roots.
  const base=document.createElement("canvas");
  base.width=width;
  base.height=height;
  const under=base.getContext("2d")!;
  const baseImg=under.createImageData(width,height);
  const midImg=middle===c ? baseImg : middle.createImageData(width,height);
  const overImg=over===c ? baseImg : over===middle ? midImg : over.createImageData(width,height);
  const layerU32=[
    new Uint32Array(baseImg.data.buffer),
    new Uint32Array(midImg.data.buffer),
    new Uint32Array(overImg.data.buffer),
  ];
  const level=(p:number)=>depth[p]<0?0:depth[p]<unit*4?1:2;
  for(const p of occupied) {
    if(surface[p]<0)continue;
    const x=p%width,y=floor(p/width),plane=level(p);
    const target=layerU32[plane];
    const offset=max(1,round(unit*(plane===2?.94:1.21)));
    const q1=p+offset*width+1;
    if(x+1<width && y+offset<height && surface[q1]===-1) blendOver(target,q1,shadow);
    const q2=p+width;
    if(y+1<height && surface[q2]===-1) blendOver(target,q2,shadow2);
  }
  for(const p of occupied){
    if(surface[p]<0)continue;
    const x=p%width,y=floor(p/width);
    const {x:a,y:b,z,r,distance:t,ux,uy,uz}=samples[surface[p]];
    const nx=(x-a)/r,ny=(y-b)/r,nz=(depth[p]-z)/r;
    const lit=-.35*nx-.68*ny+.65*nz;
    const s=(ny*ux-nx*uy)/max(.36,hypot(ux,uy));
    const grain=s+.21*sin(.34*t)+.09*cos(t*.79)+.14*uz;
    const light=lit+.076*cos(grain*10+t*.31)+.038*sin(grain*17-t*.43);
    let tone=light>.8?5:light>.42?4:light>.1?3:light>-.25?2:1;
    if(light>.9 && cos(t*.58+s)>.06)tone++;
    if(abs(grain+.28)<.097 && sin(t*.36)>.11)tone--;
    if(abs(grain-.26)<.095 && cos(t*.56)>.04)tone-=2;
    if(abs(grain-.43)<.105 && cos(t*.56)>.2)tone++;
    const knot=sin(t*.293+.76);
    if(r>4.6 && knot>.1 && abs(s)<.91){
      const line=abs(s+.13+.22*sin(t*.5))-.36*knot;
      if(abs(line)<.077)tone-=2;
      else if(line>0 && line<.19 && knot>.4 && lit>.2)tone++;
    }
    if(depth[p]<unit*1.9)tone--;
    if(depth[p]<-unit*1.75)tone--;
    const edge=(x===0||surface[p-1]<0)||(x===width-1||surface[p+1]<0)||(y===0||surface[p-width]<0)||(y===height-1||surface[p+width]<0);
    const color=bark[edge?lit>.63?1:0:max(1,min(6,tone))];
    const here=level(p);
    layerU32[here][p]=color;
    if(here>0){
      const behind=(index:number)=>index>=0 && index<totalPx && surface[index]>=0?level(index):here;
      const below=min(behind(p-1),behind(p+1),behind(p-width),behind(p+width));
      if(here>below) layerU32[below][p]=color;
    }
  }
  under.putImageData(baseImg,0,0);
  c.drawImage(base,x0,y0);
  if(middle!==c) middle.putImageData(midImg,0,0);
  if(over!==c && over!==middle) over.putImageData(overImg,0,0);
  for(const [x,y,seed,r] of mouths)burrow(c,x,y,r,night,seed);
}
