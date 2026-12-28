import { DECK_ART } from "../game/assets";
import { ease, glow, pixel, pulse, texture } from "./crownArt";
import { drawPile, stumpPlace } from "./groveDeck";
import { picnicGuest } from "./groveGuest";
import groveBark from "./groveBark.json";
import type { GroveScene } from "./groveScenery";
import { garland, oval, picnic, picnicMotion } from "./grovePicnic";

type Surface=CanvasRenderingContext2D;
const {round,sin,cos,min,max,abs,floor}=Math;
const greens=[
  ["#214942","#206442","#268849","#54ae37","#85cf36","#bbeb54","#e8fc88"],
  ["#152d4b","#13475b","#116568","#238777","#43ad84","#7ad398","#b0f5b6"]
];

function tuft(c:Surface,x:number,y:number,h:number,night:boolean,bend=0) {
  const p=greens[+night];
  for(let k=-2;k<=2;k++){
    const len=round(h*(1-.2*abs(k)+.14*sin(x+7*k)));
    for(let j=0;j<len;j++) {
      const a=j/len;
      const dx=k+round((k*.34+bend)*len*a*a);
      pixel(c,x+dx-1,y-j,p[j<2?1:a>.6?4:2],2,1);
      pixel(c,x+dx-1,y-j,p[j<2?2:a>.7?6:4]);
    }
  }
}

const blossoms=[
  ["#ce477b","#ff85ab","#ffd2d9"],["#db7c24","#ffd243","#fff7a8"],
  ["#869ed7","#edfaff","#ffffff"],["#7c53b9","#ca9ff8","#ffe7ff"]
];
function flower(c:Surface,x:number,y:number,n:number,night:boolean) {
  const p=blossoms[n%4];
  const stem=greens[+night];
  pixel(c,x,y,stem[2],1,7);
  pixel(c,x-2,y+4,stem[4],2,1);
  pixel(c,x+1,y+3,stem[5],2,1);
  for(const [u,v] of [[-2,0],[0,-2],[2,0],[-1,2],[1,2]]){
    pixel(c,x+u-1,y+v,p[0],3,2);
    pixel(c,x+u-1,y+v-1,p[1],3,2);
    pixel(c,x+u-1,y+v-1,p[2],2,1);
  }
  pixel(c,x-1,y-1,"#eb8d32",3,3);
  pixel(c,x-1,y-1,"#fff482",2);
}

function mushroom(c:Surface,x:number,y:number,r:number,night:boolean) {
  const p=night?["#452044","#91304f","#d64668","#ff746f","#ffcca1","#fbf1dc"]:
    ["#6c2940","#ba3046","#f94f42","#ff9066","#ffdb9d","#fffadd"];
  const h=round(r*.84),base=y-h;
  oval(c,x,y,r,2,"#15354b66");
  oval(c,x,y-round(h*.5),round(r*.42),round(h*.62),p[0]);
  oval(c,x,y-round(h*.5),round(r*.33),round(h*.55),p[4]);
  pixel(c,x-1,base+1,p[5],2,h-2);
  oval(c,x,base-1,r+1,round(r*.48),p[0]);
  oval(c,x,base-1,r,round(r*.36),p[4]);
  for(let k=0;k<=h;k++){
    const w=round(r*Math.sqrt(1-(k/(h+.3))**2));
    pixel(c,x-w-1,base-1-k,p[0],2*w+3,1);
    pixel(c,x-w,base-1-k,p[1],2*w+1,1);
    pixel(c,x-w,base-1-k,p[2],round(w*1.65),1);
    if(k>h*.51)pixel(c,x-w,base-1-k,p[3],w,1);
  }
  for(const [dx,dy] of [[-.51,.38],[.08,.73],[.56,.27]]){
    const size=max(1,round(r*.17));
    oval(c,x+round(dx*r),base-1-round(dy*h),size,size,p[5]);
  }
}

