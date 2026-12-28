import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { DEFAULT_AI_DIFFICULTY, normalizeAiDifficulty } from "../game/aiConfig";
import { characterTokenArt, playerBoardArtForSeat } from "../game/assets";
import {
  BOARD_COLOR_OPTIONS, CHARACTER_TOKEN_OPTIONS, PROFILE_FLAME_OPTIONS,
  boardColorLabel, characterTokenLabel, defaultBoardColorForSeat, defaultCharacterForSeat,
} from "../game/customization";
import { RECIPE_LIBRARY } from "../game/data";
import { maxPlayerCountForMode, type LobbySeatCustomization } from "../game/logic";
import type { SoloProgress } from "../game/soloExperience";
import { canWear } from "../game/souvenirs";
import { CaseButton, WornPin } from "../campaign/Prizes";
import { lockHint, useSouvenirs } from "../campaign/wardrobe";
import type { AiDifficulty, BoardColor, CharacterTokenId, GameMode, ProfileFlame, RoomMember, RoomState } from "../game/types";
import type { RoomStore } from "../lib/roomStore";
import { createProfileAvatarFromFile, profileAvatarFromPreset, type ProfileAvatar } from "./profileAvatar";
import { SoulMelterExAvatarFlames } from "./SoulMelterExAvatarFlames";
import bakers from "./waddle-dee-petit.webp";
import "./TableSeats.css";

export const FREE_PLAY_RIVALS: readonly CharacterTokenId[] = [
  "bandana", "meta", "dedede", "magolor", "susie", "rick", "coo",
];
const boardOrder: readonly BoardColor[] = [
  "pink", "teal", "yellow", "green", "orange", "blue", "lime", "royal-purple", "red", "emerald", "fuchsia",
];
const tableColors = boardOrder.map(id => BOARD_COLOR_OPTIONS.find(option => option.id === id)!);

type SeatChange = LobbySeatCustomization & { aiDifficulty?: AiDifficulty; chefName?: string };
type PreviewLevel = (level: AiDifficulty | null) => void;

interface TableProps {
  room: RoomState;
  busy: boolean;
  chefName: string;
  onChefNameChange: (name: string) => void;
  progress: SoloProgress;
  avatar: ProfileAvatar;
  flame: ProfileFlame | null;
  onAvatarChange: (avatar: ProfileAvatar) => boolean;
  onFlameChange: (flame: ProfileFlame | null) => void;
  onUpdate: (change: (store: RoomStore) => Promise<RoomState>, live?: boolean) => Promise<boolean>;
  onStart: () => Promise<void>;
  renderDifficulty: (level: AiDifficulty, name: string, change: (level: AiDifficulty) => Promise<void>,
    mixed: boolean, onPreview: PreviewLevel) => ReactNode;
}

const paths = {
  edit: "M4 20l4-1L20 7l-3-3L5 16zM14 7l3 3",
  check: "m4 12 5 5L20 6",
  start: "M5 12h14m-6-6 6 6-6 6",
  close: "M5 5l14 14M19 5 5 19",
  star: "M12 2l3.1 6.2L22 9.3l-5 4.9 1.2 6.8-6.2-3.2L5.8 21 7 14.2 2 9.3l6.9-1.1Z",
};

function Icon({ name }: { name: keyof typeof paths }) {
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill={name === "star" ? "currentColor" : "none"}>
    <path d={paths[name]} />
  </svg>;
}

const defaultName = (id: CharacterTokenId) => id === "bandana" ? "Bandana Dee" : characterTokenLabel(id);
const nameTaken = (others: RoomMember[], name: string) => {
  const key = name.trim().toLocaleLowerCase();
  return others.some(other => other.controller === "ai" && (
    other.displayName.trim().toLocaleLowerCase() === key ||
    (!other.cpuName && other.avatarCharacter === "bandana" && key === defaultName("bandana").toLocaleLowerCase())
  ));
};
const defaultNameTaken = (others: RoomMember[], id: CharacterTokenId) =>
  nameTaken(others, characterTokenLabel(id)) || nameTaken(others, defaultName(id));
