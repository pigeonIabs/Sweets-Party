import { clips, sheet } from "./art/magolor.json";
import { accents, ease, samplePose, STAGE, FRAME, type Pose } from "./soulMotion";

export { ENTRY_END, FIRST_FOLD, INTERVAL, REVEAL, STAGE, FRAME, type Pose } from "./soulMotion";

// The HUD has extra transparent space for the low swing in Damage.
// 320 logical pixels across keeps the sprite grid at 3x in its backing store.
export const HUD_SIZE = 320;
export const HUD_LIFT = 8;
const layers = new WeakMap<CanvasRenderingContext2D, {
  field: CanvasRenderingContext2D;
  accent: ReturnType<typeof accents>;
}>();

function layerFor(ctx:CanvasRenderingContext2D) {
  let layer=layers.get(ctx);
  if (!layer) {
    const canvas=document.createElement("canvas");
    canvas.width=288;
    canvas.height=216;
    const field=canvas.getContext("2d")!;
    field.imageSmoothingEnabled=false;
    layer={ field, accent:accents() };
    layers.set(ctx,layer);
  }
  return layer;
}

export function paintSoul(ctx:CanvasRenderingContext2D, atlas:HTMLImageElement, pose:Pose,
  time:number, age:number, soulForm:boolean, night:boolean, motion:boolean) {
  const { width,height }=ctx.canvas;
  ctx.clearRect(0,0,width,height);
  const sample=samplePose(pose,time,age,motion);
  const { clip,frame,zoom,opacity }=sample;
  if (!opacity) return;
  const { field,accent }=layerFor(ctx);
  const idle=clip==="idle", intro=pose==="entrance" || pose==="call";
  const broken=pose==="win" || pose==="draw";
  const defeat=broken && motion ? ease(age/1.27) : 0;
  if (defeat===1) return;
  const index=Math.floor(frame);
  // Each record has a range of tightly cropped rectangles for the complete
  // pose, then the first-form face patch, registration, and projected wrists.
  const [start,patch,end,x,y,scale]=clips[clip][index];
  field.clearRect(0,0,288,216);
  let upper=216, lower=0;
  function stamp(i:number) {
    const [u,v,w,h,sx,sy]=sheet[i];
    upper=Math.min(upper,v);
    lower=Math.max(lower,v+h);
    field.drawImage(atlas,sx,sy,w,h,u,v,w,h);
  }
  for(let i=start;i<patch;i++) stamp(i);
  const eyes=!soulForm ? 1 : pose==="awaken" && motion ? 1-ease((age-.42)/.24) : 0;
  if (eyes>0) {
    field.globalAlpha=eyes;
    for(let i=patch;i<end;i++) stamp(i);
    field.globalAlpha=1;
  }
  const extra=accent(time,motion && idle && !intro && !broken,soulForm);
  if (extra>=0) stamp(extra);

  // Keep impact feedback attached to the moving silhouette, including cuffs.
  const flash=clip==="hurt" ? .54*(1-ease(frame/18)) : clip==="fall" ? .6*(1-ease(frame/12)) : 0;
  const shade=intro && motion ? Math.max(1-ease((age-.33)/.55),
    clip==="in" ? .53*ease(frame/8) : clip==="out" ? .53*(1-ease(frame/14)) : 0) : 0;
  if (flash || shade) {
    field.save();
    field.globalCompositeOperation="source-atop";
    field.globalAlpha=flash || shade;
    field.fillStyle=flash ? "#ffd3ce" : night ? "#080917" : "#110821";
    field.fillRect(0,0,288,216);
    field.restore();
  }

  // The idle frames are registered to the eye. Apply the continuous hover
  // to the entire sprite after assembly, so all parts share one pixel grid.
  const hover=idle ? y+(clips.idle[(index+1)%clips.idle.length][4]-y)*(frame-index) : y;
  const stage=intro && width*STAGE[1]===height*STAGE[0];
  const hud=width===height;
  const unit=stage ? width/STAGE[0] : width/FRAME[0];
  // At the side doors only the extreme stretched frames need fitting.
  // Scale their registration and artwork together to preserve the fold axis.
  const fit=clip==="in" || clip==="out" ? Math.min(1,1.12/scale) : 1;
  const grid=unit*zoom*fit*(hud ? FRAME[0]/HUD_SIZE : stage ? 1.1 : 1);
  const lift=hud ? HUD_LIFT : stage ? 10 : clip==="hurt" || clip==="fall" ? 27 : 0;
  const px=width/2+sample.x*unit+x*grid;
  let offset=hover-lift-21*defeat;
  if (hud && !broken && !idle) {
    // Leave room for the raised crown and low recoil without shrinking
    // the sprite. Spell release poses already fit inside these bounds.
    offset=Math.max(-105-(upper-108)*scale, Math.min(116-(lower-108)*scale,offset));
  }
  const py=height/2+sample.y*unit+offset*grid;
  const w=288*scale*grid, h=216*scale*grid;
  const left=Math.round(px-w/2),top=py-h/2;
  ctx.save();
  ctx.imageSmoothingEnabled=false;
  if (broken && motion) {
    // Preserve the Void's closing tear after the model's defeat recoil.
    ctx.globalAlpha=1-ease((defeat-.55)/.45);
    for (let i=0;i<288;i+=4) {
      const split=(1+Math.sin(i*.32))*.5;
      const depth=1-ease((defeat-split*.33)/.56);
      ctx.drawImage(field.canvas,i,0,4,216,Math.round(px+(i-144)*depth*w/288),
        Math.round(top-defeat*split*46*grid),w/72,h);
    }
  } else if (idle && motion) {
    const row=Math.floor(top), f=top-row;
    ctx.globalAlpha=opacity*(1-f);
    ctx.drawImage(field.canvas,left,row,w,h);
    if (f>0) {
      ctx.globalCompositeOperation="lighter";
      ctx.globalAlpha=opacity*f;
      ctx.drawImage(field.canvas,left,row+1,w,h);
    }
  } else {
    ctx.globalAlpha=broken ? .28 : opacity;
    ctx.drawImage(field.canvas,left,Math.round(top),w,h);
  }
  ctx.restore();
}
