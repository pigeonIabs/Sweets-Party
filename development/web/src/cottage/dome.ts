import { setting } from "./setting"
import { loadWasmAccel } from "../lib/wasmAccel"
import plaster from "./art/paint.webp"
import grains from "./art/maple.webp"
import carton from "./art/puzzle-carton.webp"
import url from "./shell.cel?url"
import vertex from "./room.vert?raw"
import pigment from "./room.frag?raw"
import jukebox from "./jukebox.frag?raw"
import notes from "./music.vert?raw"
import noteInk from "./music.frag?raw"
import steamRise from "./steam.vert?raw"
import steamInk from "./steam.frag?raw"
import { firstSong, songSheet, type Song } from "./songSheet"
import { cabinet } from "./projection"
import valley from "./valley.frag?raw"
import ink from "./ink.frag?raw"
import quad from "./glow.vert?raw"
import glow from "./glow.frag?raw"
import layout from "./layout.json"
import colors from "./colors.json"

const alpha=layout.valleyBearing*Math.PI/180
const direction=layout.hearth[2]*Math.PI/180
// The model and spinning leaves use the very same two bearings. Convert
// the artist's positions in the opening view into fixed world coordinates.
function axle(dx=0,dy=0,dz=0){
  const [ox,oy,eye,tilt,lens]=layout.home
  const [x,y,d,scale]=layout.mill
  const angle=tilt*Math.PI/180, c=Math.cos(angle),s=Math.sin(angle)
  const f=1280*lens, depth=d*(1+dz*scale/f), k=depth/f
  const down=(y+dy*scale-360)*k
  return [ox+(x+dx*scale-640)*k,oy+depth*c-down*s,eye-depth*s-down*c].join(",")
}
const defines=Object.keys(colors).map((key,i)=>"#define "+key.toUpperCase()+" "+i).join("\n")
  +`
#define FIR_CENTER vec2(${layout.fir.join(",")})
#define GIFT_COUNT ${layout.presents.length}
const vec4 gifts[GIFT_COUNT]=vec4[](${layout.presents.map(([x,y,w,,a])=>"vec4("+[x,y,w,a].join(",")+")").join(",")});
#define MILL vec3(${axle()})
#define BRANCH vec3(${axle(...layout.branch)})
#define WHEEL_TILT vec4(${layout.wheelTilt.join(",")})
#define HOME_EYE vec3(${layout.home.slice(0,3).join(",")})
#define ACROSS vec2(${Math.cos(alpha)},${-Math.sin(alpha)})
#define HEARTH_X (${layout.hearth[0]})
#define HEARTH_Y (${layout.hearth[1]})
#define DECK_RIGHT vec2(${Math.cos(direction)},${Math.sin(direction)})
#define DECK_ORIGIN vec3(${cabinet(0,0,0).join(",")})
#define DECK_UNIT (${layout.jukebox[3]})
#define TABLE_X (${layout.table[0]})
#define TABLE_Y (${layout.table[1]})
#define COCOA_CENTER vec2(${layout.cocoa.join(",")})
#define POT_X (${layout.plant[0]})
#define POT_Y (${layout.plant[1]})
#define TABLE_R (${layout.table[3]})
#define FOOT_ANGLES vec4(${layout.feet.join(",")})
#define TABLE_Z (${layout.table[2]})
#define DOME_X (${layout.shell[0]})
#define DOME_Y (${layout.shell[1]})
#define SKIRT (${layout.shell[3]})`
const source=(file:string)=>file.replace("precision highp float;","precision highp float;\n"+defines)
const tints=new Uint8Array(Object.values(colors).flat().flatMap(c=>[0,2,4].map(i=>parseInt(c.slice(i,i+2),16))))

