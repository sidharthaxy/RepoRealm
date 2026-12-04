import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { canEnter } from "../src/access.ts";
import type { SpotRef } from "../src/protocol.ts";
import { RealmSim } from "../src/sim/realm.ts";
import type { WorldDef, WorldGuild } from "../src/sim/world.ts";

/**
 * Property 18: Join and Meet never move anyone where they can't go.
 * Validates: Requirements 40.3, 40.4, 41.3, 41.5, 42.4
 */

const GUILDS = ["web", "data", "ops"];
const REPOS = ["spellbook", "ledger"];
const IDS = ["a", "b", "d", "o"];
const NOW = 1_800_000_000_000;

const guild = (id: string, over: Partial<WorldGuild> = {}): WorldGuild => ({ id, name: id.toUpperCase(), color: "#4aa0ff", emblem: 1, foyer: "open", repos: [], motto: "", trophies: [], slack: "", ...over });
const repo = (name: string) => ({ name, fullName: `org/${name}`, color: "#4aa0ff", files: ["src/a.ts", "lib/b.ts"].map((path) => ({ path, bytes: 4000, lastModified: NOW })), at: NOW });
const world: WorldDef = {
  realmId: "gh-1",
  name: "R",
  isDemo: false,
  guilds: [guild("web", { repos: ["spellbook"] }), guild("data", { repos: ["ledger"], foyer: "knock" }), guild("ops", { foyer: "hidden" })],
  repos: Object.fromEntries(REPOS.map((r) => [r, repo(r)])),
  people: [],
  alliances: [{ id: "al1", name: "Night Watch", guilds: ["web", "data"] }],
};

const id = fc.constantFrom(...IDS);
const spot: fc.Arbitrary<SpotRef> = fc.constantFrom<SpotRef>({ kind: "table", zoneId: "table-1" }, { kind: "room", repo: "spellbook", room: "src" }, { kind: "room", repo: "ledger", room: "" }, { kind: "warroom", id: "al1" });
const place = fc.constantFrom({ kind: "tavern", id: "gh-1" } as const, ...GUILDS.map((g) => ({ kind: "hall", id: g }) as const), ...REPOS.map((r) => ({ kind: "crypt", id: r }) as const), { kind: "warroom", id: "al1" } as const, { kind: "forest", id: "web" } as const);

const op = fc.oneof(
  fc.record({ t: fc.constant("join" as const), who: id, to: id }),
  fc.record({ t: fc.constant("meet" as const), who: id, spot, people: fc.uniqueArray(id, { minLength: 1 }) }),
  fc.record({ t: fc.constant("invite" as const), who: id, to: id }),
  fc.record({ t: fc.constant("flare" as const), who: id }),
  fc.record({ t: fc.constant("answer" as const), pick: fc.nat(20), accept: fc.boolean() }),
  fc.record({ t: fc.constant("travel" as const), who: id, to: place }),
  fc.record({ t: fc.constant("access" as const), who: id, guilds: fc.subarray(GUILDS), readable: fc.subarray(REPOS) }),
  fc.record({ t: fc.constant("sealed" as const), who: id, on: fc.boolean() }),
  fc.record({ t: fc.constant("hide" as const), who: id, on: fc.boolean() }),
  fc.record({ t: fc.constant("wait" as const), s: fc.integer({ min: 1, max: 200 }) }),
);
const start = fc.tuple(...IDS.map(() => fc.record({ guilds: fc.subarray(GUILDS, { minLength: 1 }), readable: fc.subarray(REPOS) })));

/** Everyone stands somewhere they may be (a Foyer visitor counts as one). */
function allAllowed(s: RealmSim): void {
  for (const p of s.players.values()) {
    const [kind, areaId] = p.areaId.split(":") as ["hall", string];
    expect(canEnter(s.facts(p), { kind, id: areaId, foyer: p.visitor }), `${p.id} in ${p.areaId}`).toBe(true);
  }
}

describe("Property 18: Join and Meet", () => {
  it("only ever leave people in Areas they can enter; the sealed get no cards; unaccepted cards move nobody", () => {
    fc.assert(
      fc.property(start, fc.array(op, { maxLength: 40 }), (who, ops) => {
        const s = new RealmSim({ world, allowDebug: true });
        who.forEach((w, k) => s.join({ id: IDS[k]!, name: IDS[k]!.toUpperCase(), guild: w.guilds[0]!, guilds: w.guilds, readable: w.readable, isGuest: false }));
        s.drain();
        allAllowed(s);
        for (const o of ops) {
          const before = new Map([...s.players.values()].map((p) => [p.id, p.areaId]));
          /** Who this step may move. */
          const may = new Set<string>();
          if (o.t === "join") s.act(o.who, { type: "join:ask", id: o.to });
          else if (o.t === "meet") {
            may.add(o.who); // the organiser walks there at once
            s.act(o.who, { type: "meet", spot: o.spot, people: o.people });
          } else if (o.t === "invite") s.act(o.who, { type: "invite", id: o.to });
          else if (o.t === "flare") s.act(o.who, { type: "flare" });
          else if (o.t === "answer") {
            const open = s.cards.open();
            const c = open[o.pick % Math.max(1, open.length)];
            if (c) {
              // A join or a knock moves its asker, every other card its receiver; "not now" moves nobody.
              if (o.accept) may.add(c.kind === "join" || c.kind === "knock" ? c.fromId : c.toId);
              s.act(c.toId, { type: "card:answer", cardId: c.id, accept: o.accept });
              // Answered once only.
              expect(s.cards.open().some((x) => x.id === c.id)).toBe(false);
              const at = [...s.players.values()].map((p) => p.areaId);
              s.act(c.toId, { type: "card:answer", cardId: c.id, accept: true });
              expect([...s.players.values()].map((p) => p.areaId)).toEqual(at);
            }
          } else if (o.t === "travel") {
            may.add(o.who);
            s.act(o.who, { type: "travel", to: o.to });
          } else if (o.t === "access") {
            may.add(o.who);
            s.setAccess(o.who, { guilds: o.guilds, readable: o.readable });
          } else if (o.t === "sealed") s.act(o.who, { type: "settings", sealed: o.on });
          else if (o.t === "hide") s.act(o.who, { type: "settings", hideLocation: o.on });
          else s.tick(o.s);
          const cards = s.drain().flatMap((x) => (x.to === "player" && x.notify.kind === "card" && x.notify.card ? [x.id] : []));
          for (const r of cards) expect(s.players.get(r)!.sealed).toBe(false);
          for (const p of s.players.values()) if (!may.has(p.id)) expect(p.areaId, `${o.t} moved ${p.id}`).toBe(before.get(p.id));
          allAllowed(s);
        }
      }),
      { numRuns: 300 },
    );
  });
});
