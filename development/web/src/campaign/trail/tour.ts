import { MapWalk, TRAIL_DOOR_REACH, type Action, type Footfall, type WalkPath } from "../walk";
import { TrailCamera } from "./camera";
import { Breeze } from "./breeze";
import { Orchard } from "./orchard";
import { WetSteps, wetSill } from "./wet";
import { pickupDuration, type Pickup } from "./coins";
import { abutments, bodyRadius, caveCeiling, elevation, groveEdge, isBoss, isPassage, rift, routes, sewerCeiling, sluice, underCliff, type Place, type Route } from "./routes";

export const clamp = (v:number, lo=0, hi=1) => Math.min(hi,Math.max(lo,v));
export const ease = (t:number) => clamp(t)**2*(3-2*clamp(t));
export type Cue = Footfall | "wet" | "star" | "apple" | "clear" | "open" | "gate" | "warp" | "finish" | "knock";
export const pipeTaps=[.25,.58,.96] as const;
type Event = { kind:"door"|"boss"|"rift"|"change"|"ladder"; age:number; duration:number; index:number; to?:Place; fromEnd?:boolean; delay?:number };
export const stops:Place[] = ["grove","hill","drain"];
const seconds = {grove:2.06, hill:sluice.end, drain:0, void:2.05};
const rootTime=1.23;
const ladderDuration=3.25;
export const swatTiming={hit:.32,end:.82,compress:.04};
export const skidDustLife=.26;
const rootClearance=62; // Just above the peak of a normal hop.
const rootTrigger=10, rootReach=50;
const {min,max,abs,hypot} = Math;

function state(){
  return {doors:new Set<number>(), boss:false};
}

// The standalone tour simulates clears. In the campaign, doors launch a
// match and the save supplies clears when the player returns.
export interface CampaignDoors {
  lock(place:Place,index:number):string;
  play(place:Place,index:number):void;
  canVisit(place:Place):boolean;
}
export class Tour {
  campaign?:CampaignDoors;
  visited = {grove:state(),hill:state(),drain:state(),void:state()};
  route!:Route;
  actor!:MapWalk;
  path!:WalkPath;
  event?:Event;
  clue?:{kind:"gold"|"pipe",age:number};
  time=0;
  night=false;
  camera=new TrailCamera();
  orchard=new Orchard();
  breeze=new Breeze();
  wetSteps=new WetSteps();
  private rootAge=0;
  rootSwat?:{age:number,x:number,y:number,impact?:number};
  gateKnock=0;
  held=new Set<Action>();
  sparks:{x:number,y:number,age:number,n:number}[]=[];
  skidDust:{x:number,y:number,age:number,strength:number}[]=[];
  pickups:Pickup[]=[];
  notice="";
  noticeLife=0;

  readonly hiddenStars = new Set<number>();
  private draggingStars = new Map<number,{x:number,y:number}>();
  private push=0;
  private target=-1;
  constructor(start:Place, public sound:(cue:Cue)=>void, public reduced=false) {
    this.load(start);
  }

  get record(){return this.visited[this.route.id];}
  get near(){return this.actor.near;}
  appleHint(touch:boolean){
    if(this.route.id!=="grove"||this.event)return;
    const apple=this.orchard.hint(this.actor);
    if(apple)return {x:apple.u,y:apple.v,text:touch?"Hold Inhale":"Hold X"};
  }
  get bossDoor(){return this.route.id==="void"?1:3;}
  get gateLocked(){return this.route.id==="hill"&&!this.record.boss;}
  get gateHint(){return this.campaign?"Clear Door 4 first":"Defeat King Dedede";}
  get portalLocked(){return this.route.id==="drain"&&!this.record.doors.has(2);}
  get riftOpen(){
    if(this.event?.kind==="rift")return ease((this.event.age-rift.part)/(rift.open-rift.part));
    return this.portalLocked?0:1;
  }
  get end(){
    if(this.record.boss&&this.route.id==="grove")return this.route.length-12;
    return this.route.stop;
  }
  get rootGrowth(){
    return clamp((this.rootAge-.19)/(rootTime-.19));
  }
  get reveal(){
    if(this.event?.kind==="boss"){
      if(this.route.id==="grove")return ease((this.event.age-(this.event.delay??0)-.59)/1.07);
      return ease((this.event.age-.36)/.71);
    }
    return this.record.boss?1:0;
  }

