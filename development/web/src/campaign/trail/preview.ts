import type { Action } from "../walk";
import { stops, Tour, type Cue } from "./tour";
import { painter, prompt, worldBadge } from "./paint";
import { trailFrame } from "./camera";
import { loadImages } from "./sprites";
import { stepCount, stepDuration } from "./wet";
import { defaultVolume, MapMix, onset, voices, wetGain } from "./sounds";
import shallows from "./shallows.wav?inline";
import { type Place, routes } from "./routes";
import "./preview.css";

const controls:Record<string,Action>={
  ArrowLeft:"left", KeyA:"left", ArrowRight:"right", KeyD:"right", Space:"jump", KeyZ:"jump",
  ArrowDown:"down", KeyS:"down", ArrowUp:"door", KeyW:"door", Enter:"door", KeyX:"inhale",
};
export function chimes(master:()=>number){
  let audio:AudioContext|undefined, effects:GainNode|undefined, water:GainNode|undefined;
  let steps:AudioBuffer|undefined;
  let disposed=false;
  let nextStep=0;
  const mix=new MapMix();
  const key="sweets.trail.volume";
  let volume=defaultVolume,previous=defaultVolume;
  try{
    const stored=Number.parseInt(localStorage.getItem(key)??"",10);
    if(stored>=0&&stored<=100)volume=stored;
  }catch{/* Storage may be unavailable in the offline preview. */}
  function setVolume(value:number){
    if(volume)previous=volume;
    volume=value;
    try{localStorage.setItem(key,String(value));}catch{/* Session only. */}
    if(!audio)return;
    effects?.gain.setTargetAtTime(master()*volume/100,audio.currentTime,.008);
    water?.gain.setTargetAtTime(master()*wetGain(volume),audio.currentTime,.008);
  }
  async function loadSteps(context:AudioContext){
    try{
      // Vite embeds this WAV. Fetching its data URL would violate the
      // packaged game's connect-src policy, even when playing offline.
      const binary=atob(shallows.slice(shallows.indexOf(",")+1));
      const bytes=new Uint8Array(binary.length);
      for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);
      const decoded=await context.decodeAudioData(bytes.buffer);
      if(!disposed)steps=decoded;
    }catch(error){
      if(disposed&&error instanceof DOMException&&error.name==="AbortError")return;
      console.warn("Wet footsteps unavailable",error);
    }
  }
  return {
    get volume(){return volume;},
    setVolume,
    toggle(){setVolume(volume?0:previous);},
    arm(){
      if(disposed||!volume||!window.AudioContext)return;
      if(!audio){
        const context=audio=new AudioContext();
        effects=context.createGain();effects.gain.value=volume/100;effects.connect(context.destination);
        water=context.createGain();water.gain.value=wetGain(volume);water.connect(context.destination);
        void loadSteps(context);
      }
      if(audio.state==="suspended")void audio.resume();
    },
    play(cue:Cue){
      const level=master();
      if(!audio||!volume||!level||!effects||!water||!mix.accept(cue,audio.currentTime))return;
      effects.gain.value=level*volume/100;
      water.gain.value=level*wetGain(volume);
      const context=audio,output=effects;
      if(cue==="wet"){
        if(!steps)return;
        const variant=nextStep++%stepCount;
        const source=context.createBufferSource();
        source.buffer=steps;
        source.connect(water);
        source.start(0,variant*stepDuration,stepDuration);
        return;
      }
      const voice=voices[cue];
      if(!voice)return;
      voice.notes.forEach((f,i)=>{
        const osc=context.createOscillator(), gain=context.createGain();
        const t=context.currentTime+i*voice.spacing;
        osc.frequency.value=f;
        gain.gain.setValueAtTime(0,t);
        gain.gain.linearRampToValueAtTime(voice.peak,t+onset);
        gain.gain.exponentialRampToValueAtTime(.0001,t+voice.tail);
        gain.gain.linearRampToValueAtTime(0,t+voice.tail+.01);
        osc.connect(gain).connect(output);osc.start(t);osc.stop(t+voice.tail+.01);
      });
    },
    destroy(){
      disposed=true;
      steps=undefined;
      void audio?.close();
      audio=undefined;
    },
  };
}

const padKeys=[["left","◀","Left"],["right","▶","Right"],["down","▼","Drop through"],["inhale","Inhale","Inhale"],
  ["door","Enter","Try door"],["jump","Jump","Jump, hold to float"]] as const;
