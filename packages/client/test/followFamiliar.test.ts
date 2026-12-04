import { describe, expect, it } from "vitest";
import { FOLLOW, followStep, startFollow } from "../src/game/followFamiliar.ts";

const at = (x: number, y: number) => ({ x, y });
const fam = (x: number, y: number, action = "walk") => ({ x, y, action });

describe("following your Familiar after a summon", () => {
  it("walks after Kiro while it walks, aiming again only when it has moved on", () => {
    const f = startFollow(0);
    expect(followStep(f, 0.1, at(0, 0), fam(5, 0))).toEqual({ kind: "walk", x: 5, y: 0 });
    expect(followStep(f, 0.2, at(0.5, 0), fam(5.3, 0))).toEqual({ kind: "wait" });
    expect(followStep(f, 0.3, at(1, 0), fam(6, 0))).toEqual({ kind: "walk", x: 6, y: 0 });
    expect(followStep(f, 0.3 + FOLLOW.reaimSeconds + 0.01, at(2, 0), fam(6.2, 0))).toEqual({ kind: "walk", x: 6.2, y: 0 });
  });

  it("stops once Kiro is at work and you stand beside it", () => {
    const f = startFollow(0);
    followStep(f, 0.1, at(0, 0), fam(5, 0));
    expect(followStep(f, 3, at(3, 0), fam(8, 0, "study")).kind).toBe("walk");
    expect(followStep(f, 4, at(7, 0), fam(8, 0, "study"))).toEqual({ kind: "end", why: "arrived" });
  });

  it("doesn't chase a Familiar that only trails behind you (the summon was refused)", () => {
    const f = startFollow(0);
    expect(followStep(f, 0.5, at(0, 0), fam(-3, 0, "follow"))).toEqual({ kind: "wait" });
    expect(followStep(f, FOLLOW.startWithin + 0.1, at(0, 0), fam(-3, 0, "follow"))).toEqual({ kind: "end", why: "refused" });
  });

  it("ends when the Familiar is gone, or after the time limit", () => {
    expect(followStep(startFollow(0), 1, at(0, 0), null)).toEqual({ kind: "end", why: "gone" });
    const f = startFollow(0);
    followStep(f, 0.1, at(0, 0), fam(5, 0));
    expect(followStep(f, FOLLOW.maxSeconds + 1, at(0, 0), fam(9, 0))).toEqual({ kind: "end", why: "timeout" });
  });
});
