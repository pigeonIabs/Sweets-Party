import { runoff, sluice } from "./routes";
import type { WetSteps } from "./wet";
import { box, oval, type Ctx } from "./sprites";

const {start,outlet,fall,width}=runoff;
const {y}=sluice;
const {floor,round,sin,cos,PI}=Math;
const sun=["#143848","#175770","#21879e","#33b8c4","#6adfe1","#bcf9ee","#edffff"];
const moon=["#10203c","#193668","#275086","#3576a8","#53adcd","#8addf2","#baf5ff"];

// The first few ripples are inside the bars. A film of water fans out
// over the tread, turns over the front lip and empties into a stone drain.
export function stream(c:Ctx,t:number,night:boolean){
  const ink=night?moon:sun;
  const phase=floor(t*16);
  for(let u=start;u<=outlet;u++){
    const i=u-start,d=outlet-u;
    const back=i<48?round(3*sin(i*PI/48)):i<59?0:round(.5+.8*sin(i*.14));
    const front=Math.min(i,round(3+.7*cos(i*.19)+.45*sin(i*.55)));
    const v=y-back;
    box(c,u,v,1,front+back+2,ink[0]);
    box(c,u,v,1,front+back+1,ink[2]);
    if(i>0)box(c,u,v,1,front+back-1,ink[i<67?2:3]);
    if(i>1)box(c,u,v,1,1,ink[i<67?3:4]);
    if((i+39-phase*2%39)%39<6&&d>6)box(c,u,y+1,1,1,ink[5]);
    if((i+27-phase%27)%27<4&&back>0)box(c,u,v+1,1,1,ink[4]);
  }
  for(let i=0;i<3;i++){
    const q=(t*1.3+i/3)%1;
    box(c,start+8+i*10+q*9,y-3+q*4,6+round(q*3),1,ink[4]);
  }
  // Follow the curve over the lip before the sheet breaks into threads.
  for(let j=0;j<fall;j++){
    const left=outlet-([12,10,8,6,5,4][j]??3);
    const right=outlet+([0,2,3][j]??width);
    const crest=round((right-left)*.54);
    box(c,left,y+j,right-left+1,1,ink[2]);
    box(c,left,y+j,crest,1,ink[4]);
    box(c,left+crest,y+j,right-left-crest,1,ink[3]);
    if(j<3||(j+15-phase*3%15)%15<4)box(c,left,y+j,2,1,ink[5]);
    if(j>8&&(j+16-phase*2%16)%16<7)box(c,outlet-6,y+j,1,1,ink[4]);
  }
  for(let i=-2;i<=2;i++){
    const v=y+fall+round(sin(phase*.6+i*2)*.6);
    oval(c,outlet+i*3,v,4,2,ink[3]);
    oval(c,outlet+i*3,v-1,3,1,ink[5]);
  }
  box(c,outlet-7,y+fall+2,10,1,ink[4]);
  for(let i=0;i<4;i++){
    const q=(t*2.3+i*.25)%1;
    box(c,outlet+(i%2?1:-1)*(3+6*q),y+fall-2-5*sin(PI*q),1,1,ink[6]);
  }
}

export function splashes(c:Ctx,steps:WetSteps,night:boolean,sewer:boolean){
  const sump=sewer?(night?["#528583","#709d8a"]:["#839950","#b5be75"]):null;
  const ink=night?moon:sun;
  for(const {x,y,age,face} of steps.marks){
    const q=age/.28;
    for(const d of [-1,1]){
      box(c,x+d*(3+q*10)-2,y+2,4,1,sump?sump[0]:ink[q>.62?4:5]);
      for(let i=0;i<2;i++){
        const p=q*(1+i*.38);
        if(p>=1)continue;
        const u=x+d*(5+p*8)-face*p*5;
        box(c,u,y-4*p*(1-p)*(7-i*3),1,p<.66?2:1,sump?sump[1-i]:ink[6-i]);
      }
    }
  }
}

