// A rotated board's bounding box includes the empty corners. Recover
// the card's face dimensions so both overlays meet the printed edges.
export function recipePose(element: HTMLElement) {
  // The grove has real foreground geometry on the board. Remember where
  // the old face sat before it is removed, even if the board later moves.
  const host = element.closest<HTMLElement>("[data-crown=grove] .adaptive-table .ch");
  // The print can extend a few pixels beyond its calibrated grid cell.
  const panel = host && element.querySelector<HTMLElement>(".recipe-art-panel");
  const rect = (panel ?? element).getBoundingClientRect();
  if (host && panel && rect.width && rect.height) {
    const box = host.getBoundingClientRect();
    if (box.width && box.height) return { rect, angle: 0, grove: {
      host, panel,
      style: {
        left: (rect.left - box.left) * 100 / box.width + "%",
        top: (rect.top - box.top) * 100 / box.height + "%",
        width: rect.width * 100 / box.width + "%",
        height: rect.height * 100 / box.height + "%",
      },
    } };
  }
  const board = element.closest(".adaptive-opponent-position");
  const transform = board && getComputedStyle(board).transform;
  if (!transform || transform === "none" || !rect.width || !rect.height) {
    return { rect, angle: 0 };
  }

  const matrix = new DOMMatrixReadOnly(transform);
  const angle = Math.atan2(matrix.b, matrix.a);
  const aspect = element.offsetWidth / (element.offsetHeight || 1);
  const height = rect.height / (Math.abs(Math.cos(angle)) + aspect * Math.abs(Math.sin(angle)));
  const width = height * aspect;
  return {
    rect: new DOMRect(rect.left + (rect.width - width) / 2, rect.top + (rect.height - height) / 2, width, height),
    angle,
  };
}
