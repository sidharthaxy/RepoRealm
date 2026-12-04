import { spawn, type ChildProcess } from "node:child_process";
import { createInterface } from "node:readline";
import { Readable, Writable } from "node:stream";
import { fileURLToPath } from "node:url";
import * as acp from "@agentclientprotocol/sdk";
import type { BridgeAction, BridgeToServerEvents, ServerToBridgeEvents, SummonTarget } from "@reporealm/shared";
import { io, type Socket } from "socket.io-client";
import { toRepoPath } from "../git.ts";
import { redactSecrets } from "../redact.ts";
import { AcpMapper, clip, commandOf, inferKind, scrub, type AcpUpdate } from "./mapping.ts";
import { agentFor, modeFor, promptFor } from "./prompts.ts";

/**
 * The Familiar_Bridge (`rr familiar`): runs a Kiro agent over ACP in this repository and
 * relays what it does to the Server, so the developer's Familiar acts it out in the world.
 * Only `{ kind, path, title ≤ 80, status }` leaves the machine (architecture rule 9).
 */

export const PERMISSION_TIMEOUT_MS = 2 * 60_000;
/** At most this many actions per second reach the Server (the rest are dropped, except endings). */
const MAX_ACTIONS_PER_S = 5;

export interface BridgeOptions {
  server: string;
  token: string;
  /** `owner/name` of the repository. */
  repo: string;
  /** The repository root: the agent works here. */
  cwd: string;
  /** The agent command; default `kiro-cli acp`. */
  agent?: string[];
  log?: (s: string) => void;
  /** Read y/n answers and prompts from this stream (the terminal). */
  stdin?: NodeJS.ReadableStream | null;
  permissionTimeoutMs?: number;
  /** How the agent should run `rr` in this repository; default: this CLI's own launcher. */
  rrCommand?: string;
  /**
   * Headless allowlist: gets the actual shell command of a Permission_Request (`rawInput.command`,
   * never the agent-chosen title); true allows it without asking. A request without a command
   * is never auto-allowed.
   */
  autoAllow?: (command: string) => boolean;
  /** Take summons from the world (default true; a headless run has its own target). */
  acceptSummons?: boolean;
}

/** `node "<this checkout>/packages/cli/bin/rr.mjs"`: works in any repository on this machine. */
export const RR_COMMAND = `node "${fileURLToPath(new URL("../../bin/rr.mjs", import.meta.url))}"`;

export class AgentMissingError extends Error {}

export class FamiliarBridge {
  private socket: Socket<ServerToBridgeEvents, BridgeToServerEvents> | null = null;
  private child: ChildProcess | null = null;
  private ctx: acp.ClientContext | null = null;
  private busy = false;
  private pending = new Map<string, { resolve: (allow: boolean) => void; timer: ReturnType<typeof setTimeout> }>();
  private requestSeq = 0;
  /** Shell commands of this turn's tool calls, by toolCallId, for permission requests that leave `rawInput` out. */
  private commands = new Map<string, string>();
  private sentAt: number[] = [];
  private closed = false;
  private done!: () => void;
  readonly finished = new Promise<void>((r) => (this.done = r));
  private log: (s: string) => void;

  constructor(private o: BridgeOptions) {
    this.log = o.log ?? ((s) => console.log(s));
  }

  /** Connect to the Server, start the agent, and stay up until `stop()`. */
  async start(): Promise<void> {
    // The agent first: the Familiar appears in the world only once Kiro can take a summon.
    await this.startAgent();
    await this.connectServer();
    this.listenTerminal();
  }

  private connectServer(): Promise<void> {
    return new Promise((resolve, reject) => {
      const s: Socket<ServerToBridgeEvents, BridgeToServerEvents> = io(`${this.o.server}/familiar`, { auth: { token: this.o.token }, transports: ["websocket"], reconnectionDelayMax: 5000 });
      this.socket = s;
      let first = true;
      s.on("connect", () => {
        s.emit("familiar:hello", { repo: this.o.repo }, (r) => {
          if (!r.ok) {
            if (first) reject(new Error(r.message));
            return;
          }
          if (first) {
            first = false;
            this.log(r.message);
            resolve();
          }
          s.emit("familiar:busy", { busy: this.busy });
        });
      });
      s.on("connect_error", (err) => {
        if (first && (err.message === "unauthorized" || err.message === "no_access")) {
          s.close();
          reject(new Error(err.message === "unauthorized" ? "The server didn't accept this machine's token. Run `rr login` again." : "This token can't run a Familiar here."));
        }
      });
      s.on("disconnect", (reason) => {
        if (this.closed) return;
        // The server only closes a bridge when a newer `rr familiar` takes over; socket.io won't reconnect.
        if (reason === "io server disconnect") {
          this.log("Another `rr familiar` took over for this account. Stopping this one.");
          void this.stop();
        } else this.log("Lost the connection to RepoRealm; reconnecting…");
      });
      s.on("familiar:summon", (target, ack) => {
        if (this.o.acceptSummons === false) return ack({ accepted: false, reason: "This Familiar is on a headless run with its own target; it takes no summons." });
        if (this.busy) return ack({ accepted: false, reason: "Kiro is already working on something. Wait for it to finish." });
        if (!this.ctx) return ack({ accepted: false, reason: "Kiro is still starting. Try again in a moment." });
        ack({ accepted: true });
        this.log(`Summoned: ${describeTarget(target)}`);
        void this.run(promptFor(target, this.o.rrCommand ?? RR_COMMAND), agentFor(target));
      });
      s.on("familiar:decision", ({ requestId, allow }) => this.answer(requestId, allow, "world"));
    });
  }

