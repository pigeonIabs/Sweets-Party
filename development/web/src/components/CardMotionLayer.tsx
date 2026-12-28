import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { DECK_ART, guestArt, recipeArt } from "../game/assets";
import type { CardMovementEvent } from "../game/types";
import { recipePose } from "./recipePose";
import { useVisualMotion } from "./useVisualMotion";
import { GroveDelivery } from "../campaign/GroveDelivery";
import { BanquetService, type Order, type ServiceState } from "../campaign/banquet/BanquetService";

type Flight = {
  id: string;
  backArt: string;
  frontArt: string;
  flipping: boolean;
  label: string;
  source: DOMRect;
  target: DOMRect;
  sweet?: { element: HTMLElement; angle: number; panel?: HTMLElement; pile?: number };
};

export function CardMotionLayer(props: { movement: CardMovementEvent | null; groveCards?: number; service?: ServiceState }) {
  const { enabled, theme } = useVisualMotion();
  const [order,setOrder]=useState<Order>();
  const [flights, setFlights] = useState<Flight[]>([]);
  const seenMovementId = useRef<string | null>(props.movement?.id ?? null);
  const removalTimers = useRef(new Set<number>());

  useEffect(
    () => () => {
      removalTimers.current.forEach((timer) => window.clearTimeout(timer));
      removalTimers.current.clear();
    },
    [],
  );

  useLayoutEffect(() => {
    const movement = props.movement;
    if (!props.service || !enabled) setOrder(undefined);
    if (!enabled) {
      seenMovementId.current = movement?.id ?? seenMovementId.current;
      setFlights((current) => current.length ? [] : current);
      return;
    }
    if (!movement || seenMovementId.current === movement.id) return;
    seenMovementId.current = movement.id;

    // The new slot is mounted now. Start the overlay and hide the destination
    // in this same paint, even if another action arrives on the next frame.
    const source = findMovementSource(movement)?.getBoundingClientRect();
    const element = findMovementTarget(movement);
    const pose = movement.kind === "sweet" && element ? recipePose(element) : null;
    const target = pose?.rect ?? element?.getBoundingClientRect();
    if (movement.kind === "sweet" && (!element || !target?.width || !target.height)) return;
    const card = { id: movement.cardId, name: movement.cardName };
    const flight: Flight = {
      id: movement.id,
      backArt: movement.kind === "sweet" ? DECK_ART.sweetBack : DECK_ART.guestBack,
      frontArt: movement.kind === "sweet" ? recipeArt(card) : guestArt(card),
      flipping: movement.source !== "openGuest",
      label: movement.cardName,
      source: source?.width && source.height ? source : fallbackSourceRect(movement.kind),
      target: target?.width && target.height ? target : fallbackTargetRect(movement.targetPlayerUid),
      sweet: pose && element ? {
        element, angle: pose.angle,
        panel: pose.grove?.panel,
        pile: props.groveCards,
      } : undefined,
    };
    if(props.service && flight.sweet && document.querySelector('[data-crown="summit"] .sweets-deck')){
      setOrder({sheet:flight.sweet.element,front:flight.frontArt,back:flight.backArt,
        started:performance.now(),count:props.service.remaining+1});
      return;
    }
    setFlights((current) => [...current.filter((entry) => entry.id !== flight.id), flight]);
    // The stump's one branch may still be bringing a chip to another board.
    // It reports its actual withdrawal instead of using a fixed timeout.
    if (flight.sweet?.panel && flight.sweet.pile != null) return;
    const timer = window.setTimeout(() => {
      setFlights((current) => current.filter((entry) => entry.id !== flight.id));
      removalTimers.current.delete(timer);
    }, 1_500);
    removalTimers.current.add(timer);
  }, [enabled, props.movement, props.groveCards, props.service]);

  if (!flights.length && !props.service) {
    return null;
  }

  return createPortal(
    <div className="card-motion-layer" aria-hidden={props.service?.raid==null || !!props.service.outcome}>
      {props.service && <BanquetService state={props.service} order={order} night={theme==="dark"} enabled={enabled}/>}
      {flights.map((flight) => {
        if (flight.sweet?.panel && flight.sweet.pile != null) {
          return <GroveDelivery key={flight.id} panel={flight.sweet.panel} sheet={flight.sweet.element}
            remaining={flight.sweet.pile} front={flight.frontArt} back={flight.backArt}
            onDone={() => setFlights((current) => current.filter((entry) => entry.id !== flight.id))} />;
        }
        if (flight.sweet) {
          return <SweetDeal key={flight.id} flight={flight} destination={flight.sweet}
            onLand={() => setFlights((current) => current.filter((entry) => entry.id !== flight.id))} />;
        }
        const width = Math.max(28, flight.source.width);
        const height = Math.max(28, flight.source.height);
        const destinationScale = Math.max(0.2, Math.min(2.4, flight.target.width / width));
        const deltaX = flight.target.left + flight.target.width / 2 - (flight.source.left + width / 2);
        const deltaY = flight.target.top + flight.target.height / 2 - (flight.source.top + height / 2);
        const style = {
          left: `${flight.source.left}px`,
          top: `${flight.source.top}px`,
          width: `${width}px`,
          height: `${height}px`,
          "--card-flight-x": `${deltaX}px`,
          "--card-flight-y": `${deltaY}px`,
          "--card-flight-mid-x": `${deltaX * 0.52}px`,
          "--card-flight-mid-y": `${deltaY * 0.42 - 34}px`,
          "--card-flight-end-scale": destinationScale,
        } as CSSProperties;
        return (
          <figure
            className={`card-flight ${flight.flipping ? "is-flipping" : "is-face-up"}`}
            key={flight.id}
            style={style}
            onAnimationEnd={(event) => {
              if (event.target !== event.currentTarget || event.animationName !== "card-flight-travel") {
                return;
              }
              setFlights((current) => current.filter((entry) => entry.id !== flight.id));
            }}
          >
            <span className="card-flight__shadow" />
            <span className="card-flight__card">
              <img className="card-flight__back" src={flight.backArt} alt="" />
              <img className="card-flight__front" src={flight.frontArt} alt={flight.label} />
            </span>
          </figure>
        );
      })}
    </div>,
    document.body,
  );
}

