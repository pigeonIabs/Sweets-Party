import {type Ctx,blend,clamp,ease,flare,print} from './stage'
import {writingPose} from './writer'

// Seconds from the start of a deal. The draw pile changes under the
// cloche as soon as the card leaves. The chalkboard waits for the writer.
export const atSlate=2.84, wipeAt=3, wiped=3.42, writeAt=3.60, written=4.26,
  stepAway=4.39, dealTime=4.72
export const deskX=11, deskY=4, slate='#541938'
type Point=[number,number]
const paper='#fffacf'
const origin:Point=[-9.15,-16.83]

// Single-stroke chalk numerals on a 4 x 6 grid. The eight crosses at the
// waist, so the two loops appear in the order the chalk actually travels.
const digits:Point[][]=[
  [[2,0],[1,.2],[.38,.88],[.05,2],[.05,4],[.38,5.1],[1,5.8],[2,6],[3,5.8],[3.65,5.1],[4,4],[4,2],[3.65,.88],[3,.2],[2,0]],
  [[.8,1.3],[2.35,.05],[2.35,5.95]],
  [[0,1.35],[.4,.55],[1.1,.1],[2.1,0],[3.1,.2],[3.8,.83],[4,1.58],[3.8,2.4],[3.18,3.12],[.5,5.32],[.1,6],[4.1,6]],
  [[.1,.72],[.95,.15],[2,0],[3.12,.22],[3.8,.9],[3.8,1.77],[3.35,2.42],[2.55,2.8],[1.65,2.88],[2.75,3],[3.6,3.43],[4,4.22],[3.84,5.1],[3.14,5.77],[2,6],[.9,5.84],[.05,5.22]],
  [[3.2,6],[3.2,0],[0,3.93],[4.25,3.93]],
  [[3.8,0],[.62,0],[.25,2.6],[1.22,2.32],[2.45,2.28],[3.45,2.72],[4,3.53],[4,4.56],[3.45,5.47],[2.5,5.95],[1.24,5.95],[.07,5.4]],
  [[3.3,0],[2.3,.34],[1.25,1.13],[.48,2.3],[.08,3.7],[.23,4.95],[1,5.76],[2,6],[3.06,5.8],[3.8,5.12],[4,4.12],[3.7,3.23],[2.95,2.62],[1.92,2.5],[.94,2.84],[.18,3.52]],
  [[0,0],[4.08,0],[2.1,3.62],[1.25,6]],
  [[2,2.96],[.83,2.44],[.23,1.76],[.26,.98],[.91,.25],[2,0],[3.07,.23],[3.78,.93],[3.82,1.71],[3.28,2.43],[2,2.96],[.68,3.57],[.06,4.32],[.18,5.1],[.92,5.77],[2,6],[3.09,5.77],[3.87,5.1],[4,4.32],[3.41,3.6],[2,2.96]],
  [[3.9,2.3],[3.22,3.12],[2.04,3.48],[1.04,3.3],[.26,2.67],[.04,1.83],[.23,.91],[1,.22],[2.05,0],[3.1,.24],[3.76,.96],[3.98,2.06],[3.71,3.44],[3,4.67],[1.95,5.56],[.85,6]]
]

// Uniform distance sampling gives the paw and the growing mark one shared
// path. This works for a paused frame or a resized canvas without history.
function path(points:Point[]){
  const lengths=points.map(([x,y],i)=>i?Math.hypot(x-points[i-1][0],y-points[i-1][1]):0)
  const total=lengths.reduce((a,b)=>a+b)
  let j=1,start=0
  return Array.from({length:97},(_,i):Point=>{
    const d=total*i/96
    while(j<points.length-1&&start+lengths[j]<d)start+=lengths[j++]
    const u=(d-start)/lengths[j]
    return [blend(points[j-1][0],points[j][0],u),blend(points[j-1][1],points[j][1],u)]
  })
}
const strokes=digits.map(points=>path(points.map(([x,y])=>[x+origin[0],y+origin[1]])))
const scrub=path([[-8.6,-17.1],[-8.6,-11.05],[-8.12,-10.6],[-6.3,-10.6],[-5.65,-11.05],[-5.65,-17.1]])
const progress=(age:number,a:number,b:number)=>clamp((age-a)/(b-a))
const sample=(fraction:number)=>Math.round(clamp(fraction)*96)
const mix=([x,y]:Point,[u,v]:Point,p:number):Point=>[blend(x,u,p),blend(y,v,p)]

// The live deck can be larger than the study's single-digit stack.
function numberLine(count:number,i:number):Point[]{
  const digits=String(count);
  if(digits.length===1)return strokes[count];
  return strokes[Number(digits[i])].map(([x,y])=>[origin[0]+(x-origin[0]+i*6)/digits.length,y]);
}
function writeCount(c:Ctx,count:number,phase:number){
  const n=String(count).length;
  for(let i=0;i<n;i++)chalk(c,numberLine(count,i),sample(phase*n-i));
}
function chalk(c:Ctx,line:Point[],last:number){
  if(!last)return
  c.beginPath()
  c.moveTo(...line[0])
  for(let i=1;i<=last;i++)c.lineTo(...line[i])
  c.lineJoin=c.lineCap='round'
  c.strokeStyle=paper
  c.lineWidth=1.48
  c.stroke()
}