// The stream groups differences by component, then by index. Interleave
// the fields while decoding straight into the GPU buffer layout.
const vertexWords=11
async function unpack() {
  const response=await fetch(url)
  if(!response.ok || !response.body) throw Error("The room model could not be read")
  return new Response(response.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer()
}
async function geometry(model:Promise<ArrayBuffer|null>,upload:(points:Int16Array,indices:Uint32Array)=>void) {
  const [data, wasm] = await Promise.all([model, loadWasmAccel()])
  if(!data) throw Error("The room model could not be read")
  const header=new DataView(data)
  const size=header.getUint32(0,true)*vertexWords
  const idle=header.getUint32(4,true), scenery=header.getUint32(8,true)
  const breeze=header.getUint32(12,true), snow=header.getUint32(16,true)
  const shelf=header.getUint32(24,true)
  const lamps=new Float32Array(data,28,header.getUint32(20,true)*8)
  const bytes=new Uint8Array(data,28+lamps.byteLength)
  const length=bytes.length/2
  if(wasm) {
    const bPtr=wasm.alloc(bytes.length,1)
    const pPtr=wasm.alloc(size*2,2)
    const iPtr=wasm.alloc((length-size)*4,4)
    try {
      new Uint8Array(wasm.memory.buffer,bPtr,bytes.length).set(bytes)
      wasm.decode_cel_mesh(bPtr,length,size,pPtr,iPtr)
      // bufferData copies synchronously. Upload both views before freeing
      // the allocation or yielding to another user of the Wasm memory.
      upload(new Int16Array(wasm.memory.buffer,pPtr,size),new Uint32Array(wasm.memory.buffer,iPtr,length-size))
    } finally {
      wasm.dealloc(bPtr,bytes.length,1)
      wasm.dealloc(pPtr,size*2,2)
      wasm.dealloc(iPtr,(length-size)*4,4)
    }
  } else {
    const points=new Int16Array(size), indices=new Uint32Array(length-size)
    let i=0
    for(let col=0;col<vertexWords;col++){
      let last=0
      for(let slot=col;slot<size;slot+=vertexWords,i++){
        const k=bytes[i]|bytes[i+length]<<8
        points[slot]=last+=(k>>>1)^-(k&1)
      }
    }
    let last=0
    for(;i<length;i++){
      const k=bytes[i]|bytes[i+length]<<8
      indices[i-size]=last+=(k>>>1)^-(k&1)
    }
    upload(points,indices)
  }
  return {count:length-size,idle,scenery,breeze,snow,lamps,shelf}
}

export function interior(canvas:HTMLCanvasElement){
  const gl=canvas.getContext("webgl2",{alpha:false,depth:false,antialias:false,preserveDrawingBuffer:true})!
  if(!gl) throw Error("The 3D cottage requires WebGL 2.")
  // Start downloads before the synchronous WebGL compilation checks.
  // A context failure can abandon this load before geometry is reached.
  const mesh=unpack().catch(()=>null)
  void loadWasmAccel()
  function image(url:string){
    const art=new Image()
    art.src=url
    return art
  }
  const wood=image(grains), paintwork=image(plaster), box=image(carton)
  function shader(type:number,src:string){
    const s=gl.createShader(type)!
    gl.shaderSource(s,src)
    gl.compileShader(s)
    return s
  }
  function program(v:string,f:string){
    const program=gl.createProgram()!
    for(const s of [shader(gl.VERTEX_SHADER,v),shader(gl.FRAGMENT_SHADER,f)]){
      gl.attachShader(program,s)
      gl.deleteShader(s)
    }
    gl.linkProgram(program)
    return program
  }
  function checked(program:WebGLProgram){
    if(!gl.getProgramParameter(program,gl.LINK_STATUS)){
      for(const s of gl.getAttachedShaders(program) ?? []){
        if(!gl.getShaderParameter(s,gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s)!)
      }
      throw Error(gl.getProgramInfoLog(program)!)
    }
    return program
  }
  function texture(unit:number,filter:number){
    gl.activeTexture(unit)
    const t=gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D,t)
    const param=(k:number,v:number)=>gl.texParameteri(gl.TEXTURE_2D,k,v)
    param(gl.TEXTURE_MIN_FILTER,filter)
    param(gl.TEXTURE_MAG_FILTER,filter)
    param(gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE)
    param(gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE)
    return t
  }
  const textureLimit=gl.getParameter(gl.MAX_TEXTURE_SIZE)
  const [maxW,maxH]=gl.getParameter(gl.MAX_VIEWPORT_DIMS)
  const model=program(source(vertex),source(pigment.replace("#include valley",valley).replace("#include jukebox",jukebox)))
  const lines=program(quad,ink)
  const sparkle=program(quad,glow)
  const music=program(source(notes),noteInk)
  const steam=program(source(steamRise),steamInk)
  // Submit all independent links before waiting for any one of them.
  for(const p of [model,lines,sparkle,music,steam]) checked(p)
  const cards=setting(gl,(v,f)=>checked(program(v,f)))
  const letters=texture(gl.TEXTURE8,gl.LINEAR)
  const label=texture(gl.TEXTURE9,gl.LINEAR)
  const maple=texture(gl.TEXTURE6,gl.LINEAR), washes=texture(gl.TEXTURE7,gl.LINEAR)
  const tint=texture(gl.TEXTURE0,gl.NEAREST)
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGB,4,Object.keys(colors).length,0,gl.RGB,gl.UNSIGNED_BYTE,tints)
  const color=texture(gl.TEXTURE1,gl.LINEAR)
  const depth=texture(gl.TEXTURE2,gl.NEAREST)
  const frame=gl.createFramebuffer()
  // A tight colour and depth copy of the view through the window. It
  // includes the woodwork, so leaves and snow can pass behind the sash.
  const backdrop=gl.createFramebuffer()
  const stillColor=gl.createRenderbuffer(), stillDepth=gl.createRenderbuffer()
  let cached=false, cacheWidth=0,cacheHeight=0,usable=false
  const pointBuffer=gl.createBuffer(), indexBuffer=gl.createBuffer()
  const lampsVAO=gl.createVertexArray(), lampBuffer=gl.createBuffer()
  let lit=false,lampCount=0
  const loc=(key:string,p=model)=>gl.getUniformLocation(p,key)
  const projection=loc("projection"),viewer=loc("eye"),clock=loc("clock"),night=loc("night")
  const christmas=loc("christmas")
  const playing=loc("playing")
  const solved=loc("solved")
  const noteTime=loc("clock",music),noteView=loc("projection",music)
  const steamTime=loc("clock",steam),steamView=loc("projection",steam),steamNight=loc("night",steam)
  gl.useProgram(steam)
  gl.uniform1i(loc("depth",steam),2)
  // One seamless lattice of random vectors. Hardware interpolation gives the
  // steam a continuous velocity field without uploading new data each frame.
  const flow=gl.createTexture()
  const field=new Uint8Array(32*32*32*4)
  let seed=14
  for(let i=0;i<field.length;i++){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0
    field[i]=seed>>>24
  }
  gl.activeTexture(gl.TEXTURE10)
  gl.bindTexture(gl.TEXTURE_3D,flow)
  gl.texParameteri(gl.TEXTURE_3D,gl.TEXTURE_MIN_FILTER,gl.LINEAR)
  gl.texImage3D(gl.TEXTURE_3D,0,gl.RGBA8,32,32,32,0,gl.RGBA,gl.UNSIGNED_BYTE,field)
  gl.uniform1i(loc("flow",steam),10)
  gl.useProgram(music)
  gl.uniform1i(loc("songSheet",music),8)
  gl.uniform1i(loc("depth",music),2)
  const hearth=loc("hearth",lines)
  const outlines=loc("night",lines), resolution=loc("resolution",lines),weight=loc("weight",lines)
  const restore=loc("bulbs",lines), restoreView=loc("projection",lines)
  const lampTime=loc("clock",sparkle), lampView=loc("projection",sparkle), lampNight=loc("night",sparkle)
  gl.useProgram(sparkle)
  gl.uniform1i(loc("depth",sparkle),2)
  gl.uniform1i(loc("bulbs",sparkle),1)
  gl.useProgram(lines)
  gl.uniform1i(loc("paint",lines),1)
  gl.uniform1i(loc("depth",lines),2)
  gl.useProgram(model)
  gl.uniform1i(loc("pigments"),0)
  gl.uniform1i(loc("boxLid"),4)
  gl.uniform1i(loc("songSheet"),8)
  let width=0,height=0,amount=0,disposed=false
  let sound=firstSong
  function printKeys(){
    if(disposed)return
    gl.activeTexture(gl.TEXTURE8)
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,songSheet(sound))
    gl.generateMipmap(gl.TEXTURE_2D)
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR)
  }
  const printed=document.fonts.load("650 34px Fredoka").then(printKeys,printKeys)
  let fireCount=0,stillCount=0,windowCount=0,snowCount=0,shelfCount=0
  async function paint(name:string,unit:number,art:HTMLImageElement){
    gl.uniform1i(loc(name),unit)
    await art.decode()
    if(disposed) return
    gl.activeTexture(gl.TEXTURE0+unit)
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,art)
    gl.generateMipmap(gl.TEXTURE_2D)
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR)
    const ext=gl.getExtension("EXT_texture_filter_anisotropic")
    if(ext) gl.texParameterf(gl.TEXTURE_2D,ext.TEXTURE_MAX_ANISOTROPY_EXT,Math.min(4,gl.getParameter(ext.MAX_TEXTURE_MAX_ANISOTROPY_EXT)))
  }
  const ready=geometry(mesh,(points,indices)=>{
    if(disposed) return
    gl.bindBuffer(gl.ARRAY_BUFFER,pointBuffer)
    gl.bufferData(gl.ARRAY_BUFFER,points,gl.STATIC_DRAW)
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,indexBuffer)
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,indices,gl.STATIC_DRAW)
    for (const [i,count,offset] of [[0,3,0],[1,2,6],[2,2,10],[3,4,14],[4,4,18]]){
      gl.enableVertexAttribArray(i)
      gl.vertexAttribPointer(i,count,i>=3?gl.UNSIGNED_BYTE:gl.SHORT,i===4,vertexWords*2,offset)
    }
  }).then(({count,idle,scenery,breeze,snow,lamps,shelf})=>{
    if(disposed) return
    amount=count-snow
    fireCount=idle
    shelfCount=shelf
    stillCount=scenery
    windowCount=breeze
    snowCount=snow
    gl.bindVertexArray(lampsVAO)
    gl.bindBuffer(gl.ARRAY_BUFFER,lampBuffer)
    gl.bufferData(gl.ARRAY_BUFFER,lamps,gl.STATIC_DRAW)
    for(let i=0;i<2;i++){
      gl.enableVertexAttribArray(i)
      gl.vertexAttribPointer(i,4,gl.FLOAT,false,32,16*i)
      gl.vertexAttribDivisor(i,1)
    }
    gl.bindVertexArray(null)
    lampCount=lamps.length/8
  })
  function resize(w:number,h:number) {
    const dpr=Math.min(2,Math.max(1,window.devicePixelRatio||1))
    const scale=Math.min(dpr,Math.sqrt(5450000/(w*h)),Math.min(maxW,textureLimit)/w,Math.min(maxH,textureLimit)/h)
    const x=Math.max(1,Math.round(w*scale)),y=Math.max(1,Math.round(h*scale))
    if(width===x && height===y) return
    cached=false
    width=canvas.width=x
    height=canvas.height=y
    gl.viewport(0,0,x,y)
    gl.bindFramebuffer(gl.FRAMEBUFFER,frame)
    gl.activeTexture(gl.TEXTURE1)
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,x,y,0,gl.RGBA,gl.UNSIGNED_BYTE,null)
    gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,color,0)
    gl.activeTexture(gl.TEXTURE2)
    gl.texImage2D(gl.TEXTURE_2D,0,gl.DEPTH_COMPONENT24,x,y,0,gl.DEPTH_COMPONENT,gl.UNSIGNED_INT,null)
    gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.TEXTURE_2D,depth,0)
    gl.useProgram(lines)
    gl.uniform2f(resolution,x,y)
    gl.uniform1f(weight,Math.min(2,Math.max(1.39,scale*.948,x/1540)))
  }
  function backdropSize(w:number,h:number){
    if(w===cacheWidth && h===cacheHeight) return
    cacheWidth=w
    cacheHeight=h
    cached=false
    gl.bindFramebuffer(gl.FRAMEBUFFER,backdrop)
    gl.bindRenderbuffer(gl.RENDERBUFFER,stillColor)
    gl.renderbufferStorage(gl.RENDERBUFFER,gl.RGBA8,w,h)
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.RENDERBUFFER,stillColor)
    gl.bindRenderbuffer(gl.RENDERBUFFER,stillDepth)
    gl.renderbufferStorage(gl.RENDERBUFFER,gl.DEPTH_COMPONENT24,w,h)
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.RENDERBUFFER,stillDepth)
    gl.bindRenderbuffer(gl.RENDERBUFFER,null)
    usable=gl.checkFramebufferStatus(gl.FRAMEBUFFER)===gl.FRAMEBUFFER_COMPLETE
  }
  function drawSteam(screen:Float32Array,dark:boolean,time:number){
    gl.useProgram(steam)
    gl.uniformMatrix4fv(steamView,false,screen)
    gl.uniform1f(steamTime,time)
    gl.uniform1f(steamNight,+dark)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA)
    gl.drawArrays(gl.TRIANGLE_STRIP,0,4)
    gl.disable(gl.BLEND)
    gl.useProgram(lines)
  }
  function refreshSteam(screen:Float32Array,dark:boolean,time:number,area:number[]){
    if(!amount || disposed) return
    // Restore the inked tabletop from the stationary colour and depth buffers
    // before blending the next wisps. No room geometry needs to be resubmitted.
    gl.enable(gl.SCISSOR_TEST)
    gl.scissor(Math.floor(area[0]*width),Math.floor(area[1]*height),
               Math.ceil(area[2]*width)+1,Math.ceil(area[3]*height)+1)
    gl.useProgram(lines)
    gl.drawArrays(gl.TRIANGLES,0,3)
    drawSteam(screen,dark,time)
    gl.disable(gl.SCISSOR_TEST)
  }
  function draw(screen:Float32Array,eye:number[],dark:boolean,time:number,area?:number[],outside=false,atShelf=false){
    if(!amount || disposed) return
    let left=0,bottom=0,w=width,h=height
    if(area){
      left=Math.max(0,Math.floor(area[0]*width))
      bottom=Math.max(0,Math.floor(area[1]*height))
      w=Math.min(width,Math.ceil((area[0]+area[2])*width))-left
      h=Math.min(height,Math.ceil((area[1]+area[3])*height))-bottom
      if(w<=0 || h<=0) return
      if(outside) backdropSize(w,h)
      gl.enable(gl.SCISSOR_TEST)
      gl.scissor(left,bottom,w,h)
    }else{
      // A full frame is also drawn after resize, camera travel or a theme change.
      cached=false
      gl.disable(gl.SCISSOR_TEST)
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER,frame)
    gl.enable(gl.DEPTH_TEST)
    gl.useProgram(model)
    gl.uniformMatrix4fv(projection,false,screen)
    gl.uniform3fv(viewer,eye)
    gl.uniform1f(clock,time)
    gl.uniform1f(night,+dark)
    gl.uniform1i(playing,+sound.playing)
    if(dark) gl.clearColor(.21,.206,.64,0)
    else gl.clearColor(.349,.82,1,0)
    const buffers=gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT
    if(outside){
      if(!cached){
        gl.clear(buffers)
        gl.drawElements(gl.TRIANGLES,stillCount,gl.UNSIGNED_INT,fireCount*4)
        if(usable){
          gl.disable(gl.SCISSOR_TEST)
          gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,backdrop)
          gl.blitFramebuffer(left,bottom,left+w,bottom+h,0,0,w,h,buffers,gl.NEAREST)
          gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,frame)
          gl.enable(gl.SCISSOR_TEST)
          cached=true
        }
      }else{
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER,backdrop)
        gl.blitFramebuffer(0,0,w,h,left,bottom,left+w,bottom+h,buffers,gl.NEAREST)
      }
      gl.drawElements(gl.TRIANGLES,windowCount,gl.UNSIGNED_INT,(fireCount+stillCount)*4)
    }else if(atShelf){
      // Update only glass, keys and reflected light. Reuse the remaining
      // colour and depth from the last full frame, even in portrait.
      gl.depthFunc(gl.LEQUAL)
      gl.drawElements(gl.TRIANGLES,shelfCount,gl.UNSIGNED_INT,0)
      gl.depthFunc(gl.LESS)
    }else{
      gl.clear(buffers)
      gl.drawElements(gl.TRIANGLES,area ? fireCount : amount,gl.UNSIGNED_INT,0)
    }
    if(lit && !atShelf && (!area || outside)){
      // Snow uses the opaque scene for occlusion but leaves its ink and
      // depth intact. Blend fractional coverage instead of discarding pixels.
      gl.depthMask(false)
      gl.enable(gl.BLEND)
      gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ZERO,gl.ONE)
      gl.drawElements(gl.TRIANGLES,snowCount,gl.UNSIGNED_INT,amount*4)
      gl.disable(gl.BLEND)
      gl.depthMask(true)
    }
    if(!outside && !atShelf)cards.draw(screen,dark,!!area)
    gl.bindFramebuffer(gl.FRAMEBUFFER,null)
    gl.disable(gl.DEPTH_TEST)
    gl.useProgram(lines)
    // Restrict light scattering to the projected opening, even in motion.
    const [x,y]=layout.hearth, [dx,dy,z]=layout.fire
    const projected=(i:number)=>screen[i]*(x+dx)+screen[i+4]*(y+dy)+screen[i+8]*z+screen[i+12]
    const d=projected(3)
    const px=Math.hypot(screen[0],screen[4],screen[8])*width*.5/Math.max(.01,d)
    if(d<=.1) gl.uniform4f(hearth,0,0,0,0)
    else gl.uniform4f(hearth,(1+projected(0)/d)*width*.5,(1+projected(1)/d)*height*.5,px,.071/d-.0015)
    gl.uniform1f(outlines,+dark)
    gl.drawArrays(gl.TRIANGLES,0,3)
    // At home the hearth patch already covers the cup.
    if(!outside && !atShelf)drawSteam(screen,dark,time)
    if(sound.playing && !outside){
      gl.useProgram(music)
      gl.uniformMatrix4fv(noteView,false,screen)
      gl.uniform1f(noteTime,time)
      gl.enable(gl.BLEND)
      gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA)
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,6)
      gl.disable(gl.BLEND)
      gl.useProgram(lines)
    }
    if(!lit || !lampCount) return
    gl.bindVertexArray(lampsVAO)
    if(area && !outside){
      // Refresh the whole strand with the hearth. On window-only frames
      // the scissor stays in place, restoring just the lights over the glass.
      gl.disable(gl.SCISSOR_TEST)
      gl.uniform1i(restore,1)
      gl.uniformMatrix4fv(restoreView,false,screen)
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,lampCount)
      gl.uniform1i(restore,0)
    }
    gl.useProgram(sparkle)
    gl.uniformMatrix4fv(lampView,false,screen)
    gl.uniform1f(lampTime,time)
    gl.uniform1f(lampNight,+dark)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_COLOR)
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,lampCount)
    gl.disable(gl.BLEND)
    gl.bindVertexArray(null)
  }
  return {
    ready:Promise.all([ready,printed,cards.ready,paint("maple",6,wood),paint("washes",7,paintwork),
      paint("carton",9,box)]),resize,draw,refreshSteam,cards,
    cover(complete:boolean){
      gl.useProgram(model)
      gl.uniform1i(solved,+complete)
    },
    song(next:Song){
      const update=sound.track!==next.track || sound.loop!==next.loop
      sound=next
      if(update)printKeys()
    },
    season(enabled:boolean){
      if(lit!==enabled) cached=false
      lit=enabled
      gl.useProgram(model)
      gl.uniform1i(christmas,+enabled)
    },
    dispose(){
      disposed=true
      cards.dispose()
      gl.deleteProgram(model)
      gl.deleteProgram(lines)
      gl.deleteProgram(sparkle)
      gl.deleteProgram(music)
      gl.deleteProgram(steam)
      gl.deleteVertexArray(lampsVAO)
      gl.deleteBuffer(lampBuffer)
      gl.deleteBuffer(pointBuffer)
      gl.deleteBuffer(indexBuffer)
      gl.deleteFramebuffer(frame)
      gl.deleteFramebuffer(backdrop)
      gl.deleteRenderbuffer(stillColor)
      gl.deleteRenderbuffer(stillDepth)
      for (const t of [tint,color,depth,maple,washes,letters,label,flow]) gl.deleteTexture(t)
    },
  }
}
