// The face, glass and trim share the cabinet's axes, even on the way in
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
  if(playing)q-=tile*fract(clock*.6375);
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
