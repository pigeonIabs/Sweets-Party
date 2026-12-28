import { clamp, smooth, tray } from "./projection"
import layout from "./layout.json"

export const mural = new Image();
mural.src = "/achievements/sweets-party-mural.avif";
export const [BOARD_WIDTH, BOARD_HEIGHT, scale, printCenter] = layout.picture;

export const FLIGHT_MS = 900;

// At full size, each cut clears the frame, the credit and the tabs on
// neighbouring pieces. Index by cut, so unlocking one leaves the rest still.
const left = 980 - BOARD_WIDTH * scale / 2, top = printCenter - BOARD_HEIGHT * scale / 2;
const loosePieces = [
  [403,1048,-86], [649,183,88], [320,664,160], [1748,947,122], [1893,597,4],
  [571,1031,22], [802,180,-4], [68,1058,89], [1512,175,-1], [612,72,177],
  [89,685,-179], [1308,73,-94], [1775,532,47], [1876,199,104], [1159,946,-99],
  [1615,724,-89], [325,787,68], [1278,947,172], [83,418,58], [927,948,-2],
  [1879,879,-145], [1745,83,27], [342,509,-177], [1611,437,-1], [850,63,-2],
  [1087,156,137], [641,939,-69], [368,78,-148], [469,178,85], [1044,949,82],
  [1750,665,-65], [957,161,61], [1448,917,96], [776,941,80], [64,166,4],
  [213,322,90], [92,57,90], [1770,805,13], [340,931,144], [232,70,107],
  [1243,192,86], [322,234,75], [1615,288,171], [1879,460,-128], [88,804,-177],
  [1729,406,-136], [204,760,-142], [1625,570,85], [1774,299,121], [497,61,91],
  [246,1049,-9], [205,192,11], [76,933,144], [1876,66,-99], [1677,1051,-11],
  [738,72,-10], [78,550,-115], [213,903,-139], [480,940,-48], [1895,318,-170],
  [1576,931,-56], [1884,738,74], [1463,63,-100], [1872,1022,-39], [1366,177,-105],
  [1692,193,-149], [1609,70,-84], [1173,69,-177], [346,364,9], [1537,1052,-3],
  [1398,1041,45], [81,289,-133], [206,445,111], [1645,832,-104], [206,576,-22],
];

function seededPuzzleValue(a: number, b: number, salt: number) {
  let value = Math.imul(a + 11, 0x45d9f3b) ^ Math.imul(b + 17, 0x119de1f3) ^ salt;
  value ^= value >>> 16;
  value = Math.imul(value, 0x45d9f3b);
  return (value ^ (value >>> 16)) >>> 0;
}

type Point = [number, number];

// Three rows of twelve meet three rows of thirteen. Only the middle three
// pieces of the upper run split across four below. Both runs use the same
// junctions there, including the two short shoulders between tabs.
const middle = [0,95,190,285,380,465,494,550,607,635,720,816,912,1008,1104,BOARD_WIDTH];
const upper = [0,1,2,3,4,6,8,10,11,12,13,14,15];
const lower = [0,1,2,3,4,5,7,9,10,11,12,13,14,15];
const levels = [0,107,214,320,422,523,BOARD_HEIGHT];
const joinRow = 3;
const columnCount = (row:number) => (row < joinRow ? upper : lower).length-1;
const junctions = levels.map((y,row) => {
  const count = columnCount(row);
  const xs = row === joinRow ? middle : Array.from({length:count+1}, (_,i) => BOARD_WIDTH*i/count);
  return xs.map((x,i):Point => {
    const bits = seededPuzzleValue(i,row,113);
    const dx = i === 0 || i === xs.length-1 ? 0 : bits % 11 - 5;
    const dy = row === 0 || row === levels.length-1 ? 0 : (bits >>> 8) % 11 - 5;
    return [x+dx,y+dy];
  });
});

