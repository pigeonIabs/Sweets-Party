// A lengthwise set of gathered fabric rings. Local x runs from the base to
// the mouth, y crosses the bag and z measures thickness above the table.
// The same 3D points are used for shading, shadows and the chip handoff.
export type XYZ = [number, number, number];
export type Fabric = { laid: boolean; open: number };
export type Material = "cloth" | "lining" | "hem" | "cord" | "seam" | "thread";
export type Mesh = { rings: XYZ[][]; material: Material };

const { PI, sin, cos, sqrt, min, max, floor } = Math;
const turn = 2 * PI;
const floorAt = (z: number, floor: number) => floor + (z - floor + sqrt((z - floor) ** 2 + .00012)) / 2;

// The camera looks down across the playing surface. Turn the same bag up
// on its end for the stump, the server's paws and the weightless pouch.
export function project([x,y,z]: XYZ, laid: boolean): XYZ {
  if (!laid) return [y, -.46 - .948*x + .318*(z-.14), .318*x + .948*(z-.14)];
  const near = -.435*x + .9*y;
  return [-.9*x - .435*y, -.395 + .765*near - .644*z, .644*near + .765*z];
}

// Uniform Catmull-Rom interpolation keeps the pleats smooth through the
// drawstring channel and around the folded edge on the inside of the lip.
function along(points: number[][], t: number) {
  const last = points.length - 1;
  const i = min(last-1, floor(t)), f = t - i;
  const a = points[max(0,i-1)], b = points[i], c = points[i+1], d = points[min(last,i+2)];
  return b.map((v,j) => {
    const l = (c[j]-a[j]) * .5, r = (d[j]-v) * .5;
    return v + f * (l + f * (3*(c[j]-v) - 2*l - r + f * (2*(v-c[j]) + l + r)));
  });
}

// Each section specifies the spine, width and depth, height of the
// centreline, gathering, then the angle of the cross-section. When laid
// down, the pile spreads sideways as it settles into a broad contact area.
function sections({ open, laid }: Fabric) {
  const h = laid ? 1 : 1.09;
  const n = .102 + .073*open, lip = .176 + .044*open;
  const lift = laid ? .1 + .105*open : .14;
  const tilt = laid ? .54 + .32*open : .06;
  const depth = laid ? .046 + .103*open : .124 + .034*open;
  return [
    [-.49, .001, .001, .091*h, 0, 0],
    [-.476,.134,.074*h,.098*h,.004, 0],
    [-.424,.241,.128*h,.113*h,.011, 0],
    [-.34,.31,.171*h,.129*h,.015, 0],
    [-.208,.35,.195*h,.142*h,.009, 0],
    [-.058,.338,.19*h,.14*h,.009, 0],
    [ .056,.302,.153*h,.124*h,.013, 0],
    [ .141,.226+.017*open,.127*h+.01*open,.115*h+.012*open,.027, 0],
    [ .195,.165+.039*open,.098*h+.022*open,.104*h+.034*open,.019, 0],
    [ .237,n+.012,.077+.033*open,lift*.77+.024,.005, 0],
    [ .265,n,.073+.032*open,lift*.8+.017,.003, 0],
    [ .293,n+.019,.076+.038*open,lift*.83+.014,.012, .08],
    [ .34,lip*.89,depth*.96,lift*.92+.006,.02, tilt*.56],
    [ .405,lip,depth,lift,.024, tilt],
    [ .424,lip+.002,depth+.003,lift+.003,.022, tilt],
    [ .424,lip-.012,depth-.011,lift+.003,.021, tilt],
    [ .399,lip-.02,depth-.019,lift,.019, tilt],
    [ .34,lip*.89-.022,depth*.96-.02,lift*.92+.006,.015, tilt*.56],
    [ .271,n-.018,.05+.034*open,lift*.8+.017,.001, 0],
    [ .239,.001,.001,lift*.77+.024,0,0],
  ];
}

function ring(profile: number[][], t: number, f: Fabric) {
  const [x,w,h,z,gather,tilt] = along(profile,t);
  const rear = max(0, 1 - (x + .49) * 4.6) * min(1,t);
  const flare = max(0, min(1,(x - .27) / .14));
  const offset = .022*sin(9*x+.18) - .021*flare;
  const length = max(0, .245-x);
  const pull = min(1,length/.065) * Math.exp(-((length-.094)**2)/.015);
  const heel = min(1,t*.6) * Math.exp(-((x+.406)**2)/.009);
  const pleat = (delta:number, width:number) => {
    const d = delta*delta/(width*width);
    return (d-.76) / (1+d*d);
  };
  return (a: number): XYZ => {
    // Some folds die out quickly. Longer ones pull diagonally across
    // the shoulder. Their valleys pinch harder than their crests.
    const b = a + .16*sin(7*x + 2*a) + .3*x;
    const wave = cos(8*b+.61) * .63 + .32*sin(5*b+1.2) + .26*sin(11*b-.4);
    const crease = gather*(wave - .66*wave*wave);
    const puff = .008*sin(4*a + 8*x) + .007*cos(3*a - 6*x);
    const fan = pull * (
      .069*pleat(a-.79+length*.6,.115) +
      .099*pleat(a-1.23+length*.93,.096) +
      .056*pleat(a-1.58-length*.65,.102) +
      .079*pleat(a-2.15-length*1.12,.095));
    const sag = heel * (
      .025*pleat(a-.74+(x+.39)*1.68,.145) +
      .035*pleat(a-1.12+(x+.39)*.85,.085) +
      .019*pleat(a-2.25-(x+.39)*1.97,.107));
    const bulge = crease + fan + sag + min(1,t)*(1 - rear - flare) * puff;
    const v = cos(a)*(w + bulge) * (1 + .13*max(0,-sin(a))*(1-flare));
    const dz = sin(a)*(h + bulge) + .008*sin(10*v + 8*x)*(1-flare);
    const u = x - dz*sin(tilt) + .014*flare*sin(5*a+.4) - .008*rear*cos(2*a) + .012*rear*cos(a);
    const height = z + dz*cos(tilt);
    return [u, v + offset, f.laid ? floorAt(height, .002) : height];
  };
}

