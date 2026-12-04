import { CONFIG } from "../config.ts";
import type { Appearance } from "../entities.ts";
import type { CardKind, JoinCard, SpotRef } from "../protocol.ts";
import type { ClassName } from "../types.ts";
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
  /** Where a Meet gathers. */
  spot?: SpotRef;
  /** Where a flare was fired. */
  at?: { areaId: string; x: number; y: number };
  /** The Crypt whose Keeper is asked (Requirement 50.3). */
  about?: { repo: string; access: boolean };
}

/** Who a card is from: a Player, or a Demo_Realm cast member. */
interface Sender {
  id: string;
  name: string;
  cls: ClassName;
  appearance: Appearance;
  areaId: string;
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

  private sender(id: string): Sender | null {
    const p = this.sim.players.get(id);
    if (p) return p;
    const cast = this.sim.people.get(id);
    const at = cast && this.sim.castSpot(id);
    return cast && at ? { id, name: cast.name, cls: cast.cls, appearance: this.sim.appearanceOf(cast), areaId: at.areaId } : null;
  }

  private view(c: SimCard, from: Sender, to: SimPlayer): JoinCard {
    return {
      id: c.id,
      kind: c.kind,
      fromId: from.id,
      fromName: from.name,
      cls: from.cls,
      appearance: from.appearance,
      // A join request is about where its receiver is, a Meet about its Spot; the others, about the sender.
      place: c.spot ? this.sim.spotName(to, c.spot) : c.kind === "call" ? "right here" : c.kind === "join" ? this.sim.placeFor(to, to.areaId) : c.kind === "knock" ? `at the ${this.sim.guildOf(c.guildId ?? "")?.name ?? ""} Foyer` : this.sim.placeFor(to, c.at?.areaId ?? from.areaId),
      // Only to a Keeper who can still read it.
      ...(c.about && this.sim.canRead(to, c.about.repo) ? { about: c.about } : {}),
    };
  }

