import { flare } from "../campaign/crownArt";
import { drawBranch, release } from "../campaign/groveDeal";
import type { StumpDeck } from "../campaign/groveDeck";
import { drawPorter, drawPouch, liftTile } from "./dropArt";
import { dropPose, dropProgress, heldPair, mouth, porter, pouchPose, timing, type Piece, type Setting } from "./dropMotion";

type Surface = CanvasRenderingContext2D;
type Service = { setting: Setting; night: boolean; art: HTMLImageElement; laneX?: number };

export function paintSupply(c: Surface, home: Piece, { setting, night, art, laneX }: Service,
  elapsed = Infinity, targets: Piece[] = [], ground?: StumpDeck["ground"]) {
  const {start, duration} = timing[setting];
  const bearer = (t: number) => setting === "summit" ? porter(home, laneX ?? home.x, t) : undefined;
  const pose = (t: number) => pouchPose(bearer(t)?.bag ?? home, (t - start) / duration,
    setting, targets.length);
  const free = (i: number, t: number) => {
    // The server tosses the far chip first. Spread the pair along the
    // throw so the short toss doesn't overtake and hide the long one.
    const order = setting === "summit" && targets.length > 1 && targets[0].x > targets[1].x ? -1 : 1;
    return dropPose(mouth(pose(t)), targets[i], dropProgress(setting, t, i),
      order * (i - (targets.length - 1) / 2), setting === "void");
  };
  const at = (i: number, t: number) => {
    const tile = free(i,t);
    return ground && i === 1 ? heldPair(free(0,t),tile,t,release,ground.side) : tile;
  };

  function paint() {
    const pouch = pose(elapsed);
    const server = bearer(elapsed);
    if (server) drawPorter(c, server, home.size, night);
    drawPouch(c, pouch, setting, night);
    for (let i = targets.length - 1; i >= 0; i--) {
      const progress = dropProgress(setting, elapsed, i);
      if (progress === 1) {
        const age = (elapsed - start - duration - timing[setting].spacing * i) / .24;
        if (age >= 1) continue;
        const {x, y, size} = targets[i];
        for (let n = 0; n < 5; n++) {
          const angle = 1.257 * n - .61;
          const r = (.49 + .29 * age) * size;
          flare(c, x + r * Math.cos(angle), y + r * Math.sin(angle), Math.sin(Math.PI * age) * size * .13);
        }
      } else if (progress > 0 || i === 0) {
        const tile = at(i, elapsed);
        liftTile(c, tile, pouch, art);
        if (tile.travel > 0 && tile.travel < 1) {
          const gleam = Math.sin(Math.PI * tile.travel);
          for (let n = 0; n < 3; n++) {
            const trail = at(i, elapsed - (.034 + n * .023));
            const x = trail.x + (n % 2 ? -.43 : .42) * trail.size;
            flare(c, x, trail.y + trail.size * .26, (1 - n * .26) * gleam * tile.size * .094,
              setting === "void" ? "#8df4ff" : "#ffdb64");
          }
        }
      }
    }
  }

  if (!ground || !targets.length) return paint();
  drawBranch(c, ground, elapsed, night, time => {
    const tile = at(0, time);
    const edge = ground.side * .42 * tile.size;
    return { gripX: tile.x + Math.cos(tile.angle) * edge, gripY: tile.y + Math.sin(tile.angle) * edge,
      travel: tile.travel, lift: tile.lift };
  }, paint);
}
