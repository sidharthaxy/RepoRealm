import { generateCryptLayout, RealmSim, REPOS, type Notify } from "@reporealm/shared";
import { describe, expect, it } from "vitest";
import { buildReplayState, memoryTitle, snapshotNote, type ReplayView } from "../src/game/replay.ts";

/** History_Replay on the Client (Requirement 34): the state it draws is built from what the host sends, with the live generator. */

function demoViews(): { list: Extract<Notify, { kind: "replay:list" }>; view: (sha: string) => ReplayView; sim: RealmSim } {
  const sim = new RealmSim();
  sim.join({ id: "guest-1", name: "Soul", guild: "frontend", isGuest: true });
  const take = () => sim.outbox.splice(0).flatMap((o) => (o.to === "player" && o.id === "guest-1" ? [o.notify] : []));
  take();
  sim.act("guest-1", { type: "replay:open", repo: "hollowmere-web" });
  const list = take().find((n) => n.kind === "replay:list");
  if (list?.kind !== "replay:list") throw new Error("no list");
  const view = (sha: string): ReplayView => {
    sim.act("guest-1", { type: "replay:pick", repo: "hollowmere-web", sha });
    const v = take().find((n) => n.kind === "replay:view");
    if (v?.kind !== "replay:view") throw new Error("no view");
    return v;
  };
  return { list, view, sim };
}

describe("History_Replay state on the Client", () => {
  it("builds the Crypt with the live generator at the commit's date, with no characters and the memory style", () => {
    const { list, view } = demoViews();
    const old = view(list.commits[6]!.sha);
    const st = buildReplayState(old, { time: 12, hour: 21 });
    const gen = generateCryptLayout({ repo: "hollowmere-web", files: old.files, at: old.date });
    expect(st.layout).toEqual({ ...gen, props: gen.props.filter((p) => p.kind !== "chest") });
    expect(st.memory).toBe(true);
    expect(st.selfId).toBe("");
    expect([...st.entities.values()].some((e) => e.kind === "player" || e.kind === "npc" || e.kind === "familiar")).toBe(false);
    expect(st.time).toBe(12);
    expect(st.hour).toBe(21);
    // Deterministic.
    expect(buildReplayState(old, { time: 12, hour: 21 })).toEqual(st);
  });

  it("places the snapshot's enemies in their Rooms; the head matches the live Crypt's Rooms", () => {
    const { list, view, sim } = demoViews();
    const head = view(list.commits[0]!.sha);
    const st = buildReplayState(head, { time: 0, hour: 21 });
    const live = sim.area("crypt:hollowmere-web");
    expect(st.layout).toEqual(live.layout);
    const rooms = (es: Iterable<{ id: string; kind: string; room?: string }>) =>
      Object.fromEntries(
        [...es]
          .filter((e) => e.kind === "ghost" || e.kind === "gremlin" || e.kind === "spike")
          .map((e) => [e.id, e.room])
          .sort(),
      );
    expect(rooms(st.entities.values() as Iterable<{ id: string; kind: string; room?: string }>)).toEqual(rooms(live.entities.values() as Iterable<{ id: string; kind: string; room?: string }>));
    expect(Object.keys(rooms(st.entities.values() as Iterable<{ id: string; kind: string; room?: string }>)).length).toBeGreaterThan(0);
    // Rooms with enemies start dark.
    const ghost = [...st.entities.values()].find((e) => e.kind === "ghost");
    if (ghost?.kind === "ghost") expect(st.haunt.get(ghost.room)).toBeGreaterThan(0);
  });

  it("without a snapshot shows the structure alone, says so, and keeps the Vault sealed", () => {
    const { list, view } = demoViews();
    const oldest = view(list.commits.at(-1)!.sha);
    const st = buildReplayState(oldest, { time: 0, hour: 21 });
    expect([...st.entities.values()].filter((e) => e.kind !== "chest")).toEqual([]);
    expect(st.vaultOpen).toBe(false);
    expect(snapshotNote({ ...oldest, hasEnemies: !!oldest.enemies })).toMatch(/structure alone/);
    expect(oldest.files.length).toBeLessThan(REPOS["hollowmere-web"]!.length);
  });

  it("looks at the Player's Room when the commit has it, else the Lobby", () => {
    const { list, view } = demoViews();
    const v = view(list.commits[0]!.sha);
    const st = buildReplayState(v, { time: 0, hour: 21, focusRoom: "src/components" });
    const r = st.layout.rooms.find((x) => x.id === "src/components")!;
    expect(st.focus).toEqual({ x: r.i + r.w / 2, y: r.j + r.d / 2 });
    const lobby = buildReplayState(v, { time: 0, hour: 21, focusRoom: "no/such/room" });
    expect(lobby.focus).toEqual({ x: lobby.layout.spawn.x, y: lobby.layout.spawn.y });
  });

  it("titles the banner with the short SHA, date, and message, and names a borrowed snapshot", () => {
    const sha = "1a2b3c4d5e".repeat(4);
    expect(memoryTitle({ sha, date: Date.UTC(2026, 10, 12, 12), message: "Add src/routes/" }, "en-GB")).toBe("Memory of 1a2b3c4 · 12 Nov 2026 · Add src/routes/");
    expect(snapshotNote({ sha, snapshotSha: sha, hasEnemies: true })).toMatch(/at this commit/);
    expect(snapshotNote({ sha, snapshotSha: "9".repeat(40), hasEnemies: true })).toMatch(/before it, at 9999999/);
  });
});
