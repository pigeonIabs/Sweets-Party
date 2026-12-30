import type { WorldId } from "../game/stages";
import type { Passage } from "../game/campaign";
import layouts from "./landscape.json";

export type Shape = keyof typeof layouts;
export type Action = "left" | "right" | "jump" | "inhale" | "down" | "door";
export type Footfall = "jump" | "float" | "inhale" | "splash" | "land" | "door";

type Flight = { from: number; to: number; rise: number };
type Surface = { left: number; right: number; y: number; passThrough?: boolean; flight?: Flight };
// A scrolling walk uses a continuous solid floor plus one-way ledges.
// Keep controls, poses, jump timing, sound and landing effects common to both maps.
export type WalkPath = {
  spawn: number; spawnY?: number; length: number; limit: number;
  heightAt: (x: number, feet?: number) => number; ceilingAt: (x: number, feet?: number) => number;
  overhang?: {wall:number;drop:number;rim:number;roof:number;headroom:number};
  ledges: readonly [number, number, number, ...unknown[]][];
  doors: readonly [number, number, ...unknown[]][];
  doorReach?: Readonly<Record<number, number>>;
  cliffs?: readonly [edge:number,top:number][];
};
type Trip = {
  door: number; offset: number; enter: boolean; time: number; duration: number;
  x: number; y: number; lift: number;
  crossing?: {up:number;across:number;down:number};
  via?: {x:number;y:number;distance:number}[];
};
const AIR = -1;
const DIVE_SPEED = 286;
const SKID_TIME = .28;
const APPROACH = 5; // The last flight to the castle, after the four doors and the boat.
const DOOR_SECONDS = .38;
// Keep the takeoff spot at the lip of Candy Creek outside the old door.
// Even on the square map the player has 15 pixels between door and edge.
const DOOR_REACH = 14;
// Half the opening between the jambs on the scrolling maps.
export const TRAIL_DOOR_REACH = 12;
// Distance from the tree's door to Kirby's center when touching the first root.
export const ROOT_STOP = 16;
const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));
const approach = (v: number, end: number, delta: number) => v + clamp(end - v, -delta, delta);

// Use one anchor for the button, suction range, assisted approach and flight
// into Kirby's mouth. Resolve it again if the map changes shape mid-pull.
export function inhaleTarget(shape: Shape, item: Passage) {
  const layout = layouts[shape];
  if (item === "peak") {
    const [x,y] = layout.starDoors[3];
    return { door: 3, x, y: y-18, size: 40, approach: -23 };
  }
  const [x,y] = layout.cityDoors[2];
  return { door: 2, x: x+28, y: y-16, size: 30, approach: 0 };
}

// The walk follows the distance covered by the feet, including assisted
// walks. Each float stroke plays out and back without repeating the tips.
const walkPose = (pixels: number) => 6 + Math.floor(pixels / 5) % 10;
function floatPose(seconds: number, moving: boolean) {
  if (seconds < .05) return 19;
  if (seconds < .10) return 20;
  const beat = Math.floor((seconds - .10) * 14);
  return moving ? 26 - Math.abs(beat % 10 - 5) : 31 - Math.abs(beat % 8 - 4);
}

