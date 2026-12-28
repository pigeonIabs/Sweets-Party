// Shared by the live map and the native-size art packer. The first two
// coordinates are fractions of the room, the last two are size and tilt.
const positions = [
  [.50,.227,1.75,0], [.12,.29,.94,.24], [.88,.24,.84,-.3],
  [.275,.42,1.12,-.12], [.726,.39,1.14,.12], [.055,.57,.79,.18],
  [.93,.56,.94,-.2], [.18,.75,1.23,.13], [.82,.78,1.14,-.11],
  [.38,.85,.72,.2], [.61,.90,.62,-.25], [.32,.15,.55,.3], [.66,.13,.49,-.1],
  [-.13,.39,1.32,.08],[1.13,.51,1.48,-.12],[-.31,.8,.94,-.31],[1.3,.22,.94,.2],
  [.14,-.1,1.1,.17],[.84,-.16,.88,-.17],[.48,1.16,1.16,0],
  [.05,1.29,.71,.2],[.89,1.3,.69,-.1]
]

// Keep the centre of the draft and the health/command rows clear.
const draft = [
  [.116,.295,1.15,.24],[.878,.255,1.06,-.3],[.29,.208,.71,.16],[.713,.175,.89,-.15],
  [.052,.53,.69,.14],[.94,.50,.72,-.12],[.14,.716,.91,.19],[.861,.722,1.04,-.12],
]
const arena = [
  [.50,.902,.88,0], [.332,.441,.61,.17], [.668,.536,.57,-.22],
  [.33,.652,.38,-.27], [.665,.326,.43,.22],
  [.15,.84,.93,.16], [.837,.85,1.02,-.21],
  [.349,.915,.59,-.17], [.705,.933,.58,.2], [.96,.94,.59,-.22],
  [.05,.55,.65,-.14], [.948,.61,.73,.15],
]

// Project a painted iris onto a turned eyeball. The silhouette, far corner,
// upper-lid shadow and catchlight all move in the same local coordinate frame.
// All edges are plotted as whole pixels, including while blinking.
// A parallax plane can supply its own positions in the same coordinate system.
export function watch(dot,w,h,px,py,seconds,night,scene=false,layout) {
  const eyes=layout ?? (scene==="draft" ? draft : scene ? arena : positions)
  const size=Math.min(w*.068,h*.089)
  const edge=night?"a576e3":"9451c6", white=night?"f7ecff":"fff6ff"
  const green=night?"9dff6a":"b0ff66"
  for(let i=0;i<eyes.length;i++) {
    const [ux,uy,scale,rest]=eyes[i]
    const ax=w*(scene===true && i===0 && w<h ? .2 : ux), ay=h*uy
    const dx=px-ax, dy=py-ay
    const depth=Math.hypot(dx,dy,Math.min(w,h)*.174)
    const yaw=dx/depth, pitch=dy/depth
    const radius=Math.max(3,size*scale)
    const r=Math.round(radius*(1-.135*yaw*yaw))
    const ry=radius*(i===0?.56:.50)*(1-.10*pitch*pitch)
    const x=Math.round(ax+radius*.115*yaw), y=Math.round(ay+ry*.18*pitch)
    const tilt=rest*(1-.46*Math.abs(yaw))+.055*yaw+.235*yaw*pitch
    const phase=(seconds+i*2.79)%(4.7+(i%5)*.89)
    const blink=seconds<0?1:Math.min(1,Math.abs(phase-.34)*9)
    const aperture=blink*(1-.08*Math.abs(pitch))
    const ix=r*yaw*.49, iy=ry*(pitch*.43-yaw*tilt*.36)
    const iris=Math.max(2,ry*.83)
    const lensX=iris*(1-.35*yaw*yaw), lensY=iris*(1-.26*pitch*pitch-.10*yaw*yaw)
    const gx=Math.round(ix-lensX*(.28+.12*yaw))
    const gy=Math.round(y+gx*tilt+iy-lensY*(.35+.1*pitch))
    const shine=iris>=12?2:iris>=6?1:0
    const rim=Math.max(1,Math.round(ry*.095))
    for(let u=-r;u<=r;u++) {
      const t=u/r
      // The high point of the opening rolls towards the target, compressing
      // the far edge. The lid closes down, independently of the iris.
      const arc=1-(t*t)*(1+.35*(1-Math.abs(t)))
      const bend=arc*(1+.44*yaw*t)
      const mid=y+u*tilt+ry*((.18*pitch-.13)*t*t+.17*pitch*bend+.24*(1-blink)*bend)
      const top=Math.round(mid-ry*bend*aperture)
      const bottom=Math.round(mid+ry*bend*aperture*.91)
      const xx=x+u, base=y+u*tilt
      const lip=1+Math.round(rim*bend)
      for(let v=1;v<=lip;v++) dot(xx,top-v,v===lip?"28113f":edge)
      dot(xx,top,"4a1e6e")
      if(bottom<=top) continue
      dot(xx,bottom,"3e1a59")
      for(let v=top+1;v<bottom;v++) {
        const ex=(u-ix)/lensX
        const ey=(v-base-iy)/lensY+.28*yaw*pitch*ex
        const d=ex*ex+ey*ey
        const light=(t+.13*yaw)**2+((v-base)/ry-.13)**2*.58
        const shadow=(v-top)/ry
        let color=shadow<.13?"825597":shadow<.26||light>.74?"b591cd":
          light>.43||bottom-v<=rim?"dbc7ea":white
        if(d<1.17) color="140e25"
        if(d<.94) {
          const band=ey+.19*ex*ex
          color=band<-.47||shadow<.17?"074638":band<-.08?"087454":
            band<.27?"2ac66a":d>.74?"5ed566":green
          if(ey>.38 && d<.65 && Math.abs(ex)>.29) color="cbff93"
          if(Math.abs(ex)<.12+.29*(1-Math.abs(ey)**1.55) && Math.abs(ey)<.94) color="090516"
          const glintX=Math.abs(u-gx), glintY=Math.abs(v-gy)
          if(glintX<=shine && glintY<=shine && glintX+glintY<=Math.round(shine*1.5)) color="ffffff"
        }
        dot(xx,v,color)
      }
    }
  }
}
