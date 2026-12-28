import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PropsWithChildren,
} from "react";
import foldSound from "../campaign/warp-out.flac?no-inline";
import unfoldSound from "../campaign/warp-in.flac?no-inline";
import twistSound from "../campaign/warp-twist.flac?no-inline";
import roarSound from "../campaign/story-roar.flac?no-inline";
import woodSound from "../campaign/story-wood.flac?no-inline";
import knockSound from "../campaign/story-knock.flac?no-inline";

const DEFAULT_VOLUME = 1;
const MAX_MASTER_GAIN = 2.475;
const MASTER_RAMP_SECONDS = 0.025;
const MIN_GAIN = 0.0001;

const STORAGE_KEYS = {
  muted: "kirby-sweets:game-sfx-muted",
  volume: "kirby-sweets:game-sfx-volume",
  volumeDefaultVersion: "kirby-sweets:game-sfx-volume-default-version",
} as const;

const VOLUME_DEFAULT_VERSION = "2";
const LEGACY_DEFAULT_VOLUME = 0.1;

export type GameSfxCue =
  | "hover"
  | "click"
  | "success"
  | "stage-play"
  | "stage-retry"
  | "crown-link"
  | "crown-apple"
  | "crown-wind"
  | "crown-root"
  | "crown-dee"
  | "crown-metal"
  | "crown-blade"
  | "crown-parry"
  | "story-roar"
  | "story-grab"
  | "story-snap"
  | "story-clasp"
  | "story-wood"
  | "story-knock"
  | "void-door"
  | "void-fold"
  | "void-unfold"
  | "void-twist"
  | "void-thorns"
  | "void-beam"
  | "void-vortex"
  | "void-counter"
  | "void-hit"
  | "void-strike"
  | "void-break"
  | "map-jump"
  | "map-float"
  | "map-inhale"
  | "map-splash"
  | "map-land"
  | "turn"
  | "victory"
  | "card"
  | "roulette"
  | "token"
  | "modal-open"
  | "modal-close"
  | "error";

export interface PlayGameSfxOptions {
  /** Short look-ahead on the Web Audio clock for synchronized sprite cues. */
  delay?: number;
  signal?: AbortSignal;
  /** Where to resume within a recorded sound, in seconds. */
  offset?: number;
  /** Duration in seconds. Most useful for matching the roulette animation. */
  duration?: number;
  /** Pitch multiplier for small contextual variations. */
  pitch?: number;
  /** Per-play volume multiplier from 0 to 1. */
  volume?: number;
}

export interface GameSfxController {
  isUnlocked: boolean;
  prepareVoid: () => void;
  muted: boolean;
  play: (cue: GameSfxCue, options?: PlayGameSfxOptions) => void;
  setMuted: (muted: boolean) => void;
  setVolume: (volume: number) => void;
  toggleMuted: () => void;
  unlock: () => Promise<boolean>;
  volume: number;
}

export interface GameSfxProviderProps extends PropsWithChildren {
  initialMuted?: boolean;
  initialVolume?: number;
}

interface AudioEngine {
  context: AudioContext;
  limiter: DynamicsCompressorNode;
  master: GainNode;
  noise?: AudioBuffer;
  samples?: Map<GameSfxCue, AudioBuffer>;
}

interface CueSettings {
  delay?: number;
  signal?: AbortSignal;
  offset?: number;
  duration?: number;
  pitch: number;
  reducedMotion: boolean;
  volume: number;
}

interface ToneOptions {
  attack?: number;
  duration: number;
  frequency: number;
  gain: number;
  glideTo?: number;
  start: number;
  type?: OscillatorType;
}

interface NoiseOptions {
  sweepTo?: number;
  swell?: number;
  duration: number;
  frequency: number;
  gain: number;
  q?: number;
  start: number;
  type?: BiquadFilterType;
}

const GameSfxContext = createContext<GameSfxController | null>(null);

