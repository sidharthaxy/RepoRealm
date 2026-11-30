import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { CONFIG } from "../src/config.ts";
import { applyGreenPush, EMPTY_LOOT, lootChestId, type GreenPushEvent, type LootGrant } from "../src/domain/loot.ts";

/* ---------------- Property 16 ---------------- */

const ROOMS = ["", "src", "src/ui", "src/ui/forms", "src/lib", "docs"];
const DIRS = ["", "src", "src/ui", "src/ui/forms", "src/ui/forms/deep", "src/lib", "src/other", "docs", "scripts"];

/** A commit: its SHA, author (maybe nobody), and the files it changed. */
const commit = fc.record({
  sha: fc.stringMatching(/^[0-9a-f]{40}$/),
  author: fc.option(fc.constantFrom("mira", "wren", "theo"), { nil: undefined }),
  files: fc.array(
    fc.tuple(fc.constantFrom(...DIRS), fc.constantFrom("a.ts", "b.tsx", "c.test.ts")).map(([d, f]) => (d ? `${d}/${f}` : f)),
    { maxLength: 8 },
  ),
});

/** Reference: the deepest listed Room containing the file's directory (the Lobby otherwise). */
function refRoom(file: string): string {
  const dir = file.includes("/") ? file.slice(0, file.lastIndexOf("/")) : "";
  return ROOMS.filter((r) => r === "" || dir === r || dir.startsWith(`${r}/`)).sort((a, b) => b.length - a.length)[0]!;
}

function changedIn(room: string, files: string[]): number {
  return [...new Set(files)].filter((f) => refRoom(f) === room).length;
}

describe("Property 16: Loot is granted once per green commit", () => {
  it("any sequence of green pushes, with repeats and in any order, grants one buff and chest per SHA, to its author, in the busiest Room", () => {
    fc.assert(
      fc.property(
        fc.uniqueArray(commit, { minLength: 1, maxLength: 5, selector: (c) => c.sha }),
        fc.array(fc.tuple(fc.nat(), fc.integer({ min: 0, max: 10_000_000 })), { minLength: 1, maxLength: 20 }),
        (commits, picks) => {
          const events: GreenPushEvent[] = picks.map(([k, at]) => {
            const c = commits[k % commits.length]!;
            return { repo: "spellbook", sha: c.sha, authorId: c.author, changedFiles: c.files, rooms: ROOMS, at };
          });
          for (const order of [events, [...events].reverse()]) {
            let state = EMPTY_LOOT;
            const granted: LootGrant[] = [];
            for (const ev of order) {
              const r = applyGreenPush(state, ev);
              state = r.state;
              if (r.changes.granted) granted.push(r.changes.granted);
            }
            // At most one grant per SHA, and exactly one for every SHA that arrived.
            const shas = new Set(order.map((e) => e.sha));
            expect(granted.map((g) => g.sha).sort()).toEqual([...shas].sort());
            expect(Object.keys(state.grants).sort()).toEqual([...shas].sort());
            for (const g of granted) {
              const c = commits.find((x) => x.sha === g.sha)!;
              // The first event for the SHA set the time; repeats never move it.
              const first = order.find((e) => e.sha === g.sha)!;
              expect(g.playerId).toBe(c.author);
              expect(g.chestId).toBe(lootChestId("spellbook", c.sha));
              expect(g.at).toBe(first.at);
              expect(g.buffUntil - g.at).toBe(CONFIG.lootBuffMs);
              expect(g.chestUntil - g.at).toBe(CONFIG.lootChestMs);
              expect(state.grants[g.sha]).toEqual(g);
              // The Room with the most changed files; ties go to the first Room id in sort order.
              const best = Math.max(0, ...ROOMS.map((r) => changedIn(r, c.files)));
              if (c.files.length === 0) expect(g.room).toBe("");
              else {
                expect(changedIn(g.room, c.files)).toBe(best);
                expect(g.room).toBe([...ROOMS].sort().find((r) => changedIn(r, c.files) === best));
              }
            }
          }
        },
      ),
      { numRuns: 300 },
    );
  });

  it("a repeat returns the state unchanged", () => {
    const ev: GreenPushEvent = { repo: "spellbook", sha: "a".repeat(40), authorId: "mira", changedFiles: ["src/ui/a.ts"], rooms: ROOMS, at: 5 };
    const once = applyGreenPush(EMPTY_LOOT, ev);
    const twice = applyGreenPush(once.state, { ...ev, at: 99 });
    expect(twice.changes.granted).toBeNull();
    expect(twice.state).toBe(once.state);
    expect(once.changes.granted?.room).toBe("src/ui");
  });
});
