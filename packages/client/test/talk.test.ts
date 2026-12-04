import { describe, expect, it } from "vitest";
import { personAction, personPrompt } from "../src/game/talk.ts";

/** Requirement 63: E next to a teammate starts voice when there is voice to start. */

describe("E next to someone", () => {
  const on = { allowed: true, off: true };
  it("starts voice next to a signed-in Player who isn't in voice yet", () => {
    expect(personAction({ kind: "player" }, on)).toBe("voice");
    expect(personPrompt("Theo Park", "voice")).toBe("Talk to Theo Park (voice)");
  });

  it("opens the card when already in voice, without voice, or next to a demo teammate", () => {
    expect(personAction({ kind: "player" }, { allowed: true, off: false })).toBe("card");
    expect(personAction({ kind: "player" }, { allowed: false, off: true })).toBe("card");
    expect(personAction({ kind: "npc", guild: "frontend" }, on)).toBe("card");
    expect(personPrompt("Theo Park", "card")).toBe("See Theo Park's card");
  });

  it("still talks to the Tavern's residents", () => {
    expect(personAction({ kind: "npc", guild: "resident" }, on)).toBe("talk");
    expect(personPrompt("Old Moss", "talk")).toBe("Talk to Old Moss");
  });
});
