import summitTrack from "../campaign/last-slice-reprise.ogg";
import type { SynthTrackId } from "./bossMusic.worker";

export const BOSS_MUSIC = {
  grove: { id:"windfall", src:"", synth:"grove" as SynthTrackId, title:"Windfall", album:"Whispy Woods" },
  summit: { id:"last-slice-reprise", src:summitTrack, synth:undefined, title:"Duel for the Last Slice (Reprise)", album:"Castle Dedede" },
  void: { id:"after-the-door", src:"", synth:"void" as SynthTrackId, title:"After the Door", album:"The Void" },
};
export type BossStage=keyof typeof BOSS_MUSIC;

let sharedBossContext: AudioContext | null = null;
// The score can recede under a line without touching either of the
// player's volume settings. Sound effects have their own output.
let scoreBus: GainNode | undefined;
let storyLevel = 1;
export function setStoryLevel(level: number) {
  storyLevel = level;
  if (!scoreBus) return;
  const now = scoreBus.context.currentTime;
  scoreBus.gain.cancelScheduledValues(now);
  scoreBus.gain.setTargetAtTime(level, now, .14);
}
const bossBufferCache = new Map<BossStage, Promise<AudioBuffer>>();
let synthWorker: Worker | null = null;
let synthSeq = 0;
const synthPending = new Map<number, { resolve: (b: AudioBuffer) => void; reject: (e: Error) => void; ctx: AudioContext }>();

function getBossAudioContext(): AudioContext {
  if (!sharedBossContext || sharedBossContext.state === "closed") {
    sharedBossContext = new AudioContext();
    scoreBus = sharedBossContext.createGain();
    scoreBus.gain.value = storyLevel;
    scoreBus.connect(sharedBossContext.destination);
  }
  return sharedBossContext;
}

function synthesizeBossTrack(ctx: AudioContext, track: SynthTrackId): Promise<AudioBuffer> {
  if (!synthWorker) {
    synthWorker = new Worker(new URL("./bossMusic.worker.ts", import.meta.url), { type: "module" });
    synthWorker.onmessage = ({ data }: MessageEvent<{ id: number; sampleRate?: number; left?: Float32Array; right?: Float32Array; error?: boolean }>) => {
      const entry = synthPending.get(data.id);
      synthPending.delete(data.id);
      if (!entry) return;
      if (data.error || !data.left || !data.right || !data.sampleRate) {
        entry.reject(new Error("Boss music synthesis failed"));
        return;
      }
      const buffer = entry.ctx.createBuffer(2, data.left.length, data.sampleRate);
      buffer.copyToChannel(new Float32Array(data.left.buffer as ArrayBuffer), 0);
      buffer.copyToChannel(new Float32Array(data.right.buffer as ArrayBuffer), 1);
      entry.resolve(buffer);
    };
    synthWorker.onerror = () => {
      synthWorker?.terminate();
      synthWorker = null;
      for (const entry of synthPending.values()) entry.reject(new Error("Boss music worker stopped"));
      synthPending.clear();
    };
  }
  const id = ++synthSeq;
  return new Promise<AudioBuffer>((resolve, reject) => {
    synthPending.set(id, { resolve, reject, ctx });
    synthWorker!.postMessage({ id, track, sampleRate: ctx.sampleRate });
  });
}

function loadBossBuffer(stage: BossStage, ctx: AudioContext): Promise<AudioBuffer> {
  const existing = bossBufferCache.get(stage);
  if (existing) return existing;
  const info = BOSS_MUSIC[stage];
  const promise = (info.synth
    ? synthesizeBossTrack(ctx, info.synth)
    : fetch(info.src)
      .then(response => {
        if (!response.ok) throw new Error("Boss music unavailable");
        return response.arrayBuffer();
      })
      .then(bytes => ctx.decodeAudioData(bytes))
  ).catch(err => {
    bossBufferCache.delete(stage);
    throw err;
  });
  bossBufferCache.set(stage, promise);
  return promise;
}

// Reprise master length. Some Vorbis decoders expose the final packet's
// padding, so stop at the musical boundary, rounded to the output clock.
const CASTLE_LOOP_SECONDS = 2_143_595 / 44_100;
// Bring the glass accents forward on small speakers while keeping the deep
// swells and the door sequence intact. The loop stays on its original clock.
const VOID_PRESENCE_DB = 6;
const VOID_SHELF_HZ = 145;

// Each jukebox slot can stream a café recording or play an exact loop from
// the fighting stages. Only the caller decides when to force a loop.
type Recording = { src: string; stage?: BossStage };
export class MusicDeck {
  private readonly audio = new Audio();
  private record?: Recording;
  private context?: AudioContext;
  private gain?: GainNode;
  private presence?: BiquadFilterNode;
  private combat = false;
  private source?: AudioBufferSourceNode;
  private offset = 0;
  private origin = 0;
  private version = 0;
  private stream = true;
  private loading = false;
  private onChange: () => void;
  private onEnd: () => void;

