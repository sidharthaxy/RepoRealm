import { describe, expect, it } from "vitest";
import type { CharacterEntity } from "../src/entities.ts";
import type { Notify, StreamInfo } from "../src/protocol.ts";
import { RealmSim } from "../src/sim/realm.ts";
import { DEMO_STREAM, demoBuildOutput, STREAM_BACKLOG, trimBacklog } from "../src/sim/stream.ts";
import type { WorldDef } from "../src/sim/world.ts";

/**
 * Task 46: Terminal_Streams in the simulation (Requirement 32): the LIVE marker, watchers only
 * from the streamer's Area and Room (checked on watch and as they move), the 64 KB backlog,
 * the exit status, the streamer leaving, and the Demo_Realm's scripted `pnpm build`.
 */

const NOW = 1_800_000_000_000;
const CRYPT = "crypt:spellbook";

function world(): WorldDef {
  const files = (paths: string[]) => paths.map((path) => ({ path, bytes: 4000, lastModified: NOW - 86_400_000 }));
  return {
    realmId: "gh-1",
    name: "Crypt Keepers",
    isDemo: false,
    guilds: [
      { id: "web", name: "Web", color: "#4aa0ff", emblem: 1, foyer: "open", repos: ["spellbook"], motto: "", trophies: [], slack: "" },
      { id: "data", name: "Data", color: "#52a852", emblem: 2, foyer: "open", repos: ["ledger"], motto: "", trophies: [], slack: "" },
    ],
    repos: {
      spellbook: { name: "spellbook", fullName: "crypt-keepers/spellbook", color: "#4aa0ff", files: files(["README.md", "src/fire.ts", "src/fire.test.ts", "docs/guide.md", "docs/more.md"]), at: NOW },
      ledger: { name: "ledger", fullName: "crypt-keepers/ledger", color: "#52a852", files: files(["src/ledger.ts"]), at: NOW },
    },
    people: [],
  };
}

function setup() {
  const sim = new RealmSim({ world: world(), allowDebug: true, rng: () => 0.5 });
  for (const id of ["mira", "theo", "ada"]) sim.join({ id, name: id[0]!.toUpperCase() + id.slice(1), guild: "web", isGuest: false });
  sim.join({ id: "dana", name: "Dana", guild: "data", isGuest: false });
  for (const id of ["mira", "theo", "ada"]) sim.act(id, { type: "travel", to: { kind: "crypt", id: "spellbook" } });
  sim.tick(0.05);
  sim.drain();
  return sim;
}

/** Stand a Player in the middle of a Crypt Room and let the simulation notice. */
function toRoom(sim: RealmSim, id: string, room: string): void {
  const r = sim.layout(CRYPT).rooms.find((x) => x.id === room)!;
  sim.act(id, { type: "debug:teleport", x: r.i + r.w / 2, y: r.j + r.d / 2 });
  sim.tick(0.05);
  expect(sim.players.get(id)!.room).toBe(room);
}

function notes(sim: RealmSim, id: string): Notify[] {
  return sim.drain().flatMap((m) => (m.to === "player" && m.id === id ? [m.notify] : []));
}
const streams = (ns: Notify[]) => ns.flatMap((n) => (n.kind === "stream" ? [n.stream] : []));
const data = (ns: Notify[]) => ns.flatMap((n) => (n.kind === "streamData" ? [n.chunk] : [])).join("");
const toasts = (ns: Notify[]) => ns.flatMap((n) => (n.kind === "toast" ? [n.text] : []));
const entity = (sim: RealmSim, area: string, id: string) => sim.entitiesOf(area).get(id) as CharacterEntity | undefined;

