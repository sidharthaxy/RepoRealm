import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { CONFIG } from "../src/config.ts";
import type { CharacterEntity } from "../src/entities.ts";
import type { VoicePeer } from "../src/protocol.ts";
import { VoiceSignalSchema, ClientActionSchema, VOICE_SDP_MAX, VOICE_CANDIDATE_MAX } from "../src/schemas.ts";
import { RealmSim, type Outbound } from "../src/sim/realm.ts";
import { selectVoicePeers, voiceGain, voicePeersChanged, type VoiceParticipant } from "../src/sim/voice.ts";
import type { WorldDef } from "../src/sim/world.ts";

/**
 * Task 32.2: proximity voice pairing (Requirement 25.1, 25.3): Room and Table scoping, the 6
 * nearest within 10 tiles with hysteresis to 11.5, full volume at a Table, symmetric links, and
 * no voice for sealed Players or Guests (25.2). Signalling payloads are size-limited.
 */

const NOW = 1_800_000_000_000;
const TAVERN = "tavern:gh-1";
const CRYPT = "crypt:spellbook";

function world(): WorldDef {
  const files = (paths: string[]) => paths.map((path) => ({ path, bytes: 4000, lastModified: NOW - 86_400_000 }));
  return {
    realmId: "gh-1",
    name: "Crypt Keepers",
    isDemo: false,
    guilds: [{ id: "web", name: "Web", color: "#4aa0ff", emblem: 1, foyer: "open", repos: ["spellbook"], motto: "", trophies: [], slack: "" }],
    repos: {
      spellbook: { name: "spellbook", fullName: "crypt-keepers/spellbook", color: "#4aa0ff", files: files(["README.md", "src/fire.ts", "src/fire.test.ts", "lib/ice.ts", "lib/ice.test.ts"]), at: NOW },
    },
    people: [],
  };
}

const newSim = () => new RealmSim({ world: world(), allowDebug: true, rng: () => 0.5 });

/** Join, travel, stand at (x, y), and join voice. */
function enter(sim: RealmSim, id: string, areaId: string, x: number, y: number, opts: { guest?: boolean; voice?: boolean } = {}): void {
  sim.join({ id, name: id.toUpperCase(), guild: "web", isGuest: !!opts.guest, xp: 0 });
  sim.act(id, { type: "debug:travel", areaId });
  sim.act(id, { type: "debug:teleport", x, y });
  if (opts.voice !== false) sim.act(id, { type: "voice", state: "on" });
}

function moveTo(sim: RealmSim, areaId: string, id: string, x: number, y = 10.5): void {
  sim.act(id, { type: "debug:teleport", x, y });
  const e = sim.entitiesOf(areaId).get(id)!;
  expect([e.x, e.y]).toEqual([x, y]);
}

function run(sim: RealmSim, seconds: number): Outbound[] {
  const out: Outbound[] = [];
  for (let k = 0; k < Math.round(seconds * 10); k++) {
    sim.tick(0.1);
    out.push(...sim.drain());
  }
  return out;
}

const peersOf = (sim: RealmSim, id: string) => sim.players.get(id)!.voicePeers.map((p) => p.id);
const voiceNotes = (out: Outbound[], id: string): VoicePeer[][] => out.flatMap((o) => (o.to === "player" && o.id === id && o.notify.kind === "voice" ? [o.notify.peers] : []));

describe("voiceGain", () => {
  it("is full volume at a Table and up close, and falls off with distance to 0.1 at 10 tiles", () => {
    expect(voiceGain(9, true)).toBe(1);
    expect(voiceGain(0, false)).toBe(1);
    expect(voiceGain(1.5, false)).toBe(1);
    expect(voiceGain(CONFIG.voiceRadius, false)).toBe(0.1);
    expect(voiceGain(CONFIG.voiceDropRadius, false)).toBe(0.1);
    const mid = voiceGain(5.75, false);
    expect(mid).toBeGreaterThan(0.4);
    expect(mid).toBeLessThan(0.6);
  });

  it("never rises with distance and stays in [0.1, 1] in steps of 0.05", () => {
    fc.assert(
      fc.property(fc.double({ min: 0, max: 20, noNaN: true }), fc.double({ min: 0, max: 20, noNaN: true }), (a, b) => {
        const [near, far] = a <= b ? [a, b] : [b, a];
        const g = voiceGain(near, false);
        expect(g).toBeGreaterThanOrEqual(voiceGain(far, false));
        expect(g).toBeGreaterThanOrEqual(0.1);
        expect(g).toBeLessThanOrEqual(1);
        expect(Math.abs(g * 20 - Math.round(g * 20))).toBeLessThan(1e-9);
      }),
    );
  });
});

