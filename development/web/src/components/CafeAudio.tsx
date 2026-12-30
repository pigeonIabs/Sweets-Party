import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { BOSS_MUSIC, MusicDeck, type BossStage } from "../lib/musicDeck";
import bossAlbum from "../cottage/art/boss-album.webp";
import { loopLabel } from "../cottage/songSheet";
import "./CafeAudio.css";

export type { BossStage };
const DEFAULT_VOLUME = 0.18;
const CROSSFADE_SECONDS = 0.18;

const STORAGE_KEYS = {
  loop: "kirby-sweets:cafe-audio-loop",
  muted: "kirby-sweets:cafe-audio-muted",
  track: "kirby-sweets:cafe-audio-track",
  volume: "kirby-sweets:cafe-audio-volume",
} as const;

type CafeAlbumId = "cafe-1" | "cafe-2" | "jazz" | "boss";

interface CafeAlbum {
  id: CafeAlbumId;
  title: string;
  label: string;
  art: string;
}

const CAFE_ALBUMS: readonly CafeAlbum[] = [
  { id: "cafe-1", title: "The Sound of Kirby Café", label: "Café 1", art: "/cafe/sound-of-kirby-cafe-1.jpg" },
  { id: "cafe-2", title: "The Sound of Kirby Café 2", label: "Café 2", art: "/cafe/sound-of-kirby-cafe-2.jpg" },
  { id: "jazz", title: "The Sound of Kirby Café Jazz Style", label: "Jazz", art: "/cafe/sound-of-kirby-cafe-jazz.jpg" },
  { id: "boss", title: "Boss Themes", label: "Boss Themes", art: bossAlbum },
] as const;

export interface CafeTrack {
  id: string;
  title: string;
  artist: string;
  src: string;
  album: CafeAlbumId;
  stage?: BossStage;
}

export const CAFE_TRACKS: readonly CafeTrack[] = [
  {
    id: "fresh-green-cafe-terrace",
    title: "Fresh Green Café Terrace / Green Greens",
    artist: "Hirokazu Ando",
    src: "/audio/fresh-green-cafe-terrace.ogg",
    album: "cafe-1",
  },
  {
    id: "tomorrows-tea-times",
    title: "Tomorrow's Tea Times",
    artist: "Hirokazu Ando",
    src: "/audio/tomorrows-tea-times.ogg",
    album: "cafe-2",
  },
  {
    id: "green-warmth",
    title: "GREEN WARMTH",
    artist: "Yuuta Ogasawara",
    src: "/audio/green-warmth.ogg",
    album: "cafe-2",
  },
  {
    id: "in-a-fluffy-paradise",
    title: "In a Fluffy Paradise",
    artist: "Megumi Ohara",
    src: "/audio/in-a-fluffy-paradise.ogg",
    album: "cafe-1",
  },
  {
    id: "a-tranquil-oasis",
    title: "A Tranquil Oasis",
    artist: "Shogo Sakai",
    src: "/audio/a-tranquil-oasis.ogg",
    album: "cafe-1",
  },
  {
    id: "sunset-tower",
    title: "Sunset Tower",
    artist: "Hirokazu Ando",
    src: "/audio/sunset-tower.ogg",
    album: "cafe-1",
  },
  {
    id: "starry-twilight-cafe",
    title: "Starry Twilight Café",
    artist: "Megumi Ohara",
    src: "/audio/starry-twilight-cafe.ogg",
    album: "cafe-2",
  },
  {
    id: "memories-of-the-flowers-fragrance",
    title: "Memories of the Flower's Fragrance",
    artist: "Hirokazu Ando",
    src: "/audio/memories-of-the-flowers-fragrance.ogg",
    album: "cafe-2",
  },
  {
    id: "another-day-and-another-dream",
    title: "Another Day and Another Dream",
    artist: "Yuki Shimooka",
    src: "/audio/another-day-and-another-dream.ogg",
    album: "cafe-2",
  },
  {
    id: "wavering-feelings-in-the-mirror",
    title: "Wavering Feelings in the Mirror",
    artist: "Jun Ishikawa",
    src: "/audio/wavering-feelings-in-the-mirror.ogg",
    album: "jazz",
  },
  {
    id: "amber-colored-royal-apple-tea",
    title: "Amber-Colored Royal Apple Tea",
    artist: "Yuko Komiyama",
    src: "/audio/amber-colored-royal-apple-tea.ogg",
    album: "jazz",
  },
  {
    id: "under-that-mistletoe",
    title: "Under That Mistletoe",
    artist: "Yuko Komiyama",
    src: "/audio/under-that-mistletoe.ogg",
    album: "jazz",
  },
  ...(["grove", "summit", "void"] as const).map(stage => {
    const { id, title, album, src } = BOSS_MUSIC[stage];
    return { id, title, artist: album, album: "boss" as const, src, stage };
  }),
] as const;

