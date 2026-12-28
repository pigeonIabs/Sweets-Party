import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { profileAvatarFromPreset, type ProfileAvatar } from "../components/profileAvatar";
import { guestArt, recipeArt } from "../game/assets";
import { available, nextStage } from "../game/campaign";
import { defaultBoardColorForSeat } from "../game/customization";
import { INVITATIONS, MENUS, TRAILS, menuStamps, stops } from "../game/pinBook";
import type { PinId } from "../game/pins";
import { SOLO_ACHIEVEMENTS, type SoloProgress } from "../game/soloExperience";
import { owns, PRIZES, SOUVENIRS, prizesForStage, wonPrizes, type Souvenir } from "../game/souvenirs";
import { STAGES, stageById, WORLDS, type StageId } from "../game/stages";
import type { BoardColor, RoomState } from "../game/types";
import { BossGallery } from "./BossGallery";
import { PrizeArt, WornPin } from "./Prizes";
import { requirement, useSouvenirs } from "./wardrobe";

const chapters = [
  ["campaign", "Campaign", "Campaign pins"],
  ["menu", "Sweets", "Sweets menu"],
  ["guests", "Guests", "Guest book"],
  ["special", "Special", "Maps & feats"],
  ["character", "Portraits", "Portraits"],
  ["board", "Boards", "Boards"],
] as const;
type Chapter = typeof chapters[number][0];

function chapterOf(item: Souvenir): Chapter {
  if (item.kind !== "pin") return item.kind;
  if (item.source.kind === "stage") return "campaign";
  if (item.source.kind === "achievement") {
    if (item.source.id.startsWith("menu-")) return "menu";
    if (item.source.id.startsWith("invite-")) return "guests";
  }
  return "special";
}

const pages = chapters.map(([id, label, name]) => ({
  id, label, name, items: SOUVENIRS.filter(item => chapterOf(item) === id),
}));
const gallery = { id: "art", label: "Art Gallery" } as const;
const sections = [...pages, gallery];

function Caption({ item, progress, secretStage, visit }: {
  item: Souvenir; progress: SoloProgress; secretStage: boolean; visit?: (stage: StageId) => void;
}) {
  const { source } = item;
  const { show } = useSouvenirs();
  if (source.kind === "stage") {
    const stage = stageById(source.id)!;
    const record = progress.stages[stage.id];
    const earned = owns(progress, item);
    const bonus = prizesForStage(stage.id).find(piece => piece !== item);
    if (secretStage && bonus) return <>
      {!earned && <p>Clear stage {stage.number} to earn this {item.kind === "board" ? "board" : "portrait"}.</p>}
      <button type="button" className="book-bonus" onClick={() => show(bonus.key)}>
        <i className="campaign-lock" aria-hidden="true" />Stage {stage.number} pin ›
      </button>
    </>;
    return <>
      <p>{earned && item.kind === "pin" ? stops[stage.id][2] : stage.goal.label + "."}</p>
      <p className="book-record">{record?.attempts ? `Best score ${record.best} · ${record.attempts} ${record.attempts === 1 ? "try" : "tries"}`
        : earned ? "In your collection" : requirement(item)}</p>
      {bonus && <button type="button" className="book-bonus" onClick={() => show(bonus.key)}>
        <PrizeArt item={bonus} />{bonus.label} {bonus.kind === "character" ? "portrait" : bonus.kind === "pin" ? "pin" : ""} ›
      </button>}
    </>;
  }
  if (source.kind === "trail") return <p>{requirement(item)}</p>;
  if (source.kind === "mural") return <>
    <p>Finish the Orange Ocean puzzle in the cottage.</p>
    <p className="book-record">{progress.unlockedAchievementIds.length} / {SOLO_ACHIEVEMENTS.length} pieces</p>
  </>;
  if (source.kind === "starter") return <p>{requirement(item)}</p>;
  const goal = SOLO_ACHIEVEMENTS.find(a => a.id === source.id)!;
  const menu = MENUS.find(entry => entry.id === goal.id);
  const guest = INVITATIONS.find(entry => entry.id === goal.id);
  if (menu) {
    const stamps = menuStamps(progress, goal.id);
    // Boss stages shuffle the opening hand. Only advertise doors
    // where this card is guaranteed in a new game.
    const openings = menu.cards.map((card, i) => !(stamps & (1 << i)) && visit && STAGES.find(stage =>
      !stage.arena && stage.id !== "dark" && stage.opening.includes(Number(card.id)) && available(progress.stages, stage)));
    const needsDeck = menu.cards.some((_, i) => !openings[i] && !(stamps & (1 << i)));
    return <>
      <p>Serve all three across solo games.</p>
      <ul className="book-menu">
        {menu.cards.map((card, i) => {
          const done = !!(stamps & (1 << i));
          const opening = openings[i];
          return <li key={card.id} data-done={done}>
            <img alt="" src={recipeArt(card)} />
            <span>{card.name}
              {opening && <button className="book-start" type="button" onClick={() => visit?.(opening.id)}
                title={"Visit " + opening.title + " to choose this sweet in a new game."}>
                Opening hand · {opening.title} ›
              </button>}
            </span>
            <b role="img" aria-label={done ? "Served" : "Missing"}>{done ? "✓" : ""}</b>
          </li>;
        })}
      </ul>
      {needsDeck && <p className="book-record">For the full deck, try Extended Free Play with Extra sweet cards set to All.</p>}
    </>;
  }
  if (guest) return <div className="book-invite">
    <img alt="" src={guestArt(guest.card)} /><p>{guest.goal}</p>
  </div>;
  return <>
    <p>{goal.description}</p>
    {!owns(progress, item) && <p className="book-record">{goal.progressLabel(progress)}</p>}
  </>;
}

