import { describe, expect, it } from "vitest";
import type { JoinCard, Notify } from "../src/protocol.ts";
import { ClientActionSchema } from "../src/schemas.ts";
import { RealmSim } from "../src/sim/realm.ts";
import { DEMO_STEPS } from "../src/sim/script.ts";

/** Task 1.11: the Demo guide's v2 steps (the map, a join, a Meet), offline. */

function demo(): { s: RealmSim; step: (k: number, seconds?: number) => Notify[] } {
  const s = new RealmSim({});
  s.join({ id: "you", name: "Soul", guild: "frontend", isGuest: true });
  s.drain();
  return {
    s,
    step: (k, seconds = 4) => {
      s.act("you", { type: "demo", step: k });
      for (let n = 0; n < seconds * 10; n++) s.tick(0.1);
      return s.drain().flatMap((o) => (o.to === "player" && o.id === "you" ? [o.notify] : []));
    },
  };
}
const stepOf = (title: RegExp) => DEMO_STEPS.findIndex((x) => title.test(x.title));
const me = (s: RealmSim) => s.entitiesOf(s.players.get("you")!.areaId).get("you") as { x: number; y: number; seat?: { zone: string } };

describe("the Demo guide", () => {
  it("accepts every step and no more", () => {
    const ok = (step: number) => ClientActionSchema.safeParse({ type: "demo", step }).success;
    expect(DEMO_STEPS.every((_, k) => ok(k))).toBe(true);
    expect(ok(DEMO_STEPS.length)).toBe(false);
  });

  it("opens the Realm_Map", () => {
    expect(demo().step(stepOf(/Realm Map/), 0)).toContainEqual({ kind: "panel", panel: "map" });
  });

  it("asks to join a teammate, who says yes", () => {
    const { s, step } = demo();
    step(stepOf(/join a teammate/i));
    expect(s.players.get("you")!.areaId).toBe("tavern:demo");
  });

  it("sends a Meet's Join_Card; accepting seats you at the Table with the organiser", () => {
    const { s, step } = demo();
    const cards = step(stepOf(/Meet/)).flatMap((n): JoinCard[] => (n.kind === "card" && n.card ? [n.card] : []));
    expect(cards).toMatchObject([{ kind: "meet", fromId: "mira", fromName: "Mira Vex", place: "at Table 5 in the Tavern" }]);
    expect(s.players.get("you")!.areaId).toBe("hall:frontend");
    s.act("you", { type: "card:answer", cardId: cards[0]!.id, accept: true });
    expect(s.players.get("you")!.areaId).toBe("tavern:demo");
    expect(me(s).seat?.zone).toBe("table-5");
    expect((s.entitiesOf("tavern:demo").get("mira") as { seat?: { zone: string } }).seat?.zone).toBe("table-5");
    // Playing it again works: a fresh card, the same Table.
    expect(step(stepOf(/Meet/)).some((n) => n.kind === "card" && n.card)).toBe(true);
  });

  it("says why no card comes while the Guest is sealed", () => {
    const { s, step } = demo();
    s.act("you", { type: "settings", sealed: true });
    const notes = step(stepOf(/Meet/));
    expect(notes.some((n) => n.kind === "card" && n.card)).toBe(false);
    expect(notes.some((n) => n.kind === "toast" && /Sealed Chamber/.test(n.text))).toBe(true);
  });

  it("plays every step in order without an error", () => {
    const { step } = demo();
    DEMO_STEPS.forEach((_, k) => expect(() => step(k)).not.toThrow());
  });
});