  load(id:Place, door=-1, fromEnd=false, offset=-10){
    this.route=routes[id];
    const {length,ledges,doors,spawn,world}=this.route;
    const arrival = doors[door];
    // Ledges are one-way, but a solid cliff supports the trailing foot
    // until the body clears its face. Use that same face on the way back.
    const cliffs:[number,number][]=[];
    const lips:[number,number,number][]=[];
    for(const [i,[x,y]] of this.route.ground.entries()){
      const next=this.route.ground[i+1];
      if(x!==next?.[0])continue;
      const edge=x+(y<next[1]?bodyRadius:-bodyRadius);
      const top=min(y,next[1]);
      cliffs.push([edge,top]);
      lips.push([min(x-.5,edge),max(x-.5,edge),top]);
    }
    const support=abutments[id];
    const roof=ledges.find(([l,r])=>support&&l<=support[0]&&r>=support[0])?.[2];
    if(support&&roof!==undefined)cliffs.push([support[0]-bodyRadius,roof],[support[1]+bodyRadius,roof]);
    const inside=(x:number,feet=0)=>id==="hill"&&underCliff(x,feet);
    // Flight follows visible ceilings independently of the platform below.
    this.path={length,ledges,doors,cliffs,doorReach:this.route.doorReach,
      overhang:id==="hill"?{...sluice,drop:sluice.drop+bodyRadius}:undefined,
      heightAt:(x,y)=>{
        if(inside(x,y))return sluice.y;
        if(support&&roof!==undefined&&x>=support[0]-bodyRadius&&x<support[1]+bodyRadius)return roof;
        for(const [left,right,top] of lips)if(x>=left&&x<right)return top;
        return elevation(this.route,x);
      },
      ceilingAt:(x,y)=>inside(x,y)?caveCeiling(x):id==="drain"?sewerCeiling(x):id==="grove"?70:34,
      spawn:arrival?max(15,arrival[0]+offset):spawn,spawnY:arrival?.[1],limit:this.end};
    this.actor = new MapWalk("wide",0,0,false,cue=>{
      // WetSteps supplies its own touchdown. Avoid layering a pitched landing over it.
      if(cue==="land"&&wetSill(this.actor,id))return;
      this.sound(cue);
    },world,this.path);
    if(arrival){
      const pad=ledges.findIndex(([l,r,y])=>y===arrival[1] && arrival[0]>=l && arrival[0]<=r);
      if(pad>=0) {
        this.actor.floor=pad;
        this.actor.x=max(ledges[pad][0]+3,this.actor.x);
        this.actor.y=arrival[1];
      }
      if(fromEnd)this.actor.face=1;
    }
    this.rootAge=this.gateKnock=0;
    this.rootSwat=undefined;
    this.orchard.resetPull();
    this.breeze=new Breeze();
    this.wetSteps=new WetSteps();
    this.sparks=[];
    this.skidDust=[];
    this.pickups=[];
    this.hiddenStars.clear();
    this.draggingStars.clear();
    this.noticeLife=this.push=0;
    this.target=-1;
    this.event=undefined;
    this.clue=undefined;
    this.held.clear();
    this.camera.follow(this,0,true);
  }

  resize(width:number,height:number){
    this.camera.resize(this,width,height);
  }

  restart(){
    if(this.campaign){
      this.load(this.route.id);
      return;
    }
    if(this.route.id==="grove"){
      const {tried}=this.orchard;
      this.orchard=new Orchard();
      this.orchard.tried=tried;
    }
    if(this.route.world===3){
      this.visited.drain=state();
      this.visited.void=state();
    }else this.visited[this.route.id]=state();
    this.load(this.route.id==="void"?"drain":this.route.id);
  }

  // Locate the next stop without changing its cleared status.
  seek(dir:number){
    const {doors,id}=this.route;
    const i=dir>0?doors.findIndex(([x],i)=>x>this.actor.x+this.actor.doorReach(i)):
      doors.reduce((n,[x],i)=>x<this.actor.x-this.actor.doorReach(i)?i:n,-1);
    this.load(id,i===-1?(dir>0?0:doors.length-1):i);
  }