// Work in native art pixels, with (x,y) at the soles. Each door owns its
// matching surface. The last surface is the water below the islands.
function terrain(shape: Shape, world: WorldId) {
  const { width, height, doors, starDoors, cityDoors, cloud: [cx, cloud], falls: [fx, fy] } = layouts[shape];
  const speed = shape === "wide" ? 100 : shape === "tall" ? 68 : 86;
  if (world !== 1) {
    const positions = world === 2 ? starDoors : cityDoors;
    const water = height - (shape === "tall" ? 27 : 17);
    const [[ax,ay],[bx,by],[cx,cy],[dx,dy]] = positions;
    const { boat: [boatX, boatY, half], cityEdges: [wall, west, east, tower] } = layouts[shape];
    const {radius,pier,gate} = layouts[shape].harbor;
    const floors: Surface[] = world === 2 ? [
      { left: ax-35, right: ax+35, y: ay, passThrough: true },
      { left: bx-radius, right: bx+radius, y: by },
      { left: pier[0], right: pier[1], y: cy, passThrough: true },
      { left: gate, right: width, y: dy, passThrough: shape === "tall" },
      { left: boatX-half, right: boatX+half, y: boatY, passThrough: true },
    ] : [
      { left: 0, right: wall, y: ay },                    // Dusk Gate
      { left: tower, right: width, y: by },               // Clock balcony
      { left: west, right: east, y: cy },                 // Crystal roof
      { left: dx-52, right: dx+52, y: dy, passThrough: true },
      { left: wall, right: west, y: ay+7 },
      { left: east, right: tower, y: cy+14 },
    ];
    if (world === 2) {
      if (shape === "tall") {
        // Two flights share a landing. Walk right from the pier, turn
        // left on the landing, then right to the gate. Down drops through.
        const [top, turn, end, y] = layouts.tall.harbor.landing;
        floors[2].right = end;
        floors[2].flight = { from: pier[1], to: end, rise: cy-y };
        floors.push({ left: top, right: width, y, passThrough: true,
          flight: { from: turn, to: top, rise: y-dy } });
      } else {
        floors.push({ left: pier[1], right: gate, y: cy, flight: { from: pier[1], to: gate, rise: cy-dy } });
      }
    }
    floors.push({ left: 0, right: width, y: water });
    return { shape, worldId: world, floors, width, doors: positions, water, speed };
  }
  const [[, grass], , [bx, beach], [dx, castle]] = doors;
  const water = beach + 17;
  const floors: Surface[] = [
    { left: 0, right: fx, y: grass },
    { left: fx - 24, right: fx + 20, y: fy, passThrough: true },
    { left: bx - 25, right: bx + 38, y: beach },
    { left: dx - (shape === "wide" ? 54 : shape === "tall" ? 48 : 51),
      right: shape === "tall" ? dx + 48 : width, y: castle, passThrough: shape === "tall" },
    { left: cx - 35, right: cx + 35, y: cloud, passThrough: true },
    { left: 0, right: width, y: water },
  ];
  return { shape, worldId: world, floors, width, doors, water, speed };
}

// Twelve or more shallow treads. Mirror the profile of the stone flight
// in harbor.mjs, including while the player is airborne above it.
function groundY(pad: Surface, x: number) {
  if (!pad.flight) return pad.y;
  const { from, to, rise } = pad.flight;
  const steps = Math.ceil(rise / 3);
  const run = (Math.round(x) - from) * Math.sign(to - from);
  const step = clamp(Math.floor(run * steps / Math.abs(to - from)), 0, steps);
  return pad.y - Math.round(step * rise / steps);
}

export class MapWalk {
  world: ReturnType<typeof terrain>;
  x: number;
  y: number;
  face = 1;
  vx = 0;
  vy = 0;
  floor: number;
  margin = 14;
  private pathOpen = false;
  private exitX = 0;
  private pushingSince: number | null = null;
  private screenCeiling = 50;
  // Progress locks the fight, never the sky above the city.
  get rise() { return !this.path && this.world.worldId === 3 ? layouts[this.world.shape].rise : 0; }
  get ceiling() { return this.screenCeiling - this.rise; }
  get camera() {
    if (!this.rise) return 0;
    const h = layouts[this.world.shape].height;
    const threshold = this.world.doors[3][1];
    // Keep the city still until takeoff and settle on the upper room before landing.
    const t = clamp((h*.4 - this.y) / (h*.4 - threshold - 9), 0, 1);
    return t * this.rise;
  }
  trip: Trip | null = null;
  get doorProgress() {
    const trip = this.trip;
    return trip?.enter ? clamp((trip.time - trip.duration)/DOOR_SECONDS, 0, 1) : 0;
  }
  effect: { x: number; y: number; age: number; first: number } | null = null;
  private coyote = 0;
  private sinceJump = Infinity;
  private lift = 0;
  private breathing = 0;
  private landing = 0;
  private stride = 0;
  private flap = 0;
  private wind = 0;
  private duck = false;
  private floating = false;
  private recoil?: { coast: number; brake: number };
  get knockedDown() { return !!this.recoil && this.floor === AIR; }
  get skidding() { return !!this.recoil && this.floor !== AIR; }
  private skip = AIR;
  private sound: (cue: Footfall) => void;

