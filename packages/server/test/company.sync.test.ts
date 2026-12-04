import { describe, expect, it } from "vitest";
import { freeSlug } from "../src/github/sync.ts";

/** Task 4.7: a GitHub team never takes over a Guild made in RepoRealm (Requirement 51.5). */
describe("freeSlug", () => {
  it("keeps a free slug and numbers a taken one", () => {
    expect(freeSlug("web", () => false)).toBe("web");
    expect(freeSlug("web", (s) => s === "web")).toBe("web-2");
    expect(freeSlug("web", (s) => ["web", "web-2"].includes(s))).toBe("web-3");
    expect(freeSlug("x".repeat(60), (s) => s.length === 60).length).toBeLessThanOrEqual(60);
  });
});
