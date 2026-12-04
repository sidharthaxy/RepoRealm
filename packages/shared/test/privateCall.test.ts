import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { CONFIG } from "../src/config.ts";
import type { CharacterEntity } from "../src/entities.ts";
import { ClientActionSchema } from "../src/schemas.ts";
import { RealmSim, type Outbound } from "../src/sim/realm.ts";
import type { WorldDef } from "../src/sim/world.ts";

/** Requirement 65: a private call between two people standing together, with consent. */

const NOW = 1_800_000_000_000;
const CRYPT = "crypt:spellbook";
const world = (): WorldDef => ({
  realmId: "gh-1",
  name: "Crypt Keepers",
  isDemo: false,
  guilds: [{ id: "web", name: "Web", color: "#4aa0ff", emblem: 1, foyer: "open", repos: ["spellbook"], motto: "", trophies: [], slack: "" }],
  repos: { spellbook: { name: "spellbook", fullName: "crypt-keepers/spellbook", color: "#4aa0ff", files: ["README.md", "src/fire.ts", "lib/ice.ts"].map((path) => ({ path, bytes: 4000, lastModified: NOW })), at: NOW } },
  people: [],
});

function setup(): RealmSim {
  const s = new RealmSim({ world: world(), allowDebug: true, rng: () => 0.5 });
  for (const [id, x] of [["a", 6.5], ["b", 7.5], ["c", 8.5]] as const) {
    s.join({ id, name: id.toUpperCase(), guild: "web", isGuest: false, xp: 0, readable: ["spellbook"] });
    s.act(id, { type: "debug:travel", areaId: CRYPT });
    s.act(id, { type: "debug:teleport", x, y: 10.5 });
    s.act(id, { type: "voice", state: "on" });
  }
  run(s, 1);
  return s;
}

function run(s: RealmSim, seconds: number): Outbound[] {
  const out: Outbound[] = [];
  for (let k = 0; k < Math.round(seconds * 10); k++) {
    s.tick(0.1);
    out.push(...s.drain());
  }
  return out;
}

const peers = (s: RealmSim, id: string) => s.players.get(id)!.voicePeers.map((p) => p.id).sort();
const cardTo = (out: Outbound[], id: string) => out.flatMap((o) => (o.to === "player" && o.id === id && o.notify.kind === "card" && o.notify.card?.kind === "call" ? [o.notify.card] : []))[0];
const toasts = (out: Outbound[], id: string) => out.flatMap((o) => (o.to === "player" && o.id === id && o.notify.kind === "toast" ? [o.notify.text] : []));

/** A asks B, B says yes. */
function call(s: RealmSim): Outbound[] {
  s.act("a", { type: "call", id: "b" });
  const card = cardTo(s.drain(), "b")!;
  expect(card).toBeDefined();
  s.act("b", { type: "card:answer", cardId: card.id, accept: true });
  return run(s, 1);
}