// Keep the songbook's track numbers for manual selection and skipping.
const autoplayTracks = CAFE_TRACKS.flatMap((track, index) => track.album === "boss" ? [] : [index]);

export interface CafeAudioController {
  currentTrack: CafeTrack;
  currentTrackIndex: number;
  loop: boolean;
  muted: boolean;
  playing: boolean;
  loading: number | null;
  error: string;
  nextTrack: () => void;
  preloadTrack: (trackIndex: number) => void;
  previousTrack: () => void;
  selectTrack: (trackIndex: number) => void;
  setLoop: (loop: boolean) => void;
  setVolume: (volume: number) => void;
  toggleMuted: () => void;
  togglePlaying: () => void;
  volume: number;
}

type SoundSettings = { muted: boolean; volume: number; loop: boolean; voidCombat: boolean };
type MusicSettings = Pick<CafeAudioController, "muted" | "volume" | "toggleMuted" | "setVolume"> & { voidCombat: boolean };
const MusicContext = createContext<MusicSettings | null>(null);

// Both controls drive one player. Settings never needs permission to skip a
// locked track, and changing a level never restarts the current bar of music.
export function MusicSettingsProvider({ children, voidCombat }: { children: ReactNode; voidCombat: boolean }) {
  const [muted, setMuted] = useState(readStoredMuted);
  const [volume, setVolume] = useState(readStoredVolume);
  const value = useMemo<MusicSettings>(() => ({
    muted, volume, voidCombat,
    toggleMuted: () => setMuted(previous => !previous),
    setVolume: next => setVolume(clampVolume(next)),
  }), [muted, volume, voidCombat]);
  return <MusicContext.Provider value={value}>{children}</MusicContext.Provider>;
}

function useMusicSettings() {
  const settings = useContext(MusicContext);
  if (!settings) throw new Error("MusicSettingsProvider is missing.");
  return settings;
}
type Bookmark = { index: number; offset: number; resume: boolean | null };

function mediaAction(action: MediaSessionAction, handler: MediaSessionActionHandler | null) {
  try {
    navigator.mediaSession?.setActionHandler(action, handler);
  } catch {
    // Browser support varies by Media Session action.
  }
}

function announce(track: CafeTrack) {
  if (!navigator.mediaSession || typeof MediaMetadata === "undefined") return;
  const album = CAFE_ALBUMS.find(entry => entry.id === track.album)!;
  navigator.mediaSession.metadata = new MediaMetadata({
    title: track.title,
    artist: track.stage ? "Sweets Party" : track.artist,
    album: track.stage ? track.artist : album.title,
    artwork: [{ src: album.art }],
  });
}