describe("selectVoicePeers", () => {
  const person = (id: string, x: number, y = 0, group = "g", table = false): VoiceParticipant => ({ id, name: id, group, table, x, y });

  it("links at most 6 people: at a Table (all at distance 0) the ties break by id", () => {
    const ids = ["a", "b", "c", "d", "e", "f", "g", "h"];
    const out = selectVoicePeers(ids.map((id, k) => person(id, k, 0, "t", true)), new Map());
    expect(out.get("a")!.map((p) => p.id)).toEqual(["b", "c", "d", "e", "f", "g"]);
    expect(out.get("a")!.every((p) => p.gain === 1)).toBe(true);
    for (const peers of out.values()) expect(peers.length).toBeLessThanOrEqual(CONFIG.voiceMaxPeers);
  });

  it("only links people in the same group", () => {
    const out = selectVoicePeers([person("a", 0, 0, "room-1"), person("b", 1, 0, "room-2"), person("c", 2, 0, "room-1")], new Map());
    expect(out.get("a")!.map((p) => p.id)).toEqual(["c"]);
    expect(out.get("b")).toEqual([]);
  });

  it("joins within 10 tiles and drops only beyond 11.5 (hysteresis)", () => {
    const linked = new Map([["a", new Map([["b", 0.1]])], ["b", new Map([["a", 0.1]])]]);
    const at = (d: number, prev: Map<string, Map<string, number>>) => selectVoicePeers([person("a", 0), person("b", d)], prev).get("a")!.map((p) => p.id);
    expect(at(10, new Map())).toEqual(["b"]);
    expect(at(10.5, new Map())).toEqual([]);
    expect(at(11, linked)).toEqual(["b"]);
    expect(at(11.5, linked)).toEqual(["b"]);
    expect(at(11.6, linked)).toEqual([]);
  });

  it("is symmetric, capped, in range, and independent of input order", () => {
    const pt = fc.record({ x: fc.double({ min: 0, max: 25, noNaN: true }), y: fc.double({ min: 0, max: 25, noNaN: true }), g: fc.constantFrom("r1", "r2") });
    fc.assert(
      fc.property(fc.array(pt, { minLength: 0, maxLength: 14 }), (pts) => {
        const people = pts.map((p, k) => person(`p${k}`, p.x, p.y, p.g));
        const out = selectVoicePeers(people, new Map());
        const reversed = selectVoicePeers([...people].reverse(), new Map());
        const byId = new Map(people.map((p) => [p.id, p]));
        for (const a of people) {
          const peers = out.get(a.id)!;
          expect(reversed.get(a.id)).toEqual(peers);
          expect(peers.length).toBeLessThanOrEqual(CONFIG.voiceMaxPeers);
          for (const q of peers) {
            const b = byId.get(q.id)!;
            expect(b.group).toBe(a.group);
            expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThanOrEqual(CONFIG.voiceRadius);
            expect(out.get(b.id)!.some((r) => r.id === a.id)).toBe(true);
          }
        }
      }),
    );
  });

  it("counts a change only when someone joins or leaves or a volume step moves", () => {
    const a = [{ id: "b", name: "B", gain: 0.5 }];
    expect(voicePeersChanged(a, [{ id: "b", name: "B", gain: 0.5 }])).toBe(false);
    expect(voicePeersChanged(a, [{ id: "b", name: "B", gain: 0.55 }])).toBe(true);
    expect(voicePeersChanged(a, [])).toBe(true);
  });
});

