import { flare, glow, shadow, stamp } from "../campaign/crownArt";
import type { Pouch, Setting, Tile, porter } from "./dropMotion";
import { cloth } from "./pouchCloth";
import { lip, project } from "./pouchModel";

type Surface = CanvasRenderingContext2D;
const { PI, sin, abs } = Math;

export function drawPorter(c: Surface, p: ReturnType<typeof porter>, size: number, night: boolean) {
  c.save();
  c.imageSmoothingEnabled = false;
  shadow(c, p.x, p.floor, size * (.229 - .07 * p.jump), night);
  stamp(c, p.pose, p.x, p.y, size * .018, p.face, 0, night);
  c.restore();
}

export function drawPouch(c: Surface, p: Pouch, setting: Setting, night: boolean) {
  c.save();
  if (setting === "grove") shadow(c,p.x,p.y,.46*p.size,night);
  c.translate(p.x, p.y);
  c.rotate(p.angle);
  if (setting === "void") {
    glow(c, .01*p.size, -.46*p.size, .72*p.size, "#9b53ffad");
    glow(c, .06*p.size, -.44*p.size, .51*p.size, "#58f7ff99");
  }
  c.imageSmoothingEnabled = true;
  c.imageSmoothingQuality = "high";
  c.scale(p.size, p.size);
  const scale = setting === "table" ? 256 : setting === "void" ? 208 : 132;
  cloth(c, p, night || setting === "void", scale);
  c.restore();
}

// Follow the actual front half of the rolled hem. Once both lower corners
// of the chip have cleared it the whole tile can turn towards its owner.
export function liftTile(c: Surface, tile: Tile, p: Pouch, art: HTMLImageElement) {
  if (tile.lift === 0 && tile.travel === 0) return;
  c.save();
  if (tile.travel === 0 && tile.lift < (p.laid ? 1 : .82)) {
    const view = c.getTransform();
    c.translate(p.x, p.y);
    c.rotate(p.angle);
    c.scale(p.size, p.size);
    const {edge} = lip(p);
    c.beginPath();
    // Beyond the two corners of the hem the tile is clear of the
    // cloth. Let it fan sideways there, especially on a paired draw.
    for (let j = 0; j<=40; j++) {
      const [x,y] = project(edge(PI * (p.laid ? j/40 : 1-j/40)), p.laid);
      if (j === 0) c.moveTo(p.laid ? x : -4,p.laid ? 4 : y);
      c.lineTo(x,y);
      if (j === 40) c.lineTo(4,y);
    }
    c.lineTo(4,-4);
    c.lineTo(-4,-4);
    if (p.laid) c.lineTo(-4,4);
    c.clip();
    c.setTransform(view);
  }
  drawTile(c, tile, art);
  c.restore();
}

function drawTile(c: Surface, tile: Tile, art: HTMLImageElement) {
  const { x, y, size, angle, pitch, lift } = tile;
  const thickness = size * (.044 + .095 * abs(sin(pitch)));
  const width = size, height = size * Math.cos(pitch);
  c.save();
  c.translate(x, y);
  c.rotate(angle);
  const face = (y: number, color: string) => {
    c.beginPath();
    c.roundRect(-width * .457, y - height * .458, width * .914, height * .916, size * .075);
    c.fillStyle = color;
    c.fill();
  };
  if (lift) {
    glow(c, 0, 0, size * 1.03 * lift, "#ffdf718f");
    c.shadowColor = "#32183970";
    c.shadowOffsetY = lift * 5;
    c.shadowBlur = lift * 7;
  }
  face(thickness, "#764134");
  c.shadowColor = "transparent";
  face(thickness * .65, "#d99f68");
  face(0, "#fff6d6");
  c.imageSmoothingEnabled = true;
  c.imageSmoothingQuality = "high";
  if (art.naturalWidth) c.drawImage(art, -width/2, -height/2, width, height);
  if (lift) flare(c, -.335 * width, -.34 * height, lift * size * .16, "#ffe381");
  c.restore();
}
