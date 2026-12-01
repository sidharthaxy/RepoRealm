import { mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import type { StreamStartAck } from "@reporealm/shared";
import { StreamDataSchema, StreamEndSchema, StreamStartSchema } from "@reporealm/shared/schemas";
import { describe, expect, it } from "vitest";
import { EXIT, stream, type Io } from "../src/commands.ts";
import { runStream, type StreamRunOptions, type StreamSocket } from "../src/stream.ts";

/**
 * Task 46.1: `rr stream` runs the command here, tees its output unchanged, forwards a redacted
 * copy (secrets and outside paths removed, colours kept) over `/stream`, buffers through a
 * dropped connection and resumes, gives up after the reconnect window, and exits with the
 * command's code. A fake socket stands in for the Server.
 */

const dir = realpathSync(mkdtempSync(join(tmpdir(), "rr-stream-")));
const script = (name: string, body: string) => {
  const p = join(dir, name);
  writeFileSync(p, body);
  return p;
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const BUILD = script(
  "build.mjs",
  `process.stdout.write("\\u001b[32mbuilding\\u001b[0m in " + process.cwd() + "/src FORCE_COLOR=" + process.env.FORCE_COLOR + "\\n");
process.stdout.write("GITHUB_TO");
setTimeout(() => {
  process.stdout.write("KEN=ghp_abcdefghijklmnopqrstu done\\n");
  process.stderr.write("warn: /usr/local/secret/thing.js\\n");
  process.exit(3);
}, 250);
`,
);

class FakeSocket implements StreamSocket {
  handlers = new Map<string, ((arg?: unknown) => void)[]>();
  starts: { title: string; repo?: string; resume?: string }[] = [];
  data: { seq: number; chunk: string }[] = [];
  ends: { code: number | null }[] = [];
  closed = false;
  url = "";
  token = "";
  /** Set to drop `stream:data` on the floor (the connection is gone). */
  down = false;
  constructor(public reply: (m: { title: string; resume?: string }, n: number) => StreamStartAck = () => ({ ok: true, streamId: "st-1", message: "Streaming." })) {}
  on(event: string, fn: (arg: never) => void): this {
    this.handlers.set(event, [...(this.handlers.get(event) ?? []), fn as (arg?: unknown) => void]);
    return this;
  }
  fire(event: string, arg?: unknown): void {
    for (const f of this.handlers.get(event) ?? []) f(arg);
  }
  emit(event: string, m: never, reply?: (r: never) => void): this {
    const ack = reply as ((r: unknown) => void) | undefined;
    if (event === "stream:start") {
      expect(StreamStartSchema.safeParse(m).success).toBe(true);
      this.starts.push(m);
      setTimeout(() => ack?.(this.reply(m, this.starts.length)), 5);
    } else if (event === "stream:data") {
      expect(StreamDataSchema.safeParse(m).success).toBe(true);
      expect(this.down).toBe(false);
      this.data.push(m);
    } else if (event === "stream:end") {
      expect(StreamEndSchema.safeParse(m).success).toBe(true);
      this.ends.push(m);
      setTimeout(() => ack?.({ ok: true }), 5);
    }
    return this;
  }
  close(): this {
    this.closed = true;
    return this;
  }
  text(): string {
    return this.data.map((d) => d.chunk).join("");
  }
}

function run(sock: FakeSocket | null, over: Partial<StreamRunOptions> = {}) {
  const out = new PassThrough();
  const err = new PassThrough();
  const tee = { out: "", err: "" };
  out.on("data", (b: Buffer) => (tee.out += b.toString()));
  err.on("data", (b: Buffer) => (tee.err += b.toString()));
  const logs: string[] = [];
  const done = runStream({
    argv: [process.execPath, BUILD],
    title: "node build.mjs",
    cwd: dir,
    root: dir,
    env: { PATH: process.env.PATH },
    server: "http://rr.test",
    token: sock ? "rr_test-token" : null,
    repo: "crypt-keepers/spellbook-web",
    connect: sock
      ? (url, token) => {
          sock.url = url;
          sock.token = token;
          setTimeout(() => sock.fire("connect"), 1);
          return sock;
        }
      : undefined,
    stdout: out,
    stderr: err,
    log: (s) => logs.push(s),
    signals: false,
    ...over,
  });
  return { done, tee, logs };
}

describe("rr stream (Requirement 32.1, 32.2, 32.6)", () => {
  it("tees the output unchanged, forwards a redacted copy with colours, and exits with the command's code", async () => {
    const sock = new FakeSocket();
    const { done, tee, logs } = await Promise.resolve(run(sock));
    expect(await done).toBe(3);
    // The terminal sees exactly what the command printed.
    expect(tee.out).toBe(`\u001b[32mbuilding\u001b[0m in ${dir}/src FORCE_COLOR=1\nGITHUB_TOKEN=ghp_abcdefghijklmnopqrstu done\n`);
    expect(tee.err).toBe("warn: /usr/local/secret/thing.js\n");
    // The Server gets the redacted copy, in order, and the exit status.
    expect(sock.url).toBe("http://rr.test/stream");
    expect(sock.token).toBe("rr_test-token");
    expect(sock.starts).toEqual([{ title: "node build.mjs", repo: "crypt-keepers/spellbook-web" }]);
    const sent = sock.text();
    expect(sent).toContain("\u001b[32mbuilding\u001b[0m in src FORCE_COLOR=1\n");
    expect(sent).toContain("GITHUB_TOKEN=[redacted] done\n");
    expect(sent).toContain("warn: …\n");
    expect(sent).not.toContain("ghp_");
    expect(sent).not.toContain(dir);
    expect(sock.data.map((d) => d.seq)).toEqual(sock.data.map((_, k) => k + 1));
    expect(sock.ends).toEqual([{ code: 3 }]);
    expect(sock.closed).toBe(true);
    expect(logs[0]).toBe("rr: Streaming.");
  });

  it("buffers while disconnected, resumes the same stream, and re-sends only what the Server missed", async () => {
    const sock = new FakeSocket((m) => ({ ok: true, streamId: "st-1", message: "Streaming.", ...(m.resume ? { lastSeq: 1 } : {}) }));
    const p = run(sock, { argv: [process.execPath, script("slow.mjs", `let n = 0; const t = setInterval(() => { console.log("line " + ++n); if (n === 6) { clearInterval(t); process.exit(0); } }, 80);`)] });
    await sleep(150);
    sock.down = true;
    sock.fire("disconnect", "transport close");
    await sleep(200);
    sock.down = false;
    sock.fire("connect");
    expect(await p.done).toBe(0);
    expect(sock.starts.map((s) => s.resume)).toEqual([undefined, "st-1"]);
    const lines = sock.text().split("\n").filter(Boolean);
    // Chunks after seq 1 were re-sent once; the viewer's copy (deduplicated by seq on the Server) is whole.
    const bySeq = new Map(sock.data.map((d) => [d.seq, d.chunk]));
    expect([...bySeq.keys()].sort((a, b) => a - b).join("")).toBe([...bySeq.keys()].map((_, k) => k + 1).join(""));
    expect([...bySeq.values()].join("")).toBe("line 1\nline 2\nline 3\nline 4\nline 5\nline 6\n");
    expect(lines.length).toBeGreaterThanOrEqual(6);
    expect(p.logs.some((l) => l.includes("reconnected"))).toBe(true);
    expect(sock.ends).toEqual([{ code: 0 }]);
  });

  it("gives up after the reconnect window; the command keeps running and its code is returned", async () => {
    const sock = new FakeSocket();
    const p = run(sock, { connect: () => sock, limits: { reconnectMs: 100 } });
    expect(await p.done).toBe(3);
    expect(sock.starts).toEqual([]);
    expect(sock.data).toEqual([]);
    expect(sock.closed).toBe(true);
    expect(p.logs.join("\n")).toMatch(/no longer streamed.*keeps running here/s);
    expect(p.tee.out).toContain("GITHUB_TOKEN=ghp_");
  });

  it("a refused start (not in the world) still runs the command", async () => {
    const sock = new FakeSocket(() => ({ ok: false, message: "Enter RepoRealm in your browser first." }));
    const p = run(sock);
    expect(await p.done).toBe(3);
    expect(p.logs[0]).toBe("rr: not streaming: Enter RepoRealm in your browser first. The command keeps running here.");
    expect(sock.data).toEqual([]);
  });

  it("without a token it just runs the command", async () => {
    const p = run(null);
    expect(await p.done).toBe(3);
    expect(p.logs[0]).toMatch(/not logged in/);
  });

  it("forwards Ctrl+C to the command, and reports a missing program", async () => {
    const sock = new FakeSocket();
    const p = run(sock, { signals: true, argv: [process.execPath, script("sigint.mjs", `process.on("SIGINT", () => { console.log("bye"); process.exit(42); }); console.log("ready"); setInterval(() => {}, 1000);`)] });
    await sleep(400);
    const ours = process.listeners("SIGINT").at(-1) as () => void;
    ours();
    expect(await p.done).toBe(42);
    expect(p.tee.out).toBe("ready\nbye\n");
    expect(sock.ends).toEqual([{ code: 42 }]);
    expect(await run(null, { argv: ["rr-no-such-program-here"] }).done).toBe(127);
  });

  it("the command line: usage errors, and a scrubbed title of at most 120 characters", async () => {
    const errs: string[] = [];
    const io: Io = { out: () => undefined, err: (s) => errs.push(s), cwd: dir, env: { RR_TOKEN: "", XDG_CONFIG_HOME: dir } };
    expect(await stream(io, [], {})).toBe(EXIT.usage);
    expect(await stream(io, ["pnpm build"], {})).toBe(EXIT.usage);
    expect(errs.at(-1)).toContain('rr stream -- sh -c "pnpm build"');
    const sock = new FakeSocket();
    const env = { RR_TOKEN: "rr_token-for-tests", RR_SERVER_URL: "http://rr.test", XDG_CONFIG_HOME: dir, PATH: process.env.PATH };
    const code = await stream({ ...io, env }, [process.execPath, BUILD, `--api-key=sk-${"a".repeat(30)}`, "x".repeat(200)], {
      run: { connect: () => (setTimeout(() => sock.fire("connect"), 1), sock), signals: false, stdout: new PassThrough(), stderr: new PassThrough() },
    });
    expect(code).toBe(3);
    const title = sock.starts[0]!.title;
    expect(title.length).toBeLessThanOrEqual(120);
    expect(title).not.toContain("sk-a");
    expect(title).not.toContain(dir);
  });
});
