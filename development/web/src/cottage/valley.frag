// Beyond the glass. Only the blue dome carries the sun and moon, so a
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
}
