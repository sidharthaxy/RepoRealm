/** Spookiness (Requirement 45.3): how haunted this device draws the world. Kept on the device only. */

export type Spookiness = "low" | "normal" | "max";

export const SPOOKINESS: readonly { id: Spookiness; label: string; desc: string }[] = [
  { id: "low", label: "Low", desc: "No fog, particles, bats, or screen shake; lights stay still." },
  { id: "normal", label: "Normal", desc: "A calm haunting." },
  { id: "max", label: "Max", desc: "Thick fog, more bats, stormier lights." },
];

export const SPOOK_KEY = "rr.spookiness";

/** The stored choice, or Low for someone whose browser asks for reduced motion, else Normal. */
export function parseSpookiness(raw: string | null, reducedMotion: boolean): Spookiness {
  return raw === "low" || raw === "normal" || raw === "max" ? raw : reducedMotion ? "low" : "normal";
}

export function loadSpookiness(): Spookiness {
  let raw: string | null = null;
  let reduced = false;
  try {
    raw = globalThis.localStorage?.getItem(SPOOK_KEY) ?? null;
    reduced = !!globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  } catch {
    // Storage can be blocked (private mode).
  }
  return parseSpookiness(raw, reduced);
}

export function saveSpookiness(s: Spookiness): void {
  try {
    globalThis.localStorage?.setItem(SPOOK_KEY, s);
  } catch {
    // The setting still applies for this visit.
  }
}

/** How strongly ambience (fog, particles, bats, light shafts, flicker) is drawn. */
export const spookScale = (s: Spookiness): number => (s === "low" ? 0 : s === "max" ? 1.6 : 1);
