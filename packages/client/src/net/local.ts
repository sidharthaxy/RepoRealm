import { AreaDiffer, isEmpty, RealmSim, toDelta, toWire, type ClientAction, type InputMsg, type Request, type ResponseOf } from "@reporealm/shared";
import type { SourceHandlers, WorldSource } from "./source.ts";

const SELF = "you";

/**
 * The offline demo: the Server's simulation running in the browser for one Player. It
 * produces the same snapshots, deltas, and notifications as the Server.
 */
export class LocalSource implements WorldSource {
  readonly mode = "offline" as const;
  // This device's clock stands in for the host's (busy times are wall-clock times).
  readonly sim = new RealmSim({ allowDebug: true, clock: () => Date.now() });
  private differ = new AreaDiffer();
  private h: SourceHandlers | null = null;
  private seq = 0;

  async start(h: SourceHandlers): Promise<void> {
    this.h = h;
    h.status("offline");
    this.sim.join({ id: SELF, name: "Wandering Soul #7", guild: "frontend", isGuest: true, appearance: { preset: "hero", cls: "ghost-hunter", seed: "hero" } });
    this.route();
  }

  input(m: InputMsg): void {
    this.sim.input(SELF, m);
  }

  act(a: ClientAction): void {
    this.sim.act(SELF, a);
    this.route();
  }

  async request<K extends Request["kind"]>(r: Extract<Request, { kind: K }>): Promise<ResponseOf[K] | null> {
    return this.sim.request(SELF, r) as ResponseOf[K] | null;
  }

  resync(): void {
    this.sendSnapshot();
  }

  step(dt: number): void {
    this.sim.tick(Math.min(0.05, dt));
    this.route();
    const p = this.sim.players.get(SELF);
    if (!p || !this.h) return;
    const changes = this.sim.changesFor(p, this.differ.diff(p.areaId, this.sim));
    if (!isEmpty(changes)) this.h.delta(toDelta(changes, ++this.seq, this.sim.time, p.lastSeq));
  }

  stop(): void {
    this.h = null;
  }

  private sendSnapshot(): void {
    const snap = this.sim.snapshot(SELF, ++this.seq, toWire);
    if (!snap || !this.h) return;
    this.differ.reset(snap.areaId, this.sim);
    this.h.enter(snap, this.sim.layoutFor(this.sim.facts(this.sim.players.get(SELF)!), snap.areaId));
  }

  private route(): void {
    const h = this.h;
    if (!h) return;
    for (const m of this.sim.drain()) {
      if (m.to === "transfer") {
        if (m.id === SELF) this.sendSnapshot();
      } else if (m.to === "player") {
        if (m.id === SELF) h.notify(m.notify);
      } else if (m.to === "area" && this.sim.players.get(SELF)?.areaId === m.id) h.notify(m.notify);
    }
  }
}