  private async startAgent(): Promise<void> {
    const [cmd, ...args] = this.o.agent ?? ["kiro-cli", "acp"];
    const child = spawn(cmd!, args, { cwd: this.o.cwd, stdio: ["pipe", "pipe", "inherit"] });
    this.child = child;
    const spawned = new Promise<void>((resolve, reject) => {
      child.once("spawn", resolve);
      child.once("error", (err) => reject((err as NodeJS.ErrnoException).code === "ENOENT" ? new AgentMissingError(`Couldn't start \`${cmd}\`. Install the Kiro CLI (https://kiro.dev/cli/), run \`kiro-cli login\`, then try \`rr familiar\` again.`) : err));
    });
    await spawned;
    child.on("exit", (code) => {
      if (!this.closed) this.log(`The agent exited (code ${code}). If you aren't logged in, run \`kiro-cli login\`.`);
      void this.stop();
    });
    const stream = acp.ndJsonStream(Writable.toWeb(child.stdin!), Readable.toWeb(child.stdout!) as ReadableStream<Uint8Array>);
    const ready = new Promise<void>((resolve, reject) => {
      void acp
        .client({ name: "reporealm-familiar" })
        .onRequest(acp.methods.client.session.requestPermission, (c) => this.permission(c.params))
        .connectWith(stream, async (ctx) => {
          // No file-system or terminal capabilities: the agent uses its own tools in this repository.
          await ctx.request(acp.methods.agent.initialize, { protocolVersion: acp.PROTOCOL_VERSION, clientCapabilities: {} });
          this.ctx = ctx;
          resolve();
          await this.finished;
        })
        .catch((err: Error) => {
          reject(err);
          if (!this.closed) this.log(`The agent connection failed: ${err.message}`);
        });
    });
    await ready;
  }

  /** Run one prompt in a new session, relaying its updates. */
  async run(prompt: string, agent: string | null = null): Promise<void> {
    await this.turn(prompt, agent);
  }

  /**
   * Headless: run exactly one prompt and resolve with how the turn ended (`end_turn`,
   * `cancelled`, …; `error` if the agent failed, `stopped` if the bridge stopped first,
   * `not_ready`/`busy` if it couldn't start the turn).
   */
  async runOnce(prompt: string, agent: string | null = null): Promise<{ stopReason: string }> {
    if (!this.ctx) return { stopReason: "not_ready" };
    if (this.busy) return { stopReason: "busy" };
    return Promise.race([this.turn(prompt, agent), this.finished.then(() => ({ stopReason: "stopped" }))]);
  }

  /**
   * Switch a new session to a custom agent when Kiro offers it (Requirement 48.3). Kept as it is
   * when the developer picked an agent themselves (`--agent "kiro-cli acp --agent <name>"`, V2),
   * when the agent isn't offered, or when the switch fails: the prompt works without it.
   */
  private async useAgent(agent: string | null, session: acp.NewSessionResponse): Promise<void> {
    const modeId = this.o.agent?.includes("--agent") ? null : modeFor(agent, session.modes);
    if (!modeId) return;
    try {
      await this.ctx!.request(acp.methods.agent.session.setMode, { sessionId: session.sessionId, modeId });
      this.log(`Using the ${agent} agent.`);
    } catch (err) {
      this.log(`Couldn't switch to the ${agent} agent (${(err as Error).message}); going on without it.`);
    }
  }

  private async turn(prompt: string, agent: string | null): Promise<{ stopReason: string }> {
    if (!this.ctx || this.busy) return { stopReason: "busy" };
    this.setBusy(true);
    const mapper = new AcpMapper(this.o.cwd);
    let stopReason = "error";
    try {
      stopReason = await this.ctx.buildSession(this.o.cwd).withSession(async (session) => {
        await this.useAgent(agent, session.newSessionResponse);
        session.prompt(prompt);
        for (;;) {
          const m = await session.nextUpdate();
          if (m.kind === "stop") return String(m.response.stopReason);
          const u = m.notification.update as unknown as AcpUpdate;
          const command = commandOf(u.rawInput);
          if (u.toolCallId && command) this.commands.set(u.toolCallId, command);
          const a = mapper.map(u, Date.now());
          if (a) this.send(a);
        }
      });
    } catch (err) {
      this.log(`The agent stopped: ${(err as Error).message}`);
      this.send({ kind: "fizzle", title: "The agent stopped", status: "failed" });
    } finally {
      this.commands.clear();
      this.setBusy(false);
    }
    return { stopReason };
  }