// The saved selection belongs to the jukebox. A fight can temporarily take
// over both speakers without writing its score or position to the playlist.
function openPlayer(
  arena: BossStage | undefined,
  locked: boolean,
  bookmark: Bookmark,
  initial: SoundSettings,
  onTrack: (index: number) => void,
  onPlaying: (playing: boolean) => void,
  onLoading: (index: number | null) => void,
  onError: (message: string) => void,
) {
  const override = arena && CAFE_TRACKS.find(song => song.stage === arena);
  const current = () => override || CAFE_TRACKS[bookmark.index];
  let settings = initial;
  let disposed = false;
  let started = false;
  let active = 0;
  let mix = 0;
  let animation = 0;
  let request = 0;
  let pending: number | null = null;

  function updatePlaying() {
    if (disposed) return;
    const playing = decks.some(deck => !deck.paused);
    started ||= playing;
    onPlaying(playing);
  }
  function slot(index: number) {
    return new MusicDeck(updatePlaying, () => {
      const deck = decks[index];
      if (disposed || locked || settings.loop || deck.paused || active !== index || pending !== null) return;
      if (deck.remaining <= CROSSFADE_SECONDS + .2) void choose(nextAutoplayTrack());
      else if (deck.remaining <= CROSSFADE_SECONDS + 20) preload(nextAutoplayTrack());
    }, () => {
      if (!disposed && !locked && !settings.loop && active === index && pending === null) void choose(nextAutoplayTrack());
    });
  }
  const decks = [slot(0), slot(1)];

  function levels(next: SoundSettings) {
    settings = next;
    decks.forEach((deck, index) => {
      deck.voidCombat = settings.voidCombat;
      deck.muted = settings.muted;
      deck.volume = clampVolume(settings.volume * (index === active ? 1 - mix : mix));
      deck.loop = index === active && (locked || settings.loop);
    });
  }
  function remember(index: number) {
    bookmark.index = index;
    bookmark.offset = 0;
    onTrack(index);
    if (autoplayTracks.includes(index)) writeStorage(STORAGE_KEYS.track, current().id);
    announce(current());
  }
  function nextAutoplayTrack() {
    return autoplayTracks.find(index => index > bookmark.index) ?? autoplayTracks[0];
  }
  function skip(step: number) {
    void choose(((pending ?? bookmark.index) + step + CAFE_TRACKS.length) % CAFE_TRACKS.length);
  }
  function preload(index: number) {
    if (!locked && pending === null && index !== bookmark.index && CAFE_TRACKS[index]) {
      // A failed speculative load is retried by play() on selection.
      void decks[1 - active].preload(CAFE_TRACKS[index]).catch(() => {});
    }
  }
  function cancelMix() {
    request++;
    cancelAnimationFrame(animation);
    pending = null;
    onLoading(null);
    decks[1 - active].pause();
    mix = 0;
    levels(settings);
  }
  function settleHiddenMix() {
    // A background tab can suspend animation frames during a crossfade.
    if (document.hidden && mix > 0) cancelMix();
  }
  function pause() {
    listen(false);
    bookmark.resume = false;
    cancelMix();
    decks[active].pause();
    updatePlaying();
  }
  function listen(enabled: boolean) {
    if (enabled) {
      window.addEventListener("pointerdown", unlock, true);
      window.addEventListener("keydown", unlock, true);
    } else {
      window.removeEventListener("pointerdown", unlock, true);
      window.removeEventListener("keydown", unlock, true);
    }
  }
  function unlock() {
    void MusicDeck.unlock().catch(() => {});
    void start();
  }
  async function start() {
    if (disposed) return;
    listen(false);
    cancelMix();
    const id = request;
    const deck = decks[active];
    deck.prepare(current());
    onError("");
    if (!locked && current().stage) onLoading(bookmark.index);
    try {
      await deck.play();
      if (disposed || id !== request) return;
      announce(current());
      updatePlaying();
    } catch (error) {
      if (disposed || id !== request) return;
      if (error instanceof DOMException && error.name === "NotAllowedError") listen(true);
      else if (!locked) onError("Couldn’t play this track. Press Play to retry.");
    } finally {
      if (!disposed && id === request) onLoading(null);
    }
  }

  async function choose(index: number) {
    if (disposed || locked || !CAFE_TRACKS[index]) return;
    listen(false);
    cancelMix();
    onError("");
    if (index === bookmark.index) {
      if (decks[active].paused) await start();
      return;
    }
    if (decks[active].paused) {
      decks[active].prepare(CAFE_TRACKS[index]);
      decks[active].currentTime = 0;
      remember(index);
      await start();
      return;
    }

    // Keep the old track audible while the new one loads or synthesizes.
    // A newer skip or Pause invalidates this request, including its fade.
    const id = request;
    const incoming = decks[1 - active];
    pending = index;
    onLoading(index);
    incoming.prepare(CAFE_TRACKS[index]);
    incoming.currentTime = 0;
    incoming.loop = settings.loop;
    try {
      await incoming.play();
    } catch {
      if (!disposed && request === id) {
        cancelMix();
        onError("Couldn’t play this track. Choose it again to retry.");
      }
      return;
    }
    if (disposed || request !== id) return;
    active = 1 - active;
    mix = 1;
    levels(settings);
    remember(index);
    onLoading(null);
    const began = performance.now();
    function fade(time: number) {
      if (disposed || request !== id) return;
      mix = clampVolume(1 - (time - began) / (CROSSFADE_SECONDS * 1000));
      levels(settings);
      if (mix > 0) animation = requestAnimationFrame(fade);
      else cancelMix();
    }
    if (document.hidden) cancelMix();
    else animation = requestAnimationFrame(fade);
  }

  levels(settings);
  onError("");
  onPlaying(false);
  onLoading(null);
  if (bookmark.resume !== null) {
    decks[active].prepare(current());
    if (!locked) decks[active].currentTime = bookmark.offset;
    announce(current());
  }
  if (bookmark.resume) void start();
  else if (bookmark.resume === null) listen(true);
  document.addEventListener("visibilitychange", settleHiddenMix);
  mediaAction("play", unlock);
  mediaAction("pause", pause);
  mediaAction("nexttrack", locked ? null : () => skip(1));
  mediaAction("previoustrack", locked ? null : () => skip(-1));

  return {
    levels, preload, choose, skip,
    toggle() {
      if (!decks[active].paused || decks[active].pending || pending !== null) pause();
      else void start();
    },
    close() {
      disposed = true;
      listen(false);
      document.removeEventListener("visibilitychange", settleHiddenMix);
      if (started) bookmark.resume = decks.some(deck => !deck.paused || deck.pending);
      if (!locked) bookmark.offset = decks[active].currentTime;
      cancelAnimationFrame(animation);
      for (const deck of decks) deck.dispose();
      for (const action of ["play", "pause", "nexttrack", "previoustrack"] as const) mediaAction(action, null);
    },
  };
}

