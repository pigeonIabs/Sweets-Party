import kirby from "../art/kirby.webp";
import cast from "../art/crown-actors.webp";
import trunk from "../art/grove-trunk-day.webp";
import soul from "../art/magolor.webp";
import index from "../art/crown-actors.json";
import gates from "./art/gates.png";
import foreground from "./art/foreground.png";
import groveLip from "./art/groveLip.png";
import groveLipNight from "./art/groveLipNight.png";
import hillLip from "./art/hillLip.png";
import hillLipNight from "./art/hillLipNight.png";
import drainLip from "./art/drainLip.png";
import drainLipNight from "./art/drainLipNight.png";
import highlands from "./art/highlands.png";
import highlandsNight from "./art/highlandsNight.png";
import gallery from "./art/gallery.png";
import galleryNight from "./art/galleryNight.png";
import conduits from "./art/conduits.png";
import conduitsNight from "./art/conduitsNight.png";
import turbine from "./art/turbine.png";
import turbineNight from "./art/turbineNight.png";
import ruins from "./art/ruins.png";
import ruinsNight from "./art/ruinsNight.png";
import debris from "./art/debris.png";
import debrisNight from "./art/debrisNight.png";
import ridge from "./art/ridge.png";
import ridgeNight from "./art/ridgeNight.png";
import distant from "./art/distant.png";
import distantNight from "./art/distantNight.png";
import timber from "./art/timber.png";
import timberNight from "./art/timberNight.png";
import clearing from "./art/clearing.png";
import clearingNight from "./art/clearingNight.png";
import downs from "./art/downs.png";
import downsNight from "./art/downsNight.png";
import service from "./art/service.png";
import serviceNight from "./art/serviceNight.png";
import planets from "./art/planets.png";
import planetsNight from "./art/planetsNight.png";
import coins from "./art/coins.png";
import glade from "./art/glade.png";
import trees from "./art/trees.png";
import beams from "./art/beams.png";
import grove from "./art/grove.png";
import crown from "./art/crown.png";
import sky from "./art/sky.png";
import fields from "./art/fields.png";
import foothills from "./art/foothills.png";
import foothillsNight from "./art/foothillsNight.png";
import shore from "./art/shore.png";
import shoreNight from "./art/shoreNight.png";
import hill from "./art/hill.png";
import kite from "./art/kite.png";
import kiteNight from "./art/kiteNight.png";
import palace from "./art/palace.png";
import vault from "./art/vault.png";
import drain from "./art/drain.png";
import cosmos from "./art/cosmos.png";
import space from "./art/void.png";
import trunkNight from "../art/grove-trunk-night.webp";
import moon from "./art/moon.png";
import groveNight from "./art/groveNight.png";
import treesNight from "./art/treesNight.png";
import beamsNight from "./art/beamsNight.png";
import crownNight from "./art/crownNight.png";
import hillNight from "./art/hillNight.png";
import fieldsNight from "./art/fieldsNight.png";
import palaceNight from "./art/palaceNight.png";
import vaultNight from "./art/vaultNight.png";
import drainNight from "./art/drainNight.png";
import cosmosNight from "./art/cosmosNight.png";
import voidNight from "./art/voidNight.png";
import { letterPixels, textWidth } from "./type";
import { mapImageLoader } from "./mapImages";
import type { Place } from "./routes";

const urls = {kirby,cast,trunk,soul,gates,coins,glade,trees,beams,grove,crown,sky,fields,hill,palace,vault,drain,cosmos,space,
  highlands,highlandsNight,foothills,foothillsNight,shore,shoreNight,kite,kiteNight,
  gallery,galleryNight,conduits,conduitsNight,
  turbine,turbineNight,
  ruins,ruinsNight,debris,debrisNight,
  foreground,groveLip,groveLipNight,hillLip,hillLipNight,drainLip,drainLipNight,
  ridge,distant,timber,clearing,downs,service,planets,
  ridgeNight,distantNight,timberNight,clearingNight,downsNight,serviceNight,planetsNight,
  moon,trunkNight,groveNight,treesNight,beamsNight,crownNight,hillNight,fieldsNight,palaceNight,vaultNight,drainNight,cosmosNight,voidNight};
const frames:Record<string,number[]> = index;
export type Ctx=CanvasRenderingContext2D;
type Dynamic="kirby"|"cast"|"coins"|"gates";
export type Images=Record<Exclude<keyof typeof urls,Dynamic>,HTMLImageElement> &
  Record<Dynamic,HTMLImageElement|HTMLCanvasElement>;
const {round, floor, sqrt, max, abs}=Math;
const readImages=mapImageLoader(urls);
export const loadImages:()=>Promise<Images>=()=>readImages();

