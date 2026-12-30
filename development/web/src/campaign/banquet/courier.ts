import type {Layout} from './stage'
import {blend,clamp,ease,step} from '../crownMotion'

export const raidTime=4.6
const crouch=.11,flight=.82,land=.12

export type Run={round:number,start:number,end?:number}

// Count visible play time only. Keep this clock across deals and tab changes.
export type Crossing=Run & {time:number,pending?:boolean}
export function advanceCourier(run:Crossing,delta:number,paused:boolean){
  if(paused || run.pending)return false
  const before=run.time-run.start
  run.time+=Math.max(0,Math.min(100,delta))
  return run.end===undefined && before<raidTime*1000 && run.time-run.start>=raidTime*1000
}

// A late result must not summon the messenger back into view.
export function courierFrame(run:Run|undefined,now:number,hit:boolean){
  if(!run)return
  const elapsed=Math.max(0,((run.end??now)-run.start)/1000)
  if(elapsed>=raidTime)return
  if(run.end===undefined)return {elapsed,kind:'raid' as const,age:elapsed}
  const age=Math.max(0,(now-run.end)/1000)
  if(age<=1.1)return {elapsed,kind:hit?'snuck' as const:'blocked' as const,age}
}

// Leave the same clearance around the cart at every aspect ratio. The
// two stretches of running share the time left over from a single jump.
export function route(l:Layout){
  const z=l.scale,start=l.w+48*z,end=-48*z
  const takeoff=l.cart+170*z,landing=l.cart-108*z
  const run=raidTime-crouch-flight-land
  const bend=run*(start-takeoff)/(start-takeoff+landing-end)
  const up=bend+crouch,down=up+flight
  return {start,takeoff,landing,end,bend,up,down,away:down+land}
}

function leap(l:Layout,r:ReturnType<typeof route>,phase:number){
  const lift=4*phase*(1-phase)
  const x=blend(r.takeoff,r.landing,blend(phase,ease(phase),.4))
  return {x,y:l.service-112*l.scale*lift,lift}
}

// The invitation, hit target and interrupted flight all sample this pose.
export function courierPosition(l:Layout,age:number,reduced:boolean){
  const r=route(l)
  const phase=reduced?0:clamp((age-r.up)/flight)
  const air=phase>0&&phase<1
  const low=!reduced&&!air&&age>=r.bend&&age<r.away
  const p=leap(l,r,phase)
  if(reduced)p.x=blend(r.start,r.takeoff,.72)
  else if(age<r.bend)p.x=blend(r.start,r.takeoff,clamp(age/r.bend))
  else if(age>=r.away)p.x=blend(r.landing,r.end,clamp((age-r.away)/(raidTime-r.away)))
  const stride=step(age*15,8)
  const still=reduced
  const pose=still?'deeCarry0':low?'deeCrouch':air?'deeLeap'+Number(phase>.54):'deeRun'+stride
  const hands=low?21:!air&&!still&&stride%4===0?24:25
  return {...p,phase,pose,letterY:p.y-(hands*2+12)*l.scale,
    dust:reduced?-1:age-r.down}
}

// The same visible-time clock drives the deadline and the moving meter.
// Keep the cue in view while the courier enters from the right edge.
export function courierMeter(l:Layout,p:{x:number,letterY:number},age:number){
  const width=Math.max(40,Math.min(88,58*l.scale)),height=Math.max(6,Math.min(12,9*l.scale))
  const left=Math.max(4,Math.min(l.w-width-4,p.x-width/2))
  const top=Math.max(3,p.letterY-19*l.scale-height-4)
  return {left,top,width,height,remaining:clamp(1-age/raidTime)}
}

export function courierTarget(l:Layout,age:number){
  const p=courierPosition(l,age,false)
  const meter=courierMeter(l,p,age)
  const top=Math.min(p.letterY-19*l.scale,meter.top),bottom=p.y+5*l.scale
  const half=Math.max(24,38*l.scale),height=Math.max(48,bottom-top)
  const left=Math.min(p.x-half,meter.left),right=Math.max(p.x+half,meter.left+meter.width)
  return {left,top:(top+bottom-height)/2,width:Math.max(48,right-left),height}
}

// A caught messenger bounces back to the near side of the arc. If he
// already got through, let momentum take him to the far side. Neither
// case should freeze him in the air or send him back through the server.
export function courierExit(l:Layout,from:ReturnType<typeof courierPosition>,age:number,blocked:boolean){
  const air=from.lift>0
  const right=air?blocked&&from.phase<.5:from.phase===0
  const dir=right?1:-1
  const phase=clamp(from.phase-dir*age/.66)
  const p=air?leap(l,route(l),phase):{x:from.x,y:from.y,lift:0}
  const touchdown=air ? .66*(right?from.phase:1-from.phase) : 0
  const grounded=age-touchdown
  const depart=air ? .075 : blocked ? .17 : .28
  const exit=ease((grounded-depart)/(1-touchdown-depart))
  const x=blend(p.x,right?l.w+36*l.scale:-36*l.scale,exit)
  const pose=grounded<0?'deeStep4':grounded<depart?'deeDip':'deeStep'+step(grounded*16,8)
  return {...p,x,pose,dir,dust:air?grounded:-1}
}
