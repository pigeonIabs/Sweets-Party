import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { getSelectedToken } from "../game/logic";
import type { GameSnapshot, RoomState } from "../game/types";

type AppStatus = "booting" | "ready" | "error";

export type DebugOverlayProps = {
  appStatus: AppStatus;
  backend: "local" | "self-hosted";
  busy: boolean;
  enabled: boolean;
  game: GameSnapshot | null;
  lastError: string | null;
  room: RoomState | null;
  uid: string | null;
  onClose: () => void;
};

type DebugStats = {
  audioElements: number;
  audioPlaying: number;
  decodedBytes: number;
  domNodes: number;
  fps: number;
  frameP95: number;
  heapLimit: number;
  heapUsed: number;
  imagesFailed: number;
  imagesLoaded: number;
  imagesPending: number;
  inspectionBars: number;
  inspectionFullWidthBars: number;
  inspectionReachableBars: number;
  inspectionReachablePercent: number;
  inspectionSize: string;
  longTasks: number;
  longestTask: number;
  low: number;
  network: string;
  resourceCount: number;
  transferBytes: number;
  viewport: string;
};

const EMPTY_DEBUG_STATS: DebugStats = {
  audioElements: 0,
  audioPlaying: 0,
  decodedBytes: 0,
  domNodes: 0,
  fps: 0,
  frameP95: 0,
  heapLimit: 0,
  heapUsed: 0,
  imagesFailed: 0,
  imagesLoaded: 0,
  imagesPending: 0,
  inspectionBars: 0,
  inspectionFullWidthBars: 0,
  inspectionReachableBars: 0,
  inspectionReachablePercent: 0,
  inspectionSize: "0 × 0 px",
  longTasks: 0,
  longestTask: 0,
  low: 0,
  network: "checking",
  resourceCount: 0,
  transferBytes: 0,
  viewport: "",
};

