/**
 * A stand-in for `kiro-cli acp` that replays a recorded session over ACP (stdio), for tests
 * and for rehearsing Familiar animations without a live Kiro session (architecture rule 13).
 *
 *   tsx packages/cli/src/acp/fake-agent.ts [session.json]
 *
 * `FAKE_AGENT_MODES=a,b` offers those custom agents as session modes, as Kiro CLI V3 does
 * (`!b` offers it but refuses the switch).
 *
 * Each `prompt` replays the session's steps. A `permission` step asks the client; a denial
 * fails that tool call and ends the turn, as a real agent would.
 */
import { readFileSync } from "node:fs";
import { Readable, Writable } from "node:stream";
import * as acp from "@agentclientprotocol/sdk";

interface Step {
  delayMs?: number;
  update?: Record<string, unknown>;
  permission?: { toolCall: Record<string, unknown>; options: { optionId: string; name: string; kind: string }[] };
}

const file = process.argv[2] ?? new URL("../../test/fixtures/acp-session.json", import.meta.url).pathname;
const steps = (JSON.parse(readFileSync(file, "utf8")) as { steps: Step[] }).steps;
const speed = Number(process.env.FAKE_AGENT_SPEED ?? "1");
const offered = (process.env.FAKE_AGENT_MODES ?? "").split(",").filter(Boolean);
const modes = ["default", ...offered.map((m) => m.replace("!", ""))];
const sessions = new Map<string, { cwd: string; abort: AbortController | null }>();
const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms / speed);
    signal.addEventListener("abort", () => (clearTimeout(t), reject(new Error("cancelled"))), { once: true });
  });

const fill = <T>(v: T, cwd: string): T => JSON.parse(JSON.stringify(v).split("{{cwd}}").join(cwd)) as T;

const input = Writable.toWeb(process.stdout);
const output = Readable.toWeb(process.stdin) as ReadableStream<Uint8Array>;

acp
  .agent({ name: "reporealm-fake-agent" })
  .onRequest("initialize", () => ({ protocolVersion: acp.PROTOCOL_VERSION, agentCapabilities: { loadSession: false }, authMethods: [] }))
  .onRequest("authenticate", () => ({}))
  .onRequest("session/new", (ctx) => {
    const sessionId = `fake-${sessions.size + 1}`;
    sessions.set(sessionId, { cwd: ctx.params.cwd, abort: null });
    return { sessionId, ...(offered.length ? { modes: { currentModeId: "default", availableModes: modes.map((id) => ({ id, name: id })) } } : {}) };
  })
  .onRequest("session/set_mode", (ctx) => {
    if (!modes.includes(ctx.params.modeId) || offered.includes(`!${ctx.params.modeId}`)) throw acp.RequestError.invalidParams({}, "no such mode");
    return {};
  })
  .onRequest("session/prompt", async (ctx) => {
    const s = sessions.get(ctx.params.sessionId);
    if (!s) throw acp.RequestError.invalidParams({ sessionId: ctx.params.sessionId }, "unknown session");
    const abort = new AbortController();
    s.abort = abort;
    const notify = (update: Record<string, unknown>) => ctx.client.notify(acp.methods.client.session.update, { sessionId: ctx.params.sessionId, update: fill(update, s.cwd) as never });
    try {
      for (const step of steps) {
        await sleep(step.delayMs ?? 200, abort.signal);
        if (step.update) await notify(step.update);
        if (step.permission) {
          const toolCall = fill(step.permission.toolCall, s.cwd);
          await notify({ sessionUpdate: "tool_call", ...toolCall });
          const res = await ctx.client.request(acp.methods.client.session.requestPermission, { sessionId: ctx.params.sessionId, toolCall: toolCall as never, options: step.permission.options as never });
          const allowed = res.outcome.outcome === "selected" && step.permission.options.find((o) => o.optionId === (res.outcome as { optionId: string }).optionId)?.kind.startsWith("allow");
          if (!allowed) {
            await notify({ sessionUpdate: "tool_call_update", toolCallId: toolCall.toolCallId, status: "failed" });
            return { stopReason: "end_turn" as const };
          }
        }
      }
      return { stopReason: "end_turn" as const };
    } catch {
      return { stopReason: "cancelled" as const };
    } finally {
      s.abort = null;
    }
  })
  .onNotification("session/cancel", (ctx) => {
    sessions.get(ctx.params.sessionId)?.abort?.abort();
  })
  .connect(acp.ndJsonStream(input, output));