// Draw each seam in a local frame along the chord between the corners.
// Curved shoulders flow into a narrow neck, then around a slightly tilted cap.
function profile(a:Point, b:Point, seed:number, border:boolean):Point[] {
  if (border) return [a,b];
  const dx=b[0]-a[0], dy=b[1]-a[1], length=Math.hypot(dx,dy);
  const side=seed & 1 ? 1 : -1;
  const at=(u:number,v:number):Point => [
    a[0]+(u*dx-v*side*dy)/length, a[1]+(u*dy+v*side*dx)/length,
  ];
  if (length < 40) return [a,at(length*.32,2),at(length*.7,2),b];

  const size=Math.min(1,length/78);
  const center=length*(.435+((seed>>>1)&15)*.009);
  const radius=14+((seed>>>5)&7)*.6;
  const depth=25+((seed>>>8)&7)*.85;
  const neck=7+((seed>>>11)&3)*.74;
  const lean=(((seed>>>13)&7)-3.5)*.78;
  const rise=depth*.54;
  const lobe=(x:number,y:number)=>at(center+size*x,size*y);
  return [
    a, at(center*.4,((seed>>>16)&15)-7), lobe(-neck+9,-7), lobe(-neck,4),
    lobe(-neck-4.5,9.5), lobe(lean-radius,rise-6), lobe(lean-radius,rise),
    lobe(lean-radius,rise+8), lobe(lean-radius*.6,depth), lobe(lean,depth),
    lobe(lean+radius*.6,depth), lobe(lean+radius,rise+8), lobe(lean+radius,rise),
    lobe(lean+radius,rise-6), lobe(neck+4.5,9.5), lobe(neck,4),
    lobe(neck-9,-7), at(length-(length-center)*.4,((seed>>>20)&15)-7), b,
  ];
}

// Sample once so both cardboard faces share the exact same vertices.
function seam(start:Point, end:Point, seed:number, border:boolean) {
  const edge = profile(start,end,seed,border);
  if (border) return {edge, samples:edge};
  const samples = [start];
  for(let i=0;i<edge.length-1;i+=3){
    const [u,v]=edge[i], [a,b]=edge[i+1], [c,d]=edge[i+2], [x,y]=edge[i+3];
    // Keep more samples along the broad shoulders than the short necks.
    const steps = Math.hypot(x-u,y-v)>25 ? 6 : 4;
    for(let j=1;j<=steps;j++){
      const t=j/steps,k=1-t;
      samples.push([u*k**3+3*a*k*k*t+3*c*t*t*k+x*t**3,v*k**3+3*b*k*k*t+3*d*t*t*k+y*t**3]);
    }
  }
  return {edge,samples};
}

const across = junctions.map((points,row) => points.slice(1).map((b,col) =>
  seam(points[col],b,seededPuzzleValue(col,row,37),row===0 || row===levels.length-1)
));

function trace(path:Path2D, outline:Point[], joint:ReturnType<typeof seam>, reverse=false) {
  const edge = reverse ? joint.edge.slice().reverse() : joint.edge;
  if (edge.length===2) path.lineTo(...edge[1]);
  else for(let i=1;i<edge.length;i+=3) path.bezierCurveTo(...edge[i],...edge[i+1],...edge[i+2]);
  outline.push(...(reverse ? joint.samples.slice(0,-1).reverse() : joint.samples.slice(1)));
}

export const cuts = junctions.slice(0,-1).flatMap((points,row) => {
  const count = columnCount(row);
  const first = levels.slice(0,row).reduce((sum,_,i)=>sum+columnCount(i),0);
  const columns = Array.from({length:count+1}, (_,i)=>i);
  const north = row===joinRow ? lower : columns;
  const south = row+1===joinRow ? upper : columns;
  const down = columns.map(col => seam(points[north[col]],junctions[row+1][south[col]],
    seededPuzzleValue(col,row,59),col===0 || col===count));

  return columns.slice(0,-1).map(col=>{
    const slot=first+col;
    const [x,y,turn]=loosePieces[slot];
    const corners=[points[north[col]],points[north[col+1]],
      junctions[row+1][south[col]],junctions[row+1][south[col+1]]];
    const cx=corners.reduce((sum,p)=>sum+p[0],0)/4, cy=corners.reduce((sum,p)=>sum+p[1],0)/4;
    const home={ x:left+cx*scale, y:top+cy*scale };
    const path=new Path2D();
    const outline:Point[]=[corners[0]];
    path.moveTo(...outline[0]);
    for(let i=north[col];i<north[col+1];i++) trace(path,outline,across[row][i]);
    trace(path,outline,down[col+1]);
    for(let i=south[col+1]-1;i>=south[col];i--) trace(path,outline,across[row+1][i],true);
    trace(path,outline,down[col],true);
    outline.pop();
    path.closePath();
    return {slot,row,first,count,home,loose:{x,y},cx,cy,path,outline,turn:turn*Math.PI/180};
  });
});
export type Cut=typeof cuts[number];
export type Tile=Cut & {seated:boolean;order:number};

export type Placements={tiles:Tile[],step:number,start:number}

// The local axes follow the tray on the floor, in units of the print layout.
export function trayMatrix(){
  const [o,u,v]=tray, unit=layout.tray[4]/1960
  const normal=[v[1]*u[2]-v[2]*u[1],v[2]*u[0]-v[0]*u[2],v[0]*u[1]-v[1]*u[0]]
  const axis=(a:number[])=>[...a.map(x=>x*unit),0]
  return new Float32Array([...axis(u),...axis(v),...axis(normal),...o,1])
}

