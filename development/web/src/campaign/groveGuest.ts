import { shadow, stamp } from "./crownArt";
import { picnicPose } from "./deeIdle";

export function picnicGuest(c:CanvasRenderingContext2D,x:number,base:number,scale:number,t:number,night:boolean){
  const seat=x-Math.round(42*scale), foot=base+Math.round(9*scale);
  const size=1.5*scale;
  shadow(c,seat,foot,14*size,night);
  stamp(c,picnicPose(t),seat,foot,size,1,0,night);
}