export function label(c:Ctx,before:number,after:number,age:number){
  c.save()
  print(c,'left',3.55,-13.65,7.7,paper,'center',0,slate,13.65)
  if(age<wiped){
    writeCount(c,before,1)
    if(age>=wipeAt){
      // Wipe only the swath covered by the felt, leaving "left" intact.
      c.beginPath();c.rect(-10.8,-18,7.55,8.9);c.clip()
      const stop=sample(progress(age,wipeAt,wiped))
      c.fillStyle=slate
      for(let i=0;i<=stop;i++){
        const [x,y]=scrub[i]
        c.fillRect(x-2.14,y-1.92,4.28,3.84)
      }
    }
  }else if(age>=writeAt)writeCount(c,after,progress(age,writeAt,written))
  c.restore()
}

// Both props are held off to the right of the contact point. The chalk
// tip is the last point of the stroke, even on a fractional display scale.
function tool(c:Ctx,tip:Point,eraser:boolean){
  const [tx,ty]=tip
  const hx=tx+(eraser?5.3:5.8),hy=ty+(eraser?4.3:4)
  c.save()
  c.lineCap='round'
  function line(x:number,y:number,u:number,v:number,size:number,color:string){
    c.beginPath();c.moveTo(x,y);c.lineTo(u,v)
    c.strokeStyle=color;c.lineWidth=size;c.stroke()
  }
  // Bend the paw under his cheek so it never covers the nib.
  const arm=(width:number,color:string,dy:number)=>{
    c.beginPath();c.moveTo(3.5,-6+dy)
    c.quadraticCurveTo(hx+1.5,-6.8+dy,hx,hy+dy)
    c.strokeStyle=color;c.lineWidth=width;c.stroke()
  }
  arm(5.8,'#270d19',0)
  arm(4.2,'#da4c0e',0)
  arm(3,'#ff8410',-.6)
  if(eraser){
    line(tx+.75,ty+.2,hx,hy,3.1,'#562038')
    line(tx+.75,ty+.2,hx,hy,1.65,'#ffbd45')
    c.save();c.translate(tx,ty)
    c.fillStyle='#2a1631';c.fillRect(-2.9,-2.55,5.85,5.1)
    c.fillStyle='#2a9faa';c.fillRect(-2.38,-2.04,4.78,4.08)
    c.fillStyle='#99f7ed';c.fillRect(-2.38,-2.04,4.78,1.22)
    c.fillStyle='#ffc050';c.fillRect(.8,-1.75,1.55,3.5)
    c.restore()
  }else{
    line(tx+.9,ty+.52,hx,hy,2.16,'#411637')
    line(tx,ty,hx,hy,1.18,'#fffde7')
    line(tx+3.2,ty+2.2,hx,hy,1.53,'#73ede0')
  }
  c.translate(hx,hy)
  const dab=(x:number,y:number,w:number,h:number,col:string)=>{
    c.fillStyle=col;c.fillRect(x,y,w,h)
  }
  dab(-1.5,-3,3,6,'#270d19')
  dab(-2.5,-2,5,4,'#270d19')
  dab(-3,-1,6,2,'#270d19')
  dab(-2,-1.5,4.5,3,'#e76308')
  dab(-1.5,-2.25,3,3,'#ff9c29')
  dab(-1.5,1.5,3,1,'#9c3110')
  c.restore()
}

export function writer(c:Ctx,after:number,age:number){
  const eraser=age<(wiped+writeAt)/2
  const n=String(after).length,phase=progress(age,writeAt,written)*n
  const digit=Math.min(n-1,Math.floor(phase))
  const line=numberLine(after,digit)
  const rest:Point=[3.9,-7.1]
  let tip:Point
  if(age<wipeAt)tip=mix(rest,scrub[0],ease(progress(age,atSlate,wipeAt)))
  else if(age<=wiped)tip=scrub[sample(progress(age,wipeAt,wiped))]
  else if(eraser)tip=mix(scrub[96],rest,ease(progress(age,wiped,(wiped+writeAt)/2)))
  else if(age<writeAt)tip=mix(rest,line[0],ease(progress(age,(wiped+writeAt)/2,writeAt)))
  else if(age<=written)tip=line[sample(phase-digit)]
  else tip=mix(line[96],rest,ease(progress(age,written,stepAway)))
  const blink=age>wiped+.04&&age<writeAt-.02
  tool(c,tip,eraser)
  writingPose(c,deskX,deskY,tip[1]<-14.7,blink)
  if(age>wipeAt&&age<wiped+.12){
    for(let i=0;i<5;i++){
      const p=(age-wipeAt-.063*i)/.28
      if(p<=0||p>=1)continue
      c.fillStyle='#ffefb7';c.globalAlpha=1-p
      c.fillRect(-9-i%2-2.1*p,-14+7*p+i%3,.8,.8)
    }
    c.globalAlpha=1
  }
}

export function finishMark(c:Ctx,age:number){
  if(age>written&&age<dealTime)flare(c,-12,-18,2.4*Math.sin(Math.PI*(age-written)/(dealTime-written)),'#ffed90')
}
