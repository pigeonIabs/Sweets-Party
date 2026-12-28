import layout from "./layout.json"

export type Destination = "home" | "menu" | "campaign" | "party" | "achievements"
export type View = Destination | "seats" | "game" | "overhead" | "jukebox"
type Vector = [number, number, number]
export type Pose = [x:number,y:number,z:number,distance:number,pitch:number,yaw:number,lens:number,shift:number]
type Plane = [center: Vector, across: Vector, down: Vector]

const rad=Math.PI/180
const sin=Math.sin, cos=Math.cos
const [ox,oy,eye,tilt,factor]=layout.home
const [fx,fy,rotation]=layout.hearth
const [dx,dy,dz,bearing,printWidth,boxWidth]=layout.tray
const [jx,jy,jz,unit]=layout.jukebox
const [tx,ty,tz,radius]=layout.table
const yaw=rotation*rad, angle=bearing*rad
const shelfPitch=5
export const tray:Plane=[[dx,dy,dz],[cos(angle),sin(angle),0],[sin(angle),-cos(angle),0]]
// Reference drawing coordinates in the mantel's local frame, +Z upwards.
export function cabinet(x:number,y:number,z:number):Vector {
  const u=jx+x*unit,v=jy+y*unit
  return [fx+u*cos(yaw)-v*sin(yaw),fy+v*cos(yaw)+u*sin(yaw),jz+z*unit]
}
const table: Vector=[tx,ty,tz]
export const diameter=2*radius
const rest: Pose=[ox,oy+6.64,eye-6.64*Math.tan(tilt*rad),6.64/cos(tilt*rad),tilt,0,1000,0]
export const clamp=(x:number)=>Math.min(1,Math.max(0,x))
export const smooth=(x:number)=>x*x*(3-2*x)

// Both the WebGL room and the interactive DOM objects use this projection.
// Only the depth coordinate changes for CSS so the controls stay clickable.
export function lens([x,y,z,d,pitch,yaw,f,shift]:Pose) {
  const a=cos(yaw*rad), b=sin(yaw*rad), c=cos(pitch*rad), s=sin(pitch*rad)
  function column(i:number,j:number,k:number,point=0) {
    const depth= -b*i + a*j
    const w=depth*c-k*s+point*d
    return [f*(a*i+b*j),shift*w-f*(s*depth+c*k),f*(point*d-w),w]
  }
  return {
    eye:[x+d*b*c,y-d*a*c,z+d*s],
    point(i:number,j:number,k:number){
      const [u,v,,w]=column(i-x,j-y,k-z,1)
      return [u/w,v/w,w]
    },
    screen(width:number,height:number) {
      const xyzw=[column(1,0,0),column(0,1,0),column(0,0,1),column(-x,-y,-z,1)]
      return new Float32Array(xyzw.flatMap(([u,v,,w],i)=>[2*u/width,-2*v/height,w*1.003-(i===3 ? .142 : 0),w]))
    },
    plane([o,u,v]:Plane) {
      // Project the invisible hit targets and hints onto the physical tray.
      return new DOMMatrix([...column(...u),...column(...v),...column(0,0,1),...column(o[0]-x,o[1]-y,o[2]-z,1)])
    },
  }
}

// Keep the cup above the play area, but aim the lens through the middle of
// the playable layout so the near row gets only a little larger than the far row.
export function playTable(w:number,h:number,minSize=0,focus=0):Pose {
  const size=Math.max(1.588*h,1.043*w,Math.hypot(.814*w,1.158*h),minSize)
  const center=Math.min(0,size*.197-h/2)
  const distance=3.6
  return [tx,ty+(center-focus)*diameter/size,tz,distance,80,0,size*distance/diameter,focus]
}

// Vertical location of the table centre in the unprojected game layout.
export function tableCenter(pose:Pose) {
  return pose[7]+(pose[1]-ty)*pose[6]/pose[3]
}

// The z=0 slice of lens(). CSS works in layout pixels about the stage
// centre. Flatten Z while preserving the perspective divide in W.
export function tablePlane(pose:Pose) {
  const pitch=pose[4]*rad
  return [1,0,0,0, 0,sin(pitch),0,-cos(pitch)/pose[6], 0,0,1,0, 0,0,0,1]
}

