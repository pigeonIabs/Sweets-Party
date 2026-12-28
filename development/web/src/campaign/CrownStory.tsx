import { useLayoutEffect, useRef, useState } from "react";
import { useGameSfx } from "../components/GameSfx";
import { setStoryLevel } from "../lib/musicDeck";
import type { CrownArena } from "../game/crown";
import { CrownCanvas, type Frame } from "./CrownCanvas";
import { drawStory } from "./crownStoryArt";
import { scenes } from "./storyScript";
import "./crownStory.css";

export function CrownStory({arena, ending=false, epilogue=false, onDone, linksAtStart}:{
  arena:CrownArena; ending?:boolean; epilogue?:boolean; onDone:()=>void; linksAtStart?:number;
}) {
  const forest = arena === "grove";
  const memory = ending && !!((linksAtStart ?? 0) & (forest ? 1 : 2));
  const beats = epilogue ? scenes.epilogue : ending ? (forest ? scenes.groveClear : scenes.summitClear) : scenes[arena];
  const location = forest ? "Whispy Woods" : "Castle Dedede";

  const sheet = useRef<HTMLDialogElement>(null);
  const {play,prepareVoid} = useGameSfx();
  const [index,show] = useState(0);
  const [paused,pause] = useState(false);
  const clock = useRef({index:0, elapsed:0, last:0, sound:0, stepped:false, done:false});
  const effects = useRef<AbortController | null>(null);
  const beat = beats[index];
  const title = epilogue ? "Home" : memory ? location + " · Replay"
    : beat.shot === "seize" ? "Another Dimension" : location;
  const level = beat.shot === "seize" ? .018
    : beat.shot === "warning" || beat.shot === "tug" || beat.shot === "split" ? .1
    : ending || beat.shot === "landing" ? .24 : .48;

  useLayoutEffect(()=>{
    setStoryLevel(paused ? Math.min(level,.12) : level);
    return ()=>setStoryLevel(1);
  },[paused, level]);

  useLayoutEffect(()=>{
    if (paused) return;
    const audio = new AbortController();
    effects.current = audio;
    // Pausing stops the recorded roar. Continue from the same pose and
    // sample on resume. A manual step resets both counters to zero.
    const {elapsed,sound}=clock.current;
    for(const [at,cue,pitch=1,volume] of beat.sounds.slice(0,sound)) {
      if(cue==="story-roar" || cue==="story-wood") {
        play(cue,{offset:(elapsed-at)*pitch,pitch,volume,signal:audio.signal});
      }
    }
    return ()=>audio.abort();
  },[paused, beat, play]);

  useLayoutEffect(()=>{
    const scene=sheet.current!;
    scene.showModal();
    prepareVoid();
    return ()=>scene.close();
  },[prepareVoid]);

  function done() {
    if(clock.current.done)return;
    clock.current.done=true;
    onDone();
  }
  function jump(next:number) {
    if(clock.current.done || next<0)return;
    if(next>=beats.length) { done();return; }
    // A paused step shows the subject immediately. Resume starts the
    // selected line at its beginning, with its entire reading time intact.
    clock.current={index:next,elapsed:0,last:clock.current.last,sound:0,stepped:paused,done:false};
    show(next);
  }
  function render(f:Frame) {
    let timer=clock.current;
    if(timer.done)return;
    const delta=f.time-timer.last;
    timer.last=f.time;
    if(!paused) {
      timer.stepped=false;
      timer.elapsed+=delta;
      if(timer.elapsed>=beats[timer.index].seconds) {
        jump(timer.index+1);
        if(clock.current.done)return;
        timer=clock.current;
      }
    }
    const active=beats[timer.index];
    while(!paused && active.sounds[timer.sound]?.[0]<=timer.elapsed) {
      const [,sound,pitch,volume=.72]=active.sounds[timer.sound++];
      play(sound,{volume,pitch,signal:effects.current?.signal});
    }
    const age=active.offset+(timer.stepped ? active.still : timer.elapsed);
    drawStory({...f,t:f.motion?age:0},arena,active.shot,age,active.offset+active.still);
  }

  return <dialog ref={sheet} className="crown-story" aria-label={title}
    data-arena={arena} onCancel={e=>{ e.preventDefault();done(); }}
    onKeyDown={e=>{
      e.stopPropagation();
      if(e.key==="ArrowRight" || e.key==="ArrowLeft") {
        e.preventDefault();
        if(!e.repeat)jump(index+(e.key==="ArrowRight"?1:-1));
      }
      if(e.key==="Escape"){ e.preventDefault();done(); }
    }}>
    <CrownCanvas className="crown-film" arena={arena} animateStill scale={(w,h)=>Math.max(w/940,h/360)} draw={render} />
    <div className="crown-marquee">
      <h2>{title}</h2>
      <div>
        <button type="button" onClick={()=>pause(p=>!p)}>{paused?"Resume":"Pause"}</button>
        <button type="button" onClick={done}>Skip</button>
      </div>
    </div>
    <div className="crown-words" data-wordless={beat.description ? "" : undefined}>
      <div aria-live="polite" aria-atomic="true">
        {beat.description
          ? <span className="crown-description">{beat.description}</span>
          : <><strong>{beat.speaker}</strong><p>{beat.line}</p>
              {beat.visual && <span className="crown-description">{beat.visual}</span>}</>}
      </div>
      <nav aria-label="Dialogue">
        <button type="button" aria-label="Previous line" title="Previous line (←)" disabled={!index} onClick={()=>jump(index-1)}>
          <span aria-hidden="true">◀</span>
        </button>
        <button type="button" onClick={()=>jump(index+1)}>
          {index===beats.length-1?(ending?"Results":"Begin"):"Next"} <span aria-hidden="true">▶</span>
        </button>
      </nav>
    </div>
  </dialog>;
}