export function DebugOverlay(props: DebugOverlayProps) {
  const [stats, setStats] = useState<DebugStats>(EMPTY_DEBUG_STATS);
  const [issues, setIssues] = useState<string[]>([]);
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  const [showOpponentFan, setShowOpponentFan] = useState(false);
  const [showInspectionHitboxes, setShowInspectionHitboxes] = useState(true);
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null);
  const panelRef = useRef<HTMLElement | null>(null);
  const dragRef = useRef<{ offsetX: number; offsetY: number; pointerId: number } | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const frameTimes = useRef<number[]>([]);
  const history = useRef<number[]>([]);
  const longTaskStats = useRef({ count: 0, longest: 0 });

  useEffect(() => {
    document.documentElement.classList.toggle("is-debug-opponent-fan", props.enabled && showOpponentFan);
    document.documentElement.classList.toggle("is-debug-inspection-hitboxes", props.enabled && showInspectionHitboxes);
    return () => {
      document.documentElement.classList.remove("is-debug-opponent-fan");
      document.documentElement.classList.remove("is-debug-inspection-hitboxes");
    };
  }, [props.enabled, showInspectionHitboxes, showOpponentFan]);

  useEffect(() => {
    if (!position) {
      return;
    }
    const keepPanelOnScreen = () => {
      const panel = panelRef.current;
      if (!panel) {
        return;
      }
      setPosition((current) => current ? {
        left: Math.max(8, Math.min(current.left, window.innerWidth - panel.offsetWidth - 8)),
        top: Math.max(8, Math.min(current.top, window.innerHeight - Math.min(panel.offsetHeight, window.innerHeight - 16) - 8)),
      } : null);
    };
    window.addEventListener("resize", keepPanelOnScreen);
    return () => window.removeEventListener("resize", keepPanelOnScreen);
  }, [position !== null]);

  useEffect(() => {
    if (!props.enabled) {
      frameTimes.current = [];
      history.current = [];
      longTaskStats.current = { count: 0, longest: 0 };
      setStats(EMPTY_DEBUG_STATS);
      setIssues([]);
      setCopyState("idle");
      return;
    }

    const rememberIssue = (message: string) => {
      setIssues((current) => [message, ...current.filter((entry) => entry !== message)].slice(0, 4));
    };
    const onError = (event: ErrorEvent) => rememberIssue(event.message || "Window error");
    const onRejection = (event: PromiseRejectionEvent) => rememberIssue(debugIssueMessage(event.reason));
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);

    let observer: PerformanceObserver | null = null;
    try {
      if (PerformanceObserver.supportedEntryTypes.includes("longtask")) {
        observer = new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            longTaskStats.current.count += 1;
            longTaskStats.current.longest = Math.max(longTaskStats.current.longest, entry.duration);
          }
        });
        observer.observe({ buffered: true, type: "longtask" });
      }
    } catch {
      observer = null;
    }

    let frame = 0;
    let last = performance.now();
    let lastPaint = last;
    const tick = (now: number) => {
      const delta = now - last;
      last = now;
      if (delta > 0) {
        frameTimes.current.push(delta);
      }
      if (frameTimes.current.length > 240) {
        frameTimes.current.splice(0, frameTimes.current.length - 240);
      }
      if (now - lastPaint > 750) {
        const sortedFrames = [...frameTimes.current].sort((a, b) => a - b);
        const fpsSamples = frameTimes.current.map((value) => 1000 / value).sort((a, b) => a - b);
        const low = fpsSamples[Math.max(0, Math.floor(fpsSamples.length * 0.01) - 1)] ?? 0;
        const averageFrame = frameTimes.current.reduce((sum, value) => sum + value, 0) / Math.max(1, frameTimes.current.length);
        const fps = 1000 / Math.max(averageFrame, 0.01);
        const frameP95 = sortedFrames[Math.min(sortedFrames.length - 1, Math.floor(sortedFrames.length * 0.95))] ?? 0;
        history.current = [...history.current.slice(-39), fps];
        setStats({
          ...readBrowserDebugStats(),
          ...readInspectionDebugStats(),
          fps,
          frameP95,
          longTasks: longTaskStats.current.count,
          longestTask: longTaskStats.current.longest,
          low,
        });
        paintDebugGraph(canvasRef.current, history.current);
        lastPaint = now;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, [props.enabled]);

  if (!props.enabled) {
    return null;
  }

  const game = props.game;
  const room = props.room;
  const currentPlayer = game?.players[game.currentPlayerIndex] ?? null;
  const selectedToken = game ? getSelectedToken(game) : null;
  const roomAge = room ? Math.max(0, Date.now() - room.updatedAt) : 0;
  const visibleIssues = [props.lastError, ...issues].filter((entry, index, list): entry is string => Boolean(entry) && list.indexOf(entry) === index);
  const report = {
    generatedAt: new Date().toISOString(),
    client: {
      appStatus: props.appStatus,
      backend: props.backend,
      busy: props.busy,
      online: navigator.onLine,
      uid: props.uid,
      viewport: stats.viewport,
    },
    performance: stats,
    room: room ? {
      code: room.code,
      host: room.hostUid === props.uid,
      members: room.members.length,
      phase: room.game?.phase ?? "lobby",
      status: room.status,
      updatedAgoMs: roomAge,
      version: room.version,
    } : null,
    game: game ? {
      bag: game.bag.length,
      currentPlayer: currentPlayer?.displayName,
      draw: `${game.drawActionsTaken}/${game.drawAllowance}`,
      guestDeck: game.guestDeck.length,
      market: game.market.length,
      mode: game.gameMode,
      nextId: game.nextId,
      party: `${game.partyCursor}/${game.partyQueue.length}`,
      phase: game.phase,
      players: game.players.map((player) => ({
        activeRecipes: player.activeRecipes.length,
        aiDifficulty: player.aiDifficulty ?? null,
        completedRecipes: player.completedRecipes.length,
        guests: player.guests.length,
        name: player.displayName,
        reserve: player.reserve.length,
        score: player.score,
        seat: player.seat,
      })),
      recipeDeck: game.recipeDeck.length,
      rngSeed: game.rngSeed,
      selectedToken: selectedToken ? `${selectedToken.source}:${selectedToken.token.type}` : null,
      turnHand: game.turnHand.length,
      turnPlacements: game.turnPlacements.length,
    } : null,
    issues: visibleIssues,
  };

  const copyReport = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(report, null, 2));
      setCopyState("copied");
    } catch {
      setCopyState("failed");
    }
  };

  const beginDrag = (event: ReactPointerEvent<HTMLElement>) => {
    if ((event.target as HTMLElement).closest("button") || !panelRef.current) {
      return;
    }
    const bounds = panelRef.current.getBoundingClientRect();
    dragRef.current = {
      offsetX: event.clientX - bounds.left,
      offsetY: event.clientY - bounds.top,
      pointerId: event.pointerId,
    };
    setPosition({ left: bounds.left, top: bounds.top });
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const continueDrag = (event: ReactPointerEvent<HTMLElement>) => {
    const drag = dragRef.current;
    const panel = panelRef.current;
    if (!drag || drag.pointerId !== event.pointerId || !panel) {
      return;
    }
    setPosition({
      left: Math.max(8, Math.min(event.clientX - drag.offsetX, window.innerWidth - panel.offsetWidth - 8)),
      top: Math.max(8, Math.min(event.clientY - drag.offsetY, window.innerHeight - Math.min(panel.offsetHeight, window.innerHeight - 16) - 8)),
    });
  };

  const endDrag = (event: ReactPointerEvent<HTMLElement>) => {
    if (dragRef.current?.pointerId === event.pointerId) {
      dragRef.current = null;
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  return (
    <>
      {showInspectionHitboxes ? <InspectionHitboxCoverage /> : null}
      <aside
        className="cf"
        aria-label="Runtime diagnostics"
        ref={panelRef}
        style={position ? ({ bottom: "auto", left: position.left, right: "auto", top: position.top } as CSSProperties) : undefined}
      >
      <header
        className="debug-head"
        onPointerCancel={endDrag}
        onPointerDown={beginDrag}
        onPointerMove={continueDrag}
        onPointerUp={endDrag}
      >
        <div>
          <span className="debug-kicker"><i className={navigator.onLine ? "is-live" : "is-offline"} /> Live inspector</span>
          <strong>Runtime diagnostics</strong>
        </div>
        <div className="debug-head-actions">
          <button className="debug-copy" type="button" onClick={() => void copyReport()}>
            {copyState === "copied" ? "Copied" : copyState === "failed" ? "Copy failed" : "Copy report"}
          </button>
          <button aria-label="Close runtime diagnostics" className="debug-close" type="button" onClick={props.onClose}>
            <span aria-hidden="true">×</span>
          </button>
        </div>
      </header>

      <div className="debug-body">
        <section className="debug-performance">
          <div className="debug-fps">
            <strong>{Math.round(stats.fps)}</strong>
            <span>FPS</span>
          </div>
          <canvas ref={canvasRef} width="320" height="56" aria-hidden="true" />
          <div className="debug-performance-strip">
            <span><b>{Math.round(stats.low)}</b> 1% low</span>
            <span><b>{stats.frameP95.toFixed(1)} ms</b> p95 frame</span>
            <span className={stats.longTasks ? "is-warning" : ""}><b>{stats.longTasks}</b> long tasks</span>
          </div>
        </section>

        <DebugSection title="Session" aside={room ? `${formatDebugAge(roomAge)} ago` : props.appStatus}>
          <div className="debug-metric-grid">
            <DebugMetric label="Backend" value={props.backend} />
            <DebugMetric label="Network" value={stats.network} warn={!navigator.onLine} />
            <DebugMetric label="Room" value={room?.code ?? "none"} />
            <DebugMetric label="Revision" value={room?.version ?? 0} />
            <DebugMetric label="Members" value={room ? `${room.members.length} · ${room.hostUid === props.uid ? "host" : "guest"}` : "0"} />
            <DebugMetric label="Client" value={props.busy ? "working" : props.appStatus} warn={props.appStatus === "error"} />
          </div>
        </DebugSection>

        {game ? (
          <DebugSection title="Game state" aside={`${game.gameMode} · ${game.phase}`}>
            <div className="debug-metric-grid">
              <DebugMetric label="Turn" value={currentPlayer ? `${currentPlayer.displayName} · seat ${currentPlayer.seat}` : "none"} />
              <DebugMetric label="Draws" value={`${game.drawActionsTaken}/${game.drawAllowance}`} />
              <DebugMetric label="Market · bag" value={`${game.market.length} · ${game.bag.length}`} />
              <DebugMetric label="Sweet · guest decks" value={`${game.recipeDeck.length} · ${game.guestDeck.length}`} />
              <DebugMetric label="Party cursor" value={`${game.partyCursor}/${game.partyQueue.length}`} />
              <DebugMetric label="Hand · placed" value={`${game.turnHand.length} · ${game.turnPlacements.length}`} />
              <DebugMetric label="Selected" value={selectedToken ? `${selectedToken.source} · ${selectedToken.token.type}` : "none"} />
              <DebugMetric label="RNG · next ID" value={`${game.rngSeed} · ${game.nextId}`} />
              <DebugMetric label="Helpers used" value={game.usedHelpers.length} />
            </div>
            <div className="debug-player-table">
              {game.players.map((player, index) => (
                <div className={index === game.currentPlayerIndex ? "is-current" : ""} key={player.uid}>
                  <span>{player.seat}</span>
                  <strong>{player.displayName}</strong>
                  <em>{player.score} pts</em>
                  <small>{player.reserve.length} stored · {player.activeRecipes.length} active · {player.completedRecipes.length} served{player.aiDifficulty ? ` · ${player.aiDifficulty}` : ""}</small>
                </div>
              ))}
            </div>
          </DebugSection>
        ) : null}

        <DebugSection title="Geometry" aside={showInspectionHitboxes ? "hitboxes visible" : showOpponentFan ? "guide visible" : "guides hidden"}>
          <div className="debug-metric-grid">
            <DebugMetric
              label="Reachable bars"
              value={`${stats.inspectionReachableBars}/${stats.inspectionBars} · ${stats.inspectionReachablePercent}%`}
              warn={stats.inspectionBars > 0 && stats.inspectionReachableBars !== stats.inspectionBars}
            />
            <DebugMetric label="Element width" value={`${stats.inspectionFullWidthBars}/${stats.inspectionBars} full`} />
            <DebugMetric label="Target size" value={stats.inspectionSize} />
          </div>
          <button
            className="debug-geometry-toggle"
            type="button"
            aria-pressed={showInspectionHitboxes}
            onClick={() => setShowInspectionHitboxes((current) => !current)}
          >
            <span className="debug-geometry-toggle-mark" aria-hidden="true" />
            <span>
              <strong>{showInspectionHitboxes ? "Hide inspection hitboxes" : "Show inspection hitboxes"}</strong>
              <small>Paint only the points that currently receive a click</small>
            </span>
          </button>
          <button
            className="debug-geometry-toggle"
            type="button"
            aria-pressed={showOpponentFan}
            onClick={() => setShowOpponentFan((current) => !current)}
          >
            <span className="debug-geometry-toggle-mark" aria-hidden="true" />
            <span>
              <strong>{showOpponentFan ? "Hide rival semicircle" : "Show rival semicircle"}</strong>
              <small>Draw the ellipse and every board anchor</small>
            </span>
          </button>
        </DebugSection>

        <DebugSection title="Browser health" aside={stats.viewport}>
          <div className="debug-metric-grid">
            <DebugMetric label="DOM nodes" value={stats.domNodes} />
            <DebugMetric label="Resources" value={`${stats.resourceCount} · ${formatDebugBytes(stats.transferBytes)} wire`} />
            <DebugMetric label="Decoded" value={formatDebugBytes(stats.decodedBytes)} />
            <DebugMetric label="Images" value={`${stats.imagesLoaded} loaded · ${stats.imagesPending} pending`} warn={stats.imagesFailed > 0} />
            <DebugMetric label="Image failures" value={stats.imagesFailed} warn={stats.imagesFailed > 0} />
            <DebugMetric label="Audio" value={`${stats.audioPlaying}/${stats.audioElements} playing`} />
            <DebugMetric label="JS heap" value={stats.heapLimit ? `${formatDebugBytes(stats.heapUsed)}/${formatDebugBytes(stats.heapLimit)}` : "unavailable"} />
            <DebugMetric label="Longest task" value={`${stats.longestTask.toFixed(1)} ms`} warn={stats.longestTask >= 100} />
          </div>
        </DebugSection>

        {visibleIssues.length ? (
          <section className="debug-issues">
            <h3>Captured issues</h3>
            {visibleIssues.map((issue) => <p key={issue}>{issue}</p>)}
          </section>
        ) : (
          <footer className="debug-clean"><i /> Runtime signals look clean</footer>
        )}
      </div>
      </aside>
    </>
  );
}

type InspectionCoverageCell = {
  height: number;
  key: string;
  width: number;
  x: number;
  y: number;
};

type InspectionCoverageLabel = {
  key: string;
  text: string;
  x: number;
  y: number;
};

function InspectionHitboxCoverage() {
  const [coverage, setCoverage] = useState<{ cells: InspectionCoverageCell[]; labels: InspectionCoverageLabel[] }>({ cells: [], labels: [] });

  useEffect(() => {
    let frame = 0;
    let lastMeasurement = 0;
    const measure = (now: number) => {
      if (now - lastMeasurement >= 160) {
        setCoverage(measureInspectionCoverage());
        lastMeasurement = now;
      }
      frame = requestAnimationFrame(measure);
    };
    frame = requestAnimationFrame(measure);
    return () => cancelAnimationFrame(frame);
  }, []);

  return createPortal(
    <svg className="debug-inspection-hitbox-layer" aria-hidden="true">
      {coverage.cells.map((cell) => (
        <rect
          className="debug-inspection-hitbox-cell"
          height={cell.height}
          key={cell.key}
          width={cell.width}
          x={cell.x}
          y={cell.y}
        />
      ))}
      {coverage.labels.map((label) => (
        <g className="debug-inspection-hitbox-label" key={label.key} transform={`translate(${label.x} ${label.y})`}>
          <title>{label.text}</title>
          <rect height="15" width="66" />
          <text x="4" y="10.5">LIVE HIT</text>
        </g>
      ))}
    </svg>,
    document.body,
  );
}

function measureInspectionCoverage(): { cells: InspectionCoverageCell[]; labels: InspectionCoverageLabel[] } {
  const cells: InspectionCoverageCell[] = [];
  const labels: InspectionCoverageLabel[] = [];
  const triggers = [...document.querySelectorAll<HTMLButtonElement>(".opponent-board-inspection-trigger")];

  triggers.forEach((trigger, triggerIndex) => {
    const bounds = trigger.getBoundingClientRect();
    if (bounds.width <= 0 || bounds.height <= 0 || bounds.bottom <= 0 || bounds.right <= 0 || bounds.top >= window.innerHeight || bounds.left >= window.innerWidth) {
      return;
    }
    const columns = 32;
    const rows = Math.max(4, Math.round(columns * bounds.height / Math.max(bounds.width, 1)));
    const cellWidth = bounds.width / columns;
    const cellHeight = bounds.height / rows;
    const reachableCells: InspectionCoverageCell[] = [];

    for (let row = 0; row < rows; row += 1) {
      for (let column = 0; column < columns; column += 1) {
        const x = bounds.left + (column + 0.5) * cellWidth;
        const y = bounds.top + (row + 0.5) * cellHeight;
        if (x < 0 || y < 0 || x >= window.innerWidth || y >= window.innerHeight) {
          continue;
        }
        const topElement = document.elementFromPoint(x, y);
        if (topElement !== trigger && !trigger.contains(topElement)) {
          continue;
        }
        reachableCells.push({
          height: cellHeight + 0.35,
          key: `${triggerIndex}-${row}-${column}`,
          width: cellWidth + 0.35,
          x: bounds.left + column * cellWidth,
          y: bounds.top + row * cellHeight,
        });
      }
    }

    cells.push(...reachableCells);
    if (reachableCells.length) {
      const labelCell = reachableCells[Math.floor(reachableCells.length / 2)];
      if (labelCell) {
        labels.push({
          key: `label-${triggerIndex}`,
          text: trigger.getAttribute("aria-label") ?? "Inspection target",
          x: Math.max(2, Math.min(window.innerWidth - 68, labelCell.x - 33)),
          y: Math.max(2, Math.min(window.innerHeight - 17, labelCell.y - 7.5)),
        });
      }
    }
  });

  return { cells, labels };
}

function DebugSection(props: { aside: string; children: ReactNode; title: string }) {
  return (
    <section className="debug-section">
      <header><h3>{props.title}</h3><span>{props.aside}</span></header>
      {props.children}
    </section>
  );
}

function DebugMetric(props: { label: string; value: number | string; warn?: boolean }) {
  return (
    <div className={props.warn ? "debug-metric is-warning" : "debug-metric"}>
      <span>{props.label}</span>
      <strong title={String(props.value)}>{props.value}</strong>
    </div>
  );
}

function readBrowserDebugStats(): Omit<DebugStats, "fps" | "frameP95" | "longTasks" | "longestTask" | "low"> {
  const resources = performance.getEntriesByType("resource") as PerformanceResourceTiming[];
  const images = [...document.images];
  const audio = [...document.querySelectorAll("audio")];
  const memory = (performance as Performance & { memory?: { jsHeapSizeLimit: number; usedJSHeapSize: number } }).memory;
  const connection = (navigator as Navigator & { connection?: { downlink?: number; effectiveType?: string; rtt?: number; saveData?: boolean } }).connection;
  const network = navigator.onLine
    ? [connection?.effectiveType ?? "online", connection?.downlink ? `${connection.downlink} Mbps` : "", connection?.rtt ? `${connection.rtt} ms` : "", connection?.saveData ? "save data" : ""].filter(Boolean).join(" · ")
    : "offline";
  return {
    audioElements: audio.length,
    audioPlaying: audio.filter((element) => !element.paused && !element.ended).length,
    decodedBytes: resources.reduce((sum, entry) => sum + entry.decodedBodySize, 0),
    domNodes: document.getElementsByTagName("*").length,
    heapLimit: memory?.jsHeapSizeLimit ?? 0,
    heapUsed: memory?.usedJSHeapSize ?? 0,
    imagesFailed: images.filter((image) => image.complete && image.naturalWidth === 0).length,
    imagesLoaded: images.filter((image) => image.complete && image.naturalWidth > 0).length,
    imagesPending: images.filter((image) => !image.complete).length,
    inspectionBars: 0,
    inspectionFullWidthBars: 0,
    inspectionReachableBars: 0,
    inspectionReachablePercent: 0,
    inspectionSize: "0 × 0 px",
    network,
    resourceCount: resources.length,
    transferBytes: resources.reduce((sum, entry) => sum + entry.transferSize, 0),
    viewport: `${window.innerWidth}×${window.innerHeight} @${window.devicePixelRatio.toFixed(2)}x`,
  };
}

function readInspectionDebugStats(): Pick<DebugStats, "inspectionBars" | "inspectionFullWidthBars" | "inspectionReachableBars" | "inspectionReachablePercent" | "inspectionSize"> {
  const triggers = [...document.querySelectorAll<HTMLButtonElement>(".opponent-board-inspection-trigger")];
  const measurements = triggers.map((trigger) => {
    const bounds = trigger.getBoundingClientRect();
    let samples = 0;
    let reachable = 0;
    for (let row = 1; row <= 4; row += 1) {
      for (let column = 1; column <= 16; column += 1) {
        const x = bounds.left + bounds.width * column / 17;
        const y = bounds.top + bounds.height * row / 5;
        if (x < 0 || y < 0 || x >= window.innerWidth || y >= window.innerHeight) {
          continue;
        }
        const stack = document.elementsFromPoint(x, y);
        if (!stack.includes(trigger)) {
          continue;
        }
        samples += 1;
        const topElement = stack[0];
        if (topElement === trigger || trigger.contains(topElement)) {
          reachable += 1;
        }
      }
    }
    return {
      boardWidth: trigger.parentElement?.offsetWidth ?? 0,
      height: trigger.offsetHeight,
      reachable,
      samples,
      width: trigger.offsetWidth,
    };
  });
  const sizes = [...new Set(measurements.map((measurement) => `${measurement.width} × ${measurement.height} px`))];
  const totalSamples = measurements.reduce((sum, measurement) => sum + measurement.samples, 0);
  const totalReachable = measurements.reduce((sum, measurement) => sum + measurement.reachable, 0);
  return {
    inspectionBars: measurements.length,
    inspectionFullWidthBars: measurements.filter((measurement) => measurement.boardWidth > 0 && Math.abs(measurement.width - measurement.boardWidth) < 1).length,
    inspectionReachableBars: measurements.filter((measurement) => measurement.samples > 0 && measurement.reachable === measurement.samples).length,
    inspectionReachablePercent: totalSamples > 0 ? Math.round(totalReachable / totalSamples * 100) : 0,
    inspectionSize: sizes.length === 1 ? sizes[0] ?? "0 × 0 px" : sizes.join(" · ") || "0 × 0 px",
  };
}

function debugIssueMessage(reason: unknown): string {
  if (reason instanceof Error) {
    return reason.message;
  }
  if (typeof reason === "string") {
    return reason;
  }
  return "Unhandled promise rejection";
}

function formatDebugBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 ** 2) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
}

