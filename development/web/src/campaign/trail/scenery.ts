import { box, oval, sparkle, stamp, type Ctx, type Images } from "./sprites";
import { type Tour } from "./tour";
import { elevation, mills, moonDisc, pennants, pond, sluice } from "./routes";
import { drainHorizon, drainLandscape } from "./drain";
import { voidHorizon, voidLandscape } from "./abyss";
import { movingLayer, palaceView, plane, sceneryLayer } from "./depth";
import type { Breeze } from "./breeze";
import { flyKite, reelX } from "./kite";
import { whispy } from "./guardians";
const {round, floor, max, min, sin, cos, PI, abs}=Math;
const skyLift=(w:number,h:number)=>min(144,round(max(0,h-202)*.46+max(0,318-w)*.32));

// Keep the small bright motes out of the moon, including its dark side.
function overMoon({camera:{x,y,w,h}}:Tour,u:number,v:number) {
  const scale=max(1,w/364);
  return ((u-x-w/2)/scale+182-moonDisc.x)**2+((v-y)/scale-skyLift(w,h)-moonDisc.y)**2<(moonDisc.r+3)**2;
}

// Distant planes follow camera travel, never player facing, input or time.
// The spring, fruit and all playable surfaces stay in world coordinates.
export function horizon(c:Ctx,layer:Ctx,a:Images,scene:Tour,t:number) {
  const view=scene.camera;
  const {x,y,w,h}=view;
  const id=scene.route.id;
  c.imageSmoothingEnabled=false;
  function backdrop(img:HTMLImageElement,origin:number,rate:number,vertical:number,offset:number,ground:number){
    const p=plane(view,rate,vertical,offset,ground);
    sceneryLayer(c,view,img,p.x,p.y,origin);
  }
  if(id==="drain")return drainHorizon(c,a,scene);
  if(id==="void")return voidHorizon(c,layer,a,scene,t);
  // Widescreen cameras see more of the world. Fit the fixed sky uniformly
  // to keep the moon round and its star exclusion area aligned.
  if(w>364&&(scene.night||id==="grove")){
    const sky=scene.night?a.moon:a.glade;
    c.drawImage(sky,0,scene.night?144-skyLift(w,h):0,364,h*364/w,0,0,c.canvas.width,c.canvas.height);
  }else if(scene.night)sceneryLayer(c,view,a.moon,(364-w)/2,144-skyLift(w,h));
  else if(id==="hill"){
    const top=300-h*.7+(y+h*.68-295)*.11;
    sceneryLayer(c,view,a.sky,x*.095,max(0,min(540-h,top)));
  }else sceneryLayer(c,view,a.glade,0,0);
  if(id==="grove"){
    backdrop(a.ridge,0,.12,.17,28,250);
    backdrop(a.distant,0,.31,.40,42,251);
    backdrop(a.timber,160,.56,.65,30,250);
    backdrop(a.trees,160,.82,.88,77,250);
    backdrop(a.beams,160,.88,.89,30,250);
  }else{
    backdrop(a.highlands,0,.27,.31,48,256);
    backdrop(a.downs,104,.48,.56,29,287);
    const palace=palaceView(view);
    if(palace.x+w>0&&palace.x<a.palace.width)sceneryLayer(c,view,a.palace,palace.x,palace.y);
    const knollX=palace.x+.105*(x-1450),knollY=palace.y+.105*(y+h*.68-184);
    if(knollX+w>0)sceneryLayer(c,view,a.foothills,knollX,knollY);
    const field=plane(view,.78,.81,78,274);
    sceneryLayer(c,view,a.fields,field.x,field.y,104);
    movingLayer(c,layer,view,field,()=>{
      if(field.x+w>pond.left&&field.y+h>340)ripples(layer,a.fields,scene.night,t,field.x,field.x+w);
      for(const [dx,dy,s] of mills){
        if(dx<field.x-48||dx>field.x+w+48)continue;
        sails(layer,dx,dy-round(62*s),s,t+dx,scene.night);
      }
    });
    if(field.x+w>pond.left&&field.y+h>320){
      const bankX=field.x-1210+.10*(x-1512),bankY=field.y-341+.08*(y+h*.68-436);
      sceneryLayer(c,view,a.shore,bankX,bankY);
    }
  }
}