const shortNames=["Grove","Hills","Sewers"];
const dialogMarkup=(canExit:boolean,campaign:boolean)=>`
  <div class="trail-menu" role="dialog" aria-modal="true" aria-label="World maps" hidden>
    <section>
      <header><h1>World maps</h1><button type="button" data-cmd="night" aria-label="Night mode" aria-keyshortcuts="N">Night</button><button type="button" data-cmd="resume" aria-label="Resume">×</button></header>
      <div class="trail-worlds">${stops.map((id,i)=>`
        <button type="button" data-cmd="${id}"><b>${i+1}</b>${routes[id].name}${campaign?"<span></span>":""}</button>`).join("")}</div>
      <div class="trail-options">
        <button type="button" data-cmd="boss">Go to boss</button>
        <button type="button" data-cmd="restart">${campaign?"Back to start":"Restart world"}</button>
        <button type="button" data-cmd="sound" aria-pressed="true">Sound on</button>
      </div>
      <label class="trail-volume">Effects <input type="range" min="0" max="100" step="1" aria-label="Map effects volume"><output></output></label>
      <nav class="trail-stops" aria-label="Jump to a door"></nav>
      <div class="trail-help">
        <p><kbd>← →</kbd> Move &nbsp; <kbd>Space</kbd> Jump or hold to float</p>
        <p><kbd>↑</kbd> Try a door &nbsp; <kbd>↓</kbd> Drop</p>
        <p>Hold <kbd>X</kbd> to inhale</p>
        <p><kbd>1 2 3</kbd> Worlds &nbsp; <kbd>B</kbd> Boss &nbsp; <kbd>[ ]</kbd> Skip doors</p>
      </div>
      ${campaign?"":`<p class="trail-note">Try Door 3 in the sewers to open the Void. Doors here count as clears without starting a level or changing your campaign.</p>`}
      <footer>${canExit?`<button type="button" data-cmd="exit">${campaign?"Back to menu":"Back to campaign"}</button>`:""}
        <button type="button" data-cmd="resume">Resume</button>
      </footer>
    </section>
  </div>`;

interface CampaignView {
  mount(scene:Tour,worlds:()=>void,refreshWorlds:()=>void):void;
  update(scene:Tour):void;
  paused():boolean;
  volume():number;
  knock(volume:number,signal:AbortSignal):void;
  night():boolean;
  setNight(value:boolean):void;
  menu():void;
}

