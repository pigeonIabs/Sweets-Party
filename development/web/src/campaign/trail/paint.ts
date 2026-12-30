import { Tour, clamp, ease, skidDustLife, swatTiming } from "./tour";
import { isBoss, isPassage, rift, runoff, sluice } from "./routes";
import { unlockShot } from "./camera";
import { textWidth } from "./type";
import { arrow, box, label, moonlit, oval, plaque, player, smallStar, sparkle, type Images, type Ctx } from "./sprites";
import { guardians, portal } from "./guardians";
import { splashes } from "./runoff";
import { coin, pickup } from "./coins";
import { fruit, horizon, landscape } from "./scenery";
import { foreground, movingLayer } from "./depth";

const {round, min, max, abs, floor, sin, cos, PI}=Math;
const border="#351c48",ink="#fffae1",gold="#ffdb46";
function doors(c:Ctx,a:Images,scene:Tour,t:number){
  const {route,record,event,camera}=scene;
  const row=route.id==="void"?3:route.id==="grove"&&scene.night?4:route.world-1;
  for(const [i,[x,y]] of route.doors.entries()){
    if(x<camera.x-50||x>camera.x+camera.w+50)continue;
    if(isPassage(route,i)&&route.id!=="hill"&&y-61>camera.y+camera.h&&abs(scene.actor.x-x)<96){
      arrow(c,x,camera.y+camera.h-22+round(2*sin(t*3)),"down");
    }
    if(isPassage(route,i)){
      if(route.id!=="hill"){
        const unlock=event?.kind==="rift"?ease((event.age-rift.unlock)/(rift.part-rift.unlock)):0;
        portal(c,x,y-(route.id==="void"?28:43),t,route.id==="void",scene.riftOpen,unlock,scene.reduced);
      }
      else if(record.boss&&!event)arrow(c,x,y-46+round(2*sin(t*4)),"up");
      continue;
    }
    const boss=isBoss(route,i);
    const entering=event?.index===i&&event.kind!=="change"&&event.kind!=="ladder";
    const state=entering&&event.age<.58?1:record.doors.has(i)||entering?2:0;
    const column=(boss?3:0)+state;
    oval(c,x,y,24,2,"#6c25466a");
    c.drawImage(a.gates,column*80,row*80,80,80,x-40,y-78,80,80);
    if(!boss)label(c,String(i+1),x,y-49,"#fffad2");
    // From the low road a short viewport can hide the upper door's
    // number behind the ribbon. Mark the climb below the catwalk.
    if(route.id==="drain"&&i===2&&scene.actor.y>y+50&&abs(scene.actor.x-x)<100&&y-49<camera.y+32){
      arrow(c,x,y+30+round(2*sin(t*4)),"up");
    }
    if(scene.near===i&&!event&&!scene.campaign?.lock(route.id,i)&&(scene.campaign||!(boss&&record.boss&&route.id!=="void"))){
      const v=y-(boss?76:65)+round(sin(t*5)*2);
      if(v>=camera.y+36)arrow(c,x,v,"up","#ff8190");
      else arrow(c,x+36,v+19,"up","#ff8190");
    }else if(!state){
      for(let k=0;k<3;k++) {
        const h=sin(t*2.3+3.3*k);
        if(h>.62)sparkle(c,x+[-17,22,14][k],y-[32,21,40][k],(h-.62)*8);
      }
    }
  }
}
// The burst stays at the point of contact as Kirby flies away.
function swatBurst(c:Ctx,x:number,y:number,age:number){
  const t=clamp(age/.15);
  for(let i=0;i<8&&t<1;i++){
    const angle=i*PI/4+.23;
    const end=(i%2?19:25)+10*t;
    const start=6+(end-6)*t;
    for(const edge of [1,0]){
      for(let r=start;r<end;r++){
        const u=x+cos(angle)*r,v=y+sin(angle)*r;
        const size=round(2*(1-r/end))+edge;
        box(c,u-size,v-size,2*size+1,2*size+1,edge?gold:ink);
      }
    }
  }
  if(age<swatTiming.compress)return;
  const p=clamp((age-swatTiming.compress)/.32);
  for(const side of [-1,1]){
    const u=x+side*(15+24*p),v=y-12-(side<0?16:8)*4*p*(1-p)+17*p;
    if(p<.59)smallStar(c,round(u),round(v));
    else sparkle(c,u,v,11*(1-p),gold);
  }
}

