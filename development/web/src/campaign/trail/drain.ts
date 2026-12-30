import { plane, sceneryLayer } from "./depth";
import { lanterns, seeps, waterwheel } from "./routes";
import { box, oval, label, type Ctx, type Images } from "./sprites";
import { pipeTaps, type Tour } from "./tour";

const {round,floor,min,max,abs,sin,cos}=Math;

// Backfill the viewport beyond the native tunnel art on tall screens.
export function drainHorizon(c:Ctx,a:Images,scene:Tour){
  const view=scene.camera;
  for(const [sheet,rate] of [[a.vault,.73],[a.gallery,.82],[a.service,.92]] as const){
    const at=plane(view,rate,rate,(1-rate)*view.w/2,248);
    sceneryLayer(c,view,sheet,at.x,at.y,214);
  }
}

const day=["#10151a","#182923","#263e2b","#3b522d","#50682e","#71883d","#9cae59","#c6cf7e"];
const night=["#060914","#0b151e","#112124","#1b342c","#274638","#39604b","#628664","#94ae88"];

// The three sleeves stay nested at the far end of the walk until the pump clears.
function ladder(c:Ctx,scene:Tour){
  const event=scene.event;
  const age=event?.kind==="ladder"?event.age:undefined;
  const travel=age===undefined?Number(scene.record.doors.has(1)):min(1,max(0,(age-.16)/.47))**2;
  for(let j=2;j>=0;j--){
    const y=206+round(47*travel*j),r=9+j*2;
    for(let i=0;i<5;i++){
      box(c,574-r,y+6+i*10,2*r+1,4,"#211723");
      box(c,574-r,y+7+i*10,2*r+1,2,"#966039");
    }
    for(const side of [-1,1]){
      const x=574+r*side;
      box(c,x-2,y,5,51,"#291b21");
      box(c,x-1,y+1,3,49,"#845035");
      box(c,x-1,y+2,1,46,"#d59551");
      box(c,x-3,y+44-4*j,7,5,"#18242d");
      box(c,x-2,y+45-4*j,5,1,"#b58c53");
    }
  }
  box(c,559,201,38,7,"#101620");box(c,560,202,36,3,"#637160");
  for(const x of [562,586])oval(c,x,204,3,3,"#b57c45");
  if(age!==undefined&&age>.78&&age<1.53){
    const x=round(scene.actor.x),y=round(scene.actor.y)-48;
    oval(c,x,y,17,15,"#210e2e");oval(c,x,y,15,13,"#fff3cf");
    for(let i=0;i<7;i++)box(c,x-4+round(i/2),y+11+i,8-i,1,"#fff3cf");
    c.save();c.translate(x,y);c.scale(2,2);label(c,"?",0,-4,"#3b2341");c.restore();
  }
}

function seep(c:Ctx,p:typeof seeps[number],t:number,ink:string[]){
  const {x,y,top,r}=p;
  const age=t===0?.6:(t+x*.31)%(2.2+x%5*.35);
  // A damp film fills the worn joint in the tread. The two ends taper
  // across the stone and the ring never extends past the wet patch.
  for(let i=-r;i<=r;i++){
    const d=round(2*(1-(i/r)**2)+.31*sin(i*.7));
    box(c,x+i,y,1,d+1,ink[2]);
    if(d>0)box(c,x+i,y,1,d,ink[3]);
    if(d>1&&cos(i*.69)>.2)box(c,x+i,y,1,1,ink[5]);
  }
  const travel=Math.sqrt((y-top)/330);
  if(age<.88){
    const size=floor(age*4);
    box(c,x-1,top-1,2,1+size,ink[4]);
    box(c,x,top+size-1,1,1,ink[6]);
  }else if(age<.88+travel){
    const v=top+2+(y-top-3)*((age-.88)/travel)**2;
    box(c,x,v-2,1,3,ink[4]);
    box(c,x,v,1,1,ink[6]);
  }else{
    const f=(age-.88-travel)*2.2;
    if(f<1)for(const side of [-1,1]){
      box(c,x+side*f*(r-2)-1,y+1,3,1,ink[f<.65?5:4]);
      if(f<.5)box(c,x+side*9*f,y-52*f*(.5-f),1,1,ink[6]);
    }
  }
}

// The copper pipe over the landing answers one beat at a time. Leave
// three short marks in place so the rhythm is readable with audio off.
function pipeReply(c:Ctx,age:number,reduced:boolean){
  for(const [i,tap] of pipeTaps.entries()){
    if(age<tap)break;
    const x=661+(i-1)*7;
    const burst=reduced?0:max(0,1-(age-tap)/.27);
    const y=145+abs(i-1)*2-round(4*burst);
    for(let j=0;j<7;j++){
      const u=x+(i-1)*round(j*.43);
      box(c,u-1,y-j,3,1,"#cf7626");
      box(c,u,y-j,1,1,"#fff3a2");
    }
    if(burst>0){
      c.globalAlpha=burst;
      oval(c,x,155,11,5,"#ffb53455");
      box(c,x-5,154,11,2,"#ffe092");
      c.globalAlpha=1;
    }
  }
}

export function drainLandscape(c:Ctx,a:Images,scene:Tour,t:number){
  const view=scene.camera;
  const nearby=(x:number,r:number)=>x+r>=view.x&&x-r<=view.x+view.w;
  const ink=scene.night?night:day;
  // Composite the backing, fixtures, moving water and front stonework
  // in native pixels before applying a single camera transform.
  c.drawImage(a.conduits,0,-190);
  if(nearby(waterwheel.x,84)){
    const pose=floor(t*waterwheel.fps)%waterwheel.frames;
    c.drawImage(a.turbine,pose%8*160,floor(pose/8)*160,160,160,waterwheel.x-80,waterwheel.y-80,160,160);
  }
  c.drawImage(a.drain,0,-190);
  if(scene.clue?.kind==="pipe")pipeReply(c,scene.clue.age,scene.reduced);
  if(nearby(574,38))ladder(c,scene);
  for(const [x,y,bottom,w] of [[120,284,378,61],[1040,249,378,10],[1134,249,378,10],[712,242,251,10]]){
    if(!nearby(x,w+15))continue;
    for(let j=0;j<w;j+=5){
      const phase=(t*83+j*7)%(bottom-y);
      box(c,x+j,y+floor(phase),1,3,scene.night?"#476573":"#77a88d");
    }
  }
  for(let x=0;x<1696;x+=23){
    if(!nearby(x,23))continue;
    const age=(t*.4+x*.213)%1;
    box(c,x+round(sin(t+x)*4),384+x%39,round(3+8*sin(age*Math.PI)),1,scene.night?"#183247":"#316457");
  }
  for(const p of seeps)if(nearby(p.x,p.r+2))seep(c,p,t,ink);
  for(const [x,y] of lanterns){
    if(!nearby(x,34))continue;
    c.globalAlpha=.32+.04*sin(t*5+x)+.03*cos(t*9);
    for(let r=3;r<=22;r+=3)oval(c,x,y,r,r,"#ffad4120");
    c.globalAlpha=1;
  }
}