const pads=[[1433,380],[1454,377],[1464,380],[1509,384],[1559,371],[1570,373],[1611,388]] as const;
function ripples(c:Ctx,fields:HTMLImageElement,night:boolean,t:number,left:number,right:number){
  const gleam=night?"#99c2fa":"#dafff1",shade=night?"#213575":"#21889b";
  // Refract short, level strips of reflected foliage. Always take the
  // source as well as the destination from below the far shoreline.
  for(let x=1430;x<right;x+=12){
    if(x<left-14)continue;
    for(let y=358;y<=367;y+=2){
      const drift=round(2*sin(t*2.6+y*4+x*.057));
      c.drawImage(fields,x+drift,y+104,12,1,x,y,12,1);
    }
  }
  for(let j=0;j<68;j++){
    const phase=t*(.96+j%5*.13)+j*3.7;
    const x=round(1412+j*79%296+4*sin(phase*.7)),y=361+(j*43+j*j*3)%37;
    if(x<left-16||x>right||y<pond.waterline(x)+6)continue;
    const width=round((1+sin(phase))*(1+j%6));
    if(!width)continue;
    box(c,x,y,width,1,j%4===0?shade:gleam+(width>7?"cc":"88"));
    if(width>8)box(c,x+width+2,y,2,1,gleam);
  }
  for(const [x,y] of pads){
    if(x<left-16||x>right+16)continue;
    const v=y+round(.68*sin(t*1.8+x));
    const q=(t*.47+x*.107)%1,r=6+round(7*q);
    if(q<.83){
      box(c,x-r,v+1,3,1,gleam);box(c,x+r-3,v,3,1,gleam);
      box(c,x-2,v+3+q*2,5,1,gleam);
    }
    oval(c,x+1,v+1,6,2,shade);
    oval(c,x,v,5,2,night?"#287c89":"#52bb64");
    box(c,x-3,v-1,5,1,night?"#52b6a8":"#b1ee67");
    if(x%2===0){
      box(c,x-2,v-3,5,2,night?"#cc608a":"#ff817c");
      box(c,x-1,v-5,3,3,night?"#fca9a2":"#ffe4a8");
      box(c,x,v-5,1,2,"#fff8d0");
    }
  }
}

// The spring, falling ribbons, foam and pool change light together.
const sunlight={
  rim:"#dffffa",edge:"#97fff6",body:"#5de4ec",deep:"#40c9e8",streak:"#b1fffc",
  crest:"#61eae6",foam:"#c1ffff",white:"#efffff",spray:"#ecffff",
  lip:"#dcfffc",wave:"#4addec",trough:"#28b5d4",fleck:"#86fff7",shade:"#539ede"
};
const moonlight={
  rim:"#b2e7ff",edge:"#79caf9",body:"#50aaed",deep:"#3989d5",streak:"#94dbff",
  crest:"#61b6ee",foam:"#a7e4ff",white:"#def7ff",spray:"#ceeaff",
  lip:"#a1e3ff",wave:"#499ee4",trough:"#2a78c1",fleck:"#79ccff",shade:"#5480cc"
};
type Water=typeof sunlight;
function water(c:Ctx,l:number,r:number,y:number,t:number,p:Water) {
  for(let j=0;j<3;j++)for(let x=l;x<r;x+=3){
    const u=round(1.3*sin(x*.21+2.5*t+j*.5));
    box(c,x,y+u+3*j,min(3,r-x),4,j===0?p.lip:j===1?p.wave:p.trough);
  }
  for(let i=0;i<30;i++){
    const x=l+(i*121.7+t*(7+i%5))%(r-l);
    const dy=6+((i*11.87)%24);
    box(c,x,y+dy+sin(i+t),min(r-x,2+i%8),1,i%2?p.fleck:p.shade);
  }
}
function cascade(c:Ctx,x:number,y:number,w:number,h:number,t:number,p:Water) {
  for(let j=0;j<w;j++) {
    const s=j/w;
    box(c,x+j,y,1,h,s<.12||s>.87?p.rim:s<.21||s>.71?p.edge:s<.44?p.body:p.deep);
    const v=(j*21.7+t*(86+(j%3)*26))%h;
    if(j%2===0)box(c,x+j,y+v,1,min(h-v,8+j%17),p.streak);
  }
  for(let i=0;i<12;i++){
    const dx=round(i*w/11+1.7*sin(4*t+i)),dy=round(sin(t*5+i)*2);
    oval(c,x+dx,y+h+dy,3+i%4,3+i%3,i%2?p.foam:p.white);
    box(c,x+dx*1.25-3,y+h-6-((t*26+i*3)%10),2,2,p.spray);
  }
}
function spill(c:Ctx,x:number,y:number,w:number,bottom:number,t:number,p:Water){
  cascade(c,x,y+8,w,bottom-y-8,t,p);
  // Turn the surface over a curved crest. The top rows broaden into
  // the pool, then separate into bright ribbons over the rocks.
  for(let j=0;j<w;j++){
    const s=(j+.5)/w;
    const k=round(y+2.7*sin(PI*s)+.7*sin(j*.75));
    const edge=min(s,1-s);
    const color=edge<.12?p.rim:edge<.21||s>.71?p.edge:s<.44?p.body:p.deep;
    box(c,x+j,k-5,1,3,edge<.15?p.edge:p.crest);
    box(c,x+j,k-3,1,2,edge<.28?p.foam:p.edge);
    box(c,x+j,k-1,1,2,edge<.18||sin(t*4+j*.6)>.48?p.white:p.streak);
    box(c,x+j,k+1,1,y+10-k,color);
    if(j%6===2||j%7===3)box(c,x+j,k,1,3+2*sin(t*4+j),p.streak);
  }
  for(const s of [0,w-1]){
    oval(c,x+s,y+1,3,2,p.edge);
    oval(c,x+s-1,y,2,1,p.white);
  }
}

