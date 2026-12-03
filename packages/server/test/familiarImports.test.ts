import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Architecture rule 8: the Familiar and MCP modules never import the Ghost, Gremlin, Merge_Lich,
 * Spike_Trap, or creature reducers. Damage only comes from a real Test_Run.
 */
const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const tsIn = (dir: string) => readdirSync(join(ROOT, dir)).filter((f) => f.endsWith(".ts")).map((f) => join(dir, f));
const FILES = ["shared/src/sim/familiar.ts", "server/src/realms/familiars.ts", ...tsIn("server/src/mcp"), ...tsIn("mcp-server/src"), ...tsIn("cli/src/acp")];
const ENEMY_REDUCERS = /(^|\/)domain\/(ghosts|gremlins|lich|spikes|creatures)(\.ts)?$|^@reporealm\/shared\/domain/;

describe("rule 8: Familiar and MCP modules import no enemy reducer", () => {
  it.each(FILES)("%s", (file) => {
    const src = readFileSync(join(ROOT, file), "utf8");
    const specifiers = [...src.matchAll(/(?:import|export)[^"']*?from\s*["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/g)].map((m) => m[1] ?? m[2]!);
    for (const s of specifiers) expect(ENEMY_REDUCERS.test(s), `${file} imports ${s}`).toBe(false);
  });

  it("the pattern catches a reducer import", () => {
    expect(ENEMY_REDUCERS.test("../domain/ghosts.ts")).toBe(true);
    expect(ENEMY_REDUCERS.test("@reporealm/shared/domain/lich")).toBe(true);
    expect(ENEMY_REDUCERS.test("../domain/creatures.ts")).toBe(true);
    expect(ENEMY_REDUCERS.test("../domain/progress.ts")).toBe(false);
  });
});
