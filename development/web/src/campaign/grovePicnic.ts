import { pixel } from "./crownArt";

type Surface=CanvasRenderingContext2D;
const {round,sin,cos,max,floor}=Math;
const ink="#562743";

export function oval(c:Surface,x:number,y:number,rx:number,ry:number,col:string) {
  for(let i=-ry;i<=ry;i++){
    const r=round(rx*Math.sqrt(1-(i/(ry+.3))**2));
    pixel(c,x-r,y+i,col,2*r+1,1);
  }
}

export function garland(c:Surface,span:number,night:boolean) {
  const flags=["#fd5f7e","#ffce4f","#6bd2bd","#a395ff"];
  for(const side of [-1,1]){
    const start=max(87,round(span*.17)),length=span-start;
    const count=max(3,round(length/36));
    const line=(u:number)=>round(1+(side>0?47:44)*sin(u*Math.PI));
    for(let i=0;i<=length;i++)pixel(c,side*(start+i),line(i/length),night?"#472c4a":"#73402f",1,2);
    for(let i=0;i<count;i++){
      const u=(i+.5)/count,x=side*round(start+length*u),y=line(u);
      if(y<13 && count>3)continue;
      const flag=flags[(i+(side>0?1:0))%4];
      for(let j=0;j<16;j++){
        const r=8-floor(j*.5);
        pixel(c,x-r,y+j,ink,2*r+1,1);
        pixel(c,x-r+1,y+j,flag,2*r-1,1);
      }
      pixel(c,x-4,y+3,"#ffffff7a",9,1);
    }
  }
}

// The fruit and piped cream share a palette so their highlights change together.
const picnicColors=[
  { k:"#742342", d:"#b5163d", r:"#e52842", a:"#ff4b47", h:"#ff9274", w:"#fff9dc",
    s:"#ffc352", b:"#673033", g:"#295536", l:"#5aa92a", y:"#b6e83e",
    p:"#bd6461", t:"#f6ad8c", c:"#ffe0bc", f:"#fff3dc", u:"#ffffff" },
  { k:"#451d43", d:"#941543", r:"#c22352", a:"#f84259", h:"#ff896d", w:"#ffedcc",
    s:"#ffba62", b:"#46223a", g:"#16444a", l:"#25a568", y:"#86d662",
    p:"#90506e", t:"#dc8a89", c:"#ffc9ab", f:"#ffe8cf", u:"#fff9ef" }
];

function detail(c:Surface,x:number,y:number,rows:string[],colors:Record<string,string>){
  for(const [j,row] of rows.entries())for(let i=0;i<row.length;i++){
    if(row[i]!==".")pixel(c,x+i,y+j,colors[row[i]]);
  }
}

const apple=[
  ".....bb...gggg.",
  "......b.ggyylg.",
  "......bbgyllg..",
  "...kkk.bglgg...",
  "..khhakkgakkk..",
  ".khhaaadraaark.",
  "kahwwaaaaaaardk",
  "kawwhaaaaaarrdk",
  "kahaaaaaaaarrrk",
  "kahaaaaaaarrrdk",
  "kraaaaaaarrrrdk",
  "kraaaaarrrrrddk",
  ".krrrrrrrrrddk.",
  ".kdrrrrrrddddk.",
  "..kdddddddddk..",
  "...kkkkkkkkk...",
];

function basket(c:Surface,x:number,night:boolean,cloth:string[]){
  const wicker=night?["#40213e","#75334a","#ab583e","#d58148","#ffb865","#ffdb99"]:
    ["#562337","#8b3d30","#bc5d2d","#e99040","#ffbf63","#ffe69c"];
  const colors=picnicColors[+night];
  oval(c,x,132,23,5,"#48204177");
  // A hollow arch with a dark inside edge behind the fruit.
  for(let j=0;j<26;j++)for(let i=-20;i<=20;i++){
    const radius=Math.hypot(i,(25-j)*.8);
    if(radius>20.5 || radius<15)continue;
    const wrap=(round(Math.atan2(i,25-j)*18)+32)%6;
    const tone=radius>19.5||radius<16?0:radius<17?1:wrap===0?2:radius>18?4:3;
    pixel(c,x+i,88+j,wicker[tone]);
  }
  oval(c,x,112,23,6,wicker[0]);
  oval(c,x,112,21,4,wicker[1]);
  detail(c,x-20,102,apple,colors);
  detail(c,x+4,102,apple,colors);
  detail(c,x-8,104,apple,colors);

  // The front wall, bound rim and overhanging cloth cover the bottoms of
  // all three apples. Follow the same curve through the rows of wicker.
  const bow=(u:number)=>round(5*Math.sqrt(1-u*u));
  for(let j=0;j<18;j++){
    const r=22-floor(j/4);
    for(let i=-r;i<=r;i++){
      const y=111+j+bow(i/r);
      const band=(i+24+3*floor(j/3))%6;
      const tone=Math.abs(i)===r||j===17?0:j===16||band===0?1:
        (j%3===0?4:j%3===1?3:2)-Number(i>r*.6||i<-r*.85);
      pixel(c,x+i,y,wicker[tone],1,2);
    }
  }
  for(let i=-23;i<=23;i++){
    const y=110+bow(i/23);
    pixel(c,x+i,y,wicker[0],1,6);
    if(Math.abs(i)===23)continue;
    for(let j=0;j<4;j++){
      const twist=(i+j+24)%5;
      pixel(c,x+i,y+1+j,wicker[twist===0?2:5-j]);
    }
  }
  for(let i=0;i<15;i++){
    const left=x-15+i,top=109+bow((i-15)/23),length=10+round(i*.28);
    pixel(c,left,top+1,wicker[0],1,length+2);
    for(let j=0;j<length;j++){
      const color=(floor(i/4)%2)+(floor(j/4)%2);
      pixel(c,left,top+j,cloth[color]);
    }
    pixel(c,left,top+length,colors.f);
  }
}

