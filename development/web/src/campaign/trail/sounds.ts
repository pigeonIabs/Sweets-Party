import type { Cue } from "./tour";

// Short, single accents for motion. A held jump already has a takeoff
// sound and holding inhale shouldn't replay a tune.
export const defaultVolume=20;
export type Voice={notes:number[],peak:number,tail:number,spacing:number};
export const voices:Record<Exclude<Cue,"wet">,Voice|undefined>={
  float:undefined,inhale:undefined,knock:undefined, // The campaign supplies the recorded knock.
  jump:{notes:[294],peak:.026,tail:.11,spacing:0},
  land:{notes:[123],peak:.018,tail:.085,spacing:0},
  splash:{notes:[196],peak:.021,tail:.1,spacing:0},
  star:{notes:[784],peak:.029,tail:.16,spacing:0},
  apple:{notes:[392,587],peak:.033,tail:.17,spacing:.085},
  door:{notes:[330,494],peak:.034,tail:.2,spacing:.1},
  clear:{notes:[330,392,494],peak:.044,tail:.23,spacing:.11},
  gate:{notes:[130],peak:.032,tail:.14,spacing:0},
  open:{notes:[392,587,784],peak:.042,tail:.32,spacing:.13},
  warp:{notes:[523,392,330],peak:.038,tail:.22,spacing:.1},
  finish:{notes:[392,494,659],peak:.04,tail:.24,spacing:.11},
};
export const onset=.018;
export const wetGain=(volume:number)=>Math.sqrt(volume/100);

export class MapMix {
  private last=new Map<Cue,number>();
  private lastMove=-Infinity;
  accept(cue:Cue,time:number){
    if(cue!=="wet"&&!voices[cue])return false;
    const move=cue==="land"||cue==="jump"||cue==="splash";
    if(move&&time-this.lastMove<.13)return false;
    if(time-(this.last.get(cue)??-Infinity)<(cue==="star"?.105:.12))return false;
    if(move)this.lastMove=time;
    this.last.set(cue,time);
    return true;
  }
}
