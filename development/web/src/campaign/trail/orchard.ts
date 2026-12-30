import type { MapWalk } from "../walk";

// Fruit centres, in the same coordinates as the painted branches.
// Each tree keeps its stem when the fruit comes away.
export const appleSpots = [
  [64,148], [126,187], [285,165],
  [591,237], [653,235,true], [662,143], [755,157],
  [930,106], [995,106,true], [1042,100],
  [1303,100], [1369,109],
  [1434,102,true], [1476,122], [1611,119], [1652,100,true],
  [1706,100], [1740,111],
] as const;

const {abs, sin, min, max, PI}=Math;

interface Apple {
  u:number; v:number; green:boolean;
  x:number; y:number; size:number; away:number; flutter:number; bend:number;
}

function orchard():Apple[]{
  return appleSpots.map(([u,v,green])=>({
    u,v,green:!!green,x:u,y:v,size:1,away:0,flutter:0,bend:0
  }));
}

function pullDistance(a:MapWalk,apple:Apple){
  const dx=(apple.u-a.x)*a.face-8,dy=a.y-10-apple.v;
  return dx< -14||dy< -19 ? Infinity : (dx/102)**2+(dy/162)**2;
}

export class Orchard {
  apples=orchard();
  tried=false;
  private pull?:{apple:Apple,age:number,returning:boolean};
  private pause=0;
  heart?:{x:number,y:number,age:number};
  buzz=0;

  hint(a:MapWalk){
    const low=this.apples[1];
    if(!this.tried&&a.canInhale&&pullDistance(a,low)<1)return low;
  }

  resetPull(){
    if(this.pull){
      const {apple}=this.pull;
      apple.x=apple.u;apple.y=apple.v;apple.size=1;apple.bend=0;
    }
    this.pull=undefined;
    this.heart=undefined;
    this.pause=this.buzz=0;
  }

  step(a:MapWalk,dt:number,active:boolean){
    if(this.heart&&(this.heart.age+=dt)>.68)this.heart=undefined;
    this.pause=max(0,this.pause-dt);
    const mx=a.x+8*a.face,my=a.y-10;
    const breathing=active&&a.inhaling;
    const hive=breathing&&abs(a.x-1003)<95&&abs(a.y-167)<70;
    this.buzz+=(Number(hive)-this.buzz)*min(1,dt*7);
    let nearest:Apple|undefined,score=1;
    for(const apple of this.apples){
      if(apple.away){
        apple.away=max(0,apple.away-dt);
        apple.size=max(0,1-apple.away*3);
      }
      apple.flutter=max(0,apple.flutter-dt);
      apple.bend*=max(0,1-12*dt);
      if(!breathing||apple.away||this.pause||this.pull)continue;
      const distance=pullDistance(a,apple);
      if(distance<score){nearest=apple;score=distance;}
    }
    if(nearest){
      this.tried=true;
      this.pull={apple:nearest,age:0,returning:false};
    }
    if(!this.pull)return false;
    const {apple}=this.pull;
    // If the player takes off, release the branch. Its fruit springs
    // back to the stem rather than following a flying player.
    if(!breathing)this.pull.returning=true;
    if(this.pull.returning){
      const k=min(1,dt*18);
      apple.x+=(apple.u-apple.x)*k;
      apple.y+=(apple.v-apple.y)*k;
      apple.size+=(1-apple.size)*k;
      if(abs(apple.x-apple.u)+abs(apple.y-apple.v)<.4){
        apple.x=apple.u;apple.y=apple.v;apple.size=1;
        this.pull=undefined;
      }
      return false;
    }
    const t=min(1,(this.pull.age+=dt)/.34);
    const p=t*t;
    apple.bend=t<.56?-a.face*sin(PI*t/.56)*3:1.6*a.face*sin((t-.56)*PI/.44);
    apple.x=apple.u+(mx-apple.u)*p+apple.bend;
    apple.y=apple.v+(my-apple.v)*p+sin(t*PI)*8;
    apple.size=min(1,(1-p)*2);
    if(t<1)return false;
    this.heart={x:a.x+6*a.face,y:a.y-26,age:0};
    apple.x=apple.u;apple.y=apple.v;
    apple.away=9;
    apple.flutter=.54;
    this.pause=.15;
    this.pull=undefined;
    return true;
  }
}