const CUE_COOLDOWNS: Record<GameSfxCue, number> = {
  hover: 42,
  click: 28,
  success: 120,
  "stage-play": 420,
  "stage-retry": 720,
  "crown-link": 240,
  "crown-apple": 200,
  "crown-wind": 185,
  "crown-root": 200,
  "story-roar": 0,
  "story-grab": 80,
  "story-snap": 100,
  "story-clasp": 65,
  "story-wood": 130,
  "story-knock": 80,
  "crown-dee": 210,
  "crown-metal": 200,
  "crown-blade": 150,
  "crown-parry": 150,
  "void-door": 240,
  "void-fold": 270,
  "void-unfold": 270,
  "void-twist": 650,
  "void-thorns": 390,
  "void-beam": 390,
  "void-vortex": 390,
  "void-counter": 160,
  "void-hit": 78,
  "void-strike": 78,
  "void-break": 750,
  "map-jump": 115,
  "map-float": 220,
  "map-inhale": 320,
  "map-splash": 170,
  "map-land": 115,
  turn: 500,
  victory: 900,
  card: 70,
  roulette: 100,
  token: 55,
  "modal-open": 90,
  "modal-close": 90,
  error: 120,
};

export function GameSfxProvider({
  children,
  initialMuted,
  initialVolume,
}: GameSfxProviderProps) {
  const [muted, setMutedState] = useState(() => initialMuted ?? readStoredMuted());
  const [volume, setVolumeState] = useState(() =>
    clamp(initialVolume ?? readStoredVolume(), 0, 1),
  );
  const [isUnlocked, setIsUnlocked] = useState(false);

  const engineRef = useRef<AudioEngine | null>(null);
  const lastPlayedAtRef = useRef<Partial<Record<GameSfxCue, number>>>({});
  const mutedRef = useRef(muted);
  const reducedMotionRef = useRef(readReducedMotion());
  const volumeRef = useRef(volume);

  const getEngine = useCallback((): AudioEngine | null => {
    if (engineRef.current) {
      return engineRef.current;
    }
    if (typeof window === "undefined") {
      return null;
    }

    const AudioContextConstructor = getAudioContextConstructor();
    if (!AudioContextConstructor) {
      return null;
    }

    const context = new AudioContextConstructor({ latencyHint: "interactive" });
    const master = context.createGain();
    const limiter = context.createDynamicsCompressor();

    master.gain.value = mutedRef.current ? 0 : masterGainForVolume(volumeRef.current);
    limiter.threshold.value = -24;
    limiter.knee.value = 18;
    limiter.ratio.value = 4;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.12;
    master.connect(limiter);
    limiter.connect(context.destination);

    const engine = { context, limiter, master };
    engineRef.current = engine;
    return engine;
  }, []);

  // Only load the scene recordings when a story or Void sequence starts.
  // They share the same mute and volume controls as the rest of the game.
  const prepareVoid = useCallback(() => {
    const engine = getEngine();
    if (!engine || engine.samples) return;
    engine.samples = new Map();
    for (const [cue, url] of [
      ["void-fold", foldSound], ["void-unfold", unfoldSound], ["void-twist", twistSound],
      ["story-knock", knockSound], ["story-roar", roarSound], ["story-wood", woodSound],
    ] as const) {
      void fetch(url).then(response => response.arrayBuffer())
        .then(bytes => engine.context.decodeAudioData(bytes))
        .then(buffer => engine.samples?.set(cue, buffer))
        .catch(() => { /* The original warp cues have a synthesized fallback. */ });
    }
  }, [getEngine]);

  const unlock = useCallback(async (): Promise<boolean> => {
    if (engineRef.current?.context.state === "running") {
      setIsUnlocked(true);
      return true;
    }

    const engine = getEngine();
    if (!engine) {
      return false;
    }

    try {
      if (engine.context.state === "suspended") {
        await engine.context.resume();
      }
      const unlocked = engine.context.state === "running";
      if (unlocked) {
        setIsUnlocked(true);
      }
      return unlocked;
    } catch {
      return false;
    }
  }, [getEngine]);

  const play = useCallback(
    (cue: GameSfxCue, options: PlayGameSfxOptions = {}) => {
      if (mutedRef.current || volumeRef.current <= 0) {
        return;
      }

      const now = typeof performance === "undefined" ? Date.now() : performance.now();
      const lastPlayedAt = lastPlayedAtRef.current[cue] ?? Number.NEGATIVE_INFINITY;
      if (now - lastPlayedAt < CUE_COOLDOWNS[cue]) {
        return;
      }
      lastPlayedAtRef.current[cue] = now;

      const schedule = (engine: AudioEngine) => {
        if (engine.context.state !== "running" || mutedRef.current) {
          return;
        }
        scheduleCue(engine, cue, {
          delay: options.delay,
          signal: options.signal,
          offset: options.offset,
          duration: options.duration,
          pitch: clamp(options.pitch ?? 1, 0.5, 2),
          reducedMotion: reducedMotionRef.current,
          volume: clamp(options.volume ?? 1, 0, 1),
        });
      };

      const engine = engineRef.current;
      if (engine?.context.state === "running") {
        schedule(engine);
        return;
      }

      void unlock().then((unlocked) => {
        const unlockedEngine = engineRef.current;
        if (unlocked && unlockedEngine) {
          schedule(unlockedEngine);
        }
      });
    },
    [unlock],
  );

  const setMuted = useCallback((nextMuted: boolean) => {
    setMutedState(nextMuted);
  }, []);

  const setVolume = useCallback((nextVolume: number) => {
    setVolumeState(clamp(nextVolume, 0, 1));
  }, []);

  const toggleMuted = useCallback(() => {
    setMutedState((current) => !current);
  }, []);

  useEffect(() => {
    mutedRef.current = muted;
    writeStorage(STORAGE_KEYS.muted, muted ? "1" : "0");
    updateMasterGain(engineRef.current, muted, volumeRef.current);
  }, [muted]);

  useEffect(() => {
    volumeRef.current = volume;
    writeStorage(STORAGE_KEYS.volume, volume.toString());
    updateMasterGain(engineRef.current, mutedRef.current, volume);
  }, [volume]);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return;
    }
    const mediaQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    const handlePreferenceChange = (event: MediaQueryListEvent) => {
      reducedMotionRef.current = event.matches;
    };
    reducedMotionRef.current = mediaQuery.matches;
    mediaQuery.addEventListener("change", handlePreferenceChange);
    return () => mediaQuery.removeEventListener("change", handlePreferenceChange);
  }, []);

  useEffect(() => {
    if (typeof window === "undefined" || isUnlocked) {
      return;
    }
    const handleFirstInteraction = () => {
      void unlock();
    };
    window.addEventListener("pointerdown", handleFirstInteraction, { capture: true });
    window.addEventListener("keydown", handleFirstInteraction, { capture: true });
    return () => {
      window.removeEventListener("pointerdown", handleFirstInteraction, { capture: true });
      window.removeEventListener("keydown", handleFirstInteraction, { capture: true });
    };
  }, [isUnlocked, unlock]);

  useEffect(
    () => () => {
      const engine = engineRef.current;
      engineRef.current = null;
      if (engine && engine.context.state !== "closed") {
        void engine.context.close();
      }
    },
    [],
  );

  const controller = useMemo<GameSfxController>(
    () => ({
      isUnlocked,
      prepareVoid,
      muted,
      play,
      setMuted,
      setVolume,
      toggleMuted,
      unlock,
      volume,
    }),
    [isUnlocked, muted, play, prepareVoid, setMuted, setVolume, toggleMuted, unlock, volume],
  );

  return <GameSfxContext.Provider value={controller}>{children}</GameSfxContext.Provider>;
}