export function frame(w:number,h:number) {
  w=Math.max(w,1)
  h=Math.max(h,1)
  const base:Pose=[...rest]
  base[6]=Math.min(w*factor,h*1.284)
  base[7]=Math.max(0,h-w*.64)*.013
  const size=Math.min(w*.958, (h-Math.min(118,h*.2))*1.65)
  const paper=size*printWidth/boxWidth
  const trayShift=w/h<=.75 ? Math.max(-h*.103,h/2-size*1.46) : Math.min(21,h*.041)
  const setting=Math.min(w*.926,h*(w<=h ? .673 : .811))
  const focal=setting*3.78/diameter
  // Reserve room beneath the board for the mode selection. On a tall
  // screen keep the hearth outside the crop at this angle.
  const centerY=w<=h ? Math.max(h-focal*1.19,Math.min(h*.375,focal*.422)) : h*.391
  const choose:Pose=[...table,3.78,61,0,focal,centerY-h/2]
  // Leave a narrow strip of visible shelf below the speakers for the
  // song slip and keys. The cabinet stays square to the lens at every size.
  const clearance=Math.min(h*.34,w<700 && h>=510 ? 182 : Math.max(82,h*.163))
  const top=Math.min(57,Math.max(h*.069,30))
  const scale=Math.max(.01,Math.min(w/1298,(h-clearance-top)/483))
  const stereo:Pose=[...cabinet(0,-19,231),4.85,shelfPitch,rotation,scale*4.85/unit,(top-clearance)*.5+4*scale]
  const poses:Record<View,Pose>={
    home:base,
    menu:choose,
    seats:[...table,2.78,63,0,Math.max(w*.85,h*1.16)*2.78/diameter,0],
    campaign:[...table,2.75,56,0,Math.max(w*.78,h*1.08)*2.75/diameter,0],
    party:choose,
    overhead:[...table,2.67,90,0,Math.min(w*.94,h*.87)*2.67/diameter,-h*.042],
    game:playTable(w,h),
    achievements:[...tray[0],2.39,90,bearing,size*2.39/boxWidth,trayShift],
    jukebox:stereo,
  }
  return {poses,paper,base,w,h}
}

// The selected object stays in shot from the instant the camera starts.
// Ease its bearing to the optical centre as the camera climbs and dollies in.
function focus(wide:Pose,end:Pose,t:number):Pose{
  const [x,y,z,d,pitch,yaw,f,shift]=end
  const [u,v,depth]=lens(wide).point(x,y,z)
  const distance=depth*(d/depth)**t
  const rolloff=1-smooth(clamp(t*1.21))
  const dx=u*rolloff*distance/wide[6]
  const dy=(v-wide[7])*rolloff*distance/wide[6]
  const up=wide[4]+(pitch-wide[4])*t*t*(2-t)
  const pan=wide[5]+(yaw-wide[5])*t+5.8*sin(t*Math.PI)
  const a=cos(pan*rad),b=sin(pan*rad),c=cos(up*rad),s=sin(up*rad)
  return [x-a*dx-b*s*dy,y-b*dx+a*s*dy,z+c*dy,distance,up,pan,
    wide[6]*(f/wide[6])**t,wide[7]+(shift-wide[7])*t]
}

export function travel(start:Pose,end:Pose,t:number) {
  if(t<=0) return start
  if(t>=1) return end
  const k=smooth(t)
  if(start[4]===tilt) return focus(start,end,k)
  if(end[4]===tilt) return focus(end,start,1-k)
  const pose=start.map((x,i)=>x+(end[i]-x)*k) as Pose
  const atShelf=start[4]===shelfPitch || end[4]===shelfPitch
  if(atShelf && Math.max(start[4],end[4])>=55){
    // Pull back as we lift our gaze. The tabletop stays in the foreground
    // until the fire and speakers appear above it. Retrace this arc on Back.
    const arc=sin(Math.PI*k)
    const high=Math.max(start[4],end[4])
    pose[3]+=1.61*arc
    pose[4]-=(high-25)*.244*arc
    pose[6]*=1-.464*arc
    pose[7]*=1-arc
  }
  return pose
}

