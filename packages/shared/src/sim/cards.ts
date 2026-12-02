import { CONFIG } from "../config.ts";
import type { CardKind, JoinCard } from "../protocol.ts";
import type { RealmSim, SimPlayer } from "./realm.ts";

/**
 * Join_Cards (Requirement 42): every request to be somewhere together is a card one Player
 * sends another. Nothing moves until the other Player accepts; then the kind's own rule runs
 * and `canEnter` decides (through `RealmSim.placeNear`). In memory only: cards lapse, are never
 * persisted, and nobody in a Sealed_Chamber receives one.
 */

interface SimCard {
  id: string;
  kind: CardKind;
  fromId: string;
  toId: string;
  /** Cards sent together (a flare, a knock). */
  group: string;
  /** When it lapses (simulation seconds). */
  until: number;
  /** A knock's Guild. */
  guildId?: string;
  /** Where a flare was fired. */
  at?: { areaId: string; x: number; y: number };
}

export class CardBoard {
  private cards = new Map<string, SimCard>();
  private seq = 0;

  constructor(private sim: RealmSim) {}

  /** Open cards (read-only use by hosts and tests). */
  open(toId?: string): { id: string; kind: CardKind; fromId: string; toId: string }[] {
    return [...this.cards.values()].filter((c) => !toId || c.toId === toId).map(({ id, kind, fromId, toId: to }) => ({ id, kind, fromId, toId: to }));
  }

  private toast(playerId: string, text: string, icon: "chat" | "door" | "flag" | "star" = "chat"): void {
    this.sim.notify(playerId, { kind: "toast", text, icon });
  }

  private view(c: SimCard, from: SimPlayer, to: SimPlayer): JoinCard {
    return {
      id: c.id,
      kind: c.kind,
      fromId: from.id,
      fromName: from.name,
      cls: from.cls,
      appearance: from.appearance,
      place: c.kind === "knock" ? `at the ${this.sim.guildOf(c.guildId ?? "")?.name ?? ""} Foyer` : this.sim.placeFor(to, c.at?.areaId ?? from.areaId),
    };
  }

  /** Send one card. A newer card of the same kind between the same two people replaces the older one. */
  private send(card: Omit<SimCard, "id">): SimCard | null {
    const from = this.sim.players.get(card.fromId);
    const to = this.sim.players.get(card.toId);
    if (!from || !to || to.sealed || from.id === to.id) return null;
    for (const old of this.cards.values()) if (old.kind === card.kind && old.fromId === card.fromId && old.toId === card.toId) this.drop(old);
    const c: SimCard = { ...card, id: `card${++this.seq}` };
    this.cards.set(c.id, c);
    this.sim.notify(to.id, { kind: "card", card: this.view(c, from, to) });
    return c;
  }

  /** Take a card back: it leaves its receiver's screen. */
  private drop(c: SimCard): void {
    if (this.cards.delete(c.id)) this.sim.notify(c.toId, { kind: "card", card: null, id: c.id });
  }

  private dropGroup(group: string): void {
    for (const c of [...this.cards.values()]) if (c.group === group) this.drop(c);
  }

  private newGroup(): string {
    return `g${++this.seq}`;
  }

  /* ================= Sending ================= */

  /** "Come to me": an invite from an Adventurer_Card (Requirement 12.6). */
  invite(p: SimPlayer, toId: string): void {
    const to = this.sim.players.get(toId);
    if (!to || to.id === p.id) return this.toast(p.id, "Invites go to people who are online.");
    if (to.sealed) return this.toast(p.id, `${to.name} is in a Sealed Chamber. Try later.`);
    this.send({ kind: "invite", fromId: p.id, toId, group: this.newGroup(), until: this.sim.time + CONFIG.inviteTtlMs / 1000 });
    this.toast(p.id, `Invite sent to ${to.name}`);
  }

  /** A Signal_Flare to the Player's Guild (Requirement 12.6). */
  flare(p: SimPlayer): void {
    const me = this.sim.entitiesOf(p.areaId).get(p.id);
    if (!me || !p.guild) return;
    const group = this.newGroup();
    let sent = 0;
    for (const q of this.sim.players.values()) {
      if (!q.guilds.includes(p.guild)) continue;
      if (this.send({ kind: "flare", fromId: p.id, toId: q.id, group, until: this.sim.time + CONFIG.flareTtlMs / 1000, at: { areaId: p.areaId, x: me.x, y: me.y } })) sent++;
    }
    this.sim.areaFx(p.areaId, "sparkle", me.x, me.y, "Signal Flare!");
    this.toast(p.id, sent ? `Signal Flare sent to ${sent} Guild member${sent === 1 ? "" : "s"}.` : "Signal Flare fired, but nobody from your Guild is online.", "flag");
  }

