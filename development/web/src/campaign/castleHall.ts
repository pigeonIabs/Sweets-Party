import type { Stand } from "./CrownSupports";
import room from "./castleRoom.json";

type Surface = CanvasRenderingContext2D;
type Box = Pick<Stand,"x"|"top"|"bottom"|"width">;
const {abs, min, max, round, sin, cos} = Math;

function rect(c:Surface,x:number,y:number,w:number,h:number,color:string) {
  if (w<=0 || h<=0) return;
  c.fillStyle=color;
  c.fillRect(round(x),round(y),round(x+w)-round(x),round(y+h)-round(y));
}

// The feet and the lights use the same 360-row camera in every layout.
// The painting continues above and below it, so a tall screen reveals
// real curtain folds and floor tiles. One sample covers the whole room.
export function hallView(c:Surface,img:HTMLImageElement,night:boolean,foot:number,zoom:number) {
  const {width:w,height:h}=c.canvas;
  const height=round(room.frameHeight*zoom);
  const top=round(foot-room.foot*zoom);
  const scale=height/room.frameHeight;
  const nw=img.naturalWidth, nh=img.naturalHeight;
  const width=nw*scale;
  rect(c,0,0,w,h,night?"#260f36":"#47102f");
  if(width && height) {
    // Only sample the visible horizontal/vertical slice of the 3744px panorama.
    const dx=(w-width)/2, dy=top-room.padding*scale;
    const vx0=max(0,dx), vx1=min(w,dx+width);
    const vy0=max(0,dy), vy1=min(h,dy+nh*scale);
    if(vx1>vx0 && vy1>vy0) {
      const sx=(vx0-dx)/scale, sw=(vx1-vx0)/scale;
      const sy=(vy0-dy)/scale, sh=(vy1-vy0)/scale;
      c.drawImage(img,sx,sy,sw,sh,vx0,vy0,vx1-vx0,vy1-vy0);
    }
  }
  return {top,height};
}

function contact(c:Surface,b:Box,depth:number) {
  const x=b.x-b.width/2;
  for(let i=3;i>=0;i--){
    const spread=1+i*depth*.28;
    rect(c,x-spread,b.top+depth*.35,b.width+2*spread,b.bottom-b.top+spread,"#140b253d");
  }
}

