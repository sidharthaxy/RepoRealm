import { A, type C } from "./color.ts";
import { P } from "./palette.ts";
import { PixelBuffer } from "./pixel.ts";

const FONT = "8px Silkscreen";

let measureCtx: CanvasRenderingContext2D | null = null;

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
  if (!measureCtx) measureCtx = document.createElement("canvas").getContext("2d")!;
  measureCtx.font = FONT;
  const w = Math.ceil(measureCtx.measureText(text).width) + 4;
  const h = 12;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d")!;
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