export function useGameSfx(): GameSfxController {
  const controller = useContext(GameSfxContext);
  if (!controller) {
    throw new Error("useGameSfx must be used inside GameSfxProvider");
  }
  return controller;
}

function scheduleCue(engine: AudioEngine, cue: GameSfxCue, settings: CueSettings): void {
  if (settings.signal?.aborted) return;
  const time = engine.context.currentTime + 0.004 + (settings.delay ?? 0);
  const pitch = settings.pitch;
  const volume = settings.volume;
  const variation = centsToRatio((Math.random() - 0.5) * 16);

  switch (cue) {
    case "hover":
      playTone(engine, {
        attack: 0.002,
        duration: 0.052,
        frequency: 760 * pitch * variation,
        gain: 0.09 * volume,
        glideTo: 920 * pitch * variation,
        start: time,
        type: "triangle",
      });
      break;

    case "click":
      playTone(engine, {
        attack: 0.001,
        duration: 0.065,
        frequency: 510 * pitch * variation,
        gain: 0.14 * volume,
        glideTo: 330 * pitch * variation,
        start: time,
        type: "sine",
      });
      playNoise(engine, {
        duration: 0.028,
        frequency: 1800 * pitch,
        gain: 0.035 * volume,
        q: 0.7,
        start: time,
      });
      break;

    case "map-jump":
    case "map-float": {
      const air = cue === "map-float";
      playTone(engine, {
        attack: .009, duration: air ? .24 : .17, type: air ? "sine" : "triangle",
        frequency: (air ? 470 : 270) * pitch, glideTo: (air ? 820 : 910) * pitch,
        start: time, gain: (air ? .049 : .08) * volume,
      });
      break;
    }
    case "map-splash":
    case "map-inhale": {
      const wet = cue === "map-splash";
      for (let i = 0; i < 4; i++) {
        const start = time + i * (wet ? .027 : .066);
        playNoise(engine, {
          duration: wet ? .15 : .225, frequency: wet ? 2600 - i * 390 : 580 + i * 250,
          gain: .033 * volume, q: wet ? .7 : 2.2, start,
        });
        if (wet) playTone(engine, {
          duration: .075, frequency: 390 + i * 75, glideTo: 800 + i * 125,
          start, type: "sine", gain: .036 * volume,
        });
      }
      break;
    }
    case "map-land":
      playTone(engine, {
        attack: .004, duration: .085, type: "sine", frequency: 261 * pitch, glideTo: 98 * pitch,
        start: time, gain: .095 * volume,
      });
      break;

    case "crown-link":
    case "crown-parry": {
      const notes = cue==="crown-link" ? [493.88,740,932.33,1479.98] : [659.25,987.77,1318.51];
      for(const [i,f] of notes.entries()) {
        const delay=cue==="crown-link"?.082:.047;
        playTone(engine,{start:time+delay*i,attack:.003,duration:cue==="crown-link"?.71:.23,
          frequency:f*pitch,glideTo:f*1.008*pitch,gain:.083*volume,type:"sine"});
      }
      break;
    }
    case "crown-apple":
      playTone(engine,{start:time,duration:.39,type:"sine",frequency:910*pitch,glideTo:229*pitch,gain:.061*volume});
      playTone(engine,{start:time+.41,duration:.14,type:"triangle",frequency:184*pitch,glideTo:63*pitch,gain:.17*volume});
      playNoise(engine,{start:time+.414,duration:.085,frequency:1140*pitch,gain:.082*volume});
      break;
    case "crown-wind":
      for(let i=0;i<3;i++) {
        playNoise(engine,{start:time+.14*i,duration:.52,swell:.12,frequency:(372+262*i)*pitch,
          sweepTo:(920-363*i)*pitch,q:1.87,gain:.089*volume});
      }
      break;
    case "crown-root":
      for(let i=0;i<6;i++) {
        const start=time+.052*i;
        playNoise(engine,{start,duration:.115,frequency:(1160-153*i)*pitch,sweepTo:171*pitch,gain:.12*volume});
        playTone(engine,{start,duration:.15,type:"triangle",frequency:(170+i*31)*pitch,glideTo:55*pitch,gain:.071*volume});
      }
      break;
    case "crown-dee":
      for(const [i,f] of [392,494,587,784,698,587].entries()) {
        playTone(engine,{start:time+i*.072,duration:.091,type:"triangle",frequency:f*pitch,glideTo:f*1.41*pitch,gain:.085*volume});
      }
      break;
    case "crown-metal":
      playTone(engine,{start:time,duration:.47,frequency:157*pitch,glideTo:44*pitch,gain:.19*volume,type:"triangle"});
      playNoise(engine,{start:time,duration:.23,frequency:2650*pitch,sweepTo:292*pitch,gain:.13*volume});
      for(const [i,f] of [411,966,1680,2615].entries()) {
        playTone(engine,{start:time,duration:.43-i*.051,frequency:f*pitch,gain:.052*volume,type:"sine"});
      }
      break;
    case "crown-blade":
      playNoise(engine,{start:time,duration:.23,swell:.041,frequency:5430*pitch,sweepTo:360*pitch,q:2,gain:.14*volume});
      playTone(engine,{start:time+.056,duration:.28,frequency:2230*pitch,glideTo:1242*pitch,gain:.043*volume,type:"sine"});
      break;
    case "void-door":
      playTone(engine, { start: time, duration: .82, attack: .02, frequency: 134 * pitch, glideTo: 42 * pitch, gain: .14 * volume });
      playNoise(engine, { start: time, duration: .61, frequency: 620 * pitch, sweepTo: 190 * pitch, gain: .085 * volume });
      break;
    case "story-grab": {
      // A muffled contact and the scrape of cloth under tension.
      playNoise(engine, { start: time, duration: .19, frequency: 880*pitch, sweepTo: 110, gain: .25*volume });
      playTone(engine, { start: time, duration: .23, frequency: 94*pitch, glideTo: 39, gain: .17*volume });
      playNoise(engine, { start: time+.055, swell: .071, duration: .35, frequency: 570*pitch,
        sweepTo: 1770*pitch, gain: .068*volume });
      break;
    }
    case "story-snap": {
      // A dry fracture followed by a few short splinters, before the
      // separate contacts at the hat and mask.
      for (const [delay, hz, level] of [[0,3700,.45],[.013,950,.42],[.043,5900,.18],[.069,2750,.13]]) {
        playNoise(engine, { start: time+delay, duration: .145, frequency: hz*pitch,
          sweepTo: hz*.18, q: .52, gain: level*volume });
      }
      playTone(engine, { start: time+.005, duration: .21, frequency: 179*pitch, glideTo: 49, gain: .13*volume });
      break;
    }
    case "story-clasp": {
      for (const [delay, hz] of [[0,2250],[.034,1170]]) {
        playNoise(engine, { start: time+delay, duration: .091, frequency: hz*pitch, sweepTo: 620, gain: .27*volume });
        playTone(engine, { start: time+delay, duration: .128, frequency: hz*pitch, gain: .025*volume });
      }
      break;
    }
    case "story-roar":
    case "story-wood":
    case "story-knock":
    case "void-fold":
    case "void-unfold":
    case "void-twist": {
      const sample = engine.samples?.get(cue);
      const story = cue.startsWith("story-");
      if (sample) {
        const offset = Math.max(0, settings.offset ?? 0);
        if (offset >= sample.duration) break;
        const source = engine.context.createBufferSource();
        const gain = engine.context.createGain();
        source.buffer = sample;
        source.playbackRate.value = pitch;
        const level = (story ? 1 : cue === "void-twist" ? .135 : .22) * volume;
        gain.gain.value = offset ? 0 : level;
        if (offset) gain.gain.setTargetAtTime(level, time, .012);
        source.connect(gain).connect(engine.master);
        source.start(time, offset);
        const stop = () => {
          gain.gain.setTargetAtTime(0, engine.context.currentTime, .012);
          source.stop(engine.context.currentTime + .06);
        };
        settings.signal?.addEventListener("abort", stop, { once: true });
        source.onended = () => {
          settings.signal?.removeEventListener("abort", stop);
          source.disconnect();
          gain.disconnect();
        };
      } else if (!story) {
        const fold = cue === "void-fold", long = cue === "void-twist";
        playNoise(engine, { start: time, duration: long ? 1.12 : fold ? .21 : .35, swell: long ? .41 : .059,
          frequency: fold ? 2700 : 340, sweepTo: fold ? 135 : 6100, q: 1.1, gain: .29 * volume });
        playTone(engine, { start: time, duration: long ? .98 : .28, attack: .032, frequency: fold ? 288 : 95,
          glideTo: fold ? 36 : 550, gain: .115 * volume });
      }
      break;
    }
    case "void-thorns":
      for (let i = 0; i < 3; i++) {
        const start = time + .086*i;
        playNoise(engine, { start, duration: .34, frequency: 280, sweepTo: 5100, q: 1.07, gain: .195 * volume });
        playTone(engine, { start, duration: .28, frequency: 166 + 45*i, glideTo: 38, gain: .10 * volume });
      }
      break;
    case "void-beam":
      for (const f of [461, 658]) playTone(engine, { start: time, duration: .59, attack: .065, frequency: f,
        glideTo: 48, type: "triangle", gain: .047 * volume });
      playNoise(engine, { start: time, duration: .52, swell: .085, frequency: 4100, sweepTo: 110, gain: .18 * volume });
      break;
    case "void-vortex":
      playNoise(engine, { start: time, duration: 1.09, swell: .31, frequency: 220, sweepTo: 1760, q: 2.6, gain: .19 * volume });
      playTone(engine, { start: time, duration: .91, attack: .14, frequency: 143, glideTo: 32, gain: .103 * volume });
      break;
    case "void-counter":
      for (const f of [727, 1092]) playTone(engine, { start: time, duration: .45, frequency: f, glideTo: f*1.02, gain: .032 * volume });
      break;
    case "void-strike":
    case "void-hit": {
      const hurt = cue === "void-strike";
      playTone(engine, { start: time, duration: .39, frequency: hurt ? 141 : 310, glideTo: hurt ? 38 : 92, gain: .13 * volume });
      playNoise(engine, { start: time, duration: .31, frequency: hurt ? 410 : 2130, sweepTo: 185, gain: .15 * volume });
      if (!hurt) playTone(engine, { start: time + .02, duration: .5, frequency: 872, glideTo: 703, gain: .044 * volume });
      break;
    }
    case "void-break":
      playNoise(engine, { start: time, duration: 2.1, frequency: 1450, sweepTo: 80, swell: .09, gain: .23 * volume });
      for (const f of [110, 164.81, 329.63, 440, 554.36]) {
        playTone(engine, { start: time + f * .001, duration: 2.25, attack: .04, frequency: f, gain: .064 * volume });
      }
      break;
    case "stage-play": {
      const notes = settings.reducedMotion ? [523.25, 783.99] : [523.25, 783.99, 1046.5, 1318.51];
      notes.forEach((note, index) => {
        const last = index === notes.length - 1;
        playTone(engine, {
          attack: 0.003, duration: last ? 0.24 : 0.085, type: "triangle",
          start: time + index * 0.0625, frequency: note * pitch, gain: (last ? 0.085 : 0.07) * volume,
        });
      });
      break;
    }

    case "stage-retry": {
      const notes = settings.reducedMotion ? [659.25, 523.25] : [659.25, 587.33, 523.25];
      notes.forEach((note, i) => playTone(engine, {
        attack: .008, duration: i === notes.length - 1 ? .38 : .15, type: "triangle",
        start: time + i * .145, frequency: note * pitch, gain: .105 * volume,
      }));
      break;
    }

    case "success": {
      const notes = settings.reducedMotion ? [659.25, 987.77] : [659.25, 783.99, 987.77, 1318.51];
      notes.forEach((frequency, index) => {
        playTone(engine, {
          attack: 0.004,
          duration: index === notes.length - 1 ? 0.19 : 0.13,
          frequency: frequency * pitch * variation,
          gain: (index === notes.length - 1 ? 0.105 : 0.085) * volume,
          glideTo: frequency * 1.012 * pitch * variation,
          start: time + index * (settings.reducedMotion ? 0.055 : 0.065),
          type: "triangle",
        });
      });
      break;
    }

    case "turn": {
      const notes = settings.reducedMotion
        ? [587.33, 880]
        : [587.33, 880, 1174.66, 1567.98];
      notes.forEach((frequency, index) => {
        const finalNote = index === notes.length - 1;
        playTone(engine, {
          attack: 0.009,
          duration: finalNote ? 0.42 : 0.2,
          frequency: frequency * pitch,
          gain: (finalNote ? 0.11 : 0.075) * volume,
          glideTo: frequency * 1.006 * pitch,
          start: time + index * 0.092,
          type: index % 2 === 0 ? "sine" : "triangle",
        });
      });
      playNoise(engine, {
        duration: settings.reducedMotion ? 0.08 : 0.28,
        frequency: 5200 * pitch,
        gain: 0.014 * volume,
        q: 1.6,
        start: time + 0.12,
        type: "highpass",
      });
      break;
    }

    case "victory": {
      const notes = settings.reducedMotion
        ? [523.25, 659.25, 783.99, 1046.5]
        : [523.25, 659.25, 783.99, 1046.5, 783.99, 987.77, 1318.51];
      notes.forEach((frequency, index) => {
        const finalNote = index === notes.length - 1;
        playTone(engine, {
          attack: 0.006,
          duration: finalNote ? 0.5 : 0.18,
          frequency: frequency * pitch * variation,
          gain: (finalNote ? 0.14 : 0.1) * volume,
          glideTo: frequency * (finalNote ? 1.018 : 1.008) * pitch * variation,
          start: time + index * (settings.reducedMotion ? 0.09 : 0.105),
          type: index % 2 === 0 ? "triangle" : "sine",
        });
      });
      playNoise(engine, {
        duration: settings.reducedMotion ? 0.16 : 0.42,
        frequency: 3600 * pitch,
        gain: 0.026 * volume,
        q: 1.2,
        start: time + 0.08,
        type: "highpass",
      });
      break;
    }

    case "card":
      playNoise(engine, {
        duration: 0.095,
        frequency: 2400 * pitch,
        gain: 0.055 * volume,
        q: 0.65,
        start: time,
      });
      playTone(engine, {
        attack: 0.002,
        duration: 0.09,
        frequency: 350 * pitch * variation,
        gain: 0.095 * volume,
        glideTo: 550 * pitch * variation,
        start: time + 0.018,
        type: "triangle",
      });
      break;

    case "roulette": {
      const requestedDuration = clamp(settings.duration ?? 0.72, 0.2, 2);
      const duration = settings.reducedMotion ? Math.min(requestedDuration, 0.25) : requestedDuration;
      const tickCount = settings.reducedMotion ? 4 : Math.round(clamp(duration * 18, 8, 24));
      for (let index = 0; index < tickCount; index += 1) {
        const progress = tickCount === 1 ? 1 : index / (tickCount - 1);
        const offset = duration * Math.pow(progress, 1.55);
        const frequency = (index % 2 === 0 ? 440 : 554.37) * pitch * variation;
        playTone(engine, {
          attack: 0.001,
          duration: 0.032,
          frequency,
          gain: (0.055 + progress * 0.035) * volume,
          glideTo: frequency * 0.93,
          start: time + offset,
          type: "triangle",
        });
      }
      playTone(engine, {
        attack: 0.003,
        duration: 0.12,
        frequency: 880 * pitch * variation,
        gain: 0.08 * volume,
        glideTo: 1046.5 * pitch * variation,
        start: time + duration + 0.018,
        type: "sine",
      });
      break;
    }

    case "token":
      playTone(engine, {
        attack: 0.002,
        duration: 0.11,
        frequency: 520 * pitch * variation,
        gain: 0.12 * volume,
        glideTo: 610 * pitch * variation,
        start: time,
        type: "triangle",
      });
      playTone(engine, {
        attack: 0.003,
        duration: 0.1,
        frequency: 1040 * pitch * variation,
        gain: 0.052 * volume,
        glideTo: 1220 * pitch * variation,
        start: time + 0.025,
        type: "sine",
      });
      break;

    case "modal-open":
      playTone(engine, {
        attack: 0.004,
        duration: 0.14,
        frequency: 420 * pitch * variation,
        gain: 0.085 * volume,
        glideTo: 620 * pitch * variation,
        start: time,
        type: "triangle",
      });
      playTone(engine, {
        attack: 0.004,
        duration: 0.12,
        frequency: 840 * pitch * variation,
        gain: 0.045 * volume,
        glideTo: 1040 * pitch * variation,
        start: time + 0.035,
        type: "sine",
      });
      break;

    case "modal-close":
      playTone(engine, {
        attack: 0.003,
        duration: 0.13,
        frequency: 660 * pitch * variation,
        gain: 0.085 * volume,
        glideTo: 390 * pitch * variation,
        start: time,
        type: "triangle",
      });
      break;

    case "error":
      playTone(engine, {
        attack: 0.006,
        duration: settings.reducedMotion ? 0.13 : 0.2,
        frequency: 294 * pitch * variation,
        gain: 0.095 * volume,
        glideTo: 233 * pitch * variation,
        start: time,
        type: "triangle",
      });
      if (!settings.reducedMotion) {
        playTone(engine, {
          attack: 0.004,
          duration: 0.13,
          frequency: 277 * pitch * variation,
          gain: 0.055 * volume,
          glideTo: 220 * pitch * variation,
          start: time + 0.085,
          type: "sine",
        });
      }
      break;
  }
}

