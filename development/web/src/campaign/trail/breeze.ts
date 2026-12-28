import type { MapWalk } from "../walk";
import { elevation, routes, pinwheels } from "./routes";

const {abs,PI,min}=Math;
export class Breeze {
  rotors=pinwheels.map(([x,h])=>({x,y:elevation(routes.hill,x)-h,angle:x%(2*PI),speed:1.2}));
  step(a:MapWalk,dt:number,inhale:boolean){
    for(const wheel of this.rotors){
      const dx=(wheel.x-a.x)*a.face;
      const wind=inhale&&dx>=-7&&dx<94&&abs(wheel.y-a.y+10)<52;
      wheel.speed+=((wind?11:1.2)-wheel.speed)*min(1,(wind?7:2.8)*dt);
      wheel.angle=(wheel.angle+wheel.speed*dt)%(2*PI);
    }
  }
}