  constructor(shape: Shape, start: number, aim: number, saved: boolean, sound: (cue: Footfall) => void,
    world: WorldId = 1, private readonly path?: WalkPath) {
    this.world = terrain(shape, world);
    this.sound = sound;
    if (path) {
      this.world.width = path.length;
      this.world.speed = 132;
      this.world.doors = path.doors.map(([x,y]) => [x,y]);
      this.world.floors = path.ledges.map(([left,right,y]) => ({left,right,y,passThrough:true}));
      this.floor = this.world.floors.length;
      this.world.floors.push({left:0, right:path.length, y:Infinity});
      this.x = path.spawn;
      this.y = path.heightAt(this.x,path.spawnY);
      this.screenCeiling = path.ceilingAt(this.x,this.y);
      return;
    }
    this.floor = start;
    const [x, y] = this.world.doors[start];
    if (aim !== start && !saved) {
      this.face = Math.sign(this.world.doors[aim][0] - x) || 1;
      const pad = this.world.floors[start];
      this.x = clamp(x + this.face * 21, pad.left, pad.right);
    } else {
      const pad = this.world.floors[start];
      this.x = saved ? x : Math.max(16, pad.left + 2, x - 29);
    }
    this.y = y;
  }

  // Resizing can switch between three *different* arrangements of the
  // islands. Preserve the door a player is standing beside or heading to.
  resize(shape: Shape, margin: number, ceiling: number, extraRight = 0, pathOpen = false) {
    const old = this.world;
    this.margin = margin;
    this.screenCeiling = ceiling;
    if (shape !== old.shape) {
      const world = this.world = terrain(shape, old.worldId);
      if (old.doors[this.floor]) {
        const pad = world.floors[this.floor];
        this.x = clamp(world.doors[this.floor][0] + this.x - old.doors[this.floor][0], pad.left, pad.right);
        this.y = groundY(pad, this.x);
      } else if (this.floor !== AIR) {
        const before = old.floors[this.floor];
        const after = world.floors[this.floor];
        const fraction = clamp((this.x - before.left) / (before.right - before.left), 0, 1);
        this.x = after.left + (after.right - after.left) * fraction;
        this.y = groundY(after,this.x);
      } else {
        this.x *= world.width / old.width;
        this.y *= this.y < 0 && this.rise ? this.rise / layouts[old.shape].rise : world.water / old.water;
      }
    }
    if (this.world.worldId === 1) {
      // The painting can extend past its nominal bounds on a wide display.
      this.pathOpen = pathOpen;
      this.exitX = this.world.width + extraRight - margin;
      this.world.floors[3].right = this.exitX + margin;
      this.pushingSince = null;
    }
    this.y = Math.max(this.ceiling, this.y);
    this.confine();
    const trip = this.trip;
    if (trip && old.shape !== shape) this.travel(trip.door, trip.enter, false, trip.offset);
  }

  private get inWater() { return !this.path && this.floor === this.world.floors.length - 1; }

  // Use the input clock here. Physics time is capped on dropped frames.
  checkExit(now: number, held: ReadonlySet<Action>) {
    if (!this.pathOpen || this.floor !== 3 || this.x < this.exitX || this.trip ||
        !held.has("right") || held.has("left") || held.has("down") || this.breathing) {
      this.pushingSince = null;
      return false;
    }
    this.pushingSince ??= now;
    return now - this.pushingSince > 500;
  }

  doorReach(index: number) {
    return this.path?.doorReach?.[index] ?? TRAIL_DOOR_REACH;
  }

  get near() {
    if (this.path) return this.floor === AIR ? AIR : this.path.doors.findIndex(
      ([x,y],i) => Math.abs(this.y-y) < 3 && Math.abs(this.x-x) <= this.doorReach(i));
    const door = this.world.doors[this.floor];
    return door && Math.abs(this.x - door[0]) <= DOOR_REACH ? this.floor : AIR;
  }

  get canInhale() {
    return !this.trip && this.floor !== AIR && !this.floating;
  }

  get inhaling() {
    return this.canInhale && this.breathing > 0;
  }

