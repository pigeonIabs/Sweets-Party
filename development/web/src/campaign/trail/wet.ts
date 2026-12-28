import { runoff, seeps, sluice, type Place } from "./routes";
import type { MapWalk } from "../walk";

const {start,outlet}=runoff;
const {y}=sluice;
const {abs,round}=Math;

type Step = {x:number; y:number; age:number; face:number};
export const wetSill=(a:MapWalk,place:Place)=>a.floor>=0&&!a.trip&&(
  place==="hill"&&a.y===y&&a.x>=start&&a.x<=outlet+runoff.width||
  place==="drain"&&seeps.some(p=>a.y===p.y&&abs(a.x-p.x)<=p.r)
);

export class WetSteps {
  marks:Step[]=[];
  private distance=0;
  private cooldown=0;
  private wet=false;

  step(a:MapWalk,oldX:number,falling:boolean,dt:number,place:Place) {
    for(const mark of this.marks)mark.age+=dt;
    if(this.marks[0]?.age>.28)this.marks.shift();
    this.cooldown=Math.max(0,this.cooldown-dt);
    const before=this.wet;
    this.wet=wetSill(a,place);
    if(!this.wet){this.distance=0;return false;}
    // The walking cycle is ten poses, five pixels per pose. Sound one
    // contact per half-cycle. A warp onto the sill is silent.
    const moved=abs(a.x-oldX);
    this.distance+=moved;
    if(this.cooldown || (!falling && (!moved || before&&this.distance<25)))return false;
    this.distance=before?this.distance%25:0;
    this.cooldown=.115;
    this.marks.push({x:round(a.x),y:a.y,age:0,face:a.face});
    return true;
  }
}

// Equal-length, individually faded contacts in shallows.wav.
export const stepCount=5;
export const stepDuration=.18;