const strawberry=[
  "...ddd...",
  "..dhaad..",
  "..dwasd..",
  ".dhwaard.",
  ".dhaaaad.",
  "dhasasard",
  "daaaaaard",
  "dasarsard",
  "draarrrrd",
  "drsrrrsdk",
  ".kdddddk.",
];
const cream=[
  "....tu..",
  "...tuup.",
  "..tuufc.",
  ".tuufctp",
  ".uucuuft",
  "tufcuffp",
  "tcfffcct",
  ".pttttp.",
];

function shortcake(c:Surface,x:number,night:boolean){
  const colors=picnicColors[+night];
  const {k:outline,d:jam,r:red,a:berry,h:blush,p:crust,t:shadow,f:creamBase,c:icing,u:white}=colors;
  const sponge=night?["#8f4352","#c4674c","#f69c51","#ffc076"]:
    ["#aa4a35","#dc7c39","#ffae52","#ffda87"];
  // Porcelain plate, with the shadow of the lower sponge inside its lip.
  oval(c,x,136,24,6,"#4b204c68");
  oval(c,x,133,24,7,outline);
  oval(c,x,132,23,7,night?"#9892be":"#8fc5dc");
  oval(c,x,131,23,6,white);
  oval(c,x,131,21,5,night?"#b5abd1":"#c1e6ee");
  oval(c,x,131,19,5,crust);

  // Bend the layers and strawberry halves around the front of the cake.
  const curve=(i:number)=>round(5*Math.sqrt(1-(i/18)**2));
  for(let i=-18;i<=18;i++){
    const y=105+curve(i);
    const edge=Math.abs(i)===18,shade=Number(i>10||i<-15);
    pixel(c,x+i,y,outline,1,25);
    if(edge)continue;
    pixel(c,x+i,y,creamBase,1,24);
    for(const offset of [5,18]){
      pixel(c,x+i,y+offset,sponge[0],1,6);
      for(let j=1;j<=4;j++){
        const crumb=(i*17+j*7+offset+340)%19;
        pixel(c,x+i,y+offset+j,sponge[(crumb<2?1:j===4?2:3)-shade]);
      }
    }
    const slice=Math.abs((i+20)%10-5);
    const start=[11,11,12,14,18,18][slice];
    if(start<18){
      pixel(c,x+i,y+start,red,1,18-start);
      pixel(c,x+i,y+start+1,slice<2?blush:berry,1,17-start);
      if(slice===0)pixel(c,x+i,y+14,icing,1,3);
      pixel(c,x+i,y+17,jam);
    }
    const drip=[5,5,4,3,3,4][(i+18)%6];
    pixel(c,x+i,y,crust,1,drip+1);
    pixel(c,x+i,y,icing,1,drip);
    pixel(c,x+i,y,white,1,drip-1);
  }
  oval(c,x,105,18,6,crust);
  oval(c,x,105,17,6,creamBase);
  oval(c,x-2,104,14,4,white);
  for(const i of [-6,5])detail(c,x+i-4,95,cream,colors);
  for(const i of [-10,9]){
    oval(c,x+i,106,5,2,shadow);
    detail(c,x+i-4,95,strawberry,colors);
  }
  for(const i of [-14,-7,7,14])detail(c,x+i-4,100+curve(i),cream,colors);
  oval(c,x,110,5,2,shadow);
  detail(c,x-4,100,strawberry,colors);
}

export function picnic(c:Surface,x:number,night:boolean) {
  const cloth=night?["#aa3d60","#df8190","#ffdfbb"]:["#df3856","#ff9096","#fff3dd"];
  oval(c,x,136,76,17,"#35214344");
  for(let j=0;j<28;j++){
    const r=round(51+j*.6);
    for(let i=-r;i<=r;i++){
      const n=(floor((i+r)*6/r)+1)%2+floor(j/5)%2;
      pixel(c,x+i,120+j,cloth[n]);
    }
    if(j===27)for(let k=-r;k<=r;k+=4)pixel(c,x+k,148,cloth[2],2,2);
  }
  basket(c,x-18,night,cloth);
  shortcake(c,x+28,night);
}

export function picnicMotion(c:Surface,x:number,scale:number,base:number,t:number,gust:number) {
  const anchor=x+round(63*scale);
  const paints=[["#934367","#f45b88","#ffabc0"],["#3e5779","#50c8c7","#9cefe6"],["#ae5430","#ffae34","#ffe679"]];
  for(const [i,[edge,fill,light]] of paints.entries()){
    const bx=round(anchor+scale*((i-1)*12+3*sin(t*1.7+i)-gust*18));
    const by=base-round((i===1?54:40)*scale+3*sin(t*2.3+i));
    const rx=round(10*scale),ry=round(13*scale);
    const tie=by+ry-1;
    for(let j=tie;j<base+5;j++){
      const u=(j-tie)/(base+5-tie);
      pixel(c,bx+(anchor-bx)*u+sin(u*Math.PI)*sin(t*2+i)*2,j,"#fef1db",1);
    }
    oval(c,bx,by,rx,ry,edge);oval(c,bx,by-1,rx-1,ry-2,fill);
    oval(c,bx-rx*.3,by-ry*.3,round(5*scale),round(6*scale),light);
    oval(c,bx-rx*.5,by-ry*.46,round(2*scale),round(3*scale),"#fff8df");
    pixel(c,bx-1,tie,edge,3,2);
  }
}
