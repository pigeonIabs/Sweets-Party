import { clamp, diameter, lens, smooth, tableCenter, tablePlane, type Pose } from "./projection"
import layout from "./layout.json"

const [tx,ty,tz]=layout.table
const cue=(time:number,start:number,end:number)=>smooth(clamp((time-start)/(end-start)))
const mix=(a:number,b:number,t:number)=>a+(b-a)*t

// The same deck face is printed in the room and on the playable stack.
export const sweetStack=[-.134,-.306,.098,-.14]

export const tableMs=1190
const firstFlip=480, flipGap=55, flipDuration=310
export const draftMs=firstFlip+2*flipGap+flipDuration

// Deal left to right, then turn each card once it's in front of the player.
// The last flip ends at identity on the frame that enables the buttons.
export function draftPose(index:number,ms:number) {
  const start=index*105
  const draw=cue(ms,start,start+370)
  const flipStart=firstFlip+index*flipGap
  const flip=cue(ms,flipStart,flipStart+flipDuration)
  return {draw,flip,lift:4*draw*(1-draw),turn:4*flip*(1-flip)}
}

// Work in table diameters, with +Y towards the near edge. The market takes
// the inside line and the player's board swings around it on the near side.
export function flightPose(home:number[],end:number[],index:number,t:number) {
  const market=index===0, player=index===1, deck=index===-1
  const delay=index>2 ? Math.min(.12,(index-2)*.023) : 0
  const p=deck ? cue(t,.135,.75) : market ? cue(t,.15,.69) : player ? cue(t,.17,.79)
    : cue(t,.16+delay,.64+delay)
  const arc=4*p*(1-p)
  const x=mix(home[0],end[0],p), y=mix(home[1],end[1],p)
  const bendX=deck ? .106 : market ? -.034 : player ? .036 : .008
  const bendY=deck ? .055 : market ? -.046 : player ? .061 : index===2 ? -.022 : -.071
  const width=mix(home[2],end[2],p)
  const angle=mix(home[3],end[3],p)+(market ? -.085 : deck ? .22 : 0)*arc
  const lift=(player ? .115 : deck ? .14 : .068)*arc
  return {x:x+bendX*arc,y:y+bendY*arc,width,angle,lift,bank:arc*(player ? -.12 : .085),
    z:(deck ? .0524 : .0154)*(1-p)+lift}
}

// Project each moving face through the room camera, then undo the common
// table projection and the parent seat transform. The local transform reaches
// identity at touchdown, leaving the table's perspective intact.
function project(camera:ReturnType<typeof lens>,pose:ReturnType<typeof flightPose>,
  local:DOMMatrix,width:number) {
  const {x,y,z,bank}=pose
  const unit=diameter*pose.width/width
  const c=Math.cos(pose.angle)*unit,s=Math.sin(pose.angle)*unit
  const m=camera.plane([[tx+x*diameter,ty-y*diameter,tz+z],
    [c*Math.cos(bank),-s*Math.cos(bank),unit*Math.sin(bank)],[-s,-c,0]])
  // Keep perspective in W, but flatten depth within the board's stacking context.
  const f=1/m.m44
  const plane=new DOMMatrix([m.m11*f,m.m12*f,0,m.m14*f, m.m21*f,m.m22*f,0,m.m24*f,
    0,0,1,0, m.m41*f,m.m42*f,0,1])
  return local.multiply(plane)
}

