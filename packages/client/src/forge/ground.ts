import type { AreaLayout, BackWall, FloorKind, Prop, WallDecor } from "@reporealm/shared";
import { hashString } from "@reporealm/shared";
import { pick, rampFrom, type C } from "./color.ts";
import { decalColor, portalSwirl, windowDecal, type SkyKind } from "./decals.ts";
import { drawBox, EDGE, HH, HW, isoX, isoY, type Shader } from "./iso.ts";
import { floorColor, foundationColor, themeWallStyle, wallFaceColor, wallTopColor, type WallStyle } from "./materials.ts";
import { hash3 } from "./noise.ts";
import { P } from "./palette.ts";
import { PixelBuffer } from "./pixel.ts";
import { planeQuad, type Art } from "./props/common.ts";
import { fireplace, sconce } from "./props/tavern.ts";

/** Props baked into the backdrop instead of being sorted sprites. */
export const BAKED_PROPS = new Set<Prop["kind"]>(["rug", "fireplace", "sconce"]);

export interface Overlay {
  frames: PixelBuffer[];
  x: number;
  y: number;
  fps: number;
  /** Window glass for this sky; the renderer crossfades these with the time of day. */
  sky?: SkyKind;
  /** A Portal's Crypt, and its swirl redrawn in another colour (its health, Requirement 45.2). */
  portal?: { place: string; recolor: (color: string) => PixelBuffer[] };
}

export interface Backdrop {
  buf: PixelBuffer;
  /** Buffer pixel where world (0, 0, 0) lands. */
  ox: number;
  oy: number;
  overlays: Overlay[];
}

function backWallShader(wall: BackWall, style: WallStyle, slab: number): Shader {
  const roomFace = wall.side === "j0" ? 1 : 2;
  const lo = wall.side === "j0" ? 0 : -0.5;
  return (s) => {
    if (s.face === 0) return wallTopColor(style, s.i, s.j, s.px, s.py, s.edge);
    const u = s.face === 1 ? s.i : s.j;
    if (s.z < 0) return foundationColor(style === "crypt" ? "crypt" : "tavern", { ...s, z: s.z }, slab);
    if (s.face !== roomFace) return wallFaceColor(style, u * 1.7, s.z, wall.height, s.px, s.py, -1, s.edge);
    for (const d of wall.decor) {
      if (u >= d.at && u < d.at + d.width && s.z >= d.z0 && s.z < d.z1) {
        const w = d.width * HW;
        const h = d.z1 - d.z0;
        const lx = wall.side === "j0" ? (u - d.at) * HW : (d.at + d.width - u) * HW;
        const c = decalColor(d, lx, s.z - d.z0, w, h, s.px, s.py, lo);
        if (c) return c;
      }
    }
    let c = wallFaceColor(style, u, s.z, wall.height, s.px, s.py, lo, s.edge);
    if (s.edge & EDGE.BOTTOM) c = P.ink;
    return c;
  };
}

function rugShader(p: Prop): Shader {
  const i0 = p.i;
  const j0 = p.j;
  const i1 = p.i + (p.w ?? 1);
  const j1 = p.j + (p.d ?? 1);
  const r = p.color ? rampFrom(p.color) : P.crimson;
  return (s) => {
    if (s.face !== 0) return pick(r, 0);
    const ei = Math.min(s.i - i0, i1 - s.i);
    const ej = Math.min(s.j - j0, j1 - s.j);
    const e = Math.min(ei, ej);
    if (ei < 0.06 && (Math.floor(s.px) + Math.floor(s.py)) % 2 === 0) return pick(P.paper, 3);
    if (e < 0.08) return pick(r, 1);
    if (e < 0.14) return pick(P.gold, 3);
    if (e < 0.32) {
      const t = ((s.i + s.j) * 4) % 1;
      return pick(r, t < 0.5 ? 1.6 : 2.2);
    }
    if (e < 0.37) return pick(P.gold, 2.6);
    const fu = ((s.i - i0) * 2) % 1;
    const fv = ((s.j - j0) * 2) % 1;
    const dd = Math.abs(fu - 0.5) + Math.abs(fv - 0.5);
    if (dd < 0.14) return pick(P.gold, 3.4);
    if (dd > 0.42 && dd < 0.5) return pick(r, 1.8);
    return pick(r, 2.6 + (hash3(s.px, s.py, 3) > 0.92 ? -0.6 : 0));
  };
}

