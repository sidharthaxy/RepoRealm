import { spawn } from "node:child_process";
import { constants } from "node:os";
import { StringDecoder } from "node:string_decoder";
import type { StreamStartAck } from "@reporealm/shared";
import { io } from "socket.io-client";
import { StreamRedactor } from "./redact.ts";

/**
 * `rr stream -- <command…>` (Requirement 32): runs the command here with its output piped,
 * writes that output to this terminal unchanged, and sends a redacted copy (secrets and
 * absolute paths outside the repository removed, colours kept) to the streamer's Room over
 * the `/stream` namespace with the personal Repo_Token. Nothing is read from the Server but
 * acknowledgements: viewers can't type into the command.
 */

export const STREAM_LIMITS = {
  /** The timed flush of unfinished lines. */
  flushMs: 100,
  /** How long to keep trying to reach the Server before giving up on the stream. */
  reconnectMs: 30_000,
  /** At most this much text per `stream:data`. */
  chunkMax: 8 * 1024,
  /** The Server's per-stream rate; the CLI paces itself to it. */
  ratePerS: 32 * 1024,
  /** Output kept while disconnected (the newest is kept). */
  pendingMax: 2 * 1024 * 1024,
  /** Sent chunks kept to re-send after a reconnect. */
  resendMax: 256 * 1024,
  /** After the command exits, how long to wait to deliver the rest and the exit status. */
  exitWaitMs: 5_000,
  ackMs: 5_000,
};
export type StreamLimits = typeof STREAM_LIMITS;

/** The parts of a socket.io-client socket `rr stream` uses (a fake in tests). */
export interface StreamSocket {
  on(event: "connect", fn: () => void): unknown;
  on(event: "disconnect", fn: (reason: string) => void): unknown;
  on(event: "connect_error", fn: (err: Error) => void): unknown;
  emit(event: "stream:start", m: { title: string; repo?: string; resume?: string }, ack: (r: StreamStartAck) => void): unknown;
  emit(event: "stream:data", m: { seq: number; chunk: string }): unknown;
  emit(event: "stream:end", m: { code: number | null }, ack: (r: { ok: boolean }) => void): unknown;
  close(): unknown;
}

export type Connector = (url: string, token: string) => StreamSocket;

const connectSocketIo: Connector = (url, token) => io(url, { auth: { token }, transports: ["websocket"], reconnectionDelay: 500, reconnectionDelayMax: 4000 }) as unknown as StreamSocket;

export interface StreamRunOptions {
  /** The command and its arguments, spawned without a shell. */
  argv: string[];
  /** Already scrubbed, at most 120 characters. */
  title: string;
  cwd: string;
  /** The repository root: paths under it become relative. */
  root: string;
  env: NodeJS.ProcessEnv;
  server?: string;
  /** No token: the command runs without being streamed. */
  token?: string | null;
  repo?: string;
  connect?: Connector;
  stdout?: NodeJS.WritableStream;
  stderr?: NodeJS.WritableStream;
  /** Notices about the stream (default: stderr). */
  log?: (s: string) => void;
  /** Forward Ctrl+C and SIGTERM to the command (default true). */
  signals?: boolean;
  limits?: Partial<StreamLimits>;
}

type State = "connecting" | "live" | "down" | "off";