  stopInhale() {
    this.breathing = 0;
  }

  touchesStar(x: number, y: number) {
    // The sprite origin is at the soles. Floating adds eight pixels
    // above the jumping pose. Include the star's points and a pixel of grace.
    const height = this.floating ? 32 : 24;
    const padding = 7;
    return Math.abs(x - this.x) <= 20 && y >= this.y - height - padding && y <= this.y + padding;
  }

  get active() {
    return !!(this.trip || this.effect || this.floor === AIR || this.vx || this.landing || this.breathing);
  }

  get resting() {
    return !this.trip && this.floor !== AIR && !this.vx && this.pushingSince === null &&
      !this.landing && !this.breathing && !this.duck;
  }

  get pose() {
    const trip = this.trip;
    if (trip) {
      if (trip.enter && trip.time >= trip.duration) return 48 + Math.min(7, Math.floor((trip.time - trip.duration) * 21));
      if (trip.lift < 6) return walkPose(Math.abs(this.x - trip.x));
      if (trip.duration > .44 && trip.time > .1 && trip.time < trip.duration - .09) return floatPose(trip.time - .1, true);
      return trip.time < trip.duration * .5 ? 16 : 18;
    }
    if (this.inhaling) {
      const breeze = Math.floor(this.wind * 14) % 4;
      if (this.inWater) return 44 + breeze;
      if (this.wind < .16) return 32 + Math.floor(this.wind * 25);
      if (this.breathing < .06) return this.breathing < .03 ? 33 : 35;
      return 36 + breeze;
    }
    if (this.inWater) return 40 + Math.floor(this.stride / 8) % 4;
    if (this.floor !== AIR) {
      if (this.skidding) return this.landing > SKID_TIME - .04 ? 4 : this.landing > .04 ? 18 : 3;
      if (this.duck) return 5;
      if (this.landing) return this.landing > .052 ? 4 : 3;
      return this.pushingSince !== null || Math.abs(this.vx) > 6 ? walkPose(this.stride) : 0;
    }
    if (this.floating) return floatPose(this.flap, Math.abs(this.vx) > 8);
    return this.vy < -60 ? 16 : this.vy < 44 ? 17 : 18;
  }

  groundBelow() {
    let below = this.path ? this.path.heightAt(this.x,this.y) : this.world.water;
    for (const pad of this.world.floors) {
      const y = groundY(pad,this.x);
      if (this.x >= pad.left && this.x <= pad.right && y >= this.y && y < below) below = y;
    }
    return below;
  }

  private puff(wet: boolean) {
    this.effect = { x: this.x, y: this.y, age: 0, first: wet ? 56 : 60 };
  }

  private fly() {
    if (!this.floating) {
      this.floating = true;
      this.flap = 0;
      this.sound("float");
    }
    this.vy = Math.min(-77, this.vy);
    this.lift = .16;
    this.sinceJump = Infinity;
  }

  knockDown(stopX: number) {
    this.floating = false;
    this.lift = this.coyote = 0;
    const dx = stopX - this.x;
    this.vx = Math.sign(dx) * Math.sqrt(12800 * Math.abs(dx));
    this.vy = 410;
    // The initial kick eases to a glide. Carry that speed onto the grass
    // and brake there, reserving half a skid's worth of travel at glide speed.
    const flight = (this.groundBelow() - this.y) / this.vy;
    const kick = .056;
    const coast = (dx - this.vx * kick / 2) / (flight + (SKID_TIME - kick) / 2);
    this.recoil = { coast, brake: Math.abs(this.vx - coast) / kick };
  }

