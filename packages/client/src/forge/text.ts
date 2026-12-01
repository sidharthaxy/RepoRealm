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