  press(action:Action) {
    if(this.event||this.actor.trip){
      if(action==="left"||action==="right")this.held.add(action);
      return;
    }
    if(action==="door"){
      if(this.near>=0)this.enter(this.near);
      return;
    }
    this.actor.press(action);
    this.held.add(action);
  }
  release(action:Action){this.held.delete(action);}

  // The map shortcut and hover text share the same reveal boundary.
  doorTitle(index:number) {
    const reason=this.campaign?.lock(this.route.id,index);
    if(reason)return "Door "+(index+1)+" · "+reason;
    return this.route.doors[index][2];
  }

  enter(index:number) {
    if(this.event||this.actor.trip||this.actor.knockedDown||!this.route.doors[index])return;
    const {id,doors}=this.route;
    if(index===3&&this.portalLocked){
      if(!this.noticeLife)this.sound("gate");
      this.message("Clear Door 3 first");
      return;
    }
    if(index===4&&this.gateLocked){
      if(!this.gateKnock)this.sound("gate");
      this.gateKnock=.62;
      this.message(this.gateHint);
      return;
    }
    const lock=this.campaign?.lock(id,index);
    if(lock){
      if(!this.noticeLife)this.sound("gate");
      this.message(lock);
      return;
    }
    if(!this.campaign&&isBoss(this.route,index)&&this.record.boss&&id!=="void")return;
    this.actor.stopInhale();
    this.held.delete("inhale");
    if(index!==this.near||abs(this.actor.x-doors[index][0])>2){
      this.target=index;
      this.actor.travel(index,false,this.reduced);
      return;
    }
    if(isPassage(this.route,index)){
      this.change(id==="hill"||id==="void"?"drain":"void",id==="void");
      return;
    }
    if(!this.campaign&&isBoss(this.route,index)&&this.record.boss){
      this.change("grove");
      return;
    }
    this.animateDoor(index,!this.campaign);
  }

  // Only a confirmed first victory or a simulated visit opens a passage.
  animateDoor(index:number,victory:boolean) {
    const {id,doors}=this.route;
    const boss=victory&&isBoss(this.route,index);
    this.actor.x=doors[index][0];
    this.actor.settleAtDoor();
    this.noticeLife=0;
    // Even an immediate press after the boss shortcut gets the complete
    // growth, a clear hold, and the separate retreat.
    const delay=boss&&id==="grove"?max(0,rootTime-this.rootAge):0;
    const reveal=victory&&this.portalLocked&&index===2;
    this.event={kind:boss?"boss":reveal?"rift":"door",index,age:0,
      duration:boss?seconds[id]+delay:reveal?rift.end:.67,delay};
    this.sparks.push({x:this.actor.x,y:this.actor.y-18,age:0,n:boss?16:7});
    this.sound(boss?"clear":"door");
  }

  pumpClear(){
    this.record.doors.add(1);
    this.actor.settleAtDoor();
    this.actor.x=609;this.actor.y=351;this.actor.face=-1;
    this.actor.floor=this.route.ledges.length;
    this.held.clear();
    if(this.reduced){this.actor.x=624;this.actor.y=206;this.actor.floor=0;}
    else this.event={kind:"ladder",index:1,age:0,duration:ladderDuration};
    this.clue={kind:"pipe",age:this.reduced?0:-ladderDuration};
    this.camera.follow(this,0,true);
  }
  private playLadder(age:number,dt:number){
    const a=this.actor;
    if(age>=.63&&age-dt<.63)this.sound("gate");
    if(age>=1.55&&age-dt<1.55)this.sound("float");
    if(age<1.55)return;
    a.floor=-1;
    a.x=609-77*ease((age-1.55)/.55)+92*ease((age-2.61)/.64);
    a.y=351-178*ease((age-1.72)/1.08)+33*ease((age-2.83)/.42);
    a.face=age<2.26?-1:1;
    if(age>=ladderDuration){
      a.x=624;a.y=206;a.floor=0;
      this.sound("land");
    }
  }