  press(action: Action) {
    if (this.knockedDown || this.trip?.enter || (action === "inhale" && !this.canInhale)) return;
    if (this.skidding && action !== "down") {
      this.recoil = undefined;
      this.vx = this.landing = 0;
    }
    this.trip = null;
    if (action === "jump") {
      this.breathing = 0;
      if (this.floor !== AIR || this.coyote > 0) {
        if (this.floor !== AIR) this.puff(this.inWater);
        // A tap on the trail clears a 53px stone step with room to spare.
        // Keep the shorter, variable jump on the original island maps.
        this.vy = this.path ? -274 : -245;
        this.coyote = this.sinceJump = this.landing = 0;
        this.floor = AIR;
        this.sound("jump");
      } else this.fly();
    } else if (action === "inhale") {
      // Reaching a campaign obstacle can extend an inhale on its first frame.
      if (!this.inhaling) {
        this.wind = 0;
        this.sound("inhale");
      }
      this.breathing = .38;
    } else if (action === "left" || action === "right") {
      this.face = action === "left" ? -1 : 1;
      // A press and release between two frames is still a one-pixel step.
      // Only held input builds speed, starting from rest even on reversal.
      if (this.face * this.vx <= 0) {
        this.vx = 0;
        if (!this.duck && !this.breathing) {
          const oldX = this.x;
          this.x += this.face;
          this.confine(oldX);
        }
      }
    } else if (action === "down" && this.world.floors[this.floor]?.passThrough) {
      this.skip = this.floor;
      this.breathing = 0;
      this.floor = AIR;
      this.vy = 96;
    }
  }

  settleAtDoor(){
    this.recoil=undefined;
    this.landing=this.vx=this.vy=0;
    this.duck=false;
  }

  // Clicking a door is an assisted hop. Walking or jumping interrupts a
  // preview. Only an explicitly confirmed entry can start a game.
  travel(door: number, enter: boolean, instant = false, offset = 0) {
    this.recoil = undefined;
    const [center, y] = this.world.doors[door];
    const x = center + offset;
    const distance = Math.hypot(x - this.x, y - this.y);
    // Walk to a nearby door. Longer flights take proportionally longer,
    // even when the target is at the opposite end of the map.
    const walk = this.path ? Math.abs(this.y-y) < 3 && distance <= 46 : this.floor === door;
    let lift = walk || distance <= DOOR_REACH ? 0 :
      Math.min(62, 5 + distance * .36, Math.max(0, Math.min(this.y, y) - this.ceiling));
    const speed = this.world.speed * (lift ? 1.5 : 1);
    // A single arc can intersect a vertical cliff. Rise on the low side,
    // clear the whole lip, then descend at the destination.
    let crossing:Trip["crossing"];
    for(const [edge,top] of this.path?.cliffs??[]){
      if((Math.round(this.x)<edge)===(Math.round(x)<edge))continue;
      const clearance=Math.min(top,this.y,y);
      if(clearance<Math.max(this.y,y)){
        crossing={up:Math.max(crossing?.up??0,this.y-clearance),across:Math.abs(x-this.x),
          down:Math.max(crossing?.down??0,y-clearance)};
      }
    }
    let length=crossing?crossing.up+crossing.across+crossing.down:distance;
    // The gate is *under* a walkable lip. A direct arc to or from it would
    // go through the cliff. Route assisted travel around its outside edge.
    let via:Trip["via"];
    const ledge=this.path?.overhang;
    if(ledge){
      const lower=ledge.roof+ledge.headroom;
      const onApron=(u:number,v:number)=>u>ledge.wall&&v>=lower;
      const fromBelow=this.x<ledge.drop&&onApron(this.x,this.y);
      const toBelow=x<ledge.drop&&onApron(x,y);
      if(fromBelow||toBelow){
        crossing=undefined;
        length=distance;
        if(onApron(this.x,this.y)&&onApron(x,y)){
          lift=Math.min(lift,Math.min(this.y,y)-lower);
        }else{
          const upper=fromBelow?{x,y}:{x:this.x,y:this.y};
          const edge=ledge.drop+26, low=lower+37;
          const top=Math.min(upper.y,ledge.rim-20);
          const bend=upper.x<ledge.drop
            ? [{x:edge,y:low},{x:edge,y:top},{x:upper.x,y:top}]
            : [{x:Math.max(edge,upper.x),y:low}];
          if(toBelow)bend.reverse();
          length=0;
          via=[{x:this.x,y:this.y,distance:0}];
          for(const point of [...bend,{x,y}]){
            const last=via[via.length-1];
            length+=Math.hypot(point.x-last.x,point.y-last.y);
            if(length>last.distance)via.push({...point,distance:length});
          }
        }
      }
    }
    const duration = instant || distance < 2 ? 0 : Math.min(3.2, .08 + length / speed);
    if (x !== this.x) this.face = x > this.x ? 1 : -1;
    this.vx = this.vy = this.landing = this.breathing = this.coyote = this.lift = 0;
    this.sinceJump = Infinity;
    this.floating = this.duck = false;
    this.floor = this.skip = AIR;
    this.effect = null;
    this.trip = { door, offset, enter, x: this.x, y: this.y, time: instant ? 1 : 0, duration, lift, crossing, via };
    if (lift && duration && !enter) this.sound("jump");
  }