function effects(c:Ctx,a:Images,scene:Tour){
  const {actor}=scene;
  const {x,y}=actor;
  const ground=actor.groundBelow(),depth=ground-y;
  oval(c,x,ground,10*clamp(1-depth/113,.33,1),2,"#31153469");
  if(actor.effect){
    const {first,x,y,age}=actor.effect;
    player(c,a.kirby,first+min(3,floor(age*20)),x,y);
  }

  // Roll a few bright clumps off the trailing foot. The last, slower
  // scrapes lift less dust and stay closer to the grass.
  for(const p of scene.skidDust){
    const t=p.age/skidDustLife;
    const u=p.x+(7+11*p.strength)*t,v=p.y-2-(5+9*p.strength)*t;
    const r=round((3+3*p.strength)*(1-t)*(.6+.6*ease(t/.24)));
    if(r){
      oval(c,u,v,r+1,r,"#a45057");
      oval(c,u,v-1,r,r-1,"#ffcf9b");
      oval(c,u-1,v-2,r-1,max(0,r-2),"#fffce4");
    }
    // A few grains skip along the ground and disappear before the puff.
    if(t<.72){
      box(c,u+4+8*t,p.y-2-5*sin(t*PI/.72),2,2,ink);
      box(c,u+2,p.y-1,round(6*(1-t)),1,"#ffe48a");
    }
  }
  const swat=scene.rootSwat;
  if(!scene.reduced&&swat?.impact!==undefined&&swat.impact<.36){
    swatBurst(c,swat.x,swat.y,swat.impact);
  }
  for(const spark of scene.sparks) {
    for(let i=0;i<spark.n;i++){
      const theta=i/spark.n*2*PI+spark.age*.9;
      const r=42*ease(spark.age*3);
      sparkle(c,spark.x+cos(theta)*r,spark.y+sin(theta)*r-spark.age*21,3*(1-spark.age/.68),i%2?gold:"#ffadd7");
    }
  }
}

export function prompt(scene:Tour) {
  const {near,route,record,event,actor}=scene;
  if(event?.kind==="boss"){
    if(route.id==="hill"&&event.age>sluice.panStart){
      if(event.age<sluice.panEnd||event.age>sluice.return)return "";
      return event.age<sluice.open?"Moonflow Sewers":"Sewer open!";
    }
    if(route.id==="grove"&&scene.reveal>0)return "The roots are retreating!";
    return route.doors[event.index][2];
  }
  if(event)return "";
  if(scene.noticeLife>0)return scene.notice;
  if(near>=0){
    const lock=scene.campaign?.lock(route.id,near);
    if(lock)return lock;
    if(isBoss(route,near)) {
      if(record.boss&&scene.campaign)return "Replay "+route.doors[near][2];
      if(record.boss)return route.id==="grove"?"Walk to World 2":route.id==="hill"?"Walk to the cliff":"Back to World 1";
      return route.id==="grove"?"Whispy Woods":route.id==="hill"?"King Dedede":"Magolor";
    }
    if(near===4&&scene.gateLocked)return "Sewer locked";
    if(near===3&&scene.portalLocked)return "Clear Door 3 first";
    if(isPassage(route,near))return "Enter "+route.doors[near][2];
    return route.doors[near][2];
  }
  if(record.boss&&route.id==="grove"&&actor.x>1630)return "World 2";
  if(record.boss&&route.id==="hill"&&actor.x>1542){
    if(actor.y<sluice.roof)return actor.x<sluice.drop?"Walk to the cliff":"Moonflow Sewers";
    if(actor.x>sluice.x+46)return "Moonflow Sewers";
  }
  return "";
}

