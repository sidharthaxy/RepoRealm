import { hashString } from "../hash.ts";

/**
 * Time of day. Pure: every function takes the hour explicitly (0–24, local time of the
 * viewer) and never reads the clock.
 */

export type DayPhase = "night" | "dawn" | "day" | "dusk";

export interface Daylight {
  /** Hour in [0, 24). */
  hour: number;
  /** 0 at night, 1 in full daylight, smooth through dawn and dusk. */
  sun: number;
  /** The phase with the largest weight. */
  phase: DayPhase;
  /** Blend weights of the four sky keyframes; they sum to 1 and at most two are non-zero. */
  weights: Record<DayPhase, number>;
}

/** Sky keyframes: [hour, phase]. Between two keyframes the sky blends linearly. */
const KEYS: [number, DayPhase][] = [
  [0, "night"],
  [5, "night"],
  [6.5, "dawn"],
  [8, "day"],
  [17, "day"],
  [18.5, "dusk"],
  [20, "night"],
  [24, "night"],
];

export function normalizeHour(hour: number): number {
  return ((hour % 24) + 24) % 24;
}

function smoothstep(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

export function daylightAt(hour: number): Daylight {
  const h = normalizeHour(hour);
  const sun = smoothstep(5.5, 7.5, h) * (1 - smoothstep(17.5, 19.5, h));
  const weights: Record<DayPhase, number> = { night: 0, dawn: 0, day: 0, dusk: 0 };
  for (let k = 0; k + 1 < KEYS.length; k++) {
    const [h0, p0] = KEYS[k]!;
    const [h1, p1] = KEYS[k + 1]!;
    if (h < h0 || h > h1) continue;
    const t = h1 === h0 ? 0 : (h - h0) / (h1 - h0);
    weights[p0] += 1 - t;
    weights[p1] += t;
    break;
  }
  let phase: DayPhase = "night";
  for (const p of ["night", "dawn", "day", "dusk"] as DayPhase[]) if (weights[p] > weights[phase]) phase = p;
  return { hour: h, sun, phase, weights };
}

/**
 * Whether a light (candle, hearth, lantern, jack-o'-lantern) is burning, for an Area that
 * gets daylight. Each light has its own threshold from a hash of its key, so at dusk they
 * come on one by one rather than all at once.
 */
export function lightIsBurning(sun: number, key: string): boolean {
  const threshold = 0.25 + ((hashString(key) % 1000) / 1000) * 0.25;
  return sun < threshold;
}

/**
 * Opacity of the dawn, day and dusk glass overlays over the baked night glass. At most two
 * keyframes are active at once; the earlier one in draw order (dawn, day, dusk) is opaque
 * and the later one fades in by its weight, which reproduces the blend exactly.
 */
export function skyAlphas(w: Record<DayPhase, number>): Record<"dawn" | "day" | "dusk", number> {
  const out = { dawn: 0, day: 0, dusk: 0 };
  const order = ["dawn", "day", "dusk"] as const;
  const active = order.filter((k) => w[k] > 0.001);
  if (active.length === 0) return out;
  if (active.length === 1) {
    const only = active[0]!;
    // Blending with night (the baked base) or fully this keyframe.
    out[only] = w.night > 0.001 ? w[only] : 1;
    return out;
  }
  out[active[0]!] = 1;
  out[active[1]!] = w[active[1]!];
  return out;
}

export function formatHour(hour: number): string {
  const h = normalizeHour(hour);
  const hh = Math.floor(h);
  const mm = Math.floor((h - hh) * 60);
  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
}

export const PHASE_LABEL: Record<DayPhase, string> = { night: "Night", dawn: "Dawn", day: "Day", dusk: "Dusk" };

/** What you see when you look out of a window. */
export function describeSky(hour: number): string {
  const d = daylightAt(hour);
  const time = `${PHASE_LABEL[d.phase]}, ${formatHour(hour)}.`;
  switch (d.phase) {
    case "night":
      return `${time} Snow drifts past a full moon over Hollowmere. A witch's broom crosses the stars.`;
    case "dawn":
      return `${time} Pink light creeps over the snowy rooftops. The last candles gutter out.`;
    case "day":
      return `${time} Pale winter sun on the snow. The hearth stays cold until dusk.`;
    case "dusk":
      return `${time} The sky over Hollowmere burns orange, and the lamps are being lit.`;
  }
}