  private setBusy(busy: boolean): void {
    this.busy = busy;
    this.socket?.emit("familiar:busy", { busy });
  }

  private send(a: BridgeAction): void {
    const now = Date.now();
    this.sentAt = this.sentAt.filter((t) => t > now - 1000);
    const ending = a.kind === "success" || a.kind === "fizzle";
    if (!ending && this.sentAt.length >= MAX_ACTIONS_PER_S) return;
    this.sentAt.push(now);
    // The mapper already redacted the whole text before clipping; this is a last check on the wire.
    this.socket?.emit("familiar:action", { ...a, title: clip(redactSecrets(a.title)) });
  }

  /** The agent asks to run a tool: ask in the world and in the terminal; deny after 2 minutes. */
  private async permission(p: acp.RequestPermissionRequest): Promise<acp.RequestPermissionResponse> {
    const requestId = `p${++this.requestSeq}`;
    const tc = p.toolCall as unknown as AcpUpdate;
    const path = tc.locations?.map((l) => toRepoPath(this.o.cwd, l.path, this.o.cwd)).find(Boolean) ?? undefined;
    const command = commandOf(tc.rawInput) ?? (tc.toolCallId ? this.commands.get(tc.toolCallId) : undefined);
    // The approver sees the real command (secrets redacted, first line; "…" marks what's cut), not the agent's own title.
    const shown = command ? scrub(command, this.o.cwd) : "";
    const title = (shown && command!.trim().includes("\n") ? clip(`${shown} …`) : shown) || scrub(tc.title ?? "", this.o.cwd) || "Run a tool";
    const inferred = inferKind(tc);
    const kind = tc.kind && tc.kind !== "other" ? tc.kind : inferred === "cast" ? "execute" : inferred === "attack" ? "edit" : inferred === "study" ? "read" : "other";
    const choose = (allow: boolean): acp.RequestPermissionResponse => {
      // Allow once only: an allowlisted title must not turn into "always" for other commands.
      const pick = p.options.find((o) => (allow ? o.kind === "allow_once" : o.kind === "reject_once")) ?? p.options.find((o) => (allow ? o.kind === "allow_always" : o.kind === "reject_always"));
      if (!pick) return { outcome: { outcome: "cancelled" } };
      return { outcome: { outcome: "selected", optionId: pick.optionId } };
    };
    if (command !== undefined && this.o.autoAllow?.(command)) {
      this.log(`Allowed by --allow: ${title}`);
      return choose(true);
    }
    this.socket?.emit("familiar:permission", { requestId, title, kind, ...(path ? { path } : {}) });
    this.log(this.o.stdin === null ? `Kiro asks permission: ${title} (answer in RepoRealm)` : `Kiro asks permission: ${title}  [y = allow once, n = deny] (or answer in RepoRealm)`);
    const allow = await new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => this.answer(requestId, false, "timeout"), this.o.permissionTimeoutMs ?? PERMISSION_TIMEOUT_MS);
      this.pending.set(requestId, { resolve, timer });
    });
    return choose(allow);
  }

  private answer(requestId: string, allow: boolean, from: "world" | "terminal" | "timeout" | "stopped"): void {
    const p = this.pending.get(requestId);
    if (!p) return;
    this.pending.delete(requestId);
    clearTimeout(p.timer);
    const waited = this.o.permissionTimeoutMs ?? PERMISSION_TIMEOUT_MS;
    this.log(
      from === "timeout"
        ? `No answer in ${waited >= 60_000 ? `${waited / 60_000} minutes` : `${waited / 1000} s`}: denied.`
        : from === "stopped"
          ? "The Familiar stopped: denied."
          : `${allow ? "Allowed" : "Denied"} ${from === "world" ? "in RepoRealm" : "in the terminal"}.`,
    );
    if (from !== "world") this.socket?.emit("familiar:permission:done", { requestId, allowed: allow });
    if (!allow) this.send({ kind: "fizzle", title: from === "timeout" ? "Permission timed out" : "Permission denied", status: "failed" });
    p.resolve(allow);
  }

  /** y/n answers a waiting permission; any other line is a prompt for the agent. */
  private listenTerminal(): void {
    if (this.o.stdin === null) return;
    const rl = createInterface({ input: this.o.stdin ?? process.stdin });
    rl.on("line", (line) => {
      const t = line.trim();
      const waiting = [...this.pending.keys()].at(-1);
      if (waiting && /^(y|yes|n|no)$/i.test(t)) return this.answer(waiting, /^y/i.test(t), "terminal");
      if (!t) return;
      if (this.busy) return this.log("Kiro is busy; wait for it to finish.");
      void this.run(t);
    });
    void this.finished.then(() => rl.close());
  }

  async stop(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    for (const id of [...this.pending.keys()]) this.answer(id, false, "stopped");
    this.socket?.close();
    this.child?.kill();
    this.done();
  }
}

export function describeTarget(t: SummonTarget): string {
  return t.kind === "ghost" ? `the Ghost of ${t.testId}` : t.kind === "gremlin" ? `Gremlin #${t.number} (${t.title})` : `the Merge Lich of PR #${t.pr}`;
}