// The medallion shows the light you can switch to.
function lightSwitch(c:Ctx,x:number,night:boolean){
  oval(c,x,19,11,11,border);
  oval(c,x,18,10,10,"#bb5e49");
  oval(c,x,17,10,10,"#ffdf69");
  oval(c,x,17,9,9,night?"#62c8ff":"#4a397d");
  if(night){
    for(let i=0;i<8;i++){
      const dx=round(6*cos(i*PI/4)),dy=round(6*sin(i*PI/4));
      box(c,x+dx-1,16+dy,2,2,"#fff699");
    }
    oval(c,x,17,4,4,"#ef752e");oval(c,x,16,3,3,"#ffdf45");
    box(c,x-2,14,3,1,"#ffffd1");
  }else{
    oval(c,x-1,17,5,6,"#ffb34d");
    oval(c,x-1,16,5,5,"#fff49c");
    oval(c,x+2,14,5,5,"#4a397d");
    box(c,x+5,13,1,5,"#fffddd");box(c,x+4,15,3,1,"#fffddd");
    box(c,x+3,11,1,1,"#fffddd");
  }
}

export function worldBadge(c:Ctx,scene:Tour,width=0){
  const {route}=scene;
  const compact=width>0&&width<270;
  // A sewn pennant and an enamel world medallion. Keep the middle clear.

  const medal=compact?13:17, titleLeft=medal+15;
  const titleWidth=textWidth(route.name);
  const tip=titleLeft+titleWidth+(compact?10:12);
  const bg=["#127353","#2765a4","#1b4147","#153244"][route.id==="void"?3:route.world-1];
  if(!width){
    c.canvas.width=tip-4;
    c.canvas.height=25;
    c.setTransform(1,0,0,1,-5,-6);
  }
  for(let i=0;i<18;i++){
    const end=tip-round((9-abs(8-i))*(compact?.33:.56));
    box(c,20,i+10,end-20,2,border);
    if(i>0&&i<17)box(c,20,i+10,end-22,1,i===1||i===15?"#ffdf86":i===16?"#bb5842":bg);
  }
  label(c,route.name,titleLeft+floor(titleWidth/2),15,ink);
  oval(c,medal,19,11,11,border);oval(c,medal,18,10,10,border);oval(c,medal,18,9,9,"#dc6633");oval(c,medal,17,9,8,gold);
  oval(c,medal,17,7,7,"#fff288");box(c,medal-6,12,3,2,ink);box(c,medal-7,14,2,2,ink);
  label(c,String(route.world),medal,14,border);
}

