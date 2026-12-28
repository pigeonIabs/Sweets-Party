import { box, oval, sparkle, stamp, type Ctx, type Images } from "./sprites";
import { sluice } from "./routes";
import { stream } from "./runoff";
import { clamp, ease, type Tour } from "./tour";

const {sin,cos,PI,round,max,min,sqrt,abs,floor}=Math;
const {x,y}=sluice;
const iron=["#0e1229","#222644","#384866","#607d91","#96bcc3"];
const bronze=["#311731","#7f3b35","#c37038","#eeaa50","#ffe494"];

// Draw the ironwork in a single piece. The arch masks the bars, cross
// rails and end caps together as they recede into the stone.
function grille(c:Ctx,rise:number){
  const bottom=y-1-rise;
  const ribs=[0,3,2,1,0],rails=[0,4,2,2,1,0];
  for(let u=-24;u<=24;u+=8){
    for(let j=-2;j<=2;j++){
      const top=y-36-floor(sqrt(29**2-(u+j)**2));
      if(top>=bottom)continue;
      box(c,x+u+j,top,1,bottom-top,iron[ribs[j+2]]);
      box(c,x+u+j,bottom-1,1,1,iron[0]);
    }
  }
  for(const distance of [33,9]){
    for(let j=0;j<rails.length;j++){
      const v=bottom-distance+j,dy=max(0,y-36-v);
      if(dy>29)continue;
      const r=min(28,floor(sqrt(29**2-dy*dy)));
      box(c,x-r,v,r*2+1,1,iron[rails[j]]);
    }
  }
}

const shackle=[
  "....00000....",
  "..004444300..",
  ".04444443330.",
  ".04400000330.",
  "0440.....0330",
  "0440.....0330",
  "0440.....0330",
  "0440.....0330",
];
function padlock(c:Ctx,release:number,knock:number){
  if(release===1)return;
  const u=x+round(knock*2*sin(knock*24)),v=y-32-round(sin(PI*release)*5);
  const open=round(ease(release*2)*4);
  piece(c,u-6,v-15-open,bronze,shackle);
  box(c,u-6,v-8-open,4,6+open,bronze[0]);box(c,u-5,v-8-open,2,6+open,bronze[4]);
  box(c,u+3,v-8-open,4,4,bronze[0]);box(c,u+4,v-8-open,2,3,bronze[3]);
  box(c,u-8,v-6,17,15,bronze[0]);box(c,u-9,v-5,19,13,bronze[0]);
  box(c,u-8,v-4,17,11,bronze[2]);box(c,u-7,v-5,15,13,bronze[1]);
  box(c,u-7,v-4,15,10,bronze[3]);box(c,u-7,v-5,15,2,bronze[4]);
  box(c,u-7,v-4,1,8,bronze[4]);
  oval(c,u,v,2,2,bronze[0]);box(c,u-1,v+1,3,4,bronze[0]);
  if(release>.66)oval(c,u,v,8,6,"#fffada90");
}

// Colours 0–9 match the cast atlas. The night variant uses its moonlight
// tint too, including the parts of the pose that aren't on the sheet.
const sun=["#000000","#9c3110","#d64a10","#e76308","#ff7b00","#ff9c29","#e79c73","#f7ce84","#de7363","#f7e7bd"];
const moon=["#080712","#953421","#ca4a21","#d9611a","#ef7612","#ef9437","#d9947a","#e7c18a","#d16f6c","#e7d8bd"];
function piece(c:Ctx,u:number,v:number,ink:string[],rows:string[]){
  for(const [j,row] of rows.entries())for(let i=0;i<row.length;){
    const start=i++;
    while(row[i]===row[start])i++;
    if(row[start]!==".")box(c,u+start,v+j,i-start,1,ink[+row[start]]);
  }
}

const boot=[
  "...0000..",
  "..087880.",
  ".08677780",
  "086777780",
  "086677680",
  ".0888880.",
  "..00000..",
];
// Replace the raised arms of the ready pose with a continuous round
// silhouette. Below this patch the original eyes, cheeks and body show.
const hood=[
  "........000000........",
  ".....000455555000.....",
  "....03455555555530....",
  "...0345555555555430...",
  "..034555555555554430..",
  "..044555555467776410..",
  ".0345555548779999760..",
  ".03455555467389938680.",
];
const grip=[
  "...0000....",
  "..047540...",
  ".045555400.",
  ".0455544431",
  ".0344444433",
  ".0343333311",
  "..0131100..",
  "...000.....",
];

