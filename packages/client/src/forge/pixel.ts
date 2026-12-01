import { A, B, G, R, rgba, type C } from "./color.ts";

/** An RGBA pixel buffer with pixel-exact drawing primitives (no anti-aliasing). */
export class PixelBuffer {
  readonly data: Uint32Array;

  constructor(
    readonly w: number,
    readonly h: number,
  ) {
    this.data = new Uint32Array(w * h);
  }

  inb(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.w && y < this.h;
  }

  get(x: number, y: number): C {
    x |= 0;
    y |= 0;
    return this.inb(x, y) ? this.data[y * this.w + x]! : 0;
  }

  opaque(x: number, y: number): boolean {
    return A(this.get(x, y)) > 0;
  }

  /** Write a colour; colours with partial alpha blend over what is there. */
  set(x: number, y: number, c: C): void {
    x = Math.floor(x);
    y = Math.floor(y);
    if (!this.inb(x, y)) return;
    const a = A(c);
    if (a === 0) return;
    const k = y * this.w + x;
    if (a === 255) {
      this.data[k] = c;
      return;
    }
    const d = this.data[k]!;
    const da = A(d);
    if (da === 0) {
      this.data[k] = c;
      return;
    }
    const t = a / 255;
    const oa = Math.min(255, a + da * (1 - t));
    this.data[k] = rgba(
      Math.round(R(c) * t + R(d) * (1 - t)),
      Math.round(G(c) * t + G(d) * (1 - t)),
      Math.round(B(c) * t + B(d) * (1 - t)),
      Math.round(oa),
    );
  }

  /** Overwrite unconditionally (including with transparency). */
  put(x: number, y: number, c: C): void {
    x = Math.floor(x);
    y = Math.floor(y);
    if (this.inb(x, y)) this.data[y * this.w + x] = c;
  }

  clear(): void {
    this.data.fill(0);
  }

