import { gatehouse } from "./sluice";
import { runoff, sluice } from "./routes";
import { paintSoul, FRAME } from "../soulPainter";
import { box, oval, arrow, sparkle, stamp, type Ctx, type Images } from "./sprites";
import { backRoot, bark, paintBackRoot, woodTone } from "./rootSwat";
import { type Tour, ease, clamp } from "./tour";
const {sin, cos, round, PI, max, min}=Math;

// Grow from the buried ends. Each new row follows the curve above its
// own base, so the roots hold their footing as the tips emerge.
const barrier=[
  [1511,46,12,-8,1,8], [1534,25,14,-16,3,3], [1569,51,15,-12,4,-7],
  backRoot, [1586,40,10,-17,6,0], [1502,28,12,13,0,0],
  [1522,35,12,3,2,7], [1550,15,14,-14,3,2], [1558,31,12,22,4,3],
  [1583,29,14,11,5,-6]
] as const;
function roots(c:Ctx,y:number,scene:Tour){
  const {rootGrowth:growth,reveal:retreat,rootSwat}=scene;
  for(const root of barrier){
    const [x,h,w,dx,k,bend]=root;
    const grow=clamp((growth-.062*k)/.628);
    const retract=clamp((retreat-.037*(6-k))/.778);
    const q=ease(grow)*(1-ease(retract));
    const size=round(h*q);
    const base=round(w*min(1,q*2));
    if(!size&&!(root===backRoot&&rootSwat))continue;
    oval(c,x,y+1,base+2,1,"#45203799");
    if(root===backRoot){
      paintBackRoot(c,y+1,q,rootSwat);
    }else{
      for(let j=0;j<size;j++){
        const v=j/max(1,size-1);
        const center=x+round(q*(dx*v+bend*sin(PI*v)));
        if(j===size-1){box(c,center,y+1-j,1,1,bark[0]);continue;}
        const r=round(base*(1-v)*(1-.22*sin(v*PI)));
        box(c,center-r-1,y+1-j,2*r+3,1,bark[0]);
        for(let i=-r;i<=r;i++){
          const side=i/(r+1)+.1*sin(j*.17+k)+.07*cos(j*.4);
          const col=woodTone(side);
          box(c,center+i,y+1-j,1,1,bark[max(1,col-Number(j<4))]);
        }
      }
    }
    const phase=retract>0?retract:grow;
    if(!scene.reduced&&phase>0&&phase<1)for(const d of [-1,1]){
      const u=x+d*round(3+phase*(9+k));
      const v=y-round((57+4*k)*phase*(1-phase));
      oval(c,u,v,round(2*(1-phase)),1,bark[2]);
      box(c,u-1,v-1,2,1,bark[5]);
    }
  }
}