const characterOf = (member: RoomMember, i: number) =>
  member.avatarCharacter ?? member.avatarHelper ?? defaultCharacterForSeat(i);
function seatName(member: RoomMember, index: number, chefName: string, draft: string | null = null) {
  if (member.controller === "human") return (draft ?? chefName).trim() || "Player";
  return (draft ?? member.cpuName)?.trim() || defaultName(characterOf(member, index));
}
const boardOf = (member: RoomMember, i: number) => member.boardColor ?? defaultBoardColorForSeat(i);
const cardLimit = (players: number) => Math.max(0, RECIPE_LIBRARY.length - players * 3);

export function TableSeats(props: TableProps) {
  const { busy, onUpdate } = props;
  const wardrobe = useSouvenirs();
  // Local and hosted stores both emit intermediate snapshots during multi-seat changes.
  const [pendingRoom, setPendingRoom] = useState<RoomState | null>(null);
  const edits = useRef<Promise<void>>(Promise.resolve());
  const [liveMembers, setLiveMembers] = useState<RoomMember[] | null>(null);
  const [previewLevel, setPreviewLevel] = useState<AiDifficulty | null>(null);
  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const room = pendingRoom ?? (liveMembers ? { ...props.room, members: liveMembers } : props.room);
  const { code, gameMode, members, settings } = room;
  const [editing, setEditing] = useState<number | null>(null);
  const counts = useRef({ classic: 3, extended: 3 });
  const saved = useRef<RoomMember[]>([]);
  const individualLevels = useRef(new Set<number>());
  const places = maxPlayerCountForMode(gameMode);
  const occupied = members.map((_, i) => Math.round(i * places / members.length));
  const level = normalizeAiDifficulty(members[1]?.aiDifficulty);
  const mixed = members.slice(2).some(cpu => normalizeAiDifficulty(cpu.aiDifficulty) !== level);

  // Apply input immediately. Serialize writes so a slow response cannot undo a later selection.
  function editSeats(indices: number[], change: SeatChange) {
    const { aiDifficulty, chefName, ...customization } = change;
    if (chefName !== undefined) props.onChefNameChange(chefName);
    setLiveMembers(current => (current ?? members).map((member, i) => {
      if (!indices.includes(i)) return member;
      const next = { ...member };
      if (chefName !== undefined) next.displayName = chefName || "Player";
      if (aiDifficulty) next.aiDifficulty = aiDifficulty;
      if (change.boardColor) next.boardColor = change.boardColor;
      if (change.character) next.avatarCharacter = change.character;
      if (change.cpuName !== undefined) next.cpuName = change.cpuName.trim() || undefined;
      if (next.controller === "ai") next.displayName = next.cpuName || characterTokenLabel(characterOf(next, i));
      return next;
    }));
    const write = edits.current.then(async () => {
      const ok = await onUpdate(async store => {
        let next = room;
        for (const i of indices) {
          const uid = members[i].uid;
          if (chefName !== undefined) {
            next = await store.setPlayerProfile(code, { displayName: chefName || "Player" });
          } else if (aiDifficulty) {
            if (!store.setAiDifficulty) throw new Error("CPU difficulty unavailable.");
            next = await store.setAiDifficulty(code, uid, aiDifficulty);
          } else {
            next = await store.setLobbyCustomization(code, uid, customization);
          }
        }
        return next;
      }, true);
      if (ok && change.boardColor && indices.includes(0)) wardrobe.remember({ board: change.boardColor });
      if (edits.current === write) setLiveMembers(null);
    });
    edits.current = write;
    return write;
  }

  async function resize(mode: GameMode, rivals: number) {
    const total = rivals + 1;
    if (gameMode === mode && total === members.length) return;
    counts.current[gameMode] = members.length - 1;
    members.forEach((member, i) => { saved.current[i] = member; });
    setPendingRoom(room);
    await onUpdate(async store => {
      await edits.current;
      if (!store.setAiPlayerCount || !store.setAiDifficulty) throw new Error("CPU settings unavailable.");
      let next = room;
      // Shrink from the tail before switching modes. The general mode switch removes the first CPUs.
      if (total < members.length) next = await store.setAiPlayerCount(code, total);
      if (mode !== gameMode) next = await store.setGameMode(code, mode);
      // Restore seats in order so an auto-assigned character or color can't displace an earlier pick.
      for (let i = members.length; i < total; i++) {
        const previous = saved.current[i];
        next = await store.setAiPlayerCount(code, i + 1);
        const cpu = next.members[i];
        const taken = next.members.slice(0, i);
        const preferred = previous ? characterOf(previous, i) : FREE_PLAY_RIVALS[i - 1];
        const cpuName = previous?.cpuName && !nameTaken(taken, previous.cpuName) ? previous.cpuName : undefined;
        const candidates = [preferred, ...FREE_PLAY_RIVALS, ...CHARACTER_TOKEN_OPTIONS.map(option => option.id)];
        const character = candidates.find(id =>
          canWear(props.progress, "character", id) &&
          !taken.some((other, j) => j > 0 && characterOf(other, j) === id) &&
          (cpuName || !defaultNameTaken(taken, id))) ?? preferred;
        const boardColor = [previous && boardOf(previous, i), ...boardOrder].find(id =>
          id && canWear(props.progress, "board", id) &&
          !taken.some((other, j) => boardOf(other, j) === id));
        if (cpuName || character !== characterOf(cpu, i) || boardColor !== boardOf(cpu, i)) {
          next = await store.setLobbyCustomization(code, cpu.uid, { character, boardColor, cpuName });
        }
        const target = individualLevels.current.has(i) ? normalizeAiDifficulty(previous?.aiDifficulty)
          : mixed ? DEFAULT_AI_DIFFICULTY : level;
        if (cpu.aiDifficulty !== target) next = await store.setAiDifficulty(code, cpu.uid, target);
      }
      if (settings.extendedExtraRecipeCards !== null && settings.extendedExtraRecipeCards >= cardLimit(total)) {
        next = await store.setLobbySettings(code, { extendedExtraRecipeCards: null });
      }
      return next;
    });
    setPendingRoom(null);
  }

  async function setAllLevels(difficulty: AiDifficulty) {
    const changed = members.flatMap((member, i) =>
      member.controller === "ai" && member.aiDifficulty !== difficulty ? [i] : []);
    members.forEach((_, i) => individualLevels.current.delete(i));
    if (changed.length) await editSeats(changed, { aiDifficulty: difficulty });
  }

  return (
    <main className="table-seats">
      <div className="table-layout" aria-busy={busy}>
        <section className="seating">
          <h2>Free play</h2>
          <div className="cloth" role="group" aria-label={`Edit players at the ${places}-seat table`}>
            <img className="bakers" src={bakers} alt="" draggable={false} />
            {Array.from({ length: places }, (_, place) => {
              const i = occupied.indexOf(place);
              const angle = { "--angle": `${place * 360 / places}deg` };
              if (i < 0) return <span className="vacancy" key={place} style={angle as CSSProperties} aria-hidden="true"><Icon name="star" /></span>;
              const member = members[i];
              const color = BOARD_COLOR_OPTIONS.find(c => c.id === boardOf(member, i));
              const character = characterOf(member, i);
              const name = seatName(member, i, props.chefName, editing === i ? nameDraft : null);
              const label = `Edit ${name}`;
              const difficulty = (editing === null || editing === i) && previewLevel ? previewLevel : member.aiDifficulty;
              const flame = i === 0 ? props.flame : difficulty === "soul-melter-ex" ? "mythic" : null;
              return (
                <button key={member.uid} type="button" className="portrait" data-host={i === 0}
                  style={{ ...angle, "--paint": color?.swatch } as CSSProperties}
                  title={label} aria-label={label} aria-haspopup="dialog" disabled={busy}
                  onClick={() => setEditing(i)}>
                  {flame && <SoulMelterExAvatarFlames flame={flame} />}
                  <img src={i ? characterTokenArt(character) : props.avatar.src} alt="" draggable={false} />
                  <WornPin id={member.profilePin} />
                  <b><span>{name}</span><Icon name="edit" /></b>
                </button>
              );
            })}
          </div>
          <div className="table-count">
            <h3 id="rivals">CPU rivals</h3>
            <div className="choices" role="group" aria-labelledby="rivals">
              {Array.from({ length: places - 1 }, (_, n) => (
                <button key={n} type="button" disabled={busy} aria-pressed={members.length === n + 2}
                  aria-label={n ? `${n + 1} CPUs` : "1 CPU"} onClick={() => resize(gameMode, n + 1)}>{n + 1}</button>
              ))}
            </div>
          </div>
        </section>
        <div className="order">
          <div className="modes" role="group" aria-label="Game mode">
            {(["classic", "extended"] as const).map(mode => (
              <button key={mode} type="button" aria-pressed={gameMode === mode} disabled={busy}
                onClick={() => { if (mode !== gameMode) resize(mode, counts.current[mode]); }}>
                {gameMode === mode && <Icon name="check" />}{mode === "classic" ? "Classic" : "Extended"}
              </button>
            ))}
          </div>
          <div className="gauge">
            {props.renderDifficulty(level, "all CPUs", setAllLevels, mixed, setPreviewLevel)}
          </div>
          <div className="mode-details">
            <div className="classic-note" aria-hidden={gameMode !== "classic"}>3 active sweets and 3 storage slots per player.</div>
            <div className="table-rules" aria-hidden={gameMode !== "extended"}>
              <div className="line">
                <h3>Ingredient storage</h3>
                <div className="slots" role="group" aria-label="Ingredient storage">
                  {(["classic", "expanded"] as const).map(mode => (
                    <button key={mode} type="button" aria-pressed={settings.extendedStorageMode === mode} disabled={busy}
                      onClick={() => {
                        if (settings.extendedStorageMode !== mode) {
                          void onUpdate(store => store.setLobbySettings(code, { extendedStorageMode: mode }));
                        }
                      }}>
                      {mode === "classic" ? 3 : 12} slots
                    </button>
                  ))}
                </div>
              </div>
              <ExtraCards key={gameMode} room={room} busy={busy} onUpdate={onUpdate} />
            </div>
          </div>
          <button type="button" className="start-party" disabled={busy || members.length < 2} onClick={async () => { await edits.current; await props.onStart(); }}>
            Start Party <Icon name="start" />
          </button>
        </div>
      </div>
      {editing !== null && members[editing] && (
        <SeatEditor {...props} room={room} index={editing} nameDraft={nameDraft}
          onNameDraft={setNameDraft} onPreview={setPreviewLevel}
          onClose={() => { setEditing(null); setPreviewLevel(null); setNameDraft(null); }}
          onChange={change => {
            if (change.aiDifficulty) individualLevels.current.add(editing);
            return editSeats([editing], change);
          }} />
      )}
    </main>
  );
}