const silver=["#201936","#384065","#657ca6","#82bbdb","#baeeff","#fffdec","#933552","#de7333","#ffbd42","#fff28b"];
const starlit=["#100f29","#30325c","#555d92","#759acf","#acd9fb","#ebfaff","#7b2a4c","#c05440","#ffa344","#ffe389"];
const finial=[
  ".....0.....",
  "....050....",
  "....050....",
  "...05530...",
  "...05420...",
  "..0544310..",
  "..0543210..",
  ".054532110.",
  ".045533210.",
  "05444333210",
  "04334443210",
  ".032343210.",
  "..0213210..",
  "...01210...",
  "..0000000..",
  ".098999870.",
  "..0789870..",
  "...06760...",
];
function standard(c:Ctx,ink:string[],base:number,hand:number,t:number,side:number){
  const u=-13,tip=base-55,metal=ink===moon?starlit:silver;
  box(c,u-1,tip+14,3,base-tip-14,"#210f23");
  box(c,u,tip+16,1,base-tip-17,"#bc6337");
  box(c,u,tip+22,1,10,"#f5b25d");
  box(c,u-1,base-3,3,2,metal[1]);box(c,u,base-3,1,2,metal[3]);
  for(let i=1;i<=12;i++){
    const fold=i*.38-t*3;
    const v=tip+16+round((sin(fold)*1.7+1)*i/12);
    const h=11-round(i*.75);
    box(c,u+i,v,1,h,"#491839");
    box(c,u+i,v+1,1,h-2,cos(fold)<-.28?"#b41c42":"#f1374d");
    if(h>=3)box(c,u+i,v+1,1,1,cos(fold)<0?"#ea4350":"#ff9368");
    if(i===3)box(c,u+i,v+2,1,h-4,metal[8]);
    if(i===6||i===7)box(c,u+i,v+2,1,2,metal[9]);
  }
  // Keep the reflected light on the same side for the mirrored guard.
  c.save();c.translate(u,tip);c.scale(-side,1);
  piece(c,-5,0,metal,finial);
  c.restore();
  // Close the paw across the shaft on the near side of the body.
  piece(c,u-5,hand-4,ink,grip);
}

function sentry(c:Ctx,a:Images,side:number,age:number,t:number,rise:number,scene:Tour){
  const start=sluice.salute+(side===1 ? .055 : 0);
  const step=ease((age-start)/.42),back=ease((age-sluice.open+.32)/.54);
  const reach=ease((age-start-.23)/.26)*(1-ease((age-sluice.lift-.29)/.15));
  const walking=(step>0&&step<1)||(back>0&&back<1);
  const phase=(step+3*back)%1;
  const stride=sin(2*PI*phase)*(back>0?-1:1);
  const strideWidth=(step<1?6:16/3)*min(phase,1-phase);
  const brace=ease((age-start-.36)/.16)*(1-ease((age-sluice.lift+.02)/.22));
  const spring=scene.reduced?0:sin(PI*clamp((age-sluice.lift-.08)/.42));
  const knock=scene.reduced?0:sin(PI*scene.gateKnock/.62);
  const ink=scene.night?moon:sun;
  const foot=-1-round(5*spring+2*knock);
  const idle=!scene.reduced&&!walking&&!reach&&abs(knock)<.001&&abs(spring)<.001;
  const breath=idle&&sin(2.18*t+side*1.7)>.53?1:0;
  const body=foot+round(brace)+breath-(walking?round(abs(stride)):0);
  c.save();c.translate(x+side*round(44-6*step+16*back),y);c.scale(-side,1);
  oval(c,0,-1,12,2,"#0a0b2577");
  for(const d of [-1,1]){
    const lift=walking?round(max(0,d*stride)*3):0;
    piece(c,d*round(5+strideWidth)-4,foot-6-lift,ink,boot);
  }
  // Outside hand keeps the pole, inside hand takes the low rail. The
  // first shove starts the lift, then both guards let go and step aside.
  const shoulder=body-8;
  const swing=idle?sin(2.8*t+side*1.4):0;
  const handX=round(10+3*reach+swing),handY=round(shoulder*(1-reach)-(8+min(15,rise))*reach+(idle?1.5:0));
  for(let j=0;j<2;j++){
    const r=3-j;
    for(let k=0;k<=6;k++){
      const p=k/6;
      oval(c,handX-(handX-8)*(1-p)**2,shoulder+(handY-shoulder)*p,r,r,ink[j*3]);
    }
  }
  oval(c,handX,handY,2,2,ink[4]);
  box(c,handX-1,handY-1,3,1,ink[5]);

  c.save();c.translate(0,body);
  box(c,-4,-4,9,1,ink[1]);box(c,-2,-3,5,1,ink[0]);
  piece(c,-11,-23,ink,hood);
  stamp(c,a.cast,"deeFace",0,0);
  c.restore();
  if(idle&&(t+side*.47)%4.73>4.6){
    for(const eye of [1,5]){
      box(c,eye,body-16,2,7,ink[7]);
      box(c,eye-1,body-12,3,1,ink[0]);
    }
  }
  standard(c,ink,walking?body-1:foot,body-9,t+side,side);
  c.restore();
}

export function gatehouse(c:Ctx,a:Images,scene:Tour,t:number){
  const age=scene.event?.kind==="boss"?scene.event.age:scene.record.boss?sluice.end:0;
  const knock=scene.reduced?0:scene.gateKnock/.62;
  const release=ease((age-sluice.unlock)/.28);
  const rise=round(64*ease((age-sluice.lift)/(sluice.open-sluice.lift)));
  grille(c,rise);
  stream(c,t,scene.night);
  padlock(c,release,knock);
  if(age>sluice.unlock&&age<sluice.lift+.29&&!scene.reduced){
    const p=(age-sluice.unlock)/.58;
    for(let i=0;i<6;i++){
      const angle=i*PI/3;
      sparkle(c,x+cos(angle)*24*p,y-33+sin(angle)*21*p-6*p,3*sin(p*PI),"#ffedab");
    }
  }
  for(const d of [-1,1])sentry(c,a,d,age,t,rise,scene);
}
