import { BOARD_ASSETS, DECK_ART, characterTokenArt, tokenArt, playerBoardArtForSeat, recipeArt } from "../game/assets"
import { playerTargetBox, targetBox } from "../game/boardCalibration"
import { previewDeal } from "../game/previewDeal"
import { diameter, playTable, tableCenter, tablePlane } from "./projection"
import { sweetStack, tableDeal } from "./tableDeal"
import layout from "./layout.json"
import { buildPuzzle, cuts, mural, pieceMotion, trayMatrix } from "./jigsaw"

const vertex=`#version 300 es
precision highp float;
layout(location=0) in vec3 position;
layout(location=1) in vec2 tex;
layout(location=2) in vec3 stock;
uniform mat4 projection, tray;
uniform vec4 placements[${cuts.length}];
flat out int puzzle;
uniform vec4 table, board[3];
uniform vec3 fade;
out vec2 uv;
out vec3 paint;
out vec2 local;
void main(){
  int k=int(stock.x);
  vec2 p=position.xy;
  puzzle=k<0 ? 2 : k>=4 ? 1 : 0;
  uv=tex;
  if(puzzle==2){
    gl_Position=projection*tray*vec4(position,1.);
    paint=vec3(0.);
    local=p/1960.;
    return;
  }
  if(puzzle==1){
    vec4 move=placements[k-4];
    float a=move.z;
    p=move.xy+mat2(cos(a),sin(a),-sin(a),cos(a))*p;
    float z=position.z;
    float lift=max(move.w,0.);
    z+=min(0.,move.w);
    if(stock.y<0.) p+=vec2(-2.8,5.1)*(1.+lift*.113);
    else z+=lift*(1.+position.y*.0023);
    gl_Position=projection*tray*vec4(p,z,1.);
    paint=vec3(stock.yz,stock.y<0.?min(.51,lift*.008):0.);
    local=p/1960.;
    return;
  }
  float z=position.z;
  if(k<3){
    vec4 move=board[k];
    float a=move.w;
    p=move.xy+mat2(cos(a),sin(a),-sin(a),cos(a))*p*move.z;
    // The three boards cross on separate arcs as the place settings spread.
    float height=vec3(.081,.113,.072)[k]*fade.z;
    if(stock.y<0. && z<.002) p+=vec2(-.112,.154)*height;
    else z+=height;
  }
  local=p;
  paint=vec3(stock.yz,k<3?fade.x:fade.y);
  gl_Position=projection*vec4(table.xyz+vec3(p.x*table.w,-p.y*table.w,z),1.);
}`
const fragment=`#version 300 es
precision highp float;
uniform sampler2D printArt, mural, sockets;
flat in int puzzle;
uniform float night;
in vec2 uv;
in vec2 local;
in vec3 paint;
out vec4 result;
void main(){
  if(puzzle==2){
    vec2 seam=texture(sockets,uv).rg;
    vec3 groove=mix(vec3(.447,.196,.155),vec3(.174,.091,.264),night);
    vec3 edge=mix(vec3(1.,.835,.562),vec3(.813,.861,1.),night);
    vec3 honey=mix(vec3(1.,.807,.549),vec3(.592,.353,.462),night);
    float lip=min(uv.x*1.92,uv.y);
    honey*=.68+.32*smoothstep(-.002,.019,lip);
    honey+=vec3(.086,.128,.103)*(1.-smoothstep(.0,.006,min(1.-uv.x,1.-uv.y)));
    honey-=vec3(.032,.065,.043)*uv.y;
    vec3 recessed=mix(honey,edge,seam.g*.713);
    result=vec4(mix(recessed,groove,seam.r*.832),1.);
    return;
  }
  if(paint.z>=.999) discard;
  float alpha=1.-paint.z;
  vec3 color;
  if(paint.x<0.) {
    alpha*=-paint.x;
    color=mix(vec3(.21,.069,.04),vec3(.092,.038,.108),night);
  }else if(puzzle==1 && paint.x<.99) {
    color=mix(vec3(.62,.346,.181),vec3(1.,.955,.754),smoothstep(.61,.85,paint.y))*(.31+paint.x*.92);
  }else if(paint.x<.99) {
    float deck=step(.01,paint.y);
    float band=paint.y*6.;
    float blur=clamp(fwidth(band)*.61,.018,.487);
    float line=smoothstep(.274-blur,.274+blur,abs(fract(band)-.5));
    float leaf=.98-.234*mix(line,.5,smoothstep(.13,.48,blur));
    color=mix(vec3(.587,.278,.162),vec3(1.,.909,.739)*leaf,deck)*paint.x;
  }else{
    vec4 pixel=puzzle==1 ? texture(mural,uv) : texture(printArt,uv);
    color=mix(vec3(1.,.96,.866),pixel.rgb,pixel.a);
  }
  float side=clamp(local.x+.5,0.,1.);
  vec3 shade=mix(vec3(1.,.775,.719),vec3(.836,.846,1.022),side);
  color*=mix(vec3(1.014,1.,.977),shade,night);
  result=vec4(color,alpha);
}`