  private advanceTrip(dt: number, trip: Trip) {
    const [center, y] = this.world.doors[trip.door];
    const x = center + trip.offset;
    const t = trip.duration && trip.time < trip.duration ? trip.time / trip.duration : 1;
    const ease = t*t*(3 - 2*t);
    const arc=4*t*(1-t)*trip.lift;
    if(trip.via && t<1){
      const path=trip.via;
      const distance=ease*path[path.length-1].distance;
      let i=1;
      while(i<path.length-1&&distance>path[i].distance)i++;
      const a=path[i-1], b=path[i];
      const f=(distance-a.distance)/(b.distance-a.distance);
      this.x=a.x+f*(b.x-a.x);
      this.y=a.y+f*(b.y-a.y);
      if(a.x!==b.x)this.face=b.x>a.x?1:-1;
    }else if(trip.crossing && t<1){
      const {up,across,down}=trip.crossing;
      const done=ease*(up+across+down);
      const fraction=clamp((done-up)/across,0,1);
      this.x=trip.x+(x-trip.x)*fraction;
      this.y=trip.y-Math.min(up,done)+Math.max(0,done-up-across)-arc;
    }else{
      this.x = trip.x + (x - trip.x) * ease;
      this.y = trip.y + (y - trip.y) * ease - arc;
    }
    if (this.path) {
      this.screenCeiling = this.path.ceilingAt(this.x,this.y);
      this.y = clamp(this.y,this.screenCeiling,this.path.heightAt(this.x,this.y));
    }
    if (t === 1) {
      if (this.floor === AIR && trip.enter) this.sound("door");
      this.floor = trip.door;
      if (this.path) {
        const pad = this.path.ledges.findIndex(([l,r,h])=> x >= l && x <= r && y === h);
        this.floor = pad < 0 ? this.path.ledges.length : pad;
      }
      if (!trip.enter || trip.time >= trip.duration + DOOR_SECONDS) {
        this.trip = null;
        this.landing = trip.enter ? 0 : .088;
        if (trip.enter) return trip.door;
      }
    }
    trip.time += dt;
    return AIR;
  }

