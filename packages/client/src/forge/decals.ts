import type { WallDecor } from "@reporealm/shared";
import { hex, mix, pick, rampFrom, type C, type Ramp } from "./color.ts";
import { hash3, vnoise } from "./noise.ts";
import { P } from "./palette.ts";

/**
 * Wall decorations drawn in face-local pixel space: lx runs left → right along the wall
 * (0 … w), lz runs bottom → top (0 … h). Return 0 to let the wall show through.
 * `lo` is the face light offset.
 */
export function decalColor(d: WallDecor, lx: number, lz: number, w: number, h: number, px: number, py: number, lo: number): C {
  switch (d.kind) {
    case "window":
      return windowDecal(lx, lz, w, h, px, py, lo);
    case "door":
      return doorDecal(lx, lz, w, h, px, py, lo);
    case "gate":
      return gateDecal(lx, lz, w, h, px, py, lo);
    case "banner":
      return bannerDecal(lx, lz, w, h, lo, d.color ?? "#922a2a", d.variant ?? 0);
    case "shelf":
      return shelfDecal(lx, lz, w, h, px, py, lo);
    case "board":
      return boardDecal(lx, lz, w, h, px, py, lo);
    case "shield":
      return shieldDecal(lx, lz, w, h, lo, d.color ?? "#922a2a");
    case "portal":
      return portalFrameDecal(lx, lz, w, h, px, py, lo, d.color ?? "#4aa0ff");
    case "trophies":
      return trophyDecal(lx, lz, w, h, px, py, lo);
    case "garland":
      return garlandDecal(lx, lz, h, lo);
    case "calendar":
      return calendarDecal(lx, lz, w, h, lo);
    default:
      return 0;
  }
}

/**
 * The Guild_Hall's wall calendar (it opens the Almanac): a parchment page pinned to the wall,
 * a crimson month header, the days of the week, and a grid of dates. Past days are ticked
 * off in red, today is filled in crimson, and the last day of the month is a pumpkin.
 */
function calendarDecal(lx: number, lz: number, w: number, h: number, lo: number): C {
  const fx = Math.floor(lx);
  const fz = Math.floor(lz);
  const right = Math.floor(w) - 2;
  const top = Math.floor(h) - 5;
  // The brass pin through the middle of the header.
  const mid = Math.floor(w / 2);
  if (fz >= top && fz <= top + 2 && Math.abs(fx - mid) <= 1 && !(fz === top + 2 && fx !== mid)) {
    if (fx === mid - 1 && fz === top + 1) return pick(P.brass, 4);
    if (fx === mid + 1 && fz === top) return pick(P.brass, 1);
    return pick(P.brass, 3 + lo);
  }
  // Its shadow on the wall, right and below.
  if ((fx === right + 1 && fz >= 1 && fz < top) || (fz === 0 && fx >= 2 && fx <= right + 1)) return pick(P.warmStone, 1 + lo);
  if (fx < 1 || fx > right || fz < 1 || fz > top) return 0;
  // A dog-eared bottom-right corner.
  const ear = fx - (right - 4) + (5 - fz);
  if (fx >= right - 4 && fz <= 5 && ear >= 4) {
    if (ear >= 7) return pick(P.warmStone, 1 + lo);
    return ear === 4 ? pick(P.paper, 0) : pick(P.paper, 2 + lo);
  }
  if (fx === 1 || fx === right || fz === 1) return pick(P.paper, 0);
  // Month header: crimson band with the month's name as a pale stroke.
  if (fz >= top - 5) {
    if (fz === top) return pick(P.crimson, 4 + lo);
    if ((fz === top - 2 || fz === top - 3) && fx >= mid - 5 && fx <= mid + 4 && (fx - mid + 5) % 4 !== 3) return pick(P.paper, 4);
    return pick(P.crimson, (fz === top - 5 ? 1.6 : 2.6) + lo);
  }
  const gc = fx - 2;
  const col = Math.floor(gc / 3);
  const inCol = gc >= 0 && col < 7 && gc % 3 < 2;
  // Days of the week; Sunday in red.
  if (fz === top - 7) return inCol && gc % 3 === 0 ? pick(col === 0 ? P.crimson : P.paper, col === 0 ? 2 : 1) : pick(P.paper, 3 + lo);
  const gr = top - 8 - fz;
  const row = Math.floor(gr / 3);
  if (gr < 0 || row >= 5) return pick(P.paper, 3 + lo + (hash3(fx, fz, 61) > 0.93 ? -0.6 : 0));
  // Grid lines between the cells.
  if (!inCol || gr % 3 === 0) return pick(P.paper, 2 + lo);
  const day = row * 7 + col - 1;
  const first = gc % 3 === 0;
  const upper = gr % 3 === 1;
  const weekend = col === 0 || col === 6;
  const cell = pick(P.paper, (weekend ? 3 : 4) + lo);
  if (day < 0 || day > 30) return cell;
  const today = 15;
  if (day === today) return first && upper ? pick(P.crimson, 4) : pick(P.crimson, 3);
  if (day === 30) return pick(P.pumpkin, upper ? 4 : 3);
  // A date as one inked pixel; days gone by are ticked off in red.
  return first && upper ? (day < today ? pick(P.crimson, 2) : pick(P.paper, 0)) : cell;
}

