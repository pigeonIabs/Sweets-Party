import bark from "./groveBark.json";
import { project, type Sample, type Step } from "./groveWood";
import type { StumpDeck } from "./groveDeck";

const {min,max,round,sqrt,sin,cos,ceil,floor,abs,hypot}=Math;
type Ground=StumpDeck["ground"];
type Surface=CanvasRenderingContext2D;
const palette=bark.map(row=>row.map(hex=>{
  const rgb=parseInt(hex.slice(1),16);
  return 0xff000000 | ((rgb&255)<<16) | (rgb&65280) | (rgb>>16);
}));

// Anchor the camera at the opening in the turf. Lift the control points off
// the screen into a common camera space, then project the interpolated wood.
// Perspective changes both the radius and the spacing of successive rings.
const focal=350;
function sweep(path:Step[],base:Ground,amount:number,seed:number,points:Sample[]){
  if(amount<=0)return;
  const knots=path.map(([x,y,z,r]):Step=>{
    const k=1-z/focal;
    return [(x-base.x)*k,(y-base.y)*k,z,r];
  });
  const first=points.length;
  const unit=focal/35;
  project(knots,unit,seed,(s)=>{
    const k=focal/(focal-s.z);
    const x=s.x*k,y=s.y*k;
    const tx=s.ux+x*s.uz/focal,ty=s.uy+y*s.uz/focal;
    const len=max(.001,hypot(tx,ty,s.uz));
    s.x=x+base.x;
    s.y=y+base.y;
    s.ux=tx/len;s.uy=ty/len;s.uz/=len;
    s.distance*=unit;
    points.push(s);
  });
  // Reveal by arc length so a tight elbow and a long straight section
  // emerge at the same speed. Taper the growing tip as it breaks ground.
  if(amount<1){
    const end=points[first].distance;
    const cut=end+(points[points.length-1].distance-end+14)*amount;
    while(points.length>first && points[points.length-1].distance>=cut)points.pop();
    for(let i=points.length-1;i>=first && points[i].distance>cut-14;i--)
      points[i].r*=.08+.92*(cut-points[i].distance)/14;
  }
}

function buffer(width:number,height:number){
  const canvas=document.createElement("canvas");
  canvas.width=width;canvas.height=height;
  const ctx=canvas.getContext("2d")!;
  const image=ctx.createImageData(width,height);
  const colors=new Uint32Array(image.data.buffer);
  const depth=new Float32Array(width*height);
  const surface=new Int32Array(width*height);
  return {canvas,ctx,image,colors,depth,surface};
}
let scratch:ReturnType<typeof buffer>|undefined;

// A depth buffer lets the near side of a tight curl hide its far side.
// Rasterize only the moving silhouette at the same pitch as the grove.
export function timber(c:Surface,base:Ground,paths:Step[][],amount:number,night:boolean,shadow:number,buried=false){
  const points:Sample[]=[];
  paths.forEach((path,i)=>sweep(path,base,amount,2*i,points));
  if(!points.length)return;
  let x0=Infinity,x1=-Infinity,y0=Infinity,y1=-Infinity;
  for(const p of points){
    x0=min(x0,p.x-p.r);x1=max(x1,p.x+p.r);
    y0=min(y0,p.y-p.r);y1=max(y1,p.y+p.r);
  }
  x0=floor(x0)-1;y0=floor(y0)-1;
  const w=ceil(x1+shadow*.38)-x0+2,h=ceil(y1+shadow)-y0+2;
  if(!scratch || scratch.canvas.width<w || scratch.canvas.height<h)
    scratch=buffer(max(scratch?.canvas.width??0,ceil(w/96)*96),max(scratch?.canvas.height??0,ceil(h/96)*96));
  const {canvas,ctx,image,colors,depth,surface}=scratch;
  const stride=canvas.width;
  const used=stride*h;
  depth.fill(-Infinity,0,used);
  surface.fill(-1,0,used);
  colors.fill(0,0,used);
  const occupied:number[]=[];
  for(let i=0;i<points.length;i++){
    const s=points[i];
    const x=s.x-x0,y=s.y-y0,r=s.r;
    const bottom=buried && s.distance<14*base.size ? min(base.y-y0,y+r) : y+r;
    for(let v=ceil(y-r);v<=bottom;v++){
      const rr=r*r-(v-y)*(v-y);
      const span=sqrt(max(0,rr));
      for(let u=ceil(x-span);u<=x+span;u++){
        const j=v*stride+u;
        const z=s.z+sqrt(max(0,rr-(u-x)*(u-x)))*(1-s.z/focal);
        if(z<=depth[j])continue;
        if(surface[j]===-1)occupied.push(j);
        surface[j]=i;depth[j]=z;
      }
    }
  }
  const paint=palette[+night];
  // A stepped, translucent silhouette is cheaper than filtering the whole
  // viewport and keeps the shadow at the same pixel pitch as the wood.
  const drop=round(shadow);
  if(drop){
    for(const j of occupied){
      const i=j+drop*stride+round(drop*.38);
      if(i<used && surface[i]<0)colors[i]=night?0x592b0c18:0x4237163c;
    }
  }
  for(const j of occupied){
    const p=points[surface[j]];
    const nx=(j%stride+x0-p.x)/p.r,ny=(floor(j/stride)+y0-p.y)/p.r;
    const nz=sqrt(max(0,1-nx*nx-ny*ny));
    const d=p.distance;
    const grain=(ny*p.ux-nx*p.uy)/max(.38,hypot(p.ux,p.uy))+.09*sin(d*.29)+.12*sin(d*.12);
    const light=-.36*nx-.68*ny+.61*nz+.09*sin(18*grain+.13*d)+.06*cos(d*.4-9*grain);
    let tone=light>.93?6:light>.79?5:light>.48?4:light>.1?3:light>-.28?2:1;
    if(abs(grain-.27)<.095 && sin(d*.19)>-.2)tone-=2;
    if(abs(grain+.43)<.08 && cos(d*.21)>0)tone--;
    if(buried && d<13*base.size)tone-=2;
    const rim=surface[j-1]<0 || surface[j+1]<0 || surface[j-stride]<0 || surface[j+stride]<0;
    colors[j]=paint[rim?(light>.6?1:0):max(1,min(6,round(tone)))];
  }
  ctx.putImageData(image,0,0,0,0,w,h);
  c.save();
  c.imageSmoothingEnabled=false;
  c.drawImage(canvas,0,0,w,h,x0,y0,w,h);
  c.restore();
}
