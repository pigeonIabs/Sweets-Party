import { elevation, pathProps, propRow, type Route } from "./routes";
import type { Ctx } from "./sprites";
import type { TrailCamera } from "./camera";

const {floor,round}=Math;
type View=Pick<TrailCamera,"x"|"y"|"w"|"h">;

// Continuous camera coordinates only. Round once, after scaling, so a
// fractional art pixel scrolls by single display pixels at any zoom.
export function plane(view:View,rate:number,vertical:number,offset:number,ground:number){
  const {x,y,h}=view;
  return {x:offset+x*rate,y:vertical*y+(1-vertical)*(ground-h*.68)};
}

// The road and the castle occupy the same distant hillside. Anchor its
// crest to the approach, without tying the painting to the boss door.
export function palaceView(view:View){
  const spring=184-view.h*.73;
  const narrow=Math.max(0,350-view.w)*.4;
  return {x:(view.x-1340)*.56-57+narrow,y:spring+(view.y-spring)*.55+6};
}

// Crop to a one-pixel overscan instead of scaling an entire panorama.
// Transparent planes can start below the top of a tall window.
export function sceneryLayer(c:Ctx,view:View,img:HTMLImageElement,x:number,y:number,originY=0){
  const {w,h}=view,sx=c.canvas.width/w,sy=c.canvas.height/h;
  const l=floor(x)-1,top=floor(y)-1;
  c.drawImage(img,l,top+originY,w+2,h+2,l*sx-round(x*sx),top*sy-round(y*sy),(w+2)*sx,(h+2)*sy);
}

// Animated elements share the same projected origin as their painted
// surroundings, including when the viewport is scaled by a fractional zoom.
export function movingLayer(out:Ctx,layer:Ctx,view:View,at:{x:number,y:number},draw:()=>void){
  const {x,y}=at,{w,h}=view,sx=out.canvas.width/w,sy=out.canvas.height/h;
  const l=floor(x)-1,top=floor(y)-1;
  layer.setTransform(1,0,0,1,-l,-top);
  layer.clearRect(l,top,w+2,h+2);
  draw();
  out.drawImage(layer.canvas,l*sx-round(x*sx),top*sy-round(y*sy),(w+2)*sx,(h+2)*sy);
}

// Reuse the walking surface's projection and pixel grid. Only the
// draw order differs, so no camera movement can slide a prop on the path.
export function foreground(out:Ctx,layer:Ctx,view:View,img:HTMLImageElement,route:Route,night:boolean,lip?:HTMLImageElement){
  const {x,y,w,h}=view;
  const props=pathProps[route.id];
  const visible=(u:number)=>u>=x-32&&u<=x+w+32;
  if(!lip&&!props.some(([u])=>visible(u)))return;
  movingLayer(out,layer,view,view,()=>{
    if(lip)layer.drawImage(lip,0,0);
    for(const [u,kind,variant=0] of props){
      if(!visible(u))continue;
      const v=elevation(route,u);
      if(v<y-39||v>y+h+25)continue;
      layer.drawImage(img,night?64:0,64*(propRow[kind]+variant),64,64,u-32,v-25,64,64);
    }
  });
}