/**
 * A Halloween garland: a sagging string between pins with orange and purple pennants,
 * and a tiny pumpkin every third charm.
 */
function garlandDecal(lx: number, lz: number, h: number, lo: number): C {
  const SEG = 28;
  const SAG = 5;
  const stringZ = (x: number) => h - 2 - Math.sin((Math.PI * (((x % SEG) + SEG) % SEG)) / SEG) * SAG;
  const pinX = ((lx % SEG) + SEG) % SEG;
  if (pinX < 1.4 && lz > h - 4) return pick(P.brass, 3 + lo);
  if (Math.abs(lz - stringZ(lx)) < 0.6) return pick(P.darkWood, 1);
  const STEP = 7;
  const idx = Math.round(lx / STEP);
  const cx = idx * STEP;
  if (((cx % SEG) + SEG) % SEG < 3) return 0;
  const top = stringZ(cx) - 0.5;
  const dx = lx - cx;
  const dz = top - lz;
  if (dz < 0) return 0;
  if (idx % 3 === 2) {
    // Tiny pumpkin charm.
    const pr = dx * dx + (dz - 3) ** 2 * 1.3;
    if (pr < 6.5) return pick(P.pumpkin, 3 + lo - (dx > 0.8 ? 1 : 0) + (dz < 2 ? 0.6 : 0));
    if (Math.abs(dx) < 0.6 && dz < 1) return pick(P.leaf, 3);
    return 0;
  }
  // Pennant: a downward triangle.
  const half = 2.6 - dz * 0.45;
  if (dz > 6 || Math.abs(dx) > half) return 0;
  const r = idx % 3 === 0 ? P.pumpkin : P.violet;
  return pick(r, 3 + lo - (dx > 0.6 ? 1 : 0) + (dz < 1.2 ? 0.7 : 0));
}

/** Round-topped arch: distance inside the outline in pixels, or −1 when outside. */
function archDepth(lx: number, lz: number, w: number, h: number): number {
  const r = w / 2;
  const base = h - r;
  if (lx < 0 || lx >= w || lz < 0 || lz >= h) return -1;
  if (lz < base) return Math.min(lx, w - lx, lz + 99);
  const dx = lx - r;
  const dz = lz - base;
  const dist = Math.sqrt(dx * dx + dz * dz);
  if (dist >= r) return -1;
  return Math.min(r - dist, lx, w - lx);
}

export type SkyKind = "night" | "dawn" | "day" | "dusk";

/** Sky gradients, bottom → top, quantised into bands like hand-painted pixel skies. */
const SKY_BANDS: Record<Exclude<SkyKind, "night">, string[]> = {
  dawn: ["#ffd8a0", "#ffb890", "#f09aa8", "#b88ab8", "#7a7ec0"],
  day: ["#e4f4ff", "#c4e4ff", "#9ccdf8", "#7ab8f0", "#5aa0e4"],
  dusk: ["#ffa040", "#f07a48", "#c8506a", "#7a3a7a", "#3a2c6a"],
};