export function useCafeAudio(arena?: BossStage, locked = !!arena): CafeAudioController {
  const {muted, volume, voidCombat, setVolume, toggleMuted} = useMusicSettings();
  const [loop, setLoop] = useState(readStoredLoop);
  const [index, setIndex] = useState(readStoredTrack);
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState<number | null>(null);
  const [error, setError] = useState("");
  const player = useRef<ReturnType<typeof openPlayer> | null>(null);
  const bookmark = useRef<Bookmark>({ index, offset: 0, resume: null });
  const settings = useRef({ muted, volume, loop, voidCombat });

  useEffect(() => {
    settings.current = { muted, volume, loop, voidCombat };
    player.current?.levels(settings.current);
  }, [muted, volume, loop, voidCombat]);

  useEffect(() => {
    writeStorage(STORAGE_KEYS.muted, muted ? "1" : "0");
    writeStorage(STORAGE_KEYS.volume, String(volume));
    writeStorage(STORAGE_KEYS.loop, loop ? "1" : "0");
  }, [muted, volume, loop]);

  useEffect(() => {
    player.current = openPlayer(arena, locked, bookmark.current, settings.current, setIndex, setPlaying, setLoading, setError);
    return () => {
      player.current?.close();
      player.current = null;
    };
  }, [arena, locked]);

  return {
    currentTrack: CAFE_TRACKS[index], currentTrackIndex: index,
    playing, muted, volume, loop, loading, error,
    setLoop, setVolume, toggleMuted,
    togglePlaying: () => player.current?.toggle(),
    preloadTrack: index => player.current?.preload(index),
    selectTrack: index => { void player.current?.choose(index); },
    nextTrack: () => player.current?.skip(1),
    previousTrack: () => player.current?.skip(-1),
  };
}

export function MusicNote() {
  return <i className="music-glyph music-note" aria-hidden="true" />;
}

export function SpeakerIcon({ muted }: { muted: boolean }) {
  return <i className={muted ? "music-glyph music-muted" : "music-glyph music-speaker"} aria-hidden="true" />;
}

type VolumeControl = Pick<MusicSettings, "muted" | "volume" | "toggleMuted" | "setVolume">;

function SoundLevel({music, muted, volume, toggleMuted, setVolume}: VolumeControl & {music?: boolean}) {
  const label = music ? "music" : "sound effects";
  const action = (muted ? "Unmute " : "Mute ") + label;
  const percent = Math.round(volume * 100) + "%";
  return <div className="starry-row starry-line starry-sound">
    <button type="button" aria-pressed={muted} className="starry-title"
      aria-label={action} title={action} onClick={toggleMuted}>
      <SpeakerIcon muted={muted} /> {music ? "Music" : "Effects"}
    </button>
    <input aria-label={music ? "Music volume" : "Sound effects volume"} disabled={muted}
      max="1" min="0" step={music ? 0.01 : 0.02} type="range" value={volume}
      style={{ "--volume": percent } as CSSProperties}
      aria-valuetext={percent} onChange={event => setVolume(event.currentTarget.valueAsNumber)} />
    <output>{percent}</output>
  </div>;
}