function playTone(engine: AudioEngine, options: ToneOptions): void {
  const oscillator = engine.context.createOscillator();
  const envelope = engine.context.createGain();
  const attack = Math.min(options.attack ?? 0.003, options.duration * 0.4);
  const peakAt = options.start + attack;
  const endAt = options.start + options.duration;

  oscillator.type = options.type ?? "sine";
  oscillator.frequency.setValueAtTime(Math.max(20, options.frequency), options.start);
  if (options.glideTo) {
    oscillator.frequency.exponentialRampToValueAtTime(Math.max(20, options.glideTo), endAt);
  }

  envelope.gain.setValueAtTime(MIN_GAIN, options.start);
  envelope.gain.exponentialRampToValueAtTime(Math.max(MIN_GAIN, options.gain), peakAt);
  envelope.gain.exponentialRampToValueAtTime(MIN_GAIN, endAt);

  oscillator.connect(envelope);
  envelope.connect(engine.master);
  oscillator.start(options.start);
  oscillator.stop(endAt + 0.01);
  oscillator.addEventListener(
    "ended",
    () => {
      oscillator.disconnect();
      envelope.disconnect();
    },
    { once: true },
  );
}

function getNoiseBuffer(engine: AudioEngine): AudioBuffer {
  if (engine.noise) return engine.noise;
  const sampleCount = Math.max(1, Math.ceil(engine.context.sampleRate * 2));
  const buffer = engine.context.createBuffer(1, sampleCount, engine.context.sampleRate);
  const samples = buffer.getChannelData(0);
  let previous = 0;
  for (let index = 0; index < sampleCount; index += 1) {
    const white = Math.random() * 2 - 1;
    previous = previous * 0.35 + white * 0.65;
    samples[index] = previous;
  }
  engine.noise = buffer;
  return buffer;
}