function hud(c:Ctx,scene:Tour,touch:boolean,hints:boolean,previous:string) {
  const {route,camera:{w,h},record}=scene;
  // A nearby playable door has a live goal and action in the campaign.
  const hidden=!!scene.campaign&&!touch&&!scene.event&&scene.near>=0&&!isPassage(route,scene.near);
  const text=hidden?"":prompt(scene);
  // Wide phones overlay two thumb pads at the bottom. Move the label
  // below the ribbon whenever that strip would cover the player.
  const showingGate=route.id==="hill"&&scene.event?.kind==="boss";
  const upper=touch&&(showingGate||scene.actor.y-scene.camera.y>h-61);
  const bottom=upper?52:h-(touch?38:10);
  const onward=!!text&&record.boss&&(!scene.campaign||scene.near<0)&&route.id!=="void"&&scene.actor.x>route.doors[3][0]-40&&scene.near!==4;
  const back=onward&&route.id==="hill"&&scene.actor.y>=sluice.roof;
  const direction=onward?(route.id==="grove"||scene.actor.x<sluice.drop||back?"right":"down"):"up";
  const hasAction=!!text&&(onward||scene.near>=0)&&!scene.campaign?.lock(route.id,scene.near)&&!scene.event&&scene.noticeLife<=0&&
    !(scene.near===4&&scene.gateLocked)&&!(scene.near===3&&scene.portalLocked);
  // Keep the lip and the splash pool visible even on a shallow window.
  const overDrain=route.id==="hill"&&scene.camera.y+bottom>sluice.y&&
    scene.camera.y+bottom-17<sluice.y+runoff.fall+5;
  const safeRight=overDrain?w-(route.length-runoff.outlet)-17:w;
  // Keep the previous overlay while every visible input is unchanged.
  // Event fades and shutters also write to this canvas, so never reuse them.
  const key=scene.event?"":[route.id,w,h,!!scene.campaign,scene.night,touch,hints,hidden,
    bottom,safeRight,hasAction,direction,back,text].join("|");
  if(key && key===previous)return key;
  c.clearRect(0,0,w,h);
  if(!scene.campaign){
    // Give the gate sequence its full frame. Keep the controls in place.
    const shot=unlockShot(scene);
    const age=scene.event?.age??0;
    const fade=shot?ease((age-.1)/.28)*(1-ease((age-shot.end+.38)/.3)):0;
    c.globalAlpha=1-fade;
    worldBadge(c,scene,w);
    c.globalAlpha=1;
    lightSwitch(c,w-46,scene.night);
    oval(c,w-18,19,11,11,border);oval(c,w-18,18,10,10,border);oval(c,w-18,18,9,9,"#bd4f45");
    oval(c,w-18,17,9,8,"#ffdd71");oval(c,w-18,16,8,7,"#fff7c3");
    for(let i=0;i<3;i++)box(c,w-23,13+i*3,11,2,border);
  }
  if(hidden)return key;
  if(text){
    const size=textWidth(text)+(hasAction?26:15);
    const x=upper?8:round(max(8,min((w-size)/2,safeRight-size)));
    plaque(c,x,bottom-17,size,18,"#332149");
    if(hasAction){
      c.save();c.translate(x+10,bottom-8);if(back)c.scale(-1,1);
      arrow(c,0,0,direction);c.restore();
    }
    label(c,text,x+floor(size/2)+(hasAction?6:0),bottom-11,scene.event?gold:ink);
  } else if(hints&&!touch&&!scene.event){
    const pieces=[["Move",2],[w<275?"Float":"Hold to float",1],["Door",0]] as const;
    const select=w>=330;
    const gap=9;
    // Include the arrow pairs, space bar, up arrow and optional world selector.
    const width=28+36+14+pieces.reduce((sum,[s])=>sum+3+textWidth(s,false)+gap,0)
      +(select?41+textWidth("Worlds",false):-gap);
    let left=floor((w-width)/2);
    for(const [v,n] of pieces){
      if(n===2) {
        for(const d of [-1,1]) {
          c.save();c.translate(left+6,bottom-6);c.scale(d,1);arrow(c,0,0,"right");c.restore();
          left+=14;
        }
      }else if(n===1){
        plaque(c,left-1,bottom-13,35,14,"#fff1ac");
        label(c,"Space",left+16,bottom-10,border,"",false);
        left+=36;
      }else{
        arrow(c,left+6,bottom-6,"up");left+=14;
      }
      label(c,v,left+3+floor(textWidth(v,false)/2),bottom-10,ink,border,false);
      left+=3+textWidth(v,false)+gap;
    }
    if(select){
      plaque(c,left,bottom-13,37,14,"#fff1ac");
      label(c,"1 2 3",left+18,bottom-10,border,"",false);
      label(c,"Worlds",left+58,bottom-10,ink,border,false);
    }
  }
  return key;
}
const shutterPhase=(e:NonNullable<Tour["event"]>)=>clamp(abs(2*e.age/e.duration-1)*1.3-.17);
function shutter(c:Ctx,scene:Tour){
  const {event,camera:{w,h}}=scene;
  const shot=scene.reduced&&unlockShot(scene);
  if(shot&&event){
    // Mask the cuts to the sluice and back when panning is disabled.
    const distance=min(abs(event.age-shot.cutIn),abs(event.age-shot.cutOut));
    if(distance<.27){
      c.globalAlpha=1-ease((distance-.04)/.23);
      box(c,0,0,w,h,"#221635");c.globalAlpha=1;
    }
  }
  if(event?.kind!=="change")return;
  const phase=shutterPhase(event);
  const r=round(Math.hypot(w,h)*1.05*ease(phase));
  c.save();
  c.fillStyle="#221635";
  c.beginPath();c.rect(0,0,w,h);
  for(let i=0;i<10;i++){
    const k=i*PI/5-PI/2,u=i%2?r*.53:r;
    const x=round(w/2+u*cos(k)),y=round(h/2+u*sin(k));
    if(i===0)c.moveTo(x,y);else c.lineTo(x,y);
  }
  c.closePath();c.fill("evenodd");
  if(r>2){c.strokeStyle="#ffce64";c.lineWidth=3;c.stroke()}
  c.restore();
}

