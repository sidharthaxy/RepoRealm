import { CONFIG } from "../config.ts";
import type { AreaCreatures, CreatureRef } from "../protocol.ts";
import type { AreaLayout } from "../types.ts";
import { roomSlot } from "./crypt.ts";

/**
 * Where the Halloween creatures are drawn (Requirement 43.6). Everyone sees only the creatures
 * of repositories they can read, so the Client places them itself, from the same facts and the
 * same pure functions everywhere.
 */

const RIDE_SPEED = 2.6;

/** The Headless_Horseman's place at time `t` (seconds): a loop past a Hall's Portals. */
export function horsemanAt(layout: Pick<AreaLayout, "w" | "zones">, t: number): { x: number; y: number; flip: boolean } {
  const portals = layout.zones.filter((z) => z.kind === "portal");
  const x0 = 2.5;
  const x1 = Math.max(x0 + 4, Math.min(layout.w - 2.5, (portals.length ? Math.max(...portals.map((z) => z.i + z.w)) : 6) + 2));
  const [near, far] = [2.2, 4.2];
  const corners: [number, number][] = [
    [x0, near],
    [x1, near],
    [x1, far],
    [x0, far],
  ];
  const lengths = corners.map(([x, y], k) => {
    const [nx, ny] = corners[(k + 1) % 4]!;
    return Math.abs(nx - x) + Math.abs(ny - y);
  });
  let d = (((t * RIDE_SPEED) % lengths.reduce((a, b) => a + b, 0)) + lengths.reduce((a, b) => a + b, 0)) % lengths.reduce((a, b) => a + b, 0);
  for (let k = 0; k < 4; k++) {
    if (d <= lengths[k]!) {
      const [x, y] = corners[k]!;
      const [nx, ny] = corners[(k + 1) % 4]!;
      const u = d / lengths[k]!;
      // Along +x or -y he faces right on screen, along -x or +y left.
      return { x: x + (nx - x) * u, y: y + (ny - y) * u, flip: nx < x || ny > y };
    }
    d -= lengths[k]!;
  }
  return { x: x0, y: near, flip: false };
}

export interface PlacedCreature {
  id: string;
  kind: "horseman" | "mummy" | "banshee";
  x: number;
  y: number;
  flip: boolean;
  /** The pull requests it stands for (none for a Banshee): the first is opened, all are counted. */
  pulls: CreatureRef[];
  repo: string;
}

/**
 * The creatures to draw in an Area: at most one Headless_Horseman in a Hall, and in a Crypt's
 * Lobby (where the manifests and the main branch's Vault are) the Banshee and Mummies, at most
 * three in the Room. A creature that isn't drawn still counts on the Realm_Map.
 */
export function drawnCreatures(layout: AreaLayout, c: AreaCreatures, t: number): PlacedCreature[] {
  if (layout.kind === "hall") {
    return c.horsemen.length === 0 ? [] : [{ id: "horseman", kind: "horseman" as const, ...horsemanAt(layout, t), pulls: c.horsemen, repo: c.horsemen[0]!.repo }].slice(0, CONFIG.horsemenPerHallMax);
  }
  if (layout.kind !== "crypt" || !layout.rooms.some((r) => r.id === "")) return [];
  const repo = layout.id.slice(6);
  const out: PlacedCreature[] = [];
  const taken = new Set<string>();
  const spot = (id: string) => roomSlot(layout, "", id, taken);
  if (c.banshee) {
    const vault = layout.zones.find((z) => z.kind === "vault");
    const at = vault ? { x: vault.i + 1.5, y: vault.j + 3.4 } : spot("banshee");
    taken.add(`${Math.floor(at.x)},${Math.floor(at.y)}`);
    out.push({ id: "banshee", kind: "banshee", ...at, flip: false, pulls: [], repo });
  }
  for (const m of c.mummies.slice(0, CONFIG.creaturesPerRoomMax - out.length)) out.push({ id: `mummy:${m.pr}`, kind: "mummy", ...spot(`mummy:${m.pr}`), flip: m.pr % 2 === 0, pulls: [m], repo });
  return out;
}
