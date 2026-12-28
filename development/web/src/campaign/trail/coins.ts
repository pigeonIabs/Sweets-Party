import type { Ctx } from "./sprites";

export type Pickup = {x:number, y:number, age:number};
export const pickupDuration=.6;
const {round,min,max,sin,cos,PI}=Math;
const unit=(v:number)=>min(1,max(0,v));

// Both faces have the same cut. A half revolution takes 3/4 second.
// Picking up the star never changes its collision area during a turn.
export function coinFrame(halfTurns:number){
  return round(halfTurns*32)%32;
}
function tile(c:Ctx,sheet:CanvasImageSource,index:number,x:number,y:number,r:number){
  const w=r*2+1;
  c.drawImage(sheet,(index%8)*21,(index>>3)*21,21,21,round(x)-r,round(y)-r,w,w);
}
export function coin(c:Ctx,sheet:CanvasImageSource,x:number,y:number,time:number,reduced:boolean){
  tile(c,sheet,reduced?0:coinFrame(.5+time/.75),x,y,10);
}

// Rise to the apex, hang briefly, then dip as the last few pixels vanish.
// Height and size are independent so the star can spin at full size.
export function pickupPose(age:number){
  const rise=unit(age/.344);
  const fall=unit((age-.394)/.176);
  const size=1+.17*unit((age-.33)/.067)-1.17*unit((age-.464)/.105)**2;
  const turns=age<.29?.32+age*9.15:2.9735+(age-.29)*3.75;
  return {lift:1-(1-rise)**2-.158*fall*fall,radius:round(10*size),frame:coinFrame(turns)};
}

function ring(c:Ctx,x:number,y:number,age:number){
  const t=(age-.285)/.222;
  if(t<=0||t>=1)return;
  const radius=round(14-9*t);
  const opacity=sin(PI*t);
  // Interrupted bright edges and a cool translucent rim around the top.
  for(let j=-radius;j<=radius;j++){
    const dx=round(Math.sqrt(radius*radius-j*j));
    c.fillStyle="#e4ffff";
    c.globalAlpha=.075*opacity;
    c.fillRect(x-dx,y+j,dx*2+1,1);
  }
  const count=round(2*PI*radius);
  for(let i=0;i<count;i++){
    const a=i*2*PI/count;
    c.globalAlpha=opacity*(.35+.5*cos(a-.68)**2);
    c.fillRect(x+round(radius*cos(a)),y+round(radius*sin(a)),1,1);
  }
  c.globalAlpha=1;
}

function glint(c:Ctx,sheet:CanvasImageSource,x:number,y:number,r:number,angle:number){
  if(r<1)return;
  tile(c,sheet,32+(round(angle*8)%8),x,y,r);
}

// Draw over the player but below the HUD. Keep each launch anchored at
// the world position of contact even when the player keeps running.
export function pickup(c:Ctx,sheet:CanvasImageSource,p:Pickup,reduced:boolean,cameraY:number){
  const {age}=p,x=round(p.x),base=round(p.y);
  if(reduced){
    c.globalAlpha=unit(1-age/.31);
    glint(c,sheet,x,base,6,0);
    c.globalAlpha=1;
    return;
  }
  const {lift,radius,frame}=pickupPose(age);
  // Allow a shorter burst near the top of a flying player's view.
  const travel=min(50,max(0,base-round(cameraY)-43));
  const y=base-round(travel*lift);
  ring(c,x,y,age);
  if(radius>0)tile(c,sheet,frame,x,y,radius);

  // Successive four-point sparks climb the path left by the spinning star.
  // The lower ones narrow and go out first as the crown of light closes.
  for(let i=0;i<7;i++){
    const start=i*.033,life=unit((age-start)/.39);
    if(!life||life===1)continue;
    const progress=unit(i*.134+life*life*.27);
    const rad=round((i===0?12:10)*min(1,life*6)*(1-life**1.8));
    const dx=i===0?0:round(sin(i*4+age*8)*1.4);
    glint(c,sheet,x+dx,base-round(travel*progress),rad,life*1.24);
  }
  glint(c,sheet,x,base,round(9*unit(1-age/.11)),0);
  glint(c,sheet,x,y+4,round(10*unit(1-Math.abs(age-.36)/.16)),.5);
  glint(c,sheet,x,y,round(4*unit(1-Math.abs(age-.555)/.045)),0);
}
