import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { GUILDS, REPOS } from "../src/demo/data.ts";
import { generateCryptLayout } from "../src/layout/crypt.ts";
import { generateForestLayout } from "../src/layout/forest.ts";
import { generateHallLayout } from "../src/layout/hall.ts";
import { generateTavernLayout } from "../src/layout/tavern.ts";
import { isSolidTile } from "../src/physics/movement.ts";
import { findPath } from "../src/physics/path.ts";
import type { AreaLayout, Zone } from "../src/types.ts";
import { tileFree } from "./helpers.ts";

/**
 * Property 12: Every Area is navigable.
 * Validates: Requirements 3.2–3.5, 12.1, 14.6
 */

const CHECKED: Zone["kind"][] = ["door", "portal", "exit", "waystone", "board", "table"];

/** Whether findPath gets from the spawn onto tile (i, j). */
function pathReaches(l: AreaLayout, i: number, j: number): boolean {
  if (isSolidTile(l, i, j)) return false;
  if (Math.floor(l.spawn.x) === i && Math.floor(l.spawn.y) === j) return true;
  const path = findPath(l, l.spawn.x, l.spawn.y, i + 0.5, j + 0.5, 20_000);
  const end = path.at(-1);
  return !!end && Math.floor(end.x) === i && Math.floor(end.y) === j;
}

/** Tiles of a zone's rectangle, then the ring around it (for things you stand next to). */
function zoneTiles(z: Zone, ring: boolean): [number, number][] {
  const out: [number, number][] = [];
  const pad = ring ? 1 : 0;
  for (let j = z.j - pad; j < z.j + z.d + pad; j++) for (let i = z.i - pad; i < z.i + z.w + pad; i++) out.push([i, j]);
  return out;
}

function assertNavigable(l: AreaLayout): void {
  expect(tileFree(l, l.spawn.x, l.spawn.y), `${l.id}: spawn on a solid tile`).toBe(true);
  for (const [name, p] of Object.entries(l.arrivals)) {
    expect(tileFree(l, p.x, p.y), `${l.id}: arrival ${name} on a solid tile`).toBe(true);
    expect(pathReaches(l, Math.floor(p.x), Math.floor(p.y)), `${l.id}: arrival ${name} unreachable`).toBe(true);
  }
  for (const z of l.zones) {
    if (!CHECKED.includes(z.kind)) continue;
    // A Transition fires when you step inside the zone, so doors, Portals, and exits need a
    // reachable tile inside it; boards, Waystones, and Tables need one inside or next to it.
    const ok = zoneTiles(z, !z.target).some(([i, j]) => pathReaches(l, i, j));
    expect(ok, `${l.id}: ${z.kind} "${z.id}" unreachable`).toBe(true);
    for (const s of z.seats ?? []) {
      const si = Math.floor(s.x);
      const sj = Math.floor(s.y);
      const near: [number, number][] = [[si, sj], [si - 1, sj], [si + 1, sj], [si, sj - 1], [si, sj + 1]];
      expect(near.some(([i, j]) => pathReaches(l, i, j)), `${l.id}: seat at ${s.x},${s.y} of "${z.id}" unreachable`).toBe(true);
    }
  }
}

const guildId = fc.stringMatching(/^[a-z][a-z0-9-]{0,15}$/);
const colour = fc.integer({ min: 0, max: 0xffffff }).map((n) => `#${n.toString(16).padStart(6, "0")}`);

describe("Property 12: every Area is navigable", () => {
  it("Halls with any number of Crypts", () => {
    fc.assert(
      fc.property(guildId, colour, fc.uniqueArray(fc.stringMatching(/^[a-z][a-z0-9-]{0,12}$/), { maxLength: 10 }), (id, color, repos) => {
        assertNavigable(generateHallLayout({ guildId: id, guildName: id, color, crypts: repos.map((repo) => ({ repo, color })) }));
      }),
      { numRuns: 40 },
    );
  });

  it("the Tavern of any Realm", () => {
    fc.assert(
      fc.property(guildId, (realm) => {
        assertNavigable(generateTavernLayout(realm));
      }),
      { numRuns: 15 },
    );
  });

  it("the Forest of any Guild id", () => {
    fc.assert(
      fc.property(guildId, (id) => {
        assertNavigable(generateForestLayout(id));
      }),
      { numRuns: 40 },
    );
  });

  it("every Area of the Demo_Realm", () => {
    for (const g of GUILDS) {
      assertNavigable(generateHallLayout({ guildId: g.id, guildName: g.name, color: g.color, crypts: g.repos.map((repo) => ({ repo, color: g.color })) }));
      assertNavigable(generateForestLayout(g.id));
    }
    for (const [repo, files] of Object.entries(REPOS)) assertNavigable(generateCryptLayout({ repo, files, at: Date.UTC(2026, 10, 1) }));
    assertNavigable(generateTavernLayout("demo"));
  });
});