function ExtraCards({ room, busy, onUpdate }: Pick<TableProps, "room" | "busy" | "onUpdate">) {
  const max = cardLimit(room.members.length);
  const current = Math.min(max, room.settings.extendedExtraRecipeCards ?? max);
  const [draft, setDraft] = useState<number | null>(null);
  const value = draft ?? current;
  const label = value === max ? `All ${max}` : String(value);
  async function commit() {
    if (draft === null || busy) return;
    if (draft !== current) await onUpdate(store => store.setLobbySettings(room.code, {
      extendedExtraRecipeCards: draft === max ? null : draft,
    }));
    setDraft(null);
  }
  return (
    <div className="extras">
      <div className="line"><label htmlFor="cards">Extra sweet cards</label><output htmlFor="cards">{label}</output></div>
      <input id="cards" type="range" min={0} max={max} step={1} value={value} aria-valuetext={label}
        style={{ "--pct": `${100 * value / max}%` } as CSSProperties} disabled={busy}
        onChange={event => setDraft(event.currentTarget.valueAsNumber)}
        onPointerUp={commit} onKeyUp={commit} onBlur={commit} onPointerCancel={() => setDraft(null)} />
    </div>
  );
}

function SeatEditor(props: TableProps & {
  index: number;
  onClose: () => void;
  onChange: (change: SeatChange) => Promise<void>;
  onPreview: PreviewLevel;
  nameDraft: string | null;
  onNameDraft: (value: string | null) => void;
}) {
  const { room, index, progress, avatar, flame, onChange, nameDraft, onNameDraft } = props;
  const { members } = room;
  const member = members[index];
  const cpu = member.controller === "ai";
  const character = characterOf(member, index);
  const boardColor = boardOf(member, index);
  const level = normalizeAiDifficulty(member.aiDifficulty);
  const others = members.filter(other => other.uid !== member.uid);
  const name = seatName(member, index, props.chefName);
  const trimmedName = nameDraft?.trim() ?? "";
  const customName = trimmedName === defaultName(character) || trimmedName === characterTokenLabel(character) ? "" : trimmedName;
  const duplicate = cpu && nameDraft !== null && (customName ? nameTaken(others, customName) : defaultNameTaken(others, character));
  const nameInput = useRef<HTMLInputElement>(null);
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState("");
  const [hint, setHint] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const blocked = props.busy || processing;
  const selected = cpu ? character : avatar.id;

  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    element.querySelector<HTMLButtonElement>('.avatars [aria-pressed="true"]')?.focus({ preventScroll: true });
    return () => element.close();
  }, []);

  async function upload(image: File) {
    setProcessing(true);
    setError("");
    try {
      applyAvatar(await createProfileAvatarFromFile(image));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Choose another image and try again.");
    } finally {
      setProcessing(false);
    }
  }

  function applyAvatar(value: ProfileAvatar) {
    setError(props.onAvatarChange(value) ? "" : "Picture updated for this visit. Free browser storage to keep it next time.");
  }

  function commitName() {
    if (nameDraft === null || duplicate) return;
    if (cpu) {
      if (customName !== (member.cpuName ?? "")) void onChange({ cpuName: customName });
    } else if (trimmedName !== props.chefName.trim()) {
      void onChange({ chefName: trimmedName });
    }
    onNameDraft(null);
  }

  function onClose() {
    if (nameInput.current === document.activeElement) commitName();
    props.onClose();
  }

  return (
    <dialog ref={dialog} className="seat-editor" data-cpu={cpu} aria-labelledby="seat-title"
      onCancel={event => { event.preventDefault(); if (!props.busy) onClose(); }}
      onClick={event => {
        if (event.target !== event.currentTarget || props.busy) return;
        const rect = event.currentTarget.getBoundingClientRect();
        if (event.clientX < rect.left || event.clientX > rect.right ||
            event.clientY < rect.top || event.clientY > rect.bottom) onClose();
      }}>
      <div className="line">
        <h2 id="seat-title">
          Edit{" "}
          {nameDraft === null ? (
            <button type="button" className="seat-name" title={`Rename ${name}`}
              onClick={() => onNameDraft(cpu ? name : props.chefName.trim())}>
              <span>{name}</span><Icon name="edit" />
            </button>
          ) : (
            <input ref={nameInput} className="seat-name" type="text" autoFocus autoComplete="off"
              maxLength={32} value={nameDraft} placeholder={cpu ? defaultName(character) : "Player"}
              aria-label={cpu ? "Rival name" : "Chef name"} aria-invalid={duplicate}
              onFocus={event => event.currentTarget.select()}
              onChange={event => onNameDraft(event.target.value)}
              onBlur={commitName} onKeyDown={event => {
                if (event.nativeEvent.isComposing) return;
                if (event.key === "Enter" && !duplicate) event.currentTarget.blur();
                if (event.key === "Escape") {
                  event.preventDefault();
                  event.stopPropagation();
                  onNameDraft(null);
                }
              }} />
          )}
        </h2>
        <button className="close" type="button" aria-label="Close" disabled={props.busy} onClick={onClose}><Icon name="close" /></button>
      </div>
      {duplicate && <small role="alert">Another rival has that name.</small>}
      <div className="editor-grid">
        <div>
          <div className="avatars" role="group" aria-label={cpu ? "Character" : "Profile picture"}>
            {CHARACTER_TOKEN_OPTIONS.map(option => {
              const used = cpu && (members.some((other, i) =>
                i !== index && other.controller === "ai" && characterOf(other, i) === option.id) ||
                (!member.cpuName && defaultNameTaken(others, option.id)));
              const locked = !canWear(progress, "character", option.id);
              const title = option.label + (used ? " · Already seated" : locked ? " · " + lockHint("character", option.id) : "");
              return <button key={option.id} type="button" title={title} aria-label={title}
                disabled={blocked || used} aria-disabled={locked || used || blocked} aria-pressed={option.id === selected}
                data-locked={locked} onClick={() => {
                  setHint(locked ? title : "");
                  if (!locked) {
                    if (cpu) void onChange({ character: option.id });
                    else applyAvatar(profileAvatarFromPreset(option.id));
                  }
                }}>
                <img src={characterTokenArt(option.id)} alt="" />
                {locked && <i className="campaign-lock" aria-hidden="true" />}
              </button>;
            })}
          </div>
          {!cpu && <>
            <input hidden type="file" accept="image/png,image/jpeg,image/webp" ref={file}
              onChange={event => {
                const image = event.currentTarget.files?.[0];
                if (image) void upload(image);
                event.currentTarget.value = "";
              }} />
            <button type="button" className="upload" disabled={blocked} onClick={() => file.current?.click()}>
              {processing ? "Processing…" : avatar.kind === "custom" ? "Upload file" : "Custom picture"}
            </button>
          </>}
          <h3>Board · {boardColorLabel(boardColor)}</h3>
          <div className="paints" role="group" aria-label="Board color">
            {tableColors.map(option => {
              const used = members.some((other, i) => i !== index && boardOf(other, i) === option.id);
              const locked = !canWear(progress, "board", option.id);
              const title = option.label + " board" + (used ? " · Already seated" : locked ? " · " + lockHint("board", option.id) : "");
              return <button key={option.id} type="button" disabled={blocked || used}
                data-locked={locked} aria-disabled={locked || used || blocked}
                aria-label={title} title={title} aria-pressed={option.id === boardColor}
                onClick={() => {
                  setHint(locked ? title : "");
                  if (!locked) void onChange({ boardColor: option.id });
                }}>
                <img src={playerBoardArtForSeat(index, option.id)} alt="" draggable={false} />
                {locked && <i className="campaign-lock" aria-hidden="true" />}
              </button>;
            })}
          </div>
          {hint && <p className="souvenir-lock-tip" role="status">{hint}</p>}
          {!cpu && <>
            <CaseButton className="seat-case" />
            <h3>Profile effect</h3>
            <div className="effects" role="group" aria-label="Profile effect">
              {PROFILE_FLAME_OPTIONS.map(option => (
                <button key={option.id} type="button" disabled={blocked} aria-pressed={flame === option.id}
                  onClick={() => props.onFlameChange(flame === option.id ? null : option.id)}>
                  <span className="seat-flame-option-preview" data-avatar-kind={avatar.kind}>
                    <SoulMelterExAvatarFlames flame={option.id} />
                    <img src={avatar.src} alt="" />
                  </span>
                  {option.label}
                </button>
              ))}
            </div>
          </>}
        </div>
        {cpu && <div className="gauge">
          {props.renderDifficulty(level, name, async value => {
            if (value !== level) await onChange({ aiDifficulty: value });
          }, false, props.onPreview)}
        </div>}
      </div>
      {error && <p role="alert">{error}</p>}
    </dialog>
  );
}
