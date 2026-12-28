#version 300 es
precision highp float;
uniform highp sampler2D depth;
uniform highp sampler3D flow;
uniform float night,clock;
in vec3 ray,offset;
flat in vec2 depthCurve;
flat in float strength;
out vec4 result;

// The short billows and fine folds travel up together. Distort the flow
// coordinates before sampling the finer scales so wisps stretch around eddies.
vec4 current(vec3 p){
  vec3 f=fract(p);
  vec3 eased=f*f*(3.-2.*f);
  return textureLod(flow,(floor(p)+mix(f,eased,.68)+.5)/32.,0.)*2.-1.;
}
float vapour(vec3 p){
  float h=p.z;
  if(h<=0. || h>=1. || abs(p.x)>.28+.21*h)return 0.;
  // Rising air accelerates away from the surface, stretching the curls.
  float rise=h*(1.22-.26*h)-.345*clock;
  vec3 moving=vec3(p.xy,rise);
  vec4 wind=current(moving*vec3(2.4,2.4,4.3)+vec3(.19*clock,0.,0.));
  vec4 turn=current(moving*vec3(6.,4.,6.)+.74*wind.xyz);
  vec4 ripple=current(moving*vec3(14.,11.,13.)+1.24*turn.xyz+wind.xyz);
  float spread=smoothstep(.0,.78,h);
  vec2 q=p.xy;
  q.x-=.025*cos(5.8*rise)+(.015+.047*spread)*sin(11.*rise+.7*wind.z);
  q-=(.025+.112*spread)*wind.xy+(.013+.055*spread)*turn.xy+(.007+.017*spread)*ripple.xy;
  // Condensation forms over the surface. As the plume opens out, dry air
  // breaks holes in the folds and pulls them apart into thin strands.
  float moisture=.59+.24*wind.w+.26*turn.z+.19*ripple.w-.66*h*h;
  float width=.066+.052*spread;
  float veil=exp(-dot(q,q)/(width*width));
  vec2 fold=vec2(q.x+.049*sin(13.*rise+turn.y*1.3)+.19*q.y,q.y*.47);
  float thread=exp(-dot(fold,fold)/.00068);
  vec2 strand=q-vec2(.11+.055*turn.w+.046*sin(9.*rise+.38*clock),.026);
  float fine=exp(-dot(strand,strand)/.00097);
  vec2 wisp=q+vec2(.086+.056*sin(12.2*rise+wind.y+.47*clock),.021);
  float fringe=exp(-dot(wisp,wisp)/.00081);
  return (.24*veil+1.23*thread+.94*fine+.76*fringe)*smoothstep(.005,.112,h)*
         smoothstep(.03,.69,moisture)*(1.-smoothstep(.61,1.,h));
}

void main(){
  if(strength<=0.)discard;
  // Intersect the tilted plume with the view ray. Stop at the nearest solid
  // surface so the lip and seasonal candy cane pass in front of the mist.
  float scene=texelFetch(depth,ivec2(gl_FragCoord.xy),0).r;
  float limit=depthCurve.y/(scene-depthCurve.x)-1./gl_FragCoord.w;
  vec3 p=offset/.42;
  vec3 v=ray;
  p.y-=.063+.225*p.z;
  v.y-=.225*v.z;
  if(v.y<=0.)discard;
  float lo=(-.266-p.y)/v.y;
  float hi=min((.266-p.y)/v.y,limit/.42);
  if(lo>=hi || p.z+v.z*lo<=0. || p.z+v.z*hi>=1.)discard;
  const int samples=22;
  float stepSize=(hi-lo)/float(samples);
  float mass=0.;
  for(int i=0;i<samples;i++){
    mass+=vapour(p+v*(lo+(float(i)+.5)*stepSize));
  }
  float opacity=1.-exp(-mass*stepSize*6.1);
  vec3 tint=mix(vec3(.985,.987,1.),vec3(.85,.88,1.),night);
  result=vec4(tint,opacity*strength);
}