/** Stamp small details (tufts, flowers, leaves, puddles) onto the ground. */
function groundDetail(buf: PixelBuffer, ox: number, oy: number, layout: AreaLayout, seed: number): void {
  for (let j = 0; j < layout.h; j++)
    for (let i = 0; i < layout.w; i++) {
      const k = j * layout.w + i;
      const f = layout.floor[k];
      if (layout.solid[k] && f !== "grass") continue;
      if (f === "grass") {
        for (let n = 0; n < 4; n++) {
          const wi = i + hash3(i, j * 7 + n, seed) * 0.9 + 0.05;
          const wj = j + hash3(i * 5 + n, j, seed + 1) * 0.9 + 0.05;
          const x = Math.round(ox + isoX(wi, wj));
          const y = Math.round(oy + isoY(wi, wj));
          const r = hash3(i, j, seed + n * 13);
          if (r < 0.55) {
            buf.set(x, y, pick(P.grass, 5));
            buf.set(x - 1, y - 1, pick(P.grass, 4));
            buf.set(x + 1, y - 1, pick(P.grass, 5));
            buf.set(x, y + 1, pick(P.grass, 1));
          } else if (r < 0.62) {
            const petal = [P.snow[2]!, P.gold[4]!, P.violet[4]!, P.crimson[4]!][n % 4]!;
            buf.set(x, y - 1, petal);
            buf.set(x, y, pick(P.grass, 4));
          } else if (r < 0.7) {
            buf.set(x, y, pick(P.autumn, 3 + (n % 2)));
            buf.set(x + 1, y, pick(P.autumn, 2));
          }
        }
      } else if (f === "crypt" && !layout.solid[k] && hash3(i, j, seed + 99) < 0.035) {
        const x = Math.round(ox + isoX(i + 0.5, j + 0.5));
        const y = Math.round(oy + isoY(i + 0.5, j + 0.5));
        buf.ellipse(x - 6, y - 2, 12, 5, pick(P.glass, 1));
        buf.ellipse(x - 4, y - 2, 7, 3, pick(P.glass, 2));
        buf.set(x - 2, y - 1, pick(P.glass, 4));
      }
    }
}

