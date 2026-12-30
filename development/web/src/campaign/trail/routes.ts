// Native pixels, measured at the soles. The painter and MapWalk sample this
// same profile. Consecutive points at the same x make a cliff.
export type Place = "grove" | "hill" | "drain" | "void";
type Point = [x: number, y: number];
export type Ledge = [x: number, end: number, y: number, material: "bough" | "log" | "brick" | "cloud" | "grate" | "shard"];
export type Door = [x: number, y: number, name: string];
export type Route = {
  id: Place;
  world: 1 | 2 | 3;
  name: string;
  spawn: number;
  length: number;
  ground: Point[];
  ledges: Ledge[];
  doors: Door[];
  doorReach?: Readonly<Record<number, number>>;
  stars: Point[];
  stop: number;
  exit: number;
};

// Only these small objects sit on the near lip of the walking surface.
// All heights come from the same path used for standing and landing.
// Three consecutive rows hold the small cap patterns.
export const propRow={mushroom:0,shrub:3,daisies:4,poppies:5,ivy:6,reeds:7} as const;
type PathProp = [x:number,kind:keyof typeof propRow,variant?:number];
export const pathProps:Record<Place,readonly PathProp[]> = {
  grove:[[160,"mushroom"],[554,"mushroom",1],[772,"shrub"],[1011,"daisies"],[1226,"mushroom",2],[1385,"poppies"]],
  hill:[[32,"daisies"],[317,"poppies"],[492,"poppies"],[832,"daisies"],[1162,"shrub"],[1396,"poppies"]],
  drain:[[127,"ivy"],[583,"reeds"],[904,"ivy"],[1368,"reeds"]],
  void:[]
};

// The last exposed root touches this edge. The exit lies beyond it.
export const groveEdge = 1590;
// Timings in seconds from entering the last sewer door. Hold the camera
// still from before the latch moves until the open passage is visible.
export const rift={clear:.67,panStart:.7,panEnd:2.08,unlock:2.32,part:2.78,open:3.63,return:4.23,end:5.61} as const;
// The gate sits in the back wall. Both the apron and cliff steps stay
// walkable, even before the two keepers open the portcullis.
export const sluice={x:1620,y:447,wall:1488,drop:1678,rim:184,roof:316,headroom:32,stop:1858,
  panStart:.34,panEnd:1.68,salute:1.75,unlock:2.48,lift:2.77,open:3.71,return:4.14,end:5.48} as const;
// The upper trail and the passage share x coordinates. Reserve the body's
// height when entering the recess, so the feet cannot slip into the rock.
export const bodyRadius = 12;
// Only the mill store is solid up to its roof. The grove's upper bough
// is a one-way ledge with a continuous path underneath.
export const abutments:Partial<Record<Place,Point>>={hill:[733,776]};
export const underCliff = (x:number,feet:number) =>
  x>=sluice.wall+bodyRadius && x<sluice.drop+bodyRadius && feet>=sluice.roof+sluice.headroom;

