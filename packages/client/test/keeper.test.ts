import type { JoinCard, KeeperView } from "@reporealm/shared";
import { describe, expect, it } from "vitest";
import { cardWords } from "../src/ui/joinCards.ts";
import { keeperWords } from "../src/ui/keeperModel.ts";

const keeper = { id: "k", name: "Kay", cls: "ghost-hunter" as const, appearance: { cls: "ghost-hunter" as const, seed: "k" } };
const view = (over: Partial<KeeperView> = {}): KeeperView => ({ place: "altar", label: "altar", locked: false, keeper, mine: false, canAsk: true, canSet: false, ...over });

describe("the Keeper panel", () => {
  it("offers to ask, for access when the Crypt is locked", () => {
    expect(keeperWords(view()).ask).toBe("Ask the Keeper");
    expect(keeperWords(view({ locked: true }))).toEqual({ ask: "Ask the Keeper for GitHub access", note: "They'll get a card. Access itself is given on GitHub." });
  });
  it("says why not", () => {
    expect(keeperWords(view({ canAsk: false })).note).toBe("Kay can't be reached right now.");
    expect(keeperWords(view({ mine: true, canAsk: false })).note).toContain("You keep this Crypt");
    expect(keeperWords(view({ keeper: null })).note).toBe("Nobody keeps this Crypt yet.");
    expect(keeperWords(view({ keeper: null, locked: true })).note).toContain("Realm admin");
  });
});

describe("a Keeper's card", () => {
  const card = (about?: JoinCard["about"]): JoinCard => ({ id: "1", kind: "join", fromId: "a", fromName: "Ada", cls: "bard", appearance: { cls: "bard", seed: "a" }, place: "in the Tavern", ...(about ? { about } : {}) });
  it("says what it is about", () => {
    expect(cardWords(card({ repo: "altar", access: true }))).toMatchObject({ title: "Asks for GitHub access", text: "Ada asks you, the Keeper of altar, about GitHub access. May they join you in the Tavern?" });
    expect(cardWords(card({ repo: "altar", access: false })).title).toBe("Asks the Keeper");
    expect(cardWords(card()).title).toBe("Request to join you");
  });
});
