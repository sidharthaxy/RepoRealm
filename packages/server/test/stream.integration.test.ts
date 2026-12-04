import { writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { CharacterEntity, Notify, StreamInfo, StreamStartAck } from "@reporealm/shared";
import { io as connect, type Socket } from "socket.io-client";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { runStream } from "../../cli/src/stream.ts";
import type { RealmHost } from "../src/realms/RealmHost.ts";
import { SKIPPED_NOTE, STREAM_HUB_LIMITS } from "../src/realms/streams.ts";
import { Harness, type Client, slow } from "./harness.ts";

/**
 * Terminal_Streams end to end (task 46, Requirement 32), on a real database with the fixture
 * organization. Mira streams with her personal Repo_Token from a Room of spellbook-web;
 * Tobias (also in Web) watches only from the same Room; the hub enforces the rate and size
 * caps, one stream per Player, the reconnect grace, and the exit status; Guests and Players
 * who aren't in the world are refused. Nothing about a stream is written to the database.
 */

const DB_URL = process.env.TEST_DATABASE_URL;
const WEB = "crypt:spellbook-web";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe.skipIf(!DB_URL)("Terminal_Stream (database)", () => {
  const h = new Harness();
  let m: Client;
  let t: Client;
  let miraToken = "";
  let wrenToken = "";
  let host: RealmHost;
  let rooms: string[] = [];
  const sockets: Socket[] = [];

  const streamSocket = async (token: string): Promise<Socket> => {
    const s = connect(`${h.base}/stream`, { auth: { token }, transports: ["websocket"], reconnection: false, forceNew: true });
    sockets.push(s);
    await new Promise<void>((resolve, reject) => {
      s.once("connect", () => resolve());
      s.once("connect_error", (err) => reject(err));
    });
    return s;
  };
  const start = (s: Socket, title: string, resume?: string) => s.timeout(slow(3000)).emitWithAck("stream:start", { title, ...(resume ? { resume } : {}) }) as Promise<StreamStartAck>;
  const miraEntity = (c: Client) => c.entity(m.snapshot!.self.id) as CharacterEntity | undefined;
  const simPlayer = (c: Client) => host.runtime.sim.players.get(c.snapshot!.self.id)!;
  const toRoom = async (c: Client, room: string) => {
    const r = host.runtime.sim.layout(WEB).rooms.find((x) => x.id === room)!;
    c.act({ type: "debug:teleport", x: r.i + r.w / 2, y: r.j + r.d / 2 });
    await c.until(() => simPlayer(c).room === room, 3000, `${room} room`);
  };
  /** Notes after `from`, of one kind. */
  const after = <K extends Notify["kind"]>(c: Client, from: number, kind: K) => c.notes.slice(from).filter((n): n is Extract<Notify, { kind: K }> => n.kind === kind);
  const streamsAfter = (c: Client, from: number): (StreamInfo | null)[] => after(c, from, "stream").map((n) => n.stream);
  const dataAfter = (c: Client, from: number) => after(c, from, "streamData").map((n) => n.chunk);
  /** Tobias watches `id` from Mira's Room and gets its first message. */
  const watch = async (id: string): Promise<StreamInfo> => {
    const from = t.notes.length;
    t.act({ type: "stream:watch", streamId: id });
    await t.until(() => streamsAfter(t, from).some((s) => s?.id === id), 3000, "watch");
    return streamsAfter(t, from).find((s) => s?.id === id)!;
  };

  beforeAll(async () => {
    await h.start(DB_URL!);
    const [mira, tobias, wren] = [await h.signIn("mira"), await h.signIn("tobias"), await h.signIn("wren")];
    miraToken = await h.repoToken(mira);
    wrenToken = await h.repoToken(wren);
    m = h.client(mira);
    t = h.client(tobias);
    for (const c of [m, t]) await c.open();
    for (const c of [m, t]) await c.goto(WEB, { type: "travel", to: { kind: "crypt", id: "spellbook-web" } });
    host = (await h.realms.loaded(Harness.REALM))!;
    rooms = host.runtime.sim.layout(WEB).rooms.map((r) => r.id).filter((id) => id !== "");
    expect(rooms.length).toBeGreaterThanOrEqual(2);
    await toRoom(m, rooms[0]!);
  }, slow(30_000));

  afterEach(async () => {
    for (const s of sockets.splice(0)) s.close();
    host.streams.limits = { ...STREAM_HUB_LIMITS };
    await sleep(100);
  });

  afterAll(async () => {
    for (const c of [m, t]) c?.close();
    await h.stop();
  });

  it("refuses Guests, unknown tokens, and Players who aren't in the world", async () => {
    const guest = ((await (await fetch(`${h.base}/auth/guest`, { method: "POST" })).json()) as { token: string }).token;
    await expect(streamSocket(guest)).rejects.toThrow("unauthorized");
    await expect(streamSocket("rr_" + "x".repeat(43))).rejects.toThrow("unauthorized");
    // Wren has a Repo_Token but no browser in the world.
    const s = await streamSocket(wrenToken);
    const r = await start(s, "pnpm build");
    expect(r).toMatchObject({ ok: false });
    expect(r.message).toMatch(/Enter RepoRealm/);
    // Invalid payloads change nothing.
    expect(await s.timeout(slow(3000)).emitWithAck("stream:start", { title: "x\u0007y" })).toMatchObject({ ok: false, message: "Invalid stream start." });
  });

  it("the same Room watches (backlog, then live output); another Room is refused; leaving stops it; the exit code shows", async () => {
    await toRoom(t, rooms[1]!);
    const s = await streamSocket(miraToken);
    const ack = await start(s, "pnpm build");
    expect(ack).toMatchObject({ ok: true });
    const id = ack.streamId!;
    await t.until(() => miraEntity(t)?.live === id, 3000, "LIVE marker");
    s.emit("stream:data", { seq: 1, chunk: "\u001b[32mone\u001b[0m\n" });
    await m.until(() => host.runtime.sim.streams.backlogOf(id) === "\u001b[32mone\u001b[0m\n", 3000, "backlog");

    // From another Room of the Crypt: refused, nothing sent.
    let from = t.notes.length;
    t.act({ type: "stream:watch", streamId: id });
    await t.until(() => after(t, from, "toast").some((n) => n.text.includes("same Room as")), 3000, "refusal");
    expect(streamsAfter(t, from)).toEqual([]);

    // From Mira's Room: the backlog, then live chunks (a repeated seq is ignored).
    await toRoom(t, rooms[0]!);
    const opened = await watch(id);
    expect(opened).toMatchObject({ id, title: "pnpm build", byName: expect.any(String), backlog: "\u001b[32mone\u001b[0m\n" });
    from = t.notes.length;
    s.emit("stream:data", { seq: 2, chunk: "two\n" });
    s.emit("stream:data", { seq: 2, chunk: "two\n" });
    s.emit("stream:data", { seq: 3, chunk: "three\n" });
    await t.until(() => dataAfter(t, from).join("") === "two\nthree\n", 3000, "live output");
    await sleep(150);
    expect(dataAfter(t, from).join("")).toBe("two\nthree\n");

    // Leaving the Room stops watching.
    from = t.notes.length;
    await toRoom(t, rooms[1]!);
    await t.until(() => streamsAfter(t, from).includes(null), 3000, "unwatched");
    await toRoom(t, rooms[0]!);
    expect((await watch(id)).backlog).toBe("\u001b[32mone\u001b[0m\ntwo\nthree\n");

    from = t.notes.length;
    expect(await s.timeout(slow(3000)).emitWithAck("stream:end", { code: 2 })).toEqual({ ok: true });
    await t.until(() => streamsAfter(t, from).some((x) => x?.ended?.code === 2), 3000, "exit status");
    await t.until(() => miraEntity(t)?.live === undefined, 3000, "marker cleared");
    expect(host.streams.count()).toBe(0);
  });

  it("enforces 32 KB/s (here 1 KB/s) per stream, telling viewers what was skipped", async () => {
    host.streams.limits = { ...STREAM_HUB_LIMITS, ratePerS: 1000, burst: 2000 };
    const s = await streamSocket(miraToken);
    const id = (await start(s, "yes")).streamId!;
    await watch(id);
    const from = t.notes.length;
    for (let seq = 1; seq <= 4; seq++) s.emit("stream:data", { seq, chunk: `${seq}`.repeat(1000) });
    await t.until(() => dataAfter(t, from).length >= 3, 3000, "rate-limited output");
    await sleep(200);
    expect(dataAfter(t, from)).toEqual(["1".repeat(1000), "2".repeat(1000), SKIPPED_NOTE]);
  });

  it("caps a stream at 5 MB (here 3 KB) and says it was truncated", async () => {
    host.streams.limits = { ...STREAM_HUB_LIMITS, totalBytes: 3000 };
    const s = await streamSocket(miraToken);
    const id = (await start(s, "cat big.log")).streamId!;
    await watch(id);
    const from = t.notes.length;
    for (let seq = 1; seq <= 5; seq++) s.emit("stream:data", { seq, chunk: "x".repeat(1000) });
    await t.until(() => streamsAfter(t, from).some((x) => x?.truncated), 3000, "truncated");
    await sleep(150);
    expect(dataAfter(t, from)).toHaveLength(3);
  });

  it("one stream per Player: a new `rr stream` replaces the old one", async () => {
    const s1 = await streamSocket(miraToken);
    const id1 = (await start(s1, "first")).streamId!;
    await watch(id1);
    const from = t.notes.length;
    const dropped = new Promise<string>((r) => s1.once("disconnect", r));
    const s2 = await streamSocket(miraToken);
    const id2 = (await start(s2, "second")).streamId!;
    expect(id2).not.toBe(id1);
    expect(await dropped).toBe("io server disconnect");
    await t.until(() => streamsAfter(t, from).some((x) => x?.id === id1 && x.ended?.code === null), 3000, "old stream ended");
    await t.until(() => miraEntity(t)?.live === id2, 3000, "new LIVE marker");
    expect(host.streams.count()).toBe(1);
  });

  it("a dropped connection may resume within the grace period (here 0.4 s, stretched for a far database), then the stream ends", async () => {
    // Reconnecting signs in again, which reads the database: a far one needs a longer grace.
    host.streams.limits = { ...STREAM_HUB_LIMITS, graceMs: slow(400) };
    const s1 = await streamSocket(miraToken);
    const id = (await start(s1, "pnpm dev")).streamId!;
    s1.emit("stream:data", { seq: 1, chunk: "a\n" });
    await watch(id);
    s1.close();
    await sleep(100);
    const s2 = await streamSocket(miraToken);
    const resumed = await start(s2, "pnpm dev", id);
    expect(resumed).toMatchObject({ ok: true, streamId: id, lastSeq: 1 });
    let from = t.notes.length;
    s2.emit("stream:data", { seq: 2, chunk: "b\n" });
    await t.until(() => dataAfter(t, from).join("") === "b\n", 3000, "resumed output");
    from = t.notes.length;
    s2.close();
    await sleep(Math.min(200, slow(400) / 2));
    expect(streamsAfter(t, from)).toEqual([]);
    await t.until(() => streamsAfter(t, from).some((x) => x?.id === id && x.ended?.code === null), 3000, "ended after the grace period");
    // Too late to resume.
    const s3 = await streamSocket(miraToken);
    expect(await start(s3, "pnpm dev", id)).toMatchObject({ ok: false, message: "That stream has ended." });
  });

  it("`rr stream` end to end: the Room sees the redacted output and the exit code; nothing is stored", async () => {
    const dir = mkdtempSync(join(tmpdir(), "rr-stream-e2e-"));
    const script = join(dir, "build.mjs");
    // The command prints its second line once the test is watching (a `go` file appears), however far the database is.
    const go = join(dir, "go");
    writeFileSync(script, `import { existsSync } from "node:fs"; console.log("\\u001b[36mvite\\u001b[0m building in " + process.cwd()); const t = setInterval(() => { if (!existsSync(${JSON.stringify(go)})) return; clearInterval(t); console.log("GITHUB_TOKEN=ghp_abcdefghijklmnopqrstuvwx from /etc/secrets/app.env"); process.exit(4); }, 50);`);
    const logs: string[] = [];
    const sink = { write: () => true } as unknown as NodeJS.WritableStream;
    const done = runStream({ argv: [process.execPath, script], title: "node build.mjs", cwd: dir, root: dir, env: { PATH: process.env.PATH }, server: h.base, token: miraToken, signals: false, stdout: sink, stderr: sink, log: (l) => logs.push(l), limits: { ackMs: slow(5000), exitWaitMs: slow(5000) } });
    await t.until(() => typeof miraEntity(t)?.live === "string", 5000, "LIVE marker");
    const id = miraEntity(t)!.live!;
    const from = t.notes.length;
    const opened = await watch(id);
    writeFileSync(go, "");
    expect(await done).toBe(4);
    await t.until(() => streamsAfter(t, from).some((x) => x?.ended?.code === 4), 5000, "exit status");
    const text = opened.backlog + dataAfter(t, from).join("");
    expect(text).toContain("\u001b[36mvite\u001b[0m building in .");
    expect(text).toContain("GITHUB_TOKEN=[redacted] from …");
    expect(text).not.toContain("ghp_");
    expect(text).not.toContain(dir);
    expect(logs[0]).toMatch(/^rr: Streaming to your Room/);
    // Streams are never persisted: no table holds any of the output.
    const tables = await h.db.$queryRawUnsafe<{ tablename: string }[]>(`SELECT tablename FROM pg_tables WHERE schemaname = 'public'`);
    for (const { tablename } of tables) {
      const hit = await h.db.$queryRawUnsafe<{ n: bigint }[]>(`SELECT count(*) AS n FROM "${tablename}" t WHERE t::text LIKE '%building in%'`);
      expect(Number(hit[0]!.n), tablename).toBe(0);
    }
  });
});