const litSail=["#8e4350","#fb4e4c","#ffac51","#ffdb91","#fffee0","#72304c","#ff9b30","#ffefa1"];
const duskSail=["#473555","#c83c70","#ff7843","#d3918c","#babbf9","#31204d","#ef7240","#ffe9a2"];
function sails(c:Ctx,x:number,y:number,s:number,t:number,night:boolean){
  const shade=night?duskSail:litSail;
  const radius=round(38*s);
  for(let j=0;j<4;j++){
    const a=t*.72+j*PI/2;
    const u=cos(a),v=sin(a);
    for(let i=0;i<radius;i++) {
      const cx=x+u*i,cy=y+v*i;
      const w=i<radius*.29?1:round(s*(4.3+2*i/radius));
      for(let d=-1;d<=w;d++){
        const iShade=d<=0||d===w||i===radius-1?0:i>radius*.82?1:i>radius*.76?2:d===w-1?3:4;
        box(c,cx-d*v,cy+d*u,2,2,shade[iShade]);
      }
    }
  }
  oval(c,x,y,10,10,shade[5]);oval(c,x,y-1,8,8,shade[6]);oval(c,x,y-2,5,5,shade[7]);oval(c,x,y-1,3,3,shade[1]);
}

// A tiny resident of the first apple bough. Only its eyes move.
const owlet=[
  "..11.......11..",
  "..12111111121..",
  "..12334443321..",
  ".1234322234321.",
  ".1244443444421.",
  ".1244444444421.",
  ".1244445444421.",
  ".1234435344321.",
  ".1123355533211.",
  "132133343331231",
  "122123444321221",
  ".1123424243211.",
  "..12344444321..",
  "...112222211...",
  "....55...55...."
];
function nest(c:Ctx,night:boolean,t:number){
  const x=106,y=118;
  const ink=night?["","#191337","#4c2d6e","#915282","#ffeabd","#ff9639"]:
    ["","#522f45","#905052","#d47d4c","#fff2bc","#ffae26"];
  oval(c,x,y+1,10,3,ink[1]);
  for(let i=-9;i<9;i++)box(c,x+i,y+round(cos(i*.41)),3,2,i%3?ink[2]:ink[3]);
  owlet.forEach((row,j)=>{
    for(let i=0;i<row.length;i++)if(row[i]!==".")box(c,x+i-7,y-14+j,1,1,ink[Number(row[i])]);
  });
  for(const i of [-3,3]){
    if(night&&t%4.6<4.45){
      box(c,x+i-1,y-10,2,3,ink[1]);
      box(c,x+i-1,y-10,1,1,"#fffefe");
    }else{
      box(c,x+i-2,y-9,4,1,ink[1]);box(c,x+i-1,y-8,2,1,ink[1]);
    }
  }
}

