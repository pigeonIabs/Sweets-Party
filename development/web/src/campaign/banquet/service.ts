import {type Layout,type Ctx,type Pictures,cartPosition,blend,clamp,ease,envelope,flare,glow,paper,pic,pixel,print,pulse,rect,shadow,shatter,stamp,step,letterTarget} from './stage'
type Delivery={x:number,y:number,s:number,count:number,angle:number}
export type Cue={kind:'idle'|'raid'|'deal'|'snuck'|'blocked',age:number}
import {deeIdle,deeStand,deeWake,pickupTime} from '../deeIdle'
import {courierPosition,courierExit,courierMeter} from './courier'
import {atSlate,stepAway,dealTime,deskX,deskY,slate,label,writer,finishMark} from './chalk'
const {round,cos,sin,abs,PI,max}=Math

function ring(c:Ctx,x:number,y:number,r:number,ink:string) {
  for(let i=-r;i<=r;i++){
    const k=round(Math.sqrt(r*r-i*i))
    pixel(c,x-k,y+i,ink,2*k+1,1)
  }
}
function dish(c:Ctx,x:number,y:number){
  pixel(c,x-12,y+1,'#51162a',25,2)
  pixel(c,x-14,y-1,'#6d2832',29,3)
  pixel(c,x-13,y,'#f79937',27,2)
  pixel(c,x-13,y-1,'#fff599',27,1)
  pixel(c,x-4,y+1,'#ffe179',9,1)
}

// Paint at native pixel pitch, then scale once. Fractional monitor scales
// otherwise leave hairline gaps between the vertical stripes on the dome.
let cartArt:Ctx|undefined
function trolley(target:Ctx,a:Pictures,count:number,lift:number,t:number,roll:number){
  if(!cartArt){
    const sheet=document.createElement('canvas')
    sheet.width=74;sheet.height=62
    cartArt=sheet.getContext('2d')!
    cartArt.translate(40,60)
  }
  const c=cartArt
  c.clearRect(-40,-60,74,62)
  const line='#45142b',brass='#fcad39',ivory='#fff6b0',red='#b32844'
  for(const s of [-1,1]){
    const x=s*13
    ring(c,x,-4,5,line);ring(c,x,-4,4,brass);ring(c,x,-4,3,'#8d393c')
    const dx=2.5*cos(roll),dy=2.5*sin(roll)
    pixel(c,x+dx,-4+dy,brass);pixel(c,x-dx,-4-dy,brass)
    ring(c,x,-4,1,ivory);pixel(c,x-2,-7,ivory,3,1)
  }
  const bars=(x:number,y:number,w:number,inks:string[])=>inks.forEach((v,i)=>pixel(c,x,y+i,v,w,1))
  pixel(c,-24,-22,line,10,4);pixel(c,-23,-21,brass,9,1)
  ring(c,-24,-21,2,'#a04834');pixel(c,-25,-22,ivory,2,1)
  rect(c,-19,-20,38,13,line,2);rect(c,-18,-19,36,11,red,2)
  for(let x=-17;x<=17;x+=3)pixel(c,x,-18,'#8a173b',1,9)
  bars(-18,-10,36,['#ea7141',brass,'#832f31'])
  for(const s of [-1,1]){
    pixel(c,s*16-1,-20,brass,2,11);pixel(c,s*16,-19,ivory,1,9)
    ring(c,s*16,-14,2,'#ec6b34');ring(c,s*16,-14,1,ivory)
  }
  rect(c,-13,-20,26,13,line,3);rect(c,-12,-19,24,11,brass,3);rect(c,-11,-18,22,9,slate,2)
  bars(-21,-24,42,[line,ivory,brass,'#b3492d',line])
  if(count){
    bars(-10,-27,21,['#732b2d','#ffdc9b','#b47540'])
    glow(c,0,-28,16*lift,'#ffd457eb')
  }
  c.save()
  c.translate(-9*lift,-24-8*lift);c.rotate(-.47*lift)
  ring(c,0,-13,3,line);ring(c,0,-13,2,brass);pixel(c,-1,-14,ivory,2,1)
  for(let i=-15;i<=15;i++){
    const y=round(12*Math.sqrt(1-(i/15.2)**2))
    const col=i<-12?'#9e4a36':i<-10?'#eba23a':i<-5?'#ffe278':i<4?'#ffbe39':i<9?'#f18d2a':i<13?'#c45930':'#83313a'
    pixel(c,i,-y,line,1,y)
    pixel(c,i,-y+1,col,1,y-1)
    if(y>6)pixel(c,i,-y+1,'#ffe688')
    if(i>=-10&&i<=-6)pixel(c,i,3-y,ivory,1,3)
  }
  bars(-17,-3,35,[line,ivory,'#cb622d'])
  pic(c,a.star,0,-6,8,8,true)
  if((t+1)%6<.68)flare(c,-8,-8,2.7*pulse(((t+1)%6)/.68))
  c.restore()
  target.imageSmoothingEnabled=false
  target.drawImage(c.canvas,-40,-60)
}

