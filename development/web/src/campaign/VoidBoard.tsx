import { useLayoutEffect, useRef } from "react";
import { useVisualMotion } from "../components/useVisualMotion";

type Surface = "market" | "player" | "rival" | "deck";
// Pitch, yaw, distance to the camera in face widths. The DOM is the live
// top plane, so hit testing and the saved table calibration stay together.
const angles = {
  market: [19, 10, 6.6],
  player: [16, -3, 6.6],
  rival: [18, -10, 6.6],
  deck: [28, 16, 5.1],
};

export function BoardDepth({ face, count=0 }: { face: Surface; count?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { theme } = useVisualMotion();
  useLayoutEffect(() => {
    const canvas = ref.current!, board = canvas.parentElement!;
    if (!board.closest(".adaptive-table")) return;
    const [pitch, yaw, lens] = angles[face];
    const resize = (width: number) => board.style.setProperty("--lens", width*lens+"px");
    board.style.setProperty("--pitch", pitch+"deg");
    board.style.setProperty("--yaw", yaw+"deg");
    resize(board.offsetWidth);
    const observer = new ResizeObserver(([entry]) => resize(entry.contentRect.width));
    observer.observe(board);
    return () => observer.disconnect();
  }, [face]);
  useLayoutEffect(() => {
    const canvas = ref.current!;
    if (!canvas.closest(".adaptive-table")) return;
    paintEdges(canvas,face,count,theme==="dark");
  }, [face,count,theme]);
  return <canvas className="void-solid" ref={ref} aria-hidden="true" />;
}

const edgeCache = new Map<string, HTMLCanvasElement>();

// The back and every intermediate section of a rounded extruded board are
// projected back onto its face along the camera ray. Rasterize them together
// and cache the resulting extrusion per face/count/theme to avoid redundant
// gradient loops and multi-megabyte VRAM allocations.
function paintEdges(canvas: HTMLCanvasElement, face: Surface, count: number, night: boolean) {
  const isDeck = face==="deck";
  const key = `${face}:${isDeck ? count : 0}:${night ? 1 : 0}`;
  let cached = edgeCache.get(key);
  if (!cached) {
    const [pitch,yaw,lens] = angles[face];
    const rad = Math.PI/180;
    const size = isDeck ? 240 : 512;
    const pad = isDeck ? size/4 : size/16;
    const depth = isDeck ? Math.min(.34,count*.0105)*size : (face==="market"?.091:.082)*size;
    const radius = isDeck ? size*.076 : size*.018;
    const cx = -Math.sin(yaw*rad)*Math.cos(pitch*rad)*lens*size;
    const cy = Math.sin(pitch*rad)*lens*size;
    const cz = Math.cos(yaw*rad)*Math.cos(pitch*rad)*lens*size;
    cached = document.createElement("canvas");
    cached.width = cached.height = size+2*pad;
    const ctx = cached.getContext("2d")!;
    ctx.translate(size/2+pad,size/2+pad);
    const inset = isDeck ? 1.8 : 1.25;
    ctx.lineWidth = inset*2;
    const profiles = isDeck ? [
      [1,.46],[.95,.76],[.72,.92],[.15,.99],[.025,1],[0,.75],
    ] : [
      [1,.35],[.95,.54],[.89,.64],[.86,.46],[.81,.69],[.63,.75],
      [.34,.83],[.31,.70],[.27,.81],[.18,.91],[.11,.97],[.075,.6],[.036,1.14],[0,1],
    ];
    const grain = night ? [172,135,109] : [193,152,117];
    const paper = night ? [220,203,188] : [239,219,191];
    const rgb = isDeck ? paper : grain;
    function shade(value: number) {
      return `rgb(${Math.round(value*rgb[0])},${Math.round(value*rgb[1])},${Math.round(value*rgb[2])})`;
    }
    ctx.fillStyle = shade(isDeck ? .86 : .89);
    ctx.beginPath();
    ctx.roundRect(-size/2+inset,-size/2+inset,size-2*inset,size-2*inset,radius-inset);
    ctx.fill();
    const slices = Math.max(1,Math.ceil(depth*1.25));
    let index = 0;
    for (let j=slices;j>=0;j--) {
      const t = j/slices;
      while(index+2<profiles.length && t<profiles[index+1][0]) index++;
      const [lo,p] = profiles[index], [hi,q] = profiles[index+1];
      const light = p+(q-p)*(lo-t)/(lo-hi);
      const z = depth*t, ray = z/(cz+z);
      const half = size*.5*(1-ray);
      const pages = isDeck ? Math.floor(t*count) : 0;
      const lip = isDeck ? .6*Math.sin(pages*12.3) : 0;
      const offsetX = cx*ray + lip;
      const offsetY = cy*ray;
      const level = isDeck ? light*(.87+.1*Math.cos(pages*4.1)+.065*Math.sin(pages*1.3))
        : light+.024*Math.cos(t*51)+.015*Math.cos(t*107);
      const side = ctx.createLinearGradient(offsetX-half,0,offsetX+half,0);
      side.addColorStop(0,shade(level*.64));
      side.addColorStop(.012,shade(level*.81));
      side.addColorStop(.027,shade(level*1.07));
      side.addColorStop(.18,shade(level*1.03));
      side.addColorStop(.68,shade(level*.93));
      side.addColorStop(.974,shade(level*.99));
      side.addColorStop(.99,shade(level*.78));
      side.addColorStop(1,shade(level*.52));
      ctx.strokeStyle = side;
      ctx.beginPath();
      ctx.roundRect(offsetX-half+inset,offsetY-half+inset,2*(half-inset),2*(half-inset),radius*(1-ray)-inset);
      ctx.stroke();
    }
    if (edgeCache.size > 24) edgeCache.clear();
    edgeCache.set(key, cached);
  }
  if (canvas.width !== cached.width || canvas.height !== cached.height) {
    canvas.width = cached.width;
    canvas.height = cached.height;
  }
  const out = canvas.getContext("2d")!;
  out.clearRect(0, 0, canvas.width, canvas.height);
  out.drawImage(cached, 0, 0);
}