describe("Terminal_Stream in a Crypt (Requirement 32.3, 32.4)", () => {
  it("marks the streamer LIVE and admits only watchers in the streamer's Room", () => {
    const sim = setup();
    const rooms = sim.layout(CRYPT).rooms.map((r) => r.id);
    expect(rooms).toEqual(expect.arrayContaining(["src", "docs"]));
    toRoom(sim, "mira", "src");
    toRoom(sim, "theo", "src");
    toRoom(sim, "ada", "docs");
    expect(sim.streamStart("mira", "s1", "pnpm build")).toBe(true);
    sim.tick(0.05);
    expect(entity(sim, CRYPT, "mira")!.live).toBe("s1");
    sim.streamData("s1", "\u001b[32mfirst\u001b[0m\n");
    sim.drain();

    // Same Room: the backlog first, then live output.
    sim.act("theo", { type: "stream:watch", streamId: "s1" });
    const opened = streams(notes(sim, "theo"));
    expect(opened).toEqual([{ id: "s1", title: "pnpm build", by: "mira", byName: "Mira", backlog: "\u001b[32mfirst\u001b[0m\n" } satisfies StreamInfo]);
    sim.streamData("s1", "second\n");
    expect(data(notes(sim, "theo"))).toBe("second\n");

    // Another Room of the same Crypt: refused, and nothing is sent.
    sim.act("ada", { type: "stream:watch", streamId: "s1" });
    const refused = notes(sim, "ada");
    expect(streams(refused)).toEqual([]);
    expect(toasts(refused)[0]).toMatch(/same Room as Mira/);
    sim.streamData("s1", "third\n");
    const all = sim.drain();
    expect(all.some((m) => m.to === "player" && m.id === "ada")).toBe(false);
    expect(sim.streams.watchersOf("s1")).toEqual(["theo"]);

    // Another Area entirely (Dana can't even read this Crypt): refused.
    sim.act("dana", { type: "stream:watch", streamId: "s1" });
    expect(streams(notes(sim, "dana"))).toEqual([]);
  });

  it("stops watching when the watcher leaves the Room, and re-checks as the streamer moves", () => {
    const sim = setup();
    toRoom(sim, "mira", "src");
    toRoom(sim, "theo", "src");
    sim.streamStart("mira", "s1", "pnpm test");
    sim.act("theo", { type: "stream:watch", streamId: "s1" });
    sim.drain();
    toRoom(sim, "theo", "docs");
    const left = notes(sim, "theo");
    expect(streams(left)).toEqual([null]);
    expect(toasts(left)[0]).toMatch(/stopped watching/);
    sim.streamData("s1", "nobody sees this\n");
    expect(data(notes(sim, "theo"))).toBe("");

    // Theo watches again from Mira's Room; then Mira walks off to docs… and Theo is left behind.
    toRoom(sim, "theo", "src");
    sim.act("theo", { type: "stream:watch", streamId: "s1" });
    expect(streams(notes(sim, "theo"))[0]?.backlog).toBe("nobody sees this\n");
    toRoom(sim, "mira", "docs");
    expect(streams(notes(sim, "theo"))).toEqual([null]);
    // The LIVE marker follows Mira through a Transition, too.
    sim.act("mira", { type: "travel", to: { kind: "hall", id: "web" } });
    sim.tick(0.05);
    expect(entity(sim, "hall:web", "mira")!.live).toBe("s1");
  });

  it("an unwatch stops the output; the backlog keeps only the last 64 KB, in memory", () => {
    const sim = setup();
    toRoom(sim, "mira", "src");
    toRoom(sim, "theo", "src");
    sim.streamStart("mira", "s1", "yes");
    const line = `${"y".repeat(99)}\n`;
    for (let k = 0; k < 1500; k++) sim.streamData("s1", line);
    const backlog = sim.streams.backlogOf("s1")!;
    expect(backlog.length).toBeLessThanOrEqual(STREAM_BACKLOG);
    expect(backlog.length).toBeGreaterThan(STREAM_BACKLOG - 1024);
    expect(backlog.startsWith("y")).toBe(true);
    sim.act("theo", { type: "stream:watch", streamId: "s1" });
    expect(streams(notes(sim, "theo"))[0]!.backlog).toBe(backlog);
    sim.act("theo", { type: "stream:unwatch", streamId: "s1" });
    expect(streams(notes(sim, "theo"))).toEqual([null]);
    sim.streamData("s1", "more\n");
    expect(data(notes(sim, "theo"))).toBe("");
    expect(trimBacklog("abc", 10)).toBe("abc");
    expect(trimBacklog("aaaa\nbbbb", 6)).toBe("bbbb");
  });

  it("shows the exit status to watchers, then the stream is gone; truncation is announced", () => {
    const sim = setup();
    toRoom(sim, "mira", "src");
    toRoom(sim, "theo", "src");
    sim.streamStart("mira", "s1", "pnpm build");
    sim.act("theo", { type: "stream:watch", streamId: "s1" });
    sim.drain();
    sim.streamTruncated("s1");
    expect(streams(notes(sim, "theo"))).toEqual([expect.objectContaining({ id: "s1", truncated: true, backlog: "" })]);
    sim.streamData("s1", "after the cap\n");
    expect(data(notes(sim, "theo"))).toBe("");
    sim.streamEnd("s1", 2);
    expect(streams(notes(sim, "theo"))).toEqual([expect.objectContaining({ id: "s1", ended: { code: 2 }, truncated: true })]);
    expect(sim.streams.has("s1")).toBe(false);
    expect(entity(sim, CRYPT, "mira")!.live).toBeUndefined();
    sim.act("theo", { type: "stream:watch", streamId: "s1" });
    expect(toasts(notes(sim, "theo"))).toContain("That stream has ended.");
  });

  it("one stream per Player; the streamer leaving the world ends it; Guests can't stream", () => {
    const sim = setup();
    toRoom(sim, "mira", "src");
    toRoom(sim, "theo", "src");
    sim.streamStart("mira", "s1", "one");
    sim.act("theo", { type: "stream:watch", streamId: "s1" });
    sim.drain();
    sim.streamStart("mira", "s2", "two");
    expect(streams(notes(sim, "theo"))).toEqual([expect.objectContaining({ id: "s1", ended: { code: null } })]);
    sim.tick(0.05);
    expect(entity(sim, CRYPT, "mira")!.live).toBe("s2");
    sim.act("theo", { type: "stream:watch", streamId: "s2" });
    sim.drain();
    sim.leave("mira");
    expect(streams(notes(sim, "theo"))).toEqual([expect.objectContaining({ id: "s2", ended: { code: null } })]);
    expect(sim.streams.size).toBe(0);
    sim.join({ id: "guest-1", name: "Guest", guild: "web", isGuest: true });
    expect(sim.streamStart("guest-1", "s3", "nope")).toBe(false);
    expect(sim.streamStart("nobody", "s4", "nope")).toBe(false);
  });

  it("outside Crypts the whole Area may watch", () => {
    const sim = new RealmSim({ world: world(), allowDebug: true });
    sim.join({ id: "mira", name: "Mira", guild: "web", isGuest: false });
    sim.join({ id: "theo", name: "Theo", guild: "web", isGuest: false });
    sim.join({ id: "dana", name: "Dana", guild: "data", isGuest: false });
    sim.act("theo", { type: "debug:teleport", x: 3, y: 9 });
    sim.streamStart("mira", "s1", "make");
    sim.drain();
    sim.act("theo", { type: "stream:watch", streamId: "s1" });
    expect(streams(notes(sim, "theo"))).toHaveLength(1);
    sim.act("dana", { type: "stream:watch", streamId: "s1" });
    expect(streams(notes(sim, "dana"))).toEqual([]);
  });
});