const sides = 72;
function circle(sample: (a: number) => XYZ, count = sides) {
  return Array.from({length:count}, (_,j) => sample(turn*j/count));
}

export function lip(f: Fabric) {
  const profile = sections(f);
  const centre: XYZ = [.419, -.021, profile[14][3]];
  return { centre: project(centre,f.laid), edge: ring(profile,14.5,f) };
}

// A round cord swept along a curve. Choose the normal in the plane of
// the loop so the cross section stays continuous around the bends.
function cord(curve: XYZ[], radius: number, axial = false, steps = 12): Mesh {
  const rings = curve.map(([x,y,z],i) => {
    const p = curve[i ? i-1 : axial ? curve.length-2 : 0];
    const q = curve[i+1] ?? (axial ? curve[1] : curve[i]);
    const dx=q[0]-p[0], dy=q[1]-p[1], dz=q[2]-p[2];
    const l = Math.hypot(dx,dy,dz) || 1;
    const r = axial ? Math.hypot(dy,dz) : Math.hypot(dx,dy);
    const a = axial ? 0 : -dy/r, b = axial ? -dz/r : dx/r, c = axial ? dy/r : 0;
    return circle(t => {
      const u = radius*cos(t), v = radius*sin(t)/l;
      return [x + u*a + v*(dy*c-dz*b), y + u*b + v*(dz*a-dx*c), z + u*c + v*(dx*b-dy*a)];
    }, steps);
  });
  return { material:"cord", rings };
}

function drawstrings(mesh: Mesh[], f: Fabric, profile: number[][]) {
  const expand = .073*f.open;
  const z = profile[10][3];
  for (const x of [.245,.276]) {
    const loop = circle(a => [
      x + .006*sin(2*a), .01 + (.111+expand)*cos(a), z + (.081+.035*f.open)*sin(a),
    ],48);
    mesh.push(cord([...loop,loop[0]],.016,true));
  }
  for (const side of [-1,1]) {
    const anchor = .121+expand;
    const pull = .034*f.open;
    // The loose ends spill to the left and right on the tabletop. In the
    // supported pose they hang past the cinch on either side of the bag.
    const points = f.laid ? [
      [.246,anchor,z], [.238,.19+expand,z*.68], [.216,.261+expand*.68,.024+.048*f.open],
      [.171,.34,.015], [.194,.407-pull,.015], [.289,.402-pull,.015],
      [.33,.3,.015], [.298,.214+expand,.051+.038*f.open], [.271,anchor,z],
    ] : [
      [.243,anchor,z], [.23,.216+expand,z], [.17,.295+pull,z-.03],
      [.092,.345,z-.052], [.066,.389,z-.04], [.112,.405,z],
      [.188,.343+pull,z+.03], [.253,.235+pull,z+.03], [.268,anchor,z],
    ];
    const curve = Array.from({length:49}, (_,i): XYZ => {
      const [x,y,h] = along(points,i/6);
      const shift = sin(PI*i/48);
      return [x + (side < 0 ? .068 : -.008)*shift, side*y+.01, f.laid ? max(.014,h) : h];
    });
    mesh.push(cord(curve,.014));
    mesh.push({
      material:"cord",
      rings:Array.from({length:11}, (_,i) => {
        const a = PI*i/10;
        return circle(b=>[.26+.042*cos(a),.01+side*anchor+.034*sin(a)*cos(b),z+.038*sin(a)*sin(b)],16);
      }),
    });
  }
}

export function pouchModel(f: Fabric): Mesh[] {
  const profile = sections(f);
  // Most of the detail is on the belly. The rolled edge and the inner
  // lining are short, so take fewer lengthwise samples inside the mouth.
  const band = (start:number, end:number, divisions:number) => Array.from(
    {length:(end-start)*divisions + 1}, (_,i)=>circle(ring(profile,start+i/divisions,f)));
  const body = band(0,9,4);
  const collar = band(9,13.5,2);
  const mesh: Mesh[] = [
    { material:"cloth", rings:body.concat(collar.slice(1)) },
    { material:"hem", rings:band(13.5,15,2) },
    { material:"lining", rings:band(15,19,2) },
  ];
  // Raised side seams curve around the heel and vanish into the gathers.
  for (const side of [1,-1]) {
    const edge = (t:number, inset:number) => ring(profile,t,f)(
      (side === 1 ? 0 : PI) + side*(.26 + .07*cos(t*.7+.22) + inset));
    const seam = Array.from({length:35},(_,i)=>edge((i+1)/4,0));
    mesh.push({...cord(seam,.007),material:"seam"});
    if (f.laid && side < 0) continue;
    for (let i=0; i<16; i++) {
      const start = 1.27 + i*.44;
      const stitch = [edge(start,.144),edge(start+.127,.144),edge(start+.254,.144)];
      mesh.push({...cord(stitch,.0046,false,6),material:"thread"});
    }
  }
  drawstrings(mesh,f,profile);
  return mesh;
}