// The entire play area rests on one table. Its far and near edges
// follow the outside of the board group, including both rows on phones.
// Completed sweets and the draw pile have contact shadows on that same
// cloth. None of these marks are interactive or alter board placement.
function banquet(c:Surface,stands:Stand[],night:boolean) {
  const {width:w,height:h}=c.canvas;
  if(!stands.length)return;
  const timber=night?["#1d1027","#3d1a34","#62283c","#903f42","#ba6150","#efae68"]:
    ["#331329","#612637","#933c36","#b75a39","#dc8552","#ffcb7a"];
  const damask=night?["#241029","#411233","#681939","#87213b","#a42f4a","#c94655"]:
    ["#3a172b","#681732","#96203b","#b82a40","#da3e45","#ef6251"];
  const gold=night?["#682539","#ad5447","#df8b4e","#ffda86"]:["#94322a","#d46634","#ffae40","#ffeb99"];
  const unit=max(.68,min(1.35,w/870));
  const left=min(...stands.map(s=>s.x-s.width/2));
  const right=max(...stands.map(s=>s.x+s.width/2));
  const start=min(...stands.map(s=>s.top));
  const end=max(...stands.map(s=>s.bottom));
  const radius=max((right-left)/2+.02*w, w*.39);
  const center=(left+right)/2;
  const top=round(start-2*unit);
  const pile=max(end,...stands.map(s=>s.shelf?.bottom??0));
  const edge=round(max(end+5*unit,min(h-21*unit,max(pile+6*unit,end+31*unit))));
  const near=radius+min(24*unit,radius*.15);
  const lip=max(12,round(17*unit));
  // Oak rail behind the cloth, catching the light from the side windows.
  const rail=(y:number,r:number,inks:string[])=>{
    for(const [i,tone] of inks.entries())rect(c,center-r,y+i*unit,2*r,unit,tone);
  };
  rail(top-5*unit,radius,[timber[0],timber[4],timber[5],timber[3],timber[2],timber[1]]);
  for(let y=top;y<=edge;y++) {
    const t=(y-top)/(edge-top);
    const r=radius+(near-radius)*t;
    rect(c,center-r,y,2*r,1,timber[1]);
    rect(c,center-r+unit,y,2*r-unit*2,1,timber[3]);
    rect(c,center-r+3*unit,y,2*r-unit*6,1,damask[y<top+2*unit?5:3]);
    for(const dir of [-1,1]){
      const u=center+(r-7*unit)*dir;
      rect(c,u,y,2*unit,1,gold[2]);
      rect(c,u-3*unit*dir,y,unit,1,gold[0]);
    }
  }
  const shade=c.createLinearGradient(0,top,0,edge);
  c.save();
  c.beginPath();
  c.moveTo(center-radius+9*unit,top+2);
  c.lineTo(center+radius-9*unit,top+2);
  c.lineTo(center+near-9*unit,edge);
  c.lineTo(center-near+9*unit,edge);
  c.clip();
  shade.addColorStop(0,"#250d3044");
  shade.addColorStop(.55,"#1a0e3409");
  shade.addColorStop(1,"#1a0e344a");
  c.fillStyle=shade;
  c.fillRect(0,top,w,edge-top);
  c.restore();
  // Pleated apron, scalloped braid, narrow gold selvedge.
  const hem=min(h-8,edge+lip+round(10*unit));
  const underside=c.createLinearGradient(0,hem,0,hem+max(1,h-hem));
  underside.addColorStop(0,"#160d21ee");
  underside.addColorStop(1,"#190c26ab");
  c.fillStyle=underside;
  c.fillRect(0,hem,w,h-hem);
  const fold=max(1,round(59*unit));
  for(let u=max(0,round(center-near));u<=min(w-1,center+near);u++){
    const theta=(u-center)*Math.PI*2/fold;
    const fall=round(3*unit*(1+cos(theta)));
    const tone=round(2.5+sin(theta)*.74+cos(2*theta)*.6+sin(5*theta)*.34);
    const bottom=hem+fall;
    rect(c,u,edge,1,bottom-edge,damask[tone]);
    rect(c,u,bottom-7*unit,1,2*unit,gold[1]);
    rect(c,u,bottom-6*unit,1,unit,gold[3]);
    rect(c,u,bottom-2*unit,1,2*unit,gold[2]);
    rect(c,u,bottom,1,2*unit,timber[0]);
  }
  rail(edge-1,near,[damask[5],damask[4],damask[1],gold[3],gold[2],gold[0],damask[1]]);
  for(let x=center;x<center+near;x+=fold)for(const dir of [-1,1]){
    if(dir<0&&x===center)continue;
    const u=center+(x-center)*dir;
    for(let i=-4;i<=4;i++) {
      const r=4-abs(i);
      rect(c,u-r,edge+round(12*unit)+i,2*r+1,1,gold[i<0?2:1]);
      if(r>1)rect(c,u-r+1,edge+round(12*unit)+i,2*r-1,1,damask[2]);
    }
  }
  for (const s of stands) {
    contact(c,s,6*unit);
    if(s.shelf?.width&&!s.cart)contact(c,s.shelf,2*unit);
  }
}

export function castleHall(c:Surface,img:HTMLImageElement,night:boolean,actor:Box,stands:Stand[]) {
  const {width:w,height:h}=c.canvas;
  const height=actor.bottom-actor.top;
  const foot=actor.top+.84*height;
  const zoom=min(height/230,foot/255);
  const frame=hallView(c,img,night,foot,zoom);
  // Keep the open bays bright and guide the eye towards the court.
  const shade=c.createLinearGradient(0,0,w,0);
  const tint=night?"#160f40":"#482050";
  for(const [pos,day,dusk] of [[0,"75","85"],[.14,"37","4e"],[.3,"35","4e"],[.42,"38","43"],[.5,"2c","30"]] as const){
    const color=tint+(night?dusk:day);
    shade.addColorStop(pos,color);
    if(pos<.5)shade.addColorStop(1-pos,color);
  }
  c.fillStyle=shade;
  c.fillRect(0,0,w,h);
  const top=c.createLinearGradient(0,0,0,max(1,actor.top+height*.13));
  top.addColorStop(0,"#160e34d3");
  top.addColorStop(.55,"#20103978");
  top.addColorStop(1,"#20103900");
  c.fillStyle=top;
  c.fillRect(0,0,w,actor.top+height*.13);
  banquet(c,stands,night);
  return frame;
}