// Underside of the sandstone, in world pixels. The painter traces this
// edge exactly. The flight limit samples it across the top of the sprite.
const roofLine:Point[]=[
  [sluice.wall,410],[1493,396],[1498,392],[1503,379],[1517,371],
  [1522,360],[1536,354],[1542,346],[1558,343],[1566,335],[1578,334],
  [1590,324],[1602,321],[1613,323],[1625,sluice.roof],[1636,318],
  [1644,326],[1652,327],[1662,337],[1670,333],[sluice.drop,sluice.roof]
];
export function caveRoof(x:number){
  for(let i=1;i<roofLine.length;i++){
    const [r,b]=roofLine[i];
    if(x>r)continue;
    const [l,a]=roofLine[i-1];
    return Math.round(a+(b-a)*Math.max(0,x-l)/(r-l));
  }
  return sluice.roof;
}
const clearance = Array.from({length:sluice.drop-sluice.wall},(_,i)=>{
  let low:number=sluice.roof;
  for(let j=0;j<2*bodyRadius;j++){
    const dx=j-bodyRadius;
    const crown=Math.round(bodyRadius-Math.sqrt(bodyRadius**2-dx*dx));
    low=Math.max(low,caveRoof(sluice.wall+i+j)-crown);
  }
  return low+sluice.headroom;
});
export const caveCeiling=(x:number)=>clearance[Math.floor(x)-bodyRadius-sluice.wall]??sluice.roof+sluice.headroom;
export const runoff={start:sluice.x-23, outlet:1758, fall:30, width:4} as const;
export const pinwheels = [[96,31],[276,31],[495,31],[597,31],[795,31],[913,31],[1264,31],[1544,29]] as const;
export const pennants = [1376,1421] as const;
export const moonDisc = {x:190,y:32,r:14.8} as const;
// The distant shore is nearly level. The shallow bend turns away at the west end.
export const pond = {
  left:1310,
  waterline:(x:number)=>Math.round(351+Math.max(0,1440-x)**2*.004+
    1.6*Math.sin(x*.038)+1.2*Math.cos(x*.071)),
};
export const mills:readonly [number,number,number][]=[];
// Twelve paddles repeat every 30 degrees. The moving rotor sits behind the bearing.
export const waterwheel={x:757,y:308,frames:24,fps:24} as const;
export const millFeed=[716,241,378,13,676,838] as const;
export const spouts=[[151,271,378,69,104,204],millFeed,[1043,244,378,12,1005,1090],[1138,244,378,12,1094,1186]] as const;
export const lanterns = [[303,162],[421,230],[469,259],[878,172],[1302,239],[1442,306],[1592,306]] as const;

// The bricks at the underside of the tunnel trace this profile. The
// headroom above a platform includes a full jump and the inflated sprite.
const tunnelLength=1696;
const vaultLine:Point[]=[[0,90],[78,83],[178,55],[247,51],[340,67],[414,78],[492,103],[572,104],[645,104],[757,104],[834,104],[908,104],[968,97],[1078,59],[1133,68],[1215,114],[1314,140],[1391,169],[1525,167],[1615,187],[1696,192]];
export function sewerRoof(x:number) {
  for(let i=1;i<vaultLine.length;i++){
    const [r,b]=vaultLine[i];
    if(x>r)continue;
    const [l,a]=vaultLine[i-1], t=Math.max(0,(x-l)/(r-l));
    return Math.round(a+(b-a)*t*t*(3-2*t)+2*Math.cos(x*.072));
  }
  return vaultLine[vaultLine.length-1][1];
}
// The upper outline of the inflated poses includes raised hands at
// +/-13 pixels. Use their swept outline so flapping never bobs the camera.
const tunnelClearance=Array.from({length:tunnelLength+1},(_,x)=>{
  let y=0;
  for(let i=-16;i<=16;i++){
    const height=32-Math.max(0,Math.abs(i)-13);
    y=Math.max(y,sewerRoof(x+i)+height);
  }
  return y+1;
});
export const sewerCeiling=(x:number)=>tunnelClearance[Math.round(x)];