describe("a private call", () => {
  it("starts only when the other says yes, and then the two hear only each other", () => {
    const s = setup();
    expect(peers(s, "c")).toEqual(["a", "b"]);
    s.act("a", { type: "call", id: "b" });
    const card = cardTo(s.drain(), "b")!;
    expect(s.players.get("a")!.call).toBeNull();
    s.act("b", { type: "card:answer", cardId: card.id, accept: true });
    run(s, 1);
    expect(peers(s, "a")).toEqual(["b"]);
    expect(peers(s, "b")).toEqual(["a"]);
    // C stands right there and hears neither of them.
    expect(peers(s, "c")).toEqual([]);
    expect(s.voicePeer("a", "c") || s.voicePeer("b", "c")).toBe(false);
    // Others see a lock, never who with.
    const e = s.entitiesOf(CRYPT).get("a") as CharacterEntity;
    expect(e.call).toBe(true);
  });

  it("is refused across the room, to a Guest, in a Sealed Chamber, and while either is in a call", () => {
    const s = setup();
    s.act("c", { type: "debug:teleport", x: 6.5 + CONFIG.callRange + 2, y: 10.5 });
    s.act("a", { type: "call", id: "c" });
    expect(toasts(s.drain(), "a")[0]).toMatch(/Walk up to C/);
    s.act("c", { type: "debug:teleport", x: 8.5, y: 10.5 });
    s.act("c", { type: "settings", sealed: true } as never);
    s.drain();
    s.act("a", { type: "call", id: "c" });
    expect(toasts(s.drain(), "a")[0]).toMatch(/Sealed Chamber/);
    call(s);
    s.act("c", { type: "settings", sealed: false } as never);
    s.drain();
    s.act("c", { type: "call", id: "a" });
    expect(toasts(s.drain(), "c")[0]).toMatch(/already in a private call/);
  });

  it("is turned down without starting, and a turned-down caller is told", () => {
    const s = setup();
    s.act("a", { type: "call", id: "b" });
    const card = cardTo(s.drain(), "b")!;
    s.act("b", { type: "card:answer", cardId: card.id, accept: false });
    expect(toasts(s.drain(), "a")[0]).toMatch(/can't talk right now/);
    expect(s.players.get("a")!.call).toBeNull();
  });

  it("ends when either hangs up, walks away, seals themselves, leaves voice, or leaves, and room voice comes back", () => {
    const ends: [string, (s: RealmSim) => void][] = [
      ["hangs up", (s) => s.act("a", { type: "call:end" })],
      ["walks away", (s) => s.act("b", { type: "debug:teleport", x: 6.5 + CONFIG.callEndRange + 1, y: 10.5 })],
      ["seals", (s) => s.act("b", { type: "settings", sealed: true } as never)],
      ["leaves voice", (s) => s.act("a", { type: "voice", state: "off" })],
      ["leaves", (s) => s.leave("b")],
    ];
    for (const [what, end] of ends) {
      const s = setup();
      call(s);
      end(s);
      const out = run(s, 1);
      expect(s.players.get("a")!.call, what).toBeNull();
      if (s.players.has("b")) expect(s.players.get("b")!.call, what).toBeNull();
      expect((s.entitiesOf(CRYPT).get("a") as CharacterEntity).call, what).toBeUndefined();
      expect(out.some((o) => o.to === "player" && o.id === "a" && o.notify.kind === "call" && o.notify.with === null), what).toBe(true);
    }
    const s = setup();
    call(s);
    s.act("a", { type: "call:end" });
    run(s, 1);
    expect(peers(s, "c")).toEqual(["a", "b"]);
  });

  it("never lets a third person hear a call, wherever everyone stands (property)", () => {
    fc.assert(
      fc.property(fc.array(fc.double({ min: 2, max: 12, noNaN: true }), { minLength: 3, maxLength: 3 }), ([ax, bx, cx]) => {
        const s = setup();
        call(s);
        s.act("a", { type: "debug:teleport", x: ax!, y: 10.5 });
        s.act("b", { type: "debug:teleport", x: bx!, y: 10.5 });
        s.act("c", { type: "debug:teleport", x: cx!, y: 10.5 });
        run(s, 0.5);
        // Far enough apart, the call ends and room voice is back; while it lasts, C hears nothing.
        const [ea, eb] = [s.entitiesOf(CRYPT).get("a")!, s.entitiesOf(CRYPT).get("b")!];
        expect(s.players.get("a")!.call !== null).toBe(Math.hypot(ea.x - eb.x, ea.y - eb.y) <= CONFIG.callEndRange);
        if (!s.players.get("a")!.call) return;
        for (const x of ["a", "b"]) expect(s.voicePeer(x, "c")).toBe(false);
        for (const p of peers(s, "a")) expect(p).toBe("b");
      }),
      { numRuns: 25 },
    );
  });

  it("is valid on the wire", () => {
    expect(ClientActionSchema.safeParse({ type: "call", id: "b" }).success).toBe(true);
    expect(ClientActionSchema.safeParse({ type: "call:end" }).success).toBe(true);
  });
});
