import { watch, type WatchLayout } from "../watch.mjs";
import { movingLayer, plane, sceneryLayer } from "./depth";
import type { Ctx, Images } from "./sprites";
import type { Tour } from "./tour";

// The eyes occupy two planes. Keep their relative coordinates independent of
// the viewport so they disappear behind the frame just like the painted sky.
const near: WatchLayout = [
  [.78,.48,1.16,-.12], [.21,.538,.86,.14], [.499,.134,1.02,.1],
  [.146,.128,.66,-.2], [.897,.153,.65,.15],
];
const far: WatchLayout = [
  [.482,.46,.70,-.19], [.75,.44,.49,.24],
  [.044,.51,.44,.22], [.235,.39,.39,.18], [.768,-.109,.56,-.12],
];

// Preserve the living green iris. The sclera and eyelid reflect the cold
// starlight of this room instead of the lighting used at the battle table.
const light: Record<string,string> = {
  "9451c6":"42798e", "a576e3":"315d75", "fff6ff":"e7fff8", "f7ecff":"cdf6f5",
  "28113f":"07101c", "4a1e6e":"17334b", "3e1a59":"1c3948", "825597":"477388",
  "b591cd":"84adba", "dbc7ea":"b6d8dc", "090516":"01050a", "140e25":"07151d",
};

function watchers(c:Ctx,scene:Tour,t:number,at:{x:number,y:number},layout:WatchLayout){
  const {actor,camera}=scene;
  const targetX=actor.x-camera.x+at.x, targetY=actor.y-camera.y+at.y-10;
  // watch writes consecutive pixels down each column. Draw matching runs
  // together so a wide-open eye doesn't need a canvas operation per pixel.
  let left=0, top=0, end=0, ink="";
  function flush(){
    if(!ink)return;
    c.fillStyle="#"+(light[ink]??ink);
    c.fillRect(left,top,1,end-top);
  }
  function dot(x:number,y:number,color:string){
    if(x<at.x-1||x>at.x+camera.w+1||y<at.y-1||y>at.y+camera.h+1)return;
    if(x===left&&y===end&&color===ink){end++;return;}
    flush();
    left=x;top=y;end=y+1;ink=color;
  }
  watch(dot,640,300,targetX,targetY,scene.reduced?-1:t,scene.night,false,layout);
  flush();
}

export function voidHorizon(c:Ctx,layer:Ctx,a:Images,scene:Tour,t:number){
  const view=scene.camera;
  // The camera gives the player more room below the road on tall screens.
  // Raise the distant horizon with it so the eclipse clears the path.
  const lift=Math.min(40,Math.max(0,view.h-227)*.35);
  const sky=plane(view,.1,.14,Math.min(40,a.cosmos.width-view.w-.1*(scene.route.length-view.w)),240);
  const eclipse=plane(view,.36,.08,24+Math.max(0,358-view.w)*.65,224+lift);
  const distance=plane(view,.51,.37,10,221+lift);
  // Keep the distant watchers below the controls in a shallow window.
  distance.y-=Math.max(0,196-view.h)*.39;
  const close=plane(view,.81,.8,20,224+lift);
  sceneryLayer(c,view,a.cosmos,sky.x,sky.y,166);
  sceneryLayer(c,view,a.planets,eclipse.x,eclipse.y,186);
  sceneryLayer(c,view,a.ruins,distance.x,distance.y,148);
  movingLayer(c,layer,view,distance,()=>{
    layer.globalAlpha=.68;
    watchers(layer,scene,t+1.83,distance,far);
    layer.globalAlpha=1;
  });
  sceneryLayer(c,view,a.debris,close.x,close.y,148);
  movingLayer(c,layer,view,close,()=>watchers(layer,scene,t,close,near));
}

export function voidLandscape(c:Ctx,a:Images,_scene:Tour,_t:number){
  c.drawImage(a.space,0,-144);
}
