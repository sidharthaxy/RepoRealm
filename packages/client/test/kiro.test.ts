import { describe, expect, it } from "vitest";
import { kiroMcpConfig } from "../src/ui/kiro.ts";

/** Requirement 64.3: what Kiro CLI needs, and nothing else. */
describe("the Kiro config", () => {
  it("points Kiro at the Server's /mcp with the key as a Bearer header", () => {
    const c = JSON.parse(kiroMcpConfig("https://api.example/", "rrt_abc")) as { mcpServers: { reporealm: { url: string; headers: Record<string, string>; command?: string } } };
    expect(c.mcpServers.reporealm.url).toBe("https://api.example/mcp");
    expect(c.mcpServers.reporealm.headers).toEqual({ Authorization: "Bearer rrt_abc" });
    // Nothing to run on the computer.
    expect(c.mcpServers.reporealm.command).toBeUndefined();
  });
});
