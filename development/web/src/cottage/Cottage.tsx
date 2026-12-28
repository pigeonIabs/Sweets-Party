import { memo, useCallback, useLayoutEffect, useRef, useState } from "react"
import { AchievementGallery, pieceDetails } from "../components/AchievementGallery"
import { CaseButton } from "../campaign/Prizes"
import { JukeboxControls, MusicNote, useCafeAudio, type BossStage } from "../components/CafeAudio"
import { useVisualMotion } from "../components/useVisualMotion"
import { SOLO_ACHIEVEMENTS, unlockedSoloAchievements, type SoloProgress } from "../game/soloExperience"
import { roomCamera, type Destination, type View } from "./camera"
import { homeObjects, visibleBed } from "./projection"
import type { Placements } from "./jigsaw"
import titleBanner from "./art/title-banner.webp"
import titleSmall from "./art/title-small.webp"

const charms=["moon","sun","book","gear","back","edit","puzzle","play","tree"] as const
export function Charm({ name }: { name: typeof charms[number] }){
  return <i className={"charm charm-"+name} aria-hidden="true"
    style={{backgroundSize:(charms.length*100)+"% 100%",backgroundPosition:(charms.indexOf(name)*100/(charms.length-1))+"% 50%"}} />
}

function ObjectOutline({ object }: { object: keyof typeof homeObjects }) {
  const { bounds, path } = homeObjects[object]
  return <svg className="object-outline" viewBox={bounds.join(" ")} aria-hidden="true">
    {object==="bed" && <defs>
      <clipPath id="visible-bed"><path clipRule="evenodd" d={visibleBed} /></clipPath>
    </defs>}
    <path d={path} clipPath={object==="bed" ? "url(#visible-bed)" : undefined} />
  </svg>
}

type Props = {
  view: View
  ready: boolean
  progress: SoloProgress
  goalRequest: {id:string} | null
  pending: string[]
  reveal: (ids: string[]) => void
  navigate: (view: Destination) => void
  arena?: BossStage
  musicLocked: boolean
  openJukebox: () => void
  closeJukebox: () => void
  onArrive: (view: View | null) => void
  name: string
  onName: (value: string) => void
  resume?: () => void
  night: boolean
  onThemeChange: (theme: "day" | "night") => void
  christmas: boolean
}

function BedButton({ night, onThemeChange, motion }: Pick<Props,"night" | "onThemeChange"> & { motion:boolean }) {
  const [reaction,setReaction] = useState<boolean | null>(null)
  // A toolbar switch or hidden tab can interrupt the animation before it ends.
  useLayoutEffect(() => {
    if(!motion || reaction!==night) setReaction(null)
  }, [motion,night,reaction])
  function rest() {
    setReaction(motion ? !night : null)
    onThemeChange(night ? "day" : "night")
  }
  return <button className="pick pick-bed" onClick={rest}
    aria-label={night ? "Bed · Wake up and switch to day" : "Bed · Sleep and switch to night"}>
    <ObjectOutline object="bed" />
    {motion && reaction===night && <svg key={String(night)} className="pillow-dream" aria-hidden="true"
      viewBox={homeObjects.bed.bounds.join(" ")}
      onAnimationEnd={event=>{ if(event.target===event.currentTarget) setReaction(null) }}>
      {night ? <g className="pillow-letters">
        <text x="796" y="-303" fontSize="62">z</text>
        <text x="843" y="-352" fontSize="78">z</text>
        <text x="894" y="-420" fontSize="94">Z</text>
      </g> : <g className="pillow-sparks">
        <path d="M580 -330 Q587 -290 611 -286 Q587 -282 580 -242 Q573 -282 549 -286 Q573 -290 580 -330Z" />
        <path d="M810 -389 Q819 -331 855 -326 Q819 -321 810 -263 Q801 -321 765 -326 Q801 -331 810 -389Z" />
        <path d="M897 -285 Q901 -254 922 -250 Q901 -246 897 -215 Q893 -246 872 -250 Q893 -254 897 -285Z" />
      </g>}
    </svg>}
  </button>
}

