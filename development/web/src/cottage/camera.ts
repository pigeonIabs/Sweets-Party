import { interior } from "./dome"
import { draftMs, tableMs } from "./tableDeal"
import type { Placements } from "./jigsaw"
import type { Song } from "./songSheet"
import { clamp, smooth, lens, frame, tray, travel, placeControls, patches, type Pose, type View } from "./projection"
import layout from "./layout.json"
export type { Destination, View } from "./projection"

export function roomCamera(root:HTMLElement) {
  const canvas=root.querySelector("canvas.room-model") as HTMLCanvasElement
  const room=interior(canvas)
  const puzzle=root.querySelector<HTMLElement>('[data-plane="tray"]')!
  const style=root.style, app=root.parentElement!.style
  let target:View="home", raf=0, started=0, span=0, spread=0, deal=0
  let launched=false, dark=false, motion=false, stopped=false, flying=false, playing=false, returningToTable=false
  const atTable=()=>target==="menu" || target==="party" || target==="seats" || target==="campaign"
  const animateIdle=()=>motion && (target==="home" || atTable() || (target==="jukebox" && playing))
  let shape=frame(root.clientWidth,root.clientHeight)
  let current=shape.base, start=current, areas=patches(shape)
  let done:(()=>void) | undefined, fit=false
  let entry:ReturnType<typeof room.cards.enter>
  let flipDraft=false
  let waitingForPrints:(()=>boolean) | undefined
  let seconds=.94, sample:number | undefined, lastFire=-1
  const fireInterval=1000/30
  function measure(){
    shape=frame(root.clientWidth,root.clientHeight)
    // Remeasure and reapply a running deal in the same animation frame.
    if(entry) fit=false
    else if(fit && target==="game") shape.poses.game=room.cards.fit(root,shape.w,shape.h)
    room.resize(shape.w,shape.h)
    style.setProperty("--paper-width",shape.paper+"px")
    placeControls(root,shape)
    areas=patches(shape)
  }
  let camera:ReturnType<typeof lens>, screen:Float32Array, steamArea:number[]
  function paint(pose:Pose,time:number,idle=false){
    current=pose
    // Idle patches share the projection of the last full frame. Resize,
    // theme changes and camera travel always draw a full frame first.
    if(!idle || !camera){
      camera=lens(pose)
      screen=camera.screen(shape.w,shape.h)
      if(atTable()){
        // Project a box around the full ascent, including the dispersing edges.
        const [tx,ty,tz]=layout.table, [dx,dy]=layout.cocoa
        const [x,y,d]=camera.point(tx+dx,ty+dy+.09,tz+.34)
        const r=.29*pose[6]/d
        steamArea=[.5+(x-r)/shape.w,.5-(y+r)/shape.h,2*r/shape.w,2*r/shape.h]
      }
    }
    // Start from the illustrated pose. Hidden tabs and long stalls must
    // never send a whole second's worth of snow past the glass in one step.
    if(!motion) {
      seconds=.94
      sample=undefined
    } else {
      if(sample!==undefined) seconds+=Math.min(50,Math.max(0,time-sample))*.001
      sample=Math.max(time,sample??time)
    }
    if(idle){
      // Steam, lights and notes share the 30 Hz fireplace clock.
      // The window continues to run at the full display rate at home.
      const fireFrame=Math.floor(time/fireInterval)
      if(fireFrame!==lastFire) {
        if(target==="jukebox")room.draw(screen,camera.eye,dark,seconds,undefined,false,true)
        else if(atTable())room.refreshSteam(screen,dark,seconds,steamArea)
        else room.draw(screen,camera.eye,dark,seconds,areas[0])
        lastFire=fireFrame
      }
      if(target==="home")room.draw(screen,camera.eye,dark,seconds,areas[1],true)
      return
    }
    room.draw(screen,camera.eye,dark,seconds)
    puzzle.style.transform=camera.plane(tray).scale(layout.tray[4]/shape.paper).toString()
  }
  function draw(time:number){
    raf=0
    if(stopped) return
    const moving=flying
    if(flying) flying=room.cards.pieces.update(time)
    if(!done) {
      if(moving) paint(current,time)
      else if(animateIdle()) paint(current,time,true)
    } else {
      if(waitingForPrints){
        if(waitingForPrints()){
          started=Math.max(started,time)
          raf=requestAnimationFrame(draw)
          return
        }
        waitingForPrints=undefined
      }
      const elapsed=Math.max(0,time-started)
      const t=span ? clamp(elapsed/span) : 1
      let travelTime=t
      let progress=0
      if(target==="game") {
        if(!fit && t>0){
          entry?.clear()
          shape.poses.game=room.cards.fit(root,shape.w,shape.h)
          fit=true
          if(span && !returningToTable){
            entry=room.cards.enter(root,shape.poses.game,shape.w,shape.h)
            if(entry && flipDraft) root.parentElement!.dataset.dealing="flip"
          }
        }
        if(entry){
          // Replace the prints while they still coincide with the live boards.
          // From lift-off through touchdown there is just one set of pieces.
          progress=flipDraft ? .84*clamp(elapsed/tableMs) : entry.draft ? t : t*.84
          travelTime=clamp(progress/.8)
          spread=smooth(clamp((progress-.15)/.64))
          deal=smooth(clamp(progress/.15))
          room.cards.deal(0,deal,smooth(clamp((progress-.149)/.018)))
        } else {
          spread=returningToTable ? 1 : smooth(clamp((t-.11)/.66))
          deal=returningToTable ? 1 : smooth(clamp((t-.152)/.293))
          // The jukebox trip and non-board screens have no opening deal.
          const landed=returningToTable ? smooth(clamp((t-.902)/.098)) : smooth(clamp((t-.663)/.295))
          room.cards.deal(spread,deal,landed)
          app.setProperty("--landed",String(landed))
        }
      } else if(target==="jukebox" && fit){
        // Leave the printed boards in their measured places while the
        // playable layer is out of view. Do not deal a second time on return.
        const landed=1-smooth(clamp(t/.098))
        room.cards.deal(1,1,landed)
        app.setProperty("--landed",String(landed))
      } else if(fit || deal){
        const returning=1-smooth(clamp(t/.66))
        room.cards.deal(spread*returning,deal*returning,0)
        if(!returning){fit=false; spread=deal=0}
      }
      const pose=travel(start,shape.poses[target],travelTime)
      if(entry) entry.draw(lens(pose),progress,flipDraft ? elapsed-tableMs : undefined)
      if(!entry || current!==pose || moving) paint(pose,time)
      if(t===1) {
        entry?.clear()
        entry=undefined
        const finish=done
        done=undefined
        finish()
      }
    }
    if(!document.hidden && (done || flying || animateIdle())) raf=requestAnimationFrame(draw)
  }
  function refresh(){
    if(document.hidden) {
      cancelAnimationFrame(raf)
      raf=0
      sample=undefined
      return
    }
    measure()
    if(!done) paint(shape.poses[target],performance.now())
    if(!raf && (done || flying || animateIdle())) raf=requestAnimationFrame(draw)
  }
  const observer=new ResizeObserver(refresh)
  observer.observe(root)
  document.addEventListener("visibilitychange",refresh)
  measure()
  return {
    ready:room.ready,
    song(sound:Song){
      playing=sound.playing
      room.song(sound)
      if(launched && !done && (target==="home" || target==="jukebox"))paint(current,performance.now())
      if(!document.hidden && !raf && animateIdle())raf=requestAnimationFrame(draw)
    },
    place(state:Placements) {
      room.cover(state.tiles.length>0 && state.tiles.every(tile=>tile.seated))
      room.cards.pieces.place(state)
      flying=room.cards.pieces.update(performance.now())
      if(!done) paint(current,performance.now())
      if(!document.hidden && !raf && flying) raf=requestAnimationFrame(draw)
    },
    theme(night:boolean,christmas:boolean){
      dark=night
      room.season(christmas)
      // The initial theme and song arrive together just before go().
      if(launched) paint(current,performance.now())
    },
    go(view:View,animate:boolean,arrived:(next:View|null)=>void,snap=false){
      if(raf) cancelAnimationFrame(raf)
      entry?.clear()
      entry=undefined
      motion=animate
      const wide=view==="achievements" || target==="achievements" || view==="home" || target==="home" ||
        view==="jukebox" || target==="jukebox"
      returningToTable=view==="game" && target==="jukebox" && fit
      if(returningToTable)shape.poses.game=room.cards.fit(root,shape.w,shape.h)
      if(view==="jukebox" && !fit)app.setProperty("--landed","0")
      const entering=view==="game" && !returningToTable
      const draft=entering && root.parentElement!.querySelector(".c1z")
      flipDraft=!!draft && target==="seats" && root.parentElement!.hasAttribute("data-free-play")
      const duration=flipDraft ? tableMs+draftMs : wide ? 1490 : draft ? 1430 : entering ? tableMs : 650
      span=motion && !snap && view!==target ? duration : 0
      waitingForPrints=undefined
      if(entering && span){
        fit=false
        // Keep the fully drawn room until the matching board images are
        // decoded. A broken or slow asset must never strand a match.
        const prints=".adaptive-table img:is(.c1p,.c2b),.sweets-deck__stack img"
        const images=root.parentElement!.querySelectorAll<HTMLImageElement>(flipDraft ? prints+",.c1z .cn img" : prints)
        if(images.length){
          let ready=false
          const until=performance.now()+400
          void Promise.allSettled(Array.from(images,image=>image.decode())).then(()=>{ready=true})
          waitingForPrints=()=>!ready && performance.now()<until
        }
      }
      if(entering) app.setProperty("--landed","0")
      if(span) arrived(null)
      if(!launched && waitingForPrints) paint(current,performance.now())
      launched=true
      target=view
      done=()=>arrived(view)
      start=current
      started=performance.now()
      draw(started)
    },
    dispose(){
      stopped=true
      entry?.clear()
      observer.disconnect()
      document.removeEventListener("visibilitychange",refresh)
      cancelAnimationFrame(raf)
      room.dispose()
    },
  }
}