type AppleHint=ReturnType<Tour["appleHint"]>;
function world(c:Ctx,a:Images,scene:Tour,t:number,hint:AppleHint){
  const {x,w}=scene.camera;
  landscape(c,a,scene,t);
  guardians(c,a,scene,t);
  doors(c,a,scene,t);
  // A falling apple and the heart follow the player in front of the door.
  fruit(c,a,scene,t);
  if(hint){
    const left=hint.x+14,top=hint.y-7,width=textWidth(hint.text,false)+10;
    plaque(c,left,top,width,14,border);
    for(let i=0;i<4;i++)box(c,left-3+i,hint.y-i,1,1+i*2,border);
    label(c,hint.text,left+floor(width/2),top+4,ink,"",false);
  }
  for(let i=0;i<scene.route.stars.length;i++){
    if(scene.hiddenStars.has(i))continue;
    const pos=scene.starPosition(i);
    if(pos.x<x-10||pos.x>x+w+10)continue;
    coin(c,a.coins,pos.x,pos.y,t,scene.reduced);
  }
  effects(c,a,scene);
}

function finishScenery(out:Ctx,layer:Ctx,a:Images,scene:Tour){
  const lip=scene.route.id==="void"?undefined:a[`${scene.route.id}Lip`];
  foreground(out,layer,scene.camera,a.foreground,scene.route,scene.night,lip);
  // Low-intensity sky light ties procedural details (including the
  // sails, roots and sparks) into the same scene. UI ink stays clear.
  if(scene.night){
    out.fillStyle="#21256c0b";
    out.fillRect(0,0,out.canvas.width,out.canvas.height);
  }
}

// A still view of the trail behind the cards, without actors, doors or HUD.
export function paintDraft(out:Ctx,a:Images,scene:Tour){
  const {w,h}=scene.camera;
  out.canvas.width=w;
  out.canvas.height=h;
  const layer=document.createElement("canvas").getContext("2d")!;
  layer.canvas.width=w+2;
  layer.canvas.height=h+2;
  layer.imageSmoothingEnabled=false;
  horizon(out,layer,a,scene,0);
  movingLayer(out,layer,scene.camera,scene.camera,()=>landscape(layer,a,scene,0));
  finishScenery(out,layer,a,scene);
}