/** Run the command, stream it, and resolve with its exit code. */
export async function runStream(o: StreamRunOptions): Promise<number> {
  const limits = { ...STREAM_LIMITS, ...o.limits };
  const stdout = o.stdout ?? process.stdout;
  const stderr = o.stderr ?? process.stderr;
  const log = o.log ?? ((s: string) => void stderr.write(`${s}\n`));
  const link = o.token && o.server ? new StreamLink(o, limits, log) : null;
  if (!o.token) log("rr: not logged in to RepoRealm (run `rr login`); running the command without streaming it.");

  const [cmd, ...args] = o.argv;
  const child = spawn(cmd!, args, { cwd: o.cwd, env: { ...o.env, FORCE_COLOR: o.env.FORCE_COLOR ?? "1" }, stdio: ["inherit", "pipe", "pipe"] });
  const redactors = { out: new StreamRedactor(o.root), err: new StreamRedactor(o.root) };
  const decoders = { out: new StringDecoder("utf8"), err: new StringDecoder("utf8") };
  child.stdout!.on("data", (b: Buffer) => {
    stdout.write(b);
    link?.add(redactors.out.push(decoders.out.write(b)));
  });
  child.stderr!.on("data", (b: Buffer) => {
    stderr.write(b);
    link?.add(redactors.err.push(decoders.err.write(b)));
  });
  const flush = link ? setInterval(() => link.add(redactors.out.flushPartial() + redactors.err.flushPartial()), limits.flushMs) : null;

  const forward = (sig: NodeJS.Signals) => () => {
    if (child.exitCode === null && child.signalCode === null) child.kill(sig);
  };
  const onInt = forward("SIGINT");
  const onTerm = forward("SIGTERM");
  if (o.signals !== false) {
    process.on("SIGINT", onInt);
    process.on("SIGTERM", onTerm);
  }

  const code = await new Promise<number>((resolve) => {
    let done = false;
    child.once("error", (err: NodeJS.ErrnoException) => {
      if (done) return;
      done = true;
      log(err.code === "ENOENT" ? `rr: couldn't run \`${cmd}\`: command not found. (To run a shell command line, use \`rr stream -- sh -c "…"\`.)` : `rr: couldn't run \`${cmd}\`: ${err.message}`);
      resolve(err.code === "ENOENT" ? 127 : 126);
    });
    child.once("close", (exit, signal) => {
      if (done) return;
      done = true;
      resolve(exit ?? (signal ? 128 + (constants.signals[signal] ?? 0) : 1));
    });
  });
  if (flush) clearInterval(flush);
  if (o.signals !== false) {
    process.off("SIGINT", onInt);
    process.off("SIGTERM", onTerm);
  }
  if (link) {
    link.add(redactors.out.push(decoders.out.end()) + redactors.out.end() + redactors.err.push(decoders.err.end()) + redactors.err.end());
    await link.finish(Math.min(255, Math.max(0, code)));
  }
  return code;
}

/** The connection to the Server for one stream: pacing, buffering while disconnected, resume, give-up. */
class StreamLink {
  private state: State = "connecting";
  private socket: StreamSocket;
  private streamId: string | undefined;
  private pending = "";
  private dropped = false;
  private seq = 0;
  private window: { seq: number; chunk: string }[] = [];
  private windowSize = 0;
  private tokens: number;
  private refilledAt = Date.now();
  private giveUpTimer: ReturnType<typeof setTimeout> | null = null;
  private pump: ReturnType<typeof setInterval>;
  private closing = false;

  constructor(
    private o: StreamRunOptions,
    private limits: StreamLimits,
    private log: (s: string) => void,
  ) {
    this.tokens = limits.ratePerS;
    this.socket = (o.connect ?? connectSocketIo)(`${o.server}/stream`, o.token!);
    this.armGiveUp();
    this.socket.on("connect", () => this.hello());
    this.socket.on("disconnect", (reason) => {
      if (this.state === "off" || this.closing) return;
      if (reason === "io server disconnect") return this.giveUp("RepoRealm stopped this stream (another `rr stream` for your account took over).");
      this.state = "down";
      this.armGiveUp();
      this.log("rr: lost the connection to RepoRealm; reconnecting for up to 30 s (output is kept meanwhile)…");
    });
    this.socket.on("connect_error", (err) => {
      if (err.message === "unauthorized") this.giveUp("RepoRealm didn't accept this machine's token. Run `rr login` again.");
      else if (err.message === "guest" || err.message === "no_access" || err.message === "too_many_streams") this.giveUp(`RepoRealm refused the stream (${err.message}).`);
    });
    this.pump = setInterval(() => this.send(), limits.flushMs);
  }

  /** Redacted output to send. */
  add(text: string): void {
    if (!text || this.state === "off") return;
    this.pending += text;
    if (this.pending.length > this.limits.pendingMax) {
      this.pending = this.pending.slice(this.pending.length - this.limits.pendingMax);
      this.dropped = true;
    }
    this.send();
  }