function leaf(c:Ctx,a:Images,night:boolean,frame:number,x:number,y:number,dir:number,z:number){
  if(!night){
    stamp(c,a.cast,"leaf"+frame,x,y,dir,z);
    return;
  }
  const w=round(7*z/.62);
  if(w<1)return;
  const h=max(1,round(w*[.85,.62,.38,.62,.85][frame]));
  const tilt=frame<2?1:-1;
  for(let i=0;i<w;i++){
    const q=i/w;
    const k=round(x)+(i-floor(w/2))*dir;
    const j=round(y-h*.65+(q-.5)*h*tilt);
    const r=round(h*.33*sin(PI*q));
    box(c,k,j-r,1,r*2+1,"#153955");
    if(r)box(c,k,j-r,1,r,"#32968d");
    if(r>1)box(c,k,j,1,1,"#69caba");
  }
}
// Pass behind the nearest branches. On tall displays the canopy occupies
// the top of the frame, so keep both trails in the opening above the path.
function goldTrails(c:Ctx,scene:Tour,age:number){
  const {x,y,w,h}=scene.camera;
  const height=max(156,min(179,y+h*.24));
  for(let i=0;i<2;i++){
    const p=scene.reduced?.42-i*.14:(age-.14-i*.24)/2.12;
    if(p<0||p>1)continue;
    const u=round(x-7+p*(w+63)),v=round(height+13*i+(.5-p)*27);
    const length=46-9*i;
    for(let j=length;j>=0;j--){
      const q=j/length,top=v+round(j*27/(w+63));
      box(c,u-j,top,1,q<.64?3:1,q>.79?"#ffbf3a99":"#e58620");
      if(q<.82)box(c,u-j,top-1,1,2,"#ffdb36");
      if(q<.56)box(c,u-j,top-1,1,1,"#fff8b3");
    }
    oval(c,u,v,4,3,"#e48821");
    oval(c,u,v,3,2,"#ffea56");
    sparkle(c,u,v,6-i,"#fffbd1");
    sparkle(c,u-18,v+5,2,"#ffe864");
  }
}
function grove(c:Ctx,a:Images,scene:Tour,t:number) {
  const {x,y,w,h}=scene.camera;
  const flow=scene.night?moonlight:sunlight;
  c.drawImage(a.clearing,0,-44);
  if(x+w>1306)whispy(c,a,scene);
  if(x+w>329&&x<510){
    // Narrow ripples leave the spring and widen towards the two lips.
    for(let j=0;j<3;j++){
      const phase=(t*.88+j/3)%1;
      const r=round(3+12*phase);
      box(c,403-r,193+17*phase,2*r,1,phase<.32?flow.trough:phase<.76?flow.crest:flow.streak);
    }
    spill(c,385,218,37,330,t,flow);
    spill(c,430,218,10,330,t+.3,flow);
  }
  if(scene.clue?.kind==="gold")goldTrails(c,scene,scene.clue.age);
  c.drawImage(a.grove,0,-154);
  if(x<118&&y<124)nest(c,scene.night,t);
  if(x+w>329&&x<510)water(c,342,494,330,t,flow);
  // A bead swells at the end of the longest drip, then lands in the grass.
  if(x<1122&&x+w>1082){
    const phase=scene.reduced?.55:(t%2.64)/2.64;
    const drop=max(0,(phase-.69)/.23);
    if(drop<1){
      const r=min(3,round(phase*5));
      const dy=231+r+43*drop*drop;
      oval(c,1101,dy,r+1,r+1,"#74333c");
      oval(c,1101,dy,r,r,"#ffbf28");
      if(r)box(c,1100,dy-r+1,1,2,"#fff8ba");
    }else{
      const q=(phase-.92)/.08;
      for(const d of [-1,1])oval(c,1101+d*q*8,279-18*q*(1-q),1,1,"#ffe269");
    }
  }
  // Two bees duck away from a breath near the hive.
  if(x<1090&&x+w>947)for(let j=0;j<2;j++){
    const buzz=scene.orchard.buzz;
    const u=round(1005+(37+12*buzz)*cos(t*1.36+j*3));
    const v=round(157+9*sin(t*2.72+j)-buzz*(16+sin(t*14+j)*4));
    oval(c,u,v,4,3,"#62283e");oval(c,u-1,v,2,2,"#ffcd39");box(c,u,v-2,1,5,"#672e33");
    oval(c,u-1,v-3,2,1+round(sin(t*28)),"#effcff");
  }
  for(let j=0;j<243;j++){
    const u=(j*157.13+t*(4+j%4))%1800-20;
    if(u<x-16||u>x+w+16)continue;
    const v=(j*84.34+t*(j%6===1?12:2))%480-130;
    if(v<y-10||v>y+h+10)continue;
    if(j%6===1)leaf(c,a,scene.night,floor(t*7+j)%5,u+sin(t+j)*9,v,.5<sin(t*2+j)?-1:1,.62);
    else if(scene.night){
      const glow=.5+.5*sin(t*2.1+j*3.9),dx=round(u+3*sin(t+j)),dy=round(v+4*cos(t*.94+j));
      if(glow>.32&&!overMoon(scene,dx,dy)){
        oval(c,dx,dy,5,5,"#e4fe5611");
        oval(c,dx,dy,3,3,"#c9ff6d26");
        box(c,dx,dy,glow>.77?2:1,glow>.77?2:1,"#fffc96");
      }
    }else sparkle(c,u,v,1+sin(t*2+j*3.9)*1.4,"#ffffa5");
  }
}

