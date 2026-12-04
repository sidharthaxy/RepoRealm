/**
 * Following your Familiar after a summon: your character walks along behind Kiro to the Room it
 * was sent to, and stops once Kiro is at work and you stand beside it. Any key, click, or drag
 * of your own ends it (the Game drops the state). Pure decisions; the Game does the walking.
 */

export interface FollowState {
  /** When the summon was sent (seconds, world clock). */
  since: number;
  /** Kiro has set off at least once. */
  walked: boolean;
  /** Where the last walk was aimed, and when. */
  aim: { x: number; y: number } | null;
  aimAt: number;
}

export type FollowStep = { kind: "end"; why: "gone" | "refused" | "arrived" | "timeout" } | { kind: "walk"; x: number; y: number } | { kind: "wait" };

export const FOLLOW = {
  /** Close enough to stop walking (tiles). */
  near: 2.2,
  /** Kiro hasn't set off this long after the summon: it was refused, or the target is right here. */
  startWithin: 1.5,
  /** Give up after this long, whatever happens. */
  maxSeconds: 60,
  /** Aim again when Kiro has moved this far from the last aim, or this long has passed. */
  reaimTiles: 0.8,
  reaimSeconds: 1,
} as const;

export const startFollow = (now: number): FollowState => ({ since: now, walked: false, aim: null, aimAt: -Infinity });

/** One frame's decision. Mutates `f` (whether Kiro has walked, the last aim). */
export function followStep(f: FollowState, now: number, me: { x: number; y: number }, fam: { x: number; y: number; action: string } | null): FollowStep {
  if (!fam) return { kind: "end", why: "gone" };
  if (now - f.since > FOLLOW.maxSeconds) return { kind: "end", why: "timeout" };
  const walking = fam.action === "walk";
  if (walking) f.walked = true;
  const d = Math.hypot(fam.x - me.x, fam.y - me.y);
  if (!f.walked) return now - f.since > FOLLOW.startWithin ? { kind: "end", why: "refused" } : { kind: "wait" };
  // Kiro is at work and you're beside it: done.
  if (!walking && d <= FOLLOW.near) return { kind: "end", why: "arrived" };
  if (d <= FOLLOW.near) return { kind: "wait" };
  const moved = f.aim ? Math.hypot(fam.x - f.aim.x, fam.y - f.aim.y) : Infinity;
  if (moved < FOLLOW.reaimTiles && now - f.aimAt < FOLLOW.reaimSeconds) return { kind: "wait" };
  f.aim = { x: fam.x, y: fam.y };
  f.aimAt = now;
  return { kind: "walk", x: fam.x, y: fam.y };
}
