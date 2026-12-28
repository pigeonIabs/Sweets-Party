import { useLayoutEffect, useRef } from "react";
import { useVisualMotion } from "../components/useVisualMotion";
import { voidPainter } from "./voidPainter";
import "./voidField.css";

// The map and battle use the same gaze projection. Input follows the
// pointer even across portals, pointer capture, touch drags and dialogs.
export function VoidField({ fighting, still }: { fighting: boolean; still?: "day" | "night" }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const motion = useVisualMotion();
  const enabled = !still && motion.enabled;
  const night = still ? still === "night" : motion.theme === "dark";
  useLayoutEffect(() => {
    const field = canvas.current!;
    const ctx = field.getContext("2d")!;
    const paint = voidPainter(field, fighting ? "battle" : "draft");
    let x = .5, y = .69, targetX = x, targetY = y, frame = 0, previous = -100;
    const palette = ["#684599", "#2c9a9e", "#cfa0ff", "#c7ffb2"];
    function draw(now: number) {
      frame = 0;
      if (!still && document.hidden) return;
      if (enabled) frame = requestAnimationFrame(draw);
      if (enabled && now - previous < 1000/64) return;
      const blend = enabled ? 1-Math.exp((previous-now)/58) : 1;
      previous = now;
      x += (targetX - x)*blend;
      y += (targetY - y)*blend;
      const { width: w, height: h } = field;
      const t = enabled ? now / 1000 : -1;
      paint(x*w, y*h, t, night);
      // Slow, differently sized planes of dust make the boards' relative
      // motion readable even when the pointer is at rest. Batch by palette color.
      for (let c=0;c<4;c++) {
        ctx.fillStyle = palette[c];
        for (let i=c || 4;i<112;i+=4) {
          const z = (i%7+1)/7;
          const u = Math.round(((i*.61803 + .013*(x-.5)*z + t*z*.002 + 1)%1)*w);
          const v = Math.round(((i*.37813 + .026*(y-.5)*z - t*z*.012)%1+1)%1*h);
          ctx.globalAlpha = .23 + z*.22 + .12*Math.sin(t*1.8+i);
          ctx.fillRect(u,v,1,1);
          if (!(i%13)) {
            ctx.fillRect(u,v-2,1,5);
            ctx.fillRect(u-1,v,3,1);
          }
        }
      }
      ctx.globalAlpha = 1;
    }
    function schedule() {
      if (!frame) frame = requestAnimationFrame(draw);
    }
    function aim(clientX: number, clientY: number) {
      targetX = clientX/window.innerWidth;
      targetY = clientY/window.innerHeight;
      schedule();
    }
    const pointer = (e: PointerEvent) => aim(e.clientX,e.clientY);
    function focus(e: FocusEvent) {
      if (!(e.target instanceof HTMLElement) || !e.target.matches(":focus-visible")) return;
      const b = e.target.getBoundingClientRect();
      aim(b.left+b.width/2,b.top+b.height/2);
    }
    function resize() {
      const unit = Math.max(1.75,window.innerWidth/680,window.innerHeight/420);
      field.width = Math.ceil(window.innerWidth/unit);
      field.height = Math.ceil(window.innerHeight/unit);
      schedule();
    }
    if (still) {
      field.width = 680;
      field.height = 384;
      draw(0);
      return;
    }
    resize();
    window.addEventListener("resize",resize);
    document.addEventListener("visibilitychange",schedule);
    window.addEventListener("pointermove",pointer,true);
    window.addEventListener("pointerdown",pointer,true);
    window.addEventListener("focusin",focus,true);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize",resize);
      document.removeEventListener("visibilitychange",schedule);
      window.removeEventListener("pointermove",pointer,true);
      window.removeEventListener("pointerdown",pointer,true);
      window.removeEventListener("focusin",focus,true);
    };
  }, [enabled, night, fighting, still]);
  return <div className="void-field" data-still={still} aria-hidden="true">
    <canvas ref={canvas} />
  </div>;
}