export function bakeBackdrop(layout: AreaLayout): Backdrop {
  const theme = layout.theme;
  const style = themeWallStyle(theme);
  const slab = layout.slabDepth;
  const wallTop = Math.max(0, ...layout.backWalls.map((w) => w.height));
  const m = 4;
  const minX = isoX(0, layout.h + 0.5) - m;
  const maxX = isoX(layout.w + 0.5, 0) + m;
  const minY = isoY(-0.5, -0.5, wallTop) - m;
  const maxY = isoY(layout.w, layout.h, -slab) + m;
  const W = Math.ceil(maxX - minX);
  const H = Math.ceil(maxY - minY);
  const buf = new PixelBuffer(W, H);
  const ox = -minX;
  const oy = -minY;
  const seed = hashString(layout.id);
  const overlays: Overlay[] = [];

  // Back walls first (they sit behind every floor tile).
  for (const wall of layout.backWalls) {
    const shader = backWallShader(wall, style, slab);
    const box =
      wall.side === "j0"
        ? { i0: wall.from, i1: wall.to, j0: -wall.thickness, j1: 0, z0: -slab, z1: wall.height }
        : { i0: -wall.thickness, i1: 0, j0: wall.from, j1: wall.to, z0: -slab, z1: wall.height };
    drawBox(buf, ox, oy, box, shader);
    for (const d of wall.decor) {
      if (d.kind === "portal") overlays.push(portalOverlay(wall, d, ox, oy));
      if (d.kind === "window") for (const sky of ["dawn", "day", "dusk"] as const) overlays.push(windowOverlay(wall, d, ox, oy, sky));
    }
  }

  const isGround = (i: number, j: number) => {
    if (i < 0 || j < 0 || i >= layout.w || j >= layout.h) return false;
    const k = j * layout.w + i;
    return layout.floor[k] !== "none" || layout.wallH[k]! > 0;
  };
  const kindAt = (i: number, j: number): FloorKind => {
    if (i < 0 || j < 0 || i >= layout.w || j >= layout.h) return "none";
    return layout.floor[j * layout.w + i]!;
  };
  const ctx = { kindAt, seed };

  // Floor tiles, back to front, each standing on its slab.
  for (let sum = 0; sum <= layout.w + layout.h - 2; sum++) {
    for (let i = 0; i <= sum; i++) {
      const j = sum - i;
      if (!isGround(i, j)) continue;
      let kind = kindAt(i, j);
      if (kind === "none") kind = theme === "crypt" ? "crypt" : "stone";
      const faces = 1 | (isGround(i, j + 1) ? 0 : 2) | (isGround(i + 1, j) ? 0 : 4);
      drawBox(buf, ox, oy, { i0: i, j0: j, i1: i + 1, j1: j + 1, z0: -slab, z1: 0 }, (s) => {
        if (s.face === 0) return floorColor(kind, s, ctx);
        return foundationColor(theme, s, slab);
      }, faces);
    }
  }

  // Rugs.
  for (const p of layout.props) {
    if (p.kind !== "rug") continue;
    drawBox(buf, ox, oy, { i0: p.i, j0: p.j, i1: p.i + (p.w ?? 1), j1: p.j + (p.d ?? 1), z0: 0, z1: 1 }, rugShader(p));
  }

  groundDetail(buf, ox, oy, layout, seed);

  // Wall-mounted and hearth props.
  for (const p of layout.props) {
    let art: Art | null = null;
    if (p.kind === "fireplace") art = fireplace();
    else if (p.kind === "sconce") art = sconce(p.facing ?? "+j");
    if (!art) continue;
    const x = Math.round(ox + isoX(p.i, p.j) - art.ax);
    const y = Math.round(oy + isoY(p.i, p.j) - art.ay);
    buf.blit(art.buf, x, y);
  }

  buf.outline(P.ink);
  return { buf, ox, oy, overlays };
}

function portalOverlay(wall: BackWall, d: WallDecor, ox: number, oy: number): Overlay {
  const axis = wall.side === "j0" ? ("j" as const) : ("i" as const);
  const plane = { axis, at: 0, u0: d.at, u1: d.at + d.width, z0: d.z0, z1: d.z1 };
  const corners: [number, number][] = [];
  for (const u of [d.at, d.at + d.width])
    for (const z of [d.z0, d.z1]) {
      const wi = axis === "j" ? u : 0;
      const wj = axis === "j" ? 0 : u;
      corners.push([isoX(wi, wj), isoY(wi, wj, z)]);
    }
  const x0 = Math.floor(ox + Math.min(...corners.map((c) => c[0]))) - 1;
  const y0 = Math.floor(oy + Math.min(...corners.map((c) => c[1]))) - 1;
  const w = Math.ceil(Math.max(...corners.map((c) => c[0])) - Math.min(...corners.map((c) => c[0]))) + 3;
  const h = Math.ceil(Math.max(...corners.map((c) => c[1])) - Math.min(...corners.map((c) => c[1]))) + 3;
  const draw = (color: string): PixelBuffer[] =>
    Array.from({ length: 8 }, (_, f) => {
      const b = new PixelBuffer(w, h);
      planeQuad(b, ox - x0, oy - y0, plane, (lx, lz, pw, ph) => portalSwirl(lx, lz, pw, ph, f, color));
      return b;
    });
  return { frames: draw(d.color ?? "#4aa0ff"), x: x0, y: y0, fps: 8, ...(d.label ? { portal: { place: d.label, recolor: draw } } : {}) };
}