export const routes: Record<Place, Route> = {
  grove: {
    id: "grove", world: 1, name: "Applewood Grove", spawn: 76, length: 1760,
    ground: [[0,257],[92,257],[139,272],[270,272],[342,296],[494,296],[559,304],[667,304],
      [758,314],[856,314],[923,282],[1076,282],[1170,259],[1247,259],[1327,220],[1760,220]],
    ledges: [[353,403,258,"log"],[436,486,236,"log"],[518,571,240,"log"],[556,682,199,"bough"],
      [756,804,234,"bough"],[827,876,269,"log"],[904,956,234,"log"],[991,1114,211,"bough"],[1155,1212,220,"log"]],
    doors: [[213,272,"Green Greens"],[625,304,"Candy Creek"],[1046,211,"Honeycomb Hollow"],[1466,220,"Whispy Woods"]],
    stars: [[357,242],[383,226],[416,213],[459,222],[507,194],[572,184],[619,168],
      [777,218],[846,253],[885,221],[933,218],[988,192],[1166,205],[1216,205],[572,269],[698,159],[748,199]],
    stop: 1478, exit: 1720,
  },
  hill: {
    id: "hill", world: 2, name: "Breezy Downs", spawn: 58, length: 1872,
    ground: [[0,318],[86,318],[146,332],[185,326],[260,326],[269,331],[304,338],[356,343],[408,337],[452,326],[519,316],[590,315],[636,292],[738,292],[800,315],[856,306],[918,277],[962,269],[1005,269],[1030,257],[1050,252],[1127,252],[1188,262],[1231,253],[1285,246],[1361,208],[1413,208],[1457,184],
      [sluice.drop,sluice.rim],[sluice.drop,sluice.y],[1872,sluice.y]],
    ledges: [[589,787,215,"brick"],
      [sluice.drop,1716,235,"brick"],[sluice.drop,1730,288,"brick"]],
    doors: [[224,326,"Cloudy Park"],[685,292,"Pinwheel Pastures"],[1092,252,"Skyway Crossing"],
      [1496,184,"King Dedede"],[sluice.x,sluice.y,"Moonflow Sewers"]],
    doorReach: {4:22}, // The wide arch under the cliff.
    stars: [[295,278],[353,292],[389,288],[424,283],[461,269],[506,277],[628,254],[593,243],[551,224],[615,184],[766,171],[812,206],[880,226],[957,218],[984,205],[1041,191],[1167,200],[1229,201]],
    stop: sluice.stop, exit: sluice.x,
  },
  drain: {
    id: "drain", world: 3, name: "Moonflow Sewers", spawn: 50, length: tunnelLength,
    ground: [[0,209],[90,209],[90,226],[115,226],[115,246],[376,246],[376,262],[421,262],
      [421,288],[459,288],[459,316],[505,316],[505,351],[670,351],[670,206],
      [880,206],[880,216],[922,216],[922,223],[964,223],[964,228],
      [1198,228],[1198,249],[1235,249],[1235,269],[1275,269],[1275,289],[1315,289],
      [1315,309],[1355,309],[1355,329],[1395,329],[1395,349],[1435,349],[1435,361],[tunnelLength,361]],
    ledges: [[585,670,206,"grate"]],
    doors: [[226,246,"Sluice Gate"],[643,351,"The Pump Room"],[1092,228,"Starlight Spillway"],[1517,361,"The Void"]],
    stars: [[295,209],[353,204],[401,221],[449,248],[490,277],[518,305],[565,296],[527,271],[529,224],[574,179],[637,165],[704,163],[783,164],[865,165],[941,181],[1002,186],[1164,186],[1249,226],[1330,262],[1464,318]],
    stop: 1682, exit: 1517,
  },
  void: {
    id: "void", world: 3, name: "The Void", spawn: 106, length: 674,
    ground: [[0,250],[181,250],[250,224],[674,224]],
    ledges: [[136,190,204,"shard"],[226,266,174,"shard"]],
    doors: [[46,250,"Moonflow Sewers"],[410,224,"Magolor"]],
    stars: [[153,190],[183,176],[209,159],[239,148],[266,156]],
    stop: 660, exit: 46,
  },
};

export function elevation(route: Route, distance: number): number {
  const x = Math.round(distance);
  const points = route.ground;
  for (let i = 1; i < points.length; ++i) {
    const [r, b] = points[i];
    if (x >= r) continue;
    const [l, a] = points[i-1];
    return a + Math.round(Math.max(0, x-l) * (b-a) / (r-l));
  }
  return points[points.length-1][1];
}

export function isBoss(route: Route, index: number) {
  return route.id === "void" ? index === 1 : route.world < 3 && index === 3;
}
export function isPassage(route: Route, index: number) {
  return route.id === "hill" ? index === 4 : route.id === "void" ? index === 0 : route.id === "drain" && index === 3;
}

// Each seep starts under a specific platform. The puddle, impact
// animation and wet footstep all use the same floor and width.
export const seeps=[{x:603,r:11,top:217,y:351}];
