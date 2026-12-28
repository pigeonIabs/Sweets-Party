import { elevation, routes } from "./routes";
import type { Ctx } from "./sprites";

const {sin,cos,round,PI}=Math;
export const reelX=983;
const reelY=elevation(routes.hill,reelX)-20;

// The art generator and the moving cords share the same bridle and tail knots.
export const kiteSheet={width:48,height:52,pivotX:14,pivotY:32,tilt:6,bow:10};
export function kitePoint(degrees:number,x:number,y:number){
  const angle=degrees*PI/180;
  return [round(x*cos(angle)-y*sin(angle)),round(x*sin(angle)+y*cos(angle))] as const;
}
export const tailPin=[22,13] as const;
const bows=[7,19,30,40,50];
const lineLength=110;

export function flyKite(c:Ctx,sheet:HTMLImageElement,t:number,night:boolean){
  const {width,height,pivotX,pivotY,tilt,bow}=kiteSheet;
  // Swing on a fixed length of line. The sail banks slightly after each gust.
  const swing=.49+.10*sin(t*1.36)+.036*sin(t*2.83);
  const x=reelX+round(lineLength*sin(swing)),y=reelY-round(lineLength*cos(swing));
  const bank=round(tilt*(.72*sin(t*1.36-.6)+.28*sin(t*3.45)));
  const [dx,dy]=kitePoint(bank,...tailPin);
  const tx=x+dx,ty=y+dy;
  const sag=4+1.6*sin(t*2.83);
  const wave=(i:number)=>i*.11-t*3.6;
  const tailY=(i:number)=>ty+round(2*sin(i*.1)+(2+i*.05)*sin(wave(i))-2*sin(wave(0)));

  // Rasterize along each cord's long axis to keep a continuous pixel line.
  for(let edge=1;edge>=0;edge--){
    c.fillStyle=edge?(night?"#2b275c":"#57344e"):(night?"#b8d4fd":"#fffad6");
    for(let j=0;j<=reelY-y;j++){
      const f=j/(reelY-y);
      c.fillRect(reelX+round((x-reelX)*f+4*f*(1-f)*sag)-edge,reelY-j,1,1);
    }
    for(let i=0;i<=bows[bows.length-1];i++)c.fillRect(tx+i,tailY(i)+edge,1,1);
  }
  c.drawImage(sheet,(bank+tilt)*width,0,width,height,x-pivotX,y-pivotY,width,height);
  for(const [index,i] of bows.entries()){
    const twist=round(3*sin(wave(i)-.8));
    c.drawImage(sheet,(index*7+3+twist)*bow,height,bow,bow,tx+i-bow/2,tailY(i)-bow/2,bow,bow);
  }
}