export function SoundSettingsControls(effects: VolumeControl) {
  const music = useMusicSettings();
  return <>
    <SoundLevel music {...music} />
    <SoundLevel {...effects} />
  </>;
}

type PlayerProps = {
  audio: CafeAudioController;
  ready: boolean;
  fallback: boolean;
  onBack: () => void;
};

export function JukeboxControls({ audio, ready, fallback, onBack }: PlayerProps) {
  const [library, setLibrary] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const track = audio.currentTrack;
  const number = "Track " + String(audio.currentTrackIndex + 1).padStart(2, "0");
  const slip = audio.loading != null ? CAFE_TRACKS[audio.loading] : track;
  const album = CAFE_ALBUMS.find(item => item.id === slip.album)!;
  const level = Math.round(audio.volume * 100);
  const playing = audio.playing || audio.loading != null;
  const play = playing ? "Pause music" : "Play music";
  const mute = audio.muted ? "Unmute music" : "Mute music";
  const mode = loopLabel(audio.loop);

  useLayoutEffect(() => {
    const panel = dialog.current!;
    panel.showModal();
    return () => panel.close();
  }, []);

  // The two clear hit targets follow the gilt keys. Their stars and
  // lettering are painted on the actual 3D surfaces by the room renderer.
  return <dialog ref={dialog} className="jukebox" aria-label="Jukebox"
    data-arrived={ready} data-flat={fallback || undefined}
    onKeyDown={event => event.stopPropagation()}
    onCancel={event => { event.preventDefault(); onBack(); }}>
    <button type="button" className="room-ticket jukebox-back" onClick={onBack}>
      <i aria-hidden="true" className="music-back" /> Back
    </button>
    <div className="jukebox-controls" inert={!ready}>
      <div className="jukebox-face">
        <button type="button" className="jukebox-key jukebox-track" title="Choose a track"
          aria-label={number + " · Choose a track"} aria-haspopup="dialog" aria-expanded={library}
          onClick={() => setLibrary(true)}>
          {fallback && number}
        </button>
        <button type="button" className="jukebox-key jukebox-mode" aria-label="Loop track"
          aria-pressed={audio.loop} title={audio.loop ? "Turn off loop and resume café autoplay" : "Loop this track"}
          onClick={() => audio.setLoop(!audio.loop)}>
          {fallback && mode}
        </button>
      </div>
      <div className="jukebox-console">
        <button type="button" className="song-slip" title="Choose a track" aria-haspopup="dialog"
          aria-label={"Choose a track. " + slip.title + " · " + slip.artist}
          onClick={() => setLibrary(true)}>
          <img src={album.art} alt="" draggable={false} />
          <span><strong>{slip.title}</strong><small>{audio.error || (audio.loading != null ? "Loading…" : slip.artist)}</small></span>
          <i aria-hidden="true" className="song-index" />
        </button>
        <div className="music-transport" role="group" aria-label="Playback">
          <button className="room-ticket" aria-label="Previous track" title="Previous track" onClick={audio.previousTrack} type="button">
            <i className="music-glyph music-skip music-previous" aria-hidden="true" />
          </button>
          <button className="room-ticket berry-ticket" aria-label={play} title={play} onClick={audio.togglePlaying} type="button">
            <i className={playing ? "music-glyph music-pause" : "music-glyph music-play"} aria-hidden="true" />
          </button>
          <button className="room-ticket" aria-label="Next track" title="Next track" onClick={audio.nextTrack} type="button">
            <i className="music-glyph music-skip" aria-hidden="true" />
          </button>
        </div>
        <div className="music-level">
          <button className="room-ticket" aria-label={mute} aria-pressed={audio.muted} title={mute} onClick={audio.toggleMuted} type="button">
            <SpeakerIcon muted={audio.muted} />
          </button>
          <input aria-label="Music volume" aria-valuetext={level + " percent"} min="0" max="1" step="0.01" type="range"
            style={{ "--volume": level + "%" } as CSSProperties} value={audio.volume}
            onChange={event => audio.setVolume(event.currentTarget.valueAsNumber)} />
          <output>{level}%</output>
        </div>
      </div>
      <span className="visually-hidden" role="status">
        {audio.error || (audio.loading != null ? "Loading" : audio.muted ? "Muted" : audio.playing ? "Now playing" : "Paused")} {slip.title} · {slip.artist}. {mode}.
      </span>
    </div>
    {library && <Songbook audio={audio} onClose={() => setLibrary(false)} />}
  </dialog>;
}

