import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { DEFAULT_CRYPT_CONFIG, findRoomForFile, generateCryptLayout, roomSlot } from "../src/layout/crypt.ts";
import type { AreaLayout, RepoFile } from "../src/types.ts";
import { reachableFrom } from "./helpers.ts";

/**
 * Property 7: Crypt layouts are deterministic and well-formed.
 * Validates: Requirements 4.1, 4.3, 4.4, 4.6
 */

const AT = Date.UTC(2026, 10, 1);
const DAY = 86_400_000;

const segment = fc.constantFrom("src", "lib", "components", "routes", "utils", "tests", "api", "ui", "hooks", "db", "node_modules", "dist", "a", "b");
const fileName = fc.constantFrom("index.ts", "brew.ts", "brew.test.ts", "App.tsx", "README.md", "util.ts", "spec.ts", "big.json");
const repoFile: fc.Arbitrary<RepoFile> = fc
  .record({
    dirs: fc.array(segment, { minLength: 0, maxLength: 5 }),
    name: fileName,
    bytes: fc.integer({ min: 0, max: 40_000 }),
    ageDays: fc.integer({ min: 0, max: 400 }),
  })
  .map(({ dirs, name, bytes, ageDays }) => ({ path: [...dirs, name].join("/"), bytes, lastModified: AT - ageDays * DAY }));

const fileTree = fc.uniqueArray(repoFile, { minLength: 1, maxLength: 60, selector: (f) => f.path });
const repoName = fc.stringMatching(/^[a-z][a-z0-9-]{0,14}$/);

function inRoom(layout: AreaLayout, roomId: string, i: number, j: number): boolean {
  const r = layout.rooms.find((x) => x.id === roomId);
  return !!r && i >= r.i && i < r.i + r.w && j >= r.j && j < r.j + r.d;
}

const onFloor = (l: AreaLayout, i: number, j: number) => i >= 0 && j >= 0 && i < l.w && j < l.h && l.floor[j * l.w + i] !== "none";

describe("Property 7: Crypt layouts", () => {
  it("are identical for the same input, whatever the file order", () => {
    fc.assert(
      fc.property(repoName, fileTree, (repo, files) => {
        const a = generateCryptLayout({ repo, files, at: AT });
        const b = generateCryptLayout({ repo, files: [...files].reverse(), at: AT });
        expect(JSON.stringify(b)).toBe(JSON.stringify(a));
      }),
      { numRuns: 60 },
    );
  });

  it("are well-formed: depth, no overlaps, reachable Rooms, Pillars, Gravestones and enemy slots in their Rooms", () => {
    fc.assert(
      fc.property(repoName, fileTree, fc.array(fc.string({ minLength: 1, maxLength: 12 }), { maxLength: 8 }), (repo, files, enemyKeys) => {
        const l = generateCryptLayout({ repo, files, at: AT });
        const max = DEFAULT_CRYPT_CONFIG.maxDepth;

        // Depth is capped; ignored folders never become Rooms.
        for (const r of l.rooms) {
          const depth = r.id === "" ? 0 : r.id.split("/").length;
          expect(depth).toBeLessThanOrEqual(max);
          expect(r.id.split("/").some((p) => p === "node_modules" || p === "dist")).toBe(false);
        }
        // Every non-ignored file has a Room.
        for (const f of files) if (!f.path.split("/").some((p) => p === "node_modules" || p === "dist")) expect(findRoomForFile(l.rooms, f.path)).toBeDefined();

        // Rooms don't overlap.
        for (let a = 0; a < l.rooms.length; a++)
          for (let b = a + 1; b < l.rooms.length; b++) {
            const p = l.rooms[a]!;
            const q = l.rooms[b]!;
            const apart = p.i + p.w <= q.i || q.i + q.w <= p.i || p.j + p.d <= q.j || q.j + q.d <= p.j;
            expect(apart, `${p.id} overlaps ${q.id}`).toBe(true);
          }

        // Every Room is reachable from the Lobby entrance (the spawn).
        expect(l.solid[Math.floor(l.spawn.y) * l.w + Math.floor(l.spawn.x)]).toBe(0);
        const reach = reachableFrom(l, l.spawn.x, l.spawn.y);
        for (const r of l.rooms) {
          let ok = false;
          for (let j = r.j; j < r.j + r.d && !ok; j++) for (let i = r.i; i < r.i + r.w && !ok; i++) ok = reach.has(j * l.w + i);
          expect(ok, `Room "${r.id}" is unreachable`).toBe(true);
        }

        // Pillars and Gravestones sit on floor tiles inside a Room (Pillars inside their own).
        for (const p of l.props) {
          if (p.kind === "pillar") {
            expect(p.room).toBeDefined();
            expect(inRoom(l, p.room!, p.i, p.j)).toBe(true);
            expect(onFloor(l, p.i, p.j)).toBe(true);
          }
          if (p.kind === "grave") {
            expect(l.rooms.some((r) => inRoom(l, r.id, p.i, p.j))).toBe(true);
            expect(onFloor(l, p.i, p.j)).toBe(true);
          }
        }

        // Enemy slots: a free floor tile inside the requested Room, never shared.
        for (const r of l.rooms) {
          const taken = new Set<string>();
          for (const k of enemyKeys) {
            const s = roomSlot(l, r.id, k, taken);
            const i = Math.floor(s.x);
            const j = Math.floor(s.y);
            expect(inRoom(l, r.id, i, j)).toBe(true);
            expect(onFloor(l, i, j)).toBe(true);
            expect(l.solid[j * l.w + i]).toBe(0);
          }
        }
      }),
      { numRuns: 80 },
    );
  });
});