  /** A knock at a `knock` Foyer: online members of the Guild answer (Requirement 13.3). */
  knock(p: SimPlayer, guildId: string): void {
    const g = this.sim.guildOf(guildId)!;
    // One open knock per Player and Guild.
    for (const c of [...this.cards.values()]) if (c.kind === "knock" && c.fromId === p.id && c.guildId === guildId) this.drop(c);
    const group = this.newGroup();
    let sent = 0;
    for (const q of this.sim.players.values()) {
      if (!q.guilds.includes(guildId)) continue;
      if (this.send({ kind: "knock", fromId: p.id, toId: q.id, group, guildId, until: this.sim.time + CONFIG.knockTimeoutMs / 1000 })) sent++;
    }
    this.toast(p.id, sent ? `You knock on the ${g.name} Guild's door…` : `You knock on the ${g.name} Guild's door, but nobody from ${g.name} is online.`, "door");
  }

  /* ================= Answering ================= */

  answer(p: SimPlayer, cardId: string, accept: boolean): void {
    const c = this.cards.get(cardId);
    if (!c || c.toId !== p.id) return this.sim.notify(p.id, { kind: "card", card: null, id: cardId });
    this.drop(c);
    const from = this.sim.players.get(c.fromId);
    if (c.until < this.sim.time) {
      if (accept) this.toast(p.id, c.kind === "flare" ? "That flare has burned out." : "That request has lapsed.", "flag");
      return;
    }
    switch (c.kind) {
      case "invite": {
        if (!from) return;
        if (!accept) return this.toast(from.id, `${p.name} can't come right now.`);
        const me = this.sim.entitiesOf(from.areaId).get(from.id);
        if (me && this.sim.placeNear(p, from.areaId, me.x, me.y)) this.toast(from.id, `${p.name} joined you.`, "star");
        return;
      }
      case "flare":
        // A dismissed flare says nothing to whoever fired it.
        if (accept && c.at && this.sim.placeNear(p, c.at.areaId, c.at.x, c.at.y) && from) this.toast(from.id, `${p.name} answered your Signal Flare.`, "star");
        return;
      case "knock": {
        // The first answer settles the knock for everyone, if this Player still belongs to the Guild.
        if (!c.guildId || !p.guilds.includes(c.guildId)) return;
        this.dropGroup(c.group);
        const g = this.sim.guildOf(c.guildId);
        if (!from || !g) return;
        if (!accept) return this.toast(from.id, `The ${g.name} Guild can't take visitors right now.`, "door");
        from.admitted.add(c.guildId);
        this.toast(from.id, `${p.name} answered your knock. Welcome to the ${g.name} Foyer!`, "door");
        this.sim.travel(from, { kind: "hall", id: c.guildId }, { visitor: true });
        return;
      }
    }
  }

  /* ================= Time and people ================= */

  /** Lapsed cards leave the screen; a knock nobody answered says so once. */
  tick(): void {
    const t = this.sim.time;
    const unanswered = new Map<string, SimCard>();
    for (const c of [...this.cards.values()]) {
      if (c.until >= t) continue;
      this.drop(c);
      if (c.kind === "knock") unanswered.set(c.group, c);
    }
    for (const c of unanswered.values()) if (this.sim.players.has(c.fromId)) this.toast(c.fromId, `Nobody answered at the ${this.sim.guildOf(c.guildId ?? "")?.name ?? ""} Foyer.`, "door");
  }

  /** A Player entered a Sealed_Chamber: cards waiting for them are withdrawn. */
  sealed(p: SimPlayer): void {
    for (const c of [...this.cards.values()]) if (c.toId === p.id) this.drop(c);
  }

  /** A Player left the world, with every card from or to them. */
  leave(id: string): void {
    for (const c of [...this.cards.values()]) if (c.fromId === id || c.toId === id) this.drop(c);
  }

  /** A reconnecting Player sees their waiting cards again. */
  resend(p: SimPlayer): void {
    for (const c of this.cards.values()) {
      const from = this.sim.players.get(c.fromId);
      if (c.toId === p.id && from) this.sim.notify(p.id, { kind: "card", card: this.view(c, from, p) });
    }
  }
}