function SweetDeal({ flight, destination, onLand }: {
  flight: Flight;
  destination: NonNullable<Flight["sweet"]>;
  onLand: () => void;
}) {
  useLayoutEffect(() => {
    destination.element.dataset.dealing = destination.panel ? "grove" : "true";
    return () => { delete destination.element.dataset.dealing; };
  }, [destination]);

  // Render at final resolution, then invert the deck-to-slot transform.
  // The last frame matches both axes of the real slot, even on wide tables.
  const { source, target } = flight;
  const x = source.left + source.width / 2 - target.left - target.width / 2;
  const y = source.top + source.height / 2 - target.top - target.height / 2;
  const lift = Math.min(92, 24 + Math.hypot(x, y) * .12, Math.max(0, (source.top + target.top) / 2 - 12));
  const panel = destination.panel;
  const deal = (
    <figure className="sweet-deal" aria-hidden="true" style={{
      left: panel ? 0 : target.left,
      top: panel ? 0 : target.top,
      width: panel ? "100%" : target.width,
      height: panel ? "100%" : target.height,
      "--deal-x": `${x}px`,
      "--deal-y": `${y}px`,
      "--deal-scale-x": source.width / target.width,
      "--deal-scale-y": source.height / target.height,
      "--deal-lift": `${-lift}px`,
      "--deal-angle": `${destination.angle}rad`,
      "--deal-direction": x > 0 ? -1 : 1,
    } as CSSProperties} onAnimationEnd={(event) => {
      if (event.target === event.currentTarget && event.animationName === "sweet-deal-travel") onLand();
    }}>
      <span className="sweet-deal__turn">
        <img className="card-flight__back" src={flight.backArt} alt="" />
        <img className="card-flight__front" src={flight.frontArt} alt="" />
      </span>
    </figure>
  );
  return panel ? createPortal(deal, panel) : deal;
}

function findMovementSource(movement: CardMovementEvent): HTMLElement | null {
  if (movement.source === "sweetDeck") {
    return document.querySelector<HTMLElement>('[data-card-source="sweet-deck"]');
  }
  if (movement.source === "guestDeck") {
    return document.querySelector<HTMLElement>('[data-card-source="guest-deck"]');
  }
  return document.querySelector<HTMLElement>(`[data-card-source="open-guest-${movement.sourceIndex ?? 0}"]`);
}

function findMovementTarget(movement: CardMovementEvent): HTMLElement | null {
  if (movement.kind === "sweet" && movement.targetInstanceId) {
    return document.querySelector<HTMLElement>(`[data-recipe-instance-id="${escapeSelector(movement.targetInstanceId)}"]`);
  }
  const selector = `[data-guest-player-uid="${escapeSelector(movement.targetPlayerUid)}"][data-guest-card-id="${escapeSelector(movement.targetInstanceId ?? movement.cardId)}"]`;
  return document.querySelector<HTMLElement>(`[data-card-flight-priority="true"]${selector}`) ?? document.querySelector<HTMLElement>(selector);
}

function fallbackSourceRect(kind: CardMovementEvent["kind"]): DOMRect {
  const width = kind === "sweet" ? 76 : 86;
  const height = kind === "sweet" ? 76 : 120;
  return new DOMRect(window.innerWidth * 0.5 - width / 2, 92, width, height);
}

function fallbackTargetRect(playerUid: string): DOMRect {
  const playerPanel = document.querySelector<HTMLElement>(`[data-party-player-uid="${escapeSelector(playerUid)}"]`);
  if (playerPanel) {
    const panel = playerPanel.getBoundingClientRect();
    return new DOMRect(panel.right - 66, panel.top + panel.height / 2 - 42, 52, 72);
  }
  return new DOMRect(window.innerWidth * 0.5 - 30, window.innerHeight * 0.65, 60, 84);
}

function escapeSelector(value: string): string {
  return globalThis.CSS?.escape ? globalThis.CSS.escape(value) : value.replace(/["\\]/g, "\\$&");
}