function skyPixel(kind: SkyKind, lx: number, lz: number, w: number, h: number, mid: number): C {
  const fx = Math.floor(lx);
  const fz = Math.floor(lz);
  if (kind === "night") {
    if (hash3(fx, fz, 91) > 0.965) return pick(P.snow, 2);
    // A full moon in the right pane.
    const mr = (lx - (mid + 5)) ** 2 + (lz - h * 0.72) ** 2;
    if (mr < 6.5) return mr < 2 ? pick(P.snow, 2) : pick(P.snow, 1.4);
    const t = lz / h;
    let idx = 3.4 - t * 1.6;
    if ((fx + fz) % 7 === 0) idx -= 0.6;
    if (lx > mid + 2 && lx < mid + 5 && lz > h * 0.6 && lz < h * 0.8) idx += 1.2;
    return pick(P.glass, idx);
  }
  const bands = SKY_BANDS[kind];
  const t = Math.min(0.999, Math.max(0, (lz - 6) / (h - 8)));
  let band = Math.floor(t * bands.length);
  // Checker dither on band edges.
  const edge = t * bands.length - band;
  if (edge < 0.18 && band > 0 && (fx + fz) % 2 === 0) band -= 1;
  let c = hex(bands[band]!);
  if (kind === "day") {
    // Soft clouds and a small pale sun.
    const cloud = vnoise(lx * 0.22, lz * 0.42, 5);
    if (cloud > 0.66 && lz > h * 0.35) c = hex(cloud > 0.74 ? "#ffffff" : "#eef6ff");
    const sr = (lx - (mid - 5)) ** 2 + (lz - h * 0.78) ** 2;
    if (sr < 7) c = hex(sr < 3 ? "#fffbe0" : "#ffeaa0");
  } else if (kind === "dawn") {
    const sr = (lx - (mid + 4)) ** 2 + (lz - 9) ** 2;
    if (sr < 10 && lz > 7) c = hex(sr < 4 ? "#fff6c8" : "#ffe08a");
  } else if (hash3(fx, fz, 92) > 0.975 && t > 0.6) {
    c = pick(P.snow, 2);
  }
  // Glass reflection streak.
  if (lx > mid + 2 && lx < mid + 4 && lz > h * 0.6 && lz < h * 0.8) c = mix(c, hex("#ffffff"), 0.35);
  return c;
}

/** A window; the glass shows the sky for `sky`. Noise uses local coordinates so overlays line up. */
export function windowDecal(lx: number, lz: number, w: number, h: number, px: number, py: number, lo: number, sky: SkyKind = "night"): C {
  void px;
  void py;
  const dpt = archDepth(lx, lz, w, h);
  if (dpt < 0) return 0;
  if (lz < 3) return pick(P.warmStone, lz < 1 ? 2 + lo : 5 + lo);
  if (dpt < 1) return pick(P.warmStone, 2 + lo);
  if (dpt < 3) return pick(P.warmStone, 4 + lo + (dpt < 2 ? 0.6 : 0));
  if (dpt < 3.8) return pick(P.warmStone, 1 + lo);
  const mid = w / 2;
  if (Math.abs(lx - mid) < 1 || (lz > h * 0.46 && lz < h * 0.46 + 1.6)) return pick(P.darkWood, 2 + lo);
  // Snow drift on the outside ledge, whatever the time.
  const drift = 5 + Math.sin(lx * 0.7) * 1.4;
  if (lz < drift + 3) return pick(P.snow, lz < drift + 1 ? 2 : 1);
  return skyPixel(sky, lx, lz, w, h, mid);
}

