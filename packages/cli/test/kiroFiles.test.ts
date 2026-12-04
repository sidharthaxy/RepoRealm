import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { agentFor } from "../src/acp/prompts.ts";

/** Tasks 2.5–2.8: the Kiro files are well-formed and keep their promises (Requirements 47–49). */

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const read = (p: string) => readFileSync(path.join(ROOT, p), "utf8");
/** The YAML between the first two `---` lines, and the text after. */
function front(p: string): { yaml: string; body: string } {
  const m = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(read(p));
  expect(m, p).not.toBeNull();
  return { yaml: m![1]!, body: m![2]! };
}

describe("custom agents", () => {
  it("are named like their files, and the ones a summon asks for exist", () => {
    const files = readdirSync(path.join(ROOT, ".kiro/agents"));
    expect(files.sort()).toEqual(["ghost-hunter.md", "lich-raider.md", "realm-oracle.md"]);
    for (const f of files) {
      const { yaml, body } = front(`.kiro/agents/${f}`);
      expect(yaml).toMatch(new RegExp(`^name: ${f.slice(0, -3)}$`, "m"));
      expect(yaml).toMatch(/^description: .{20,}$/m);
      expect(body.trim().length).toBeGreaterThan(200);
      for (const m of yaml.matchAll(/file:\/\/(\S+)/g)) expect(existsSync(path.join(ROOT, m[1]!)), m[1]).toBe(true);
      expect(yaml).toContain("**/.env");
    }
    expect(agentFor({ kind: "ghost", repo: "r", testId: "t", testFile: "f", message: "", room: "" })).toBe("ghost-hunter");
  });

  it("the oracle can't write or run anything; the others write only to source and tests and never push", () => {
    const oracle = front(".kiro/agents/realm-oracle.md").yaml;
    expect(oracle).toMatch(/^tools: \["read", "@reporealm\/get_dungeon_state"\]$/m);
    for (const f of ["ghost-hunter", "lich-raider"]) {
      const { yaml } = front(`.kiro/agents/${f}.md`);
      expect(yaml).toMatch(/match: \["\*\*"\]\n\s+exclude: .*\n\s+effect: deny/);
      expect(yaml).toContain("git push*");
    }
  });
});

describe("hooks", () => {
  it("are version v1 with a trigger and a shell command each", () => {
    for (const f of readdirSync(path.join(ROOT, ".kiro/hooks"))) {
      const h = JSON.parse(read(`.kiro/hooks/${f}`)) as { version: string; hooks: { name: string; trigger: string; action: { type: string; command: string } }[] };
      expect(h.version).toBe("v1");
      for (const x of h.hooks) {
        expect(x.trigger).toMatch(/^[A-Z][A-Za-z]+$/);
        expect(x.action.type).toBe("command");
        expect(x.action.command).not.toMatch(/kiro-cli|git push/);
      }
    }
  });

  it("the domain guard speaks only for files in the domain folder and never blocks", () => {
    const guard = (input: string) => execFileSync(process.execPath, [path.join(ROOT, "scripts/kiro-guard-domain.mjs")], { input, encoding: "utf8" });
    const say = (p: string) => guard(JSON.stringify({ hook_event_name: "PreToolUse", tool_name: "fs_write", tool_input: { ops: [{ path: p }] } }));
    expect(say("/x/packages/shared/src/domain/ghosts.ts")).toContain("rule 8");
    expect(say("packages/shared/src/domain/ghosts.ts")).toContain("rule 8");
    expect(say("packages/shared/src/sim/realm.ts")).toBe("");
    expect(say("packages/shared/src/domainish/x.ts")).toBe("");
    for (const bad of ["", "not json", "null", "[]", '{"tool_input":null}']) expect(guard(bad)).toBe("");
  });
});

describe("the Power", () => {
  it("has a manifest, the Server's web MCP endpoint (nothing to run locally), and skills", () => {
    const p = JSON.parse(read("powers/reporealm/plugin.json")) as Record<string, unknown>;
    expect(p).toMatchObject({ name: "reporealm", version: "1.0.0" });
    for (const k of ["ghost", "failing test", "merge lich", "flaky"]) expect(p.keywords).toContain(k);
    const mcp = (f: string) => (JSON.parse(read(f)) as { mcpServers: Record<string, { command?: string; args?: string[]; url?: string; headers?: Record<string, string> }> }).mcpServers.reporealm!;
    // Web only (Requirement 64.3): the Power reaches POST /mcp; the workspace config runs this repository's own server.
    const [power, ws] = [mcp("powers/reporealm/mcp.json"), mcp(".kiro/settings/mcp.json")];
    expect(power.command).toBeUndefined();
    expect(power.url).toMatch(/\/mcp$/);
    expect(power.headers?.Authorization).toBe("Bearer ${RR_TOKEN}");
    expect(existsSync(path.join(ROOT, ws.args![0]!))).toBe(true);
    for (const s of ["hunt-ghosts", "fight-the-lich"]) expect(front(`powers/reporealm/skills/${s}/SKILL.md`).yaml).toMatch(new RegExp(`^name: ${s}$`, "m"));
  });
});

describe("steering", () => {
  it("is scoped as designed", () => {
    expect(front(".kiro/steering/forge-art.md").yaml).toBe('inclusion: fileMatch\nfileMatchPattern: "packages/client/src/forge/**"');
    expect(front(".kiro/steering/server-security.md").yaml).toBe('inclusion: fileMatch\nfileMatchPattern: "packages/server/**"');
    expect(front(".kiro/steering/demo-script.md").yaml).toBe("inclusion: manual");
  });
});
