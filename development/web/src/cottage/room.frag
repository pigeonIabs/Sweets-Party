#version 300 es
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
// The printed face wraps around the front of the bowl. Measure the design
// in millimetres and filter the eyes even at the opening camera distance.
float decal(vec2 q,vec2 axes,float aa){
  float d=(length(q/axes)-1.)*min(axes.x,axes.y);
  return 1.-smoothstep(-aa,aa,d);
}
vec3 cupPrint(vec3 glaze){
  vec2 q=vec2(abs(st.x-.75)*900.,(p.z-TABLE_Z)*1000.-97.);
  float aa=clamp(.52*max(fwidth(q.x),fwidth(q.y)),.5,6.);
  float hood=decal(q,vec2(96.,57.),aa);
  float face=max(decal(q-vec2(0.,6.),vec2(52.,44.),aa),
                 decal(q+vec2(0.,19.),vec2(76.,32.),aa));
  vec3 dye=mix(vec3(1.,.69,.13),vec3(1.,.966,.782),face);
  dye=mix(dye,vec3(1.,.55,.39),decal(q-vec2(51.,-8.),vec2(10.,5.),aa));
  q-=vec2(22.,6.);
  dye=mix(dye,vec3(.225,.115,.08),decal(q,vec2(11.,22.),aa));
  dye=mix(dye,vec3(1.),decal(q-vec2(1.,8.),vec2(7.,10.),aa));
  return mix(glaze,dye*(.32+.68*glaze),hood);
}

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
  } else if(m==BERRYMALLOW || m==SODAMALLOW){
    c=mix(shade,base,.24+.44*cel+.32*tone);
    c+=vec3(.16,.13,.12)*highlight;
    ink=.48;occlusion=.53;
  } else if(m==CUP || m==PORCELAIN){
    c=mix(shade,base,.15+.55*cel+.3*tone);
    if(m==CUP){
      c=cupPrint(c);
      float glint=slip(st,vec2(.592,.59),vec2(.607,.368),.003,.009);
      c+=vec3(.24,.26,.24)*glint;
    }
    c+=vec3(.135,.122,.106)*highlight;
    ink=.61;occlusion=.62;ray*=.35;
  } else if(m==MOCHA){
    vec2 q=(at-COCOA_CENTER)/.14;
    float r=length(q);
    // A ribbon of cream widens as it spirals out from the centre.
    float phase=3.28*r-.43*r*r-atan(q.y,q.x+.0001)/6.283185+.035*sin(9.*q.x+3.*q.y);
    float band=abs(fract(phase+.5)-.5);
    float aa=clamp(1.36*fwidth(r),.012,.23);
    float edge=smoothstep(.823,.962,r);
    float cream=max(stripe(band,.133+.099*r,aa),1.-smoothstep(.05,.108,r));
    c=mix(shade,base,.12+.88*stripe(band,.283,aa+.047));
    c+=vec3(.29,.25,.091)*stripe(band-.218,.044,aa);
    c=mix(c,mix(vec3(1.,.954,.754),vec3(1.,.807,.727),night),cream);
    c=mix(c,shade,edge);
    c+=vec3(.52,.33,.18)*slip(q,vec2(-.78,.387),vec2(-.48,.734),.04,.023);
    ink=.42;occlusion=.37;ray*=.17;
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
  } else if(m==LILAC || m==GOLD || m==PEARL){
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
      vec2 cup=at-COCOA_CENTER;
      c*=1.-.243*shadow(cup+vec2(.053,.023),vec2(.218,.178));
      c*=1.-.34*(1.-smoothstep(.179,.225,length(cup+vec2(.007,.005))));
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
}
