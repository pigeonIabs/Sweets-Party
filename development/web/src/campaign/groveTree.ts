// Hand-drawn profiles for the two apple-bearing branches.
type Surface=CanvasRenderingContext2D;
type Station=[distance:number,top:number,bottom:number];
const {round,min,max,abs,sin,cos}=Math;
const clamp=(v:number)=>max(0,min(1,v));
const ease=(v:number)=>clamp(v)**2*(3-2*clamp(v));
function put(g:Surface,x:number,y:number,ink:string,w=1,h=1) {
  g.fillStyle=ink;
  g.fillRect(round(x),round(y),w,h);
}

// Follow the grain from one hand-placed cross-section to the next. Use
// a horizontal tangent where two sections would overshoot a high point.
function profile(stations:Station[],draw:(x:number,top:number,bottom:number)=>void) {
  for(let j=0;j<stations.length-1;j++){
    const a=stations[max(0,j-1)],b=stations[j],d=stations[j+1],e=stations[min(j+2,stations.length-1)];
    const width=d[0]-b[0];
    const slope=(p:Station,q:Station,r:Station,i:number)=>{
      const u=(q[i]-p[i])/(q[0]-p[0]||1),v=(r[i]-q[i])/(r[0]-q[0]||1);
      return u*v>0?2*u*v/(u+v):0;
    };
    const left=[0,slope(a,b,d,1),slope(a,b,d,2)];
    const right=[0,slope(b,d,e,1),slope(b,d,e,2)];
    for(let i=0;i<width+(j===stations.length-2?1:0);i++){
      const t=i/width,v=1-t;
      const at=(k:number)=>round(b[k]*v*v*(1+2*t)+d[k]*t*t*(1+2*v)+t*v*width*(v*left[k]-t*right[k]));
      draw(b[0]+i,at(1),at(2));
    }
  }
}

export type Boughs={reach:number;lift:number;side?:number;gust?:number};
// The stem is set a couple of pixels into the lowest part of each twig.
// The same coordinates are used to hang the fruit and to release it.
export const fruitHeight=(side:number)=>side>0?39:34;
const limbs:({span:number;art:HTMLCanvasElement}|undefined)[]=[];
function limb(reach:number,side:number,bark:string[],night:boolean){
  const id=+night*2+Number(side===1);
  const span=round(reach);
  const saved=limbs[id];
  if(saved?.span===span)return saved;
  const art=document.createElement("canvas");
  art.width=span+80;
  art.height=48;
  const c=art.getContext("2d")!;
  // Keep the bend close to the fruit even on wide stages. Only its
  // underside peeks through when the fringe lifts.
  const seat=fruitHeight(side);
  const joint=span-12;
  const path:Station[]=side>0?
    [[30,5,25],[45,3,18],[joint,5,18],[span-5,7,seat-4],
      [span+2,9,seat+1],[span+12,7,26],[span+25,1,3]]:
    [[28,4,26],[46,4,18],[joint,3,19],[span-5,5,seat-2],
      [span,8,seat+1],[span+10,6,26],[span+28,1,3]];
  profile(path,(x,top,bottom)=>{
    const depth=bottom-top;
    for(let y=top;y<=bottom;y++) {
      const v=(y-top)/depth;
      const grain=v+.045*sin(.13*x+.14*y+side)+.022*cos(.22*x+.17*y);
      const split=.42+.046*sin(.22*x+side);
      let tone=grain<.14?3:grain<.38?4:grain<.57?5:grain<.7?4:grain<.84?3:grain<.97?2:1;
      if(abs(grain-split)<.032 && sin(x*.145)>.22)tone-=2;
      if(grain>.43 && grain<.56 && sin(x*.175+side)>.37)tone++;
      // Keep the shady side of the trees' own bark where the two meet.
      if(side>0 && v>.42+.66*ease((x-38)/29))tone--;
      if(y===bottom || y===top)tone=x<50?2:0;
      if(y<25)tone-=y<17?2:1;
      const color=bark[max(0,min(6,tone))];
      put(c,x,y,color);
    }
  });
  return limbs[id]={art,span};
}

export function outstretched(c:Surface,branches:Boughs,bark:string[],night:boolean) {
  for(const d of [-1,1]) {
    const bough=limb(branches.reach,d,bark,night);
    c.save();
    c.scale(d,1);
    c.translate(36,19);
    if(d===branches.side && branches.lift)c.rotate(-branches.lift/max(36,branches.reach-36));
    c.drawImage(bough.art,-36,-19);
    c.restore();
  }
}