function doorDecal(lx: number, lz: number, w: number, h: number, px: number, py: number, lo: number): C {
  const dpt = archDepth(lx, lz, w, h);
  if (dpt < 0) return 0;
  if (dpt < 1) return pick(P.warmStone, 1 + lo);
  if (dpt < 4) {
    const keystone = lz > h - 5 && Math.abs(lx - w / 2) < 3;
    const block = Math.floor((lz + (lx < w / 2 ? 0 : 3)) / 6);
    let idx = 4 + lo + (hash3(block, lx < w / 2 ? 1 : 2, 5) > 0.6 ? 0.6 : 0);
    if (keystone) idx = 5 + lo;
    if (dpt < 2) idx -= 0.8;
    return pick(P.warmStone, idx);
  }
  if (dpt < 5) return pick(P.darkWood, 0);
  const inner = lx - 4;
  const plank = Math.floor(inner / 5);
  const pl = inner - plank * 5;
  let idx = 2.4 + lo + (hash3(plank, 0, 3) > 0.6 ? 0.6 : 0);
  if (pl < 1) idx = 0.6 + lo;
  else if (pl < 2) idx += 0.8;
  if (vnoise(lx * 0.5, lz * 0.15, 4) > 0.72) idx -= 0.7;
  if ((lz > 9 && lz < 12) || (lz > 30 && lz < 33)) {
    if (Math.floor(lx) % 5 === 2 && Math.floor(lz) % 3 === 1) return pick(P.iron, 5);
    return pick(P.iron, lz % 3 < 1 ? 3 + lo : 2 + lo);
  }
  const hx = lx - w * 0.72;
  const hz = lz - 20;
  const rr = hx * hx + hz * hz;
  if (rr < 6.5 && rr > 2) return pick(P.brass, 3 + lo);
  if (lz < 1.5) return pick(P.darkWood, 0);
  void px;
  void py;
  return pick(P.wood, idx);
}

function gateDecal(lx: number, lz: number, w: number, h: number, px: number, py: number, lo: number): C {
  const dpt = archDepth(lx, lz, w, h);
  if (dpt < 0) return 0;
  if (dpt < 1) return pick(P.warmStone, 1 + lo);
  if (dpt < 4) {
    if (hash3(px, py, 12) > 0.82) return pick(P.leaf, 3 + (hash3(px, py, 13) > 0.5 ? 1 : 0));
    return pick(P.warmStone, 4 + lo - (dpt < 2 ? 0.8 : 0));
  }
  // Wooden gate bars over a moonlit forest.
  const bar = (lx - 4) % 5;
  if (bar < 1.6 || (lz > 16 && lz < 19)) {
    let idx = 3 + lo;
    if (bar < 0.6) idx += 1;
    return pick(P.wood, idx);
  }
  const t = lz / h;
  const treeLine = 18 + Math.sin(lx * 0.55) * 5 + Math.sin(lx * 1.7) * 2;
  if (lz < treeLine) return pick(P.leaf, lz < 5 ? 0 : 1);
  const moon = (lx - w * 0.65) ** 2 + (lz - h * 0.72) ** 2;
  if (moon < 9) return pick(P.snow, 2);
  return pick(P.teal, 1.4 - t * 0.8 + (hash3(px, py, 17) > 0.97 ? 2.5 : 0));
}

function bannerDecal(lx: number, lz: number, w: number, h: number, lo: number, color: string, variant: number): C {
  if (lz > h - 3) {
    if (lx < 1 || lx > w - 1) return pick(P.brass, 3 + lo);
    return pick(P.darkWood, lz > h - 1.5 ? 3 : 1);
  }
  if (lx < 1 || lx >= w - 1) return 0;
  const half = (w - 2) / 2;
  const notch = 7 * (1 - Math.abs(lx - 1 - half) / half);
  if (lz < notch) return 0;
  const r: Ramp = rampFrom(color);
  const trim = lx < 2.2 || lx > w - 3.2 || (lz > h - 8 && lz < h - 6.4) || lz < notch + 1.4;
  if (trim) return pick(P.gold, 3 + lo);
  let idx = 3 + lo + Math.sin(lx * 0.95) * 0.7;
  // Emblem.
  const ex = lx - w / 2;
  const ez = lz - h * 0.52;
  const e = emblem(variant, ex, ez, lo);
  if (e) return e;
  if (lz < notch + 3) idx -= 0.6;
  return pick(r, idx);
}