export const landing=1.85
const cartScale=1.92
export function service(c:Ctx,l:Layout,a:Pictures,night:boolean,t:number,remaining:number,d:Delivery|undefined,cue:Cue,arrival:number,priorIdle:number,hover:boolean) {
  const {scale:z,service:y,boards}=l
  const x=cartPosition(l,arrival)
  const running=!!d&&cue.kind==='deal'
  const age=running?cue.age:99
  const lift=ease((age-.18)/.24)*(1-ease((age-.51)/.3))
  const home=x+70*z
  const dest=d??boards[0]
  const dir=dest.x>=home?1:-1
  // A seated guest on either side can order a replacement. The tray
  // travels beneath the correct slot before the card is tossed.
  const out=ease((age-.48)/.82),back=ease((age-2.01)/(atSlate-2.01))
  const away=ease((age-stepAway)/(dealTime-stepAway))
  const slateX=x+deskX*cartScale*z
  const way=blend(blend(blend(home,dest.x,out),slateX,back),home,away)
  const foot=y+deskY*cartScale*z*back*(1-away)
  const near=age>1.3&&age<1.93
  const takeoff=age>1.28&&age<1.55?pulse((age-1.28)/.27):0
  const jump=takeoff*z*8
  const moving=out>0&&out<1
  const writing=age>=atSlate&&age<stepAway
  const walking=age>=2.01&&age<dealTime&&!writing
  const bob=age>1.64&&age<2.01?pulse((age-1.64)/.37)*2:0
  const waking=cue.kind==='raid'||running
  const idle=t===0?'deeSway2':cue.kind==='idle'?deeIdle(cue.age):
    waking&&cue.age<pickupTime?deeWake(deeIdle(priorIdle),cue.age):deeStand(t)
  const overhead=cue.kind==='raid'&&t>0?courierPosition(l,cue.age,false).phase:0
  const duck=overhead>.21&&overhead<.53
  const carrier=age>=pickupTime&&age<1.54
  const run=step(t*14,8)
  const pose=carrier?(moving?'deeRun'+run:'deeCarry0'):
    walking||arrival<.92?'deeStep'+run:bob>1||duck?'deeDip':idle
  const face=walking?(age>=stepAway||dest.x<slateX?1:-1):age>=pickupTime&&age<2.01?dir:1
  shadow(c,way,foot,24*z-jump*.66,night)
  shadow(c,x,y,45*z,night)
  if(hover)glow(c,x,y-42*z,60*z,'#ffcb638c')
  c.save();c.translate(round(x),round(y));c.scale(z*cartScale,z*cartScale)
  trolley(c,a,running&&age<.38?d!.count:remaining,lift,t,(x-l.cart)/(9*z))
  label(c,d?.count??remaining,remaining,age)
  if(writing)writer(c,remaining,age)
  finishMark(c,age)
  c.restore()
  if(writing)return
  c.save();c.translate(round(way),round(foot-jump));c.scale(z*1.94,z*1.94)
  stamp(c,pose,0,0,1,face,0,false)
  const trayY=moving&&run%4===0?-24:-25
  if(carrier)dish(c,0,trayY)
  if(hover&&age>3)flare(c,9,-27,3)
  c.restore()


  if(!running||!d||age<.28)return
  const pass=ease((age-.28)/.26)
  const throwT=clamp((age-1.32)/(landing-1.32))
  const f=ease(throwT)
  const sway=carrier&&!near?sin(19*t)*.055:0
  const width=blend(34*z,dest.s,f)
  const cardX=blend(blend(x,way,pass),dest.x,f)
  const hand=y-jump+trayY*1.94*z-18*z
  const cardY=blend(blend(y-53*z,hand,pass)-18*z*pulse(pass),dest.y,f)-pulse(throwT)*l.lane*.53
  if(age<landing){
    const flip=cos(PI*ease((throwT-.15)/.75))
    c.save()
    c.translate(cardX,cardY);c.rotate(-dir*.24*pulse(throwT)+sway+d.angle*f)
    c.scale(max(.03,abs(flip))*max(.18,pass),max(.18,pass))
    paper(c,flip>0?a.back:a.front,0,0,width,3)
    c.restore()
    if(throwT>0)for(let i=0;i<5;i++){
      const phase=(i*.21+throwT*2)%1
      flare(c,cardX+sin(i*5)*(.14+phase*.5)*width,cardY+phase*width*.6,(1-phase)*5*pulse(throwT))
    }
  }else if(age<landing+.56){
    const q=(age-landing)/.56
    for(let i=0;i<10;i++) {
      const b=i*.2*PI,r=dest.s*(.55+.22*ease(q))
      flare(c,dest.x+r*cos(b),dest.y+r*sin(b),pulse(q)*(i%2?4:8))
    }
  }
}