function formatDebugAge(milliseconds: number): string {
  if (milliseconds < 1_000) {
    return `${Math.round(milliseconds)} ms`;
  }
  if (milliseconds < 60_000) {
    return `${(milliseconds / 1_000).toFixed(1)} s`;
  }
  return `${Math.floor(milliseconds / 60_000)}m ${Math.floor(milliseconds % 60_000 / 1_000)}s`;
}

function paintDebugGraph(canvas: HTMLCanvasElement | null, history: number[]) {
  const context = canvas?.getContext("2d");
  if (!canvas || !context) {
    return;
  }
  const top = Math.max(70, ...history);
  context.clearRect(0, 0, canvas.width, canvas.height);
  context.strokeStyle = "rgba(92, 72, 52, .14)";
  context.lineWidth = 1;
  for (const target of [30, 60]) {
    const y = canvas.height - target / top * canvas.height;
    context.beginPath();
    context.moveTo(0, y + 0.5);
    context.lineTo(canvas.width, y + 0.5);
    context.stroke();
  }
  const barWidth = canvas.width / 40;
  history.forEach((value, index) => {
    const height = Math.max(4, (value / top) * canvas.height);
    context.fillStyle = value < 45 ? "#e96f77" : value < 58 ? "#dfad45" : "#4fa688";
    context.fillRect(index * barWidth + 1, canvas.height - height, Math.max(2, barWidth - 2), height);
  });
}