// The trunk sits in the clearing behind the grass, separate from the
// barrier that breaks through the playable path twenty pixels closer.
export function whispy(c:Ctx,a:Images,scene:Tour){
  const x=1546,y=202;
  const age=scene.event?.kind==="boss"?scene.event.age:-1;
  const done=scene.reveal>=.9;
  c.drawImage(a.trunk,x-74,y-100,148,103);
  c.drawImage(a.crown,x-240,-211);
  if(done){
    stamp(c,a.cast,"relieved",x,y-49,1,.64);
    // Keep the one-pixel curve connected at the smaller viewing scale.
    for(let i=-6;i<=6;i++){
      box(c,x-3+i,y-35-round(i*i/15),1,1,"#67253a");
    }
    box(c,x-12,y-39,2,1,"#dc7864");box(c,x+5,y-39,2,1,"#dc7864");
  }else if(age>=0){
    const face=age<.12?2:age<.21?1:scene.reveal<.14?0:4;
    stamp(c,a.cast,"face"+face,x,y-48,1,.64);
  }
}
let drawing:Ctx|undefined;
function magolor(c:Ctx,a:Images,scene:Tour,t:number){
  if(!drawing) {
    const canvas=document.createElement("canvas");
    [canvas.width,canvas.height]=FRAME;
    drawing=canvas.getContext("2d")!;
    drawing.imageSmoothingEnabled=false;
  }
  const age=scene.event!.age;
  const compact=max(clamp((330-scene.camera.w)/86),clamp((201-scene.camera.h)/34)*.75);
  const x=round(510-26*compact),y=147+round(8*compact);
  const w=round(70-20*compact),h=round(w*.75);
  c.save();
  c.globalAlpha=ease((age-.38)/.26)*(1-ease((age-1.53)/.47));
  paintSoul(drawing,a.soul,scene.reduced?"idle":"win",t,max(0,age-.83),false,true,!scene.reduced);
  c.drawImage(drawing.canvas,x-w,y-h,w*2,h*2);
  c.restore();
}
export function guardians(c:Ctx,a:Images,scene:Tour,t:number){
  const {x,w}=scene.camera;
  const {id}=scene.route;
  if(id==="grove"&&x+w>1480){
    if(scene.reveal<1)roots(c,220,scene);
    else arrow(c,1571,204+round(sin(t*4)),"right");
  }
  if(id==="hill"){
    if(x+w>sluice.x-80&&x<runoff.outlet+18&&scene.camera.y+scene.camera.h>sluice.y-84)gatehouse(c,a,scene,t);
    if(scene.record.boss&&!scene.event&&scene.actor.y<=sluice.rim+30)
      arrow(c,sluice.drop+19,sluice.rim+6+round(2*sin(t*4)),"down");
  }
  if(id==="void"&&scene.event?.kind==="boss"&&scene.event.age>.38)magolor(c,a,scene,t);
}

// Light runs through the seam from the keyhole out to both edges.
function seal(c:Ctx,unlock:number,reduced:boolean){
  oval(c,0,1,35,42,"#070f1c");
  oval(c,0,-1,34,41,"#476062");
  oval(c,0,0,34,41,"#233542");
  oval(c,0,1,31,39,"#0b1423");
  oval(c,0,0,29,36,"#152233");
  oval(c,0,-3,28,33,"#20313d");
  oval(c,-2,-10,25,25,"#293e47");
  oval(c,0,-12,24,22,"#243841");
  const cut="#101e29",rim="#3a5052";
  for(const [x,y,w] of [[-13,-27,7],[-8,-28,3],[15,-15,5],[-18,20,8],[-20,19,4],[8,23,6]])
    box(c,x,y,w,1,rim);
  for(const crack of [
    [[11,-32],[11,-28],[13,-26],[13,-22],[18,-17],[17,-15],[17,-12]],
    [[-21,-22],[-18,-19],[-18,-16],[-16,-14],[-16,-8]],
    [[-9,33],[-9,30],[-12,27],[-12,23],[-15,20]],
    [[23,16],[21,14],[21,11],[18,8],[18,4]],
  ]){
    for(let i=1;i<crack.length;i++){
      const [x,y]=crack[i-1], [u,v]=crack[i];
      const n=max(Math.abs(u-x),Math.abs(v-y));
      for(let j=0;j<n;j++){
        const a=x+(u-x)*j/n,b=y+(v-y)*j/n;
        box(c,a-1,b,1,1,rim);box(c,a,b,1,1,cut);
      }
    }
  }
  for(let i=-28;i<=28;i++){
    const v=round(8*cos(i*.059)-3);
    const n=Math.abs(i);
    box(c,i,v-3,1,2,"#182731");
    box(c,i,v-1,1,3,"#070e19");
    box(c,i,v+2,1,1,rim);
    if(n===15||n===21)for(let j=0;j<5;j++)box(c,i+Math.sign(i)*j*.5,v+1+j,2,1,"#0b1621");
    if(!reduced&&n<(unlock-.23)*38){
      box(c,i,v-1,1,3,"#347577");
      box(c,i,v,1,1,n>(unlock-.23)*38-3?"#fff9b9":"#89f8e9");
    }
  }
  c.save();
  c.globalAlpha*=1-ease((unlock-.54)/.46);
  const lift=reduced?0:round(6*ease(unlock*2));
  if(!reduced)c.translate(0,round(13*ease((unlock-.52)/.48)));
  c.save();
  c.translate(0,-lift);
  oval(c,0,-5,7,9,"#100f1a");oval(c,0,-5,5,7,"#e9b567");oval(c,0,-5,3,5,"#131c29");
  if(lift){
    box(c,-4,-5,12,11,"#20313d");
    box(c,-7,-6,4,lift+2,"#e9b567");
    box(c,4,-6,3,2,"#ffdf8a");
  }
  c.restore();
  box(c,-10,-5,21,16,"#110f20");box(c,-8,-4,17,13,"#b86737");box(c,-8,-4,17,10,"#edaf55");
  box(c,-7,-4,15,2,"#ffdf8a");oval(c,0,1,2,2,"#352034");box(c,-1,1,3,5,"#352034");
  c.restore();
}

