import { circleHitsGrid, type WalkGrid } from "@reporealm/shared";

/**
 * Creatures that stand for issues, pull requests, and failing checks wander a little around the
 * place the host put them: walk to a nearby free spot, stop for a while, pick another. Only the
 * drawing moves; the creature's real position (and what it stands for) never changes, so it stays
 * in its Room and keeps its sign. Spookiness Low keeps them still (design.md: keep it calm).
 */

export interface Wander {
  /** Offset from the anchor, in tiles. */
  ox: number;
  oy: number;
  /** Where it is walking to (an offset), or null while it stands still. */
  to: { x: number; y: number } | null;
  /** Seconds left standing still. */
  rest: number;
  /** Facing left (screen), set from the way it last walked. */
  flip: boolean;
}

export interface WanderStyle {
  /** How far from the anchor it may go (tiles). */
  radius: number;
  /** Walking speed (tiles a second). */
  speed: number;
  /** How long it stands still between walks (seconds). */
  rest: [number, number];
}

export const WANDER_STYLES: Record<"normal" | "max", WanderStyle> = {
  normal: { radius: 1.4, speed: 0.55, rest: [2, 5] },
  max: { radius: 2, speed: 0.8, rest: [1.2, 3.5] },
};

/**
 * Creature kinds that wander here, and how much of the radius each may use (a big Lich stays near
 * its post). The Haunted Forest's creatures are walked by the host itself.
 */
export const WANDER_KINDS: ReadonlyMap<string, number> = new Map([
  ["gremlin", 1],
  ["ghost", 1],
  ["mummy", 1],
  ["banshee", 0.8],
  ["lich", 0.5],
]);

const BODY = 0.3;

export function newWander(rand: () => number, style: WanderStyle): Wander {
  // Start part-way through a rest, so a room's creatures don't all set off together.
  return { ox: 0, oy: 0, to: null, rest: rand() * style.rest[1], flip: rand() < 0.5 };
}

/** Whether the straight walk from (ax, ay) to (bx, by) stays on free ground. */
export function clearWalk(g: WalkGrid, ax: number, ay: number, bx: number, by: number): boolean {
  const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 0.25));
  for (let s = 0; s <= steps; s++) {
    const t = s / steps;
    if (circleHitsGrid(g, ax + (bx - ax) * t, ay + (by - ay) * t, BODY)) return false;
  }
  return true;
}

/**
 * Advance one creature by `dt` seconds around its anchor. Pure apart from `rand`; mutates `w`.
 * `reach` (0–1) scales the style's radius for this kind.
 */
export function stepWander(w: Wander, dt: number, anchor: { x: number; y: number }, g: WalkGrid, style: WanderStyle, rand: () => number, reach = 1): void {
  const radius = style.radius * reach;
  // The anchor moved (a new Room, a teleport) and left the creature somewhere it can't stand: home.
  if (Math.hypot(w.ox, w.oy) > radius + 0.01 || (w.ox !== 0 && circleHitsGrid(g, anchor.x + w.ox, anchor.y + w.oy, BODY))) {
    w.ox = 0;
    w.oy = 0;
    w.to = null;
  }
  if (!w.to) {
    w.rest -= dt;
    if (w.rest > 0) return;
    // Pick a spot it can walk straight to; a few tries, else rest again.
    for (let i = 0; i < 6; i++) {
      const a = rand() * Math.PI * 2;
      const r = radius * (0.35 + 0.65 * rand());
      const to = { x: Math.cos(a) * r, y: Math.sin(a) * r };
      if (clearWalk(g, anchor.x + w.ox, anchor.y + w.oy, anchor.x + to.x, anchor.y + to.y)) {
        w.to = to;
        break;
      }
    }
    if (!w.to) {
      w.rest = style.rest[0];
      return;
    }
  }
  const dx = w.to.x - w.ox;
  const dy = w.to.y - w.oy;
  const d = Math.hypot(dx, dy);
  const step = style.speed * dt;
  // Screen-left is world (-x, +y) in the isometric view.
  if (Math.abs(dx - dy) > 0.01) w.flip = dx - dy < 0;
  if (d <= step) {
    w.ox = w.to.x;
    w.oy = w.to.y;
    w.to = null;
    w.rest = style.rest[0] + rand() * (style.rest[1] - style.rest[0]);
    return;
  }
  w.ox += (dx / d) * step;
  w.oy += (dy / d) * step;
}

/** Whether a creature is walking right now (for its pose). */
export const isWandering = (w: Wander): boolean => w.to !== null;
