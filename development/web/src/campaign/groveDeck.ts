import type { GroveScene } from "./groveScenery";

const { round, min, max, ceil } = Math;
export type CardBox = { x:number; y:number; width:number; height:number };

// Actor pixels run from the horizontal centre and the top of the last
// 174 rows. The taller canvas above those rows contains the tree canopy.
export function groveFrame(actors:HTMLCanvasElement) {
  const field=actors.getBoundingClientRect();
  const span=round(actors.width/2);
  const sx=field.width/actors.width,sy=field.height/actors.height;
  return {span,sx,sy,left:field.left+span*sx,top:field.bottom-174*sy};
}

// Both canvases use the same point on the cut surface, in actor pixels
// relative to the middle of the grove. Keep the deck on-screen on phones.
export function stumpPlace(span:number, scene:GroveScene) {
  const clearing = scene === "clearing";
  const size = min(1, max(.48, (span-118)/104));
  const outer = max((span+116)/2, span*.53);
  const opposite = scene==="innerRight" || scene==="outerRight" ? -1 : 1;
  // Leave room for the leaning pouch and its outward loop, including on
  // the mirrored picnic lawns. The actor canvas can be wider than the HUD.
  const inset = span - 82*size - 2;
  const seat = clearing || span<=440
    ? opposite*min(inset, max(span*.366,118+51*size))
    : min(inset, max(span*.86,outer+112));
  return { seat:round(seat), foot:clearing?155:150, size };
}

export type StumpDeck = CardBox & { ground:{x:number; y:number; size:number; side:number; span:number} };

// Rest the base on the turf, leaning the neck against the outer cut edge.
// Leave the count on the bark legible even on the mirrored picnic layouts.
export function stumpPouch(span:number,scene:GroveScene) {
  const {seat,foot,size}=stumpPlace(span,scene);
  const side=seat<0?-1:1;
  return {x:seat+side*round(40*size),y:foot+round(8*size),size:round(49*size),angle:-.235*side};
}

export function deckTop(span:number, scene:GroveScene, count:number):StumpDeck {
  const {seat,foot,size}=stumpPlace(span,scene);
  const width=round(40*size);
  const height=round(20*size);
  const layers=min(7,ceil(count/2));
  // The root comes out of bare lawn beyond the pouch, so neither the
  // card-dealing branch nor the branch carrying a drop grows through it.
  const side=seat<0?-1:1;
  const ground={x:seat+side*round(68*size),y:foot+round(6*size),size,side,span};
  return {x:seat,y:foot-round((35+layers*1.6)*size),width,height,ground};
}

export function drawPile(c:CanvasRenderingContext2D, span:number, scene:GroveScene, count:number,
  back:HTMLImageElement, night:boolean) {
  if(!count)return;
  const {seat,foot,size}=stumpPlace(span,scene);
  const {x,y,width,height}=deckTop(span,scene,count);
  const left=x-width/2,top=y-height/2;
  c.save();
  c.translate(left,top);
  const bottom=foot-round(34*size)-y;
  c.fillStyle="#411f37";
  c.fillRect(-1,-1,width+2,height+bottom+2);
  for(let j=bottom;j>0;j--){
    c.fillStyle=j%2 ? (night?"#cba291":"#ffe4b6") : "#945452";
    c.fillRect(0,j,width,height);
  }
  c.imageSmoothingEnabled=true;
  if(back.naturalWidth)c.drawImage(back,0,0,width,height);
  if(night){
    c.fillStyle="#47305837";
    c.fillRect(0,0,width,height);
  }
  c.restore();
  // The cut face stays visible as the pile gets thinner.
  const label=size<.8 ? String(count) : count+" Left";
  c.save();
  c.font="900 "+max(9,round(11*size))+"px Nunito, sans-serif";
  c.textAlign="center";
  c.textBaseline="middle";
  c.lineJoin="round";
  c.lineWidth=3;
  c.strokeStyle="#351732";
  c.fillStyle="#fff2b5";
  const centre=seat-Math.sign(seat)*round(3*size);
  c.strokeText(label,centre,foot-round(13*size),max(14,round(36*size)));
  c.fillText(label,centre,foot-round(13*size),max(14,round(36*size)));
  c.restore();
}
