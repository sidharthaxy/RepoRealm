import type { MapPlace } from "@reporealm/shared";
import { describe, expect, it } from "vitest";
import { icon } from "../src/forge/ui.ts";
import { chipsOf, chooseAction, healthOf, nextCell, placeLabel, tabKey } from "../src/ui/mapModel.ts";

/** Task 1.3: the Realm_Map's clicks, keys, and labels (Requirements 37.1, 37.5–37.7). */

const counts = (over: Partial<MapPlace["counts"]> = {}): MapPlace["counts"] => ({ ghosts: 0, gremlins: 0, liches: 0, spikes: 0, forest: 0, horsemen: 0, mummies: 0, banshee: 0, here: 0, ...over });
const place = (over: Partial<MapPlace> = {}): MapPlace => ({ ref: { kind: "crypt", id: "web" }, label: "web", group: "crypt", order: 0, counts: counts(), enter: { ok: true }, ...over });
const HALL = { kind: "hall", id: "frontend" } as const;

describe("choosing a place", () => {
  it("sends the existing travel action", () => {
    expect(chooseAction(place(), HALL)).toEqual({ type: "travel", to: { kind: "crypt", id: "web" } });
  });

  it("visits another Guild's Foyer as a visitor, and knocks where it must", () => {
    const g = place({ group: "guild", ref: { kind: "hall", id: "ops" } });
    expect(chooseAction(g, HALL)).toEqual({ type: "travel", to: { kind: "hall", id: "ops" }, visitor: true });
    expect(chooseAction({ ...g, enter: { ok: false, reason: "Knock to enter", knock: true } }, HALL)).toEqual({ type: "travel", to: { kind: "hall", id: "ops" }, visitor: true });
  });

  it("does nothing for a locked place or the place the Player is in", () => {
    expect(chooseAction(place({ enter: { ok: false, reason: "GitHub doesn't give you access." } }), HALL)).toBeNull();
    expect(chooseAction(place(), { kind: "crypt", id: "web" })).toBeNull();
  });
});

describe("what a place shows", () => {
  it("shows counts above zero, with words", () => {
    expect(chipsOf(counts({ ghosts: 1, spikes: 2, here: 3 })).map((c) => c.label)).toEqual(["1 Ghost", "2 spike traps", "3 people here"]);
    expect(chipsOf(counts())).toEqual([]);
  });

  it("knows a haunted Crypt from a clean one, and says nothing about a locked one", () => {
    expect(healthOf(place())).toBe("clean");
    expect(healthOf(place({ counts: counts({ gremlins: 1 }) }))).toBe("haunted");
    expect(healthOf(place({ enter: { ok: false, reason: "no" } }))).toBe("none");
    expect(healthOf(place({ group: "tavern" }))).toBe("none");
  });

  it("labels places for screen readers", () => {
    expect(placeLabel(place({ counts: counts({ ghosts: 2 }) }), HALL)).toBe("web, Travel here, 2 Ghosts");
    expect(placeLabel(place(), { kind: "crypt", id: "web" })).toBe("web, You are here");
    expect(placeLabel(place({ enter: { ok: false, reason: "Knock to enter", knock: true } }), HALL)).toBe("web, Knock to enter");
  });
});

describe("the Tab key", () => {
  const key = (over = {}) => ({ key: "Tab", shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, ...over });
  it("opens the map, and closes it when it is open", () => {
    expect(tabKey(key(), false, null)).toBe("open");
    expect(tabKey(key(), false, "emotes")).toBe("open");
    expect(tabKey(key(), false, "map")).toBe("close");
  });
  it("leaves Tab alone while typing, in other dialogs, and with a modifier", () => {
    expect(tabKey(key(), true, null)).toBeNull();
    expect(tabKey(key(), false, "settings")).toBeNull();
    for (const m of ["shiftKey", "ctrlKey", "metaKey", "altKey"]) expect(tabKey(key({ [m]: true }), false, "map")).toBeNull();
    expect(tabKey(key({ key: "m" }), false, null)).toBeNull();
  });
});

describe("arrow keys", () => {
  const cells = [
    { key: "tavern", col: 0, row: 1 },
    { key: "api", col: 1, row: 0 },
    { key: "web", col: 2, row: 0 },
    { key: "hall", col: 1, row: 1 },
  ];
  it("move to the nearest place in that direction", () => {
    expect(nextCell(cells, "hall", "ArrowUp")?.key).toBe("api");
    expect(nextCell(cells, "hall", "ArrowLeft")?.key).toBe("tavern");
    expect(nextCell(cells, "api", "ArrowRight")?.key).toBe("web");
    expect(nextCell(cells, "tavern", "ArrowLeft")).toBeNull();
    expect(nextCell(cells, null, "ArrowDown")?.key).toBe("tavern");
    expect(nextCell([], null, "ArrowDown")).toBeNull();
  });
});

it("the map icon is drawn by the Sprite Forge, the same every time", () => {
  expect(icon("map").data.some((c) => c >>> 24 > 0)).toBe(true);
  expect(icon("map").data).toEqual(icon("map").data);
});
