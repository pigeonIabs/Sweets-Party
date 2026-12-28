#version 300 es
precision highp float;

layout(location=0) in vec3 position;
layout(location=1) in vec2 octNormal;
layout(location=2) in vec2 uv;
layout(location=3) in vec4 paint;
layout(location=4) in vec4 holidayLight;
uniform mat4 projection;
uniform float clock, night;
uniform bool christmas;
uniform sampler2D pigments;
out vec3 p,n,light,base,shade;
out vec2 st;
out vec4 spill;
flat out int m;

void main(){
  m=int(paint.x);
  // The windmill stays in place all year. Swap only wildflowers and snow.
  if((christmas && m>=GRASS && m<SNOWFIR) || (!christmas && m>=SNOWFIR)){
    gl_Position=vec4(2.,2.,2.,1.);
    return;
  }
  p=position/1024.;
  st=uv/8192.;
  vec2 xy=octNormal/4095.;
  n=vec3(xy,1.-abs(xy.x)-abs(xy.y));
  if(n.z<0.) n.xy=(1.-abs(n.yx))*mix(vec2(-1),vec2(1),step(vec2(0),n.xy));
  n=normalize(n);
  light=paint.yzw/255.;
  spill=holidayLight;
  int i=int(night)*2;
  base=texelFetch(pigments,ivec2(i,m),0).rgb;
  shade=texelFetch(pigments,ivec2(i+1,m),0).rgb;
  if(m==FIRE){
    float id=floor(st.x/.244+.012);
    float angle=(st.x-id*.244)*32.38755;
    float t=st.y;
    float size=id<.5?1.:id<4.5?.808:id<9.5?.566:.357;
    float a=id*2.699;
    float f=clock*(5.45+1.72*cos(a))+a;
    float s=t*t;
    // Each smaller tongue dies back into its own coal at a different time.
    float die=(id>1.5 && id<14.9) ? smoothstep(.271,.914,cos(clock*(2.61+.76*cos(a))+.717*a)) : 0.;
    p.z-=t*die*(.057+.299*size);
    // Carry a wave of hot gas from the logs to the tip. Short, faster
    // pulses close the neck below a crest, releasing a glowing wisp.
    float travel=8.62*t-f;
    float crest=.44+fract(f*.142)*.892;
    float cut=(t-crest)*13.7;
    float sever=exp(-cut*cut)*smoothstep(.56,.81,crest);
    float pulse=sin(travel)+.567*cos(travel*1.848+a);
    float eddy=.093*sin(travel*.78-a)+.036*sin(10.28*t-clock*7.35+a*.7);
    vec2 radial=n.xy*(.5/n.z);
    float width=(1.+.22*pulse+.121*cos(1.38*f-4.*t+angle*2.)-.183*s);
    width*=(1.-.993*sever)*(1.-.531*die);
    p.xy+=radial*(width-1.);
    p.x+=size*(.32+.62*size)*t*(1.-.684*die)*(eddy+.056*sin(clock*2.69-3.59*t)+.071*cos(1.24*a));
    p.y+=size*t*.047*sin(f*.81-5.61*t);
    p.z+=size*t*(.093*sin(f*.792-.46*t)+.068*sin(1.083*f)-(id<.5?.128:.127))+.018*size*s*sin(travel);
    n=vec3(cos(angle),sin(angle),0.);
    light=vec3(pulse,sever,cos(a));
    st.x=angle;
  }
  if(m==SPARK){
    float a=st.x*17.;
    float t=fract(st.x+clock*(.761+.27*cos(a)));
    p.z+=t*(.559+.177*sin(a))+.036*sin(t*4.);
    p.x+=sin(5.2*t+a)*.089+t*.053*cos(clock*2.69);
    p.y+=.107*sin(t*3.+a);
    light.z=smoothstep(.0,.139,t)*(1.-smoothstep(.443,1.,t))*(.783+.213*cos(a));
  }
  if(m==CURTAIN){
    // The eyelets and star clasps stay fixed. The free hems trail the folds.
    float bow=sin(clock*1.26-st.y*4.21+st.x*.27);
    float breeze=.66*bow+.34*sin(clock*2.13-5.85*st.y+.42*st.x);
    float hem=smoothstep(.638,1.,st.y);
    float slack=.027*pow(abs(sin(5.068*min(st.y,.62))),2.);
    float sway=breeze*(.042*hem+slack);
    p.xy+=sway*vec2(.446,-.895)-abs(sway)*vec2(.367,.182);
    p.z+=.009*abs(breeze)*hem;
    n.xy+=vec2(.118,-.24)*sway;
  }
  if(m==SAIL){
    bool rear=st.x>1.3;
    if(rear) st.x-=2.5;
    vec3 pivot=rear?BRANCH:MILL;
    vec3 ray=normalize(pivot-HOME_EYE);
    vec3 right=normalize(vec3(ray.y,-ray.x,0.));
    vec2 tilt=rear?WHEEL_TILT.zw:WHEEL_TILT.xy;
    vec3 axis=normalize(ray+tilt.x*right+tilt.y*cross(right,ray));
    vec3 offset=p-pivot;
    // At rest the individual leaf tips match the source illustration.
    float t=clock-.94;
    float a=t*(rear?-.528:.361)+.043*sin(t*.92);
    float c=cos(a),s=sin(a);
    p=pivot+offset*c+cross(offset,axis)*s+axis*dot(offset,axis)*(1.-c);
    n=n*c+cross(n,axis)*s+axis*dot(n,axis)*(1.-c);
  }
  if(m==FLAKE){
    // The sign selects a corner, the magnitude is a shared phase so the
    // whole quad wraps on one frame even after position quantization.
    float phase=abs(st.x)*71.;
    st=vec2(sign(st.x),st.y)*1.6;
    float fall=fract(.37*phase+clock*(.069+.022*sin(phase)));
    p.z+=(.5-fall)*4.68;
    p.xy+=ACROSS*(.148*sin(phase+clock*.63)+.145*fall);
    light.z=smoothstep(0.,.095,min(fall,1.-fall));
  }
  if(m==CLOUD){
    p.xy+=ACROSS*.126*sin(.159*clock+.66*dot(p.xy,vec2(-ACROSS.y,ACROSS.x)));
  }
  gl_Position=projection*vec4(p,1.);
}
