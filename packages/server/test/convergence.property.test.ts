import { applyDelta, mirrorFromSnapshot, toWire, type AreaDelta, type AreaSnapshot, type ClientAction, type Entity, type Mirror, type Notify } from "@reporealm/shared";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { RealmRuntime, type Connection, type Scheduler } from "../src/runtime/RealmRuntime.ts";

/**
 * Property 8: Clients converge to the Server's view.
 * Validates: Requirements 5.4, 5.5, 3.8
 *
 * A fake transport (JSON round-trip, like Socket.io) connects simulated clients to a
 * RealmRuntime on a manual clock. Clients move, travel, chat, run demo steps, drop deltas,
 * and disconnect and reconnect. Once the network settles, every connected client's copy of
 * its Area must equal what the Server holds for that Area.
 */

/** A manual clock: timers run only when the test advances time. */
class FakeClock implements Scheduler {
  t = 0;
  private timers: { at: number; every: number; fn: () => void; live: boolean }[] = [];
  now(): number {
    return this.t / 1000;
  }
  every(ms: number, fn: () => void): () => void {
    const timer = { at: this.t + ms, every: ms, fn, live: true };
    this.timers.push(timer);
    return () => void (timer.live = false);
  }
  later(ms: number, fn: () => void): () => void {
    const timer = { at: this.t + ms, every: 0, fn, live: true };
    this.timers.push(timer);
    return () => void (timer.live = false);
  }
  advance(ms: number): void {
    const end = this.t + ms;
    for (;;) {
      const next = this.timers.filter((x) => x.live).sort((a, b) => a.at - b.at)[0];
      if (!next || next.at > end) break;
      this.t = next.at;
      if (next.every > 0) next.at += next.every;
      else next.live = false;
      next.fn();
    }
    this.t = end;
    this.timers = this.timers.filter((x) => x.live);
  }
}

const wire = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

class FakeClient {
  conn: Connection | null = null;
  mirror: Mirror | null = null;
  fence = 0;
  seq = 0;
  dropNext = 0;
  wantsSnapshot = false;
  private connCount = 0;
  constructor(readonly playerId: string) {}

  connect(rt: RealmRuntime): void {
    const id = `${this.playerId}#${++this.connCount}`;
    const conn: Connection = {
      id,
      playerId: this.playerId,
      seq: 0,
      emit: (event, payload) => {
        if (this.conn !== conn) return; // a closed connection hears nothing
        this.receive(event, wire(payload));
      },
    };
    this.conn = conn;
    this.mirror = null;
    rt.attach(conn, { id: this.playerId, name: this.playerId, guild: "frontend", isGuest: true });
  }

  disconnect(rt: RealmRuntime): void {
    if (!this.conn) return;
    const c = this.conn;
    this.conn = null;
    rt.detach(c);
  }

  private receive(event: string, payload: unknown): void {
    if (event === "area:enter") {
      const s = payload as AreaSnapshot;
      this.mirror = mirrorFromSnapshot(s);
      this.fence = s.self.fence;
      this.wantsSnapshot = false;
    } else if (event === "delta") {
      if (this.dropNext > 0) {
        this.dropNext--;
        return;
      }
      if (!this.mirror) return;
      if (applyDelta(this.mirror, payload as AreaDelta) === "gap") this.wantsSnapshot = true;
    } else if (event === "notify") {
      const n = payload as Notify;
      if (n.kind === "snap") this.fence = n.fence;
    }
  }

  self(): Entity | undefined {
    return this.mirror?.entities.get(this.playerId);
  }
}

type Op =
  | { op: "connect"; who: number }
  | { op: "disconnect"; who: number }
  | { op: "move"; who: number; dx: number; dy: number }
  | { op: "act"; who: number; action: ClientAction }
  | { op: "drop"; who: number; n: number }
  | { op: "wait"; ms: number };

const who = fc.integer({ min: 0, max: 2 });
const action: fc.Arbitrary<ClientAction> = fc.oneof(
  fc.constantFrom<ClientAction>(
    { type: "travel", to: { kind: "tavern", id: "home" } },
    { type: "travel", to: { kind: "hall", id: "home" } },
    { type: "travel", to: { kind: "forest", id: "home" } },
    { type: "travel", to: { kind: "crypt", id: "hollowmere-web" } },
    { type: "travel", to: { kind: "hall", id: "backend" }, visitor: true },
    { type: "emote", kind: "wave" },
    { type: "emote", kind: "dance" },
    { type: "summon" },
    { type: "stand" },
  ),
  fc.integer({ min: 0, max: 6 }).map((step): ClientAction => ({ type: "demo", step })),
  fc.string({ minLength: 1, maxLength: 20 }).map((body): ClientAction => ({ type: "chat", body })),
);
const op: fc.Arbitrary<Op> = fc.oneof(
  { weight: 2, arbitrary: who.map((w): Op => ({ op: "connect", who: w })) },
  { weight: 1, arbitrary: who.map((w): Op => ({ op: "disconnect", who: w })) },
  { weight: 4, arbitrary: fc.record({ who, dx: fc.double({ min: -0.4, max: 0.4, noNaN: true }), dy: fc.double({ min: -0.4, max: 0.4, noNaN: true }) }).map((r): Op => ({ op: "move", ...r })) },
  { weight: 3, arbitrary: fc.record({ who, action }).map((r): Op => ({ op: "act", ...r })) },
  { weight: 2, arbitrary: fc.record({ who, n: fc.integer({ min: 1, max: 3 }) }).map((r): Op => ({ op: "drop", ...r })) },
  { weight: 4, arbitrary: fc.integer({ min: 10, max: 900 }).map((ms): Op => ({ op: "wait", ms })) },
);

