// Raster lettering for the two glazed keys and a pair of painted notes.
// The same atlas stays on the model at home, in transit and at the mantel.
export type Song = { track:number; loop:boolean; playing:boolean }
export const firstSong:Song={track:0,loop:false,playing:false}
export const loopLabel=(loop:boolean)=>loop?"Loop on":"Loop off"

function note(ctx:CanvasRenderingContext2D,pair:boolean) {
  ctx.fillStyle="#0bcdfb"
  ctx.save()
  ctx.translate(pair ? 512 : 0,512)
  ctx.scale(4,4)
  function head(x:number,y:number){
    ctx.beginPath()
    ctx.ellipse(x,y,22,14,-.44,0,2*Math.PI)
    ctx.fill()
  }
  if(pair){
    head(29,99)
    head(89,91)
    ctx.beginPath()
    ctx.moveTo(45,98)
    ctx.lineTo(44,19)
    ctx.lineTo(108,10)
    ctx.lineTo(109,90)
    ctx.lineTo(103,90)
    ctx.lineTo(102,35)
    ctx.lineTo(51,43)
    ctx.lineTo(52,98)
    ctx.closePath()
    ctx.moveTo(51,29)
    ctx.lineTo(51,37)
    ctx.lineTo(102,29)
    ctx.lineTo(102,21)
    ctx.fill("evenodd")
  }else{
    head(47,100)
    ctx.beginPath()
    ctx.moveTo(63,99)
    ctx.lineTo(63,10)
    ctx.bezierCurveTo(87,29,119,49,85,73)
    ctx.bezierCurveTo(101,50,84,46,70,34)
    ctx.lineTo(70,99)
    ctx.fill()
  }
  ctx.restore()
}

export function songSheet(song:Song){
  const atlas=document.createElement("canvas")
  atlas.width=atlas.height=1024
  const ctx=atlas.getContext("2d")!
  const track="Track "+String(song.track+1).padStart(2,"0")
  for(const [index,title] of [track,loopLabel(song.loop)].entries()){
    ctx.save()
    ctx.translate(0,index*256)
    ctx.scale(1024/237,256/61)
    ctx.beginPath()
    ctx.rect(0,0,237,61)
    ctx.clip()
    ctx.font="650 34px Fredoka, sans-serif"
    ctx.textAlign="center"
    ctx.textBaseline="middle"
    ctx.strokeStyle="#5e2738"
    ctx.lineWidth=4.7
    ctx.strokeText(title,index ? 118 : 112,32,196)
    ctx.fillStyle="#fffbed"
    ctx.fillText(title,index ? 118 : 112,32,196)
    if(!index){
      ctx.beginPath()
      ctx.moveTo(190,27)
      ctx.lineTo(206,27)
      ctx.lineTo(198,36)
      ctx.closePath()
      ctx.lineWidth=3.5
      ctx.stroke()
      ctx.fill()
    }
    ctx.restore()
  }
  note(ctx,false)
  note(ctx,true)
  return atlas
}