export function fruit(c:Ctx,a:Images,scene:Tour,t:number) {
  if(scene.route.id!=="grove")return;
  const {apples,heart}=scene.orchard;
  const {x,w}=scene.camera;
  for(const p of apples){
    if(p.u<x-110||p.u>x+w+110)continue;
    const bend=scene.reduced?0:p.bend;
    const end=p.v-(p.green?6:8),dir=p.u%3===0?-1:1;
    const len=p.u===64?19:p.u===591||p.u===653?10:14;
    for(let j=0;j<len;j++){
      const q=j/len,u=p.u+dir*(6*(1-q)**2-1.5*sin(q*PI))+q*bend;
      box(c,u-1,end-len+j,2,2,"#572641");
      if(j<len-3)box(c,u,end-len+j,1,1,"#a85a38");
    }
    leaf(c,a,scene.night,1,p.u+dir*3+bend*.74,end-5,dir,.58);
    if(p.size>.06){
      const scale=(p.green?.92:p.u>1400&&p.u<1660?.8:.67)*p.size;
      stamp(c,a.cast,p.green?"fruit":"apple",p.x,p.y-(p.green?7:12)*scale,1,scale);
    }
    if(p.flutter&&!scene.reduced){
      const s=1-p.flutter/.54;
      leaf(c,a,scene.night,floor(t*8%5),p.u+sin(s*6)*8,p.v-6+s*29,1,.68*(1-s));
    }
  }
  if(heart){
    const x=heart.x,y=heart.y-17*heart.age;
    const pattern=[0,3,4,4,3,2,1,0];
    for(let j=1;j<pattern.length;j++){
      const r=pattern[j];
      box(c,x-r-1,y+j-1,2*r+3,2,"#74224e");
      box(c,x-r,y+j-1,2*r+1,1,j<3?"#ff90aa":"#ff4264");
    }
    box(c,x,y,1,1,"#74224e");box(c,x-2,y+1,1,2,"#fffbd6");
    sparkle(c,x+8,y+2,2-2*heart.age);
    sparkle(c,x-9,y+6,heart.age*4);
  }
}

const day=["#522a48","#ca6d39","#ffdf84","#db3455","#ff7181","#1964a6","#44cfea","#fff9d0"];
const night=["#24214c","#a65451","#ffd78d","#ac2555","#ff6080","#323793","#64abff","#d5edff"];