// Silhouettes of the cottage models projected from layout.home
// at a 2000px focal length. The home camera only scales and shifts on resize.
export const homeObjects = {
  bed: {
    bounds:[328,-324,1166,590],
    path:`M328 42 L332 -117 Q334 -136 357 -136 H415 Q449 -136 453 -116
      L514 -132 C467 -166 495 -237 574 -252 C608 -255 602 -324 695 -324
      C750 -324 767 -286 798 -266 Q900 -260 924 -191 L949 -169 L1030 -142
      Q1220 -149 1377 -81 Q1494 -85 1494 -50 L1466 212 Q1460 237 1436 237
      L1351 240 L1272 218 Q1254 211 1251 194 L840 209
      Q837 257 819 260 L704 265 L648 233 L642 224 V191 Q584 161 539 109
      Q466 117 458 65 L452 58 L427 73 L364 71 Q328 65 328 42 Z`,
  },
  shelf: {
    bounds:[-586,-548,617,239],
    path:`M-582 -327 L-585 -400 C-582 -453 -502 -455 -492 -400
      L-489 -325 Q-480 -311 -490 -310 H-574 Q-592 -311 -582 -327 Z
      M-456 -327 L-441 -339 L-442 -367 L-447 -370 L-448 -390 L-451 -394
      V-414 L-449 -417 L-450 -458 L-453 -461 V-472 L-451 -477 V-501
      Q-445 -547 -394 -547 L-161 -541 L-156 -538 L-153 -540
      Q-110 -535 -101 -497 L-100 -471 Q-92 -466 -100 -461 V-413
      L-96 -411 L-95 -394 L-100 -392 L-99 -371 L-105 -368 V-337
      L-88 -325 Q-85 -309 -117 -309 L-445 -310 Q-460 -313 -456 -327 Z
      M-68 -324 L-69 -391 C-63 -444 15 -447 25 -398 L26 -325
      Q40 -309 7 -309 L-67 -310 Q-77 -314 -68 -324 Z`,
  },
  tray: {
    bounds:[386,197,1015,405],
    path:`M386 278 L388 233 L577 238 L568 233 L578 197 L790 243 L923 286
      L913 323 L700 281 L697 334 L1165 363 L1171 360 L1185 362 L1193 372
      L1383 538 Q1403 543 1401 558 L1396 586 Q1396 603 1384 602
      L399 520 Q393 517 393 510 L401 325 Z`,
  },
} as const

// Cut the floor cushion, plant and puzzle out of the finished stroke and its
// hit area. Their edges are in front of the bed, so they never receive ink.
export const visibleBed = `M0 -700 H1800 V700 H0 Z
  M987 75 C995 -24 1018 -46 1068 -5 L1123 65
  C1218 59 1229 83 1182 161 C1180 201 1288 325 1109 264
  C1058 319 1005 299 997 259 L980 192 C883 107 914 92 987 75 Z
  M1341 -53 L1360 -43 Q1318 4 1377 48 L1392 36 Q1390 54 1404 70
  L1484 72 L1483 81 Q1372 82 1382 131 Q1385 150 1411 166
  L1430 300 H1600 V-174 L1360 -142 Q1358 -107 1379 -85 Z
  ${homeObjects.tray.path}`

export function placeControls(root:HTMLElement,{w,h,base,poses}:ReturnType<typeof frame>){
  const cam=lens(base)
  function rect(id:string,points:number[][]) {
    const xs=points.map(p=>p[0]),ys=points.map(p=>p[1])
    const left=Math.min(...xs),right=Math.max(...xs),top=Math.min(...ys),bottom=Math.max(...ys)
    const values={x:(left+right+w)/2,y:(top+bottom+h)/2,w:right-left,h:bottom-top}
    for(const [key,value] of Object.entries(values))
      root.style.setProperty(`--${id}-${key}`,value+"px")
  }
  const rim=Array.from({length:48},(_,i)=>i*Math.PI/24)
  rect("table",[tz,tz-.235].flatMap(z=>rim.map(a=>cam.point(tx+radius*cos(a),ty+radius*sin(a),z))))
  const scale=base[6]/2000
  for(const [id,{bounds:[x,y,width,height]}] of Object.entries(homeObjects)){
    rect(id,[[x*scale,y*scale+base[7]],[(x+width)*scale,(y+height)*scale+base[7]]])
  }
  const close=lens(poses.jukebox)
  for(const [name,z,width,height] of [["track",361,300,81],["mode",248,270,74]] as const){
    rect(name,[-1,1].flatMap(s=>[-1,1].map(t=>close.point(...cabinet(s*width/2,-19,z+t*height/2)))))
  }
  root.style.setProperty("--deck-bottom",h/2+close.point(...cabinet(0,-35,0))[1]+"px")
}

// Culling is in angular units, shared by this projection and the offline mesh.
export function patches({w,h,base}:ReturnType<typeof frame>) {
  const cam=lens(base)
  function bounds([dx,dy,z,r,top,bottom]:number[],x0=0,y0=0) {
    const [x,y]=cam.point(x0+dx,y0+dy,z)
    const f=base[6]
    return [(x+w/2-f*r)/w,(h/2-y-f*bottom)/h,2*f*r/w,(top+bottom)*f/h]
  }
  return [bounds(layout.fire,fx,fy),bounds(layout.breeze)]
}
