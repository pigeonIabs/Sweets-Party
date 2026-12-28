export type Step=[x:number,y:number,z:number,radius:number];
const {ceil,cos,hypot,max,min,sin}=Math;

export type Sample={x:number;y:number;z:number;r:number;distance:number;ux:number;uy:number;uz:number};

// Project a sweep of round sections. Looking into a bend shortens the run
// of its grain while the whole end of the shoulder is still visible. A
// common depth buffer also keeps a fork from drawing over its own elbow.
// The second argument to add is integral at each original control point.
// A leaf or fork can grow at the precise instant the tip reaches its joint.
export function project(points:Step[],unit:number,seed:number,add:(sample:Sample,station:number)=>void) {
  let distance=seed;
  for(let j=0;j<points.length-1;j++){
    const a=points[max(0,j-1)],b=points[j],d=points[j+1],e=points[min(j+2,points.length-1)];
    const length=hypot(d[0]-b[0],d[1]-b[1],d[2]-b[2]);
    const n=max(5,ceil(length*2.5));
    for(let k=0;k<n+(j===points.length-2?1:0);k++){
      const u=k/n,v=1-u;
      const at=(i:number)=>b[i]*v*v*(1+2*u)+d[i]*u*u*(3-2*u)
        +.5*u*v*((d[i]-a[i])*v-(e[i]-b[i])*u);
      const tangent=(i:number)=>6*u*v*(d[i]-b[i])
        +.5*((d[i]-a[i])*v*(1-3*u)-(e[i]-b[i])*u*(2-3*u));
      const dx=tangent(0),dy=tangent(1),dz=tangent(2),len=max(.001,hypot(dx,dy,dz));
      const z=at(2);
      const scale=35/(35-z/unit);
      const r=max(.5,at(3)*scale*(1+.065*sin(distance*.47)+.04*cos(distance*1.24)));
      add({x:at(0),y:at(1),z,r,distance,ux:dx/len,uy:dy/len,uz:dz/len},j+u);
      distance+=len/n/unit;
    }
  }
}
