import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { guestArt, ingredientArt, recipeArt, recipeDisplayName } from "../game/assets";
import { canonicalHeartColors, INGREDIENTS, RECIPE_BY_ID } from "../game/data";
import { countRecipesByColor, scoreGuestForPlayer } from "../game/logic";
import type { GuestCard, PlayerState, SweetColor } from "../game/types";

type Category = "sweets" | "guests";
type Entry = {
  name: string;
  art: string;
  points: number;
  order: number;
  links: string[];
  linkedToPrevious?: boolean;
  color?: SweetColor;
  recipeId?: string;
  formula?: string;
};
type Collection = Record<Category, Entry[]>;
type CardSelection = { category: Category; index: number };
type Opening = CardSelection & { trigger: HTMLButtonElement };

function guestFormula(guest: GuestCard, counts: Record<SweetColor, number>) {
  if (guest.type === "color") {
    const count = counts[guest.color];
    return `${count} ${guest.color} ${count === 1 ? "sweet" : "sweets"} × ${guest.points}`;
  }
  const [a, b] = guest.colors;
  const matches = `${counts[a]} ${a} and ${counts[b]} ${b}`;
  if (guest.type === "pair") {
    const pairs = Math.min(counts[a], counts[b]);
    return `${matches} · ${pairs} complete ${pairs === 1 ? "pair" : "pairs"} × ${guest.points}`;
  }
  return `(${matches}) × ${guest.points}`;
}

function collectAwards(player: PlayerState): Collection {
  const recipes = player.completedRecipes;
  const counts = countRecipesByColor(recipes);
  const hearts = recipes.map(canonicalHeartColors);
  const sweets = recipes.map((recipe, order) => {
    const links: string[] = [];
    const [left, right] = hearts[order];
    const linkedToPrevious = hearts[order - 1]?.[1] === left;
    if (linkedToPrevious) links.push(`#${order} ${recipeDisplayName(recipes[order - 1])}`);
    if (hearts[order + 1]?.[0] === right) links.push(`#${order + 2} ${recipeDisplayName(recipes[order + 1])}`);
    return {
      order, links, linkedToPrevious, color: recipe.color, recipeId: recipe.id,
      name: recipeDisplayName(recipe), art: recipeArt(recipe), points: recipe.points,
    };
  });
  const guests = player.guests.map((guest, order) => ({
    order, links: [], name: guest.name, art: guestArt(guest),
    points: scoreGuestForPlayer(player, guest, counts), formula: guestFormula(guest, counts),
  }));
  return { sweets, guests };
}

function pointLabel(points: number) {
  return `${points} ${points === 1 ? "point" : "points"}`;
}

export function AwardCollection({ player, children, nameplate, arrivingGuestId }: {
  player: PlayerState | null;
  children: ReactNode;
  nameplate?: ReactNode;
  arrivingGuestId?: string;
}) {
  const collection = useMemo(() => player ? collectAwards(player) : { sweets: [], guests: [] }, [player]);
  const [opening, setOpening] = useState<Opening | null>(null);
  const hasCards = collection.sweets.length + collection.guests.length > 0;

  function openPlayer(trigger: HTMLButtonElement) {
    setOpening({ category: collection.sweets.length ? "sweets" : "guests", index: 0, trigger });
  }

  function fan(category: Category) {
    const cards = collection[category];
    // Only the preview is ranked. An entry's order is its index in the album.
    const highlights = [...cards].sort((a, b) => b.points - a.points || b.links.length - a.links.length).slice(0, 3);
    const arrivingIndex = category === "guests" && arrivingGuestId
      ? highlights.findIndex(entry => player?.guests[entry.order].instanceId === arrivingGuestId)
      : -1;
    return (
      <div className={`award-fan award-${category}`}>
        {cards.length > 0 ? (
          <>
            <div className="award-cards" role="group" aria-label={`${player?.displayName} · Highest scoring ${category}`}>
              {highlights.map((item, index) => (
                <button
                  key={item.order}
                  type="button"
                  className="award-card"
                  aria-haspopup="dialog"
                  aria-label={`${item.name}, ${pointLabel(item.points)}. View ${player?.displayName}’s ${category}`}
                  title={`${item.name} · ${pointLabel(item.points)}`}
                  data-sfx="card"
                  onClick={(event) => setOpening({ category, index: item.order, trigger: event.currentTarget })}
                >
                  <img src={item.art} alt=""
                    {...(category === "guests" && arrivingGuestId && index === Math.max(0, arrivingIndex) ? {
                      "data-card-flight-priority": "true",
                      "data-guest-card-id": arrivingGuestId,
                      "data-guest-player-uid": player?.uid,
                      className: arrivingIndex === index ? "is-card-flight-destination" : undefined,
                    } : {})}
                  />
                </button>
              ))}
            </div>
            <button
              type="button"
              className="award-browse"
              aria-haspopup="dialog"
              aria-label={`View ${player?.displayName}’s ${category} (${cards.length})`}
              onClick={(event) => setOpening({ category, index: 0, trigger: event.currentTarget })}
            >
              {category === "sweets" ? "Sweets" : "Guests"} ({cards.length}) <span aria-hidden="true">›</span>
            </button>
          </>
        ) : nameplate ? <span className="award-empty">No {category}</span> : null}
      </div>
    );
  }

  return (
    <>
      {nameplate && (
        <button type="button" className="standing-nameplate" disabled={!hasCards}
          aria-haspopup="dialog" title={hasCards ? `View ${player?.displayName}’s collection` : undefined}
          onClick={(event) => openPlayer(event.currentTarget)}>
          {nameplate}
        </button>
      )}
      {fan("sweets")}
      {nameplate && hasCards ? (
        <button type="button" className="standing-portrait" aria-haspopup="dialog"
          aria-label={`View ${player?.displayName}’s collection`} onClick={(event) => openPlayer(event.currentTarget)}>
          {children}
        </button>
      ) : children}
      {fan("guests")}
      {player && opening && (
        <CollectionDialog collection={collection} opening={opening} playerName={player.displayName} onClose={() => setOpening(null)} />
      )}
    </>
  );
}

