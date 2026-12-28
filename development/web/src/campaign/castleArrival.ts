import type { Frame } from "./CrownCanvas";
import { ease, flare, pixel, pulse, scenery, texture } from "./crownArt";

const {min,max,round}=Math;
// The sky, airborne clouds and headland in castle-portrait.mjs are on
// separate planes. The camera tilts up the drive towards the turrets.
function approach({c,w,h,night}:Frame,t:number) {
  const art=texture(scenery.castle[+night]);
  if(!art.naturalWidth)return;
  const z=min(h/360,w/225),middle=round(w/2),rise=ease(t/1.88);
  const sky=max(w/1024,h/360),skyWidth=round(1024*sky);
  c.drawImage(art,0,0,1024,384,middle-round(skyWidth/2),-round((1-rise)*3*sky),skyWidth,round(384*sky));
  c.save();
  c.translate(middle,round(h-360*z));
  c.scale(z,z);
  function bank(x:number,y:number,layer:number,size=1) {
    const [u,v,width,height]=[[518,384,256,62],[514,458,190,55],[522,519,132,40]][layer];
    const drift=t*(layer===0?4.2:layer===1?2.8:1.5);
    c.drawImage(art,u,v,width,height,round(x+drift-width*size/2),round(y+rise*7-height*size/2),round(width*size),round(height*size));
  }
  bank(-183,49,0,.84);
  bank(207,45,1,.73);
  bank(-312,138,1);
  bank(-128,144,2,.76);
  bank(151,124,2);
  bank(319,189,0);
  bank(-335,232,0,1.1);
  bank(466,69,1);
  bank(-461,74,1);
  if(night)for(let i=0;i<12;i++) {
    const x=(i*127)%596-298,y=(i*59)%235+23;
    flare(c,x,y,2.6*pulse(((t+i*.49)%1.8)/1.8),"#ffe4b5");
  }
  const floor=round(-12+18*rise);
  c.drawImage(art,0,384,512,384,-256,floor,512,384);
  flare(c,14,floor+105,3.4*pulse((t-.95)/.53),"#fffbc0");
  c.restore();
}

export function report(frame:Frame,age:number,still:number) {
  const {c,w,h,motion}=frame;
  approach(frame,motion?age:still);
  if(motion && age<.28) {
    c.save();
    c.globalAlpha=1-ease(age/.28);
    pixel(c,0,0,"#0e0928",w,h);
    c.restore();
  }
}