  private hello(): void {
    if (this.state === "off") return;
    let answered = false;
    const timer = setTimeout(() => {
      if (!answered) this.giveUp("RepoRealm didn't answer.");
    }, this.limits.ackMs);
    this.socket.emit("stream:start", { title: this.o.title, ...(this.o.repo ? { repo: this.o.repo } : {}), ...(this.streamId ? { resume: this.streamId } : {}) }, (r) => {
      answered = true;
      clearTimeout(timer);
      if (this.state === "off") return;
      if (!r || !r.ok || typeof r.streamId !== "string") return this.giveUp(`not streaming: ${r?.message ?? "the Server refused."}`);
      const resumed = this.streamId === r.streamId;
      if (!resumed) this.log(`rr: ${r.message}`);
      else this.log("rr: reconnected; the stream continues.");
      this.streamId = r.streamId;
      this.state = "live";
      if (this.giveUpTimer) clearTimeout(this.giveUpTimer);
      this.giveUpTimer = null;
      if (resumed) {
        const have = typeof r.lastSeq === "number" ? r.lastSeq : 0;
        for (const w of this.window) if (w.seq > have) this.socket.emit("stream:data", w);
      }
      this.send();
    });
  }

  private armGiveUp(): void {
    if (this.giveUpTimer) return;
    this.giveUpTimer = setTimeout(() => {
      this.giveUpTimer = null;
      if (this.state !== "live") this.giveUp("Couldn't reach RepoRealm for 30 s, so this command is no longer streamed.");
    }, this.limits.reconnectMs);
  }

  private giveUp(message: string): void {
    if (this.state === "off") return;
    this.state = "off";
    this.log(`${message.startsWith("rr: ") ? message : `rr: ${message}`} The command keeps running here.`);
    this.pending = "";
    this.window = [];
    this.stopTimers();
    this.socket.close();
  }

  /** Send what the rate allows (32 KB/s), in chunks of at most 8 KB. */
  private send(): void {
    if (this.state !== "live") return;
    const now = Date.now();
    this.tokens = Math.min(this.limits.ratePerS, this.tokens + ((now - this.refilledAt) / 1000) * this.limits.ratePerS);
    this.refilledAt = now;
    if (this.dropped && this.pending) {
      this.dropped = false;
      this.pending = `\r\n[rr: some output was skipped while RepoRealm was unreachable]\r\n${this.pending}`;
    }
    while (this.pending && this.tokens >= 1) {
      let n = Math.min(this.pending.length, this.limits.chunkMax, Math.floor(this.tokens));
      // Don't split a surrogate pair.
      const last = this.pending.charCodeAt(n - 1);
      if (n < this.pending.length && last >= 0xd800 && last <= 0xdbff) n--;
      if (n <= 0) break;
      const chunk = this.pending.slice(0, n);
      this.pending = this.pending.slice(n);
      this.tokens -= n;
      const msg = { seq: ++this.seq, chunk };
      this.socket.emit("stream:data", msg);
      this.window.push(msg);
      this.windowSize += n;
      while (this.windowSize > this.limits.resendMax && this.window.length > 1) this.windowSize -= this.window.shift()!.chunk.length;
    }
  }

  private async until(ok: () => boolean, ms: number): Promise<void> {
    const end = Date.now() + ms;
    while (!ok() && Date.now() < end) {
      this.send();
      await new Promise((r) => setTimeout(r, 25));
    }
  }

  /** The command exited: deliver the rest (briefly), send the exit status, and close. */
  async finish(code: number): Promise<void> {
    await this.until(() => this.state === "off" || (this.state === "live" && !this.pending), this.limits.exitWaitMs);
    if (this.state === "live") {
      this.closing = true;
      await new Promise<void>((resolve) => {
        const t = setTimeout(resolve, 2000);
        this.socket.emit("stream:end", { code }, () => {
          clearTimeout(t);
          resolve();
        });
      });
    } else if (this.state !== "off") this.log("rr: RepoRealm is still unreachable; viewers won't see the exit status.");
    this.closing = true;
    this.stopTimers();
    this.state = "off";
    this.socket.close();
  }

  private stopTimers(): void {
    clearInterval(this.pump);
    if (this.giveUpTimer) clearTimeout(this.giveUpTimer);
    this.giveUpTimer = null;
  }
}