  private confine(previousX = this.x) {
    if (this.path) {
      this.x = clamp(this.x, this.margin, this.path.limit);
      // A vertical return from the low side requires a jump. The painted
      // slopes change by at most one pixel per horizontal pixel.
      const surface = this.path.heightAt(this.x,this.y);
      if (this.y > surface + 2) this.x = previousX;
      // A tap can move one pixel between physics steps. Resolve shallow
      // contact now so the following downward sweep starts above the floor.
      else if (this.y > surface) this.y = surface;
      return;
    }
    const { floors, width, shape } = this.world;
    const right = this.pathOpen ? this.exitX : width - this.margin;
    this.x = clamp(this.x, this.margin, right);
    if (this.world.worldId === 2) {
      // In portrait the wharf is in front of the gatehouse. Swimmers
      // pass under the piles, but cannot swim through the sandbank.
      const cay = floors[1], stairs = floors[APPROACH];
      if (this.floor === AIR || this.inWater) {
        // The pier overhangs open water. The stone pier abutment is
        // solid below the deck, including on the portrait map.
        const deck = floors[2];
        if (this.y > deck.y) this.x = Math.min(this.x, deck.flight?.from ?? deck.right);
        else if (!stairs.passThrough && this.x > stairs.left) this.y = Math.min(this.y, groundY(stairs, this.x));
      }
      if (this.y > cay.y + 1 && this.x > cay.left - 3 && this.x < cay.right + 3) {
        this.x = this.x > (cay.left+cay.right)/2 ? cay.right + 3 : cay.left - 3;
      }
      return;
    }
    if (this.world.worldId === 3) {
      // A bridge is a few pixels below its parapets. Stop at the next
      // wall until Kirby jumps, including after cancelling a guided trip.
      const [gate, clock, roof, , west, east] = floors;
      if (this.y > gate.y + 1) this.x = Math.max(this.x, gate.right + 3);
      if (this.y > clock.y + 1) this.x = Math.min(this.x, clock.left - 3);
      if (this.y > roof.y + 1 && this.x > roof.left - 3 && this.x < roof.right + 3) {
        this.x = this.x < (roof.left + roof.right)/2 ? roof.left - 3 : roof.right + 3;
      }
      // A rotation or interrupted flight can begin below the bridge line.
      const bridge = this.x < roof.left ? west : east;
      if (this.floor === AIR && this.y > bridge.y) this.y = bridge.y;
      return;
    }
    const [grass, , sand, castle] = floors;
    if (!this.pathOpen && this.y <= castle.y + 1) {
      this.x = Math.min(this.x, this.world.doors[3][0] + ROOT_STOP);
    }
    // A swimmer can leave the water at either side by jumping. Prevent
    // swimming through the cliffs or behind the beach.
    if (this.y > grass.y + 1) this.x = Math.max(this.x, grass.right + 7);
    if (shape !== "tall" && this.y > castle.y + 1) this.x = Math.min(this.x, castle.left - 7);
    if (this.y > sand.y + 1 && this.x > sand.left - 7 && this.x < sand.right + 7) {
      this.x = this.x < (sand.left + sand.right) / 2 ? sand.left - 7 : sand.right + 7;
    }
  }