function playNoise(engine: AudioEngine, options: NoiseOptions): void {
  const buffer = getNoiseBuffer(engine);
  const source = engine.context.createBufferSource();
  const filter = engine.context.createBiquadFilter();
  const envelope = engine.context.createGain();
  const endAt = options.start + options.duration;

  source.buffer = buffer;
  source.loop = true;
  const maxOffset = Math.max(0, buffer.duration - Math.min(options.duration, buffer.duration));
  const offset = maxOffset > 0 ? Math.random() * maxOffset : 0;
  filter.type = options.type ?? "bandpass";
  filter.frequency.setValueAtTime(options.frequency, options.start);
  if (options.sweepTo) filter.frequency.exponentialRampToValueAtTime(options.sweepTo, endAt);
  filter.Q.value = options.q ?? 0.8;
  envelope.gain.setValueAtTime(MIN_GAIN, options.start);
  if (options.swell) envelope.gain.linearRampToValueAtTime(Math.max(MIN_GAIN, options.gain), options.start + options.swell);
  else envelope.gain.exponentialRampToValueAtTime(Math.max(MIN_GAIN, options.gain), options.start + .003);
  envelope.gain.exponentialRampToValueAtTime(MIN_GAIN, endAt);

  source.connect(filter);
  filter.connect(envelope);
  envelope.connect(engine.master);
  source.start(options.start, offset);
  source.stop(endAt + 0.006);
  source.addEventListener(
    "ended",
    () => {
      source.disconnect();
      filter.disconnect();
      envelope.disconnect();
    },
    { once: true },
  );
}