function stump(c:Surface,x:number,y:number,night:boolean) {
  const bark=groveBark[+night],p=greens[+night];
  oval(c,x,y+1,43,6,"#10294565");
  for(let j=0;j<=30;j++){
    const r=round(22+11*(j/30)**4+1.3*sin(j*.21));
    for(let k=-r;k<=r;k++){
      const a=k/r;
      const grain=sin(37*a+sin(j*.24+a*8))+.56*sin(19*a-j*.09);
      const dark=abs(k)===r || j>28+sin(k*.42);
      const shade=3.5-1.6*a+grain-.034*j;
      pixel(c,x+k,y-30+j+round(3*cos(a*8)*j/30),bark[dark?0:min(6,max(1,round(shade)))]);
    }
  }
  oval(c,x,y-30,24,8,bark[0]);
  oval(c,x,y-30,23,7,bark[3]);
  oval(c,x,y-31,21,6,bark[6]);
  for(let r=15;r>0;r-=6){
    oval(c,x-2,y-31,r,round(r/3),bark[4]);
    oval(c,x-2,y-31,r-2,round(r/3)-1,bark[6]);
  }
  for(let k=0;k<17;k++){
    const u=round(x+sin(k*2.39)*21),v=y-25+round(2*cos(k*.4));
    if(u>x-8 && u<x+6)continue;
    const r=3+k%3;
    oval(c,u,v+2,r+1,r,p[1]);
    oval(c,u,v,r,r,p[3]);
    oval(c,u-1,v-2,r-1,2,p[4]);
    pixel(c,u-2,v-4,p[6],3,1);
    if(k%3===0)for(let j=0;j<10;j++){
      const dx=round(sin(j*.59));
      pixel(c,u+dx,v+j+3,p[1],2,1);
      if(j%3===0)oval(c,u+dx+(j%2?2:-1),v+j+3,1,1,p[4]);
    }
  }
  for(const [dx,dy,r] of [[20,-17,8],[16,-12,6],[23,-9,5]]){
    oval(c,x+dx,y+dy,r,2,bark[1]);
    oval(c,x+dx,y+dy-1,r,2,"#ffcb8a");
    oval(c,x+dx,y+dy-2,r-1,1,"#da7844");
  }
}

