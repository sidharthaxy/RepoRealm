import type { Digest } from "@reporealm/shared";
import { describe, expect, it } from "vitest";
import { crierLines } from "../src/ui/crierModel.ts";

const none: Digest = { ghostsRisen: 0, ghostsBanished: 0, gremlinsOpened: 0, gremlinsClosed: 0, lichesSummoned: 0, lichesDefeated: 0, horsemen: 0, mummies: 0, banshees: 0 };
const lines = (over: Partial<Digest>) => crierLines({ ...none, ...over }).map((l) => l.text);

describe("the Town Crier's lines", () => {
  it("say only what happened", () => {
    expect(lines({})).toEqual([]);
    expect(lines({ ghostsRisen: 3, ghostsBanished: 1 })).toEqual(["3 Ghosts rose, 1 banished."]);
    expect(lines({ ghostsBanished: 1 })).toEqual(["1 Ghost banished."]);
    expect(lines({ gremlinsOpened: 1, gremlinsClosed: 2 })).toEqual(["1 Gremlin came in, 2 sent off."]);
    expect(lines({ lichesDefeated: 2 })).toEqual(["2 Merge Liches defeated."]);
  });
  it("name the creatures here now", () => {
    expect(lines({ horsemen: 2, banshees: 1 })).toEqual(["Here now: 2 Headless Horsemen, 1 Banshee."]);
  });
});