describe("RealmSim voice", () => {
  it("pairs two Players in the Tavern with a distance gain, tells each once, and marks them in voice", () => {
    const sim = newSim();
    enter(sim, "a", TAVERN, 3.5, 10.5);
    enter(sim, "b", TAVERN, 6.5, 10.5);
    const out = run(sim, 2);
    expect(voiceNotes(out, "a")).toEqual([[{ id: "b", name: "B", gain: voiceGain(3, false) }]]);
    expect(voiceNotes(out, "b")).toEqual([[{ id: "a", name: "A", gain: voiceGain(3, false) }]]);
    expect(sim.voicePeer("a", "b")).toBe(true);
    expect((sim.entitiesOf(TAVERN).get("a") as CharacterEntity).voice).toBe("on");
    // Standing still sends nothing more.
    expect(voiceNotes(run(sim, 3), "a")).toEqual([]);
    sim.act("a", { type: "voice", state: "muted" });
    run(sim, 0.5);
    expect((sim.entitiesOf(TAVERN).get("a") as CharacterEntity).voice).toBe("muted");
    // Muted Players still hear (only the microphone is off).
    expect(sim.voicePeer("a", "b")).toBe(true);
  });

  it("pairs nobody who hasn't joined voice", () => {
    const sim = newSim();
    enter(sim, "a", TAVERN, 3.5, 10.5);
    enter(sim, "b", TAVERN, 4.5, 10.5, { voice: false });
    run(sim, 1);
    expect(peersOf(sim, "a")).toEqual([]);
    expect(sim.voicePeer("a", "b")).toBe(false);
  });

  it("keeps a pair to 11.5 tiles once linked, but links a new pair only within 10", () => {
    const sim = newSim();
    enter(sim, "a", TAVERN, 1.5, 10.5);
    enter(sim, "b", TAVERN, 11, 10.5);
    run(sim, 1);
    expect(peersOf(sim, "a")).toEqual(["b"]);
    moveTo(sim, TAVERN, "b", 12.5); // 11 tiles
    run(sim, 1);
    expect(peersOf(sim, "a")).toEqual(["b"]);
    moveTo(sim, TAVERN, "b", 13.5); // 12 tiles
    const dropped = run(sim, 1);
    expect(peersOf(sim, "a")).toEqual([]);
    expect(voiceNotes(dropped, "a")).toEqual([[]]);
    moveTo(sim, TAVERN, "b", 12.5); // 11 tiles: too far to join again
    run(sim, 1);
    expect(peersOf(sim, "a")).toEqual([]);
    moveTo(sim, TAVERN, "b", 11.5); // 10 tiles
    run(sim, 1);
    expect(peersOf(sim, "a")).toEqual(["b"]);
  });

  it("scopes voice to the Crypt Room: Players in neighbouring Rooms don't hear each other", () => {
    const sim = newSim();
    const rooms = sim.layout(CRYPT).rooms.filter((r) => r.id !== "");
    expect(rooms.length).toBeGreaterThanOrEqual(2);
    const centre = (k: number) => ({ x: rooms[k]!.i + rooms[k]!.w / 2, y: rooms[k]!.j + rooms[k]!.d / 2 });
    enter(sim, "a", CRYPT, centre(0).x, centre(0).y);
    enter(sim, "b", CRYPT, centre(1).x, centre(1).y);
    run(sim, 1);
    expect(sim.players.get("a")!.room).not.toBe(sim.players.get("b")!.room);
    expect(peersOf(sim, "a")).toEqual([]);
    sim.act("b", { type: "debug:teleport", x: centre(0).x + 1, y: centre(0).y });
    run(sim, 1);
    expect(peersOf(sim, "a")).toEqual(["b"]);
  });

  it("puts everyone at the same Table at full volume, apart from the rest of the Tavern", () => {
    const sim = newSim();
    const table = sim.layout(TAVERN).zones.find((z) => z.kind === "table" && (z.seats?.length ?? 0) >= 2)!;
    const cx = table.i + table.w / 2;
    const cy = table.j + table.d / 2;
    for (const id of ["a", "b"]) {
      enter(sim, id, TAVERN, cx, cy + 1);
      sim.act(id, { type: "sit", zoneId: table.id });
    }
    enter(sim, "c", TAVERN, cx, cy + 1.5);
    run(sim, 1);
    expect((sim.entitiesOf(TAVERN).get("a") as CharacterEntity).seat?.zone).toBe(table.id);
    expect((sim.entitiesOf(TAVERN).get("b") as CharacterEntity).seat?.zone).toBe(table.id);
    expect(sim.players.get("a")!.voicePeers).toEqual([{ id: "b", name: "B", gain: 1 }]);
    expect(peersOf(sim, "c")).toEqual([]);
  });

  it("takes sealed Players out of voice and back in when they leave the Sealed_Chamber", () => {
    const sim = newSim();
    enter(sim, "a", TAVERN, 3.5, 10.5);
    enter(sim, "b", TAVERN, 5.5, 10.5);
    run(sim, 1);
    expect(peersOf(sim, "a")).toEqual(["b"]);
    sim.act("b", { type: "settings", sealed: true });
    const out = run(sim, 1);
    expect(voiceNotes(out, "b")).toEqual([[]]);
    expect(voiceNotes(out, "a")).toEqual([[]]);
    expect(sim.voicePeer("a", "b")).toBe(false);
    sim.act("b", { type: "settings", sealed: false });
    run(sim, 1);
    expect(peersOf(sim, "a")).toEqual(["b"]);
  });

  it("refuses voice to Guests", () => {
    const sim = newSim();
    enter(sim, "a", TAVERN, 3.5, 10.5);
    sim.join({ id: "guest-1", name: "Wandering Soul #1", guild: "web", isGuest: true, xp: 0 });
    sim.act("guest-1", { type: "debug:travel", areaId: TAVERN });
    sim.act("guest-1", { type: "debug:teleport", x: 4.5, y: 10.5 });
    sim.drain();
    sim.act("guest-1", { type: "voice", state: "on" });
    const out = run(sim, 1);
    expect(out.some((o) => o.to === "player" && o.id === "guest-1" && o.notify.kind === "toast" && o.notify.text === "Voice is for signed-in Players.")).toBe(true);
    expect(sim.players.get("guest-1")!.voice).toBe("off");
    expect((sim.entitiesOf(TAVERN).get("guest-1") as CharacterEntity).voice).toBeUndefined();
    expect(peersOf(sim, "a")).toEqual([]);
    expect(sim.voicePeer("a", "guest-1")).toBe(false);
  });

  it("drops a Player who leaves voice or the world, and keeps the voice mark across Areas", () => {
    const sim = newSim();
    enter(sim, "a", TAVERN, 3.5, 10.5);
    enter(sim, "b", TAVERN, 4.5, 10.5);
    enter(sim, "c", TAVERN, 5.5, 10.5);
    run(sim, 1);
    expect(peersOf(sim, "a")).toEqual(["b", "c"]);
    sim.act("b", { type: "voice", state: "off" });
    sim.leave("c");
    run(sim, 1);
    expect(peersOf(sim, "a")).toEqual([]);
    expect(peersOf(sim, "b")).toEqual([]);
    sim.act("a", { type: "travel", to: { kind: "hall", id: "home" } });
    run(sim, 1);
    expect((sim.entitiesOf("hall:web").get("a") as CharacterEntity).voice).toBe("on");
  });
});