/** Small emblems for banners: 0 pumpkin, 1 crescent moon, 2 skull, 3 star. */
export function emblem(variant: number, ex: number, ez: number, lo: number): C {
  switch (variant % 4) {
    case 0: {
      const rr = (ex / 4.2) ** 2 + (ez / 3.6) ** 2;
      if (ez > 3 && ez < 5.5 && Math.abs(ex) < 0.9) return pick(P.leaf, 4);
      if (rr < 1) {
        if ((Math.abs(ex + 1.6) < 0.8 && ez > 0 && ez < 1.6) || (Math.abs(ex - 1.6) < 0.8 && ez > 0 && ez < 1.6)) return pick(P.fire, 4);
        if (ez < -1 && ez > -2.2 && Math.abs(ex) < 2.4) return pick(P.fire, 4);
        return pick(P.pumpkin, 3 + lo + (Math.abs(ex) < 0.6 ? -1 : 0));
      }
      return 0;
    }
    case 1: {
      const a = ex * ex + ez * ez;
      const b = (ex - 1.8) ** 2 + (ez - 1) ** 2;
      if (a < 16 && b > 11) return pick(P.gold, 4 + lo);
      return 0;
    }
    case 2: {
      if ((ex / 3.6) ** 2 + ((ez - 0.6) / 3.2) ** 2 < 1 || (Math.abs(ex) < 2 && ez < -1.6 && ez > -4)) {
        if ((Math.abs(ex + 1.4) < 0.9 || Math.abs(ex - 1.4) < 0.9) && ez > 0 && ez < 1.8) return P.ink;
        if (ez < -2.4 && Math.floor(ex + 10) % 2 === 0) return pick(P.bone, 1);
        return pick(P.bone, 4 + lo);
      }
      return 0;
    }
    default: {
      const ang = Math.atan2(ez, ex);
      const rad = Math.hypot(ex, ez);
      const lim = 2 + 2.2 * Math.abs(Math.cos(2.5 * ang));
      if (rad < lim) return pick(P.gold, 4 + lo);
      return 0;
    }
  }
}

const BOTTLE_RAMPS: Ramp[] = [P.green, P.gold, P.crimson, P.blue, P.violet, P.teal];

function shelfDecal(lx: number, lz: number, w: number, h: number, px: number, py: number, lo: number): C {
  if (lx < 3 || lx > w - 3) return pick(P.wood, (lx < 1 || lx > w - 1 ? 1 : 3) + lo);
  const levelH = 16;
  const level = Math.floor(lz / levelH);
  const ll = lz - level * levelH;
  if (ll < 3) return pick(P.wood, ll < 1 ? 1 + lo : ll < 2 ? 3 + lo : 4 + lo);
  if (level > 2) return lz < h ? pick(P.darkWood, 1 + lo) : 0;
  // Objects standing on the plank.
  const slotW = 6;
  const slot = Math.floor((lx - 3) / slotW);
  const sx = lx - 3 - slot * slotW;
  const kind = hash3(slot, level, 101);
  const oz = ll - 3;
  const r = BOTTLE_RAMPS[Math.floor(hash3(slot, level, 102) * BOTTLE_RAMPS.length)]!;
  if (kind < 0.62) {
    const bh = 7 + Math.floor(hash3(slot, level, 103) * 4);
    const inBody = sx >= 1 && sx < 5 && oz < bh;
    const inNeck = sx >= 2 && sx < 4 && oz >= bh && oz < bh + 3;
    const cork = sx >= 2 && sx < 4 && oz >= bh + 3 && oz < bh + 4;
    if (cork) return pick(P.wood, 4);
    if (inBody || inNeck) {
      let idx = 2.4 + lo;
      if (sx < 2) idx += 1;
      if (sx >= 4) idx -= 1;
      if (sx >= 2 && sx < 3 && oz > 2 && oz < 5) idx = 4.5;
      if (kind < 0.3 && inBody && oz > 2 && oz < 5 && sx >= 1.5) return pick(P.paper, 3 + (sx < 2 ? 0 : -0.6));
      return pick(r, idx);
    }
  } else if (kind < 0.82) {
    // Squat jar.
    if (sx >= 0.5 && sx < 5.5 && oz < 5) {
      let idx = 2 + lo + (sx < 1.5 ? 1 : sx > 4.5 ? -1 : 0);
      if (oz > 3.6) return pick(P.wood, 3);
      return pick(r, idx);
    }
  } else if (kind < 0.92) {
    // Mug.
    if (sx >= 1 && sx < 4 && oz < 5) return pick(P.wood, 3 + lo + (sx < 2 ? 1 : 0));
    if (sx >= 4 && sx < 5 && oz > 1 && oz < 4) return pick(P.wood, 2 + lo);
  }
  if (ll > levelH - 2) return pick(P.darkWood, 0);
  void px;
  void py;
  return pick(P.darkWood, 1 + lo + (Math.floor(lx) % 9 === 0 ? -1 : 0));
}