const layoutAtRest=[
  [.0,-.015,.36,0],[-.3115,-.002,.205,81*Math.PI/180],[.3115,-.002,.205,-81*Math.PI/180],
]

// A single mipmapped print sheet for the 3D pieces. Every surface uses the
// source files and calibration already used at the live table.
async function stock(arrangement:number[][]){
  const {market,recipes}=previewDeal()
  const art=[BOARD_ASSETS.mainFront,playerBoardArtForSeat(0),playerBoardArtForSeat(1),
    DECK_ART.sweetBack,DECK_ART.guestBack,characterTokenArt("kirby"),characterTokenArt("bandana"),
    ...recipes.map(recipeArt), ...market.map(tokenArt)]
  const images=await Promise.all(art.map(async src=>{
    const im=new Image()
    im.src=src
    await im.decode()
    return im
  }))
  const sheet=document.createElement("canvas")
  const size=sheet.width=sheet.height=1536
  const context=sheet.getContext("2d")!
  context.imageSmoothingQuality="high"
  const ratio=images.map(im=>im.height/im.width)
  const data:number[]=[]
  function piece(i:number,group:number,x:number,y:number,w:number,z:number,h:number,rotation=0){
    const [tx,ty,cell]=i===0 ? [0,0,768] : i<3 ? [512*(i-1),768,512]
      : i<7 ? [768+256*(i%2),256*Math.floor((i-3)/2),256]
      : i<11 ? [1280,256*(i-7),256] : [160*(i-11),1328,160]
    context.drawImage(images[i],tx+8,ty+8,cell-16,cell-16)
    const disc=i===5 || i===6 || i>=11, deck=i===3 || i===4
    const count=disc?32:16, round=disc?.5:deck?.052:i<=2?.016:.041
    const sy=ratio[i]*w
    const unit=group===3 ? diameter : diameter*arrangement[group][2]
    function corner(j:number,factor:number,level:number,tint:number,offset=0){
      const side=Math.floor(j/4)
      const angle=disc?j*Math.PI/16:(side+(j%4)/3)*Math.PI/2
      const a=Math.cos(side*Math.PI/2+Math.PI/4), b=Math.sin(side*Math.PI/2+Math.PI/4)
      const u=(.5-round)*Math.sign(a)+round*Math.cos(angle)
      const v=(.5-round)*Math.sign(b)+round*Math.sin(angle)
      const xx=u*w*factor, yy=v*sy*factor
      const s=Math.sin(rotation), c=Math.cos(rotation)
      return [x+xx*c-yy*s-offset,y+xx*s+yy*c+offset,z+level*h,
        (tx+cell/2+u*factor*(cell-16))/size,(ty+cell/2+v*factor*(cell-16))/size,
        group,tint,deck?level:0]
    }
    for(let j=0;j<count;j++){
      const k=(j+1)%count
      const face=(a:number,b:number)=>[...corner(a,1,1,1),...corner(b,1,1,1),...corner(0,0,1,1)]
      const outer=1+(deck?1.304:1.49)*h/(unit*w)
      const sx=(deck?.266:.321)*h/unit
      const shade=(a:number)=>corner(a,outer,.024,-.002,sx*1.17)
      const foot=(a:number)=>corner(a,.998,.024,deck?-.493:-.568,sx*.33)
      const edge=(a:number,u:number)=>corner(a,1,u,.758+.116*Math.sin((j+.5)*Math.PI*2/count))
      if(i<3) data.push(...foot(j),...foot(k),...corner(0,0,.024,-.55,sx))
      data.push(...shade(j),...shade(k),...foot(k),...foot(k),...foot(j),...shade(j),
        ...edge(j,0),...edge(k,0),...edge(k,1),...edge(j,0),...edge(j,1),...edge(k,1),...face(j,k))
    }
  }
  for(let i=0;i<3;i++) {
    const pose=arrangement[i]
    pose[1]=(i?.395:.305)+pose[2]*ratio[i]/2-.5
    piece(i,i,0,0,1,.0004,.015)
    for(let k=0;k<(i?2:9);k++){
      const cell=i ? playerTargetBox("recipe-"+(k+1),i-1) : targetBox("market-"+(k+1))
      const index=i?7+(i-1)*2+k:11+k
      const width=Math.min(cell.width,cell.height*ratio[i]/ratio[index])
      piece(index,i,(cell.x+cell.width/2)/100-.5,((cell.y+cell.height/2)/100-.5)*ratio[i],
        width/100,.0156,i?.0031:.0086)
    }
  }
  piece(3,3,sweetStack[0],sweetStack[1],sweetStack[2],.0004,.052,sweetStack[3])
  piece(4,3,.088,-.304,.098,.0004,.04,.127)
  piece(5,3,-.137,.238,.086,.0004,.013,-.175)
  piece(6,3,.123,.228,.086,.0004,.013,.227)
  await mural.decode()
  const printedCount=data.length/8
  const {picture,guide}=buildPuzzle(data)
  return {sheet,picture,guide,printedCount,vertices:new Float32Array(data)}
}


