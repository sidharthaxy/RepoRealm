import { A, type C } from "./color.ts";
import { P } from "./palette.ts";
import { PixelBuffer } from "./pixel.ts";

const FONT = "8px Silkscreen";

/**
 * One canvas, kept in memory (`willReadFrequently`), for measuring and drawing every label.
 * A new GPU canvas per label made `getImageData` a synchronous GPU readback: a frame hitch
 * each time a name tag appeared.
 */
let textCtx: CanvasRenderingContext2D | null = null;

/** Make sure the pixel font is loaded before any world text is drawn. */
export async function loadPixelFont(): Promise<void> {
  try {
    await document.fonts.load(FONT);
  } catch {
    // Fall back to the browser's monospace; text stays legible.
  }
}

/**
 * Draw text with the 8 px Silkscreen font, thresholded to hard pixels, with an ink
 * outline. Returns a buffer sized to the text.
 */
export function pixelText(text: string, color: C = P.glint, outline: C | null = P.ink): PixelBuffer {
  if (!textCtx) textCtx = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
  const ctx = textCtx;
  ctx.font = FONT;
  const w = Math.ceil(ctx.measureText(text).width) + 4;
  const h = 12;
  // Resizing clears the canvas and resets its state.
  ctx.canvas.width = w;
  ctx.canvas.height = h;
  ctx.font = FONT;
  ctx.textBaseline = "top";
  ctx.fillStyle = "#fff";
  ctx.fillText(text, 2, 2);
  const img = ctx.getImageData(0, 0, w, h);
  const out = new PixelBuffer(w, h);
  const px = new Uint32Array(img.data.buffer);
  for (let k = 0; k < px.length; k++) if (A(px[k]!) > 110) out.data[k] = color;
  if (outline !== null) out.outline(outline, true);
  const bounds = out.bounds();
  return bounds ? out.crop(bounds.x, bounds.y, bounds.w, bounds.h) : out;
}

/** At most this many characters on one line of a name board: two neighbouring Portals' boards never meet. */
export const BOARD_LINE_MAX = 11;

/**
 * A name as it goes on a board: whole words (or `-` parts) on at most two lines of
 * BOARD_LINE_MAX characters, the rest cut with "…" (Requirement 39.3).
 */
export function boardLines(name: string): string[] {
  const words = name.trim().split(/(?<=-)|\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    const next = cur ? (cur.endsWith("-") ? cur + w : `${cur} ${w}`) : w;
    if (next.length <= BOARD_LINE_MAX || !cur) cur = next;
    else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  const out = lines.slice(0, 2).map((l) => (l.length > BOARD_LINE_MAX ? `${l.slice(0, BOARD_LINE_MAX - 1)}…` : l));
  if (lines.length > 2) out[1] = `${out[1]!.slice(0, BOARD_LINE_MAX - 1).replace(/[\s-]+$/, "")}…`;
  return out;
}

/** A wooden name board for a door or Portal: dark planks, an iron rim, two nails, light text. */
export function nameBoard(name: string, text: C = P.paper[4]!): PixelBuffer {
  const lines = boardLines(name).map((l) => pixelText(l, text, null));
  const w = Math.max(...lines.map((l) => l.w)) + 8;
  const h = lines.length * 9 + 5;
  const b = new PixelBuffer(w, h);
  b.rect(0, 0, w, h, P.ink);
  b.rect(1, 1, w - 2, h - 2, P.wood[1]!);
  for (let y = 2; y < h - 2; y += 3) b.rect(1, y, w - 2, 1, P.wood[0]!);
  b.rect(1, 1, w - 2, 1, P.wood[2]!);
  for (const x of [2, w - 3]) b.set(x, 2, P.iron[4]!);
  lines.forEach((l, k) => b.blit(l, Math.floor((w - l.w) / 2), 3 + k * 9));
  return b;
}