  private change(to:Place,fromEnd=false){
    if(this.campaign&&!this.campaign.canVisit(to)){
      this.message("Clear the earlier stages first");
      return;
    }
    this.event={kind:"change",index:this.near,age:0,duration:.72,to,fromEnd};
    this.sound("warp");
  }
  private message(value:string,life=1.65){
    this.notice=value;this.noticeLife=life;
  }
  private starHome(i:number){
    const [x,y]=this.route.stars[i];
    return {x,y};
  }
  starPosition(i:number){
    return this.draggingStars.get(i)??this.starHome(i);
  }
  private collect(dt:number){
    const a=this.actor, mouth=a.x+6*a.face;
    for(let i=0;i<this.route.stars.length;++i){
      if(this.hiddenStars.has(i))continue;
      let {x,y}=this.starPosition(i);
      const dx=mouth-x, dy=a.y-10-y;
      const distance=hypot(dx,dy);
      if(a.inhaling&&(this.draggingStars.has(i)||(distance<98&&dx*a.face<=6))){
        const speed=min(1,dt*300/max(1,distance));
        x+=dx*speed;y+=dy*speed;
        this.draggingStars.set(i,{x,y});
      }else if(this.draggingStars.has(i)){
        const {x:u,y:v}=this.starHome(i);
        if(hypot(x-u,y-v)<.4){
          this.draggingStars.delete(i);
          x=u;y=v;
        }else{
          x+=(u-x)*min(1,dt*15);y+=(v-y)*min(1,dt*15);
          this.draggingStars.set(i,{x,y});
        }
      }
      if(!a.touchesStar(x,y))continue;
      this.draggingStars.delete(i);
      this.hiddenStars.add(i);
      this.pickups.push({x,y,age:0});
      this.sound("star");
    }
  }

  private clearBoss(index:number){
    this.record.boss=true;
    this.record.doors.add(index);
    this.path.limit=this.end;
  }

  private guardGrove(dt:number){
    const a=this.actor;
    if(this.record.boss){
      this.rootSwat=undefined;
      return;
    }
    const swat=this.rootSwat;
    const previous=swat?.age??0;
    if(swat){
      swat.age+=dt;
      if(swat.age>=swatTiming.end)this.rootSwat=undefined;
    }
    if(this.event||a.trip)return;
    const over=a.x-this.route.stop;
    const above=this.route.doors[3][1]-rootClearance;
    // Clear the low roots first. Keep flying forward during the windup,
    // and keep the flight corridor open for the return knockback.
    this.path.limit=this.route.stop+(a.floor<0&&(a.y<=above||over>0)?rootReach:0);
    if(over>0&&!a.knockedDown&&a.y>above){
      // Diving early meets the top of the roots until the swat connects.
      a.y=above;
      a.vy=0;
    }
    if(!swat){
      if(over>0&&!a.knockedDown&&(over>=rootTrigger||a.y>=above)){
        this.rootSwat={age:0,x:a.x,y:a.y-21};
      }
      return;
    }
    if(previous<swatTiming.hit){
      // A player who turns back can duck out of the swing. The root
      // still follows through over the barricade and returns to rest.
      swat.x=max(this.route.stop,a.x);
      swat.y=min(above,a.y)-21;
      if(swat.age>=swatTiming.hit&&over>0&&a.floor<0){
        swat.impact=0;
        a.knockDown(this.route.doors[3][0]-TRAIL_DOOR_REACH+1);
        this.sound("gate");
      }
    }
  }