  // Integrate a short, bounded step. Intersect the swept path of the
  // feet with the highest surface crossed on the way down.
  step(dt: number, held: ReadonlySet<Action>): number {
    if (this.trip) return this.advanceTrip(dt, this.trip);
    if (this.effect && (this.effect.age += dt) >= .2) this.effect = null;
    this.landing = Math.max(0, this.landing - dt);
    this.coyote = Math.max(0, this.coyote - dt);
    // Keep the physical hold separate from the grounded animation.
    this.breathing = this.inhaling ? Math.max(held.has("inhale") ? .08 : 0, this.breathing - dt) : 0;
    this.wind += dt;
    this.sinceJump += dt;
    // A swat commits to the dive until the normal swept landing below.
    const axis = this.recoil ? 0 : Number(held.has("right")) - Number(held.has("left"));
    const diving = this.knockedDown || held.has("down");
    this.duck = diving && this.floor !== AIR && !(this.path && axis);
    if (axis) this.face = axis;
    const wet = this.inWater;
    const speed = this.duck ? 0 : this.breathing ? 21 : this.world.speed * (wet ? .62 : this.floating ? .86 : 1);
    // Reach walking speed in 150 ms. Brake more quickly on release so the
    // player can stop by a door or on the edge of a cloud.
    const airborne = this.floor === AIR;
    const ramp = axis ? (airborne ? .18 : .15) : (airborne ? .10 : .06);
    // Holding Jump alone from any of the three rooftops carries Kirby
    // toward the ledge. Steering takes priority, even during the climb.
    let drift = axis * speed;
    if (!axis && this.floating && held.has("jump") && !diving && this.camera > 0 && this.camera < this.rise) {
      drift = clamp((this.world.doors[3][0] - this.x) * 3, -speed, speed);
      if (Math.abs(drift) > 1) this.face = Math.sign(drift);
    }
    const oldX = this.x;
    if (this.recoil) {
      // Integrate only up to touchdown, then use ground friction on the
      // following steps. Held movement resumes once the skid stops.
      const { coast, brake } = this.recoil;
      const time = airborne ? Math.min(dt, (this.groundBelow() - this.y) / this.vy) : dt;
      const target = airborne ? coast : 0;
      const rate = airborne ? brake : Math.abs(coast) / SKID_TIME;
      const before = this.vx;
      this.vx = approach(before, target, time * rate);
      const braking = rate ? Math.abs(before - this.vx) / rate : 0;
      this.x += this.vx * time + (before - this.vx) * .5 * braking;
      if (!airborne && !this.vx) this.recoil = undefined;
    } else {
      this.vx = approach(this.vx, drift, dt * (this.world.speed / ramp));
      this.x += this.vx * dt;
    }
    this.confine(oldX);
    if (this.x === oldX) this.vx = 0;
    this.stride += this.pushingSince !== null ? speed * dt : Math.abs(this.x - oldX);

    const pad = this.world.floors[this.floor];
    if (pad) {
      const oldFloor = this.floor;
      if (this.path && !pad.passThrough) {
        const y = this.path.heightAt(this.x,this.y);
        if (y <= this.y + 2) { this.y = y; return AIR; }
        this.floor = AIR;
      } else if (!this.path && this.world.worldId === 2 && (this.floor === 2 || this.floor === 3 || this.floor === APPROACH)) {
        const stairs = this.world.floors[APPROACH];
        if (this.world.shape === "tall") {
          if (this.floor === 2 && this.x >= pad.right) this.floor = APPROACH;
          else if (this.floor === APPROACH && this.x <= stairs.left) this.floor = 3;
        } else {
          if (this.x >= stairs.left && this.x <= stairs.right) this.floor = APPROACH;
          else if (this.floor === APPROACH) this.floor = this.x < stairs.left ? 2 : 3;
        }
        this.y = groundY(this.world.floors[this.floor], this.x);
        if (this.floor !== oldFloor) return AIR;
      }
      if (this.floor !== AIR && this.x >= pad.left - 2 && this.x <= pad.right + 2) return AIR;
      this.floor = AIR;
      this.breathing = 0;
      this.coyote = .1;
      this.sinceJump = Infinity;
    }
    if (held.has("jump") && !diving && !this.floating && this.sinceJump >= .32 && !this.coyote) this.fly();
    this.lift = diving ? 0 : Math.max(0, this.lift - dt);
    const rising = this.floating && !diving && (this.lift > 0 || held.has("jump"));
    this.flap += dt;
    if (rising) this.vy = approach(this.vy, -76 + 14*Math.sin(this.flap * 12), dt * 660);
    else if (!this.knockedDown) {
      if (!this.path && this.sinceJump < .2 && !held.has("jump")) this.vy = Math.max(-168, this.vy);
      this.vy = Math.min(diving ? DIVE_SPEED : 237, this.vy + dt * (diving ? 1120 : this.floating ? 402 : 620));
      if (diving || this.vy > 75) this.floating = false;
    }
    const oldY = this.y;
    this.y += this.vy * dt;
    // Sliding along a descending rock arch must lower the head as well.
    if (this.path) this.screenCeiling = this.path.ceilingAt(this.x,oldY);
    if (this.y < this.ceiling) {
      this.y = this.ceiling;
      this.vy = 0;
    }
    if (this.skip !== AIR && this.y > this.world.floors[this.skip].y + 2) this.skip = AIR;
    if (this.vy < 0) return AIR;
    for (const [i, ground] of this.world.floors.entries()) {
      const solidPath = this.path && !ground.passThrough;
      const surfaceY=solidPath ? this.path!.heightAt(this.x,this.y) : groundY(ground,this.x);
      const crossedFrom = solidPath ? this.path!.heightAt(oldX,oldY) : ground.flight ? groundY(ground,oldX) : surfaceY;
      if ((this.path && diving && ground.passThrough) || i === this.skip || oldY > crossedFrom || surfaceY > this.y ||
          this.x < ground.left - 2 || this.x > ground.right + 2) continue;
      this.floor = i;
      this.y = surfaceY;
    }
    if (this.floor !== AIR) {
      if (this.vy > 95) {
        this.puff(this.inWater);
        this.sound(this.inWater ? "splash" : "land");
      }
      this.landing = this.skidding ? SKID_TIME : .092;
      this.vy = this.coyote = this.lift = 0;
      this.floating = false;
      this.sinceJump = Infinity;
      // Consume the hold exactly on touchdown. Releasing in flight cancels it.
      if (held.has("inhale")) this.press("inhale");
    }
    return AIR;
  }
}