export function setting(gl:WebGL2RenderingContext,program:(v:string,f:string)=>WebGLProgram){
  const paper=program(vertex,fragment)
  const uniform=(name:string)=>gl.getUniformLocation(paper,name)
  const projection=uniform("projection"), night=uniform("night")
  const fade=uniform("fade"), moves=uniform("board[0]")
  const vao=gl.createVertexArray(), buffer=gl.createBuffer(), texture=gl.createTexture()
  const print=gl.createTexture(), guideMap=gl.createTexture(),placement=uniform("placements[0]")
  const pieces=pieceMotion()
  let count=0,tableCount=0,disposed=false
  gl.useProgram(paper)
  gl.uniform1i(uniform("printArt"),3)
  gl.uniform1i(uniform("mural"),4)
  gl.uniform1i(uniform("sockets"),5)
  gl.uniformMatrix4fv(uniform("tray"),false,trayMatrix())
  gl.uniform4f(uniform("table"),layout.table[0],layout.table[1],layout.table[2],diameter)
  const arrangement=layoutAtRest.map(v=>[...v])
  const ready=stock(arrangement).then(({sheet,picture,guide,printedCount,vertices})=>{
    if(disposed) return
    const ext=gl.getExtension("EXT_texture_filter_anisotropic")
    for(const [unit,id,art] of [[gl.TEXTURE3,texture,sheet],[gl.TEXTURE4,print,picture],[gl.TEXTURE5,guideMap,guide]] as const){
      gl.activeTexture(unit)
      gl.bindTexture(gl.TEXTURE_2D,id)
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,art)
      gl.generateMipmap(gl.TEXTURE_2D)
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR)
      if(ext) gl.texParameterf(gl.TEXTURE_2D,ext.TEXTURE_MAX_ANISOTROPY_EXT,Math.min(4,gl.getParameter(ext.MAX_TEXTURE_MAX_ANISOTROPY_EXT)))
    }
    gl.bindVertexArray(vao)
    gl.bindBuffer(gl.ARRAY_BUFFER,buffer)
    gl.bufferData(gl.ARRAY_BUFFER,vertices,gl.STATIC_DRAW)
    for(const [i,n,offset] of [[0,3,0],[1,2,12],[2,3,20]]){
      gl.enableVertexAttribArray(i)
      gl.vertexAttribPointer(i,n,gl.FLOAT,false,32,offset)
    }
    gl.bindVertexArray(null)
    count=vertices.length/8
    tableCount=printedCount
  })
  let destination=arrangement, spread=0, dealt=0, landed=0
  const posesBuf=new Float32Array(arrangement.length*4)
  return {
    ready,pieces,
    enter(root:HTMLElement,pose:ReturnType<typeof playTable>,w:number,h:number){
      return tableDeal(root.parentElement!,arrangement,pose,w,h)
    },
    fit(root:HTMLElement,w:number,h:number) {
      const table=root.parentElement!.querySelector<HTMLElement>(".cp")
      // Measure the layout before perspective, including on resize and on
      // the return trip from the jukebox. Never fit last frame's projection.
      if(table) table.style.transform="none"
      const stage=table?.getBoundingClientRect()
      const focus=stage ? stage.y+(stage.height-h)/2 : 0
      const boards=Array.from(table?.querySelectorAll(".ct .c1c, .ch, .sweets-deck") ?? [])
        .map(node=>node.getBoundingClientRect()).filter(box=>box.width)
      // Allow the widest table arrangements to set the lens. Only the
      // camera moves. The game's own measured targets remain untouched.
      let pose=playTable(w,h,0,focus)
      for(let i=0;i<3;i++){
        let bound=0
        for(const rect of boards) {
          const dx=Math.max(w/2-rect.left,rect.right-w/2)
          const y=h/2+tableCenter(pose)
          bound=Math.max(bound,Math.hypot(dx,Math.max(y-rect.top,rect.bottom-y)))
        }
        const size=diameter*pose[6]/pose[3]
        if(bound<size*.471)break
        pose=playTable(w,h,bound/.471,focus)
      }
      const size=diameter*pose[6]/pose[3]
      const opponents=Array.from(table?.querySelectorAll<HTMLElement>(".adaptive-opponent-position .ch") ?? [])
      const rightmost=opponents.sort((a,b)=>b.getBoundingClientRect().x-a.getBoundingClientRect().x)[0]
      destination=[table?.querySelector<HTMLElement>(".ct .c1c"),table?.querySelector<HTMLElement>(".cu .ch"),rightmost].map((element,i)=>{
        if(!element)return arrangement[i]
        const dest=element.getBoundingClientRect()
        if(!dest.width)return arrangement[i]
        const fan=element.closest(".adaptive-opponent-position")
        const tx=fan && getComputedStyle(fan).transform
        const matrix=tx && tx!=="none" ? new DOMMatrixReadOnly(tx) : null
        const angle=matrix ? Math.atan2(matrix.b,matrix.a) : 0
        const ratio=element.offsetHeight/(element.offsetWidth || 1)
        const width=dest.width/(Math.abs(Math.cos(angle))+ratio*Math.abs(Math.sin(angle)))
        return [(dest.x+(dest.width-w)/2)/size,(dest.y+(dest.height-h)/2-tableCenter(pose))/size,width/size,angle]
      })
      root.parentElement!.style.setProperty("--table-plane",new DOMMatrix(tablePlane(pose)).toString())
      table?.style.removeProperty("transform")
      return pose
    },
    deal(distance:number,clear:number,arrive:number) {
      spread=distance; dealt=clear; landed=arrive
    },
    draw(screen:Float32Array,dark:boolean,fireOnly:boolean){
      if(!count || landed===1) return
      const lift=Math.sin(Math.PI*spread)
      const bow=(4*spread*(1-spread))**.74
      for(let i=0;i<arrangement.length;i++){
        const home=arrangement[i], dest=destination[i], o=i*4
        let q0=home[0]+(dest[0]-home[0])*spread
        let q1=home[1]+(dest[1]-home[1])*spread
        let q2=home[2]+(dest[2]-home[2])*spread
        const q3=home[3]+(dest[3]-home[3])*spread
        if(i<2){
          q0+=(i ? .096 : -.036)*bow
          q1+=((i ? .136 : -.073)-q1)*bow
          q2*=1-(i ? .348 : .288)*bow
        }else{
          q0+=(.263-q0)*bow
          q2*=1-.159*bow
        }
        posesBuf[o]=q0; posesBuf[o+1]=q1; posesBuf[o+2]=q2; posesBuf[o+3]=q3
      }
      gl.bindVertexArray(vao)
      gl.useProgram(paper)
      gl.uniformMatrix4fv(projection,false,screen)
      gl.uniform1f(night,+dark)
      gl.uniform3f(fade,landed,dealt,lift)
      gl.uniform4fv(moves,posesBuf)
      if(!fireOnly) gl.uniform4fv(placement,pieces.moves)
      gl.enable(gl.BLEND)
      gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ONE,gl.ONE_MINUS_SRC_ALPHA)
      gl.drawArrays(gl.TRIANGLES,0,fireOnly?tableCount:count)
      gl.disable(gl.BLEND)
      gl.bindVertexArray(null)
    },
    dispose(){
      disposed=true
      gl.deleteVertexArray(vao)
      gl.deleteTexture(texture)
      gl.deleteTexture(print)
      gl.deleteTexture(guideMap)
      gl.deleteBuffer(buffer)
      gl.deleteProgram(paper)
    },
  }
}