export function tableDeal(app:HTMLElement,home:number[][],end:Pose,w:number,h:number) {
  const table=app.querySelector<HTMLElement>(".adaptive-table")
  if(!table || app.matches("[data-story-table],[data-void],[data-crown]")) return
  const market=table.querySelector<HTMLElement>(".ct .c1c")
  const player=table.querySelector<HTMLElement>(".cu .ch")
  const rivals=Array.from(table.querySelectorAll<HTMLElement>(".adaptive-opponent-position .ch")).reverse()
  const deck=table.querySelector<HTMLElement>(".sweets-deck__stack")
  if(!market || !player || !rivals.length) return
  const size=diameter*end[6]/end[3]
  const nodes=[market,player,...rivals]
  if(deck) nodes.push(deck)
  const plane=new DOMMatrix().translate(0,end[7]).multiply(new DOMMatrix(tablePlane(end))).translate(0,-end[7])
  const inverse=plane.inverse()
  table.style.transform="none"
  const flights=nodes.flatMap((node,i)=>{
    const rect=node.getBoundingClientRect()
    if(!rect.width || !rect.height) return []
    const index=node===deck ? -1 : i
    const seat=node.closest(".adaptive-opponent-position")
    const transform=seat && getComputedStyle(seat).transform
    const matrix=transform && transform!=="none" ? new DOMMatrixReadOnly(transform) : null
    const angle=matrix ? Math.atan2(matrix.b,matrix.a) : 0
    const css=getComputedStyle(node)
    const width=parseFloat(css.width), height=parseFloat(css.height)
    const scale=rect.width/(width*Math.abs(Math.cos(angle))+height*Math.abs(Math.sin(angle)))
    const cx=rect.x+(rect.width-w)/2, cy=rect.y+(rect.height-h)/2
    const goal=[cx/size,(cy-tableCenter(end))/size,width*scale/size,angle]
    const origin=index<0 ? sweetStack : home[Math.min(2,index)]
    const local=new DOMMatrix().scale(1/scale).rotate(-angle*180/Math.PI).translate(-cx,-cy).multiply(inverse)
    return [{node,index,origin,goal,local,width}]
  })
  table.style.removeProperty("transform")
  const stack=deck?.getBoundingClientRect()
  const choices=Array.from(app.querySelectorAll<HTMLElement>(".c1z .cn"),card=>{
    const box=card.getBoundingClientRect()
    const dx=(stack ? stack.x+stack.width/2 : w/2)-box.width/2-box.x
    const dy=(stack ? stack.y+stack.height/2 : h*.8)-box.height/2-box.y
    // The square print is contained in a slot that can be taller or wider.
    const side=Math.min(box.width,box.height)
    const scale=stack?.width && side ? stack.width/side : .36
    return {card,dx,dy,scale,side}
  })
  // CPU choices can arrive during the flight, so animate their stable slots.
  const chips=Array.from(table.querySelectorAll<HTMLElement>(".c4 > .token-button"))
  const slots=Array.from(table.querySelectorAll<HTMLElement>(".c11"))
  const pieces=[...chips,...slots]
  let settled=false
  app.dataset.dealing=""
  return {
    draft:choices.length>0,
    draw(camera:ReturnType<typeof lens>,t:number,ms?:number) {
      if(ms!==undefined){
        app.style.setProperty("--draft",String(cue(ms,250,660)))
        for(const [i,{card,dx,dy,scale,side}] of choices.entries()){
          const {draw,flip,lift,turn}=draftPose(i,ms)
          card.style.visibility=draw ? "visible" : "hidden"
          if(!draw) continue
          const x=dx*(1-draw), y=dy*(1-draw)-side*(.18*lift+.04*turn)
          const size=mix(scale,.92,draw)+.08*flip+.06*turn
          card.style.transform=`translate(${x}px,${y}px) rotate(${(i-1)*9*lift}deg) scale(${size}) perspective(${side*3}px) rotateY(${180*(1-flip)}deg)`
        }
        // After touchdown only the three buttons move. Resizing creates a new deal.
        if(settled) return
        settled=ms>=0
      }
      for(const {node,index,origin,goal,local,width} of flights){
        const pose=flightPose(origin,goal,index,t)
        node.style.transform=project(camera,pose,local,width).toString()
        const reveal=index>2 ? .19+(index-3)*.022 : .055
        node.style.opacity=String(cue(t,reveal,reveal+.094))
        node.style.setProperty("--lift",String(pose.lift*7))
      }
      for(const [i,piece] of pieces.entries()){
        const start=i<chips.length ? .21+.018*i : .39+.023*(i-chips.length)
        const p=cue(t,start,start+.16)
        // Disabled ingredient buttons normally force full opacity.
        piece.style.setProperty("opacity",String(cue(p,0,.45)),"important")
        piece.style.translate="0 "+((i<chips.length ? -35 : -12)*(1-p))+"%"
        piece.style.scale=String(1+.12*(1-p))
      }
      app.style.setProperty("--landed",String(cue(t,.63,.82)))
      if(choices.length && ms===undefined){
        app.style.setProperty("--draft",String(cue(t,.775,.93)))
        for(const [i,{card,dx,dy}] of choices.entries()){
          const from=1-cue(t,.754+.026*i,.936+.026*i)
          card.style.opacity=String(cue(1-from,0,.21))
          card.style.translate=dx*from+"px "+(dy*from-172*from*(1-from))+"px"
          card.style.rotate=(i-1)*from*13+"deg"
          card.style.scale=String(1-from*.64)
        }
      }
    },
    clear(){
      delete app.dataset.dealing
      app.style.removeProperty("--draft")
      for(const node of nodes){
        node.style.removeProperty("transform")
        node.style.removeProperty("opacity")
        node.style.removeProperty("--lift")
      }
      for(const {card} of choices){
        card.style.removeProperty("transform")
        card.style.removeProperty("visibility")
      }
      for(const node of [...pieces,...choices.map(({card})=>card)]){
        for(const key of ["translate","rotate","scale","opacity"]) node.style.removeProperty(key)
      }
    },
  }
}