function origin(item: Souvenir) {
  const { source } = item;
  if (source.kind === "stage") {
    const stage = stageById(source.id)!;
    return stage.world + "–" + (stage.door + 1) + "   " + stage.title;
  }
  if (source.kind === "trail") return "Map pin";
  if (source.kind === "mural") return "Puzzle finale";
  if (source.kind === "achievement") {
    const goal = SOLO_ACHIEVEMENTS.find(a => a.id === source.id)!;
    if (goal.group === "guests") return "Guest pin";
    return goal.title;
  }
  return item.kind === "board" ? "Player board" : "Portrait";
}

export function Collection(props: {
  progress: SoloProgress;
  avatar: ProfileAvatar;
  busy: boolean;
  room: RoomState | null;
  uid: string | null;
  onFind?: (piece: Souvenir, stage?: StageId) => void;
  onPin: (pin: PinId | null) => Promise<boolean>;
  onBoard: (board: BoardColor) => Promise<boolean>;
  onAvatar: (avatar: ProfileAvatar) => boolean;
}) {
  const { progress, avatar, room, uid, busy } = props;
  const { selected, show, close, gear, fresh, stored } = useSouvenirs();
  const [message, say] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const preview = useRef<HTMLElement>(null);
  const [peeked, peek] = useState<string[]>([]);
  const [inGallery, setInGallery] = useState(false);
  const title = useId();
  const item = selected!;
  const page = pages.find(p => p.id === chapterOf(item))!;
  const section = inGallery ? gallery : page;
  const { items } = page;
  const earned = owns(progress, item);
  const inLobby = room && !room.game;
  const seat = room?.members.find(member => member.uid === uid);
  const board = (inLobby && seat?.boardColor) || gear.board || seat?.boardColor || "pink";
  const taken = room && item.kind === "board" && room.members.find((member, index) =>
    member.uid !== uid && !(room.game?.campaign?.crown?.arena === "grove" && member.controller === "ai")
      && (member.boardColor ?? defaultBoardColorForSeat(index)) === item.id);
  const equipped = (piece: Souvenir) => piece.kind === "pin" ? piece.id === gear.pin
    : piece.kind === "board" ? piece.id === board : piece.id === avatar.id;
  const wearing = equipped(item);
  const replacingUpload = item.kind === "character" && avatar.kind === "custom";
  const { source } = item;
  function secretStagePin(piece: Souvenir) {
    return piece.source.kind === "stage" &&
      !available(progress.stages, stageById(piece.source.id)!) && !owns(progress, piece) && !peeked.includes(piece.key);
  }
  const stagePin = source.kind === "stage" && prizesForStage(source.id)[0];
  const secretStage = !!stagePin && secretStagePin(stagePin);
  const hidden = item.kind === "pin" && secretStage;
  const target = stageById(source.kind === "stage" ? source.id : source.kind === "trail" ? TRAILS[source.id] : null);
  const destination = target && (available(progress.stages, target)
    ? target : nextStage(progress.stages));
  const find = props.onFind && source.kind !== "starter" ? destination
    ? destination !== target ? "Go to " + destination.title : "View stage"
    : source.kind === "achievement" ? "View puzzle piece" : "View puzzle" : null;
  const action = !earned ? (find ?? "Locked") : wearing ? item.kind === "pin" ? "Remove pin" : "Equipped"
    : item.kind === "pin" ? "Wear pin" : item.kind === "board" ? "Use board" : "Use portrait";
  const findSource = () => { close(); props.onFind?.(item, destination?.id); };
  const kept = progress.carried.includes(item.key) && (source.kind !== "achievement" ||
    !progress.unlockedAchievementIds.includes(source.id) || progress.keptPieces?.includes(source.id));
  const memory = useRef(new Map<Chapter, string>());
  const unseen = (piece: Souvenir) => fresh.includes(piece.key);

  function focusSelection() {
    grid.current?.querySelector<HTMLElement>('button:not([tabindex="-1"])')?.focus({ preventScroll: true });
  }
  useLayoutEffect(() => {
    const sheet = dialog.current!;
    sheet.showModal();
    focusSelection();
    return () => sheet.close();
  }, []);
  useEffect(() => {
    say("");
    if (preview.current) preview.current.scrollTop = 0;
    memory.current.set(page.id, item.key);
    grid.current?.querySelector<HTMLElement>('[aria-pressed="true"]')?.scrollIntoView({ block: "nearest" });
  }, [item, page, inGallery]);

  function turnPage(next: typeof sections[number]) {
    setInGallery(next.id === "art");
    if (next.id === "art") return;
    const first = next.items.find(unseen)?.key ?? memory.current.get(next.id)
      ?? next.items.find(equipped)?.key ?? next.items[0].key;
    show(first);
  }

  function move(event: KeyboardEvent<HTMLDivElement>) {
    if (busy || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === "PageDown" || event.key === "PageUp") {
      event.preventDefault();
      const dir = event.key === "PageDown" ? 1 : -1;
      turnPage(sections[(sections.indexOf(section) + sections.length + dir) % sections.length]);
      requestAnimationFrame(focusSelection);
      return;
    }
    const layout = getComputedStyle(event.currentTarget);
    const across = Number(layout.getPropertyValue("--rows")) || 1;
    const down = Number(layout.getPropertyValue("--columns")) || 1;
    const buttons = Array.from(event.currentTarget.querySelectorAll("button"));
    const index = buttons.indexOf(event.target as HTMLButtonElement);
    const next: Record<string, number> = {
      ArrowLeft: index - across, ArrowRight: index + across, ArrowUp: index - down, ArrowDown: index + down,
      Home: 0, End: buttons.length - 1,
    };
    if (!Object.hasOwn(next, event.key)) return;
    event.preventDefault();
    const to = next[event.key];
    if (!buttons[to]) return;
    if (!inGallery) show(items[to].key);
    buttons[to].focus({ preventScroll: !inGallery });
  }

  async function equip() {
    if (busy) return;
    if (!earned) {
      if (find) findSource();
      return;
    }
    if (taken) return;
    if (item.kind === "character") {
      const ok = props.onAvatar(profileAvatarFromPreset(item.id));
      say(ok ? "Portrait changed." : "Picture changed for this visit. Storage is full.");
    } else if (item.kind === "board") {
      const ok = await props.onBoard(item.id);
      say(!ok ? "That board is unavailable." : room?.game ? "Saved for your next table." : "Board changed.");
    } else {
      const ok = await props.onPin(wearing ? null : item.id);
      say(!ok ? "Couldn’t change your pin." : wearing ? "Pin removed." : "Pin equipped.");
    }
  }

  return <dialog ref={dialog} className="campaign-sheet collection" aria-labelledby={title}
    onCancel={event => { event.preventDefault(); close(); }}
    onClick={event => {
      if (event.target !== event.currentTarget) return;
      const { left, right, top, bottom } = event.currentTarget.getBoundingClientRect();
      if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) close();
    }}>
    <header>
      <h2 id={title}>Collection</h2>
      <span>{wonPrizes(progress).length} / {PRIZES.length} earned</span>
      {fresh.length > 0 && <button className="collection-next" type="button" disabled={busy}
        aria-label={fresh.length + " new. Show next reward."}
        onClick={() => {
          setInGallery(false);
          show(fresh[0]);
          if (fresh.length === 1) requestAnimationFrame(focusSelection);
        }}>{fresh.length} new ›</button>}
      <button type="button" className="collection-close" aria-label="Close collection" data-sfx="modal-close" onClick={close}>×</button>
    </header>
    <nav className="collection-types" aria-label="Collection pages">
      {sections.map(next => <button key={next.id} type="button" disabled={busy} aria-pressed={section === next}
        data-sfx="card" onClick={() => turnPage(next)}>
        {next.label}{"items" in next && next.items.some(unseen) && <b aria-label="New">!</b>}
      </button>)}
    </nav>
    {inGallery ? <BossGallery grid={grid} onKeyDown={move} /> : <div className="collection-layout">
      <span className="book-rings" aria-hidden="true"><i /><i /><i /><i /><i /></span>
      <section className="collection-tray" aria-label={page.name}>
        <h3>{page.name} <small>{items.filter(entry => owns(progress, entry)).length} / {items.length}</small></h3>
        <div className="collection-grid" data-page={page.id} ref={grid} role="group" aria-label="Preview an item" onKeyDown={move}>
          {items.map((piece, i) => {
            const locked = !owns(progress, piece);
            const secret = piece.kind === "pin" && secretStagePin(piece);
            const name = secret ? "Stage " + (i + 1) + " pin" : piece.label;
            const worn = equipped(piece);
            const isNew = unseen(piece);
            const world = page.id === "campaign" && i % 4 === 0 ? WORLDS[i / 4] : null;
            return <div key={piece.key} className="book-slot">
              {world && <strong className="book-world">{world.name}</strong>}
              <button type="button" data-sfx="token" data-locked={locked} data-hidden={secret}
                aria-label={name + (worn ? ", equipped" : locked ? ", locked" : "") + (isNew ? ", new" : "")}
                aria-pressed={item === piece} tabIndex={item === piece ? 0 : -1}
                title={name} disabled={busy} onClick={() => show(piece.key)}>
                <PrizeArt item={piece} />
                {locked ? <i className="campaign-lock" aria-hidden="true" /> : worn ? <b aria-hidden="true">✓</b> : null}
                {isNew && <em aria-hidden="true">!</em>}
              </button>
            </div>;
          })}
        </div>
      </section>
      <section ref={preview} className="collection-preview" aria-label="Preview" aria-live="polite" aria-atomic="true">
        <div className="collection-look" data-kind={item.kind} key={item.key} data-hidden={hidden}>
          <PrizeArt item={item} />
          {item.kind === "pin" && !hidden && <div className="book-try" title="Preview on your portrait">
            <img src={avatar.src} alt="" /><WornPin id={item.id} />
          </div>}
          {item.kind === "character" && <WornPin id={gear.pin} />}
        </div>
        <div className="collection-info">
          <small>{secretStage ? "Campaign" : origin(item)}</small>
          <h3>{hidden ? "Stage " + target?.number + " pin" : item.label}</h3>
          {hidden ? <button className="book-find" type="button" onClick={() => {
            peek(old => [...old, item.key]);
            focusSelection();
          }}>Reveal pin</button>
            : <Caption item={item} progress={progress} secretStage={secretStage} visit={props.onFind && !busy
              ? stage => { close(); props.onFind?.(item, stage); } : undefined} />}
          {kept && <p className="book-record">Kept from your collection</p>}
          {taken && <p>{taken.displayName} is using this board.</p>}
          {earned && replacingUpload && <p>This replaces your custom picture.</p>}
          {target && destination !== target && !earned && <p className="book-record">Clear stage {destination?.number} first.</p>}
          <div className="book-actions">
            <button className="book-action" type="button" disabled={busy || (!earned ? !find : !!taken || (wearing && item.kind !== "pin"))}
              data-sfx={!earned ? "card" : "success"} onClick={equip}>{action}</button>
            {earned && find && <button type="button" className="book-find" disabled={busy} onClick={findSource}>{find}</button>}
          </div>
          <span role="status">{stored ? message : "Storage is full. Changes last for this visit."}</span>
        </div>
      </section>
    </div>}
  </dialog>;
}