function boardDecal(lx: number, lz: number, w: number, h: number, px: number, py: number, lo: number): C {
  if (lx < 2 || lx > w - 2 || lz < 2 || lz > h - 2) return pick(P.wood, (lz > h - 1 ? 4 : lz < 1 ? 1 : 3) + lo);
  const papers: [number, number, number, number, number][] = [
    [4, h - 13, 9, 10, 0],
    [15, h - 11, 8, 8, 1],
    [25, h - 14, 7, 11, 2],
    [6, 4, 10, 8, 3],
    [19, 3, 11, 9, 4],
  ];
  for (const [x0, z0, pw, ph, k] of papers) {
    if (lx >= x0 && lx < x0 + pw && lz >= z0 && lz < z0 + ph) {
      const top = lz > z0 + ph - 2;
      if (top && lx >= x0 + pw / 2 - 1 && lx < x0 + pw / 2 + 1) return pick(P.crimson, 3);
      if (Math.floor(lz - z0) % 2 === 0 && lx > x0 + 1 && lx < x0 + pw - 1 && lz < z0 + ph - 3) return pick(P.paper, 0.8);
      return pick(P.paper, (k % 2 === 0 ? 3 : 4) + lo + (lx < x0 + 1 ? -0.6 : 0));
    }
  }
  return pick(P.dirt, 3 + lo + (hash3(px, py, 44) > 0.8 ? -1 : 0));
}

function shieldDecal(lx: number, lz: number, w: number, h: number, lo: number, color: string): C {
  const ex = lx - w / 2;
  const ez = lz - h / 2;
  const rr = Math.sqrt(ex * ex + ez * ez);
  const R = Math.min(w, h) / 2 - 0.5;
  if (rr > R) return 0;
  if (rr > R - 1.4) return pick(P.iron, 4 + lo + (ex < 0 && ez > 0 ? 1 : 0));
  if (rr < 2) return pick(P.brass, 3 + lo + (ex < 0 ? 1 : 0));
  if (Math.abs(ex) < 1.1 || Math.abs(ez) < 1.1) return pick(P.gold, 3 + lo);
  const r = rampFrom(color);
  return pick(r, 3 + lo + (ex < 0 && ez > 0 ? 0.7 : 0) - (ex > 0 && ez < 0 ? 0.7 : 0));
}

function portalFrameDecal(lx: number, lz: number, w: number, h: number, px: number, py: number, lo: number, color: string): C {
  const dpt = archDepth(lx, lz, w, h);
  if (dpt < 0) return 0;
  if (lz < 3) return pick(P.warmStone, lz < 1 ? 1 : 4 + lo);
  if (dpt < 1) return pick(P.warmStone, 1 + lo);
  if (dpt < 5) {
    const block = Math.floor((lz + (lx < w / 2 ? 0 : 4)) / 7);
    let idx = 3.6 + lo + (hash3(block, lx < w / 2 ? 1 : 2, 8) > 0.55 ? 0.7 : 0);
    if (dpt < 2) idx -= 1;
    if (Math.floor(lz) % 7 === 3 && dpt > 2.2 && dpt < 3.4) return pick(rampFrom(color), 4.5);
    if (lz > h - 6 && Math.abs(lx - w / 2) < 3) idx = 5 + lo;
    return pick(P.warmStone, idx);
  }
  if (dpt < 6) return P.ink;
  void px;
  void py;
  return pick(rampFrom(color), 0);
}

