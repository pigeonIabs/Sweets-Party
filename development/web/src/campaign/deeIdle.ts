import strip from "./deeIdleFrames.json";

// Each key holds [milliseconds, strip column]. Resolve the frame names once,
// then sample by elapsed time so skipped renders never shift the loop.
function clip(...sections:number[][][]) {
  let duration=0;
  const keys=sections.flat().map(([hold,index])=>{
    duration+=hold;
    return {end:duration, pose:"dee"+strip.names[index]};
  });
  function at(ms:number) {
    let lo=0,hi=keys.length-1;
    while(lo<hi){
      const mid=(lo+hi)>>>1;
      if(ms<keys[mid].end)hi=mid;
      else lo=mid+1;
    }
    return keys[lo].pose;
  }
  return {duration,at};
}

const standing=clip(strip.opening,strip.middle,strip.closing);
const full=clip(strip.opening,strip.longRest,strip.middle,strip.shortRest,strip.closing);
const shortBreak=clip(strip.shortRest),longBreak=clip(strip.longRest);
const neutral="deeSway2";

function loop(sequence:ReturnType<typeof clip>,t:number,offset:number) {
  if(t<=0)return neutral;
  return sequence.at(Math.floor((t+offset)*1000+1e-6)%sequence.duration);
}

// Couriers who must stay on their feet use just the standing passages.
export function deeStand(t:number,offset=0) {
  return loop(standing,t,offset);
}

export function deeIdle(t:number,offset=0) {
  return loop(full,t,offset);
}

// Scripted breaks have their own deadlines. Keep the sit and rise at their
// original speed and fit the seated portion into the available pause.
export function deeRest(age:number,duration:number) {
  if(age<0||age>=duration)return neutral;
  const sequence=duration<3?shortBreak:longBreak;
  const length=duration*1000, elapsed=age*1000;
  const edge=Math.min(420,length/2);
  if(elapsed<edge)return sequence.at(elapsed);
  if(length-elapsed<=edge)return sequence.at(sequence.duration-(length-elapsed));
  return sequence.at(edge+(elapsed-edge)*(sequence.duration-2*edge)/(length-2*edge));
}

// The picnic guest is Waddle Doo. Its single-eye poses keep their own clock.
export function picnicPose(t:number) {
  const age=(Math.max(0,t)+.94)%6.4;
  const edge=Math.min(age,6.4-age);
  if(edge<.74)return "dooSit0";
  if(edge<.94)return "dooSettle";
  const breath=(age-.94)%2.63;
  if(breath>1.21&&breath<1.34)return "dooRelaxBlink";
  return breath>.94&&breath<2.17?"dooRelax1":"dooRelax0";
}

// Start from the interrupted pose. Never sit down farther to begin a pickup.
export const pickupTime=.21;
const rise=[
  {pose:"deeTuck", until:.21}, {pose:"deeBend", until:.20},
  {pose:"deeLower", until:.185}, {pose:"deePlant", until:.17},
  {pose:"deeFold", until:.16}, {pose:"deeSit0", until:.13},
  {pose:"deeSettle", until:.09}, {pose:"deeTip", until:.055},
];
export function deeWake(from:string,age:number) {
  if(age>=pickupTime)return neutral;
  const start=from.startsWith("deeRelax")?rise.length:
    rise.findIndex(frame=>frame.pose===(from.startsWith("deeSit")?"deeSit0":from));
  if(start<0)return age<.13?from:neutral;
  if(age<.025)return from;
  let next=rise.length-1;
  while(next>0&&age>=rise[next].until)next--;
  return next>=start?from:rise[next].pose;
}

function blinking(t:number){
  const eye=t%8.57;
  return (eye>1.38 && eye<1.51)||(eye>4.83 && eye<4.96)||(eye>5.08 && eye<5.18);
}

export function deeLetter(t:number){
  const glance=t%7.8;
  return blinking(t)?"deeLetter1":
    glance>2.65&&glance<3.41?"deeLetter2":"deeLetter0";
}

// The travelling letter starts at the seal on the waiting courier's sprite.
export function heldLetter(hands:{x:number;y:number}, scale:number){
  return {x:hands.x+3*scale,y:hands.y+22*scale};
}