function pinwheels(c:Ctx,b:Breeze,moon:boolean,reduced:boolean,left:number,right:number){
  const ink=moon?night:day;
  for(const {x,y,angle} of b.rotors){
    if(x<left-15||x>right+15)continue;
    for(let k=0;k<4;k++){
      const theta=(reduced?.3:angle)+k*PI/2;
      const u=cos(theta),v=sin(theta);
      for(let i=2;i<=12;i++){
        const width=round(i*.53),offset=round(i*.17);
        for(let j=0;j<=width;j++){
          const shade=i===12||j===0?0:j===width?7:3+2*(k%2)+Number(j>width*.42);
          box(c,x+i*u-(j-offset)*v,y+i*v+(j-offset)*u,2,2,ink[shade]);
        }
      }
    }
    oval(c,x,y,3,3,ink[0]);oval(c,x,y,2,2,ink[2]);box(c,x-1,y-1,2,1,ink[7]);
  }
}

const silks=[
  ["#292760","#3548a6","#3675d9","#539cff","#98ebff"],
  ["#5c2445","#a42655","#d83257","#ff575f","#ffa075"],
  ["#191946","#243c85","#2e60b2","#448fd2","#8ccdf7"],
  ["#411d50","#84265a","#b83761","#e75a6c","#ff977e"],
];
const crest=["1...1...1","11.111.11","111111111",".2222222.",".1111111."];
function flags(c:Ctx,scene:Tour,t:number){
  const {x,w}=scene.camera;
  for(const pole of pennants){
    if(pole+26<x||pole>x+w)continue;
    const y=elevation(scene.route,pole)-56;
    const ink=silks[(pole===1421?1:0)+(scene.night?2:0)];
    // A travelling fold carries the embroidered crown with the cloth.
    // Amplitude falls to zero where the fabric meets the pole.
    for(let i=0;i<23;i++){
      const phase=(pole+i)*.28-t*4.7;
      const u=pole+2+i,v=y+round(i/22*(3*sin(phase)+sin(.45*phase)));
      const h=18;
      const fold=cos(phase);
      box(c,u,v,1,h,ink[0]);
      box(c,u,v+1,1,h-2,ink[fold<-.58?1:fold<.24?2:3]);
      box(c,u,v+1,1,1,ink[fold<0?3:4]);
      if(i>=4&&i<13)for(let j=0;j<crest.length;j++){
        const stitch=crest[j][i-4];
        if(stitch!==".")box(c,u,v+4+j,1,1,stitch==="2"?"#df8637":fold<0?"#ffca59":"#fff397");
      }
    }
  }
}

function hill(c:Ctx,a:Images,scene:Tour,t:number) {
  const {x,w}=scene.camera;
  for(let j=0;j<5;j++) {
    const u=round((3940+j*17-19*t)%1960)-32;
    const v=round(110+(j%3)*8+5*sin(j+t*.9));
    for(let i=-4;i<=4;i++)box(c,u+i,v-round(sin(t*5+j)*abs(i)*.62),1,1,"#5375ae");
  }
  c.drawImage(a.hill,0,-154);
  if(x<1264&&x+w>=reelX-1)flyKite(c,a.kite,t,scene.night);
  if(x<766&&x+w>604)sails(c,685,107,1.89,t+.87,scene.night);
  flags(c,scene,t);
  for(let j=0;j<125;j++){
    const dx=(j*123.8+t*20)%1900-10;
    if(dx<x-5||dx>x+w+5)continue;
    const dy=(j*61.2+3*cos(t*1.7+j)+700)%523-90;
    if(scene.night&&overMoon(scene,dx,dy))continue;
    if(dx>sluice.wall&&dy>sluice.rim)continue;
    box(c,dx,dy,2,1,j%3?"#fff8c0":"#ffae91");
  }
}

export function landscape(c:Ctx,a:Images,scene:Tour,t:number) {
  switch(scene.route.id){
    case "grove":return grove(c,a,scene,t);
    case "drain":return drainLandscape(c,a,scene,t);
    case "void":return voidLandscape(c,a,scene,t);
    case "hill":
      hill(c,a,scene,t);
      pinwheels(c,scene.breeze,scene.night,scene.reduced,scene.camera.x,scene.camera.x+scene.camera.w);
  }
}
