import type { Tour } from "./tour";
import { groveEdge, rift, sluice } from "./routes";

const { min, max, exp } = Math;
const limit = (v:number, left:number, right:number) => min(right,max(left,v));

export function trailFrame(aspect:number,wide:boolean){
  const maxWidth=wide?412:364;
  const w=Math.round(limit(aspect*(wide?228:202),258,maxWidth));
  const h=Math.round(limit(w/aspect,168,464));
  return {w,h,fits:aspect>=258/464&&aspect<=maxWidth/168};
}

function blend(t:number){
  const u=limit(t,0,1);
  return u*u*(3-2*u);
}

// A moving window, measured in art pixels. Turning around, idling and
// stepping between nearby doors must never recompose the scene.
export class TrailCamera {
  x=0;
  y=0;
  w=352;
  h=198;
  private goalX=0;
  private goalY=0;
  private lastX=0;
  private fromRoad=false;
  private ground=0;
  private apex=0;
  private baseX=0;
  private baseY=0;

  resize(scene:Tour,width:number,height:number){
    const dw=width-this.w,dh=height-this.h;
    if(!dw&&!dh)return;
    const snap=!scene.time||Math.abs(dw)>this.w*.25||Math.abs(dh)>this.h*.25;
    if(!snap){
      // Mobile browser bars can resize the viewport throughout a jump.
      // Preserve the view and the remaining follow distance together.
      this.baseX-=dw*.5; this.goalX-=dw*.5;
      this.baseY-=dh*.68; this.goalY-=dh*.68;
    }
    this.w=width;this.h=height;
    this.follow(scene,0,snap);
  }

  follow(scene:Tour,dt:number,snap=false) {
    const {actor:a,route,record,event}=scene, {w,h}=this;
    const hill=route.id==="hill", sewer=route.id==="drain", voidRoom=route.id==="void";
    // Let the player cross a quiet band before moving the picture.
    const center=hill?.39:.43;
    const band=w*.052;
    const at=a.x-w*center;
    const right=route.id==="grove" ? min(route.length,groveEdge+(record.boss?max(0,a.x-route.stop):0))
      : route.length;
    const dx=a.x-this.lastX;
    let gx=this.goalX;
    if(snap)gx=at;
    else if(dx>0){
      gx=max(this.baseX,gx+limit(at-band-gx,0,dx));
    }
    else if(dx<0)gx=min(this.baseX,gx+limit(at+band-gx,dx,0));
    this.lastX=a.x;
    if(snap&&a.x===route.spawn)gx=0;
    if(snap&&a.x>=route.doors[scene.bossDoor][0]-46){
      if(route.id==="grove"&&!record.boss)gx=right-w;
    }
    // Ease into the undercut as it comes into view. Keep its back wall
    // just inside the frame instead of tracking through solid earth.
    const left=hill&&a.x>sluice.wall ? (sluice.wall-12)*blend((a.y-sluice.rim-40)/123) : 0;
    this.goalX=limit(gx,left,right-w);

    // Keep the floor still over small changes of grade. In the air there
    // is much more room above the player so a normal jump stays in frame.
    const low=sewer?min(h-30,h*.805):h*(voidRoom?.78:.73);
    const tall=blend((h-227)/112);
    const castleLift=hill?max(0,201-h)*.48*blend((a.x-1280)/143)*(1-blend((a.x-sluice.drop)/88))*
      (1-blend((a.y-sluice.roof)/85)):0;
    // Look up at the sails and kite from the field. Leave room below
    // Kirby's feet for the door prompt, even on a short landscape view.
    const meadowLift=hill?max(0,min(24,h*.27-30))*blend((a.x-410)/183)*
      (1-blend((a.x-1100)/167))*(1-tall):0;
    const feet=low+(h*.64-low)*tall+castleLift+meadowLift;
    const air=a.floor<0;
    if(snap||!air){
      this.ground=this.apex=a.y;
      this.fromRoad=a.floor===route.ledges.length;
    }else this.apex=min(this.apex,a.y);
    const upper=air?max(62,h*.375):feet-(sewer||voidRoom?3:10);
    const lower=min(h-27,feet+7);
    // On rotation preserve the headroom used in flight, even at the ceiling.
    let gy=snap?a.y-(air?upper:feet):limit(this.goalY,a.y-lower,a.y-upper);
    if(air&&a.vy>0){
      // Follow actual descent, never a change of floor ID. Leave a
      // little extra room below a long fall before reaching the edge.
      const drop=max(a.y-this.ground,a.y-this.apex-32);
      const lead=limit(drop*.64,0,26);
      gy=max(gy,min(a.groundBelow()-feet,a.y-lower+lead));
    }
    // Trace a soft ramp across the sewer stairs, including the short
    // free falls between them. Keep the upper catwalks independent.
    if(sewer){
      let road=route.ground[0][1],lastStep=0;
      for(let i=1;i<route.ground.length;i++){
        const [edge,bottom]=route.ground[i], [x,top]=route.ground[i-1];
        if(edge!==x)continue;
        lastStep=edge;
        road+=(bottom-top)*(bottom<top?Number(a.x>=edge-12):blend((a.x-edge+85)/148));
      }
      if(a.x<lastStep+70){
        if(a.floor===route.ledges.length)gy=road-feet;
        else if(air&&this.fromRoad&&a.vy>=0)gy=max(gy,min(road-feet,a.y-feet+44));
      }
    }
    if(hill&&a.x<sluice.drop&&a.y<sluice.roof){
      // Below the rampart, let a tall screen run out of road gradually.
      gy=min(gy,337-h+max(0,1350-a.x)*.47+max(0,a.y-210));
    }
    if(event?.kind==="ladder"){
      const high=206-h*.52,low=351-h+16;
      gy=low+(Math.max(high,160-h*.22)-low)*blend((event.age-1.72)/1.1);
    }
    this.goalY=gy;
    if(snap){
      this.baseX=this.goalX;
      this.baseY=this.goalY;
    }else{
      this.baseX+=(this.goalX-this.baseX)*(1-exp(-dt*13));
      const step=(this.goalY-this.baseY)*(1-exp(-dt*10));
      this.baseY+=limit(step,-108*dt,max(118,a.vy)*dt);
    }
    // After the roots have gone, the target can slide back over their
    // former boundary. Let the camera ease to that target on a U-turn.
    const end=route.id==="grove"&&record.boss?route.length:right;
    this.x=this.baseX=limit(this.baseX,0,end-w);
    this.y=this.baseY=limit(this.baseY,a.y-h+16,a.y-43);

    // Keep the normal follow position intact during both unlock sequences.
    const shot=unlockShot(scene);
    if(shot&&event){
      const t=event.age;
      const pan=scene.reduced?Number(t>shot.cutIn&&t<shot.cutOut):
        blend((t-shot.panStart)/(shot.panEnd-shot.panStart))*
        (1-blend((t-shot.return)/(shot.end-shot.return)));
      this.x+=(limit(shot.x-w*shot.anchor,0,route.length-w)-this.x)*pan;
      this.y+=(shot.y-h*(.76-.12*tall)-this.y)*pan;
    }
  }
}

export function unlockShot({event,route}:Tour){
  if(event?.kind==="rift"){
    const [x,y]=route.doors[3];
    return {...rift,x,y,anchor:.5,cutIn:1.23,cutOut:rift.return+.4};
  }
  if(event?.kind==="boss"&&route.id==="hill"){
    return {...sluice,anchor:.52,cutIn:.8,cutOut:sluice.return+.4};
  }
}