  // The first boss theme can arrive through autoplay long after the user
  // interacted with the page. Unlock its clock with the initial gesture.
  static async unlock() {
    if (typeof AudioContext !== "undefined") await getBossAudioContext().resume();
  }

  constructor(change: () => void, progress: () => void, end: () => void) {
    this.onChange = change;
    this.onEnd = end;
    this.audio.preload = "auto";
    this.audio.onplay = this.audio.onpause = change;
    this.audio.ontimeupdate = () => { if (this.stream) progress(); };
    this.audio.onended = () => { if (this.stream && this.audio.ended) end(); };
  }

  get paused() { return !this.source && this.audio.paused; }
  get pending() { return this.loading; }
  get remaining() { return this.audio.duration - this.audio.currentTime; }
  get currentTime() {
    if (this.stream) return this.audio.currentTime;
    return this.source && this.context
      ? (this.context.currentTime - this.origin) % this.source.loopEnd
      : this.offset;
  }
  set currentTime(t: number) {
    if (this.stream) this.audio.currentTime = t;
    else this.offset = t;
  }
  set loop(value: boolean) {
    this.audio.loop = value;
    if (this.source) this.source.loop = value;
  }
  set muted(value: boolean) {
    this.audio.muted = value;
    this.syncGain();
  }
  set volume(value: number) {
    this.audio.volume = value;
    this.syncGain();
  }
  set voidCombat(value: boolean) {
    if (this.combat === value) return;
    this.combat = value;
    if (this.presence) {
      const gain = this.presence.gain, now = this.presence.context.currentTime;
      gain.cancelScheduledValues(now);
      gain.setTargetAtTime(value ? VOID_PRESENCE_DB : 0, now, .14);
    }
  }
  private syncGain() {
    if (this.gain) this.gain.gain.value = this.audio.muted ? 0 : this.audio.volume;
  }

  prepare(record: Recording) {
    if (record === this.record) return;
    this.pause();
    this.record = record;
    this.offset = 0;
    this.stream = !record.stage || typeof AudioContext === "undefined";
    if (this.stream && record.src) this.audio.src = record.src;
    else this.audio.removeAttribute("src");
    this.audio.load();
  }

  async preload(record: Recording) {
    this.prepare(record);
    if (!this.stream && record.stage) await loadBossBuffer(record.stage, getBossAudioContext());
  }

  async play() {
    const record = this.record;
    if (!record || this.source) return;
    const version = ++this.version;
    if (!this.stream && record.stage) {
      this.loading = true;
      try {
        const context = this.context = getBossAudioContext();
        // Resume within the current gesture, even on a cold worker start.
        const [buffer] = await Promise.all([loadBossBuffer(record.stage, context), context.resume()]);
        if (this.version !== version) return;
        if (!this.gain) {
          this.gain = context.createGain();
          this.gain.connect(scoreBus ?? context.destination);
          this.syncGain();
        }
        const node = context.createBufferSource();
        node.buffer = buffer;
        node.loop = this.audio.loop;
        node.loopEnd = record.stage === "summit"
          ? Math.min(buffer.duration, Math.round(CASTLE_LOOP_SECONDS * buffer.sampleRate) / buffer.sampleRate)
          : buffer.duration;
        if (record.stage === "void") {
          if (!this.presence) {
            this.presence = context.createBiquadFilter();
            this.presence.type = "highshelf";
            this.presence.frequency.value = VOID_SHELF_HZ;
            this.presence.gain.value = this.combat ? VOID_PRESENCE_DB : 0;
            this.presence.connect(this.gain);
          }
          node.connect(this.presence);
        } else node.connect(this.gain);
        node.onended = () => {
          if (this.source !== node) return;
          node.disconnect();
          this.source = undefined;
          this.offset = 0;
          this.onChange();
          this.onEnd();
        };
        this.offset %= node.loopEnd;
        this.origin = context.currentTime - this.offset;
        node.start(0, this.offset);
        this.source = node;
        this.onChange();
        return;
      } catch (error) {
        if (this.version !== version) return;
        if (!record.src) throw error;
        // The castle recording is also playable without Web Audio.
        this.stream = true;
        this.audio.src = record.src;
        this.audio.currentTime = this.offset;
      } finally {
        if (this.version === version) this.loading = false;
      }
    }
    if (!record.src) throw new Error("The music synthesizer is unavailable.");
    await this.audio.play();
  }

  pause() {
    this.version++;
    this.loading = false;
    if (this.source) {
      this.offset = this.currentTime;
      this.source.onended = null;
      this.source.stop();
      this.source.disconnect();
      this.source = undefined;
      this.onChange();
    }
    this.audio.pause();
  }

  dispose() {
    this.audio.onplay = this.audio.onpause = this.audio.onended = this.audio.ontimeupdate = null;
    this.pause();
    this.presence?.disconnect();
    this.gain?.disconnect();
    this.audio.removeAttribute("src");
    this.audio.load();
  }
}
