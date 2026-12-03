import { existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { pickTrack, type DirectorState } from "../src/audio/director.ts";
import { approach, channelGain, CROSSFADE_S, DUCK_LEVEL, duckTarget, hearthGain, HEARTH_RADIUS, loopGain, stepDuck, stingerSeconds } from "../src/audio/mix.ts";
import { DEFAULT_AUDIO, parseAudioPrefs } from "../src/audio/prefs.ts";
import { LOOP_TRACKS, parseManifest, STINGERS } from "../src/audio/tracks.ts";

/** Task 33.1–33.2: track choice, volume math, and stored audio settings (Requirement 28). */

const world = (p: Partial<DirectorState> = {}): DirectorState => ({ screen: "world", areaId: "a", areaKind: "hall", liches: 0, redMain: false, hunt: false, replaying: false, ...p });

describe("pickTrack", () => {
  it("plays the title track before entering a world", () => {
    expect(pickTrack(world({ screen: "title" }))).toBe("title");
    expect(pickTrack(world({ screen: "device" }))).toBe("title");
    expect(pickTrack(world({ areaId: "" }))).toBe("title");
  });

  it("plays a loop per Area kind, and nothing for an unknown kind", () => {
    expect(pickTrack(world({ areaKind: "tavern" }))).toBe("tavern");
    expect(pickTrack(world({ areaKind: "hall" }))).toBe("guild-hall");
    expect(pickTrack(world({ areaKind: "crypt" }))).toBe("crypt");
    expect(pickTrack(world({ areaKind: "forest" }))).toBe("forest");
    expect(pickTrack(world({ areaKind: "warroom" }))).toBe("war-room");
    expect(pickTrack(world({ areaKind: "observatory" }))).toBeNull();
    expect(pickTrack(world({ areaKind: "toString" }))).toBeNull();
  });

  it("fights the Lich only in a Crypt, and hunts only in the Forest", () => {
    expect(pickTrack(world({ areaKind: "crypt", liches: 1 }))).toBe("lich-fight");
    expect(pickTrack(world({ areaKind: "crypt", redMain: true }))).toBe("lich-fight");
    expect(pickTrack(world({ areaKind: "hall", redMain: true }))).toBe("guild-hall");
    expect(pickTrack(world({ areaKind: "hall", liches: 2 }))).toBe("guild-hall");
    expect(pickTrack(world({ areaKind: "forest", hunt: true }))).toBe("blood-moon");
    expect(pickTrack(world({ areaKind: "tavern", hunt: true }))).toBe("tavern");
  });

  it("plays the history track while replaying, over the Lich", () => {
    expect(pickTrack(world({ areaKind: "crypt", liches: 1, replaying: true }))).toBe("history");
    expect(pickTrack(world({ screen: "title", replaying: true }))).toBe("title");
  });
});

describe("volume math", () => {
  it("crossfades linearly over 1.5 s", () => {
    let up = 0;
    let down = 1;
    for (let k = 0; k < 15; k++) {
      up = approach(up, 1, 0.1, CROSSFADE_S);
      down = approach(down, 0, 0.1, CROSSFADE_S);
    }
    expect(up).toBeCloseTo(1, 6);
    expect(down).toBeCloseTo(0, 6);
    expect(approach(0, 1, 0.75, CROSSFADE_S)).toBeCloseTo(0.5, 6);
    expect(approach(0.9, 1, 10, CROSSFADE_S)).toBe(1);
  });

  it("ducks the loop by 60 % while a stinger plays, then recovers", () => {
    expect(DUCK_LEVEL).toBeCloseTo(0.4);
    expect(duckTarget(10, 12)).toBe(DUCK_LEVEL);
    expect(duckTarget(12, 12)).toBe(1);
    let duck = 1;
    for (let k = 0; k < 20; k++) duck = stepDuck(duck, duckTarget(k * 0.05, 3), 0.05);
    expect(duck).toBeCloseTo(DUCK_LEVEL, 6);
    for (let k = 0; k < 40; k++) duck = stepDuck(duck, duckTarget(4 + k * 0.05, 3), 0.05);
    expect(duck).toBe(1);
    expect(loopGain(0.5, false, 1, DUCK_LEVEL)).toBeCloseTo(0.2);
  });

  it("mute silences everything; volumes stay within 0..1", () => {
    expect(channelGain(0.8, true)).toBe(0);
    expect(loopGain(1, true, 1, 1)).toBe(0);
    expect(channelGain(1.7, false)).toBe(1);
    expect(channelGain(-1, false)).toBe(0);
    expect(channelGain(Number.NaN, false)).toBe(0);
    expect(loopGain(0.6, false, 0.5, 1)).toBeCloseTo(0.3);
  });

  it("uses at most 4 s of a stinger", () => {
    expect(stingerSeconds(2.5)).toBe(2.5);
    expect(stingerSeconds(60)).toBe(4);
    expect(stingerSeconds(0)).toBe(4);
  });

  it("hearth crackle fades with distance and is silent when no fire is lit", () => {
    expect(hearthGain(0)).toBe(1);
    expect(hearthGain(HEARTH_RADIUS)).toBe(0);
    expect(hearthGain(Infinity)).toBe(0);
    expect(hearthGain(2)).toBeGreaterThan(hearthGain(4));
  });
});

describe("audio settings and files", () => {
  it("reads stored settings and falls back to the defaults", () => {
    expect(DEFAULT_AUDIO).toEqual({ musicVolume: 0.6, effectsVolume: 0.8, muted: false });
    expect(parseAudioPrefs(null)).toEqual(DEFAULT_AUDIO);
    expect(parseAudioPrefs("not json")).toEqual(DEFAULT_AUDIO);
    expect(parseAudioPrefs(JSON.stringify({ musicVolume: 0.2, effectsVolume: 1, muted: true, names: false }))).toEqual({ musicVolume: 0.2, effectsVolume: 1, muted: true });
    expect(parseAudioPrefs(JSON.stringify({ musicVolume: 3, effectsVolume: "x", muted: "yes" }))).toEqual(DEFAULT_AUDIO);
  });

  it("knows the 13 track files and ignores unknown names in the manifest", () => {
    expect(LOOP_TRACKS.length + STINGERS.length).toBe(13);
    expect(parseManifest({ tracks: ["tavern", "../secret", 4, "stinger-banish"] })).toEqual(["tavern", "stinger-banish"]);
    expect(parseManifest(null)).toEqual([]);
    expect(parseManifest({ tracks: "tavern" })).toEqual([]);
  });

  it("ships every track, with the stingers cut short", () => {
    const dir = fileURLToPath(new URL("../../../assets/audio/music/", import.meta.url));
    for (const name of [...LOOP_TRACKS, ...STINGERS]) expect(existsSync(join(dir, `${name}.mp3`)), name).toBe(true);
    // 192 kbps × 5 s ≈ 120 KB; an untrimmed stinger is about 1.5 MB.
    for (const name of STINGERS) expect(statSync(join(dir, `${name}.mp3`)).size, name).toBeLessThan(200_000);
  });
});