export function mountPreview(root:HTMLElement,start:Place="grove",onExit?:()=>void,campaign?:CampaignView){
  const abort=new AbortController(), {signal}=abort;
  const audio=chimes(campaign?.volume??(()=>1));
  const motion=matchMedia("(prefers-reduced-motion: reduce)");
  const scene=new Tour(start,cue=>{
    if(cue!=="knock")return audio.play(cue);
    if(!campaign)return audio.play("gate");
    // The shared recording already goes through the game's Effects gain.
    if(!document.hidden&&audio.volume&&campaign.volume())campaign.knock(.45*wetGain(audio.volume),signal);
  },motion.matches);
  motion.addEventListener("change",e=>{scene.reduced=e.matches;},{signal});
  const appleKey="sweets.trail.inhaled";
  try{scene.orchard.tried=localStorage.getItem(appleKey)==="1";}catch{/* Session only. */}
  let learned=scene.orchard.tried;
  campaign?.mount(scene,()=>showMenu(true),worlds);
  scene.night=campaign?campaign.night():new URLSearchParams(location.search).get("night")==="1";
  const frame=document.createElement(campaign?"section":"main");
  frame.className="trail-preview";
  frame.setAttribute("aria-label",campaign?"Campaign map":"Explore world maps");
  frame.innerHTML=`<nav class="trail-tabs" aria-label="Choose a map" hidden>
      ${stops.map((id,i)=>`<button type="button" data-cmd="${id}"><b>${i+1}</b>${shortNames[i]}</button>`).join("")}
    </nav>
    <div class="trail-screen">
      <canvas tabindex="0" aria-label="Playable world map" aria-describedby="trail-how"></canvas>
      <p id="trail-how" class="trail-hidden">Move with Left and Right. Space jumps, hold to float. Up tries a door. Hold X to inhale. Escape opens the map menu.</p>
      <span class="trail-hidden" role="status" aria-live="polite"></span>
      <button class="trail-night-hit" type="button" data-cmd="night" aria-label="Night mode" aria-keyshortcuts="N"></button>
      <button class="trail-menu-hit" type="button" data-cmd="menu" aria-label="${campaign?"Campaign menu":"World maps and controls"}" title="${campaign?"Campaign menu":"World maps and controls"} (Esc)"></button>
      <button class="trail-ribbon-hit" type="button" data-cmd="worlds" aria-label="Choose a world" title="Choose a world (1, 2, 3)"></button>
      <div class="trail-wait" role="status"></div>
    </div>
    <div class="trail-keys">${padKeys.map(([key,symbol,title])=>`<button type="button" data-key="${key}" aria-label="${title}">${symbol}</button>`).join("")}</div>
    ${dialogMarkup(Boolean(onExit),!!campaign)}`;
  root.append(frame);
  if(campaign)for(const b of frame.querySelectorAll("button"))b.setAttribute("data-walk","");
  const screen=frame.querySelector<HTMLElement>(".trail-screen")!;
  const canvas=screen.querySelector("canvas")!;
  const draw=painter(canvas.getContext("2d",{alpha:false})!);
  const info=screen.querySelector<HTMLElement>("[role=status]")!;
  const menu=frame.querySelector<HTMLElement>(".trail-menu")!;
  const keys=frame.querySelector<HTMLElement>(".trail-keys")!;
  const tabs=frame.querySelector<HTMLElement>(".trail-tabs")!;
  const stopButtons=frame.querySelector<HTMLElement>(".trail-stops")!;
  const menuHit=frame.querySelector<HTMLElement>(".trail-menu-hit")!;
  const nightHit=screen.querySelector<HTMLButtonElement>(".trail-night-hit")!;
  const nightOption=menu.querySelector<HTMLButtonElement>('[data-cmd="night"]')!;
  const slider=menu.querySelector<HTMLInputElement>(".trail-volume input")!;
  const soundButton=menu.querySelector<HTMLButtonElement>("[data-cmd=sound]")!;
  function showVolume(){
    slider.value=String(audio.volume);
    menu.querySelector("output")!.textContent=audio.volume+"%";
    soundButton.textContent=audio.volume?"Sound on":"Sound off";
    soundButton.setAttribute("aria-pressed",String(audio.volume>0));
  }
  slider.addEventListener("input",()=>{audio.setVolume(slider.valueAsNumber);showVolume();},{signal});
  showVolume();
  function showLightSetting(){
    for(const b of [nightHit,nightOption]){
      b.setAttribute("aria-pressed",String(scene.night));
      b.title=scene.night?"Switch to day (N)":"Switch to night (N)";
    }
    nightOption.textContent=scene.night?"Night on":"Night off";
  }
  showLightSetting();
  const ribbonHit=frame.querySelector<HTMLElement>(".trail-ribbon-hit")!;
  const badge=campaign?document.createElement("canvas"):null;
  if(badge){
    nightHit.hidden=menuHit.hidden=true;
    ribbonHit.append(badge);
  }
  let lastBadge="";
  const wait=frame.querySelector<HTMLElement>(".trail-wait")!;
  const active=new Map<string,Action>();
  let touch=false,portrait=false,timer=0,last=0,shown="",hints=true,pixelRatio=0;
  let images:Awaited<ReturnType<typeof loadImages>>|undefined;
  function paused(){
    return campaign&&(campaign.paused()||frame.closest("[inert]")||document.querySelector("dialog[open]"));
  }
  function settingsOpen(){
    return campaign&&document.querySelector(".settings-window");
  }
  function inputBlocked(){
    return paused()||settingsOpen();
  }
  function worlds(){
    for(const b of frame.querySelectorAll<HTMLButtonElement>(".trail-tabs button,.trail-worlds button")){
      const place=b.dataset.cmd as Place;
      b.setAttribute("aria-pressed",String(place===stops[scene.route.world-1]));
      b.disabled=!!scene.campaign&&!scene.campaign.canVisit(place);
      const tally=b.querySelector("span");
      if(campaign&&tally){
        const clears=scene.visited[place].doors.size+(place==="drain"?scene.visited.void.doors.size:0);
        tally.textContent=clears+"/4";
      }
      b.title=b.disabled?"Clear World "+(routes[place].world-1):routes[place].name;
    }
  }
  worlds();

  function layout(){
    const {width,height}=frame.getBoundingClientRect();
    if(!width||!height)return;
    touch=matchMedia("(pointer:coarse)").matches || width<720;
    portrait=touch&&height>width*1.15&&height>470;
    frame.classList.toggle("trail-tall",portrait);
    keys.hidden=!touch;
    tabs.hidden=!portrait;
    const freeHeight=portrait?height-tabs.offsetHeight-keys.offsetHeight:height;
    const aspect=width/freeHeight;
    const wide=!!campaign&&!touch&&width>=960;
    const {w,h,fits}=trailFrame(aspect,wide);
    scene.resize(w,h);
    const z=Math.min(width/w,freeHeight/h);
    // Use the exact viewport for fractional pixel scales. Only letterbox
    // outside the camera range supported by the painted backgrounds.
    const cw=fits?width:Math.round(w*z),ch=fits?freeHeight:Math.round(h*z);
    screen.style.width=cw+"px";screen.style.height=ch+"px";
    pixelRatio=devicePixelRatio;
    canvas.width=Math.round(cw*pixelRatio);
    canvas.height=Math.round(ch*pixelRatio);
    menuHit.style.width=nightHit.style.right=Math.round(z*32)+"px";
    nightHit.style.width=Math.round(z*28)+"px";
    nightHit.style.height=menuHit.style.height=Math.round(z*34)+"px";
    if(!badge){
      ribbonHit.style.height=menuHit.style.height;
      ribbonHit.style.width=Math.round(z*134)+"px";
    }
    render();
  }
  function render(){
    if(!images)return;
    if(badge){
      const value=scene.route.name;
      if(value!==lastBadge){
        lastBadge=value;
        worldBadge(badge.getContext("2d")!,scene);
        ribbonHit.setAttribute("aria-label",value+". Choose a world");
      }
      const shot=scene.event?.kind;
      frame.classList.toggle("trail-shot",shot==="boss"||shot==="ladder"||shot==="rift"||shot==="change");
      frame.classList.toggle("trail-touch",touch);
    }
    const inhale=scene.appleHint(touch);
    draw(images,scene,touch&&!portrait,hints,pixelRatio,inhale);
    if((scene.event||scene.actor.trip)&&canvas.style.cursor==="pointer"){
      canvas.style.cursor="default";
      canvas.title="";
    }
    const clue=scene.clue;
    const detail=inhale?inhale.text+" to pull down the apple.":clue&&clue.age>=0?
      (clue.kind==="gold"?"Two streaks of gold cross the sky.":"Three knocks sound from the pipe."):"";
    const title=(scene.route.name+" "+(scene.event?.kind==="rift"?
      (scene.riftOpen===1?"The Void is open":"Unlocking the Void"):prompt(scene))).trim();
    const message=detail?title+". "+detail:title;
    if(message!==shown){
      info.textContent=shown=message;
      canvas.setAttribute("aria-label",title+" map");
      worlds();
    }
  }
  function tick(now:number){
    timer=0;
    if(document.hidden||!menu.hidden||!images)return;
    if(paused()){
      releaseAll();last=0;timer=requestAnimationFrame(tick);return;
    }
    // Settings takes over controls while the map keeps moving.
    if(settingsOpen())releaseAll();
    if(campaign&&campaign.night()!==scene.night){
      scene.night=campaign.night();showLightSetting();
    }
    let dt=last?Math.min(.04,Math.max(0,now-last)/1000):0;
    last=now;
    const nowPlace=scene.route.id;
    const heldInhale=scene.held.has("inhale");
    while(dt>0){
      const step=Math.min(1/120,dt);
      scene.step(step);
      dt-=step;
    }
    if(!learned&&scene.orchard.tried){
      learned=true;
      try{localStorage.setItem(appleKey,"1");}catch{/* Session only. */}
    }
    campaign?.update(scene);
    if(touch&&heldInhale!==scene.held.has("inhale"))syncButtons();
    if(nowPlace!==scene.route.id){
      for(const [id,action] of active)if(action!=="left"&&action!=="right")release(id);
    }
    if(pixelRatio!==devicePixelRatio)layout();
    else render();
    timer=requestAnimationFrame(tick);
  }
  function startAnimation(){
    if(timer||document.hidden||!images||!menu.hidden||signal.aborted)return;
    last=0;timer=requestAnimationFrame(tick);
  }
  function stopAnimation(){cancelAnimationFrame(timer);timer=0;releaseAll();}
  function syncButtons(){
    for(const key of keys.querySelectorAll("button")) key.toggleAttribute("data-held",scene.held.has(key.dataset.key as Action));
  }
  function press(id:string,action:Action) {
    if(inputBlocked()||!menu.hidden||!images||active.has(id))return;
    audio.arm();
    hints=false;
    if(action==="door"&&scene.near<0&&(id==="ArrowUp"||id==="KeyW"))action="jump";
    if(!scene.held.has(action))scene.press(action);
    active.set(id,action);
    syncButtons();
  }
  function release(id:string){
    const act=active.get(id);
    if(!act)return;
    active.delete(id);
    if(![...active.values()].includes(act))scene.release(act);
    syncButtons();
  }
  function releaseAll(){
    if(!active.size&&!scene.held.size)return;
    active.clear();scene.held.clear();syncButtons();
  }
  function showMenu(show:boolean) {
    screen.inert=tabs.inert=keys.inert=show;
    menu.hidden=!show;
    if(show){
      stopAnimation();
      worlds();
      menu.querySelector<HTMLButtonElement>("[data-cmd=boss]")!.textContent=scene.route.id==="drain"?"Go to portal":"Go to boss";
      stopButtons.replaceChildren(...scene.route.doors.map((_,i)=>{
        const b=document.createElement("button");
        b.type="button";
        b.dataset.cmd="stop"+i;
        if(campaign)b.setAttribute("data-walk","");
        const visited=scene.record.doors.has(i);
        b.textContent=scene.route.id==="void"?(i===0?"Sewer":"Boss"):i<3?String(i+1):i===4?"Sewer":scene.route.id==="drain"?"Rift":"Boss";
        const lock=scene.gateLocked&&i===4?" (locked gate)":scene.portalLocked&&i===3?" (clear Door 3 first)":"";
        b.title=scene.doorTitle(i)+lock;
        b.setAttribute("aria-label","Go to "+b.title+(visited?(campaign?", cleared":", visited"):""));
        b.classList.toggle("trail-visited",visited);
        if(scene.near===i)b.setAttribute("aria-current","location");
        return b;
      }));
      requestAnimationFrame(()=>{
        if(!signal.aborted&&!menu.hidden)menu.querySelector<HTMLButtonElement>("[data-cmd=resume]")?.focus({preventScroll:true});
      });
    }else{
      canvas.focus({preventScroll:true});
      startAnimation();
    }
  }
  function command(cmd:string){
    if(inputBlocked())return;
    if(cmd==="night"){
      // Switching light in mid-flight must preserve all held controls.
      scene.night=!scene.night;
      campaign?.setNight(scene.night);
      showLightSetting();
      if(menu.hidden)canvas.focus({preventScroll:true});
      render();
      return;
    }
    releaseAll();
    if(cmd==="menu"&&campaign){
      // Native dialogs restore focus to their opener. Keep jump and
      // enter on the map when returning from a pointer-opened menu.
      canvas.focus({preventScroll:true});
      campaign.menu();
      return;
    }
    if(cmd==="menu"||cmd==="worlds"){showMenu(true);return;}
    if(cmd==="sound"){
      audio.toggle();
      showVolume();
      return;
    }
    if(cmd==="exit"&&onExit){onExit();return;}
    if(campaign&&scene.event&&cmd!=="resume")return;
    if(scene.campaign&&stops.includes(cmd as Place)&&!scene.campaign.canVisit(cmd as Place))return;
    if(cmd!=="resume")hints=false;
    if(stops.includes(cmd as Place))scene.load(cmd as Place);
    if(cmd==="boss")scene.load(scene.route.id,scene.bossDoor);
    if(cmd==="restart")scene.restart();
    if(cmd.startsWith("stop"))scene.load(scene.route.id,Number(cmd.slice(4)));
    if(cmd==="next"||cmd==="prev")scene.seek(cmd==="next"?1:-1);
    showMenu(false);
    render();
  }
  window.addEventListener("keydown",e=>{
    if(e.ctrlKey||e.metaKey||e.altKey||inputBlocked())return;
    if(campaign&&e.target instanceof HTMLElement&&!frame.contains(e.target)&&e.target.closest("input,select,textarea,button,[contenteditable=true]")&&
       (e.key==="Enter"||e.code==="Space"||!(e.target instanceof HTMLButtonElement)))return;
    if(e.code==="KeyN"){
      e.preventDefault();e.stopPropagation();
      if(!e.repeat)command("night");
      return;
    }
    if(e.code==="Escape"||e.code==="KeyM"){
      e.preventDefault();e.stopPropagation();
      if(!e.repeat)command(menu.hidden?"menu":"resume");
      return;
    }
    if(!menu.hidden){
      if(e.key==="Tab"){
        const items=Array.from(menu.querySelectorAll<HTMLElement>("button:enabled,input"));
        const next=items.indexOf(document.activeElement as HTMLButtonElement)+(e.shiftKey?-1:1);
        e.preventDefault();items[(next+items.length)%items.length].focus();
      }
      return;
    }
    const cmd:Record<string,string>={Digit1:"grove",Digit2:"hill",Digit3:"drain",KeyB:"boss",KeyR:"restart",
      BracketLeft:"prev",BracketRight:"next"};
    if(cmd[e.code]){
      e.preventDefault();if(!e.repeat)command(cmd[e.code]);return;
    }
    if(e.target instanceof HTMLButtonElement&&(e.key==="Enter"||e.code==="Space"))return;
    const action=controls[e.code];
    if(!action)return;
    e.preventDefault();e.stopPropagation();
    if(e.repeat)return;
    canvas.focus({preventScroll:true});press(e.code,action);
  },{capture:true,signal});
  window.addEventListener("keyup",e=>release(e.code),{signal});
  window.addEventListener("blur",releaseAll,{signal});
  document.addEventListener("visibilitychange",()=>document.hidden?stopAnimation():startAnimation(),{signal});
  frame.addEventListener("click",e=>{
    const button=(e.target as Element).closest("button");
    if(button?.dataset.cmd)command(button.dataset.cmd);
    else if(button?.dataset.key&&e.detail===0){
      press("assist",button.dataset.key as Action);release("assist");
    }else if(e.target===menu)showMenu(false);
  },{signal});
  keys.addEventListener("pointerdown",e=>{
    const b=(e.target as Element).closest("button");
    if(!b||e.button!==0)return;
    e.preventDefault();b.setPointerCapture(e.pointerId);
    press("p"+e.pointerId,b.dataset.key as Action);
  },{signal});
  for(const event of ["pointerup","pointercancel","lostpointercapture"] as const)
    keys.addEventListener(event,e=>release("p"+e.pointerId),{signal});
  function hit(e:MouseEvent) {
    if(inputBlocked()||scene.event||scene.actor.trip)return -1;
    const rect=canvas.getBoundingClientRect();
    const x=(e.clientX-rect.left)*scene.camera.w/rect.width+scene.camera.x;
    const y=(e.clientY-rect.top)*scene.camera.h/rect.height+scene.camera.y;
    return scene.route.doors.findIndex(([u,v],i)=>{
      const seal=scene.route.id==="drain"&&i===scene.bossDoor;
      return Math.abs(x-u)<(seal?34:30)&&y>v-(seal?85:74)&&y<v+6;
    });
  }
  canvas.addEventListener("pointermove",e=>{
    const i=hit(e);
    canvas.style.cursor=i>=0?"pointer":"default";
    canvas.title=i<0?"":i===4&&scene.gateLocked
      ? campaign?scene.gateHint:"Locked until you beat King Dedede"
      : i===3&&scene.portalLocked?"Clear Door 3 first":scene.doorTitle(i);
  },{signal});
  canvas.addEventListener("click",e=>{
    const i=hit(e);
    if(i<0)return;
    hints=false;
    audio.arm();
    scene.enter(i);
  },{signal});
  const resize=new ResizeObserver(layout);
  resize.observe(frame);
  layout();
  async function loadMap(){
    wait.textContent="Drawing the map…";
    try{
      const loaded=await loadImages();
      if(signal.aborted)return;
      images=loaded;
    }catch(error){
      if(signal.aborted)return;
      console.error(error);
      const retry=document.createElement("button");
      retry.type="button";
      retry.textContent="Retry";
      retry.setAttribute("data-walk","");
      retry.addEventListener("click",loadMap,{once:true,signal});
      wait.replaceChildren("Could not load the map.",retry);
      return;
    }
    wait.remove();
    canvas.focus({preventScroll:true});
    render();startAnimation();
  }
  void loadMap();
  return ()=>{stopAnimation();resize.disconnect();abort.abort();audio.destroy();frame.remove();};
}