export const Cottage = memo(function Cottage(props: Props) {
  const { view, ready, progress, pending, navigate, onArrive } = props
  const audio=useCafeAudio(props.arena,props.musicLocked)
  const audible=audio.playing && !audio.muted && audio.volume>0 && !props.musicLocked
  const [painted,show] = useState(false)
  const [error,report] = useState("")
  const [generation,restore] = useState(0)
  const resumePose = useRef(false)
  const { night } = props
  const root = useRef<HTMLDivElement>(null)
  const camera = useRef<ReturnType<typeof roomCamera> | null>(null)
  const placement=useRef<Placements | null>(null)
  const onPlace=useCallback((next:Placements)=>{
    placement.current=next
    camera.current?.place(next)
  },[])
  const { enabled } = useVisualMotion()
  useLayoutEffect(() => {
    const node=root.current
    if(!node || error) return
    const canvas=node.querySelector("canvas.room-model")!
    let current=true, recovery=0
    function stop(){
      current=false
      camera.current?.dispose()
      camera.current=null
    }
    function lost(event:Event) {
      event.preventDefault()
      stop()
      show(false)
      resumePose.current=true
      recovery=window.setTimeout(()=>report("The graphics connection was lost."),5000)
    }
    const restored=()=>{
      clearTimeout(recovery)
      restore(k=>k+1)
    }
    function failed(cause:unknown){
      if(!current) return
      stop()
      const message=cause instanceof Error ? cause.message : ""
      report(message.includes("WebGL 2") ? message : "The room artwork couldn’t load.")
    }
    canvas.addEventListener("webglcontextlost",lost)
    canvas.addEventListener("webglcontextrestored",restored)
    try {
      const scene=camera.current=roomCamera(node)
      if(placement.current) scene.place(placement.current)
      const logo=node.querySelector<HTMLImageElement>(".room-sign")
      void Promise.all([scene.ready,logo?.decode()]).then(()=>{
        if(current) show(true)
      }).catch(failed)
    } catch(cause) { failed(cause) }
    return () => {
      clearTimeout(recovery)
      canvas.removeEventListener("webglcontextlost",lost)
      canvas.removeEventListener("webglcontextrestored",restored)
      stop()
    }
  }, [generation,error])
  useLayoutEffect(() => {
    if(painted) camera.current?.theme(night,props.christmas)
  }, [night,props.christmas,painted])
  useLayoutEffect(() => {
    if(painted)camera.current?.song({playing:audible,track:audio.currentTrackIndex,loop:audio.loop})
  }, [audible,audio.currentTrackIndex,audio.loop,painted])
  useLayoutEffect(() => {
    // A failed graphics context must never strand the lobby or a live match.
    if(error){onArrive(view);return}
    if(!painted) return
    camera.current?.go(view, enabled, onArrive, resumePose.current)
    resumePose.current=false
  }, [view, enabled, onArrive, painted, error])

  const home = view==="home"
  const puzzle = view==="achievements"
  const unlocked = unlockedSoloAchievements(progress)
  const count = unlocked.length
  const total = SOLO_ACHIEVEMENTS.length
  const leave = () => navigate("home")
  return <div className="cottage" data-painted={painted || !!error} data-fallback={error ? "" : undefined} ref={root}>
    {!error && <div className="room-layers">
      <canvas className="room-model" aria-hidden="true" />
      <div data-plane="tray">
        <div className="puzzle-plane">
          <AchievementGallery goalRequest={props.goalRequest} onPlace={onPlace} active={puzzle && ready} progress={progress} revealIds={pending} onRevealed={props.reveal} />
        </div>
      </div>
    </div>}
    <div className="cottage-light" aria-hidden="true" />
    {home && <main className="room-menu" inert={!ready}>
      <h1>
        <img className="room-sign" src={titleSmall} srcSet={`${titleSmall} 384w, ${titleBanner} 1040w`}
          sizes="(max-aspect-ratio: 3/4) 64vw, (max-aspect-ratio: 1/1) 40vw, 26vw" alt="Kirby’s Sweets Party" draggable={false}/>
      </h1>
      <nav aria-label="Main menu">
        <button className="pick pick-table" aria-label="Play" onClick={() => navigate("menu")}>
          <span className="play-ribbon">
            <Charm name="play" />
            <svg viewBox="0 0 300 104" fill="currentColor" aria-hidden="true">
              {/* Match the stitches in gouache/buttons.mjs, offset for Fredoka's baseline. */}
              <defs><path id="play-baseline" d="M0 65.4 Q150 45.6 300 65.4" /></defs>
              <text fontSize="41.7" textAnchor="middle">
                <textPath href="#play-baseline" startOffset="56.5%">Play</textPath>
              </text>
            </svg>
          </span>
        </button>
        <button className="pick pick-mantel" aria-label="Jukebox" aria-haspopup="dialog" onClick={props.openJukebox}>
          {error ? <span className="room-ticket"><MusicNote /> Jukebox</span> : <ObjectOutline object="shelf" />}
        </button>
        {!error && <BedButton night={night} motion={enabled} onThemeChange={props.onThemeChange} />}
        <button className="pick pick-tray" onClick={() => navigate("achievements")}
          aria-label={`Achievements, ${count} of ${total}${pending.length ? ", new pieces" : ""}`}>
          {error ? <span className="room-ticket"><Charm name="puzzle" />Achievements {count}/{total}</span>
            : <ObjectOutline object="tray" />}
        </button>
      </nav>
      {error && <div className="room-error" role="status">
        {error} <button type="button" className="room-ticket" onClick={()=>report("")}>Retry 3D</button>
      </div>}
      <div className="room-session">
        <label className="chef-tag room-ticket">
          <span>Chef name</span>
          <input type="text" aria-label="Chef name" autoComplete="off" maxLength={32} placeholder="Enter your name"
            value={props.name} onChange={event=>props.onName(event.currentTarget.value)}
            onKeyDown={event=>{ if(event.key==="Enter") event.currentTarget.blur() }} />
          <Charm name="edit" />
        </label>
        {props.resume && <button className="room-ticket berry-ticket resume-table" onClick={props.resume}>
          <Charm name="play" />Continue
        </button>}
        <CaseButton className="home-case" />
      </div>
    </main>}
    {view==="jukebox" && <JukeboxControls audio={audio} ready={ready} fallback={!!error} onBack={props.closeJukebox} />}
    {(view==="menu" || puzzle) &&
      <button className="room-return room-ticket" aria-label="Main menu" onClick={leave}>
        <Charm name="back" /><span>Main menu</span>
      </button>}
    {puzzle && error && <section className="room-goals" tabIndex={0} aria-label="Achievements">
      <h2>Achievements {count} / {total}</h2>
      {[...SOLO_ACHIEVEMENTS].sort((a,b)=>Number(b.id===props.goalRequest?.id)-Number(a.id===props.goalRequest?.id)).map(goal=>{
        const details = pieceDetails(goal, progress, unlocked.includes(goal));
        return <p key={goal.id}><strong>{details.title}</strong> {details.description}<br/>{details.summary}</p>;
      })}
    </section>}
    {puzzle && !error && <div className="puzzle-title">
      <h2>Achievements</h2><span aria-label={count+" of "+total+" achievements"}>{count} / {total}</span>
    </div>}
  </div>
})
