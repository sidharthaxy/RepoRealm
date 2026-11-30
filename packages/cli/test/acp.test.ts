import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { Readable, Writable } from "node:stream";
import * as acp from "@agentclientprotocol/sdk";
import { BridgeActionSchema } from "@reporealm/shared/schemas";
import { describe, expect, it } from "vitest";
import { AcpMapper, clip, tail, type AcpUpdate } from "../src/acp/mapping.ts";
import { promptFor } from "../src/acp/prompts.ts";

const ROOT = "/work/spellbook";
const session = JSON.parse(readFileSync(new URL("./fixtures/acp-session.json", import.meta.url), "utf8")) as { steps: { update?: AcpUpdate; permission?: { toolCall: AcpUpdate } }[] };
const updates = session.steps.flatMap((s) => (s.update ? [s.update] : s.permission ? [{ ...s.permission.toolCall, sessionUpdate: "tool_call" } as AcpUpdate] : [])).map((u) => JSON.parse(JSON.stringify(u).split("{{cwd}}").join(ROOT)) as AcpUpdate);

describe("ACP → Familiar mapping (the design's table)", () => {
  const m = new AcpMapper(ROOT);
  let t = 0;
  const out = updates.map((u) => m.map(u, (t += 1000))).filter((a) => a !== null);

  it("maps plan, read, edit, execute, completion, and speech", () => {
    expect(out.map((a) => a.kind)).toEqual(["plan", "speak", "study", "success", "study", "success", "attack", "success", "cast", "cast", "success", "speak"]);
    expect(out[0]).toEqual({ kind: "plan", title: "Find why brew › steeps for three minutes fails", status: "in_progress" });
    expect(out.find((a) => a.kind === "attack")).toMatchObject({ path: "src/lib/brew.ts", title: "Edit src/lib/brew.ts" });
  });

  it("sends only kind, a repository-relative path, a title of at most 80 characters, and status", () => {
    for (const a of out) {
      expect(Object.keys(a).every((k) => ["kind", "path", "title", "status"].includes(k))).toBe(true);
      expect(a.title.length).toBeLessThanOrEqual(80);
      expect(BridgeActionSchema.safeParse(a).success).toBe(true);
      if (a.path) expect(a.path.startsWith("/")).toBe(false);
    }
    // File contents and command output in the session never reach an action.
    expect(JSON.stringify(out)).not.toMatch(/SECRET|do-not-leak/);
  });

  it("drops paths outside the repository", () => {
    const x = new AcpMapper(ROOT).map({ sessionUpdate: "tool_call", toolCallId: "a", title: "Read /etc/passwd", kind: "read", status: "pending", locations: [{ path: "/etc/passwd" }] }, 0);
    expect(x?.path).toBeUndefined();
  });

  it("speaks at most every 2 s, with the last 80 characters", () => {
    const x = new AcpMapper(ROOT);
    const say = (text: string, at: number) => x.map({ sessionUpdate: "agent_message_chunk", content: { type: "text", text } }, at);
    expect(say("Hello", 0)?.kind).toBe("speak");
    expect(say(" more", 500)).toBeNull();
    const later = say(" " + "word ".repeat(40), 2500)!;
    expect(later.title.length).toBeLessThanOrEqual(80);
    expect(later.title.startsWith("…")).toBe(true);
    expect(clip("a\nb   c")).toBe("a b c");
    expect(tail("short")).toBe("short");
  });

  it("other tool kinds channel, and a multi-line title keeps only its first line", () => {
    const x = new AcpMapper(ROOT).map({ sessionUpdate: "tool_call", toolCallId: "z", title: "Think hard\nsecret second line", kind: "think", status: "pending" }, 0);
    expect(x).toEqual({ kind: "channel", title: "Think hard", status: "pending" });
  });
});

describe("summon prompts", () => {
  it("name the enemy, the proof, and the MCP tools", () => {
    const g = promptFor({ kind: "ghost", repo: "o/web", testId: "src/a.test.ts > brew > steeps", testFile: "src/a.test.ts", message: "expected 120 to be 180", room: "src" });
    expect(g).toContain("brew > steeps");
    expect(g).toContain("pnpm rr test --changed src/a.test.ts");
    const i = promptFor({ kind: "gremlin", repo: "o/web", number: 12, title: "Lantern flickers", labels: ["bug"], room: "src/components" });
    expect(i).toContain("#12");
    const l = promptFor({ kind: "lich", repo: "o/web", pr: 42, title: "Midnight", failing: ["a > 1", "b > 2"] });
    expect(l).toContain("2 failing tests");
    for (const p of [g, i, l]) expect(p.trim().endsWith("Use the reporealm MCP tools to report progress.")).toBe(true);
  });
});

describe("the fake ACP agent", () => {
  async function runTurn(allow: boolean) {
    const tsx = createRequire(import.meta.url).resolve("tsx/cli");
    const child = spawn(process.execPath, [tsx, new URL("../src/acp/fake-agent.ts", import.meta.url).pathname], { stdio: ["pipe", "pipe", "inherit"], env: { ...process.env, FAKE_AGENT_SPEED: "20" } });
    const stream = acp.ndJsonStream(Writable.toWeb(child.stdin!), Readable.toWeb(child.stdout!) as ReadableStream<Uint8Array>);
    const seen: string[] = [];
    let asked = 0;
    const stop = await acp
      .client({ name: "test" })
      .onRequest(acp.methods.client.session.requestPermission, (c) => {
        asked++;
        return { outcome: { outcome: "selected", optionId: c.params.options.find((o) => o.kind === (allow ? "allow_once" : "reject_once"))!.optionId } };
      })
      .connectWith(stream, async (ctx) => {
        await ctx.request(acp.methods.agent.initialize, { protocolVersion: acp.PROTOCOL_VERSION, clientCapabilities: {} });
        return ctx.buildSession(ROOT).withSession(async (s) => {
          s.prompt("fix it");
          for (;;) {
            const m = await s.nextUpdate();
            if (m.kind === "stop") return m.response.stopReason;
            const u = m.notification.update as unknown as AcpUpdate;
            seen.push(`${u.sessionUpdate}:${u.status ?? ""}`);
          }
        });
      });
    child.kill();
    return { stop, seen, asked };
  }

  it("replays the session and finishes the tool when allowed", async () => {
    const r = await runTurn(true);
    expect(r.stop).toBe("end_turn");
    expect(r.asked).toBe(1);
    expect(r.seen).toContain("tool_call_update:completed");
    expect(r.seen.at(-1)).toBe("agent_message_chunk:");
  }, 20_000);

  it("fails the tool and ends the turn when denied", async () => {
    const r = await runTurn(false);
    expect(r.stop).toBe("end_turn");
    expect(r.seen.at(-1)).toBe("tool_call_update:failed");
  }, 20_000);
});
