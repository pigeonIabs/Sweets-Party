import type { SpellKind } from "../game/voidMagic";
import { clips } from "./art/magolor.json";

export const STAGE = [720,408] as const;
export const FRAME = [352,264] as const;
export const FIRST_FOLD = 1.96;
export const INTERVAL = .85;
export const REVEAL = FIRST_FOLD + 2*INTERVAL + .84;
export const ANSWER_AT = 1.38;
export const ENTRY_END = REVEAL + 1.48;
export const AWAKEN = 1.12;
export type Pose = SpellKind | "entrance" | "call" | "idle" | "take" | "attack" | "hurt" | "awaken" | "counter" | "win" | "loss" | "draw";
type Clip = Exclude<keyof typeof clips,"look" | "shine">;
export const clamp = (n:number) => Math.max(0,Math.min(1,n));
export const ease = (n:number) => clamp(n)**2*(3-2*clamp(n));
const anchors = [[0,0,1.17],[-167,-32,.97],[169,12,1.035],[0,-17,1.28]];
const base = { x:0, y:0, zoom:1, opacity:1 };
const at = (clip:Clip, frame:number, placement=base) => ({
  clip, frame:Math.min(clips[clip].length-1, Math.max(0,frame)), ...placement,
});
function hover(seconds:number) {
  return { ...base, clip:"idle" as const, frame:Math.max(0,seconds)*60 % clips.idle.length };
}

// Keep the door and audio cues on the original timeline. Both warps
// already contain the hand cross, squash, stretch and release in the rig.
function entrance(age:number) {
  const hop = Math.min(2,Math.max(0,Math.floor((age-FIRST_FOLD)/INTERVAL)));
  const t = age-FIRST_FOLD-hop*INTERVAL;
  const arrival = t>=.422;
  const [x,y,zoom] = anchors[hop+Number(arrival)];
  const placement = { x,y,zoom,opacity:ease(age/.73) };
  if (t<0) return at("idle",age/FIRST_FOLD*100,placement);
  if (t<.373) return at("in",t/.373*(clips.in.length-1),placement);
  if (!arrival) return at("in",clips.in.length-1,{ ...placement,opacity:0 });
  if (t<.738) return at("out",(t-.422)/.316*(clips.out.length-1),placement);
  return { ...hover(t-.738), ...placement };
}

// Battle clips contain sampled poses, not one sprite per 60 Hz source frame.
// Keep the release on the same wrist pose at every playback speed.
const casts = {
  beam: { release:19, fps:40 },
  vortex: { release:21, fps:24 },
  thorns: { release:24, fps:36 },
};
export function releaseTime(kind:SpellKind,index=0) {
  const {release,fps}=casts[kind];
  return release/fps + (kind==="thorns" ? index*.051 : 0);
}
export function releasePoint(kind:SpellKind,index=0) {
  const frame = Math.floor(releaseTime(kind,index)*casts[kind].fps);
  const [,,,,,,lx,ly,rx,ry]=clips[kind][frame];
  if (kind==="thorns") return index%2 ? [rx,ry] : [lx,ly];
  return [(lx+rx)/2,(ly+ry)/2];
}

export const gestures = { take:1.36, hurt:1.2, attack:1.2, roar:1.42 };

// Several AI picks can arrive within one windup. Let one gesture cover the
// burst, and never replace a score reaction with a routine pickup.
export function canStartPickup(pose:Pose,age:number) {
  if (pose==="take" || pose==="hurt" || pose==="attack") return age>=gestures[pose];
  return true;
}

export function samplePose(pose:Pose,time:number,age:number,motion:boolean) {
  if (!motion) return at("idle",0,pose==="entrance" || pose==="call"?{...base,zoom:1.28}:base);
  if (pose==="call") {
    // In the campaign, hold Magolor in view while he answers Kirby.
    // The Crown takes over just as the title comes up.
    const dt=age-REVEAL;
    const p={...base,zoom:1.13+.15*ease((dt+.08)/.28),opacity:ease(age/ANSWER_AT)};
    if (dt>=0 && dt<AWAKEN) return at("roar",dt/AWAKEN*(clips.roar.length-1),p);
    return {...hover(time),...p};
  }
  if (pose==="entrance") return entrance(age);
  if (pose==="idle" || age<0) return hover(time);
  if (pose==="win" || pose==="draw") return at("fall",age*60);
  if (pose==="counter" && age<.30) return hover(time);
  if (pose==="beam" || pose==="vortex" || pose==="thorns") {
    const fps=casts[pose].fps;
    const duration=clips[pose].length/fps;
    return age<duration ? at(pose,age*fps) : hover(age-duration);
  }
  const t = pose==="counter" ? age-.30 : age;
  const clip = pose==="counter" ? "hurt" : pose==="loss" || pose==="awaken" ? "roar" : pose;
  const duration = pose==="awaken" ? AWAKEN : gestures[clip];
  if (t>=duration) return hover(t-duration);
  // The opening two-handed scoop was sampled more sparsely than the toss.
  if (clip==="take") return at(clip,t<.5 ? t*20 : 10+(t-.5)*26/(duration-.5));
  return at(clip,t/duration*clips[clip].length);
}

// Only count quiet time. A reaction cancels the current accent without
// scheduling a second glance or flash as soon as the reaction ends.
export function accents(random=Math.random) {
  const between=(a:number,b:number)=>a+(b-a)*random();
  let gaze=between(30,50), flash=between(50,80), last=0, side=0;
  let dx=0,dy=0,rise=0,hold=0,fall=0,duration=0,elapsed=0;
  return (time:number,idle:boolean,soul:boolean) => {
    const dt=Math.max(0,Math.min(.18,time-last));
    last=time;
    if (!idle) { duration=rise=0; return -1; }
    if (soul) gaze-=dt;
    flash-=dt;
    if (soul && gaze<=0) {
      duration=0;
      side=side && random()<.72 ? -side : random()<.5 ? -1 : 1;
      dx=side*Math.floor(side<0 ? between(3,5) : between(5,7));
      dy=side<0 ? 2 : Math.floor(between(1,3));
      rise=between(.128,.185); hold=between(.47,1.04); fall=between(.17,.24);
      elapsed=0;
      gaze=rise+hold+fall+between(30,50);
      flash=Math.max(flash,rise+hold+fall+15);
    } else if (flash<=0) {
      elapsed=rise=0;
      duration=between(.285,.36);
      flash=duration+between(50,80);
      gaze=Math.max(gaze,duration+15);
    }
    elapsed+=dt;
    if (elapsed<duration) return clips.shine[Math.floor(elapsed/duration*clips.shine.length)];
    if (soul && rise && elapsed<rise+hold+fall) {
      const u=ease(elapsed/rise)-ease((elapsed-rise-hold)/fall);
      return clips.look[Math.round(dy*u)*11+Math.round(dx*u)+4];
    }
    return -1;
  };
}
