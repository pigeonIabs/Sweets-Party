import { pouchModel, project, type Fabric, type Material, type XYZ } from "./pouchModel";

// A small software depth buffer keeps the cloth and its lighting available
// on the plain tabletop as well as the WebGL one. Nothing runs at idle.
type Vertex = { x:number; y:number; z:number; r:number; g:number; b:number; height:number };
type Dye = [XYZ,XYZ,XYZ];
const dyes: Record<Material,Dye> = {
  cloth:  [[138,65,35],[235,181,113],[255,248,215]],
  lining: [[70,31,32],[164,83,46],[242,177,114]],
  hem:    [[154,76,42],[244,185,118],[255,249,223]],
  seam:   [[111,55,36],[200,135,76],[255,223,150]],
  cord:   [[145,49,66],[229,86,114],[255,176,183]],
  thread: [[125,64,44],[179,111,66],[222,167,105]],
};

const { min, max, abs, round, floor, ceil, sqrt } = Math;
const unit = (n:number) => min(1,max(0,n));
const padX = .72, padY = 1.17, span = 1.44;

// Smooth vertex normals across the fabric rings. A broad diffuse key
// and a narrower silk highlight share the table's upper-left light.
function light(p: Vertex, l: Vertex, r: Vertex, a: Vertex, b: Vertex,
  material:Material, laid:boolean, night:boolean) {
  const u=r.x-l.x, v=r.y-l.y, w=r.z-l.z;
  const s=b.x-a.x, t=b.y-a.y, k=b.z-a.z;
  const x=v*k-w*t, y=w*s-u*k, z=u*t-v*s;
  const length = (z < 0 ? -1 : 1) / (sqrt(x*x+y*y+z*z) || 1);
  const nx=x*length, ny=y*length, nz=z*length;
  const facing = -.48*nx - .6*ny + .64*nz;
  const falloff = laid ? unit(1 - p.height * 9) : 0;
  const side = laid && material==="cloth" ? .27*unit((.24-p.height)*7)*max(0,ny) : 0;
  const exposure = unit(.258 + .74*facing - .22*falloff + .113*nz - side);
  const [shade, mid, sun] = dyes[material];
  const dark = max(0, 1 - exposure*2);
  const bright = max(0, exposure*2 - 1);
  const tone = 1 - dark - bright;
  const silk = material === "cord";
  const shine = silk ? 66 * max(0,-.256*nx-.325*ny+.91*nz) ** 15 : 0;
  const rim = unit(1 - nz*3.5) * (silk ? .43 : .24);
  const value = 1 - rim - .25*falloff;
  p.r = (dark*shade[0] + tone*mid[0] + bright*sun[0] + shine) * value;
  p.g = (dark*shade[1] + tone*mid[1] + bright*sun[1] + shine) * value;
  p.b = (dark*shade[2] + tone*mid[2] + bright*sun[2] + shine) * value;
  if (night) {
    const cool = max(0,.84*nx-.5*ny) ** 3;
    p.r = p.r*.93 + 14*cool;
    p.g = p.g*.86 + 82*cool;
    p.b = p.b*.87 + 111*cool + 27;
  }
}

function raster(width:number, pixels:Uint8ClampedArray, depth:Float32Array, a:Vertex, b:Vertex, c:Vertex) {
  const dx=b.x-a.x, dy=b.y-a.y, ex=c.x-a.x, ey=c.y-a.y;
  const det = dx*ey - ex*dy;
  if (abs(det) < .000001) return;
  const left=ceil(min(a.x,b.x,c.x)), right=floor(max(a.x,b.x,c.x));
  const top=ceil(min(a.y,b.y,c.y)), bottom=floor(max(a.y,b.y,c.y));
  for (let y=top; y<=bottom; y++) {
    for (let x=left; x<=right; x++) {
      const u = ((x-a.x)*ey - (y-a.y)*ex)/det;
      const v = ((y-a.y)*dx - (x-a.x)*dy)/det;
      const w = 1-u-v;
      if (u < -1e-6 || v < -1e-6 || w < -1e-6) continue;
      const i = y*width+x, j = i*4;
      const z = w*a.z + u*b.z + v*c.z;
      if (z < depth[i]) continue;
      depth[i]=z;
      pixels[j]=w*a.r + u*b.r + v*c.r;
      pixels[j+1]=w*a.g + u*b.g + v*c.g;
      pixels[j+2]=w*a.b + u*b.b + v*c.b;
      pixels[j+3]=255;
    }
  }
}

// Contact shadow on the table, from the lower surface of the model.
// The higher the fold above the table, the less ambient light it blocks.
const shadowScale = 110;
function cast(field:ImageData, p:XYZ, cord:boolean) {
  const height = p[2];
  if (height > .15) return;
  const [x,y] = project([p[0],p[1],0],true);
  const cx = round((x+padX+height*.16+.003)*shadowScale);
  const cy = round((y+padY+height*.07+.004)*shadowScale);
  const weight = (cord ? 66 : 142) / (1 + height*14);
  for(let j=cy-1;j<=cy+1;j++) for (let i=cx-1;i<=cx+1;i++) {
    const k = (j*field.width+i)*4 + 3;
    if (weight > field.data[k]) field.data[k]=weight;
  }
}