/** Animated portal surface, drawn as an overlay (frame 0 … 7). */
export function portalSwirl(lx: number, lz: number, w: number, h: number, frame: number, color: string): C {
  const dpt = archDepth(lx, lz, w, h);
  if (dpt < 6 || lz < 3) return 0;
  const r = rampFrom(color);
  const cx = lx - w / 2;
  const cz = lz - h * 0.42;
  const ang = Math.atan2(cz, cx);
  const rad = Math.hypot(cx, cz);
  const t = frame / 8;
  const spiral = Math.sin(ang * 3 + rad * 0.45 - t * Math.PI * 2);
  let idx = 2 + spiral * 1.2 + Math.max(0, 1 - rad / 10) * 2;
  if (hash3(Math.floor(lx), Math.floor(lz), frame) > 0.97) idx = 5;
  return pick(r, idx);
}

function trophyDecal(lx: number, lz: number, w: number, h: number, px: number, py: number, lo: number): C {
  if (lx < 2 || lx > w - 2) return pick(P.wood, 3 + lo);
  const levelH = 20;
  const level = Math.floor(lz / levelH);
  const ll = lz - level * levelH;
  if (ll < 3) return pick(P.wood, ll < 1 ? 1 + lo : 4 + lo);
  if (level > 1) return 0;
  const slotW = 11;
  const slot = Math.floor((lx - 2) / slotW);
  const sx = lx - 2 - slot * slotW - slotW / 2;
  const oz = ll - 3;
  const kind = (slot + level * 2) % 4;
  if (kind === 0) {
    // Gold cup.
    const cupTop = oz > 6 && oz < 12 && Math.abs(sx) < 4 - (12 - oz) * 0.25;
    const stem = oz >= 2 && oz <= 6 && Math.abs(sx) < 1;
    const base = oz < 2 && Math.abs(sx) < 3;
    const handles = oz > 8 && oz < 11 && (Math.abs(sx) > 3.5 && Math.abs(sx) < 5);
    if (cupTop || stem || base || handles) return pick(P.gold, 3 + lo + (sx < -1 ? 1 : sx > 2 ? -1 : 0) + (cupTop && sx < -1 && oz > 9 ? 1 : 0));
  } else if (kind === 1) {
    // Ghost in a jar.
    if (Math.abs(sx) < 4 && oz < 12) {
      if (oz > 10) return pick(P.wood, 3);
      const gr = (sx / 2.4) ** 2 + ((oz - 6) / 3) ** 2;
      if (gr < 1) return (Math.abs(sx + 0.8) < 0.6 || Math.abs(sx - 0.9) < 0.6) && oz > 6 && oz < 7.6 ? pick(P.ghost, 0) : pick(P.ghost, 3.6);
      return pick(P.glass, 2.6 + lo + (sx < -2.6 ? 1.6 : 0));
    }
  } else if (kind === 2) {
    // Lich horn.
    const cz = oz - 2;
    const curve = sx + 3 - cz * 0.55 + (cz * cz) * 0.035;
    if (cz >= 0 && cz < 13 && Math.abs(curve) < 1.8 - cz * 0.1) return pick(P.bone, 3.4 + lo + (curve < 0 ? 1 : 0));
    if (oz < 2 && Math.abs(sx) < 4) return pick(P.darkWood, 2);
  } else {
    // Skull trophy on a plinth.
    if (oz < 3 && Math.abs(sx) < 4) return pick(P.wood, 2 + lo);
    const sr = (sx / 3.6) ** 2 + ((oz - 7) / 3.4) ** 2;
    if (sr < 1 || (Math.abs(sx) < 2.2 && oz >= 3 && oz < 5)) {
      if ((Math.abs(sx + 1.4) < 0.8 || Math.abs(sx - 1.4) < 0.8) && oz > 6 && oz < 8) return P.ink;
      return pick(P.bone, 3.5 + lo + (sx < 0 ? 0.5 : -0.5));
    }
  }
  void px;
  void py;
  return pick(P.darkWood, 1 + lo);
}