// Prepaint static scenery at the battle canvas pixel pitch.
type Bed={x:number;y:number;spread:number};
function landscape(width:number,night:boolean,scene:GroveScene) {
  const clearing=scene==="clearing";
  const layer=document.createElement("canvas");
  layer.width=width;layer.height=174;
  const c=layer.getContext("2d")!;
  const span=round(width/2);
  c.translate(span,0);
  let seed=5809;
  const rand=(n:number)=>floor(n*((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296));
  const beds:Bed[]=[];
  let hanging:HTMLCanvasElement|undefined;
  const moss=greens[+night];
  function bed(x:number,y:number,spread:number,count:number){
    x=round(x);y=round(y);spread=round(spread);
    beds.push({x,y,spread});
    oval(c,x,y,spread,3,night?"#102c4f55":"#32653855");
    for(let j=0;j<spread;j++){
      const u=x+rand(2*spread)-spread,v=y-1+rand(5);
      pixel(c,u,v,moss[1+rand(4)],2+rand(5),1);
      if(j%3===0)tuft(c,u,v,4+rand(6),night);
    }
    for(let j=0;j<count;j++){
      const u=x+round(spread*((j+.4+rand(3)*.12)*2/count-1));
      flower(c,u,y-5-rand(7),rand(4),night);
    }
  }
  // Broken patches of light under two openings in the canopy.
  for(const [x,y,r] of [[-span*.39,119,70],[span*.39,121,83],[span*.8,150,52]]){
    const beam=c.createLinearGradient(0,6,0,y);
    const tint=night?"#83ddff":"#ffffbd";
    beam.addColorStop(0,tint+"00");beam.addColorStop(.65,tint+"21");beam.addColorStop(1,tint+"00");
    c.fillStyle=beam;
    for(const [dx,w] of [[-23,12],[0,31],[36,5]]){
      c.beginPath();
      c.moveTo(x+dx+50,0);c.lineTo(x+dx+50+w,0);
      c.lineTo(x+dx+w,y);c.lineTo(x+dx-12,y);
      c.fill();
    }
    for(let j=0;j<40;j++){
      const u=rand(r*2)-r;
      oval(c,x+u,y+round((rand(29)-14)*(1-abs(u)/r)),4+rand(13),1+rand(2),tint+"1c");
    }
  }
  if(span>100) {
    hanging=document.createElement("canvas");
    hanging.width=width;
    hanging.height=102;
    const overhead=hanging.getContext("2d")!;
    overhead.translate(span,0);
    garland(overhead,span,night);

    if(span>314) {
      const patch=round(min(span-36,max(outerPosition(span)+92,span*.76)));
      bed(-patch,162,32,4);
      mushroom(c,-patch-10,160,10,night);
      mushroom(c,-patch+1,164,6,night);
      tuft(c,-patch-5,166,6,night);
      bed(patch,162,23,4);
    }
    if(span>300){
      if(!clearing || span>460)bed(clearing ? -span*.62 : -span*.38,104,18,3);
      bed(clearing ? span*.47 : span*.36,96,17,3);
    }
    {
      const {seat,foot,size}=stumpPlace(span,scene);
      if(size>.7){
        bed(seat+18*size,foot-4,30*size,4);
        bed(seat-9*size,foot+4,39*size,5);
      }
      // Shrink the finished sprite on phones so its pixel edges stay sharp.
      const log=document.createElement("canvas");
      log.width=92;log.height=56;
      const wood=log.getContext("2d")!;
      wood.translate(46,42);
      stump(wood,0,0,night);
      if(seat<0)wood.scale(-1,1);
      mushroom(wood,-31,5,12,night);
      mushroom(wood,-17,9,8,night);
      tuft(wood,-28,9,8,night);
      c.imageSmoothingEnabled=false;
      c.drawImage(log,seat-round(46*size),foot-round(42*size),round(92*size),round(56*size));
    }
  }

  // Keep the entire picnic on one pixel grid, independent of the landscape.
  const blanket=document.createElement("canvas");
  blanket.width=156;
  blanket.height=84;
  const b=blanket.getContext("2d")!;
  b.translate(78,-70);
  picnic(b,0,night);

  // Grass angles share a sprite strip, including the stronger gust poses.
  const blades=document.createElement("canvas");
  blades.width=25*32;blades.height=12;
  const g=blades.getContext("2d")!;
  for(let i=-12;i<=12;i++){
    g.save();
    g.translate((i+12)*32+16,11);
    tuft(g,0,0,8,night,i/10);
    g.restore();
  }
  return {layer,night,scene,beds,span,blades,hanging,blanket};
}

function outerPosition(span:number){
  return max((span+116)/2,span*.53);
}

// Reserve room for the roots on the inside and the balloons on the outside.
// In narrow arenas, separate the two rows by depth as horizontal room runs out.
function placement(span:number,scene:GroveScene){
  const room=ease((span-165)/135);
  const clearance=84+36*room;
  const scale=max(0,min(1,(span-clearance-8)/182));
  const limit=span-90*scale-3;
  if(scene==="clearing"){
    const x=-round(min(limit,max(clearance+76*scale,span*.417)));
    return {x,base:round(95+31*room),scale};
  }
  const inner=min(limit,max(clearance+76*scale,span*.33));
  const outer=min(limit,outerPosition(span));
  const far=scene==="picnic" || scene==="outerRight";
  const side=scene==="picnic" || scene==="innerLeft" ? -1 : 1;
  const x=side*round(far?outer:inner);
  const base=round(far?95+30*room+9*ease((span-330)/65):113+37*ease((span-192)/135));
  return {x,base,scale};
}

let cached:ReturnType<typeof landscape>|undefined;
export function glade(c:Surface,width:number,night:boolean,t:number,gustAge:number,scene:GroveScene="clearing",spares=0){
  if(!cached || cached.layer.width!==width || cached.night!==night || cached.scene!==scene)
    cached=landscape(width,night,scene);
  const {layer,span,beds,blades,hanging,blanket}=cached;
  const {x,base,scale}=placement(span,scene);
  const gust=pulse(gustAge/1.16);
  c.save();
  c.translate(span,0);
  c.drawImage(layer,-span,0);
  drawPile(c,span,scene,spares,texture(DECK_ART.sweetBack),night);
  if(scale>.22){
    c.imageSmoothingEnabled=false;
    c.drawImage(blanket,x-round(78*scale),base-round(64*scale),round(156*scale),round(84*scale));
    picnicGuest(c,x,base,scale,t,night);
    picnicMotion(c,x,scale,base,t,gust);
  }
  if(hanging){
    const swing=round(1.6*sin(t*1.37)+gust*5*sin(t*13));
    c.drawImage(hanging,-span+swing,-round(gust*6));
  }
  for(const {x,y,spread} of beds){
    const side=x<0?-1:1;
    for(let j=-1;j<=1;j++){
      const u=x+round(spread*j*.79);
      const angle=round(1.8*sin(t*2+u)+9.4*side*gust);
      c.drawImage(blades,32*(12+angle),0,32,12,u-16,y-8,32,12);
    }
    if(night)for(let i=0;i<3;i++){
      const phase=x+i*4.1;
      const u=x+.65*spread*sin(t*.72+phase)+gust*side*16,v=y-16+9*cos(t*1.35+phase);
      const light=.55+.45*sin(t*2.7+phase);
      glow(c,u,v,light*10,"#fcff7f88");
      if(light>.45)pixel(c,u,v,"#fffbb0",light>.86?2:1);
    }
    if(gust>0)for(let j=0;j<5;j++){
      const progress=ease((gustAge-j*.048)/.87);
      if(progress<=0 || progress>=1)continue;
      const u=x+side*(j*6-12+progress*(66+j*11));
      const v=y-6-pulse(progress)*(26+j*9)+6*sin(j+progress*10);
      const p=blossoms[(j+abs(x))%4];
      c.globalAlpha=pulse(progress)**.5;
      pixel(c,u,v,p[1],3,2);
      pixel(c,u+round(2*cos(progress*18+j)),v-1,p[2],2,1);
      c.globalAlpha=1;
    }
  }
  c.restore();
}