/** One free-standing crypt wall block, textured in world coordinates so blocks join seamlessly. */
export function wallBlock(layout: AreaLayout, i: number, j: number): Art {
  const k = j * layout.w + i;
  const h = layout.wallH[k]!;
  const style: WallStyle = themeWallStyle(layout.theme);
  const hAt = (a: number, b: number) => (a < 0 || b < 0 || a >= layout.w || b >= layout.h ? 0 : layout.wallH[b * layout.w + a]!);
  const m = 2;
  const buf = new PixelBuffer(32 + m * 2, 16 + h + m * 2);
  const ox = HW + m;
  const oy = h + m;
  const showLeft = hAt(i, j + 1) < h;
  const showRight = hAt(i + 1, j) < h;
  const faces = 1 | (showLeft ? 2 : 0) | (showRight ? 4 : 0);
  drawBox(buf, ox, oy, { i0: 0, j0: 0, i1: 1, j1: 1, z0: 0, z1: h }, (s) => {
    const wi = i + s.i;
    const wj = j + s.j;
    if (s.face === 0) {
      let c: C = wallTopColor(style, wi, wj, s.px + i * 7, s.py + j * 3, s.edge & ~EDGE.TOP_SIL);
      if (s.edge & EDGE.TOP_SIL) {
        const nearI = s.i < 0.12 && hAt(i - 1, j) < h;
        const nearJ = s.j < 0.12 && hAt(i, j - 1) < h;
        if (nearI || nearJ) c = pick(P.coldStone, 3.4);
      }
      if (s.edge & EDGE.TOP_FRONT) {
        const front = (s.i > 0.85 && hAt(i + 1, j) < h) || (s.j > 0.85 && hAt(i, j + 1) < h);
        if (!front) c = wallTopColor(style, wi, wj, s.px, s.py, 0);
      }
      return c;
    }
    const u = s.face === 1 ? wi : wj;
    const lo = s.face === 1 ? 0 : -1;
    if (s.edge & EDGE.BOTTOM) return P.ink;
    return wallFaceColor(style, u, s.z, h, s.px + i * 5, s.py + j * 3, lo, s.edge);
  }, faces);
  // Outline only where the block meets open space.
  const out = new PixelBuffer(buf.w, buf.h);
  out.blit(buf, 0, 0);
  out.outline(P.ink);
  for (let py = 0; py < out.h; py++)
    for (let px = 0; px < out.w; px++) {
      if (buf.opaque(px, py) || !out.opaque(px, py)) continue;
      // Drop outline pixels that lie toward a neighbouring wall of the same height.
      const sx = px + 0.5 - ox;
      const sy = py + 0.5 - oy + h;
      const a = sy / HH;
      const b = sx / HW;
      const ti = (a + b) / 2;
      const tj = (a - b) / 2;
      if ((ti < 0.05 && hAt(i - 1, j) >= h) || (tj < 0.05 && hAt(i, j - 1) >= h) || (ti > 0.95 && hAt(i + 1, j) >= h) || (tj > 0.95 && hAt(i, j + 1) >= h)) out.put(px, py, 0);
    }
  return { buf: out, ax: ox, ay: oy };
}

/** Glass of one window under a given sky. Pixels equal to the baked night version are left empty. */
function windowOverlay(wall: BackWall, d: WallDecor, ox: number, oy: number, sky: SkyKind): Overlay {
  const axis = wall.side === "j0" ? ("j" as const) : ("i" as const);
  const lo = wall.side === "j0" ? 0 : -0.5;
  const plane = { axis, at: 0, u0: d.at, u1: d.at + d.width, z0: d.z0, z1: d.z1 };
  const corners: [number, number][] = [];
  for (const u of [d.at, d.at + d.width])
    for (const z of [d.z0, d.z1]) {
      const wi = axis === "j" ? u : 0;
      const wj = axis === "j" ? 0 : u;
      corners.push([isoX(wi, wj), isoY(wi, wj, z)]);
    }
  const x0 = Math.floor(ox + Math.min(...corners.map((c) => c[0]))) - 1;
  const y0 = Math.floor(oy + Math.min(...corners.map((c) => c[1]))) - 1;
  const w = Math.ceil(Math.max(...corners.map((c) => c[0])) - Math.min(...corners.map((c) => c[0]))) + 3;
  const h = Math.ceil(Math.max(...corners.map((c) => c[1])) - Math.min(...corners.map((c) => c[1]))) + 3;
  const b = new PixelBuffer(w, h);
  planeQuad(b, ox - x0, oy - y0, plane, (lx, lz, pw, ph) => {
    const c = windowDecal(lx, lz, pw, ph, 0, 0, lo, sky);
    return c === windowDecal(lx, lz, pw, ph, 0, 0, lo, "night") ? 0 : c;
  });
  return { frames: [b], x: x0, y: y0, fps: 0, sky };
}