function Songbook({ audio, onClose }: { audio: CafeAudioController; onClose: () => void }) {
  const book = useRef<HTMLDialogElement>(null);
  function findAlbum(id: CafeAlbumId) {
    const page = book.current?.querySelector<HTMLElement>("#songs-" + id);
    page?.focus({ preventScroll: true });
    page?.scrollIntoView({ block: "start" });
  }

  useLayoutEffect(() => {
    const panel = book.current!;
    panel.showModal();
    const current = panel.querySelector<HTMLButtonElement>("[aria-current=true]");
    current?.focus({ preventScroll:true });
    current?.closest("section")?.scrollIntoView({ block:"start" });
    current?.scrollIntoView({ block:"nearest" });
    return () => panel.close();
  }, []);

  return <dialog ref={book} className="songbook" aria-labelledby="songbook-title"
    onCancel={event => { event.stopPropagation(); event.preventDefault(); onClose(); }}
    onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
    <div className="songbook-pages">
      <header>
        <h2 id="songbook-title"><MusicNote /> Choose a track</h2>
        <button type="button" className="room-ticket" onClick={onClose}>Back</button>
        <nav className="songbook-index" aria-label="Jump to album">
          {CAFE_ALBUMS.map(album => (
            <button type="button" key={album.id} aria-controls={"songs-" + album.id}
              onClick={() => findAlbum(album.id)}>{album.label}</button>
          ))}
        </nav>
      </header>
      <div className="songbook-records">
        {CAFE_ALBUMS.map(album => (
          <section key={album.id} id={"songs-" + album.id} tabIndex={-1} aria-labelledby={"album-" + album.id}>
            <h3 id={"album-" + album.id}><img src={album.art} alt="" draggable={false} />{album.title}</h3>
            {CAFE_TRACKS.map((song,index) => {
              if (song.album !== album.id) return null;
              const selected = index === audio.currentTrackIndex;
              return <button key={song.id} type="button" aria-current={selected || undefined}
                onClick={() => { audio.selectTrack(index); onClose(); }}
                onFocus={() => audio.preloadTrack(index)}
                onPointerEnter={() => audio.preloadTrack(index)}>
                <b>{String(index + 1).padStart(2, "0")}</b>
                <span><strong>{song.title}</strong><small>{song.artist}</small></span>
                {selected && <MusicNote />}
              </button>;
            })}
          </section>
        ))}
      </div>
    </div>
  </dialog>;
}

function readStoredMuted(): boolean {
  return readStorage(STORAGE_KEYS.muted) === "1";
}

function readStoredLoop(): boolean {
  return readStorage(STORAGE_KEYS.loop) === "1";
}

function readStoredVolume(): number {
  const storedValue = readStorage(STORAGE_KEYS.volume);
  if (storedValue === null) {
    return DEFAULT_VOLUME;
  }
  const stored = Number(storedValue);
  return Number.isFinite(stored) ? clampVolume(stored) : DEFAULT_VOLUME;
}

function readStoredTrack(): number {
  const storedValue = readStorage(STORAGE_KEYS.track);
  if (storedValue === null) return autoplayTracks[0];
  const storedById = CAFE_TRACKS.findIndex((track) => track.id === storedValue);
  const index = storedById >= 0 ? storedById : Number.parseInt(storedValue, 10);
  return autoplayTracks.includes(index) ? index : autoplayTracks[0];
}

function readStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Preferences remain available in React state for the current session.
  }
}

function clampVolume(volume: number): number {
  if (!Number.isFinite(volume)) {
    return DEFAULT_VOLUME;
  }
  return Math.min(1, Math.max(0, volume));
}
