import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { canEnter, canSeeGuild, type AccessTarget, type FoyerSetting } from "../src/access.ts";
import { RealmSim } from "../src/sim/realm.ts";
import type { WorldDef, WorldGuild } from "../src/sim/world.ts";

/**
 * Property 17: The map never offers what access denies.
 * Validates: Requirements 37.6, 37.7, 40.1
 */

const GUILDS = ["web", "data", "ops", "shade"];
const REPOS = ["spellbook", "altar", "ledger", "hush-vault"];
const PEOPLE = ["b", "d", "o"];
const NOW = 1_800_000_000_000;

const repo = (name: string) => ({ name, fullName: `org/${name}`, color: "#4aa0ff", files: ["src/a.ts", "lib/b.ts"].map((path) => ({ path, bytes: 4000, lastModified: NOW })), at: NOW });

const guilds = fc.tuple(
  ...GUILDS.map((id) =>
    fc.record({ foyer: fc.constantFrom<FoyerSetting>("open", "knock", "hidden"), secret: fc.boolean(), repos: fc.subarray(REPOS) }).map(
      (g): WorldGuild => ({ id, name: `Guild-${id.toUpperCase()}`, color: "#4aa0ff", emblem: 1, motto: "", trophies: [], slack: "", ...g }),
    ),
  ),
);
const alliances = fc.subarray([{ id: "al1", name: "Night Watch", guilds: ["web", "data"] as [string, string] }, { id: "al2", name: "Day Watch", guilds: ["ops", "shade"] as [string, string] }]);
const member = fc.record({ guilds: fc.subarray(GUILDS), readable: fc.subarray(REPOS) });
const others = fc.tuple(...PEOPLE.map(() => fc.record({ guilds: fc.subarray(GUILDS), readable: fc.subarray(REPOS), hide: fc.boolean(), sealed: fc.boolean(), tavern: fc.boolean() })));

const worldOf = (gs: WorldGuild[], al: WorldDef["alliances"]): WorldDef => ({ realmId: "gh-1", name: "R", isDemo: false, guilds: gs, repos: Object.fromEntries(REPOS.map((r) => [r, repo(r)])), people: [], alliances: al });

function scene(gs: WorldGuild[], al: WorldDef["alliances"], me: { guilds: string[]; readable: string[] }, rest: { guilds: string[]; readable: string[]; hide: boolean; sealed: boolean; tavern: boolean }[]): RealmSim {
  const s = new RealmSim({ world: worldOf(gs, al), allowDebug: true });
  s.join({ id: "a", name: "Ada", guild: me.guilds[0] ?? "", guilds: me.guilds, readable: me.readable, isGuest: false });
  rest.forEach((r, k) => {
    const id = PEOPLE[k]!;
    s.join({ id, name: `Person-${id}`, guild: r.guilds[0] ?? "", guilds: r.guilds, readable: r.readable, isGuest: false });
    if (r.tavern) s.act(id, { type: "travel", to: { kind: "tavern", id: "gh-1" } });
    s.act(id, { type: "settings", hideLocation: r.hide, sealed: r.sealed });
  });
  return s;
}

describe("Property 17: the map", () => {
  it("offers exactly what canEnter allows, and only Guilds the viewer may see", () => {
    fc.assert(
      fc.property(guilds, alliances, member, others, (gs, al, me, rest) => {
        const s = scene(gs, al, me, rest);
        const facts = s.facts(s.players.get("a")!);
        const v = s.request("a", { kind: "map" })!;
        for (const p of v.places) {
          const target: AccessTarget = p.group === "guild" ? { ...p.ref, foyer: true } : p.ref;
          expect(p.enter.ok, JSON.stringify(p)).toBe(canEnter(facts, target));
          if (p.ref.kind === "hall" || p.ref.kind === "forest") expect(canSeeGuild(facts, p.ref.id)).toBe(true);
        }
        // Everything the viewer can enter is on it (no Portal needed for a Crypt).
        const offered = new Set(v.places.filter((p) => p.enter.ok).map((p) => `${p.ref.kind}:${p.ref.id}`));
        for (const r of me.readable) expect(offered.has(`crypt:${r}`)).toBe(true);
        for (const g of me.guilds) expect(offered.has(`hall:${g}`) && offered.has(`forest:${g}`)).toBe(true);
        // Nothing names a Guild or a repository it shouldn't.
        const text = JSON.stringify(v);
        for (const g of gs) if (!canSeeGuild(facts, g.id)) expect(text.includes(g.name)).toBe(false);
        for (const r of REPOS) if (!me.readable.includes(r)) expect(text.includes(r), r).toBe(false);
      }),
      { numRuns: 300 },
    );
  });

  it("travels where it offers and nowhere else", () => {
    fc.assert(
      fc.property(guilds, alliances, member, (gs, al, me) => {
        const s = scene(gs, al, me, []);
        const places = s.request("a", { kind: "map" })!.places;
        for (const p of places) {
          const before = s.players.get("a")!.areaId;
          s.act("a", { type: "travel", to: p.ref });
          const now = s.players.get("a")!.areaId;
          if (p.enter.ok) expect(now).toBe(`${p.ref.kind}:${p.ref.id}`);
          else expect(now).toBe(before);
        }
      }),
      { numRuns: 100 },
    );
  });

  it("shows people who hide their location without a place, and never offers to join them or the sealed", () => {
    fc.assert(
      fc.property(guilds, member, others, (gs, me, rest) => {
        const s = scene(gs, [], me, rest);
        const people = s.request("a", { kind: "map" })!.people;
        rest.forEach((r, k) => {
          const row = people.find((x) => x.id === PEOPLE[k])!;
          expect(row).toBeDefined();
          if (r.hide) expect(row.place).toBe("location hidden");
          if (r.hide || r.sealed) expect(row.canJoin).toBe(false);
        });
      }),
      { numRuns: 150 },
    );
  });
});