// An opening hand only needs the scenery for its own world. In particular,
// don't gate it on the 4096px boss atlas or on any other world's downloads.
const backgrounds:Record<Place,(keyof typeof urls)[]>={
  grove:["glade","ridge","distant","timber","trees","beams","clearing","trunk","crown","cast","grove","groveLip"],
  hill:["sky","highlands","downs","palace","foothills","fields","shore","hill","kite","hillLip"],
  drain:["vault","gallery","service","conduits","turbine","drain","drainLip"],
  void:["cosmos","planets","ruins","debris","space"],
};
export async function loadDraftImages(place:Place,night:boolean):Promise<Images>{
  const keys: (keyof typeof urls)[]=["foreground",...backgrounds[place]];
  if(night && (place==="grove" || place==="hill"))keys.push("moon");
  const sources=keys.map(key=>{
    if(!night)return key;
    if(key==="glade"||key==="sky")return "moon";
    if(key==="space")return "voidNight";
    const alternate=`${key}Night` as keyof typeof urls;
    return alternate in urls?alternate:key;
  });
  const images=await readImages([...new Set(sources)]);
  return Object.fromEntries(keys.map((key,index)=>{
    const img=images[sources[index]];
    return [key,night&&key==="cast"?shade(img,"#524abc18"):img];
  })) as Images;
}
// Tint the shared atlases once. Source-atop preserves the silhouettes
// and alpha of fine outlines and translucent glints without a readback.
function shade(sheet:Images[Dynamic],light:string){
  const c=document.createElement("canvas").getContext("2d")!;
  c.canvas.width=sheet.width;
  c.canvas.height=sheet.height;
  c.drawImage(sheet,0,0);
  c.globalCompositeOperation="source-atop";
  c.fillStyle=light;
  c.fillRect(0,0,sheet.width,sheet.height);
  return c.canvas;
}
export function moonlit(a:Images):Images{
  return {...a,kirby:shade(a.kirby,"#544cd81c"),cast:shade(a.cast,"#524abc18"),
    coins:shade(a.coins,"#8b9fff14"),gates:shade(a.gates,"#6460c716"),
    glade:a.moon,sky:a.moon,trunk:a.trunkNight,grove:a.groveNight,trees:a.treesNight,
    groveLip:a.groveLipNight,hillLip:a.hillLipNight,drainLip:a.drainLipNight,
    beams:a.beamsNight,crown:a.crownNight,hill:a.hillNight,fields:a.fieldsNight,palace:a.palaceNight,
    highlands:a.highlandsNight,kite:a.kiteNight,
    foothills:a.foothillsNight,shore:a.shoreNight,
    gallery:a.galleryNight,conduits:a.conduitsNight,
    turbine:a.turbineNight,
    ruins:a.ruinsNight,debris:a.debrisNight,
    ridge:a.ridgeNight,distant:a.distantNight,timber:a.timberNight,clearing:a.clearingNight,
    downs:a.downsNight,service:a.serviceNight,planets:a.planetsNight,
    vault:a.vaultNight,drain:a.drainNight,cosmos:a.cosmosNight,space:a.voidNight};
}
export function stamp(c:Ctx,sheet:CanvasImageSource,id:string,x:number,y:number,face=1,scale=1) {
  const [sx,sy,w,h,u,v]=frames[id];
  c.save();c.translate(round(x),round(y));c.scale(face,1);
  c.drawImage(sheet,sx,sy,w,h,-round(u*scale),-round(v*scale),round(w*scale),round(h*scale));
  c.restore();
}
export function player(c:Ctx,sheet:CanvasImageSource,pose:number,x:number,y:number,face=1) {
  c.save();c.translate(round(x),round(y));c.scale(face,1);
  c.drawImage(sheet,(pose%8)*96,(pose>>3)*48,96,48,-48,-40,96,48);
  c.restore();
}
export function box(c:Ctx,x:number,y:number,w:number,h:number,ink:string) {
  c.fillStyle=ink;c.fillRect(round(x),round(y),round(w),round(h));
}
export function oval(c:Ctx,x:number,y:number,w:number,h:number,ink:string) {
  c.fillStyle=ink;
  for(let i=-floor(h);i<=h;i++){
    const dx=round(w*sqrt(max(0,1-(i/(h+.21))**2)));
    c.fillRect(round(x)-dx,round(y)+i,dx*2+1,1);
  }
}
export function smallStar(c:Ctx,x:number,y:number){
  const widths=[0,1,1,5,4,3,3,3,4,4];
  for(let i=0;i<10;i++){
    const dx=widths[i];
    const n=i<8?0:i<9?1:2;
    box(c,x-dx-1,y-5+i,dx*2+3,2,"#a04238");
    box(c,x-dx,y-5+i,dx+1-n,1,i<4?"#fffd9e":"#ffe33e");
    box(c,x+n,y-5+i,dx+1-n,1,i<5?"#ffe053":"#ffb52b");
    if(n)box(c,x-n,y-5+i,2*n+1,1,"#a04238");
  }
  box(c,x-2,y-2,2,2,"#fffefa");
}
export function sparkle(c:Ctx,x:number,y:number,r:number,color="#fffabd"){
  r=round(r);if(r<1)return;
  box(c,x-r+1,y,2*r-1,1,color);
  box(c,x,y-r,1,2*r+1,color);box(c,x,y,1,1,"#ffffff");
}
export function label(c:Ctx,text:string,x:number,y:number,color:string,edge="",strong=true){
  const left=round(x-textWidth(text,strong)/2);
  if(edge){
    c.fillStyle=edge;
    letterPixels(text,left,y,(u,v)=>c.fillRect(u-1,v-1,3,4),strong);
  }
  c.fillStyle=color;
  letterPixels(text,left,y,(u,v)=>c.fillRect(u,v,1,1),strong);
}
export function arrow(c:Ctx,x:number,y:number,way:"right"|"up"|"down",color="#ffe34d") {
  const dot=(i:number,j:number,ink:string)=>{
    if(way==="right")box(c,x+i,y+j,1,1,ink);
    else box(c,x+j,y+i*(way==="up"?-1:1),1,1,ink);
  };
  for(let k=0;k<=1;k++)for(let j=k-6;j<=6-k;j++){
    const n=abs(j);
    for(let i=n<=2-k?-6+k:-1+k;i<=6-k-n;i++)dot(i,j,k===0?"#3d1c49":j<0?"#fffbdf":color);
  }
}
export function plaque(c:Ctx,x:number,y:number,width:number,height:number,bg:string,edge="#392049") {
  for(let i=0;i<height;i++){
    const r=Math.max(0,3-i,4-height+i);
    box(c,x+r,y+i,width-2*r,2,edge);
    if(i>0&&i<height-1)box(c,x+r+1,y+i,width-2*r-2,1,bg);
  }
}