describe("voice schemas", () => {
  it("accepts offers, answers, ICE candidates, and byes within the size limits", () => {
    expect(VoiceSignalSchema.safeParse({ to: "p1", kind: "offer", sdp: "v=0" }).success).toBe(true);
    expect(VoiceSignalSchema.safeParse({ to: "p1", kind: "answer", sdp: "x".repeat(VOICE_SDP_MAX) }).success).toBe(true);
    expect(VoiceSignalSchema.safeParse({ to: "p1", kind: "ice", candidate: { candidate: "candidate:1 1 udp 1 1.2.3.4 5 typ host", sdpMid: "0", sdpMLineIndex: 0 } }).success).toBe(true);
    expect(VoiceSignalSchema.safeParse({ to: "p1", kind: "ice", candidate: { candidate: "" } }).success).toBe(true);
    expect(VoiceSignalSchema.safeParse({ to: "p1", kind: "bye" }).success).toBe(true);
    expect(ClientActionSchema.safeParse({ type: "voice", state: "muted" }).success).toBe(true);
  });

  it("refuses oversize, malformed, or padded signalling", () => {
    expect(VoiceSignalSchema.safeParse({ to: "p1", kind: "offer", sdp: "x".repeat(VOICE_SDP_MAX + 1) }).success).toBe(false);
    expect(VoiceSignalSchema.safeParse({ to: "p1", kind: "ice", candidate: { candidate: "x".repeat(VOICE_CANDIDATE_MAX + 1) } }).success).toBe(false);
    expect(VoiceSignalSchema.safeParse({ to: "p1", kind: "offer" }).success).toBe(false);
    expect(VoiceSignalSchema.safeParse({ to: "", kind: "bye" }).success).toBe(false);
    expect(VoiceSignalSchema.safeParse({ to: "p1", kind: "bye", extra: "x" }).success).toBe(false);
    expect(VoiceSignalSchema.safeParse({ to: "p1", kind: "hello" }).success).toBe(false);
    expect(ClientActionSchema.safeParse({ type: "voice", state: "loud" }).success).toBe(false);
  });
});
