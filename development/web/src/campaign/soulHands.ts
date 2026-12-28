// The first six plates in soul.webp hold the supplied artwork. The last
// eighteen rows contain 80 x 80 drawings from dream-land/soul-hands.mjs.
const sheetTop = 6*184;
const tileWidth = 80, tileHeight = 80, columns = 3;
const views = { cup: 0, fan: 1, loft: 2, cross: 3 } as const;
export type Shape = keyof typeof views;
export type Hand = {
  x: number; y: number; angle: number; scale: number;
  shape: Shape; open: number; point?: number; shade?: number;
};

export function drawHand(ctx:CanvasRenderingContext2D, atlas:HTMLImageElement, side:number, hand:Hand) {
  // For each side, both views meet at the same partially curled hand.
  // The opening is sampled in half steps, giving 15 positions per view.
  const frame = Math.max(0, Math.min(14, Math.round(hand.open*2)));
  // The final two spare cells lead into the extended left index.
  const column = side<0 ? 0 : 1;
  const step = Math.round(3*(hand.point??0));
  const cell = step===3 ? 10+column : step>0 ? 51+step
    : frame<=4 ? 2*frame+column : 4*(frame-2)+views[hand.shape];
  ctx.save();
  ctx.translate(Math.round(hand.x),Math.round(hand.y));
  ctx.rotate(hand.angle);
  ctx.scale(hand.scale,hand.scale);
  ctx.globalAlpha = 1-(hand.shade??0);
  const x = (cell%columns)*tileWidth, y = sheetTop+Math.floor(cell/columns)*tileHeight;
  // The palm pivot remains at (32,32) in the wider tile.
  ctx.drawImage(atlas,x,y,tileWidth,tileHeight,-32,-32,tileWidth,tileHeight);
  ctx.restore();
}