function CollectionDialog({ collection, opening, playerName, onClose }: {
  collection: Collection;
  opening: Opening;
  playerName: string;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [pick, setPick] = useState<CardSelection>(opening);
  const cards = collection[pick.category];
  const selected = cards[pick.index];
  const isSweet = pick.category === "sweets";
  const recipe = selected.recipeId ? RECIPE_BY_ID.get(selected.recipeId) : undefined;
  const total = cards.reduce((sum, card) => sum + card.points, 0);

  useLayoutEffect(() => {
    const dialog = dialogRef.current!;
    const from = opening.trigger.getBoundingClientRect();
    dialog.showModal();
    dialog.querySelector('.album-list [aria-pressed="true"]')?.scrollIntoView({ block: "nearest" });
    if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const to = dialog.getBoundingClientRect();
      const x = from.left + from.width / 2 - to.left - to.width / 2;
      const y = from.top + from.height / 2 - to.top - to.height / 2;
      dialog.animate([
        { transform: `translate(${x}px, ${y}px) rotate(${x < 0 ? -6 : 6}deg) scale(.22)`, opacity: 0 },
        { opacity: 1, offset: .45 },
        { transform: "none", opacity: 1 },
      ], { duration: 360, easing: "cubic-bezier(.18,.8,.22,1)" });
    }
    return () => dialog.close();
  }, [opening]);

  return (
    <dialog
      ref={dialogRef}
      className="award-album"
      aria-labelledby="album-title"
      onClose={() => {
        opening.trigger.focus({ preventScroll: true });
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) event.currentTarget.close();
      }}
      onKeyDown={(event) => event.stopPropagation()}
    >
      <div className="album-sheet">
        <header>
          <h2 id="album-title">Party collection <small>{playerName}</small></h2>
          <button type="button" className="album-close" onClick={() => dialogRef.current?.close()}>Close <span aria-hidden="true">×</span></button>
        </header>
        <div className="album-switch" role="group" aria-label="Card type">
          {(["sweets", "guests"] as const).map((category) => (
            <button type="button" key={category} disabled={!collection[category].length}
              aria-pressed={pick.category === category} onClick={() => setPick({ category, index: 0 })}>
              {category === "sweets" ? "Sweets" : "Guests"} ({collection[category].length})
            </button>
          ))}
        </div>
        <div className="album-content">
          <section className="album-detail" aria-live="polite" aria-atomic="true">
            <img key={selected.art} className="album-art" src={selected.art} alt="" />
            <div>
              <small>{isSweet ? `Sweet No. ${selected.order + 1} · ${selected.color}` : `Guest No. ${selected.order + 1}`}</small>
              <h3>{selected.name}</h3>
              <strong>{pointLabel(selected.points)}</strong>
              {recipe && (
                <ul className="album-ingredients" aria-label="Recipe ingredients">
                  {Object.entries(recipe.requirements).map(([key, amount]) => {
                    const ingredient = key as keyof typeof recipe.requirements;
                    const label = INGREDIENTS[ingredient].label;
                    return <li key={key} title={label}><img src={ingredientArt(ingredient)} alt={label} />×{amount}</li>;
                  })}
                </ul>
              )}
              {isSweet ? selected.links.map((name, index) => <p key={index}><b aria-label="Heart link">♥</b> {name}</p>)
                : <p>{selected.formula}</p>}
            </div>
          </section>
          <section className="album-list" aria-label={isSweet ? "Completed sweets" : "Invited guests"}>
            <div><strong>{isSweet ? "Completion order" : "Invitation order"}</strong><span>{total} {isSweet ? "recipe" : "guest"} {total === 1 ? "point" : "points"}</span></div>
            <ol key={pick.category}>
              {cards.map((card, index) => (
                <li key={card.order}>
                  <button
                    type="button"
                    aria-pressed={pick.index === index}
                    aria-label={`${card.name}, ${pointLabel(card.points)}, ${isSweet ? "sweet" : "guest"} number ${card.order + 1}${card.linkedToPrevious ? ", heart with previous sweet" : ""}`}
                    data-sfx="card"
                    onClick={() => setPick({ category: pick.category, index })}
                  >
                    <span className="album-position">#{card.order + 1}
                      {card.linkedToPrevious && <b title={`Heart with ${cards[index - 1].name}`}>♥ with #{card.order}</b>}
                    </span>
                    <img src={card.art} alt="" />
                    <span>{card.name}</span>
                    <strong>{pointLabel(card.points)}</strong>
                  </button>
                </li>
              ))}
            </ol>
          </section>
        </div>
      </div>
    </dialog>
  );
}
