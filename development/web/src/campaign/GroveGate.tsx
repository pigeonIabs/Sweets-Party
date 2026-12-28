import { useLayoutEffect, useRef, useState } from "react";
import { useGameSfx } from "../components/GameSfx";
import { groveBark, texture } from "./crownArt";
import layouts from "./landscape.json";
import { ROOT_STOP, type Shape } from "./walk";

export type GroveVisit = { cue: "rise" | "sink" | null; onSeen: () => void };
type Props = Pick<GroveVisit, "cue"> & {
  shape: Shape; open: boolean; night: boolean; motion: boolean; finish: (cue: null) => void;
};

const clamp = (n: number) => Math.max(0, Math.min(1, n));
const smooth = (n: number) => clamp(n) ** 2 * (3 - 2 * clamp(n));
const baseline = 44;
// Back to front. Foot, depth, sideways reach, height, radius, delay in ms.
// The order across the ground differs from the order of the strikes.
const roots = [
  [11, -3, 16, 23, 5, 15],
  [21, -2, -13, 31, 6, 98],
  [10, -1, -6, 19, 5, 0],
  [24, 0, -18, 21, 6, 176],
  [11, 1, 14, 35, 6, 72],
  [20, 3, 8, 17, 4, 140],
  [24, 4, -9, 24, 6, 214],
  [10, 5, 15, 16, 5, 112],
] as const;

function paint(c: CanvasRenderingContext2D, shape: Shape, night: boolean, open: boolean, time: number) {
  const wide = shape === "wide";
  const wood = groveBark[+night];
  const soil = night ? ["#422044","#905069","#ffad86"] : ["#682742","#bd5c42","#ffc477"];
  c.clearRect(0, 0, c.canvas.width, c.canvas.height);
  function run(x: number, y: number, length: number, color: string) {
    c.fillStyle = color;
    c.fillRect(Math.round(x), Math.round(y), length, 1);
  }
  // The portrait island ends just past the tree. Continue its lip on a
  // cloud when a wider portrait viewport shows extra sky to the right.
  if (shape === "tall" && open) {
    const cloud = night ? ["#fff6df","#ffc5ee","#d39df7","#9476d2","#554eaa"]
      : ["#fffef0","#fff8ce","#d0f8ff","#94ddff","#4c95d9"];
    for (let x = 29; x < c.canvas.width; x++) {
      const lobe = (x - 29) % 14 - 7;
      const bottom = 11 - Math.round(lobe*lobe/10);
      for (let y = 0; y <= bottom; y++) {
        if (x < 32 && (y < 2 || y > 6)) continue;
        run(x, baseline+y, 1, cloud[y === bottom ? 4 : y >= bottom-2 ? 3 : y >= bottom-5 ? 2 : y === 1 ? 1 : 0]);
      }
    }
  }
  for (const [foot, depth, reach, height, radius, delay] of roots) {
    const age = time - (open ? (214-delay)*.65 : delay);
    const amount = open ? 1-smooth(age/170) : 1-(1-clamp(age/164))**3;
    const x = wide ? foot*1.4 : foot;
    const y = baseline + depth;
    const h = Math.round(height*amount);
    const r = Math.ceil(radius * amount);
    if (h) {
      run(x-r-1, y, r*2+3, soil[0]);
      run(x-r, y+1, r*2, soil[1]);
      // Reveal the tip first, sliding along the slant. Faceted lighting
      // follows each shaft, with cooler, darker roots behind the front row.
      let lastCenter = Math.round(x + reach*amount*(wide ? 1.4 : 1));
      for (let row = 0; row <= h; row++) {
        const t = row / height;
        const center = Math.round(x + reach * (amount-t) * (wide ? 1.4 : 1) + Math.sin(t*Math.PI)*Math.sign(reach));
        const half = Math.round(radius*t**.78);
        const line = y-h+row;
        // Join steep diagonals even where the point is only one pixel wide.
        const left = Math.min(center-half, lastCenter+1);
        const right = Math.max(center+half, lastCenter-1);
        run(left, line, right-left+1, wood[0]);
        lastCenter = center;
        for (let px = 1-half; px < half; px++) {
          const facet = px/half;
          const light = facet < -.55 ? 4 : facet < -.18 ? 6 : facet < .23 ? 5 : facet < .6 ? 3 : 2;
          const shade = Number(depth < 0) + Number(row > h-3) + Number(t > .68 && facet > .25);
          run(center+px, line, 1, wood[Math.max(1, light-shade)]);
        }
      }
      run(x-r, y+1, 2, soil[2]);
      run(x+r-2, y, 3, soil[1]);
    }
    const p = age / 285;
    if (p <= 0 || p >= 1) continue;
    for (const side of [-1,1]) {
      const dx = side * (2+p*(7+depth));
      const dy = 4*p*(1-p);
      run(x+dx, y-dy*(9+depth), 2, soil[1]);
      run(x+dx, y-dy*(9+depth)-1, 1, soil[2]);
      const size = Math.ceil(3*(1-p));
      for (let line = -size; line <= size; line++) {
        const w = Math.round(Math.sqrt(size*size-line*line));
        run(x+dx-w, y-4*dy+line, w*2+1, line < 0 ? wood[5] : wood[4]);
      }
    }
  }
  if (open && time > 300) {
    // A small gold waymarker above the path, clear of the walking sprite.
    const cx = wide ? 30 : 17, cy = baseline-27;
    for (let i = -6; i <= 6; i++) {
      const d = Math.abs(i);
      const left = d <= 3 ? -7 : -1;
      run(cx+left, cy+i, 9-d-left, "#412051");
      if (d < 6) {
        const start = d <= 2 ? -6 : 0;
        run(cx+start, cy+i, 7-d-start, i < -1 ? "#fffbd1" : i > 1 ? "#ff8c34" : "#ffda42");
      }
    }
  }
}

