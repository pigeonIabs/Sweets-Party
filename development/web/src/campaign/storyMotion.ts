import type { WorldId } from "../game/stages";
import { lamps, millHub, nearBank, outfalls, waterline } from "./landscapeGeometry";

type Surface = CanvasRenderingContext2D;
const { sin, cos, round, floor, min, PI } = Math;
const cycle = (n:number) => n-floor(n);

function pixel(c:Surface,x:number,y:number,ink:string,w=1,h=1){
  c.fillStyle=ink;
  c.fillRect(round(x),round(y),w,h);
}

function glow(c:Surface,x:number,y:number,r:number,ink:string){
  x=round(x); y=round(y);
  const light=c.createRadialGradient(x,y,0,x,y,r);
  light.addColorStop(0,ink);
  light.addColorStop(1,ink.slice(0,7)+"00");
  c.fillStyle=light;
  c.fillRect(x-r,y-r,r*2,r*2);
}

// Small wave crests drift past the reflected light. The highlights are
// confined to open water and fade out before returning upstream.
function current(c:Surface,t:number,night:boolean,forest:boolean){
  for(let i=0;i<(forest?70:142);i++){
    const phase=cycle(i*.618+t*(.21+i%5*.053));
    const origin=i*271%720;
    const x=origin+phase*23-11;
    const y=forest ? 284+cycle(i*.379)*(nearBank(origin)-306) :
      waterline+8+(i*37%125)+phase*3;
    if(!forest && (x<106 || x>610) && y>340)continue;
    c.globalAlpha=.68*sin(phase*PI)**2;
    const ink=i%8===0 ? "#ffefaf" : night?"#76dfff":"#b5ffeb";
    pixel(c,x,y,ink,2+round((4+i%11)*sin(phase*PI)));
    if(i%6===0)pixel(c,x+3,y-2,ink,1,4);
  }
  c.globalAlpha=1;
}

function grove(c:Surface,t:number,night:boolean){
  current(c,t,night,true);
  for(let i=0;i<42;i++){
    const a=1.47*i+t*(.7+.09*(i%6));
    const x=(i*277%720)+14*sin(a*.59)+6*cos(a);
    const y=(i*43%395)+7*sin(a*1.23);
    c.globalAlpha=.15+.8*((sin(a)+1)*.5)**2;
    if(night)glow(c,x,y,9,"#8dffaaad");
    pixel(c,x,y,night?"#f8ff98":"#ffface",2,2);
    if(sin(a)>.91)pixel(c,x,y-1,"#ffffcf",1,4);
  }
  const tips=night ? ["#43bea1","#66a7c2","#afcf91"] : ["#b6e65a","#ffe483","#8bd867"];
  for(let i=0;i<16;i++){
    const f=cycle(i*.373+t/(10+i%7));
    const a=f*PI*9+i;
    const y=f*338-8;
    const x=(i*319+f*105+16*sin(a)+720)%720;
    const w=1+round(4*Math.abs(cos(a*.78)));
    c.globalAlpha=min(.92,14*f,10*(1-f));
    pixel(c,x,y,night?"#1a606e":"#488d43",w,2);
    pixel(c,x+1,y-1,tips[i%3],w);
    pixel(c,x+(sin(a)>0?w:-1),y+1,tips[i%3],2);
  }
  c.globalAlpha=1;
}

function breeze(c:Surface,t:number,night:boolean,balloons?:CanvasImageSource){
  if(balloons){
    const row=night?64:0;
    c.drawImage(balloons,0,row,40,56,round(267+13*sin(.24*t)),round(14+5*sin(.61*t)),40,56);
    c.drawImage(balloons,40,row,24,29,round(211+8*sin(.31*t)),round(57+3*sin(.48*t)),24,29);
  }
  // Rotate the four sails in the same plane about a fixed axle.
  const {x,y}=millHub;
  for(let blade=0;blade<4;blade++){
    const a=.46+blade*PI/2+t*.81, dx=cos(a),dy=sin(a);
    for(let u=0;u<=16;u++){
      const bx=x+u*dx,by=y+u*dy;
      pixel(c,bx,by,night?"#362148":"#6b4262",2,2);
      for(let v=1;v<=floor(u*.22);v++){
        pixel(c,bx-v*dy,by+v*dx,night?"#faac92":"#ffe2a3",2,2);
      }
    }
  }
  pixel(c,x-1,y-1,"#912f54",4,4);
  pixel(c,x,y,"#ffefb1",2,2);
  for(let i=0;i<8;i++){
    const j=i%4;
    const x=cycle(.34+floor(i/4)*.4+t*.028)*865-55+j*13;
    const y=35+floor(i/4)*28-3*j+5*sin(.71*t+i*.12);
    const lift=1+2*sin(6*t-i*.86);
    for(let k=-3;k<=3;k++)pixel(c,x+k,y-lift*Math.abs(k)/3,night?"#171332":"#724961");
  }
  for(let i=0;i<32;i++){
    const x=cycle(i*.631+t*(.037+.007*(i%5)))*760-20;
    const y=314+i*43%71+7*sin(t*1.65+i);
    c.globalAlpha=.55+.3*sin(t*2+i);
    const ink=night?"#eabbe4":"#fff7cb";
    pixel(c,x,y,ink,3);
    pixel(c,x+2,y-1,ink,2);
  }
  c.globalAlpha=1;
}

function drain(c:Surface,t:number,night:boolean){
  const foam=night?"#72e2ff":"#a4ffe1";
  current(c,t,night,false);
  for(const [x,y,size] of outfalls){
    const top=y+size-10, radius=floor(size*.46);
    for(let j=0;j<44;j++){
      // Falling water accelerates. Clip each streak to its own outlet.
      const f=cycle(.619*j+x*.008+t*(.65+.04*(j%5)));
      const u=x+(j*11%(radius*2+1))-radius;
      const v=round(top+(waterline-top)*(.35*f+.65*f*f));
      c.globalAlpha=.35+.16*sin(j);
      pixel(c,u,v,j%3?foam:"#085478",1,min(waterline-v,round(3+10*f)));
    }
    for(let j=0;j<24;j++){
      const f=cycle(.381*j+t*(1.2+j%5*.13));
      const d=j%2?1:-1;
      c.globalAlpha=1-f;
      pixel(c,x+d*(j%radius+f*13),waterline-2-(5+j%9)*4*f*(1-f),foam,2,2);
    }
    for(let i=0;i<4;i++){
      const f=cycle(.25*i+t*.54);
      c.globalAlpha=.65*(1-f);
      for(const d of [-1,1])pixel(c,x+d*(radius+30*f)-4,waterline+3+f*11,foam,9);
    }
  }
  for(const [x,y] of lamps){
    c.globalAlpha=.48+.17*sin(t*4.5+x)+.08*sin(t*11+y);
    glow(c,x,y,32,"#ffac48c0");
    pixel(c,x-2,y-2,"#fff7af",4,5);
  }
  for(let i=0;i<33;i++){
    const a=cycle(.618*i+t*(.095+i%4*.025));
    c.globalAlpha=.66*sin(a*PI);
    pixel(c,368+(i*37%138-69)*(1+a*.8)+sin(a*8+i)*6,12+a*153,foam,1+i%2,2);
  }
  c.globalAlpha=1;
}

export function paintStoryMotion(c:Surface,world:WorldId,t:number,night:boolean,balloons?:CanvasImageSource){
  c.clearRect(0,0,720,405);
  c.imageSmoothingEnabled=false;
  if(world===1)grove(c,t,night);
  else if(world===2)breeze(c,t,night,balloons);
  else drain(c,t,night);
}
