import type { BridgeAction, BridgePermission, SummonTarget } from "@reporealm/shared";
import type { RealmRuntime } from "../runtime/RealmRuntime.ts";

/**
 * Familiar_Bridges connected to one Realm, one per Player (the latest wins). This module
 * relays summaries between the bridge and the simulation; it has no access to enemy state
 * and imports no enemy reducer (architecture rule 8).
 */

export interface BridgeLink {
  /** The connection id (a newer bridge replaces an older one). */
  id: string;
  /** Crypt name of the bridge's repository. */
  repo: string;
  summon(t: SummonTarget): Promise<{ accepted: boolean; reason?: string }>;
  decide(requestId: string, allow: boolean): void;
  close(reason: string): void;
}

export class Familiars {
  private links = new Map<string, BridgeLink>();

  constructor(private runtime: () => RealmRuntime) {}

  has(playerId: string): boolean {
    return this.links.has(playerId);
  }

  /** Bridges registered here (a Realm with any isn't unloaded). */
  count(): number {
    return this.links.size;
  }

  connect(playerId: string, link: BridgeLink): void {
    const old = this.links.get(playerId);
    if (old && old.id !== link.id) old.close("Another `rr familiar` took over for this account.");
    this.links.set(playerId, link);
    this.runtime().command((sim) => sim.familiarConnect(playerId, link.repo));
  }

  disconnect(playerId: string, linkId: string): void {
    if (this.links.get(playerId)?.id !== linkId) return;
    this.links.delete(playerId);
    this.runtime().command((sim) => sim.familiarDisconnect(playerId));
  }

  /** Close a Player's bridge (they were removed from the Realm). */
  drop(playerId: string, reason: string): void {
    this.links.get(playerId)?.close(reason);
  }

  /** The Player came back (or the bridge was first): show their Familiar again. */
  reattach(playerId: string): void {
    const link = this.links.get(playerId);
    if (link) this.runtime().command((sim) => sim.familiarConnect(playerId, link.repo));
  }

  action(playerId: string, linkId: string, a: BridgeAction): void {
    if (this.links.get(playerId)?.id !== linkId) return;
    this.runtime().command((sim) => sim.familiarAction(playerId, a));
  }

  busy(playerId: string, linkId: string, busy: boolean): void {
    if (this.links.get(playerId)?.id !== linkId) return;
    this.runtime().command((sim) => sim.familiarBusy(playerId, busy));
  }

  permission(playerId: string, linkId: string, p: BridgePermission | null): void {
    if (this.links.get(playerId)?.id !== linkId) return;
    this.runtime().command((sim) => sim.familiarPermission(playerId, p));
  }

  async summon(playerId: string, target: SummonTarget): Promise<void> {
    const link = this.links.get(playerId);
    const refuse = (text: string) =>
      this.runtime().command((sim) => {
        sim.familiarBusy(playerId, false);
        sim.notify(playerId, { kind: "toast", text, icon: "familiar" });
      });
    if (!link) return refuse("Kiro isn't connected: run `rr familiar` in your repository.");
    const r = await link.summon(target).catch(() => ({ accepted: false, reason: "The bridge didn't answer." }));
    if (!r.accepted) refuse(r.reason ?? "Kiro couldn't take that on right now.");
  }

  decide(playerId: string, requestId: string, allow: boolean): void {
    this.links.get(playerId)?.decide(requestId, allow);
  }
}
