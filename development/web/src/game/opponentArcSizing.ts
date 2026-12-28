type Point = { x: number; y: number };
type Bounds = Pick<DOMRect, "left" | "right" | "top" | "bottom">;

// Reference half-chord and rise as fractions of the table.
const fanShape: Record<number, [number, number]> = {
  3: [.2332, .0344],
  4: [.3286, .129],
  5: [.42135, .1892],
  6: [.4293, .215],
  7: [.4346, .2322],
};
const rowGap = 6;

// Find the vertical extent of a rotated seat only where it shares horizontal
// space with a control or board. Using the whole bounding box wastes the
// triangular gaps at the ends of the arc.
function verticalSpan(corners: Point[], bounds: Bounds) {
  let top = Infinity;
  let bottom = -Infinity;
  for (let i = 0; i < corners.length; i++) {
    const a = corners[i];
    const b = corners[(i + 1) % corners.length];
    if (a.x >= bounds.left && a.x <= bounds.right) {
      top = Math.min(top, a.y);
      bottom = Math.max(bottom, a.y);
    }
    if (a.x === b.x) continue;
    for (const x of [bounds.left, bounds.right]) {
      const t = (x - a.x) / (b.x - a.x);
      if (t <= 0 || t >= 1) continue;
      const y = a.y + t * (b.y - a.y);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
  }
  return { top, bottom };
}

type ArcInput = {
  stage: Bounds;
  count: number;
  controls: Bounds[];
  lower: Bounds[];
  labelHeight: number;
  activeScale: number;
  pageTop: number;
  sideRoom?: number;
};

type ArcLayout = {
  size: number;
  seats: (Point & { rotation: number })[];
  radius: number;
  apex: number;
  rowHeight: number;
  rowWidth: number;
};

export function solveOpponentArc(input: ArcInput): ArcLayout | null {
  if (!fanShape[input.count]) return null;
  const { stage, count } = input;
  const width = stage.right - stage.left;
  const height = stage.bottom - stage.top;
  const [spread, rise] = fanShape[count];
  const original = 2 * Math.atan(Math.min(.25, rise * height / (spread * width)));
  // Keep the full sweep when there is room. On short tables a flatter
  // arc can clear the lower boards. Require a meaningful size gain to
  // give up depth (one percent more width per ten percent less sweep).
  let best: ArcLayout | null = null;
  let bestScore = 0;
  for (const depth of [1, .95, .9, .85, .8, .75, .7, .65, .6, .55]) {
    const weight = .9 + .1 * depth;
    const minSize = Math.max(64, Math.floor(bestScore / weight) + 1);
    const fit = fitAtAngle(input, original * depth, minSize);
    if (fit) {
      best = fit;
      bestScore = fit.size * weight;
    }
  }
  return best;
}

function fitAtAngle(input: ArcInput, angle: number, minSize: number): ArcLayout | null {
  const { stage, count, controls, lower, labelHeight, activeScale, pageTop } = input;
  const width = stage.right - stage.left;
  const height = stage.bottom - stage.top;
  const [spread] = fanShape[count];
  const rowHeight = Math.min(60, width * .032, height * .065);
  const gap = Math.max(3, Math.min(4, width * .002));
  // Each seat's angle on the circle is also the direction of its top
  // edge. The centers of the boards and sweets follow concentric arcs.
  const halfStep = angle / (count - 1);
  const slope = Math.tan(halfStep);
  const tangents = Array.from({ length: count }, (_, i) => {
    const rotation = (2 * i - count + 1) * halfStep;
    return { rotation, cos: Math.cos(rotation), sin: Math.sin(rotation) };
  });

  function fitCurve(size: number): ArcLayout | null {
    const half = size * activeScale / 2;
    const expansion = half - size / 2;
    // The printed boards have a small perspective tilt and a beveled edge.
    const boardBottom = size + expansion + 3 + size * size / 450000;
    const rowBottom = size + expansion + (rowGap + rowHeight) * activeScale;
    // Each radial divider narrows the available space by this much
    // between the bottom of the board and the bottom of the sweets.
    const rowHalf = half - (rowBottom - boardBottom) * slope;
    const labelTop = -expansion - (labelHeight + 6) * activeScale - 2;
    const parts = [
      { half: half * .97 + gap, top: labelTop, bottom: -expansion },
      { half: half + gap, top: -expansion, bottom: boardBottom },
      { half: rowHalf + gap, top: boardBottom, bottom: rowBottom },
    ];

    // Each seat gets half an angular step on either side. The two
    // inward corners must stay inside that sector at full turn scale.
    const minRadius = boardBottom + (half + gap) / slope;
    const edge = Math.max(...parts.map(part => part.half * Math.cos(angle) - part.top * Math.sin(angle)));
    const maxRadius = (width / 2 + (input.sideRoom ?? 0) - edge) / Math.sin(angle);
    if (minRadius > maxRadius || rowHalf <= 0) return null;

    // A tighter spread can avoid the HUD, a wider one the local kitchen.
    // Try the original spread first, then sample the legal range at
    // intervals of at most 8px of horizontal travel at the outer seats.
    const preferred = Math.max(minRadius, Math.min(maxRadius, spread * width / Math.sin(angle)));
    const steps = Math.ceil((maxRadius - minRadius) * Math.sin(angle) / 8);
    for (let step = -1; step <= steps; step++) {
      const radius = step < 0 ? preferred : minRadius + (maxRadius - minRadius) * step / Math.max(1, steps);
      let top = pageTop + 6;
      let limit = stage.bottom;
      for (const { cos, sin } of tangents) {
        if (top > limit) break;
        const x = width / 2 + radius * sin;
        const y = radius * (1 - cos);
        const point = (dx: number, dy: number) => ({
          x: stage.left + x + dx * cos - dy * sin,
          y: y + dx * sin + dy * cos,
        });
        for (const part of parts) {
          const w = part.half;
          top = Math.max(top, pageTop + 6 - y + w * Math.abs(sin) - part.top * cos);
          limit = Math.min(limit, stage.bottom - y - w * Math.abs(sin) - part.bottom * cos);
          if (top > limit) break;
          const left = stage.left + x - w * cos - Math.max(part.top * sin, part.bottom * sin);
          const right = stage.left + x + w * cos - Math.min(part.top * sin, part.bottom * sin);
          const corners = [point(-w, part.top), point(w, part.top), point(w, part.bottom), point(-w, part.bottom)];
          // Leave a pixel for fractional CSS positioning at the two limits.
          for (const control of controls) {
            if (control.right < left || control.left > right) continue;
            top = Math.max(top, control.bottom + 1 - verticalSpan(corners, control).top);
          }
          for (const obstacle of lower) {
            if (obstacle.right < left || obstacle.left > right) continue;
            limit = Math.min(limit, obstacle.top - 1 - verticalSpan(corners, obstacle).bottom);
          }
          if (top > limit) break;
        }
      }
      if (top <= limit) {
        const apex = Math.max(top, Math.min(stage.top - 74, limit)) - stage.top;
        const seats = tangents.map(({ sin, cos, rotation }) => ({
          x: width / 2 + radius * sin, y: radius * (1 - cos), rotation,
        }));
        return { size, seats, radius, apex, rowHeight, rowWidth: 2 * rowHalf / activeScale };
      }
    }
    return null;
  }

  // Skip the size search if this curve cannot beat the current winner.
  let best = fitCurve(minSize);
  if (!best) return null;
  let low = minSize + 1;
  let high = Math.floor(Math.min(width / count, height));
  while (low <= high) {
    const size = Math.floor((low + high) / 2);
    const fit = fitCurve(size);
    if (fit) {
      best = fit;
      low = size + 1;
    } else high = size - 1;
  }
  return best;
}

const upperSelector = ".c21 > *, .cs > *, .cb > *";
const lowerSelector = ".ct, .cu, .cu .cd, .local-end-turn-button, .sweets-deck, .cu .completed-sweets-fan, .recent-activity";

export function observeOpponentArc(stage: HTMLElement) {
  const table = stage.closest(".c1u") ?? stage;
  const seats = Array.from(stage.querySelectorAll<HTMLElement>(".adaptive-opponent-position"));
  const labels = stage.querySelectorAll<HTMLElement>(".adaptive-opponent-position .cd");
  const guide = stage.querySelector<SVGSVGElement>(".opponent-fan-debug-guide");
  const anchors = guide?.querySelectorAll("circle");
  const measure = (selectors: string) =>
    Array.from(table.querySelectorAll<HTMLElement>(selectors)).flatMap(element => {
      const r = element.getBoundingClientRect();
      if (!r.width || !r.height || getComputedStyle(element).visibility === "hidden") return [];
      return [{ left: r.left - 8, right: r.right + 8, top: r.top - 8, bottom: r.bottom + 8 }];
    });
  function clear() {
    delete stage.dataset.fittedArc;
    for (const key of ["--arc-opponent-size", "--arc-shift", "--arc-row-height", "--arc-row-width", "--arc-row-gap"]) {
      stage.style.removeProperty(key);
    }
    for (const seat of seats) {
      for (const key of ["--opponent-fan-x", "--opponent-fan-y", "--opponent-fan-rotation"]) seat.style.removeProperty(key);
    }
  }

  function fit() {
    if (!stage.isConnected) return;
    const css = getComputedStyle(stage);
    if (css.display === "grid") return clear();
    // The solver places seats in layout pixels, before the table camera.
    stage.style.transform = "none";
    const bounds = stage.getBoundingClientRect();
    // The local nameplate travels with its board during the opening deal.
    // Fit the fan around its resting bounds, never the passing nameplate.
    const kitchen = stage.querySelector<HTMLElement>(".cu .ch");
    const flight = kitchen?.style.transform;
    if (kitchen && flight) kitchen.style.removeProperty("transform");
    const lower = measure(lowerSelector);
    if (kitchen && flight) kitchen.style.transform = flight;
    stage.style.removeProperty("transform");
    if (!bounds.width || !bounds.height) return clear();
    const arc = solveOpponentArc({
      stage: bounds, count: seats.length, controls: measure(upperSelector), lower,
      labelHeight: Math.max(22, ...Array.from(labels, label => label.offsetHeight)),
      activeScale: Number(css.getPropertyValue("--active-seat-scale")) || 1.06,
      pageTop: -window.scrollY,
      // Use the page padding equally on both sides, retaining a visible rim.
      sideRoom: Math.max(0, Math.min(bounds.left, document.documentElement.clientWidth - bounds.right) - 10),
    });
    if (!arc) return clear();
    stage.style.setProperty("--arc-opponent-size", `${arc.size}px`);
    stage.style.setProperty("--arc-shift", `${arc.apex}px`);
    stage.style.setProperty("--arc-row-height", `${arc.rowHeight}px`);
    stage.style.setProperty("--arc-row-width", `${arc.rowWidth}px`);
    stage.style.setProperty("--arc-row-gap", `${rowGap}px`);
    arc.seats.forEach(({ x, y, rotation }, i) => {
      const style = seats[i].style;
      style.setProperty("--opponent-fan-x", `${x}px`);
      style.setProperty("--opponent-fan-y", `${y}px`);
      style.setProperty("--opponent-fan-rotation", `${rotation}rad`);
      anchors?.[i]?.setAttribute("cx", String(x));
      anchors?.[i]?.setAttribute("cy", String(y));
    });
    stage.dataset.fittedArc = "";
    const first = arc.seats[0];
    const last = arc.seats[arc.seats.length - 1];
    guide?.querySelector("path")?.setAttribute("d", `M ${first.x} ${first.y} A ${arc.radius} ${arc.radius} 0 0 1 ${last.x} ${last.y}`);
  }

  const observer = new ResizeObserver(fit);
  observer.observe(stage);
  table.querySelectorAll(`.c21, .cs, .cb, ${upperSelector}, ${lowerSelector}`).forEach(element => observer.observe(element));
  labels.forEach(label => observer.observe(label));
  fit();
  return () => {
    observer.disconnect();
    clear();
  };
}