// Composite at the original resolution before the camera scales anything.
// Fractional CSS crops of the strip can otherwise show the adjacent frame.
export function DreamLand({ land, breeze, arc, ...gate }: Props & { land: string; breeze: string; arc?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState("");
  const { shape, motion } = gate;
  const { width, height, doors, falls } = layouts[shape];
  useLayoutEffect(() => {
    const ctx = ref.current!.getContext("2d")!;
    const map = texture(land);
    const rainbow = arc && texture(arc);
    const strip = motion && texture(breeze);
    let disposed = false, wind = 0, water = 0;
    const images = [map, rainbow, strip].filter((img): img is HTMLImageElement => !!img);
    Promise.all(images.map(img => img.decode().catch(() => {}))).then(() => {
      if (disposed) return;
      ctx.imageSmoothingEnabled = false;
      if (map.naturalWidth) ctx.drawImage(map, 0, 0);
      if (rainbow && rainbow.naturalWidth) ctx.drawImage(rainbow, width/2, height/2);
      setReady(land);
      if (!strip || !strip.naturalWidth) return;
      const [bx, by] = doors[2];
      const [fx, fy] = falls;
      let i = 0, j = 0;
      wind = window.setInterval(() => {
        i = (i+1)%12;
        ctx.drawImage(strip, i*44, 0, 44, 44, width/2+bx+18, height/2+by-60, 44, 44);
      }, 150);
      water = window.setInterval(() => {
        j = (j+1)%12;
        ctx.drawImage(strip, j*44, 44, 44, 60, width/2+fx-8, height/2+fy, 44, 60);
      }, 110);
    });
    return () => {
      disposed = true;
      clearInterval(wind);
      clearInterval(water);
    };
  }, [land, arc, breeze, motion, width, height, doors, falls]);
  return <>
    <canvas ref={ref} className="stage-land" width={width*2} height={height*2} aria-hidden="true" />
    {ready === land && <GroveGate {...gate} />}
  </>;
}

function GroveGate({ shape, night, open, motion, cue, finish }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { play } = useGameSfx();
  const { width, height, doors } = layouts[shape];
  const [x,y] = doors[3];
  useLayoutEffect(() => {
    const canvas = ref.current!;
    const ctx = canvas.getContext("2d")!;
    if (!motion || !cue || open !== (cue === "sink")) {
      paint(ctx, shape, night, open, Infinity);
      if (cue) finish(null);
      return;
    }
    const field = canvas.closest<HTMLElement>(".stage-world")!;
    const layers = field.querySelectorAll<HTMLElement>(".stage-scene, .map-motion");
    // Arrive, hold the camera still for the entire strike and dust, then
    // give the player a beat to see the new path before easing back out.
    const panIn = open ? 600 : 800;
    const lead = panIn + 120;
    const panOut = open ? 560 : 720;
    const pullBack = lead + (open ? 825 : 1080);
    const duration = pullBack + panOut;
    let start = -1, frame = 0, sounded = false;
    function animate(now: number) {
      if (start < 0) start = now;
      const elapsed = now-start;
      const t = (elapsed-lead) / 1.5;
      const focus = smooth(elapsed/panIn) * (1-smooth((elapsed-pullBack)/panOut));
      // Pan both native-pixel layers around the tree. The controls stay put.
      const zoom = 1 + focus*(shape === "tall" ? .38 : .46);
      const dx = (.61-(x+16)/width)*focus;
      const dy = (.55-(y-50)/height)*focus;
      for (const layer of layers) {
        layer.style.transformOrigin = (x+16)/width*100+"% "+(y-50)/height*100+"%";
        layer.style.transform = `translate(${dx*100}%, ${dy*100}%) scale(${zoom})`;
      }
      if (t >= 0 && !sounded) {
        sounded = true;
        play("crown-root", { volume: .44, pitch: open ? .8 : 1.05 });
      }
      paint(ctx, shape, night, open, t);
      if (elapsed < duration) frame = requestAnimationFrame(animate);
      else finish(null);
    }
    paint(ctx, shape, night, open, -lead);
    frame = requestAnimationFrame(animate);
    return () => {
      cancelAnimationFrame(frame);
      for (const layer of layers) {
        layer.style.transform = "";
        layer.style.transformOrigin = "";
      }
    };
  }, [cue, finish, height, motion, night, open, play, shape, width, x, y]);
  return <canvas ref={ref} className="grove-gate" role="img" width={96} height={56}
    aria-label={open ? "Path to World 2. Hold right at the edge for half a second." : "Whispy Woods’ roots block the path to World 2."}
    style={{left:(x+ROOT_STOP)/width*100+"%", top:(y-baseline)/height*100+"%",
      width:96/width*100+"%", height:56/height*100+"%"}} />;
}
