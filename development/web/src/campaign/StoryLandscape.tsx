import { useLayoutEffect, useRef } from "react";
import { useVisualMotion } from "../components/useVisualMotion";
import type { WorldId } from "../game/stages";
import balloonUrl from "./art/table-balloons.png";
import { paintStoryMotion } from "./storyMotion";

export function StoryLandscape({ world, paused }: { world:WorldId; paused:boolean }) {
  const layer=useRef<HTMLCanvasElement>(null);
  const seconds=useRef(0);
  const {enabled,theme}=useVisualMotion();
  useLayoutEffect(()=>{
    const c=layer.current!.getContext("2d");
    if(!c)return;
    const balloons=world===2 ? new Image() : undefined;
    const draw=()=>paintStoryMotion(c,world,seconds.current,theme==="dark",
      balloons?.naturalWidth ? balloons : undefined);
    if(balloons){
      balloons.onload=draw;
      balloons.src=balloonUrl;
    }
    draw();
    let frame=0, last=performance.now();
    function animate(now:number){
      frame=requestAnimationFrame(animate);
      if(now-last<1000/24-1)return;
      seconds.current+=Math.min(.1,(now-last)/1000);
      last=now;
      draw();
    }
    if(enabled && !paused)frame=requestAnimationFrame(animate);
    return ()=>{
      cancelAnimationFrame(frame);
      if(balloons)balloons.onload=null;
    };
  },[world,theme,enabled,paused]);
  return <canvas className="story-landscape" width={720} height={405} ref={layer} aria-hidden="true"/>;
}