// Blur the contact and penumbra at the resolution of the shadow map.
// Two separable box passes also work on canvases without filter support.
function soften(field:ImageData) {
  const {width:n,data} = field;
  const temp = new Uint8Array(n*n);
  function blur(r:number) {
    const d=2*r+1;
    for(let j=0;j<n;j++) {
      let total=0;
      for(let i=j*n+r+1;i<(j+1)*n-r;i++) {
        total+=data[(i+r)*4+3] - data[(i-r-1)*4+3];
        temp[i]=total/d;
      }
    }
    for(let x=0;x<n;x++) {
      let total=0;
      for(let i=x+n*(r+1);i<n*(n-r);i+=n) {
        total+=temp[i+n*r] - temp[i-n*(r+1)];
        data[4*i+3]=total/d;
      }
    }
  }
  blur(1);
  blur(2);
  const contact = data.slice();
  blur(4);
  blur(5);
  for(let i=0;i<data.length;i+=4) {
    data[i]=63;
    data[i+1]=23;
    data[i+2]=29;
    data[i+3]=contact[i+3]+.25*(data[i+3-(3*n+2)*4]||0);
  }
}

// Trace short rays towards the key light. The cord casts a small shadow
// across the pleats, and the rolled hem darkens the inside of the mouth.
function finish(image:ImageData, depth:Float32Array, scale:number) {
  const {width,data} = image;
  const step = max(1,round(.006*scale));
  const samples = [.012,.023,.042,.067,.105,.16].map(d => ({
    offset:round(d*scale*.63) + width*round(d*scale*.76), distance:d*scale,
  }));
  for (let i=0; i<depth.length; i++) {
    const z = depth[i];
    if (z === -Infinity) continue;
    let occlusion = 0;
    for (const {offset,distance} of samples) {
      const rise = depth[i-offset] - z;
      if (rise > distance*.85) occlusion = max(occlusion,unit(rise/distance-.85) / (1+distance*.07));
    }
    const jump = z - min(depth[i+step],depth[i-step],depth[i+width*step],depth[i-width*step]);
    const edge = unit((jump / scale - .065)*10);
    const value = 1 - .54*edge - .39*occlusion;
    const grain = Math.imul(i,0x45d9f3b);
    const weave = Math.imul(grain ^ (grain >>> 16),0x45d9f3b) / 2147483648 * 7;
    data[4*i]=data[4*i]*value + 32*edge + weave;
    data[4*i+1]=data[4*i+1]*value + 4*edge + weave;
    data[4*i+2]=data[4*i+2]*value + 10*edge + weave;
  }
}

function canvas(size:number) {
  const c = document.createElement("canvas");
  c.width = c.height = round(span*size);
  return c;
}

function render(f:Fabric, night:boolean, scale:number) {
  const result = canvas(scale);
  const c = result.getContext("2d")!;
  const image = c.createImageData(result.width,result.height);
  const depth = new Float32Array(result.width*result.height).fill(-Infinity);
  const field = f.laid ? c.createImageData(round(span*shadowScale),round(span*shadowScale)) : null;
  for (const {rings,material} of pouchModel(f)) {
    const points = rings.map(ring => ring.map(pos => {
      if (field && (material==="cloth" || material==="cord" || material==="hem")) cast(field,pos,material==="cord");
      const [x,y,z] = project(pos,f.laid);
      return {x:(x+padX)*scale, y:(y+padY)*scale, z:z*scale, r:0,g:0,b:0, height:pos[2]};
    }));
    const n=points[0].length;
    for (let i=0; i<points.length; i++) {
      const row=points[i], prev=points[i-1] ?? row, next=points[i+1] ?? row;
      for (let j=0; j<n; j++) {
        light(row[j],row[(j+n-1)%n],row[(j+1)%n],prev[j],next[j],material,f.laid,night);
      }
      if (i===0) continue;
      for (let j=0; j<n; j++) {
        const k=(j+1)%n;
        raster(result.width,image.data,depth,prev[j],prev[k],row[k]);
        raster(result.width,image.data,depth,prev[j],row[k],row[j]);
      }
    }
  }
  finish(image,depth,scale);
  c.putImageData(image,0,0);
  if (field) {
    soften(field);
    const shadow = canvas(shadowScale);
    shadow.getContext("2d")!.putImageData(field,0,0);
    c.globalCompositeOperation = "destination-over";
    c.drawImage(shadow,0,0,result.width,result.height);
  }
  return result;
}

// The body stays full. Cache the thirteen opening positions across draws,
// with a small bound for changes of lighting and campaign setting.
const surfaces = new Map<string,HTMLCanvasElement>();
export function cloth(c:CanvasRenderingContext2D, f:Fabric, night:boolean, scale:number) {
  const key = [f.laid,night,f.open,scale].join("/");
  let surface = surfaces.get(key);
  if (!surface) {
    surface = render(f,night,scale);
    if (surfaces.size >= 20) surfaces.delete(surfaces.keys().next().value!);
    surfaces.set(key,surface);
  }
  c.drawImage(surface,-padX,-padY,span,span);
}