function updateMasterGain(engine: AudioEngine | null, muted: boolean, volume: number): void {
  if (!engine || engine.context.state === "closed") {
    return;
  }
  const now = engine.context.currentTime;
  const target = muted ? 0 : masterGainForVolume(volume);
  engine.master.gain.cancelScheduledValues(now);
  engine.master.gain.setValueAtTime(engine.master.gain.value, now);
  engine.master.gain.linearRampToValueAtTime(target, now + MASTER_RAMP_SECONDS);
}

function getAudioContextConstructor(): typeof AudioContext | null {
  if (typeof window === "undefined") {
    return null;
  }
  const withWebkit = window as typeof window & { webkitAudioContext?: typeof AudioContext };
  return window.AudioContext ?? withWebkit.webkitAudioContext ?? null;
}

function readStoredMuted(): boolean {
  return readStorage(STORAGE_KEYS.muted) === "1";
}

function masterGainForVolume(volume: number): number {
  return clamp(volume, 0, 1) * MAX_MASTER_GAIN;
}

function readStoredVolume(): number {
  const storedValue = readStorage(STORAGE_KEYS.volume);
  if (storedValue === null) {
    writeStorage(STORAGE_KEYS.volumeDefaultVersion, VOLUME_DEFAULT_VERSION);
    return DEFAULT_VOLUME;
  }
  const stored = Number(storedValue);
  const storedDefaultVersion = readStorage(STORAGE_KEYS.volumeDefaultVersion);
  if (storedDefaultVersion === null && stored === LEGACY_DEFAULT_VOLUME) {
    writeStorage(STORAGE_KEYS.volumeDefaultVersion, VOLUME_DEFAULT_VERSION);
    return DEFAULT_VOLUME;
  }

  writeStorage(STORAGE_KEYS.volumeDefaultVersion, VOLUME_DEFAULT_VERSION);
  return Number.isFinite(stored) ? clamp(stored, 0, 1) : DEFAULT_VOLUME;
}

function readReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

function readStorage(key: string): string | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // The current session still keeps its audio preferences in React state.
  }
}

function clamp(value: number, minimum: number, maximum: number): number {
  if (!Number.isFinite(value)) {
    return minimum;
  }
  return Math.min(maximum, Math.max(minimum, value));
}

function centsToRatio(cents: number): number {
  return Math.pow(2, cents / 1200);
}
