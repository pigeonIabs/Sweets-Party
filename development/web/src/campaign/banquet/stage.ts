import {clamp, ease, flare, glow, loop, pixel, shadow, stamp, step, king, knight, escargoon, pulse, blend, shatter, envelope} from '../crownArt'
export {clamp, ease, flare, glow, loop, pixel, shadow, stamp, step, king, knight, escargoon, pulse, blend, shatter, envelope}
export type Ctx=CanvasRenderingContext2D
export type Pictures=Record<string,HTMLImageElement>
export type Box={x:number,y:number,w:number,h:number}
export type Board={x:number,y:number,s:number}
export type Layout={w:number,ui:number,lane:number,cart:number,scale:number,service:number,boards:Board[]}
const {min,PI}=Math
export function cartPosition(l:Layout,age:number){
  const travel=min(123*l.scale,l.cart-54*l.scale)
  return l.cart-travel*(1-ease(age/.92))+5*l.scale*pulse((age-.92)/.26)
}
export function letterTarget(l:Layout){
  const b=l.boards[1], z=min(l.ui,b.s/213)
  return {x:b.x-10*z,y:b.y+b.s*.361,z}
}
export function rect(c:Ctx,x:number,y:number,w:number,h:number,ink:string,r=0) {
  c.fillStyle=ink
  if(!r){c.fillRect(x,y,w,h);return}
  c.beginPath()
  c.roundRect(x,y,w,h,r)
  c.fill()
}
export function ellipse(c:Ctx,x:number,y:number,w:number,h:number,ink:string){
  c.fillStyle=ink;c.beginPath();c.ellipse(x,y,w,h,0,0,2*PI);c.fill()
}
export function print(c:Ctx,s:string,x:number,y:number,size:number,ink='#fff7da',align:CanvasTextAlign='center',line=0,stroke='#35122a',cap?:number){
  c.save()
  c.font='700 '+size+'px Fredoka, sans-serif'
  c.textAlign=align;c.textBaseline='middle';c.lineJoin='round'
  if(line){c.strokeStyle=stroke;c.lineWidth=line;c.strokeText(s,x,y,cap)}
  c.fillStyle=ink;c.fillText(s,x,y,cap);c.restore()
}
export function pic(c:Ctx,img:HTMLImageElement,x:number,y:number,w:number,h=w,sharp=false) {
  if(!img?.naturalWidth)return
  c.imageSmoothingEnabled=!sharp
  c.drawImage(img,x-w/2,y-h/2,w,h)
  c.imageSmoothingEnabled=false
}
// A single draw from the actual translucent art casts the shadow. No
// rectangle or inferred corner radius, including on the printed cards.
export function paper(c:Ctx,img:HTMLImageElement,x:number,y:number,s:number,depth:number) {
  c.save()
  const d=depth*c.getTransform().a
  c.shadowBlur=1.4*d
  c.shadowOffsetY=.87*d
  c.shadowColor='rgba(36, 5, 30, .48)'
  pic(c,img,x,y,s)
  c.restore()
}