// Both mouths share the same silhouette and palette.
export function portal(c:Ctx,x:number,y:number,t:number,small=false,opening=1,unlock=0,reduced=false) {
  c.save();c.translate(x,y);
  const size=small?.62:1;
  const rx=round(32*size),ry=round(40*size);
  if(opening<1){
    c.globalAlpha=1-ease((opening-.72)/.28);
    seal(c,unlock,reduced);
    c.globalAlpha=1;
  }
  if(opening>0){
    const w=rx*(.87+.13*opening),h=ry*opening;
    // Widen along the curved cut first, then round out into the full portal.
    const bend=1-ease(opening/.3);
    const seam=(u:number)=>round(bend*(8*cos(u*.059)-3));
    if(bend>0)c.translate(0,round(3*bend));
    for(let j=1;j<=4;j++)oval(c,0,0,w+j*2,h+j*2,"#47efd810");
    if(bend>0){
      c.translate(0,-round(3*bend));
      for(let u=-Math.floor(w);u<=w;u++){
        const v=round(h*Math.sqrt(1-(u/w)**2));
        box(c,u,seam(u)-v,1,v*2+1,"#030711");
      }
    }else{
      oval(c,0,0,w+1,h+1,"#154252");
      oval(c,0,0,max(0,w-1),max(0,h-1),"#030711");
    }
    for(let k=1;k>=0;k--)for(let i=0;i<254;i++){
      const a=i*PI/127,v=sin(3*a+t*.9)+.58*cos(5*a-t*1.6);
      const u=round((w+v)*cos(a)),b=round((h+v)*sin(a))+seam(u);
      if(k)box(c,u-1,b-1,3,3,v>.42?"#51c6b6":"#237589");
      else box(c,u,b,1,1,v>.42?"#fffac9":"#80e6e9");
    }
    for(let i=0;i<Math.floor(19*opening);i++){
      const r=.17+((i*.487+t*.074)%.77),a=2.4*i+r*4-t*.48;
      const u=w*r*cos(a),v=h*r*sin(a)+seam(u);
      if(i%6===1)sparkle(c,u,v,1.2+.7*sin(t*2+i),"#d7fff3");
      else box(c,u,v,1,1,i%2?"#8cb5de":"#6abbb5");
    }
  }
  if(!reduced&&unlock>0&&opening<1){
    const f=.35*unlock+.65*opening;
    for(let i=0;i<12;i++){
      const a=i*PI/6+f*.86;
      const r=(i%2?36:43)*f;
      sparkle(c,r*cos(a),r*sin(a)*1.16,sin(f*PI)*(i%2?2:3),i%2?"#ffd486":"#97ffef");
    }
  }
  c.restore();
}