export function pieceMotion(){
  let state: Placements | undefined
  const moves=new Float32Array(cuts.length*4)
  function update(now:number){
    let active=false
    for(const cut of cuts){
      const tile=state?.tiles[cut.slot]
      const moving=tile && tile.order>=0
      const f=moving && state ? clamp((now-state.start-tile.order*state.step)/FLIGHT_MS) : tile?.seated?1:0
      const slide=smooth(clamp((f-.112)/.765))
      const arc=Math.sin(Math.PI*f)
      if(moving && f<1) active=true
      const x=cut.loose.x+(cut.home.x-cut.loose.x)*slide
      const y=cut.loose.y+(cut.home.y-cut.loose.y)*slide
      const i=cut.slot*4
      moves[i]=x-980
      moves[i+1]=y-560-arc*27
      moves[i+2]=cut.turn*(1-slide)+arc*.092
      moves[i+3]=arc*(62+13*(cut.slot%4))-3.84*smooth(clamp((f-.874)/.126))
    }
    return active
  }
  update(0)
  return {moves,update,place(next:Placements){ state=next }}
}

function area(a:Point,b:Point,c:Point){
  return (b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0])
}

export function buildPuzzle(data:number[]){
  // Engrave the guide once in the tray surface. Grooves and highlights
  // occupy separate channels so both lighting palettes can share the plate.
  const guide=document.createElement("canvas")
  guide.width=BOARD_WIDTH
  guide.height=BOARD_HEIGHT
  const line=guide.getContext("2d")!
  line.fillStyle="#000"
  line.fillRect(0,0,BOARD_WIDTH,BOARD_HEIGHT)
  line.lineJoin="round"
  for(const [offset,color,width] of [[1.87,"#00de00",2.74],[0,"#fc0000",2.15]] as const){
    line.setTransform(1,0,0,1,offset*.47,offset)
    line.strokeStyle=color
    line.lineWidth=width
    for(const cut of cuts)line.stroke(cut.path)
  }
  for(const [x,y] of [[0,0],[1,0],[0,1],[0,1],[1,0],[1,1]])
    data.push(left-980+x*BOARD_WIDTH*scale,top-560+y*BOARD_HEIGHT*scale,-4.08,x,y,-1,0,0)

  for(const cut of cuts){
    const id=cut.slot+4
    function point([x,y]:Point,z:number,tint:number) {
      data.push((x-cut.cx)*scale,(y-cut.cy)*scale,z,x/BOARD_WIDTH,y/BOARD_HEIGHT,id,tint,z/6.2)
    }
    const ring=cut.outline.slice()
    for(let i=0;i<ring.length;i++){
      const a=ring[i],b=ring[(i+1)%ring.length]
      const tone=.72+(b[1]-a[1])/Math.hypot(b[0]-a[0],b[1]-a[1])*.202
      point(a,0,tone); point(b,0,tone); point(a,6.2,tone)
      point(b,6.2,tone); point(b,0,tone); point(a,6.2,tone)
    }
    // Clip convex ears to fill concave notches without bridging their necks.
    while(ring.length>2){
      const index=ring.findIndex((b,i)=>{
        const a=ring[(i+ring.length-1)%ring.length], c=ring[(i+1)%ring.length]
        return area(a,b,c)>0 && !ring.some(q=>q!==a && q!==b && q!==c &&
          area(a,b,q)>=0 && area(b,c,q)>=0 && area(c,a,q)>=0)
      })
      if(index<0) throw Error("Could not close puzzle piece "+cut.slot)
      const tri=[ring[(index+ring.length-1)%ring.length],ring[index],ring[(index+1)%ring.length]]
      for(const p of tri) point(p,.28,-.447)
      for(const p of tri) point(p,6.2,1)
      ring.splice(index,1)
    }
  }
  const picture=document.createElement("canvas")
  picture.width=BOARD_WIDTH
  picture.height=BOARD_HEIGHT
  const ctx=picture.getContext("2d")!
  ctx.drawImage(mural,0,0,BOARD_WIDTH,BOARD_HEIGHT)
  ctx.lineJoin="round"
  // Stroke the full plate once per pass for an even bevel on shared edges.
  const seams=new Path2D()
  for(const cut of cuts) seams.addPath(cut.path)
  ctx.lineWidth=1.4
  ctx.strokeStyle="#4c213880"
  ctx.stroke(seams)
  ctx.translate(.52,.95)
  ctx.lineWidth=1.12
  ctx.strokeStyle="#fff6dcad"
  ctx.stroke(seams)
  return {picture,guide}
}
