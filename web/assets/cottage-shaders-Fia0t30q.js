const e=`#version 300 es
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
}\r
`,t=`#version 300 es
precision highp float;
in vec3 p,n,light,base,shade;
in vec2 st;
in vec4 spill;
flat in int m;
uniform vec3 eye;
uniform sampler2D maple,washes;
uniform float night,clock;
uniform bool christmas;
out vec4 result;

float sat(float a){return clamp(a,0.,1.);}
float stripe(float x,float width,float aa){return 1.-smoothstep(width-aa,width+aa,abs(x));}
// Signed distance to a five pointed motif with a gently softened point.
float star(vec2 q,float r) {
  const vec2 k=vec2(.809017,-.587785);
  q.x=abs(q.x);
  q-=2.*max(dot(k,q),0.)*k;
  q-=2.*max(dot(vec2(-k.x,k.y),q),0.)*vec2(-k.x,k.y);
  q.x=abs(q.x); q.y-=r;
  vec2 b=.54*vec2(-k.y,k.x)-vec2(0,1);
  return length(q-b*clamp(dot(q,b)/dot(b,b),0.,r))*sign(q.y*b.x-q.x*b.y);
}

float slip(vec2 p,vec2 from,vec2 to,float bend,float radius);
float chalk(vec2 uv) {
  return texture(washes,vec2(.232,.756)+uv).g-.774;
}
float motif(vec2 p,vec2 center,float r,float a){
  vec2 d=(p-center)*vec2(1.72,1.);
  return star(mat2(cos(a),sin(a),-sin(a),cos(a))*d,r)-.006;
}
float blanketPrint(vec2 p){
  p+=vec2(.008*cos(p.y*16.+p.x),.011*sin(23.*p.x+4.*p.y));
  float d=motif(p,vec2(.056,.219),.083,.336);
  d=min(d,motif(p,vec2(.264,.181),.117,-.241));
  d=min(d,motif(p,vec2(.151,.492),.117,.301));
  d=min(d,motif(p,vec2(.062,.772),.089,-.19));
  d=min(d,motif(p,vec2(.332,.689),.116,-.23));
  d=min(d,motif(p,vec2(.438,.382),.102,.19));
  d=min(d,motif(p,vec2(.573,.131),.111,-.24));
  d=min(d,motif(p,vec2(.551,.772),.128,.513));
  d=min(d,motif(p,vec2(.695,.48),.116,.22));
  d=min(d,motif(p,vec2(.802,.218),.114,-.367));
  d=min(d,motif(p,vec2(.86,.783),.115,-.091));
  d=min(d,motif(p,vec2(.941,.421),.128,.37));
  return d;
}

vec3 cloth(vec3 color,float brightness) {
  bool quilt=m==BLANKET;
  float d;
  vec3 ink=mix(vec3(.064,.065,.155),vec3(.104,.062,.259),night);
  ink=mix(ink,vec3(.208,.213,.563),quilt?.469:.482);
  float fade;
  if(quilt){
    d=blanketPrint(st);
    fade=1.-smoothstep(.872,.878,st.y);
    float hem=st.x+.031*sin(st.y*12.+1.62)+.03*st.y;
    float fold=1.-smoothstep(.088,.138,hem);
    float pinch=slip(st,vec2(.032,.126),vec2(.194,.204),.017,.021)
      +slip(st,vec2(.066,.348),vec2(.274,.378),-.017,.014)
      +slip(st,vec2(.013,.744),vec2(.20,.615),-.012,.016);
    fold=max(fold,pinch*.725);
    float blue=brightness*(1.-.66*fold);
    color=mix(shade,base,blue);
    color+=vec3(.086,.15,.094)*smoothstep(.217,.238,hem+.033*sin(st.y*5.2))*(.81-.286*night);
    brightness=blue;
  }else{
    // Stars belong to the cloth. Space them between the gathered ridges,
    // leaving an unprinted length at the ties and the turned hem.
    vec2 q=st*vec2(1.,2.786);
    float v=st.y;
    float u=st.x;
    float hand=sign(dot(p.xy-vec2(5.912,9.314),vec2(.446,-.895)));
    // Broaden the print over a raised fold and ease it into the valley.
    q.x-=hand*.032*cos(18.84956*u+.21*v);
    float fold=cos(18.84956*u+.312*v*sin(4.12*u));
    float shadow=1.-smoothstep(-.83,-.618,fold);
    float edge=smoothstep(.769,.91,fold+.144*sin(9.*v+u));
    float pinch=1.-smoothstep(.041,.187,abs(v-.623));
    brightness=sat(.176+.44*brightness+.246*edge-.32*shadow-.128*pinch+.132*(1.-u));
    color=mix(shade,base,brightness)+vec3(.059,.077,.082)*edge;
    d=star(q-vec2(.216,.369),.125)-.008;
    d=min(d,star(mat2(.955,.296,-.296,.955)*(q-vec2(.726,.414)),.116)-.014);
    d=min(d,star(mat2(.943,-.333,.333,.943)*(q-vec2(.46,.814)),.139)-.016);
    d=min(d,star(q-vec2(.802,1.06),.087)-.007);
    d=min(d,star(q-vec2(.193,1.221),.115)-.011);
    d=min(d,star(mat2(.943,-.333,.333,.943)*(q-vec2(.651,1.392)),.114)-.013);
    d=min(d,star(q-vec2(.296,2.122),.137)-.016);
    d=min(d,star(mat2(.955,.296,-.296,.955)*(q-vec2(.705,2.355)),.122)-.011);
    fade=1.;
  }
  float aa=clamp(fwidth(d)*.58,.00032,quilt?.019:.183);
  float width=max(aa*(quilt?.711:.713),quilt?.0025:.01);
  vec3 yellow=mix(vec3(1,.704,.201),vec3(1,.968,.452),brightness);
  yellow=mix(yellow,vec3(.654,.549,.894),night*(1.-brightness)*.66);
  color=mix(color,ink,(1.-smoothstep(-aa,aa,d-width))*fade);
  color=mix(color,yellow,(1.-smoothstep(-aa,aa,d+width*.42))*fade);
  float t=quilt ? st.y-.873 : abs(st.y-.5)-.467;
  float e=clamp(fwidth(t)*.57,.001,.021);
  color=mix(color,ink,stripe(t,.007,e)*.787);
  color=mix(color,mix(vec3(.498,.744,1),vec3(.69,.75,1),night),stripe(t+.009,.003,e)*.78);
  if(quilt){
    float crease=slip(st,vec2(.016,.109),vec2(.119,.154),.012,.0024)
      +slip(st,vec2(.024,.137),vec2(.101,.168),.009,.0029)
      +slip(st,vec2(.014,.362),vec2(.177,.395),-.023,.0033)
      +slip(st,vec2(.015,.695),vec2(.21,.616),-.012,.0031)
      +slip(st,vec2(.055,.704),vec2(.112,.644),.008,.0047)
      +slip(st,vec2(.217,.874),vec2(.301,.758),-.017,.0023);
    color=mix(color,ink,sat(crease)*smoothstep(.0,.006,d)*.74);
    float lit=slip(st,vec2(.072,.419),vec2(.266,.57),-.023,.027)
             +slip(st,vec2(.26,.846),vec2(.465,.702),-.024,.035);
    color+=vec3(.049,.091,.066)*lit*smoothstep(.0,.009,d);
    color+=vec3(.239,.284,.253)*chalk((st-.5)*vec2(.421,.322));
    color+=vec3(.113,.186,.127)*(
        slip(st,vec2(.04,.143),vec2(.144,.178),.011,.006)
      + slip(st,vec2(.23,.879),vec2(.33,.761),-.019,.009)
      + slip(st,vec2(.132,.615),vec2(.279,.574),.006,.014));
  }
  return color;
}

float shadow(vec2 q,vec2 scale) { return 1.-smoothstep(.82,1.11,length(q/scale)); }
// Small tapered marks. Each brush stroke has a beginning, a belly and a lifted end.
float slip(vec2 p,vec2 from,vec2 to,float bend,float radius) {
  vec2 d=to-from;
  float len=length(d);
  d/=len;
  vec2 q=p-from;
  float t=sat(dot(d,q)/len);
  float belly=t*(1.-t)*4.;
  float y=dot(vec2(-d.y,d.x),q)-belly*bend;
  float aa=max(fwidth(y)*.59,.0001);
  return stripe(y,radius*belly,aa)*sat(belly*8.)*min(1.,radius*1.27/aa);
}

// The same brushwork, sampled at a different scale for each panel.
// Keep the grain and colour washes fixed in object space.
float fibre(vec2 uv) {
  return texture(maple,uv).g-.672;
}
vec3 wood(vec3 color,vec2 q,float factor) {
  // Sparse longitudinal fibres. Long highlights break at the ends of a cut.
  float row=floor(q.y*4.);
  float seed=fract(row*.318309+.143);
  float t=fract((q.x+seed*3.12)*.334);
  float y=fract(q.y*4.);
  float bow=4.*(1.-t)*t;
  float d=y-.42-.36*(seed-.5)-bow*(seed-.43)*(.47-t*.87);
  float a=clamp(fwidth(d)*.48,.006,.446);
  float taper=smoothstep(.035,.288,t)*smoothstep(.0,.382,1.-t);
  float mark=stripe(d,.028*taper,a)*taper;
  float light=stripe(d+.057,.03*taper,a)*taper;
  float thick=smoothstep(.38,.69,y)*smoothstep(.015,.349,1.-y);
  return color+factor*(vec3(.015,.023,.024)*thick+(.076*light-.128*mark)*min(1.,.058/a)*vec3(.69,.98,.96));
}

// Front and return faces of the four short oak uprights.
vec3 bedPost(vec3 c,vec3 N) {
  vec2 q=abs(N.y)>.57 ? st.yx : st;
  if(N.z>.64){
    float r=length((q-vec2(.031,.556))*vec2(.78,1.08));
    c-=vec3(.064,.082,.057)*(stripe(r-.43,.013,.024)+stripe(r-.54,.009,.019));
  }else{
    float cut=slip(q,vec2(.291,.089),vec2(.242,.517),-.024,.009)
      +slip(q,vec2(.318,.248),vec2(.267,.732),-.011,.008)
      +slip(q,vec2(.699,.819),vec2(.643,.407),.011,.008)
      +slip(q,vec2(.738,.879),vec2(.728,.59),.005,.006)
      +slip(q,vec2(.459,.85),vec2(.431,.636),-.003,.006);
    float polish=slip(q,vec2(.383,.125),vec2(.339,.413),-.012,.017)
      +slip(q,vec2(.632,.877),vec2(.587,.513),-.009,.013);
    c+=vec3(.06,.084,.071)*polish-vec3(.079,.123,.074)*cut;
    c+=vec3(.059,.093,.041)*(q.y-.47);
    c+=vec3(.388,.507,.321)*fibre(vec2(.138+.736*q.y,.361+.128*q.x-.016*q.y));
    c+=vec3(.131,.169,.141)*slip(q,vec2(.827,.932),vec2(.881,.721),.019,.017);
    c*=1.-vec3(.188,.217,.209)*slip(q,vec2(.174,.096),vec2(.189,.419),-.018,.009);
  }
  return c;
}

float sash(vec3 q){
  // Project light through the arched reveal in the upper right bay.
  vec3 sun=vec3(1.93,2.117,1.);
  vec3 normal=vec3(.867,.432,.25);
  vec3 mid=vec3(5.907,9.313,2.37);
  float t=dot(mid-q,normal)/dot(sun,normal);
  vec3 d=q+t*sun-mid;
  vec2 b=vec2(dot(d,vec3(.446,-.895,0.)),dot(d,vec3(-.224,-.112,.968)));
  float w=.041+t*(.063+.043*smoothstep(.7,2.65,t)), edge=max(length(vec2(b.x,max(b.y,0.)))-.921,-b.y-.766);
  float crossbar=min(abs(b.y+.056),abs(b.x));
  float opening=1.-smoothstep(-w,w,edge);
  float bar=1.-smoothstep(.027,.053+.81*w,crossbar);
  return opening*(1.-bar*.68)*smoothstep(-.04,.53,t)*(1.-.483*smoothstep(1.85,2.98,t));
}

// Follow the pipe's path along the spherical plaster.
float bend(vec3 point){
  vec2 q=point.xy-vec2(DOME_X,DOME_Y);
  float t=atan(max(point.z-SKIRT,.0),length(q));
  return radians(-23.61+3.72*t*t);
}

float roundedRect(vec2 p,vec2 h,float r){
  vec2 d=abs(p)-(h-r);
  return length(max(d,vec2(0)))+min(0.,max(d.x,d.y))-r;
}

vec3 varnish(vec3 c,vec2 p,float heavy){
  float ink=slip(p,vec2(-.926,.203),vec2(-.396,.231),-.015,.004)
    +slip(p,vec2(-.848,.174),vec2(-.551,.201),-.009,.003)
    +slip(p,vec2(.387,-.436),vec2(.781,-.416),.017,.004)
    +slip(p,vec2(-.451,-.653),vec2(-.176,-.681),.004,.003)
    +slip(p,vec2(-.128,.757),vec2(.222,.741),.018,.0024);
  float shine=slip(p,vec2(-.79,.183),vec2(-.378,.218),-.006,.005)
    +slip(p,vec2(.381,-.445),vec2(.738,-.425),.014,.005)
    +slip(p,vec2(-.473,-.669),vec2(.006,-.693),.003,.006);
  return c+vec3(.073,.091,.073)*shine-vec3(.143,.171,.146)*ink*heavy;
}

#include valley
#include jukebox
uniform sampler2D boxLid,carton;
uniform bool solved;
void main(){
  vec3 V=normalize(eye-p);
  vec3 N=normalize(n);
  if(dot(N,V)<0.) N=-N;
  if(m>=CABINET && m<SKY){
    result=jukeboxPaint(N,V);
    return;
  }
  if(m>=SKY && m!=SPARK && m<FIR){
    result=landscape(N);
    return;
  }
  if(m>=FIR){
    float key=sat(.49+dot(N,vec3(-.34,-.29,.511)));
    float band=smoothstep(.47,.595,key);
    float gleam=smoothstep(.91,.981,key);
    float outline=.62;
    vec3 tint=mix(shade,base,.11+.52*key+.31*band);
    if(m==FIR || m==SPRUCE){
      // A folded spray has a darker midrib and lighter, swept new growth.
      float t=st.y;
      float side=abs(st.x);
      float shoot=t-.192*side-.05*side*side;
      float strand=cos(54.*shoot+1.5*sin(13.*st.x+7.*t));
      float brush=1.-smoothstep(.05,.16,fwidth(shoot));
      float edge=smoothstep(.62,.968,t);
      float spine=1.-smoothstep(.01,.17,side);
      float sky=smoothstep(-.38,.54,N.z);
      float green=.056+.167*key+.199*sky+.167*band+.14*t+.132*edge;
      green+=(.083*strand-.074*spine)*brush;
      tint=mix(shade,base,green);
      tint+=vec3(.118,.1,.024)*gleam*(.55+.45*t);
      tint+=vec3(.12,.135,.039)*edge*sky;
      tint*=mix(vec3(1.),vec3(.683,.793,.898),night);
      tint+=vec3(.714,.442,.076)*light.y*(.435+.682*night);
      tint+=vec3(.641,.351,.067)*smoothstep(2.536,2.912,p.z);
      outline=.273;
    }else if(m==NEEDLES){
      float fresh=smoothstep(.12,.93,st.y);
      tint=mix(shade,base,.138+.418*key+.127*band+.305*fresh);
      tint+=vec3(.133,.151,.068)*gleam;
      tint+=vec3(.626,.408,.046)*light.y*(.4+.531*night);
      outline=.152;
    }else if(m==FIRBARK){
      // Follow the twist and the widening foot of the trunk with the grain.
      float a=st.x*6.283185;
      vec2 knot=vec2((st.x-.685)*22.,(p.z-.33)*14.3);
      float d=dot(knot,knot);
      float grain=8.*a+1.18*sin(3.*a+st.y*5.6)+.69*sin(4.*a-8.*st.y);
      grain+=2.13*knot.x*exp(-.54*d);
      float seam=smoothstep(.621,.936,cos(grain));
      float warm=.243+.312*key+.265*band+.117*sin(grain)-.12*seam;
      warm-=.157*exp(-3.2*d)+.086*exp(-17.*(d-1.)*(d-1.));
      tint=mix(shade,base,warm);
      tint+=vec3(.105,.075,.043)*smoothstep(.66,.96,sin(grain-.54));
      float litSide=smoothstep(-.51,.26,-N.x);
      tint+=vec3(.164,.078,.026)*litSide;
      tint+=vec3(.127,.061,.023)*(1.-abs(dot(N,V)));
      outline=.49;
    }else if(m>=RUBY && m<=AMBER){
      // Deep coloured glass. The window paints a cool curved band on the
      // shoulder, the room a warm pool at the foot of each bauble.
      vec3 r=reflect(-V,N);
      float face=sat(dot(N,V));
      float arc=smoothstep(-.53,.62,N.z);
      float rim=pow(1.-face,2.);
      float shine=smoothstep(.724,.818,dot(r,normalize(vec3(-.52,-.47,.72))));
      float glint=smoothstep(.966,.994,dot(r,normalize(vec3(-.83,-.02,.56))));
      float speck=smoothstep(.965,.996,dot(r,normalize(vec3(.746,-.61,.28))));
      float pool=smoothstep(.48,.976,-r.z)*smoothstep(.018,.79,-N.x+.216);
      tint=mix(shade,base,.064+.532*arc+.273*face+.123*band);
      tint+=vec3(.366,.162,.021)*pool+vec3(.385,.236,.192)*rim;
      tint+=vec3(.17,.167,.23)*smoothstep(.48,.773,r.z)*(.23+.77*face);
      tint=mix(tint,vec3(1.,.985,.812),.75*shine);
      tint+=vec3(.72,.648,.532)*(glint+speck);
      outline=.482;
    }else if(m==CABLE){
      tint=mix(shade,base,.194+.612*band+.16*key);
      outline=.48;
    }else if(m==BOUGH || m==BALSAM){
      float ridge=1.-smoothstep(.0,.153,abs(st.x));
      tint=mix(shade,base,.078+.35*key+.23*band+.267*st.y);
      tint+=vec3(.143,.122,.067)*(ridge*(1.-st.y)+.76*gleam);
      tint*=mix(vec3(1.),vec3(.742,.82,.871),night);
      outline=.388;
    }else if(m==SATIN){
      float selvage=smoothstep(.86,.93,abs(st.x));
      tint=mix(shade,base,.114+.38*key+.38*band+.12*gleam);
      tint+=vec3(.295,.241,.16)*smoothstep(.8,.833,key);
      tint=mix(tint,vec3(1.,.644,.167)*(.73+.32*key),selvage);
    }else if(m==KNIT || m==WOOL){
      float nap=chalk(.15*st);
      float stitch=sin(95.*st.x)*sin(48.*st.y+2.*sin(94.*st.x));
      if(m==KNIT && st.y<0.){
        // Work the ivory toe, heel and gold star into the stocking mesh.
        float cuff=min(length((st-vec2(-.195,-.537))*vec2(.98,.87))-.132,
                        length((st-vec2(.464,-.528))*vec2(.898,1.))-.143);
        float hem=abs(st.y+.217)-.007;
        float little=star(st-vec2(.008,-.342),.091)-.005;
        float a=clamp(.6*fwidth(st.x)+.41*fwidth(st.y),.002,.026);
        tint=mix(tint,mix(vec3(.82,.563,.492),vec3(1.,1.,.924),key),
                 1.-smoothstep(-a,a,min(hem,cuff)));
        tint=mix(tint,vec3(1.,.876,.33),1.-smoothstep(-a,a,little));
      }
      tint+=vec3(.526,.434,.384)*nap;
      tint+=.027*stitch*(1.-smoothstep(.032,.095,fwidth(st.x)));
      tint+=vec3(.168,.114,.06)*smoothstep(.68,.93,1.-dot(N,V));
      outline=m==KNIT?.61:.393;
    }else if(m==WRAPPER && abs(N.z)<.4){
      vec2 cell=vec2(st.x*4.,st.y*3.);
      cell.x+=.5*floor(cell.y);
      float stars=star(fract(cell)-.5,.206);
      float aa=clamp(fwidth(cell.x)*.645,.001,.241);
      tint=mix(tint,vec3(1.,.839,.412)*(.72+.28*key),1.-smoothstep(-aa,aa,stars));
    }else if(m==CANDY || m==MARSHMALLOW){
      if(m==CANDY){
        float twist=st.x+st.y*15.;
        float edge=abs(fract(twist)-.5);
        float width=clamp(fwidth(twist)*.48,.002,.3);
        vec3 red=mix(vec3(.656,.027,.182),vec3(1.,.286,.381),key);
        tint=mix(red,tint,smoothstep(.22-width,.22+width,edge));
        tint+=vec3(.32,.31,.246)*gleam;
      }else tint+=vec3(.077,.069,.043)*band;
      outline=.46;
    }else if(m>=LANTERN && m<=MINTBULB){
      // Keep a coloured glass rim around the light centre, even in sun.
      float face=sat(dot(V,N));
      float core=smoothstep(.39,.979,face);
      tint=mix(shade,base,.071+.86*core);
      tint+=vec3(.192,.119,.038)*night*face;
      tint+=vec3(.425,.472,.39)*smoothstep(.886,.96,dot(N,normalize(V+vec3(-.5,.0,.57))));
      result=vec4(tint,m==LANTERN?.265:.14);
      return;
    }else if(m==CANDLE){
      float core=smoothstep(.04,.89,dot(N,V));
      tint=mix(shade,base,.253+.747*core)+vec3(.274,.169,.068)*smoothstep(.67,.78,key);
      outline=.01;
    }else if(m==TOPPER){
      float lip=smoothstep(.37,.55,st.y)*(1.-smoothstep(.63,.77,st.y));
      float fold=smoothstep(.43,.581,key);
      tint=mix(shade,base,.059+.522*key+.277*fold+.277*lip);
      float shine=smoothstep(.735,.949,dot(N,normalize(V+vec3(-.51,.14,.75))));
      tint+=vec3(.561,.291,.127)*(lip*.88+shine*.68);
      tint+=vec3(.235,.187,.115)*smoothstep(.826,.99,st.y);
      outline=.345;
    }else{
      float glint=dot(N,normalize(vec3(-.45,-.68,.55)));
      tint+=vec3(.65,.625,.491)*smoothstep(.9,.945,glint);
      tint+=vec3(.288,.174,.143)*smoothstep(.56,.969,1.-dot(V,N));
      tint*=.754+.246*smoothstep(.015,.155,p.z);
    }
    if(m!=CANDLE && m!=TOPPER){
      if(m==BOUGH || m==BALSAM)tint+=.206*base+.035;
      tint*=mix(vec3(.516,.408,.599),vec3(1.),light.x);
      tint+=vec3(.23,.102,.036)*light.z*night*max(0.,-N.x);
    }
    result=vec4(tint,outline);
    return;
  }
  if(m==FIRE){
    if(light.y>.974)discard;
    float t=st.y;
    float flare=sin(11.36*t-6.82*clock+3.9*p.x);
    float heat=.79*sat(-sin(st.x-.173))+.041*light.x-.143*light.y+.062*flare;
    heat+=.163-.984*t+.162*light.z+.164*sin(st.x*2.+t*5.);
    heat+=.106*sat((.697-p.z)*2.75)-.283*(1.-smoothstep(.245,.433,p.z));
    vec3 fc=mix(vec3(1.,.096,.014),vec3(1.,.38,.012),smoothstep(-.284,.041,heat));
    fc=mix(fc,vec3(1.,.752,.054),smoothstep(.131,.194,heat));
    fc=mix(fc,vec3(1.,.936,.269),smoothstep(.477,.508,heat));
    fc=mix(fc,vec3(1.,1.,.797),smoothstep(.826,.916,heat));
    fc+=vec3(.0,.042,.083)*sat(.58*heat+.17);
    float foot=1.-smoothstep(.292,.543,p.z+.038*flare);
    fc=mix(fc,vec3(.907,.083,.012)+vec3(.062,.142,.021)*.5*(1.+flare),foot*.943);
    result=vec4(fc,.0);return;
  }
  if(m==SPARK || m==EMBER){
    if(m==SPARK && light.z<.23)discard;
    float spulse=sin(5.36*clock+p.x*11.31+p.y*13.);
    vec3 sc=mix(vec3(1.,.132,.028),vec3(1.,.623,.027),.504+.461*spulse);
    if(m==SPARK)sc=mix(vec3(1.,.243,.013),base,light.z);
    result=vec4(sc,.015);return;
  }
  float depth=length(eye-p);
  float gap=sat((depth-6.)*.115);
  float ao=light.x;
  float key=light.y;
  float k=dot(N,normalize(vec3(.651,-.352,.697)));
  float fill=dot(N,normalize(vec3(-.54,-.44,.88)));
  float tone=sat(.447+.462*k+.116*fill+.248*key);
  float cel=.12+.75*smoothstep(.478,.534,tone)+.13*tone;
  float highlight=smoothstep(.95,.974,tone);
  vec3 c=mix(shade,base,mix(tone,cel,.73));
  float ink=.814;
  float occlusion=.82;
  vec2 at=p.xy-vec2(TABLE_X,TABLE_Y);
  vec2 hearth=p.xy-vec2(HEARTH_X,HEARTH_Y);
  float inFire=length((p-vec3(HEARTH_X+.16,HEARTH_Y-.72,.614))*vec3(.813,1.,1.099));
  float nearHearth=length((p-vec3(HEARTH_X+.12,HEARTH_Y-.862,.643))*vec3(.828,1.,1.11));
  vec2 front=mat2(.9763,-.21644,.21644,.9763)*hearth;
  float hearthMask=1.-smoothstep(1.05,1.44,abs(front.x));
  // Use the actual rise of the main and left flames as the source. A hot
  // crest leads the reflected light on the masonry and lacquer by one cel.
  float f=(clock-.04167)*7.17;
  float pulse=.48*sin(.792*f-.46)+.336*sin(1.083*f)+.093*sin(8.62-f)
    +.126*sin(4.171*clock+2.239);
  float flutter=pulse*(1.-smoothstep(1.138,2.726,nearHearth))*(1.-smoothstep(1.347,1.562,p.z));
  float fire=exp(-inFire*.704)*(.09+.91*light.z)*(1.+.225*flutter);
  float ray=sash(p);
  float rim=1.-smoothstep(.02,.219,dot(N,V));
  if(m==LIME) {
    vec2 q=p.xy-vec2(DOME_X,DOME_Y);
    float a=atan(q.x,q.y), span=length(q);
    vec2 uv=vec2(.5+a/4.1,.498-p.z*.069);
    vec3 plaster=texture(washes,clamp(uv,vec2(.009),vec2(.991,.494))).rgb;
    vec3 moon=vec3(.132,.202,.387)+vec3(.241,.219,.271)*(plaster.r-.558);
    moon+=vec3(.039,.087,.159)*(plaster.b-.659);
    c=mix(plaster,moon,night);
    vec3 window=p-vec3(5.912,9.314,2.37);
    float blue=exp(-.786*length(window*vec3(.782,.782,.842)));
    c+=mix(vec3(.082,.072,.058),vec3(.157,.344,.611),night)*blue;
    float warmth=exp(-.344*length((p-vec3(HEARTH_X-.29,HEARTH_Y+1.505,1.878))*vec3(.95,.94,1.169)));
    c+=mix(vec3(.062,.017,.007),vec3(.756,.226,.026),night)*warmth*warmth;
    if(christmas){
      // A pool of lamplight on the plaster and a tighter halo around
      // the topper. Occlusion comes from the room's ordinary depth test.
      vec3 lamp=vec3(FIR_CENTER,1.65);
      float pool=length((p-lamp)*vec3(1.,.37,.61));
      vec3 starRay=vec3(FIR_CENTER-vec2(0.,.077),2.993)-eye;
      float halo=length(starRay-V*dot(starRay,V));
      c+=vec3(.96,.412,.069)*(.32+.68*night)*
        (.411*exp(-pool*pool)+.873*exp(-3.78*halo));
    }
    // One cut of cool paint where a rib turns away from the window.
    float beam=min(abs((a+1.3439)*span+.209),abs((a-.659735)*span+.157));
    float strip=1.-smoothstep(.317,.423,beam);
    float pipe=(a-bend(p))*span+.313;
    float behindFlue=(1.-smoothstep(.478,.68,abs(pipe)))*smoothstep(1.417,1.971,p.z);
    float recess=max(strip*.849,behindFlue*(1.-smoothstep(6.397,6.96,p.z)));
    // The wall catches the curved edge and scalloped hem of each drape.
    vec2 local=vec2(dot(window.xy,vec2(.446,-.895)),dot(window,vec3(-.224,-.112,.968)));
    float x=abs(local.x-.066),v=(1.038-local.y)/(local.x<.0?2.287:2.104);
    float outside=1.276-.065*smoothstep(.39,.65,v)-.037*exp(-215.*(v-.617)*(v-.617));
    float width=.726-.529*smoothstep(.023,.669,v)+.298*smoothstep(.666,1.,v);
    float drape=max(max(x-outside,outside-width-x),max(-v,v-.994+.009*sin(38.*x)));
    float cloth=1.-smoothstep(-.007,.047,drape);
    float sill=1.-smoothstep(.0,.073,roundedRect(local-vec2(.073,-.958),vec2(1.23,.119),.056));
    recess=max(recess,max(.978*cloth,.77*sill));
    c*=mix(vec3(1.),mix(vec3(.748,.821,.853),vec3(.591,.664,.791),night),recess);
    c+=vec3(.018,.026,.025)*smoothstep(1.45,3.414,p.z);
    ink=.278;occlusion=.326;
  } else if(m==PINE || m==CARPET){
    vec2 ground=(p.xy+vec2(6.7,0.))/13.4;
    vec2 occluders=texture(washes,vec2(.5)+.5*clamp(ground,vec2(.005),vec2(.995))).gb;
    float shadeMap=occluders.x;
    if(m==PINE){
      float board=floor((p.y+.164)/.748);
      float end=floor(st.x);
      float seed=fract(board*.381966+end*.72361);
      float x=fract(st.x);
      float variation=sin(board*7.593);
      vec2 q=vec2(.043+(.585+.109*seed)*mix(x,1.-x,step(.514,seed))+.214*seed,
                  .081+.159*mod(board+end,4.)+.137*st.y+.031*seed);
      float figure=fibre(q);
      float glint=fibre(vec2(.093+.789*x,.19+.217*st.y+.413*seed));
      c=mix(base,shade,.188+.128*variation);
      c+=vec3(.283,.594,.674)*(figure+.357*glint)*(1.-.44*night);
      // Measure the fine joints on the plane across the paired bevels.
      // Integrate both sides of a thin line when it falls below one pixel.
      vec2 flatPos=(p.xy+(p.xy-eye.xy)*(p.z/(eye.z-p.z)))/.748;
      vec2 width=clamp(.711*fwidth(flatPos),vec2(.00061),vec2(.129));
      float course=flatPos.y+.164/.748;
      vec2 joint=vec2(max(0.,min(.999-x,x))*4.68,abs(course-round(course)));
      vec2 a=smoothstep(-width,width,.0097-joint)-smoothstep(-width,width,-.0097-joint);
      float flick=.761+.14*cos(2.41*flatPos.x+round(course))+.077*sin(7.76*flatPos.x+.66*course);
      float hide=max(.822*a.x,flick*a.y);
      c=mix(c,mix(vec3(.499,.257,.115),vec3(.093,.067,.184),night),hide);
      vec2 lip=1.-smoothstep(.011-width,.011+width,abs(joint-.026));
      lip*=min(vec2(1.),.013/width);
      c+=vec3(.123,.142,.139)*max(lip.x,lip.y)*(.271+.39*st.y+.153*variation);
      c+=vec3(.106,.148,.118)*(st.y-.5)*(.817+.26*variation);
      ink=.39-.291*(1.-smoothstep(.015,.034,min(joint.x,joint.y)));
    }else{
      vec2 q=(p.xy-vec2(-1.59,6.214))/7.512+.5;
      vec3 pile=texture(washes,vec2(.0,1.)+vec2(.5,-.5)*q).rgb;
      c=mix(pile,vec3(.558,.302,.181)+(pile-vec3(.99,.756,.2))*vec3(.39,.773,.484),night);
      float scuff=.039*sin(32.*p.x+5.*p.y)+.049*cos(77.*p.y+13.*p.x)+.031*sin(99.*p.x-76.*p.y);
      float turned=1.-smoothstep(.641,.839,N.z+scuff);
      float trim=1.-smoothstep(.002,.047,abs(st.y-.946+scuff*.067));
      c*=mix(vec3(1.),vec3(.913,.726,.671),turned*.668+.182*sat(1.-N.z));
      c*=1.-vec3(.354,.497,.267)*(1.-smoothstep(.0,.038,p.z));
      c+=vec3(.036,.044,.029)*smoothstep(.947,.979,st.y)*smoothstep(.67,.941,N.z);
      c+=vec3(.028,.039,.052)*trim*sat(1.291-3.72*(pile.g-.752));
      // No dark crevice on the pile itself. Rooted tufts catch the same
      // light as the nap and lift a little above the shaded binding.
      shadeMap*=1.-smoothstep(.912,.983,st.y);
      ink=.649;
      if(st.x>.5) {
        c=mix(pile*vec3(1.061,1.033,1.186),vec3(.686,.398,.191),night);
        ink=.176;ao=1.;key=1.;
      }
    }
    float welcome=1.-smoothstep(-.012,.05,roundedRect(p.xy-vec2(0,2.036),vec2(1.46,.602),.038));
    float core=max(smoothstep(.829,.949,shadeMap),welcome);
    float shadeShape=max(shadeMap,.83*welcome);
    if(christmas){
      vec2 fir=p.xy-FIR_CENTER;
      float shadow=length(fir+vec2(.157,.167));
      shadeShape=max(shadeShape,.83*(1.-smoothstep(.65,1.247,shadow)));
      core=max(core,1.-smoothstep(.762,.926,length(fir)));
      float parcels=length((fir+vec2(.198,1.138))*vec2(.68,1.));
      shadeShape=max(shadeShape,1.-smoothstep(.29,.599,parcels));
      core=max(core,1.-smoothstep(.246,.451,parcels));
      if(p.x< -3.7 && p.y>6.7){
        for(int i=0;i<GIFT_COUNT;i++){
          vec4 box=gifts[i];
          float a=box.w;
          vec2 q=mat2(cos(a),-sin(a),sin(a),cos(a))*(p.xy-box.xy);
          float d=roundedRect(q,box.z*vec2(.5,.435),.034);
          core=max(core,1.-smoothstep(-.012,.058,d));
          shadeShape=max(shadeShape,.81*(1.-smoothstep(.007,.273,d)));
        }
      }
    }
    c=mix(c,c*vec3(.659,.483,.784),shadeShape);
    c=mix(c,c*vec3(.612,.485,.661),core);
    if(m==CARPET && dot(at,at)<1.){
      // The pile is darkest immediately around the compressed pads. The
      // narrow band stays smooth under the overhead camera at every zoom.
      vec4 x=at.x-(.673*TABLE_R)*cos(FOOT_ANGLES);
      vec4 y=at.y-(.673*TABLE_R)*sin(FOOT_ANGLES);
      vec4 d=x*x+y*y;
      float foot=sqrt(min(min(d.x,d.y),min(d.z,d.w)));
      float contact=.718*(1.-smoothstep(.086,.137,foot))+.282*(1.-smoothstep(.096,.196,foot));
      c*=1.-vec3(.616,.714,.493)*contact;
    }
    c*=.941+.059*key;
    float fan=clamp(-(front.y+.724),0.,7.68);
    float cone=(1.-smoothstep(.663,1.21,abs(front.x+.08*fan)/(.95+.608*fan)))*(1.-smoothstep(.65,6.219,fan));
    float heat=(1.-smoothstep(-1.297,-.417,front.y))*(.211*exp(-.327*fan)+.791*cone);
    vec3 amber=vec3(.792,.389,.028)*heat*(.144+.856*night);
    float blocked=occluders.y;
    c*=1.-vec3(.281,.291,.137)*blocked*night;
    c+=amber*(1.-.689*core-.241*shadeMap)*(1.-.829*blocked)*(1.+.151*flutter);
    fire*=1.-.91*blocked;
    ray*=1.-shadeShape;
    occlusion=.388;
  } else if(m==WELCOME){
    // Check the two yarn colours on the bias and weave the star and two
    // short sprays into the nap. The motif stays quieter than the play rug.
    vec2 q=p.xy-vec2(0.,2.036);
    vec2 grain=q*vec2(1.,1.71);
    float d=roundedRect(q,vec2(1.453,.583),.061);
    vec2 uv=(q+vec2(-q.y,q.x))*4.284;
    vec2 check=smoothstep(.205,.282,abs(fract(uv)-.5));
    float yarn=chalk(q*vec2(.136,.248));
    float aa=clamp(fwidth(d)*.58,.0001,.016);
    float scallop=.016*sin(q.x*31.+.174);
    float border=stripe(d+.058,.01,aa)+.71*stripe(d+.083,.004,aa);
    float chain=stripe(d+.121+scallop,.004,aa);
    float rib=1.-smoothstep(-.162,-.144,d);
    float pattern=star(grain,.283)-.023;
    grain.x=abs(grain.x);
    float bead=length((grain-vec2(.537,.01))*vec2(.59,1.))-.026;
    pattern=min(pattern,star(grain-vec2(.397,.022),.067)-.011);
    float spray=slip(grain,vec2(.412,-.103),vec2(1.096,.027),.054,.027)
      +slip(grain,vec2(.589,.068),vec2(.961,.041),.048,.021)
      +slip(grain,vec2(.784,-.026),vec2(.963,-.061),-.012,.013);
    float shape=max(spray,1.-smoothstep(-aa,aa,min(pattern,bead)));
    c=mix(shade,base,.271+.253*sat(N.z)+.114*(check.x+check.y)+.183*rib);
    c+=yarn*vec3(.267,.431,.36);
    c+=vec3(.198,.21,.159)*shape*(.773+.157*sin(q.y*196.));
    c+=vec3(.115,.119,.098)*stripe(pattern-.022,.004,aa);
    c+=vec3(.201,.296,.248)*(border+.557*chain);
    c*=1.-.187*smoothstep(-.043,-.004,d);
    if(d>.014)c=mix(base,vec3(1.,.816,.63),.234+.214*sat(N.z)+.095*sin(212.*q.y))*(1.-.236*night);
    ink=.529;
  } else if(m==RIB || m==MOULDING){
    vec2 woodUV=m==RIB ? vec2(p.z,st.x*1.658) : vec2(p.x+p.y,p.z*1.8);
    c=wood(mix(shade,base,.525+.432*tone),woodUV,.786);
    if(m==RIB){
      float turn=.065*sin(1.214*p.z+2.*st.x);
      vec2 cut=vec2(.084+.117*p.z,.379+.409*st.x+.15*turn+.093*sign(p.x));
      c+=vec3(.372,.519,.466)*fibre(cut)*(1.-.49*night);
      float line=slip(vec2(st.x,p.z),vec2(-.24,.549),vec2(-.21,2.817),-.019,.009)
        +slip(vec2(st.x,p.z),vec2(.168,1.822),vec2(.16,4.516),.029,.007);
      c+=vec3(.138,.131,.158)*line*(1.-night*.667);
    }
    ink=.628;
  } else if(m==IRON || m==BRASS){
    float a=bend(p);
    float x=dot(N.xy,vec2(cos(a),-sin(a)))+.041*sin(p.z*3.04)+.018*sin(p.z*6.52);
    float plane=smoothstep(-.603,-.538,x);
    c=mix(shade,base,.085+.527*plane+.191*(x*.5+.5));
    c+=mix(vec3(.119,.119,.123),vec3(.13,.143,.278),night)
      *smoothstep(.648,.705,x)*(1.-smoothstep(.822,.871,x))*(.625+.32*sin(p.z*2.07));
    c+=mix(vec3(.104,.067,.052),vec3(.224,.074,.067),night)
      *(1.-smoothstep(-.82,-.29,x))*smoothstep(1.56,2.778,p.z);
    c+=vec3(.105,.062,.021)*exp(-max(p.z-1.69,0.)*1.23)*(.796+night*.68);
    if(m==BRASS){
      c=mix(c,mix(shade,base,.94),.569*smoothstep(.19,.823,N.z+.479));
      c+=vec3(.228,.179,.107)*stripe(x-.211,.118,.079)*(.204+.514*sat(N.z+.268));
      c*=1.-.311*(1.-smoothstep(-.634,.29,N.z));
    }else{
      float lap=fract((st.y*1.144-.054)/.151);
      float seam=1.-smoothstep(.044,.137,1.-lap);
      float brush=chalk(vec2(.163*x,.361*st.y-.178));
      float shine=smoothstep(-.229,-.162,x+brush*.371)*(1.-smoothstep(.003,.16,x-.028*sin(4.*p.z)));
      shine*=.483+.352*sin(3.32*p.z-.471)+brush*1.294;
      c+=vec3(.146,.138,.115)*shine;
      c+=brush*vec3(.392,.376,.371);
      c+=vec3(.133,.062,.024)*exp(-max(0.,p.z-2.2)*1.41)*(.52+night*1.03);
      c*=1.-.326*seam;
      c+=vec3(.102,.091,.061)*stripe(lap-.093,.023,.021)*sat(x+.39);
    }
    c=mix(c,shade,.238*smoothstep(3.328,5.681,p.z));
    ink=m==BRASS?.603:.798;
  } else if(m==STONE || m==FLINT || m==OPAL){
    c=mix(shade,base,.177+.367*cel+.317*tone);
    if(abs(front.x)>.958 && p.z>.139 && p.z<1.171 && front.y<-.891){
      vec2 q=st.yx;
      float variant=step(0.,front.x);
      if(m==FLINT || (m==STONE && variant>.5)) q.x=1.-q.x;
      float a=m==OPAL?.15:m==FLINT?.43:.78;
      float facet=smoothstep(.004,.032,.097+max(.0,.46-abs(q.x-a)*.46)*.113-
        abs(q.y+.023*sin(q.x*12.3+a*13.)));
      float side=1.-smoothstep(.087,.116,q.x+.083*q.y);
      vec2 rough=vec2(.317*q.x-.139,.207*q.y-.089)+vec2(.072*(a-.5),.104*(variant-.5));
      float speck=chalk(rough);
      float chipLine=abs((.72*q.x+.19*q.y)-a)+.6*speck;
      float fleck=1.-smoothstep(.073,.128,chipLine);
      c=mix(c,shade,.102+.383*max(facet,side)+.238*fleck);
      c+=vec3(.371,.463,.523)*speck;
      c-=vec3(.152,.143,.11)*(1.-smoothstep(.014,.164,q.y+.017*sin(q.x*13.+a*17.)));
      float chip=slip(q,vec2(a,.869),vec2(a+.129,.841),-.031,.022)
        +slip(q,vec2(a+.145,.803),vec2(a+.195,.788),.008,.016);
      c+=vec3(.121,.136,.117)*slip(q,vec2(.114,.907),vec2(.81,.918),-.013,.018);
      c-=chip*vec3(.171,.152,.126);
      c+=vec3(.146,.128,.093)*slip(q,vec2(a,.813),vec2(a+.126,.792),-.026,.012);
    }
    ink=.752;
  } else if(m==ASH || m==COAL || m==CHAR || m==SPLIT){
    float beat=.088*flutter+.053*sin(5.61*clock+front.x*3.1)+.033*cos(8.45*clock-3.*p.z);
    vec3 hotOrange=vec3(1.,.217,.042);
    float hot=1.-smoothstep(.068,.792,length(vec2(front.x*.697,p.z-.466)));
    float coals=1.-smoothstep(.228,.41,p.z);
    if(m==ASH){
      float side=abs(front.x);
      float course=(p.z+.071)*4.394;
      vec2 blocks=vec2(fract(front.x*1.858+.5*floor(course)),fract(course))-.5;
      float grout=1.-smoothstep(.408,.484,max(abs(blocks.x),abs(blocks.y)));
      float falloff=(1.-smoothstep(.077,1.016,p.z))*(1.-.629*side);
      c=mix(shade,base,.391*grout);
      c+=vec3(.983,.211,.035)*(falloff*(1.191+beat)+.032);
      if(p.z<.247) {
        c*=.356;
        c+=vec3(.79,.21,.049)*sat(1.-1.13*abs(front.x))*(1.-smoothstep(.556,.894,abs(front.y)));
      }
    }else if(m==COAL){
      float soot=sin(51.*p.x-11.*p.y)+.583*sin(54.*p.y+26.*p.x);
      float crack=smoothstep(.716,.843,soot+.27*sin(p.z*79.3));
      float glow=coals*(.15+.526*crack+.388*hot+beat);
      c=mix(shade,base,.25*tone+.16);
      c+=vec3(1.23,.263,.043)*glow;
      c+=vec3(.377,.311,.021)*smoothstep(.621,.916,glow);
      c*=.61+.39*smoothstep(.225,.322,p.z);
    }else{
      float turn=dot(N,normalize(vec3(-.219,.978,.91)));
      float catchLight=smoothstep(.074,.617,turn+.313*hot);
      float crack=0.;
      if(m==SPLIT){
        vec2 d=st+vec2(.133,.072);
        float r=length(d)+.037*sin(12.*d.y+6.*d.x);
        float a=atan(d.y,d.x);
        float rings=sin(r*21.8+.87*sin(a*3.+p.z*5.));
        float edge=smoothstep(.587,.646,r-.184*d.x);
        c=mix(shade,base,.11+.513*catchLight+.175*sat(rings)+.103*hot);
        c*=1.-.502*edge;
        float split=stripe(d.x+.139+.348*d.y-.06*sin(5.*d.y),.021,.014)*step(.136,d.y);
        split=max(split,stripe(d.y-.021-d.x*.79,.032,.025)*step(.013,d.x));
        c*=1.-.61*split;
        crack+=smoothstep(.56,.733,r)*smoothstep(.778,.95,cos(8.*a+2.*r));
      }else{
        float u=st.x*12.+.074*sin(17.*st.y+13.*st.x)+.101*sin(24.*st.y-24.*st.x);
        float bark=.272+.22*sin(u*2.61)+.224*sin(2.927*u+1.61*st.y);
        float gash=stripe(fract(u+.061*sin(st.y*34.))-.5,.069,.058);
        float strip=sin(st.x*17.+sin(5.*st.y)*2.42+st.y*4.76);
        c=mix(shade,base,.106+.526*catchLight+.187*bark);
        c*=1.-.468*gash;
        crack+=gash*smoothstep(.169,.634,strip);
        c+=vec3(.198,.084,.051)*smoothstep(.722,.95,bark)*catchLight;
      }
      c+=hotOrange*crack*(.65+.748*beat);
      c+=vec3(.842,.193,.013)*sat((hot*.328+.426*coals+beat)*(.416+.732*catchLight));
      c+=vec3(.348,.156,.006)*catchLight*hot;
      c*=.854+.146*ao;
    }
    result=vec4(c,m==ASH?.26:.52);return;
  } else if(m==MOCHA){
    vec2 q=(at-vec2(.496,.627))/.116;
    float r=length(q);
    float reflection=slip(q,vec2(-.721,.228),vec2(-.156,.748),.107,.057)
      +slip(q,vec2(-.068,.754),vec2(.11,.749),.004,.041);
    c=mix(shade,base,.231+.492*(1.-smoothstep(.14,.953,r)));
    c+=vec3(.164,.113,.089)*stripe(r-.894,.029,.041);
    c+=mix(vec3(.704,.71,.58),vec3(.651,.547,.831),night)*reflection;
    ink=.502;
  } else if(m==MINT || m==BUTTERCUP){
    bool welt=st.x>1.2;
    bool fleece=st.x< -1.2;
    vec2 clothUV=st+vec2(fleece?2.45:0.,0.);
    float sky=dot(N,vec3(.285,-.184,.932));
    float glint=smoothstep(.47,.84,sky-.209*(1.-smoothstep(.0,.655,length(clothUV))));
    float turn=smoothstep(-.33,-.088,sky+.128*N.x);
    c=mix(shade,base,.46*turn+.39*tone+.15*glint);
    if(welt){
      c=mix(c,shade,.38)+vec3(.121,.095,.073)*smoothstep(.214,.38,sky);
      ink=.38;
    }else{
      vec2 q=clothUV;
      float w=dot(q,q);
      q*=.885+.239*w;
      q.y+=.028*sin(5.27*q.x-1.41)+.041*q.x;
      q.x+=.021*cos(5.21*q.y+q.x);
      if(m==MINT){
        // Two dyed threads crossing on the bias, bowed over the padding.
        vec2 uv=mat2(.982,-.189,.189,.982)*q*3.14;
        vec2 aa=clamp(fwidth(uv)*.49,.012,.215);
        vec2 thread=abs(fract(uv)-.5);
        vec2 checks=smoothstep(.288-aa,.288+aa,thread);
        vec2 hems=1.-smoothstep(.034-aa,.034+aa,thread);
        c+=vec3(.056,.057,.031)*(checks.x+checks.y-.993);
        c+=vec3(.031,.038,.025)*(hems.x+hems.y);
      }
      // A warm diffuse band and a fine halo of fibres on the turned edge.
      c+=glint*vec3(.09,.061,.068)*(1.-.276*night);
      c+=vec3(.107,.094,.062)*smoothstep(.59,.97,1.-dot(N,V))*turn;
      float nap=chalk(vec2(.021)+.197*q);
      c+=vec3(.51,.533,.465)*nap;
      float cheek=q.y+.28*q.x-.043*sin(7.62*q.x);
      c+=vec3(.018,.036,.028)*(smoothstep(.052,.081,cheek)-.456);
      c+=vec3(.027,.039,.028)*smoothstep(-.103,.356,q.y);
      float cr=slip(q,vec2(-.58,-.175),vec2(-.407,-.131),-.025,.016)
        +slip(q,vec2(.281,.497),vec2(.219,.384),-.016,.011)
        +slip(q,vec2(.013,-.629),vec2(.058,-.524),-.009,.011);
      if(m==MINT)c=mix(c,shade*.891,.51*cr);
      c+=vec3(.077,.068,.061)*(
          slip(q,vec2(-.189,.635),vec2(-.012,.874),.038,.042)
        + slip(q,vec2(-.199,.631),vec2(-.147,.736),.009,.012)
        + slip(q,vec2(-.741,.289),vec2(-.529,.286),.029,.017)
        + slip(q,vec2(.39,.231),vec2(.64,.265),.014,.022));
      if(m==BUTTERCUP){
        // The slight gathers between the lobes are changes in the nap.
        // Keep the stuffed silhouette continuous above the rolled hem.
        vec2 left=q-vec2(-.459,.468);
        vec2 right=q-vec2(.446,.458);
        vec2 a=vec2(left.x+.38*left.y,left.y)*vec2(10.,5.2);
        vec2 b=vec2(right.x-.56*right.y,right.y)*vec2(11.,6.);
        float pinch=exp(-dot(a,a))+.82*exp(-dot(b,b));
        c-=vec3(.027,.047,.016)*pinch;
        c+=vec3(.038,.044,.021)*smoothstep(.26,.693,sky);
      }
      ink=m==MINT?.85:.64;
      if(fleece){
        c+=vec3(.043,.041,.033)*(1.+turn);
        ink=.216;
      }
    }
    ray*=.413;occlusion=.664;rim*=.52;
  } else if(m==LILAC || m==GOLD || m==PEARL || m==CUP){
    c=mix(shade,base,mix(cel,tone,.246));
    c+=vec3(.126,.103,.106)*highlight*.626;
    if(m==GOLD && p.x>1.7 && p.z<.483){
      float gleam=dot(N,vec3(.171,-.736,.666));
      c=mix(shade,base,.22*tone+.19+.59*smoothstep(-.113,.076,gleam));
      c+=vec3(.172,.169,.231)*smoothstep(.921,.957,gleam);
      ink=.64;
    }
    if(m==LILAC){
      // The gathers run from a slightly wandering welt into the crown.
      vec2 q=vec2(st.x*6.28318+.136*sin(st.y),st.y);
      float bottom=1.-smoothstep(.163,.274,q.y+.074*sin(3.*q.x));
      float crown=smoothstep(.613,.763,q.y+.144*cos(q.x*2.-.21));
      float tint=texture(washes,vec2(.218,.738)+(p.xy-vec2(-2.511,4.755))*.191).g-.774;
      c=mix(shade,base,.725*(1.-bottom)+.174*tone+.101*crown);
      c+=vec3(.394,.478,.323)*tint;
      c+=vec3(.061,.087,.052)*crown;
      c*=mix(vec3(1.),vec3(.699,.718,.857),night);
      float fold=slip(q,vec2(4.463,.119),vec2(4.521,.767),.066,.017)
        +slip(q,vec2(4.46,.256),vec2(4.524,.574),-.028,.009)
        +slip(q,vec2(5.89,.094),vec2(5.916,.714),-.046,.016)
        +slip(q,vec2(3.725,.121),vec2(3.682,.53),.034,.02);
      c=mix(c,shade*.842,fold*.407);
      c+=vec3(.084,.087,.096)*(
          slip(q,vec2(4.491,.127),vec2(4.527,.582),.067,.024)
        + slip(q,vec2(5.861,.116),vec2(5.851,.543),-.041,.022)
        + slip(q,vec2(3.744,.149),vec2(3.71,.45),.028,.018));
      float glow=slip(q,vec2(4.648,.662),vec2(5.11,.771),.01,.036)
         +slip(q,vec2(4.552,.544),vec2(4.702,.637),.017,.022);
      c+=vec3(.091,.071,.083)*glow;
      ink=.984;
    }
  } else if(m==SEAM) {
    c=mix(shade,base,.17+.731*tone)*(1.-.248*night);
    ink=.66;
  } else if(m==BLANKET || m==CURTAIN){
    c=cloth(c,mix(cel,tone,.4));
    if(m==BLANKET)c*=mix(vec3(1.),vec3(.713,.773,.944),night);
    c+=highlight*vec3(.071,.081,.021);
    ink=m==CURTAIN?.886:.941;occlusion=.61;
    if(m==CURTAIN)ray*=.28;
  } else if(m==MAPLE || m==TABLETOP) {
    // The maple wraps over the bullnose where the long grain meets the end grain.
    vec2 q=at/TABLE_R;
    float r=length(q);
    float face=m==TABLETOP ? 1. : smoothstep(.47,.963,N.z);
    vec3 top=texture(maple,vec2(.5,.444444)+q*vec2(.5,-.444444)).rgb;
    vec3 edge=texture(maple,vec2(.5+.968*st.x-.484,.891+.109*sat((TABLE_Z-p.z)*4.2))).rgb;
    vec3 honey=mix(edge,top,face);
    vec3 toasted=vec3(.556,.296,.153)+(honey-vec3(.976,.68,.291))*vec3(1.27,.917,.806);
    toasted+=vec3(.052,.041,.094)*(.45-.149*q.y-.395*q.x);
    // Light from the window and hearth pools in different parts of the lacquer.
    toasted+=vec3(.207,.129,.057)*(1.-smoothstep(.034,1.47,length(q-vec2(.013,.605))));
    c=mix(honey,toasted,night);
    float nearWindow=smoothstep(-.72,.963,dot(q,vec2(.759,.659)));
    float glow=smoothstep(.064,.987,dot(q,vec2(.16,.987)));
    c+=mix(vec3(.066,.091,.134),vec3(.069,.119,.246),night)*nearWindow*(1.-night*.286*(1.-nearWindow));
    c+=vec3(.146,.079,.026)*glow*(.217+night);
    c*=1.-vec3(.037,.114,.072)*smoothstep(.55,.982,r);
    float highEdge=smoothstep(.708,.956,r)*smoothstep(.402,.899,q.y);
    float flicker=.74+.17*sin(q.x*16.14+.4)+.125*cos(q.x*11.81)+.518*flutter;
    c+=vec3(.267,.207,.056)*highEdge*flicker*(.349+.982*night);
    c+=vec3(-.048,.012,.085)*night*(1.-smoothstep(-.927,-.136,q.y));
    float aa=clamp(fwidth(r)*.49,.00041,.012);
    if(m==TABLETOP){
      // Fine marquetry. The warm fillet catches the light on its inside edge.
      float angle=atan(q.y,q.x)+1.570796;
      float arc=fract(angle*.7957747+.5)-.5;
      vec2 u=vec2(arc*1.119,r-.869);
      float jewel=star(-u,.032)-.002;
      u.x=abs(u.x);
      float sprig=length((u-vec2(.054,.0))*vec2(.58,1.))-.0068;
      float freckle=length(u-vec2(.082,.001))-.0054;
      float inlay=min(min(sprig,freckle),jewel);
      vec3 brown=mix(vec3(.652,.277,.117),vec3(.392,.136,.191),night);
      vec3 ivory=mix(vec3(1.,.934,.673),vec3(1.,.737,.576),night);
      c=mix(c,brown,.293*stripe(r-.92,.012,aa));
      c=mix(c,brown,.724*stripe(r-.915,.0031,aa));
      c=mix(c,ivory,.803*stripe(r-.909,.0022,aa));
      c=mix(c,ivory,.43*stripe(r-.925,.0013,aa));
      c=mix(c,brown,.641*(1.-smoothstep(-aa,aa,inlay-.003)));
      c=mix(c,ivory,(.756+.19*smoothstep(-.013,.012,u.y))*(1.-smoothstep(-aa,aa,inlay+.001)));
      vec2 cup=at-vec2(.496,.627);
      c*=1.-.243*shadow(cup+vec2(.063,.023),vec2(.202,.151));
      c*=1.-.34*(1.-smoothstep(.159,.202,length(cup+vec2(.007,.005))));
      ink=.37;
    }else{
      float band=clamp(N.z+.038*sin(13.*q.x+q.y),-1.,1.);
      vec3 under=mix(vec3(.78,.473,.518),vec3(.641,.407,.514),night);
      c*=mix(under,vec3(1.),.34*sat(.84+.82*band)+.66*smoothstep(-.47,-.04,band));
      c+=vec3(.106,.041,.0)*(1.-night)*smoothstep(-.44,.079,band);
      c+=vec3(.062,.031,.013)*(q.x-.6);
      float polish=smoothstep(.396,.525,band)*(1.-smoothstep(.79,.956,band));
      c+=mix(vec3(.162,.211,.204),vec3(.128,.091,.146),night)*polish*(.715+.285*sin(q.x*9.18));
      c+=vec3(.099,.041,.056)*smoothstep(.869,.997,abs(q.x));
      float grazing=pow(abs(q.x),4.)*smoothstep(-.79,.22,band);
      c+=vec3(.391,.156,.009)*grazing*night*(.714+.238*sign(q.x));
      ink=.938-smoothstep(-.31,.84,band)*(.276+.103*sin(12.3*q.x+1.71));
    }
  } else if(m==SCROLL){
    c=mix(shade,base,.26+.61*sat(N.z+.44)+.121*tone);
    c+=vec3(.124,.097,.081)*smoothstep(.437,.692,N.z);
    ink=.717;
    c+=vec3(.278,.143,.054)*smoothstep(.219,.914,N.z);
    occlusion=.353;
  } else if(m==OAK || m==CHESTNUT || m==APRICOT || m==PANEL || m==WALNUT || m==APRON){
    if(m==OAK && p.z<1.192 && p.y>5.78 && p.x>1.55) {
      c=bedPost(c,N);
    }else if(m==WALNUT || (m==CHESTNUT && p.y>9.1 && p.x<.6)){
      c=mix(shade,base,.248+.549*tone);
      c+=vec3(.421,.537,.27)*fibre(vec2(.506,.351)+vec2(front.x*.264,.169*front.y+.269*(p.z-1.2)));
      c.rg*=vec2(.887,.759);
      if(m==WALNUT && p.z<1.808 && front.y<-.816)occlusion=.287;
      if(p.z>1.77 && N.z>.2){
        // Contact at the three plinths. Coloured light reaches over the
        // front edge of the shelf from the glass directly above it.
        vec2 deck=cabinetSpace(p-DECK_ORIGIN).xy/DECK_UNIT;
        float body=roundedRect(deck-vec2(0.,116.),vec2(366.,144.),24.);
        float feet=roundedRect(vec2(abs(deck.x)-514.,deck.y-50.),vec2(92.,95.),12.);
        float d=min(body,feet);
        c*=.52+.48*smoothstep(-5.,28.,d);
        if(playing)c+=shoulder(227.,coolGlass())*oval(vec2(abs(deck.x),deck.y),vec2(316.,-38.),vec2(102.,88.))*(.21+.24*night);
      }
    }else if(m==APRON && p.z>TABLE_Z){
      vec2 coaster=(at-vec2(.496,.627))/.164;
      float r=length(coaster);
      c=mix(shade,base,.892*smoothstep(.581,.907,N.z));
      c+=vec3(.474,.378,.236)*fibre(vec2(.249,.324)+coaster*.122);
      c+=vec3(.113,.192,.117)*stripe(r-.881,.022,.021);
      c*=1.-.438*(1.-smoothstep(.602,.814,length(coaster+vec2(.081,.039))));
    }else if(m==APRON && p.z<.406 && abs(N.z)<.96){
      // Quarter-sawn grain runs down the short legs. Follow the turned
      // sections at either end with a dark cut and a sliver of reflected gold.
      vec2 cut=vec2(st.x,(p.z-.11)*3.34);
      float turn=smoothstep(.536,.657,.78*N.x-.52*N.y+.046*sin(cut.y*4.1));
      float rings=stripe(p.z-.211,.002,.0033);
      float roll=stripe(p.z-.206,.002,.0028);
      float figure=fibre(vec2(.176+.662*cut.y,.131+.331*st.x+.066*at.x));
      c=mix(shade,base,.15+.218*tone+.284*turn);
      c+=vec3(.493,.448,.281)*figure;
      c+=vec3(.117,.089,.041)*(roll-.769*rings);
      c*=1.-.291*smoothstep(.268,.428,p.z);
    }else if(m==PANEL || (m==APRICOT && p.z<1.391 && p.y>5.78 && p.x>1.55)){
      c+=vec3(.406,.477,.381)*fibre(vec2(.44+.314*(p.x-3.435),.316+.232*p.z));
      // The cap fits into the posts. A fine burnt edge at either mortise
      // separates its curved return from the crown of the square post.
      if(m==APRICOT){
        float end=min(st.x,1.-st.x);
        float neck=abs(st.y-.226);
        float socket=end+.063*neck;
        c*=1.-vec3(.296,.458,.376)*(1.-smoothstep(.083,.14,socket));
        c+=vec3(.119,.122,.152)*slip(st,vec2(.161,.211),vec2(.389,.257),-.006,.017);
      }
    }else c=wood(c,vec2(p.x+p.y,p.z*1.725),.578);
    c+=vec3(.111,.104,.091)*highlight*.81;
    if(p.x>1.6 && p.z<1.45)c*=mix(vec3(1.),vec3(.715,.719,.824),night);
  } else if(m==INLAY){
    vec2 q=st*vec2(.63,.34);
    c=varnish(mix(shade,base,.684+.158*q.x),q,.84);
    float lip=max((abs(st.x)-1.)*1.92,abs(st.y)-1.);
    c+=vec3(.323,.478,.374)*fibre(vec2(.547,.417)+q*vec2(.327,.511));
    c=mix(c,shade,stripe(lip-.025,.014,.009)*.667);
    c+=vec3(.124,.116,.063)*stripe(lip-.048,.008,.006);
    c*=.873+.127*smoothstep(.007,.035,lip);
    occlusion=.46;
  } else if(m==LACQUER || m==PIPING || m==CARTON || m==PAPER || m==BOXPRINT){
    if(m==BOXPRINT){
      // Keep the mystery print off the box until the last piece settles.
      // The long and short edges always carry the jigsaw spine labels.
      vec2 uv=st.y<1. ? vec2(8.+st.x*752.,6.+st.y*433.) :
        st.y<2. ? vec2(4.+st.x*760.,451.+(st.y-1.)*90.) :
                  vec2(164.+st.x*440.,547.+(st.y-2.)*90.);
      c=solved && st.y<1. ? texture(boxLid,st).rgb : texture(carton,uv/vec2(768.,640.)).rgb;
      c*=mix(vec3(1.),vec3(.774,.709,.912),night);
      occlusion=.36;
    }else{
      c=mix(shade,base,.21+.46*cel+.28*tone);
      c+=vec3(.15,.167,.11)*smoothstep(.86,.921,dot(N,normalize(vec3(.38,-.55,.89))));
      c+=vec3(.16,.161,.166)*fibre(vec2(.116,.165)+st*.643);
      if(m==LACQUER)c*=.83+.17*smoothstep(.0,.075,p.z);
      if(m==CARTON)c+=vec3(.121,.16,.15)*stripe(fract(st.x*12.+st.y*.33)-.5,.145,.078);
    }
    ink=.707;
  } else if(m==POT){
    vec2 xz=vec2(dot(p.xy-vec2(POT_X,POT_Y),vec2(.76,-.65)),p.z);
    float sweep=dot(N.xy,vec2(.76,-.65));
    float a=smoothstep(-.282,-.212,sweep+.158*p.z);
    c=mix(shade,base,.209+.45*a+.21*tone+.13*N.z);
    c+=vec3(.112,.082,.041)*(1.-smoothstep(-.928,-.598,sweep));
    c*=1.-.247*stripe(xz.y-.497,.019,.049);
    c*=1.-.28*stripe(xz.y-.131,.02,.082);
    float line=stripe(xz.y-.567,.012,.005)+.63*stripe(xz.y-.171,.006,.006);
    vec3 paint=mix(vec3(1.,.834,.448),vec3(1.,.62,.366),night);
    c=mix(c,paint*(.651+.349*a),sat(line));
    float polish=slip(xz,vec2(-.427,.624),vec2(-.31,.64),.004,.015)
       +slip(xz,vec2(-.293,.642),vec2(-.259,.642),.001,.009);
    c+=vec3(.304,.273,.197)*polish;
    ink=.757;
  } else if(m==LEAF || m==LEAF2 || m==LEAF3){
    float u=abs(st.x),v=st.y;
    float t=dot(N,vec3(.43,-.279,.81))+.262*v+.157*st.x;
    float sun=smoothstep(.424,.497,t);
    float glossy=smoothstep(.881,.935,t);
    float halfTone=smoothstep(-.094,.029,st.x);
    c=mix(shade,base,.055+.469*sun+.196*halfTone+.142*sat(t)+.138*v);
    c+=vec3(.098,.111,.018)*glossy;
    c*=mix(vec3(.664,.756,.834),vec3(1.),smoothstep(.015,.393,v+.12*u));
    float width=clamp(fwidth(st.x)*.594,.003,.161);
    float rib=stripe(st.x,.054-.027*v,width)*smoothstep(.02,.118,v)*(1.-smoothstep(.737,.914,v));
    float branch=slip(st,vec2(.021,.256),vec2(.69,.487),.036,.025)
      +slip(st,vec2(.016,.472),vec2(.66,.668),.032,.023)
      +slip(st,vec2(-.02,.356),vec2(-.604,.544),-.031,.021);
    c+=vec3(.226,.161,.052)*(rib+.565*branch);
    float shine=slip(st,vec2(-.56,.722),vec2(-.38,.852),.032,.079)
        +slip(st,vec2(.61,.682),vec2(.453,.76),-.035,.046);
    c+=vec3(.248,.19,.151)*shine;
    c+=vec3(.211,.183,.065)*smoothstep(.91,1.,u)*sat(.5+t)*v;
    ink=.76;occlusion=.638;ray*=.42;
  }
  // The nearest upholstery catches a narrow band from the fire instead
  // of a flat amber tint across the entire surface.
  if(m==MINT || m==BUTTERCUP || m==LILAC || m==BLANKET || m==APRON ||
     (p.z<1.443 && (m==GOLD || m==PEARL || m==PANEL || m==OAK || m==APRICOT))){
    vec3 toFire=vec3(HEARTH_X+.151,HEARTH_Y-.886,.873)-p;
    float along=dot(normalize(toFire),N);
    float band=smoothstep(.279,.818,along);
    float heat=exp(-.248*length(toFire))*(.252+.748*light.z);
    // Let the nib lift across lit shoulders and settle into the gathers.
    // Vary the stroke in the model's own coordinates during camera travel.
    float reach=dot(p,vec3(14.32,11.91,17.61));
    float lift=.671+.252*sin(reach)+.117*cos(2.07*reach-14.61*p.z);
    float lightSide=smoothstep(-.063,.791,.792*N.z+.542*N.x-.074*N.y+.392*band*night);
    ink*=1.065-(.141+.462*lightSide)*lift;
    c*=mix(vec3(1.),vec3(.789,.862,.956),night*.724*(1.-band));
    c+=vec3(.859,.419,.086)*heat*band*(.213+night*.768);
    if(m==GOLD)c*=mix(vec3(1.),vec3(.948,.873,.862),night);
    if(m==BUTTERCUP)c+=vec3(.144,.066,.006)*night*(.41+.59*lightSide);
  }
  // Colored crevice shadows and a restrained reflected light on the unlit side.
  c=mix(c,c*vec3(.578,.449,.681),sat((1.-ao)*occlusion*1.33));
  c+=rim*sat(k+.317)*vec3(.087,.069,.043);
  if(m==OAK || m==PANEL || m==POT || m==APRON){
    float clearance=p.z-(m==APRON?.118:.0);
    c*=1.-.343*(1.-smoothstep(.0,.043,clearance));
  }
  float translucent=(m==MINT || m==BUTTERCUP || m==GOLD || m==PEARL || m==BLANKET) ? .45 : 1.;
  c+=mix(vec3(.238,.207,.153),vec3(.162,.269,.394),night)*ray*sat(.413+N.z)*translucent;
  c=mix(c,vec3(1,.501,.12),fire*(.173+.45*night));
  float bounce=exp(-1.27*nearHearth)*smoothstep(.01,.38,1.392-p.z);
  bounce+=hearthMask*(1.-smoothstep(.81,1.329,abs(front.y)))*(1.-smoothstep(1.093,1.38,p.z))*.173;
  float swing=sin(clock*5.61+front.x*2.6)+.58*cos(8.45*clock-3.*p.z);
  c+=vec3(1.204,.407,.025)*bounce*(.546+1.04*night);
  c+=fire*vec3(.214,.091,.021);
  c+=vec3(.436,.238,.043)*bounce*flutter*(.387+night);
  c+=vec3(.097,.068,.019)*bounce*swing*(1.-smoothstep(.738,1.442,nearHearth));
  c=mix(c,mix(vec3(1.,.922,.826),vec3(.522,.487,.876),night),gap*.063);
  if(christmas){
    c*=1.-vec3(.56,.735,.483)*spill.a;
    c+=spill.rgb*(.146+.584*night);
  }
  result=vec4(c,ink);
}\r
`,n=`// The face, glass and trim share the cabinet's axes, even on the way in
// from the table. The speaker grilles and buttons use the same drawing units.
uniform sampler2D songSheet;
uniform bool playing;

vec3 cabinetSpace(vec3 v) {
  return vec3(dot(v.xy,DECK_RIGHT),dot(v.xy,vec2(-DECK_RIGHT.y,DECK_RIGHT.x)),v.z);
}
float coolGlass() {
  // Forty frames per cycle in the 30 fps reference, warmest at frame 5.
  float phase=.5-.5*cos((clock-.16667)*4.712389);
  return playing ? phase*phase : .13;
}
float keyStars(bool upper) {
  // Measure both keys in cabinet units so the smaller one scrolls at the
  // same speed. One diagonal of the tilted tile passes every 40 frames.
  vec2 key=vec2(st.x,1.-st.y)*(upper?vec2(237.,61.):vec2(215.,54.));
  float aa=max(.5,.55*length(fwidth(key)));
  vec2 tile=vec2(93.,91.);
  vec2 q=mat2(.985,.174,-.174,.985)*key;
  if(!upper)q+=vec2(55.,51.);
  if(playing)q-=tile*fract(clock*.75);
  q=mod(q,tile);
  q.y=tile.y-q.y;
  float d=star(q-vec2(14.,74.),5.)-1.5;
  d=min(d,star(q-vec2(42.,78.),8.)-2.);
  d=min(d,star(q-vec2(77.,53.),12.)-3.);
  d=min(d,star(q-vec2(32.,45.),8.)-2.);
  d=min(d,star(q-vec2(58.,28.),6.)-1.8);
  d=min(d,star(q-vec2(17.,16.),12.)-3.);
  d=min(d,star(q-vec2(71.,8.),5.)-1.5);
  return 1.-smoothstep(-aa,aa,d);
}
vec3 shoulder(float height,float cool) {
  vec3 warm=mix(vec3(1.,.918,.254),vec3(1.,.995,.762),smoothstep(165.,298.,height));
  warm=mix(warm,vec3(1.,.453,.932),smoothstep(296.,431.,height));
  vec3 blue=mix(vec3(1.,.978,.235),vec3(.211,.906,.224),smoothstep(176.,260.,height));
  blue=mix(blue,vec3(.091,.875,1.),smoothstep(231.,322.,height));
  blue=mix(blue,vec3(.261,.204,.955),smoothstep(306.,446.,height));
  return mix(warm,blue,cool);
}
float oval(vec2 q,vec2 center,vec2 axes){
  vec2 d=(q-center)/axes;
  return exp(-dot(d,d));
}
float weave(vec2 uv) {
  vec2 width=fwidth(uv);
  vec2 a=1.-smoothstep(vec2(.045),vec2(.22)+.46*width,abs(fract(uv)-.5));
  a=mix(a,vec2(.27),smoothstep(vec2(.29),vec2(.83),width));
  return a.x+a.y-.88*a.x*a.y;
}
vec4 jukeboxPaint(vec3 N,vec3 V){
  vec3 q=cabinetSpace(p-DECK_ORIGIN)/DECK_UNIT;
  vec3 normal=cabinetSpace(N);
  float x=abs(q.x),h=q.z;
  float side=x>400.?1.:0.;
  float u=x-side*514.;
  float ambient=light.x;
  float edge=1.-sat(dot(N,V));
  float key=dot(normal,vec3(.446,-.499,.725));
  float crown=smoothstep(.31,.72,normal.z);
  float ink=.79;
  float reflection=normal.z+.12*normal.x;
  vec3 color;
  if(m==TUBE){
    // The painted shine follows the curved shoulders. There is a narrow
    // double reflection where the white window bends over each corner.
    float bend=max(h-343.,0.)*.00225;
    float d=x-317.+bend*max(h-343.,0.);
    float shine=oval(vec2(d,h),vec2(0.,383.),vec2(12.,45.));
    float arc=oval(vec2(d,h),vec2(-9.,387.),vec2(4.,25.));
    float reflection=.24*edge+.24*exp(-.00166*d*d)+.078*exp(-.0033*(d+53.)*(d+53.));
    color=shoulder(h,coolGlass());
    color=mix(color,vec3(1.,.994,1.),sat(.91*shine+arc+reflection));
    color+=vec3(.118,.103,.144)*crown;
    color*=.916+.084*smoothstep(238.,255.,x);
    if(!playing)color=mix(color,vec3(.844,.715,.764),.31)*(1.-.36*night);
    ink=.285;

  }else if(m==TUNER){
    bool upper=h>302.;
    vec2 uv=vec2(st.x,(1.-st.y)*.25+(upper?0.:.25));
    vec4 letter=texture(songSheet,uv);
    float phase=playing?.5+.5*cos((clock-.184)*4.712389):.5;
    float gleam=upper?1.-phase:phase;
    color=mix(shade,base,.32+.45*gleam+.19*st.y);
    color=mix(color,vec3(1.,.872,.91),.405*gleam+.112*st.y);
    color+=vec3(.223,.136,.159)*smoothstep(.89,.98,st.y);
    color=mix(color,vec3(1.,.929,.973),.506*keyStars(upper));
    color=mix(color,letter.rgb,letter.a);
    ink=.51;
  }else if(m==NICKEL || m==BEZEL){
    // A wide cream reflection above a short, very dark horizon. The
    // polished rails and the star boss catch the same strip of light.
    float v=reflection;
    bool brass=m==BEZEL;
    if(brass && side==0. && h>180.){
      float mid=h>302.?361.:248.;
      v+=(h-mid)*.024+.08*sin(q.x*.025);
    }
    color=mix(shade,base,.12+.799*smoothstep(-.074,.297,v));
    color=mix(color,shade*.703,(1.-smoothstep(.014,.18,abs(v+.166)))*.623);
    color+=vec3(.168,.195,.223)*(1.-smoothstep(.03,.31,abs(v+.76)));
    color=mix(color,vec3(1.,.998,.947),.89*stripe(v-.577,.129,.137));
    color=mix(color,vec3(1.,.854,.666),edge*edge*.374);
    if(brass && side==0. && h>180.) {
      color=mix(color,vec3(1.,.72,.081),.32*(1.-smoothstep(-.48,-.15,v)));
      color+=vec3(.136,.103,.087)*oval(q.xz,vec2(86.,251.),vec2(46.,48.));
      if(playing){
        float sweep=fract(clock*.75+.158);
        float gleam=stripe(q.x-348.*(sweep-.5),4.,8.);
        color+=vec3(.33,.39,.38)*gleam*(1.-smoothstep(4.,11.,abs(h-280.)));
      }
    }
    ink=.606;
  }else if(m==CONE || m==MESH){
    vec2 weaveUV=q.xz/4.;
    if(m==MESH)weaveUV=mat2(.707,-.707,.707,.707)*q.xz/6.4;
    float weaveLight=weave(weaveUV);
    float r=m==CONE ? length(vec2(u,h-160.))/64. : length(vec2(u/144.,(h-99.)/68.));
    color=mix(shade,base,.085+.235*sat(1.-r)+.429*weaveLight);
    color*=1.-.26*smoothstep(.829,1.03,r);
    color+=vec3(.085,.092,.139)*oval(vec2(u,h),vec2(17.,192.),vec2(55.,25.));
    if(m==MESH){
      color*=.65+.35*(1.-smoothstep(.73,.98,st.y));
      color=mix(color,vec3(.96,.701,.391),.76*(1.-smoothstep(.045,.093,st.y)));
    }
    ink=.847;
  }else{
    float band=smoothstep(.344,.492,key);
    float warmth=sat(.13+.421*band+.254*key+.139*ambient+.102*light.y);
    color=mix(shade,base,warmth);
    vec2 face=vec2(q.x*.00215,(h+q.y*.381)*.00364);
    face.y+=.017*sin(q.x*.021+2.6*sin(h*.029))+.005*cos(q.x*.031+h*.027);
    vec2 grain=vec2(.111,.237)+.64*fract(face*vec2(.43,.54)+vec2(.48,.05));
    float wood=fibre(grain)+.37*fibre(vec2(.886,.901)-.671*grain);
    color+=vec3(.58,.58,.462)*wood;
    color+=vec3(.16,.128,.063)*crown;
    if(m==CABINET){
      float top=smoothstep(370.,459.,h);
      color*=.805+.195*sat((h-166.)/184.);
      color+=vec3(.097,.086,.033)*(.6+.4*sat(q.x/253.))*(1.-.5*night);
      color+=vec3(.101,.172,.081)*sat((h-164.)/284.);
      color*=mix(vec3(.83,.747,.817),vec3(1.),max(side,night*.77));
      color=mix(color,mix(vec3(1.,.93,.71),vec3(.962,.556,.39),night),.72*top);
      color+=vec3(.218,.24,.279)*stripe(h-444.,6.,14.)*(.76+.24*cos(q.x*.021));
      color-=vec3(.084,.077,.038)*smoothstep(200.,245.,x)*(1.-side);
      color+=vec3(.204,.177,.148)*slip(q.xz,vec2(-205.,427.),vec2(-57.,440.),-4.8,2.1);
      color+=vec3(.174,.141,.059)*slip(q.xz,vec2(92.,302.),vec2(193.,310.),-2.,1.2);
      color-=vec3(.114,.086,.063)*slip(q.xz,vec2(-196.,224.),vec2(-126.,219.),-2.,1.7);
      if(playing && side<.5){
        color+=shoulder(h,coolGlass())*(.162+.154*night)*exp(-abs(241.-x)/34.);
      }
    }else if(m==BURL){
      color+=vec3(.099,.061,.03)*smoothstep(62.,173.,h);
      if(side<.5){
        color*=vec3(.861,.84,.865)+night*.137;
        float fluting=stripe(abs(x-182.)-5.,.71,1.2);
        color+=vec3(.173,.131,.111)*fluting;
        color+=vec3(.26,.116,.047)*oval(vec2(x,h),vec2(308.,143.),vec2(26.,49.));
      }
      color+=vec3(.127,.112,.038)*stripe(h-227.,12.,21.)*side;
    }else{
      color+=vec3(.275,.159,.09)*stripe(reflection-.493,.146,.147);
      color+=vec3(.628,.42,.21)*oval(q.xz,vec2(234.,33.),vec2(54.,8.));
      if(side<.5 && h>45.)color+=vec3(.468,.456,.491)*oval(vec2(x,h),vec2(317.,54.),vec2(33.,51.));
    }
    color*=1.-.29*(1.-smoothstep(.0,17.,h));
    color+=vec3(.18,.105,.086)*edge*sat(key);
    color*=mix(vec3(.635,.454,.604),vec3(1.),sat(.22+1.31*ambient));
    if(christmas)color+=spill.rgb*(.18+.43*night);
  }
  return vec4(color,ink);
}
`,o=`#version 300 es
precision highp float;
uniform mat4 projection;
uniform float clock;
out vec2 uv;
flat out float strength;

void main(){
  vec2 corner=vec2((gl_VertexID<<1)&2,gl_VertexID&2)-1.;
  // Each grille starts a note every half second. Overlapping lifetimes
  // leave a short, fading trail of alternating beamed pairs and eighths.
  float id=float(gl_InstanceID/2);
  float side=id-1.;
  float t=clock+.347*id+.5*float(gl_InstanceID%2);
  float age=fract(t);
  float beat=floor(t)*2.+float(gl_InstanceID%2)+7.*id;
  float b=beat*2.39996;
  float drift=sin(b)*(.35+.65*age);
  vec3 local=vec3(side*514.+drift*68.,-58.-age*151.,
                  mix(64.,144.,abs(side))+cos(b*2.)*23.+age*(42.+61.*sin(b*1.4)));
  vec3 world=DECK_ORIGIN+DECK_UNIT*vec3(local.x*DECK_RIGHT+local.y*vec2(-DECK_RIGHT.y,DECK_RIGHT.x),local.z);
  vec4 center=projection*vec4(world,1.);
  mat4 axes=transpose(projection);
  vec2 scale=vec2(length(cross(axes[0].xyz,axes[3].xyz)),length(cross(axes[1].xyz,axes[3].xyz)));
  float size=(26.+34.*age)*(1.+.51*smoothstep(6.,9.,center.w));
  float pair=step(.36,sin(b*1.87));
  uv=vec2(.25+.5*pair,.75)+corner*vec2(.249,-.249);
  strength=smoothstep(0.,.071,age)*(1.-smoothstep(.456,.806,age));
  float tilt=.126*sin(b+age*3.12);
  corner=mat2(cos(tilt),sin(tilt),-sin(tilt),cos(tilt))*corner;
  gl_Position=center+vec4(scale*corner*size*DECK_UNIT,0.,0.);
}
`,s=`#version 300 es
precision highp float;
uniform highp sampler2D depth;
uniform sampler2D songSheet;
in vec2 uv;
flat in float strength;
out vec4 result;
void main(){
  if(gl_FragCoord.z>texelFetch(depth,ivec2(gl_FragCoord.xy),0).r)discard;
  vec4 note=texture(songSheet,uv);
  result=vec4(note.rgb,note.a*strength);
}
`,a=`// Beyond the glass. Only the blue dome carries the sun and moon, so a
// passing cloud can cover the light without any holes in the depth buffer.
vec3 skyColor(){
  vec3 ray=normalize(p-eye);
  vec3 toSun=normalize(vec3(14.432,24.193,4.74)-eye);
  vec2 disc=vec2(dot(ray.xy-toSun.xy,ACROSS),ray.z-toSun.z)*vec2(93.,82.);
  disc.y+=disc.x*.109;
  float d=length(disc);
  float h=smoothstep(.018,.145,ray.z);
  vec3 horizon=shade,zenith=base;
  if(christmas){
    horizon=mix(vec3(1.,.902,.883),vec3(.769,.563,.907),night);
    zenith=mix(vec3(.337,.664,.953),vec3(.083,.127,.401),night);
  }
  vec3 c=mix(horizon,zenith,h);
  float band=smoothstep(.06,.124,ray.z);
  c+=vec3(.012,.147,.198)*band*(1.-h);
  c+=mix(vec3(.478,.222,.094),vec3(.532,.257,.186),night)*exp(-.74*d);
  float edge=clamp(fwidth(d)*.6,.006,.21);
  if(night<.5){
    float beams=pow(.5+.5*cos(10.*atan(disc.y,disc.x)+.47),5.);
    c+=vec3(.16,.118,.046)*beams*(1.-smoothstep(1.,2.35,d));
    c+=vec3(.35,.237,.061)*exp(-abs(d-1.)*4.);
    c=mix(c,mix(vec3(1.,1.,.968),vec3(1.,.934,.51),smoothstep(.2,.98,d)),1.-smoothstep(1.-edge,1.+edge,d));
  }else{
    float crescent=max(d-1.,.984-length(disc-vec2(.482,.333)));
    c+=vec3(.61,.294,.159)*exp(-max(crescent,0.)*5.-max(0.,d-1.)*8.);
    c=mix(c,vec3(1.,.975,.777),1.-smoothstep(-edge,edge,crescent));
  }
  return c;
}

// A tapered shoot unfurls from the vein, spiralling back into a small bud.
// Each turn meets the next on the negative X axis.
float tendril(vec2 q,float radius,float aa){
  q.y*=.84;
  float a=atan(q.y,q.x)*.159155+.5;
  float r=length(q)/radius;
  float outer=stripe(r-.4-.6*a,.064+.041*a,aa/radius);
  float inner=stripe(r+.2-.6*a,.065,aa/radius)*smoothstep(.18,.38,a);
  return max(outer,inner);
}

// Short, staggered strokes along the grain. Blend them out before they
// become smaller than a pixel in the opening view.
float barkBrush(vec2 q){
  vec2 span=fwidth(q);
  q.y+=.47*sin(1.72*floor(q.x));
  vec2 cell=floor(q);
  vec3 seed=fract(cell.xyx*vec3(.1031,.103,.0973));
  seed+=dot(seed,seed.yzx+33.33);
  float value=fract((seed.x+seed.y)*seed.z)-.5;
  vec2 edge=smoothstep(vec2(.27),vec2(.51),abs(fract(q)-.5));
  return value*(1.-.68*max(edge.x,edge.y))*(1.-smoothstep(.45,1.6,max(span.x,span.y)));
}

vec4 landscape(vec3 N){
  float x=dot(ACROSS,N.xy);
  float sun=sat(.47+.54*N.z-.41*x);
  float lit=mix(sun,smoothstep(.42,.55,sun),.39);
  float rim=smoothstep(.73,.94,sun);
  vec3 c=mix(shade,base,.095+.873*lit);
  float line=.104;
  if(m==SKY)return vec4(skyColor(),0.);
  if(m==LIGHT){
    if(night<.5) discard;
    return vec4(base*(.91+.12*sin(clock*1.86+p.x*4.+p.z*2.)),0.);
  }
  if(m==FLAKE){
    // Soft coverage keeps small flakes from blinking in and out as they
    // drift between pixels. Fade them at both ends of the falling path.
    float r=length(st);
    float aa=clamp(.55*fwidth(r),.135,.67);
    float coverage=1.-smoothstep(.88-aa,.88+aa,r);
    return vec4(mix(base,shade,smoothstep(.38,1.1,r)),.9*coverage*light.z);
  }
  if(m==CLOUD){
    c=mix(shade,base,.13+.51*smoothstep(-.55,-.22,N.z)+.36*sun);
    c+=vec3(.17,.111,.084)*rim;
    line=0.;
  }else if(m==SKYHILL || m==HILL || m==CLOVER || m==MEADOW || m==SNOW || m==TURF || m==COPSE){
    float haze=m==SKYHILL?.32:m==HILL?.146:.0;
    float roll=.5+.5*sin(17.*p.x-9.*p.y+.68*sin(p.z*23.));
    if(m==TURF){
      vec2 q=st+vec2(.13,.07);
      float shadow=length(q*vec2(.88,1.37));
      float grass=sin(27.*q.x-9.1*q.y)*sin(36.2*q.y+1.2*cos(13.*q.x));
      float slope=.12*cos(2.4*q.x+q.y)+.17*sin(6.*q.y+1.75*q.x);
      float sunlit=smoothstep(.79,1.13,shadow+slope);
      float fringe=smoothstep(.88,.995,grass)*.072;
      c=mix(shade,base,.121+.49*sunlit+.19*lit+.26*slope+fringe);
      c+=vec3(.083,.069,.017)*smoothstep(.73,.82,sunlit+.12*grass);
      line=.07;
    }else if(m==COPSE){
      // Dark interior, sea-green fans and a scattering of sunlit shoots.
      // A single crease and a pale rim keep the small leaves legible.
      float leaf=step(0.,st.y);
      float tint=floor(st.x);
      float blade=abs(fract(st.x)*2.-1.);
      float tip=max(0.,st.y);
      float rib=(1.-smoothstep(.02,.17,blade))*sin(3.14*tip);
      float edge=smoothstep(.8,1.,max(blade,tip));
      float tone=.04+.17*lit+.08*st.y;
      tone+=leaf*(.06+.185*tint+.25*tip+.087*step(.5,fract(st.x))+.08*rib);
      c=mix(shade,base,sat(tone)*(.79+.21*light.x));
      c+=vec3(.164,.154,.14)*edge*leaf*tip;
      c+=vec3(.17,.067,-.078)*step(2.5,tint);
      line=.085;
    }else if(m==MEADOW){
      c=mix(shade,base,.135+.72*lit+.114*roll);
      c+=vec3(.082,.067,.049)*smoothstep(.59,.68,N.z-.13*x+.12*roll);
    }else if(m==SKYHILL){
      c+=vec3(.17,.115,.058)*smoothstep(.77,.89,st.y);
      line=.022;
    }else{
      c+=vec3(.135,.111,.035)*rim;
      line=.056;
    }
    if(christmas && m!=SNOW){
      vec3 ice=mix(vec3(.605,.756,.969),vec3(.297,.337,.654),night);
      vec3 frost=mix(vec3(1.,1.,1.),vec3(.781,.886,1.),night);
      vec3 snow=mix(ice,frost,.13+.795*lit+.071*roll);
      // Snow settles on the tips and crowns. Let the darker foliage
      // show between them, especially on the underside of each spray.
      float cover=m==COPSE ? .32+.63*smoothstep(.12,.92,N.z+.45*st.y) : 1.;
      c=mix(c,snow,cover);
      c+=vec3(.12,.063,.035)*rim;
    }
    if(m==COPSE || m==TURF){
      c*=mix(vec3(.64,.74,.88),vec3(1.),light.x);
    }
    c=mix(c,mix(vec3(.825,.973,1.),vec3(.693,.554,.936),night),haze);
  }else if(m==BLUFF){
    float shelf=p.z*17.+.621*sin(p.x*9.+p.y*3.);
    c+=vec3(.095,.092,.052)*smoothstep(.42,.78,sin(shelf));
    c*=1.-.38*smoothstep(.79,1.,st.y);
  }else if(m==FALLS){
    float u=st.x,v=st.y;
    float flow=sin(24.*v-2.38*clock+4.*u);
    float run=sin(16.*u+.37*flow+.47*cos(u*10.+v*4.));
    float edge=smoothstep(.68,.96,abs(u)+.06*flow);
    c=mix(shade,base,.19+.22*run+.55*edge+.47*pow(1.-v,6.));
    c+=vec3(.451,.276,.104)*smoothstep(.62,.94,run)*smoothstep(.06,.82,flow);
    c+=vec3(.285,.192,.116)*smoothstep(.79,.95,v);
    line=.033;
  }else if(m==LAKE){
    vec2 water=vec2(dot(ACROSS,p.xy),dot(vec2(-ACROSS.y,ACROSS.x),p.xy));
    float wave=sin(water.y*10.+1.2*sin(water.x*5.5+clock*.73)+clock);
    float lilt=cos(water.y*7.6-clock*.81+1.21*sin(water.x*8.));
    float ref=dot(ACROSS,normalize(p-eye).xy)+.025+.002*lilt;
    float reflection=exp(-ref*ref*3200.)*(.14+.05*lilt+.13*wave);
    c=mix(shade,base,.16+.48*st.y+.065*wave);
    c+=vec3(.138,.117,.079)*smoothstep(.42,.84,lilt);
    float sparkle=smoothstep(.12,.74,cos(water.x*22.+water.y*2.+clock));
    c+=vec3(.833,.666,.461)*(reflection+.7*sparkle*smoothstep(.67,.96,wave*lilt));
    if(christmas)c=mix(c,vec3(.713,.859,.987),.27-.17*night);
    line=0.;
  }else if(m==FOAM){
    c=mix(shade,base,.47+.52*sun);
    line=0.;
  }else if(m==REDWOOD){
    // Plum in the folds, warm apricot on the upper and right-hand rims.
    float wood=sat(.165+.506*x+.717*N.z);
    float grain=st.x+.008*sin(13.*st.y+12.566*st.x)+.003*sin(25.*st.y);
    float ridge=sin(43.9823*grain);
    vec2 q=vec2(grain*78.,st.y*18.);
    float daubs=barkBrush(q)+.56*barkBrush(q*vec2(2.3,2.1));
    float streak=fibre(vec2(st.y,.83*grain+.086));
    float tone=.045+.59*wood+.237*smoothstep(.68,.99,wood);
    tone+=.055*ridge+.145*daubs+.265*streak;
    c=mix(shade,base,sat(tone));
    c+=vec3(.109,.081,.064)*wood*smoothstep(.46,.99,ridge+.7*daubs);
    c+=vec3(.073,.066,.058)*smoothstep(.84,.99,wood);
    c=mix(c,shade*vec3(.74,.67,.88),.58*(1.-light.x));
    if(christmas){
      float snow=smoothstep(.51,.68,N.z+.071*ridge);
      c=mix(c,mix(vec3(.95,.983,1.),vec3(.683,.746,1.),night),snow);
    }
    line=.235;
  }else if(m==SAIL){
    float v=st.y;
    float u=st.x-.027*sin(8.3*v-.45)+.006*sin(16.*v);
    float edge=smoothstep(.136,.233,abs(st.x));
    float tip=smoothstep(.66,.994,v);
    float wash=.35*v+.14*lit+.073*edge+.18*tip+.065*sin(16.*u+5.*v);
    c=mix(shade,base,sat(.072+wash));
    c+=vec3(-.026,.078,.042)*sin(3.14*v);
    c=mix(c,vec3(.248,.228,.371),.62*(1.-smoothstep(.04,.41,v)));
    c+=vec3(.103,.078,.016)*(edge+tip)*(.47+.53*v);
    // The branching mint veins turn with the sails. Soften the small
    // hooks at a distance, keeping the central stroke readable.
    float aa=max(.003,.53*fwidth(u));
    float rib=stripe(u,.012-.007*v,aa);
    float curl=tendril(vec2(u-.096,v-.264),.096,aa);
    curl=max(curl,tendril(vec2(-u-.068,v-.362),.068,aa));
    curl=max(curl,tendril(vec2(-u-.111,v-.517),.111,aa));
    curl=max(curl,tendril(vec2(u-.061,v-.523),.061,aa));
    curl=max(curl,tendril(vec2(u-.084,v-.708),.084,aa));
    float vine=max(rib,curl*min(1.,.024/aa))*smoothstep(.035,.29,v)*(1.-tip);
    c+=vec3(.201,.217,.199)*vine;
    if(christmas){
      float frost=.86*smoothstep(.73,.96,v+.13*edge)+.25*edge;
      c=mix(c*vec3(.79,1.,1.22),mix(vec3(1.),vec3(.772,.9,1.),night),sat(frost));
    }
    line=.24;
  }else if(m==AXLE){
    float bevel=smoothstep(.36,.56,st.y);
    float cut=.5+.5*cos(75.398*st.x);
    c=mix(shade,base,.063+.115*lit+.053*cut+bevel*(.35+.39*lit));
    c+=vec3(.17,.125,.056)*stripe(st.y-.462,.049,.06);
    line=.26;
  }else if(m==CREST){
    c=mix(shade,base,.144+.839*lit);
    c+=vec3(.184,.155,.067)*rim;
    line=.36;
  }else if(m==GRASS){
    float flecks=sin(47.*p.x-29.*p.y)*sin(35.*p.z+17.*p.y);
    c=mix(shade,base,.085+.66*lit+.205*smoothstep(2.83,3.89,p.z));
    c+=vec3(.157,.126,.081)*smoothstep(.6,.89,sun+.176*flecks);
    c+=vec3(.137,.181,.05)*smoothstep(.714,.926,flecks)*sun;
    line=.19;
  }else if(m==FLOWER || m==DAISY){
    c=mix(shade,base,.72*st.y+.26*sun);
    line=.13;
  }
  return vec4(c,line);
}\r
`,c=`#version 300 es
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
`,i=`#version 300 es
precision highp float;
layout(location=0) in vec4 bulb;
layout(location=1) in vec4 colourPhase;
uniform mat4 projection;
uniform bool bulbs;
out vec2 delta;
flat out vec4 lamp;
flat out vec4 source;

void main(){
  vec2 corner=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
  if(!bulbs){
    gl_Position=vec4(corner*2.-1.,0.,1.);
    return;
  }
  delta=corner-1.;
  lamp=colourPhase;
  vec4 centre=projection*vec4(bulb.xyz,1.);
  // Remove any lens shift before projecting a circular volume of light.
  mat4 axes=transpose(projection);
  vec2 size=vec2(length(cross(axes[0].xyz,axes[3].xyz)),
                 length(cross(axes[1].xyz,axes[3].xyz)));
  gl_Position=centre+vec4(size*bulb.w*delta,0.,0.);
  float d=max(centre.w,.08);
  source=vec4(.5+.5*centre.xy/d,d,bulb.w);
}
`,l=`#version 300 es
precision highp float;
uniform highp sampler2D depth;
uniform float clock,night;
in vec2 delta;
flat in vec4 lamp,source;
out vec4 result;

float visible(vec2 uv){
  // Invert the cottage camera's perspective depth. The glow can hug its
  // own glass, but stops at a closer object passing in front of the lamp.
  float d=.071/(1.0015-texture(depth,uv).r);
  return smoothstep(-.374,-.256,(d-source.z)/source.w);
}
void main(){
  float r2=dot(delta,delta);
  if(r2>1.) discard;
  vec2 uv=gl_FragCoord.xy/vec2(textureSize(depth,0));
  float weight=visible(source.xy)*visible(uv);
  float t=clock*(1.43+.31*sin(lamp.w*2.))+lamp.w;
  float sparkle=pow(.5+.5*cos(1.66*t+lamp.w),12.);
  float glow=.78+.177*sin(t)+.138*sparkle;
  vec2 ray=abs(delta);
  float crosslight=exp(-57.*min(ray.x,ray.y)-4.9*length(ray));
  float soft=.513*exp(-6.9*r2)+.79*exp(-28.*r2);
  vec3 c=lamp.rgb*glow*soft*(.53+.54*night);
  c+=mix(lamp.rgb,vec3(1.),.79)*crosslight*(.28+1.41*sparkle);
  result=vec4(c*weight,0.);
}
`;export{e as a,s as b,l as g,c as i,n as j,o as n,t as p,i as q,a as v};
