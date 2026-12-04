import { describe, expect, it } from "vitest";
import { diffPeers, isSpeaking, makesOffer, micErrorMessage, micLive, nodeGain, rmsOf, roomVoiceHint, SPEAKING_HOLD_MS, SPEAKING_RMS, voiceState } from "../src/voice/logic.ts";

/** Task 32.2: the Client's voice decisions (Requirement 25): offer roles, gains, muting, speaking. */

describe("offer/answer roles", () => {
  it("has exactly one side of every pair make the offer: the lower id", () => {
    expect(makesOffer("a", "b")).toBe(true);
    expect(makesOffer("b", "a")).toBe(false);
    for (const [x, y] of [["player-1", "player-2"], ["cl9", "cla"], ["Z", "a"]] as const) expect(makesOffer(x, y) !== makesOffer(y, x)).toBe(true);
    expect(makesOffer("same", "same")).toBe(false);
  });
});

describe("gain mapping", () => {
  it("plays the simulation's gain times the voice volume, clamped to [0, 1]", () => {
    expect(nodeGain(1)).toBe(1);
    expect(nodeGain(0.4)).toBeCloseTo(0.4);
    expect(nodeGain(0.5, 0.5)).toBeCloseTo(0.25);
    expect(nodeGain(1, 0)).toBe(0);
    expect(nodeGain(3)).toBe(1);
    expect(nodeGain(-1)).toBe(0);
    expect(nodeGain(Number.NaN)).toBe(0);
    expect(nodeGain(Infinity)).toBe(0);
  });
});

describe("muting", () => {
  it("sends audio only when neither muted nor sealed", () => {
    expect(micLive(false, false)).toBe(true);
    expect(micLive(true, false)).toBe(false);
    expect(micLive(false, true)).toBe(false);
    expect(micLive(true, true)).toBe(false);
  });

  it("tells the host on, muted, or off", () => {
    expect(voiceState(true, false)).toBe("on");
    expect(voiceState(true, true)).toBe("muted");
    expect(voiceState(false, true)).toBe("off");
  });
});

describe("peer diffs", () => {
  it("adds new peers, hangs up departed ones, and keeps the rest for volume changes", () => {
    const d = diffPeers(["a", "b"], [
      { id: "b", name: "B", gain: 0.5 },
      { id: "c", name: "C", gain: 1 },
    ]);
    expect(d.add.map((p) => p.id)).toEqual(["c"]);
    expect(d.remove).toEqual(["a"]);
    expect(d.keep).toEqual([{ id: "b", name: "B", gain: 0.5 }]);
    expect(diffPeers(["a"], [])).toEqual({ add: [], remove: ["a"], keep: [] });
  });
});

describe("speaking detection", () => {
  it("measures RMS around the byte midpoint", () => {
    expect(rmsOf(new Uint8Array(64).fill(128))).toBe(0);
    expect(rmsOf([])).toBe(0);
    const loud = Uint8Array.from({ length: 64 }, (_, k) => (k % 2 ? 255 : 1));
    expect(rmsOf(loud)).toBeGreaterThan(0.9);
  });

  it("speaks above the threshold and holds briefly after", () => {
    expect(isSpeaking(SPEAKING_RMS, 1000, -1e9)).toBe(true);
    expect(isSpeaking(SPEAKING_RMS / 2, 1000, -1e9)).toBe(false);
    expect(isSpeaking(0, 1000, 1000 - SPEAKING_HOLD_MS + 10)).toBe(true);
    expect(isSpeaking(0, 1000, 1000 - SPEAKING_HOLD_MS - 10)).toBe(false);
  });
});

describe("microphone errors", () => {
  it("explains a refused permission, a missing microphone, and an insecure page", () => {
    expect(micErrorMessage({ name: "NotAllowedError" })).toMatchObject({ status: "denied" });
    expect(micErrorMessage({ name: "NotFoundError" }).message).toMatch(/No microphone/);
    expect(micErrorMessage({ name: "Insecure" }).message).toMatch(/https/);
    expect(micErrorMessage(new Error("x"))).toMatchObject({ status: "error" });
    expect(micErrorMessage(null)).toMatchObject({ status: "error" });
  });
});

describe("the Room voice switch (Requirement 66)", () => {
  it("says Off closes voice both ways, and On hears and speaks, or names the private call", () => {
    expect(roomVoiceHint(false)).toMatch(/can't hear or be heard/);
    expect(roomVoiceHint(true)).toMatch(/you hear the people near you, and they hear you/);
    expect(roomVoiceHint(true, "Theo")).toMatch(/private call with Theo/);
  });
});
