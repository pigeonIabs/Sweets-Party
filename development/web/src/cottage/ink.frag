#version 300 es
precision highp float;
uniform highp sampler2D depth;
uniform sampler2D paint;
uniform vec2 resolution;
uniform vec4 hearth;
uniform float night,weight;
out vec4 result;

void main(){
  vec2 uv=gl_FragCoord.xy/resolution;
  vec2 h=1./resolution;
  vec4 pigment=texture(paint,uv);
  float z=1.-texture(depth,uv).r;
  vec4 ax=1.-vec4(texture(depth,uv-vec2(h.x,0)).r,texture(depth,uv+vec2(h.x,0)).r,
                   texture(depth,uv-vec2(0,h.y)).r,texture(depth,uv+vec2(0,h.y)).r);
  vec4 diag=1.-vec4(texture(depth,uv-h).r,texture(depth,uv+h).r,
                     texture(depth,uv+vec2(-h.x,h.y)).r,texture(depth,uv+vec2(h.x,-h.y)).r);
  // Centered second differences suppress perspective slopes across the floor.
  vec4 edge=(vec4(ax.xz,diag.xz)+vec4(ax.yw,diag.yw)-2.*z)/max(.001,z);
  vec4 cover=smoothstep(vec4(.0024),vec4(.021),abs(edge));
  float along=max(cover.x,cover.y);
  float corner=max(cover.z,cover.w);
  float ink=.681*along+.319*corner;
  if(weight>1.){
    vec2 step2=2.*h;
    vec4 wide=1.-vec4(texture(depth,uv-vec2(step2.x,0)).r,texture(depth,uv+vec2(step2.x,0)).r,
                       texture(depth,uv-vec2(0,step2.y)).r,texture(depth,uv+vec2(0,step2.y)).r);
    vec2 diff=abs(wide.xz+wide.yw-2.*z);
    float strength=max(diff.x,diff.y)/max(.001,z);
    float nearZ=max(max(wide.x,wide.y),max(wide.z,wide.w));
    // Let the nib spread on the lower and shaded overlaps and lift on
    // lit edges. Work from the local depth gradient so the ink travels with
    // the furniture, even when the camera leaves the starting angle.
    float down=clamp((wide.w-wide.z+.58*(wide.x-wide.y))/max(.0001,diff.x+diff.y),-1.,1.);
    float line=smoothstep(.017,.069,strength)*(.257+.743*smoothstep(.0033,.0098,max(z,nearZ)));
    float press=smoothstep(-.849,.79,down);
    float load=smoothstep(.32,.895,pigment.a);
    ink+=(1.-ink)*line*min(1.,weight-1.)*(.221+.779*press)*(.653+.347*load);
  }
  vec3 c=pigment.rgb;
  float warm=smoothstep(.015,.36,c.r-c.b);
  vec3 plum=mix(vec3(.059,.036,.141),vec3(.202,.069,.087),warm);
  vec3 line=mix(plum,vec3(.065,.039,.143),night*.77);
  float stroke=ink*min(1.16,pigment.a*1.209);
  c=mix(c,line+c*.057,min(1.,stroke));
  // Pick up the emissive mantle in a small neighbourhood. Keep the warm
  // halo behind the cup and out of the foreground while the camera pans.
  vec2 pos=gl_FragCoord.xy-hearth.xy;
  if(hearth.z>0. && abs(pos.x)<1.22*hearth.z && abs(pos.y)<.822*hearth.z) {
    float depthWeight=1.-smoothstep(.11,.291,abs(z-hearth.w)/max(.0002,hearth.w+.0015));
    vec2 rho=pos/vec2(hearth.z,hearth.z*.682);
    float fire=0.;
    for(int i=0;i<12;i++){
      float t=float(i);
      vec2 stepUV=vec2(cos(2.39996*t),sin(2.39996*t))*(.032+.0215*t);
      vec4 spark=texture(paint,uv+stepUV*hearth.z*h);
      fire+=max(.0,spark.r-.73)*spark.g*(1.-step(.125,spark.a));
    }
    float air=1.-smoothstep(.42,1.205,length(rho));
    float bloom=air*(.086+fire*.11);
    c+=depthWeight*(.79+.421*night)*bloom*vec3(1.,.414,.064);
  }
  result=vec4(c,1);
}
