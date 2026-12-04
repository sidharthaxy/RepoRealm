import { describe, expect, it } from "vitest";
import { creatureLink } from "../src/game/links.ts";
import type { Entity } from "../src/world/model.ts";

const at = { id: "x", x: 1, y: 1 };
const e = (over: Record<string, unknown>) => ({ ...at, ...over }) as unknown as Entity;
const pull = (pr: number, url = `https://github.com/neura/web/pull/${pr}`) => ({ repo: "neura/web", pr, title: `PR ${pr}`, url });

describe("creatures that open GitHub when clicked", () => {
  it("a Gremlin opens its issue", () => {
    expect(creatureLink(e({ kind: "gremlin", repo: "neura/web", number: 4, url: "https://github.com/neura/web/issues/4" }))).toEqual({ kind: "url", url: "https://github.com/neura/web/issues/4" });
    expect(creatureLink(e({ kind: "gremlin", repo: "neura/web", number: 4 }))).toEqual({ kind: "url", url: "https://github.com/neura/web/issues/4" });
  });

  it("the Merge Lich opens its pull request", () => {
    expect(creatureLink(e({ kind: "lich", repo: "neura/web", pr: 9 }))).toEqual({ kind: "url", url: "https://github.com/neura/web/pull/9" });
  });

  it("a Horseman or Mummy opens its pull request, or a list when it stands for several", () => {
    expect(creatureLink(e({ kind: "horseman", repo: "neura/web", pulls: [pull(2)] }))).toEqual({ kind: "url", url: "https://github.com/neura/web/pull/2" });
    expect(creatureLink(e({ kind: "mummy", repo: "neura/web", pulls: [pull(3)] }))).toEqual({ kind: "url", url: "https://github.com/neura/web/pull/3" });
    expect(creatureLink(e({ kind: "horseman", repo: "neura/web", pulls: [pull(2), pull(5)] }))).toEqual({ kind: "list" });
  });

  it("the Banshee opens the repository's Actions", () => {
    expect(creatureLink(e({ kind: "banshee", repo: "neura/web", pulls: [] }))).toEqual({ kind: "url", url: "https://github.com/neura/web/actions" });
  });

  it("opens only github.com addresses, and nothing for people or things", () => {
    expect(creatureLink(e({ kind: "gremlin", repo: "web", number: 4, url: "javascript:alert(1)" }))).toBeNull();
    expect(creatureLink(e({ kind: "lich", repo: "web", pr: 9, url: "https://evil.example/pull/9" }))).toBeNull();
    expect(creatureLink(e({ kind: "gremlin", repo: "neura/web", number: 4, url: "https://evil.example/x" }))).toEqual({ kind: "url", url: "https://github.com/neura/web/issues/4" });
    expect(creatureLink(e({ kind: "player", name: "Ada" }))).toBeNull();
    expect(creatureLink(e({ kind: "chest", opened: false }))).toBeNull();
  });
});