describe("The Demo_Realm's scripted stream (Requirement 32.7)", () => {
  it("a cast member in the Frontend Guild_Hall runs `pnpm build` on a loop; Guests can watch", () => {
    const sim = new RealmSim({ rng: () => 0.5 });
    sim.join({ id: "you", name: "Guest", guild: "frontend", isGuest: true });
    expect(sim.players.get("you")!.areaId).toBe(DEMO_STREAM.areaId);
    const step = (seconds: number) => {
      for (let t = 0; t < seconds; t += 0.25) sim.tick(0.25);
    };
    step(DEMO_STREAM.firstAt + 1);
    const mira = entity(sim, DEMO_STREAM.areaId, DEMO_STREAM.by)!;
    expect(mira.live).toBe("demo-build-0");
    sim.drain();
    sim.act("you", { type: "stream:watch", streamId: "demo-build-0" });
    step(20);
    const ns = notes(sim, "you");
    const shown = streams(ns);
    expect(shown[0]).toMatchObject({ id: "demo-build-0", title: "pnpm build", byName: "Mira Vex" });
    const text = shown[0]!.backlog + data(ns);
    expect(text).toContain("pnpm build");
    expect(text).toContain("built in");
    expect(text).toContain("\u001b[32m");
    expect(shown.at(-1)).toMatchObject({ ended: { code: 0 } });
    expect(entity(sim, DEMO_STREAM.areaId, DEMO_STREAM.by)!.live).toBeUndefined();
    // The next run, a couple of minutes later, fails type-checking.
    step(DEMO_STREAM.firstAt + DEMO_STREAM.every - (DEMO_STREAM.firstAt + 1 + 20) + 1);
    expect(entity(sim, DEMO_STREAM.areaId, DEMO_STREAM.by)!.live).toBe("demo-build-1");
    sim.drain();
    sim.act("you", { type: "stream:watch", streamId: "demo-build-1" });
    step(20);
    expect(streams(notes(sim, "you")).at(-1)).toMatchObject({ id: "demo-build-1", ended: { code: 1 } });
  });

  it("is deterministic", () => {
    expect(demoBuildOutput(false)).toEqual(demoBuildOutput(false));
    expect(demoBuildOutput(true).map(([, t]) => t).join("")).toContain("error");
  });
});
