import type { JoinCard } from "@reporealm/shared";
import { describe, expect, it } from "vitest";
import { addCard, cardKey, cardWords, removeCard } from "../src/ui/joinCards.ts";

/** Task 1.7: the Join_Card queue, words, and keys (Requirements 42.1–42.3). */

const card = (id: string, over: Partial<JoinCard> = {}): JoinCard => ({ id, kind: "invite", fromId: "ada", fromName: "Ada", cls: "oracle", appearance: { cls: "oracle", seed: "ada" }, place: "in the Tavern", ...over });

describe("the queue", () => {
  it("keeps cards in the order they came, each once", () => {
    let q: JoinCard[] = [];
    for (const id of ["a", "b", "c"]) q = addCard(q, card(id));
    expect(addCard(q, card("a", { place: "in a Crypt" })).map((c) => [c.id, c.place])).toEqual([["a", "in a Crypt"], ["b", "in the Tavern"], ["c", "in the Tavern"]]);
    expect(removeCard(q, "a").map((c) => c.id)).toEqual(["b", "c"]);
    expect(removeCard(q, "zzz")).toHaveLength(3);
  });
});

describe("the words", () => {
  it("say who, where, and what kind", () => {
    expect(cardWords(card("a"))).toEqual({ title: "Invite", text: "Ada invites you to join them in the Tavern.", yes: "Accept", no: "Not now" });
    expect(cardWords(card("a", { kind: "flare" })).text).toBe("Ada needs a hand in the Tavern.");
    expect(cardWords(card("a", { kind: "knock", place: "at the Web Foyer" }))).toMatchObject({ title: "Knock at your door", text: "Ada is at the Web Foyer and would like to come in." });
    expect(cardWords(card("a", { kind: "join" }))).toMatchObject({ title: "Request to join you", text: "Ada would like to join you in the Tavern." });
  });
});

describe("Y and N", () => {
  const q = [card("a"), card("b")];
  it("answer the first card", () => {
    expect(cardKey("y", q, false, false)).toEqual({ card: q[0], accept: true });
    expect(cardKey("n", q, false, false)).toEqual({ card: q[0], accept: false });
  });
  it("leave a permission prompt, shortcuts, and other keys alone", () => {
    expect(cardKey("y", q, true, false)).toBeNull();
    expect(cardKey("y", q, false, true)).toBeNull();
    expect(cardKey("e", q, false, false)).toBeNull();
    expect(cardKey("y", [], false, false)).toBeNull();
  });
});
