import { ease, swatTiming, type Tour } from "./tour";

const {sin,PI,round,min,max,hypot}=Math;
export const backRoot=[1575,68,17,5,5,5] as const;
export const bark=["#4a2340","#73334a","#97455a","#ba6460","#dc8770","#f0a979","#ffcc8a"];
export function woodTone(side:number){
  return side<-.82?2:side<-.6?4:side<-.45?6:side<-.18?5:side<.13?4:side<.46?3:side<.61?2:side<.7?3:1;
}

// The foot stays buried. The lower wood takes the load first, the
// middle bows forward, then the tip carries through the contact point.
export function rootCurve(y:number,growth:number,swat:Tour["rootSwat"]){
  const [x,h,w,dx,,bend]=backRoot;
  const age=swat?.age??0;
  const {hit,end}=swatTiming;
  const height=y-(swat?.y??y-h);
  const reach=x-(swat?.x??x);
  const lift=ease(age/.23);
  const bow=ease((age-.025)/.275);
  const sweep=ease((age-.065)/.31);
  // The bend starts in the shaft. The lighter tip catches up at impact.
  const curl=ease((age-hit+.13)/.26);
  const snap=ease((age-hit+.065)/.13);
  // Unwind from the base outwards. Let the tip trail back into place.
  const recover=(delay:number)=>1-ease((age-hit-delay)/(end-hit-delay));
  const low=lift*recover(.04),mid=lift*recover(.09),tip=lift*recover(.15);
  const spring=15*sin(PI*recover(.15))**2;
  const width=w*min(1,growth*2+low);
  const restH=max(0,round(h*growth)-1);
  const samples=max(1,Math.ceil(1.4*(restH+(height+reach+75)*tip)));
  const points=[];
  for(let i=0;i<=samples;i++){
    const t=i/samples,s=1-t;
    // Blend each cubic control independently with the resting root.
    // The same continuous spine supplies the silhouette and bark grain.
    const a=3*s*s*t*low,b=3*s*t*t*mid,c=t*t*t*tip;
    const restX=growth*(dx*t+bend*sin(PI*t));
    const u=x+restX*(1-a-b-c)+a*(10-9*bow)+b*(9-(reach*.48+9)*bow)+c*(5-(reach+18)*sweep);
    const v=y-restH*t-a*(height*.68-restH/3)
      -b*(height+8+48*curl-restH*2/3)-c*(height+32-80*snap-restH)-t*t*spring;
    // Keep the buried foot wide and thin the wood as it stretches.
    const r=width*s*(1-.22*sin(PI*t))*(1-.28*mid*ease(t/.45));
    points.push({x:u,y:v,r});
  }
  return points;
}

// Paint across the local normal so the bark bands turn with the wood,
// including where it goes horizontal and folds down over the player.
export function paintBackRoot(c:CanvasRenderingContext2D,y:number,growth:number,swat:Tour["rootSwat"]){
  const points=rootCurve(y,growth,swat);
  for(const outline of [true,false]){
    for(let i=0;i<points.length;i++){
      const p=points[i],a=points[max(0,i-1)],b=points[min(points.length-1,i+1)];
      const length=hypot(b.x-a.x,b.y-a.y)||1;
      const nx=(a.y-b.y)/length,ny=(b.x-a.x)/length;
      const r=round(p.r);
      if(outline){
        c.fillStyle=bark[0];
        for(const sign of [-1,1]){
          const top=round(p.y+sign*ny*r)-1;
          const size=r?4:3;
          if(top<=y)c.fillRect(round(p.x+sign*nx*r)-1,top,size,min(size,y-top+1));
        }
      }else if(r){
        const t=i/(points.length-1);
        const grain=.09*sin(t*16+5)+.06*Math.cos(t*32);
        for(let j=-r;j<=r;j++){
          const side=j/(r+1)+grain;
          const top=round(p.y+ny*j);
          if(top>y)continue;
          c.fillStyle=bark[max(1,woodTone(side)-Number(top>y-4))];
          c.fillRect(round(p.x+nx*j),top,2,min(2,y-top+1));
        }
      }
    }
  }
}
