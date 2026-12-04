import { describe, expect, it } from "vitest";
import type { JoinCard } from "@reporealm/shared";
import { personAction, personPrompt } from "../src/game/talk.ts";
import { cardWords } from "../src/ui/joinCards.ts";

/** Requirement 65: E next to a teammate asks for a private call when you can call. */

describe("E next to someone", () => {
  const can = { allowed: true, inCall: false };
  it("asks a signed-in Player for a private call", () => {
    expect(personAction({ kind: "player" }, can)).toBe("call");
    expect(personPrompt("Theo Park", "call")).toBe("Call Theo Park privately");
  });

  it("opens the card while in a call, without voice, or next to a demo teammate", () => {
    expect(personAction({ kind: "player" }, { allowed: true, inCall: true })).toBe("card");
    expect(personAction({ kind: "player" }, { allowed: false, inCall: false })).toBe("card");
    expect(personAction({ kind: "npc", guild: "frontend" }, can)).toBe("card");
    expect(personPrompt("Theo Park", "card")).toBe("See Theo Park's card");
  });

  it("still talks to the Tavern's residents", () => {
    expect(personAction({ kind: "npc", guild: "resident" }, can)).toBe("talk");
  });
});

describe("the call request card", () => {
  it("says it is private and answers Talk or Not now", () => {
    const w = cardWords({ id: "c1", kind: "call", fromId: "a", fromName: "Mira", cls: "ghost-hunter", appearance: { preset: "hero", cls: "ghost-hunter", seed: "a" }, place: "right here" } as JoinCard);
    expect(w.title).toBe("Private call");
    expect(w.text).toMatch(/only the two of you/i);
    expect([w.yes, w.no]).toEqual(["Talk", "Not now"]);
  });
});