  /** Send one card. A newer card of the same kind between the same two people replaces the older one. */
  private send(card: Omit<SimCard, "id">): SimCard | null {
    const from = this.sender(card.fromId);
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

  /**
   * "Can we talk privately?" (Requirement 65): only to a signed-in Player standing near, both out
   * of a Sealed_Chamber, neither in a call. Nothing starts until they say yes.
   */
  call(p: SimPlayer, id: string): void {
    const to = this.sim.players.get(id);
    if (p.isGuest) return this.toast(p.id, "Private calls are for signed-in teammates.");
    if (!to || to.id === p.id || to.isGuest) return this.toast(p.id, this.sim.people.has(id) ? "Demo teammates can't take calls. Sign in to call your real team." : "They aren't online.");
    if (to.sealed) return this.toast(p.id, `${to.name} is in a Sealed Chamber. Try later.`);
    if (p.call || to.call) return this.toast(p.id, p.call ? "You're already in a private call. Hang up first." : `${to.name} is already in a private call.`);
    const a = this.sim.entitiesOf(p.areaId).get(p.id);
    const b = this.sim.entitiesOf(to.areaId).get(to.id);
    if (!a || !b || p.areaId !== to.areaId || Math.hypot(a.x - b.x, a.y - b.y) > CONFIG.callRange) return this.toast(p.id, `Walk up to ${to.name} first: private calls are for people standing together.`);
    this.send({ kind: "call", fromId: p.id, toId: to.id, group: this.newGroup(), until: this.sim.time + CONFIG.callAskMs / 1000 });
    this.toast(p.id, `You asked ${to.name} for a private call.`);
  }

  /** Demo_Realm cast members reading a Player's join request (they have no screen for a card). */
  private castAsked = new Set<string>();

  /** Why `p` can't ask to join `id` right now, or null when they can (Requirement 40.1, 40.4). */
  private cantJoin(p: SimPlayer, id: string): string | null {
    if (id === p.id) return "You're already where you are.";
    const to = this.sim.players.get(id);
    if (!to) {
      const cast = this.sim.people.get(id);
      return cast && this.sim.castSpot(id) ? null : "That adventurer isn't around right now.";
    }
    if (to.sealed) return `${to.name} is in a Sealed Chamber. Try later.`;
    if (to.hideLocation) return `${to.name} isn't sharing where they are.`;
    return null;
  }

  /** Whether "Ask to join" may be offered for someone. */
  canJoin(p: SimPlayer, id: string): boolean {
    return this.cantJoin(p, id) === null;
  }

  /** "May I come to you?" (Requirement 40). One open request per Player; nothing moves until it is accepted. */
  join(p: SimPlayer, id: string, about?: SimCard["about"]): void {
    const why = this.cantJoin(p, id);
    if (why) return this.toast(p.id, why);
    const open = [...this.cards.values()].find((c) => c.kind === "join" && c.fromId === p.id);
    if (open || this.castAsked.has(p.id)) return this.toast(p.id, `You've already asked ${open ? (this.sim.players.get(open.toId)?.name ?? "someone") : "someone"} to let you join. Wait for their answer.`);
    const to = this.sim.players.get(id);
    if (!to) return this.askCast(p, id, about);
    this.send({ kind: "join", fromId: p.id, toId: id, group: this.newGroup(), until: this.sim.time + CONFIG.inviteTtlMs / 1000, ...(about ? { about } : {}) });
    this.toast(p.id, `You asked to join ${to.name}. They'll answer in a moment.`);
  }

  /** In the Demo_Realm a cast member reads the request and says yes after a moment. */
  private askCast(p: SimPlayer, id: string, about?: SimCard["about"]): void {
    const name = this.sim.people.get(id)!.name;
    this.castAsked.add(p.id);
    this.toast(p.id, `You asked to join ${name}. They'll answer in a moment.`);
    this.sim.after(2, () => {
      this.castAsked.delete(p.id);
      const at = this.sim.castSpot(id);
      if (!at || this.sim.players.get(p.id) !== p) return;
      if (this.sim.placeNear(p, at.areaId, at.x, at.y)) this.toast(p.id, about?.access ? `${name}: "Come over, let's talk about your GitHub access."` : `${name}: "Come on over!"`, "star");
    });
  }

  /**
   * Gather people at a Spot (Requirement 41): a Join_Card each, and the organiser goes there at
   * once. Calling another Meet withdraws the cards of the one before.
   */
  meet(p: SimPlayer, spot: SpotRef, people: readonly string[]): void {
    if (!this.sim.canReach(p, spot)) return this.toast(p.id, "You can't hold a Meet there.", "door");
    const guests = [...new Set(people)].filter((id) => id !== p.id).slice(0, CONFIG.meetMaxPeople);
    for (const c of [...this.cards.values()]) if (c.kind === "meet" && c.fromId === p.id) this.drop(c);
    const group = this.newGroup();
    const cast: string[] = [];
    const missed: string[] = [];
    let sent = 0;
    for (const id of guests) {
      const to = this.sim.players.get(id);
      if (!to && this.sim.castSpot(id)) cast.push(id);
      else if (this.send({ kind: "meet", fromId: p.id, toId: id, group, spot, until: this.sim.time + CONFIG.inviteTtlMs / 1000 })) sent++;
      else missed.push(to?.name ?? "someone who left");
    }
    if (missed.length) this.toast(p.id, `Couldn't reach ${missed.join(", ")} right now.`);
    if (sent + cast.length === 0) return;
    this.sim.placeAtSpot(p, spot);
    this.toast(p.id, `You called a Meet ${this.sim.spotName(p, spot)}: ${sent + cast.length} ${sent + cast.length === 1 ? "person" : "people"} asked.`, "flag");
    // In the Demo_Realm the cast come one after another, if GitHub would let them in.
    cast.forEach((id, k) =>
      this.sim.after(1.5 + k * 0.8, () => {
        const name = this.sim.people.get(id)?.name ?? "They";
        this.toast(p.id, this.sim.moveCast(id, spot) ? `${name} came to your Meet.` : `${name} can't enter there.`, "star");
      }),
    );
  }

  /** The Demo_Realm only: a cast member calls a Meet and asks this Player to come. */
  castMeet(p: SimPlayer, castId: string, spot: SpotRef): void {
    if (!this.sim.world.isDemo || !this.sim.moveCast(castId, spot)) return;
    const sent = this.send({ kind: "meet", fromId: castId, toId: p.id, group: this.newGroup(), spot, until: this.sim.time + CONFIG.inviteTtlMs / 1000 });
    if (!sent) this.toast(p.id, "You're in a Sealed Chamber, so no cards reach you. Leave it in Settings to try this.");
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
      case "join": {
        if (!from) return;
        if (!accept) return this.toast(from.id, `${p.name} can't have company right now.`);
        const me = this.sim.entitiesOf(p.areaId).get(p.id);
        if (!me) return;
        // `placeNear` asks `canEnter` now, and tells the asker why when the answer is no.
        if (this.sim.placeNear(from, p.areaId, me.x, me.y)) {
          this.toast(from.id, `${p.name} says: come on over!`, "star");
          this.toast(p.id, `${from.name} joined you.`, "star");
        } else this.toast(p.id, `${from.name} can't enter the place you're in.`, "door");
        return;
      }
      case "meet":
        if (!c.spot) return;
        if (!accept) {
          if (from) this.toast(from.id, `${p.name} can't come to your Meet right now.`);
          return;
        }
        // The Spot's Area must let them in now; a Meet never grants access (Requirement 41.5).
        if (this.sim.canReach(p, c.spot)) {
          this.sim.placeAtSpot(p, c.spot);
          if (from) this.toast(from.id, `${p.name} came to your Meet.`, "star");
        } else {
          this.toast(p.id, "You can't go there: you don't have access.", "door");
          if (from) this.toast(from.id, `${p.name} can't enter there.`, "door");
        }
        return;
      case "call": {
        if (!from) return;
        if (!accept) return this.toast(from.id, `${p.name} can't talk right now.`);
        if (!this.sim.startCall(from, p)) return this.toast(p.id, `${from.name} isn't close enough any more.`);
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
      if (c.kind === "join" || c.kind === "call") this.toast(c.fromId, `${this.sim.players.get(c.toId)?.name ?? "They"} didn't answer.`);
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
      const from = c.toId === p.id ? this.sender(c.fromId) : null;
      if (from) this.sim.notify(p.id, { kind: "card", card: this.view(c, from, p) });
    }
  }
}