// Draw the artwork at its own resolution, but move the finished picture
// in single display pixels. One shared offset locks the bark, leaves,
// platforms and doors together even at a fractional browser zoom.
export function painter(out:Ctx) {
  const layer=document.createElement("canvas").getContext("2d")!;
  const overlay=document.createElement("canvas").getContext("2d")!;
  let night:Images|undefined, previousHUD="";
  return (images:Images,scene:Tour,touch:boolean,hints:boolean,displayScale=1,hint?:AppleHint)=>{
    const a=scene.night?(night??=moonlit(images)):images;
    const {camera:{x,y,w,h},actor,event}=scene;
    // The closed star covers every pixel. Simulation continues in Tour.step.
    if(event?.kind==="change" && shutterPhase(event)===0){
      box(out,0,0,out.canvas.width,out.canvas.height,"#221635");
      return;
    }
    const t=scene.reduced?0:scene.time;
    const sx=out.canvas.width/w,sy=out.canvas.height/h;
    if(overlay.canvas.width!==w||overlay.canvas.height!==h){
      previousHUD="";
      overlay.canvas.width=w;overlay.canvas.height=h;
      layer.canvas.width=w+2;layer.canvas.height=h+2;
      layer.imageSmoothingEnabled=overlay.imageSmoothingEnabled=false;
    }
    horizon(out,layer,a,scene,t);
    movingLayer(out,layer,scene.camera,scene.camera,()=>world(layer,a,scene,t,hint));

    const going=event&&event.kind!=="change"&&event.kind!=="ladder"&&event.age<.42;
    const blink=actor.resting&&t%3.7<.17;
    const pose=event?.kind==="ladder"&&event.age>=1.55?24+floor(event.age*10)%8:going?48+min(7,floor(event.age*20)):event?.kind==="boss"?0:blink?[1,2,1][floor(t%3.7*17)]??0:actor.pose;
    out.save();
    // Keep stationary soles on the same pixel boundaries as the ground.
    const px=actor.vx?round((actor.x-x)*sx):round(actor.x*sx)-round(x*sx);
    const py=actor.floor<0?round((actor.y-y)*sy):round(actor.y*sy)-round(y*sy);
    out.setTransform(sx,0,0,sy,px,py);
    const impact=scene.rootSwat?.impact;
    if(actor.knockedDown&&!scene.reduced&&impact!==undefined){
      // Compress under the tip, then lead with the back of the head.
      // Unwind by ground clearance so even a low swat lands feet first.
      const launch=ease((impact-swatTiming.compress)/.065);
      const lean=launch*ease((actor.groundBelow()-actor.y)/62);
      out.translate(0,-11-3*(1-launch));
      out.rotate(-lean*(1.2-.58*ease((impact-.12)/.16)));
      out.scale(1+.3*(1-launch),.7+.3*launch);
      player(out,a.kirby,launch<.35?2:pose,0,11,actor.face);
    }else{
      // Stay low on the grass with feet out as the skid loses speed.
      if(actor.skidding&&pose===18&&!scene.reduced){
        const skid=clamp(-actor.vx/130);
        out.transform(1+.12*skid,0,.18*skid,.87-.16*skid,0,0);
      }
      player(out,a.kirby,pose,0,0,actor.face);
    }
    out.restore();

    if(scene.wetSteps.marks.length&&!scene.reduced&&!event){
      movingLayer(out,layer,scene.camera,scene.camera,()=>splashes(layer,scene.wetSteps,scene.night,scene.route.id==="drain"));
    }
    if(scene.pickups.length){
      // Match the exact display-pixel offset of the resting coins.
      movingLayer(out,layer,scene.camera,scene.camera,()=>{
        for(const p of scene.pickups)pickup(layer,a.coins,p,scene.reduced,y);
      });
    }
    finishScenery(out,layer,a,scene);
    previousHUD=hud(overlay,scene,touch,hints,previousHUD);
    if(scene.campaign){
      // Hints and notices have a screen-size limit independent of the art.
      const scale=min(sx,sy,2.5*displayScale);
      const width=round(w*scale),height=round(h*scale);
      const upper=touch&&((scene.route.id==="hill"&&event?.kind==="boss")||scene.actor.y-y>h-61);
      out.drawImage(overlay.canvas,round((out.canvas.width-width)/2),upper?0:out.canvas.height-height,width,height);
      if(event?.kind!=="change"&&!(scene.reduced&&unlockShot(scene)))return;
      overlay.clearRect(0,0,w,h);
    }
    shutter(overlay,scene);
    out.drawImage(overlay.canvas,0,0,out.canvas.width,out.canvas.height);
  };
}