  step(dt:number) {
    this.time+=dt;
    // Story details run on the map clock. They pause with the map and
    // never keep the player from moving, jumping or opening another door.
    const clue=this.clue;
    if(clue){
      const before=clue.age;
      clue.age+=dt;
      if(clue.kind==="pipe")for(const tap of pipeTaps){
        if(before<tap&&clue.age>=tap)this.sound("knock");
      }
      if(clue.age>=(clue.kind==="gold"?2.6:1.6))this.clue=undefined;
    }
    // Hold the tip against Kirby for a couple of frames, then let both
    // accelerate out of contact. The impact burst runs at full speed.
    let motionDt=dt;
    const swat=this.rootSwat;
    if(swat?.impact!==undefined){
      swat.impact+=dt;
      if(this.actor.knockedDown)motionDt*=.07+.93*ease((swat.impact-swatTiming.compress)/.085);
    }
    this.gateKnock=max(0,this.gateKnock-dt);
    this.noticeLife=max(0,this.noticeLife-dt);
    for(const p of this.pickups)p.age+=dt;
    while(this.pickups.length&&this.pickups[0].age>=pickupDuration)this.pickups.shift();
    for(const p of this.sparks)p.age+=dt;
    if(this.sparks[0]?.age>.68)this.sparks=this.sparks.filter(p=>p.age<=.68);
    for(const p of this.skidDust)p.age+=dt;
    while(this.skidDust.length&&this.skidDust[0].age>=skidDustLife)this.skidDust.shift();
    const e=this.event;
    if(e){
      this.wetSteps.marks.length=0;
      e.age+=dt;
      if(e.kind==="ladder")this.playLadder(e.age,dt);
      if(e.kind==="rift"){
        // A door shortcut after the clear can skip the camera sequence
        // without losing the unlock. The reveal only plays once.
        if(e.age>=rift.clear)this.record.doors.add(e.index);
        if(e.age>=rift.open&&e.age-dt<rift.open)this.sound("open");
      }
      if(e.kind==="change" && e.age>=e.duration*.5 && e.to){
        const end=e.fromEnd;
        const walking=[...this.held].filter(a=>a==="left"||a==="right");
        this.load(e.to,end?3:-1,end);
        for(const direction of walking)this.held.add(direction);
        e.to=undefined;
        this.event=e;
      }
      const gateAt=this.route.id==="grove"?.59+(e.delay??0):this.route.id==="hill"?sluice.unlock:.38;
      if(e.kind==="boss"&&e.age>=gateAt&&e.age-dt<gateAt)this.sound("gate");
      if(e.kind==="boss"&&this.route.id==="hill"&&e.age>=sluice.open&&e.age-dt<sluice.open){
        // The player may use a door shortcut while the camera pans back.
        this.clearBoss(e.index);
        this.sound("open");
      }
      if(e.age>=e.duration){
        this.event=undefined;
        if(e.kind==="door"){
          if(this.campaign)this.campaign.play(this.route.id,e.index);
          else if(this.route.id==="drain"&&e.index===1&&!this.record.doors.has(1))this.pumpClear();
          else{
            this.record.doors.add(e.index);
            this.message("Visited  "+this.route.doors[e.index][2],1.1);
          }
        }else if(e.kind==="boss"){
          if(!this.record.boss)this.clearBoss(e.index);
          this.sound("finish");
          this.message(this.route.id==="hill"?"Sewer open!":this.route.id==="grove"?"Roots cleared!":"The Void cleared!",2);
        }
      }
    }else{
      const {x,floor,trip}=this.actor;
      this.actor.step(motionDt,this.held);
      // Leave each puff where the feet scraped the path, even after a jump.
      if(this.actor.skidding&&!this.reduced&&(this.skidDust.at(-1)?.age??1)>=.055){
        const {x,y,vx}=this.actor;
        this.skidDust.push({x:x+11,y,age:0,strength:clamp(-vx/120)});
      }
      if((this.route.id==="hill"||this.route.id==="drain") &&
          this.wetSteps.step(this.actor,trip?this.actor.x:x,floor<0&&!trip,dt,this.route.id)){
        this.sound("wet");
      }
      if(this.target>=0&&!this.actor.trip) {
        const i=this.target;
        this.target=-1;
        this.enter(i);
      }
      this.collect(dt);
      if(this.route.id==="grove" && this.record.boss && this.actor.x>this.route.exit && this.held.has("right")) {
        this.push+=dt;
        if(this.push>.11)this.change("hill");
      } else this.push=0;
    }
    if(this.route.id==="grove"){
      this.guardGrove(motionDt);
      if(this.orchard.step(this.actor,dt,!this.event))this.sound("apple");
    }
    if(this.route.id==="hill"&&!this.reduced)this.breeze.step(this.actor,dt,!this.event&&this.actor.inhaling);
    this.camera.follow(this,dt);
    if(this.route.id==="grove"&&!this.record.boss){
      const {x,w,y,h}=this.camera;
      if(this.rootAge>0||this.rootSwat||this.event?.kind==="boss"||(x+w>=groveEdge-25&&y+h>=226)){
        this.rootAge=min(rootTime,this.rootAge+dt);
      }
    }
  }
}