/** The Server's view of an Area, as a client would hold it. Positions are rounded like position tuples. */
function normalise(e: Entity): Record<string, unknown> {
  const w = wire(e) as unknown as Record<string, unknown>;
  w.x = Math.round((w.x as number) * 1000) / 1000;
  w.y = Math.round((w.y as number) * 1000) / 1000;
  return w;
}

function serverView(rt: RealmRuntime, areaId: string): Map<string, Record<string, unknown>> {
  const a = rt.sim.areas.get(areaId);
  return new Map([...(a?.entities.values() ?? [])].map((e) => [e.id, normalise(toWire(e))]));
}

function run(ops: Op[]): void {
  const clock = new FakeClock();
  const rt = new RealmRuntime(clock, { allowDebug: false });
  rt.start();
  const clients = [new FakeClient("guest-a"), new FakeClient("guest-b"), new FakeClient("guest-c")];
  clients[0]!.connect(rt);

  const serviceResyncs = () => {
    for (const c of clients) if (c.conn && c.wantsSnapshot) rt.sendSnapshot(c.conn);
  };

  for (const o of ops) {
    const c = "who" in o ? clients[o.who]! : null;
    switch (o.op) {
      case "connect":
        if (!c!.conn) c!.connect(rt);
        break;
      case "disconnect":
        c!.disconnect(rt);
        break;
      case "move": {
        const me = c!.self();
        if (c!.conn && me) rt.input(c!.playerId, { seq: ++c!.seq, x: me.x + o.dx, y: me.y + o.dy, fence: c!.fence });
        break;
      }
      case "act":
        if (c!.conn) rt.act(c!.playerId, o.action);
        break;
      case "drop":
        c!.dropNext += o.n;
        break;
      case "wait":
        clock.advance(o.ms);
        serviceResyncs();
        break;
    }
  }

  // Settle: no more drops; wait past a heartbeat so every gap shows, then flush.
  for (const c of clients) c.dropNext = 0;
  clock.advance(1200);
  serviceResyncs();
  rt.broadcast();
  serviceResyncs();

  for (const c of clients) {
    if (!c.conn) continue;
    const p = rt.sim.players.get(c.playerId)!;
    expect(c.mirror, `${c.playerId} has no world`).not.toBeNull();
    expect(c.mirror!.areaId).toBe(p.areaId);
    const server = serverView(rt, p.areaId);
    const mine = new Map([...c.mirror!.entities.values()].map((e) => [e.id, normalise(e)]));
    expect([...mine.keys()].sort()).toEqual([...server.keys()].sort());
    for (const [id, e] of server) {
      const m = mine.get(id)!;
      expect(Math.abs((m.x as number) - (e.x as number)), `${c.playerId} sees ${id} at the wrong x`).toBeLessThanOrEqual(0.0011);
      expect(Math.abs((m.y as number) - (e.y as number)), `${c.playerId} sees ${id} at the wrong y`).toBeLessThanOrEqual(0.0011);
      expect({ ...m, x: 0, y: 0 }).toEqual({ ...e, x: 0, y: 0 });
    }
    expect(c.mirror!.vaultOpen).toBe(rt.sim.vaultOpen);
  }
  rt.stop();
}

describe("Property 8: clients converge to the Server's view", () => {
  it("after any mix of moves, Transitions, demo steps, dropped deltas, and reconnects", () => {
    fc.assert(
      fc.property(fc.array(op, { minLength: 1, maxLength: 40 }), (ops) => {
        run(ops);
      }),
      { numRuns: 60 },
    );
  });

  it("recovers from a dropped delta with a fresh snapshot (gap)", () => {
    run([
      { op: "connect", who: 1 },
      { op: "wait", ms: 100 },
      { op: "drop", who: 0, n: 1 },
      { op: "move", who: 1, dx: 0.3, dy: 0 },
      { op: "wait", ms: 200 },
      { op: "move", who: 1, dx: 0.3, dy: 0 },
      { op: "wait", ms: 200 },
    ]);
  });

  it("notices deltas lost just before the Area goes quiet (heartbeat)", () => {
    // Found by the property: the last deltas of a burst were dropped and nothing changed after.
    run([
      { op: "act", who: 0, action: { type: "demo", step: 0 } },
      { op: "drop", who: 0, n: 2 },
      { op: "wait", ms: 850 },
    ]);
  });

  it("keeps a reconnecting client in place through the grace period", () => {
    run([
      { op: "act", who: 0, action: { type: "travel", to: { kind: "tavern", id: "home" } } },
      { op: "wait", ms: 300 },
      { op: "disconnect", who: 0 },
      { op: "wait", ms: 5000 },
      { op: "connect", who: 0 },
      { op: "wait", ms: 100 },
    ]);
  });
});