export function sneak(c:Ctx,l:Layout,cue:Cue,night:boolean,caughtAt:number,reduced:boolean){
  const {scale:z}=l
  if(cue.kind!=='raid'&&cue.kind!=='snuck'&&cue.kind!=='blocked')return
  const {kind,age}=cue,intercept=kind==='blocked'
  const start=courierPosition(l,kind==='raid'?age:caughtAt,reduced)
  const runner=kind==='raid'?{...start,dir:-1}:courierExit(l,start,age,intercept)
  const {x,y,lift,dust,pose,dir}=runner
  shadow(c,x,l.service-3*z*lift,(25-13*lift)*z,night)
  if(dust>=0&&dust<.19){
    const q=dust/.19
    for(const side of [-1,1]){
      const x0=x+side*(15+17*q)*z
      const y0=l.service-(2+6*pulse(q))*z
      pixel(c,x0,y0,'#ffcf85',max(1,5*z*(1-q)),max(1,3*z*(1-q)))
      pixel(c,x0+4*side*z,y0-3*z,'#fff6ca',max(1,2*z*(1-q)))
    }
  }
  stamp(c,pose,x,y,2*z,dir,0,night)
  const f=kind==='raid'?0:ease(age/.54)
  const goal=letterTarget(l)
  const u=blend(start.x,goal.x,f)
  const v=blend(start.letterY,goal.y,f)-pulse(f)*44
  if(intercept)shatter(c,start.x,start.letterY,age/.52,1.2)
  else if(f<1){
    glow(c,u,v,42*z,'#ffe14499')
    if(kind==='raid'&&!reduced){
      const meter=courierMeter(l,start,age)
      const {left,top,width,height,remaining}=meter
      const ink='#481643',light='#fffcad',rim=max(1.5,2*z)
      for(let i=1;i<=4;i++){
        const tail=u+(24+i*9)*z
        if(tail<l.w)flare(c,tail,v+sin(11*age+i)*3*z,max(1,(3-i*.45)*z),light)
      }
      // Trace the envelope itself. The decorative Waddle Dees carry no timer.
      const w=20*z,h=13*z
      rect(c,u-w-2*rim,v-h-2*rim,2*w+4*rim,2*h+4*rim,ink,3*rim)
      rect(c,u-w-rim,v-h-rim,2*w+2*rim,2*h+2*rim,light,2*rim)
      rect(c,left,top,width,height,ink,3)
      rect(c,left+2,top+2,(width-4)*remaining,height-4,remaining<.25?'#ff957f':light,1)
    }
    envelope(c,{x:u,y:v},blend(z*2.16,goal.z*1.42,f))
  }else shatter(c,u,v,(age-.54)/.5,.83)
}