  rect(x: number, y: number, w: number, h: number, c: C): void {
    for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) this.set(xx, yy, c);
  }

  hline(x0: number, x1: number, y: number, c: C): void {
    if (x1 < x0) [x0, x1] = [x1, x0];
    for (let x = x0; x <= x1; x++) this.set(x, y, c);
  }

  vline(x: number, y0: number, y1: number, c: C): void {
    if (y1 < y0) [y0, y1] = [y1, y0];
    for (let y = y0; y <= y1; y++) this.set(x, y, c);
  }

  line(x0: number, y0: number, x1: number, y1: number, c: C): void {
    x0 = Math.round(x0);
    y0 = Math.round(y0);
    x1 = Math.round(x1);
    y1 = Math.round(y1);
    const dx = Math.abs(x1 - x0);
    const dy = -Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    for (;;) {
      this.set(x0, y0, c);
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) {
        err += dy;
        x0 += sx;
      }
      if (e2 <= dx) {
        err += dx;
        y0 += sy;
      }
    }
  }

  /** Filled ellipse inscribed in the rectangle [x, x + w) × [y, y + h). */
  ellipse(x: number, y: number, w: number, h: number, c: C): void {
    const cx = x + w / 2;
    const cy = y + h / 2;
    const rx = w / 2;
    const ry = h / 2;
    for (let yy = Math.floor(y); yy < Math.ceil(y + h); yy++)
      for (let xx = Math.floor(x); xx < Math.ceil(x + w); xx++) {
        const dx = (xx + 0.5 - cx) / rx;
        const dy = (yy + 0.5 - cy) / ry;
        if (dx * dx + dy * dy <= 1) this.set(xx, yy, c);
      }
  }

  /** Ellipse outline (one pixel wide). */
  ring(x: number, y: number, w: number, h: number, c: C): void {
    const tmp = new PixelBuffer(this.w, this.h);
    tmp.ellipse(x, y, w, h, 0xffffffff);
    for (let yy = 0; yy < this.h; yy++)
      for (let xx = 0; xx < this.w; xx++) {
        if (!tmp.get(xx, yy)) continue;
        if (!tmp.get(xx - 1, yy) || !tmp.get(xx + 1, yy) || !tmp.get(xx, yy - 1) || !tmp.get(xx, yy + 1)) this.set(xx, yy, c);
      }
  }

  /** Scanline polygon fill using pixel centres. */
  poly(pts: [number, number][], c: C): void {
    if (pts.length < 3) return;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const [, y] of pts) {
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }
    for (let y = Math.floor(minY); y <= Math.ceil(maxY); y++) {
      const sy = y + 0.5;
      const xs: number[] = [];
      for (let k = 0; k < pts.length; k++) {
        const [x0, y0] = pts[k]!;
        const [x1, y1] = pts[(k + 1) % pts.length]!;
        if ((y0 <= sy && y1 > sy) || (y1 <= sy && y0 > sy)) xs.push(x0 + ((sy - y0) / (y1 - y0)) * (x1 - x0));
      }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const xa = Math.ceil(xs[k]! - 0.5);
        const xb = Math.floor(xs[k + 1]! - 0.5);
        for (let x = xa; x <= xb; x++) this.set(x, y, c);
      }
    }
  }

  /** Copy `src` onto this buffer at (dx, dy), optionally mirrored. Transparent pixels are skipped. */
  blit(src: PixelBuffer, dx: number, dy: number, flip = false, tint?: (c: C) => C): void {
    for (let y = 0; y < src.h; y++)
      for (let x = 0; x < src.w; x++) {
        let c = src.data[y * src.w + x]!;
        if (A(c) === 0) continue;
        if (tint) c = tint(c);
        this.set(dx + (flip ? src.w - 1 - x : x), dy + y, c);
      }
  }

  /** Recolour every pixel matching `from`. */
  replace(from: C, to: C): void {
    for (let k = 0; k < this.data.length; k++) if (this.data[k] === from) this.data[k] = to;
  }

  /** Add a one-pixel outline around opaque pixels (4-neighbourhood, optionally 8). */
  outline(c: C, diagonal = false): this {
    const src = this.data.slice();
    const w = this.w;
    const h = this.h;
    const op = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && A(src[y * w + x]!) > 40;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        if (A(src[y * w + x]!) > 40) continue;
        let hit = op(x - 1, y) || op(x + 1, y) || op(x, y - 1) || op(x, y + 1);
        if (!hit && diagonal) hit = op(x - 1, y - 1) || op(x + 1, y - 1) || op(x - 1, y + 1) || op(x + 1, y + 1);
        if (hit) this.data[y * w + x] = c;
      }
    return this;
  }

  /**
   * Rim shading: every opaque pixel whose neighbour at (dx, dy) is transparent gets `c`.
   * Use (+1, +1) for a shadow rim and (-1, -1) for a highlight rim.
   */
  rim(c: C, dx: number, dy: number, only?: C): this {
    const src = this.data.slice();
    const w = this.w;
    for (let y = 0; y < this.h; y++)
      for (let x = 0; x < w; x++) {
        const v = src[y * w + x]!;
        if (A(v) === 0) continue;
        if (only !== undefined && v !== only) continue;
        const nx = x + dx;
        const ny = y + dy;
        const nb = nx >= 0 && ny >= 0 && nx < w && ny < this.h ? src[ny * w + nx]! : 0;
        if (A(nb) === 0) this.data[y * w + x] = c;
      }
    return this;
  }

  flipX(): PixelBuffer {
    const out = new PixelBuffer(this.w, this.h);
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) out.data[y * this.w + (this.w - 1 - x)] = this.data[y * this.w + x]!;
    return out;
  }

  crop(x: number, y: number, w: number, h: number): PixelBuffer {
    const out = new PixelBuffer(w, h);
    for (let yy = 0; yy < h; yy++) for (let xx = 0; xx < w; xx++) out.data[yy * w + xx] = this.get(x + xx, y + yy);
    return out;
  }

  /** Bounding box of opaque pixels, or null when empty. */
  bounds(): { x: number; y: number; w: number; h: number } | null {
    let x0 = this.w;
    let y0 = this.h;
    let x1 = -1;
    let y1 = -1;
    for (let y = 0; y < this.h; y++)
      for (let x = 0; x < this.w; x++)
        if (A(this.data[y * this.w + x]!) > 0) {
          if (x < x0) x0 = x;
          if (y < y0) y0 = y;
          if (x > x1) x1 = x;
          if (y > y1) y1 = y;
        }
    return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  }

  /** `readback`: keep the canvas in memory, so encoding it (toDataURL) needs no GPU readback. */
  toCanvas(readback = false): HTMLCanvasElement {
    const canvas = document.createElement("canvas");
    canvas.width = this.w;
    canvas.height = this.h;
    const ctx = canvas.getContext("2d", readback ? { willReadFrequently: true } : undefined)!;
    const bytes = new Uint8ClampedArray(this.data.buffer.slice(0) as ArrayBuffer);
    ctx.putImageData(new ImageData(bytes, this.w, this.h), 0, 0);
    return canvas;
  }

  toDataURL(): string {
    return this.toCanvas(true).toDataURL("image/png");
  }
}
