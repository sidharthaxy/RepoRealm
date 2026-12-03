import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { SummonTarget } from "@reporealm/shared";
import { FamiliarBridge, RR_COMMAND, describeTarget, type BridgeOptions } from "./acp/bridge.ts";
import { agentFor, promptFor } from "./acp/prompts.ts";
import { EXIT, test, type Io, type TestOptions } from "./commands.ts";
import { resolveAuth } from "./config.ts";
import { repoName, repoRoot, toRepoPath } from "./git.ts";
import { request } from "./http.ts";

/**
 * `rr familiar --headless` (Requirement 35): one target, one agent turn, no terminal. The
 * Familiar appears in the world as usual; Permission_Requests whose whole shell
 * command matches an `--allow` pattern are allowed, the rest wait for a Player in the world and are denied at the timeout. After
 * the turn the CLI runs the target's tests itself and reports them as a Test_Run.
 * Exit: 0 turn ended and tests pass, 1 tests still fail (or the turn didn't end normally),
 * 2 couldn't start.
 */

/** What `POST /api/mcp/get_dungeon_state` returns (the parts read here). */
export interface DungeonState {
  repo: string;
  ghosts: { testId: string; testFile: string; room: string; message: string; claimed: boolean }[];
  gremlins: { number: number; title: string; labels: string[]; room: string; url?: string; claimed: boolean }[];
  liches: { pr: number; title: string; hp: number; maxHp: number; failing: string[] | null; url?: string }[];
}

export type TargetKind = "lich" | "ghost" | "gremlin";

export interface TargetChoice {
  target?: TargetKind;
  pr?: number;
  test?: string;
  issue?: number;
}

/** The dungeon state's Room ids use "/" for the root; summon targets use "". */
const room = (r: string) => (r === "/" ? "" : r);

/**
 * Pick the target: `--target` if given, else the Lich of `--pr`, the Ghost of `--test`, the
 * Gremlin of `--issue`, or the first unclaimed Ghost. Also returns the test files to check
 * after the turn (empty: run every test).
 */
export function selectTarget(s: DungeonState, c: TargetChoice): { target: SummonTarget; files: string[] } | { error: string } {
  const kind: TargetKind = c.target ?? (c.pr !== undefined ? "lich" : c.test !== undefined ? "ghost" : c.issue !== undefined ? "gremlin" : "ghost");
  if (kind === "lich") {
    const l = c.pr !== undefined ? s.liches.find((x) => x.pr === c.pr) : s.liches[0];
    if (!l) return { error: c.pr !== undefined ? `No Merge Lich for PR #${c.pr} in ${s.repo} (its tests may already pass, or no Test_Run has been reported for it).` : `No Merge Lich in ${s.repo}.` };
    const failing = l.failing ?? [];
    return { target: { kind: "lich", repo: s.repo, pr: l.pr, title: l.title, failing, ...(l.url ? { url: l.url } : {}) }, files: [...new Set(failing.map((id) => id.split(" > ")[0]!).filter(Boolean))] };
  }
  if (kind === "ghost") {
    const g = c.test !== undefined ? s.ghosts.find((x) => x.testId === c.test) : s.ghosts.find((x) => !x.claimed);
    if (!g) return { error: c.test !== undefined ? `No Ghost for ${c.test} in ${s.repo}.` : `No unclaimed Ghost in ${s.repo}.` };
    return { target: { kind: "ghost", repo: s.repo, testId: g.testId, testFile: g.testFile, message: g.message, room: room(g.room) }, files: [g.testFile] };
  }
  const i = c.issue !== undefined ? s.gremlins.find((x) => x.number === c.issue) : s.gremlins.find((x) => !x.claimed);
  if (!i) return { error: c.issue !== undefined ? `No Gremlin for issue #${c.issue} in ${s.repo}.` : `No unclaimed Gremlin in ${s.repo}.` };
  return { target: { kind: "gremlin", repo: s.repo, number: i.number, title: i.title, labels: i.labels, room: room(i.room), ...(i.url ? { url: i.url } : {}) }, files: [] };
}

/** Shell syntax that chains, pipes, substitutes, or redirects: a command with any of it is never auto-allowed. */
const SHELL_META = /[;&|`<>\n\r]|\$\(/;

/**
 * The `--allow` check. Each pattern must match the WHOLE shell command the agent will run
 * (`rawInput.command`, never its title): it is compiled as `^(?:pattern)$`. Commands with
 * shell metacharacters are refused before matching, so `pnpm test; curl …` can't ride on an
 * allowed prefix. One leading `cd <dir> &&` is accepted when `<dir>` is inside the repository.
 * Throws on an invalid pattern.
 */
export function allowMatcher(patterns: string[], root: string): (command: string) => boolean {
  const res = patterns.map((p) => new RegExp(`^(?:${p})$`));
  return (command) => {
    let c = command.trim();
    const cd = /^cd\s+((?!-)[\w@.+/-]+)\s*&&\s*/.exec(c);
    // A file under <dir> is inside the repository exactly when <dir> is the root or inside it.
    if (cd && toRepoPath(root, join(cd[1]!, "x"), root) !== null) c = c.slice(cd[0].length);
    if (!c || SHELL_META.test(c)) return false;
    return res.some((r) => r.test(c));
  };
}

export interface HeadlessOptions extends TargetChoice {
  server?: string;
  agent?: string;
  /** Regular expressions; a Permission_Request whose whole shell command matches any is allowed (see `allowMatcher`). */
  allow?: string[];
  /** Stop the agent after this many minutes (default 20). */
  timeoutMin?: number;
  /** How long a Permission_Request waits for the world before it is denied (default 2 minutes). */
  permissionTimeoutMs?: number;
  /** Runs the target's tests after the turn; default `rr test` (injected in tests). */
  runTests?: (files: string[], o: TestOptions) => Promise<number>;
  /** Injected in tests. */
  bridgeOptions?: Partial<BridgeOptions>;
}

/** `pnpm rr` when this repository has an `rr` script (so `--allow 'pnpm rr test( .*)?'` matches), else this CLI's launcher. */
async function rrCommandFor(root: string): Promise<string> {
  try {
    const pkg = JSON.parse(await readFile(join(root, "package.json"), "utf8")) as { scripts?: Record<string, string> };
    if (pkg.scripts?.rr) return "pnpm rr";
  } catch {
    // no package.json
  }
  return RR_COMMAND;
}

export async function headless(io: Io, opts: HeadlessOptions): Promise<number> {
  try {
    // Only to report a bad pattern before anything starts; the real matcher needs the repository root.
    allowMatcher(opts.allow ?? [], io.cwd);
  } catch (err) {
    io.err(`rr: bad --allow pattern: ${(err as Error).message}`);
    return EXIT.usage;
  }
  for (const [name, n] of [["--pr", opts.pr], ["--issue", opts.issue]] as const) {
    if (n !== undefined && !(Number.isInteger(n) && n > 0)) {
      io.err(`rr: ${name} must be a positive whole number.`);
      return EXIT.usage;
    }
  }
  const timeoutMin = opts.timeoutMin ?? 20;
  if (!(timeoutMin > 0)) {
    io.err("rr: --timeout-min must be more than 0.");
    return EXIT.usage;
  }
  const { server, token } = await resolveAuth({ server: opts.server, env: io.env, path: io.credentialsPath });
  if (!token) {
    io.err("rr: not logged in to RepoRealm. Run `rr login`, or set RR_TOKEN in CI.");
    return EXIT.usage;
  }
  let root: string;
  let repo: string;
  let state: DungeonState;
  try {
    root = await repoRoot(io.cwd);
    repo = await repoName(root);
    state = await request<DungeonState>("POST", `${server}/api/mcp/get_dungeon_state`, { repo }, token, io.http);
  } catch (err) {
    io.err(`rr: couldn't read the dungeon: ${(err as Error).message}`);
    return EXIT.usage;
  }
  const picked = selectTarget(state, opts);
  if ("error" in picked) {
    io.err(`rr: ${picked.error}`);
    return EXIT.usage;
  }
  io.out(`Headless Familiar in ${state.repo}: ${describeTarget(picked.target)}.`);

  const agent = (opts.agent ?? io.env.RR_ACP_AGENT)?.split(" ").filter(Boolean);
  const rr = await rrCommandFor(root);
  const bridge = new FamiliarBridge({
    server,
    token,
    repo,
    cwd: root,
    agent,
    log: io.out,
    stdin: null,
    rrCommand: rr,
    acceptSummons: false,
    autoAllow: allowMatcher(opts.allow ?? [], root),
    ...(opts.permissionTimeoutMs !== undefined ? { permissionTimeoutMs: opts.permissionTimeoutMs } : {}),
    ...opts.bridgeOptions,
  });
  try {
    await bridge.start();
  } catch (err) {
    io.err(`rr: ${(err as Error).message}`);
    await bridge.stop();
    // Agent missing, token refused, or the server unreachable: nothing ran.
    return EXIT.usage;
  }

  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    io.out(`Out of time after ${timeoutMin} min: stopping the agent.`);
    void bridge.stop();
  }, timeoutMin * 60_000);
  const stop = () => void bridge.stop();
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  try {
    io.out("The Familiar is in the world. One turn, then the tests decide.");
    const { stopReason } = await bridge.runOnce(promptFor(picked.target, rr), agentFor(picked.target));
    clearTimeout(timer);
    const normal = stopReason === "end_turn" && !timedOut;
    io.out(normal ? "The turn ended." : `The turn didn't end normally (${timedOut ? "timed out" : stopReason}).`);
    io.out(picked.files.length ? `Checking ${picked.files.join(", ")}…` : "Checking every test…");
    const runTests = opts.runTests ?? ((files, o) => test(io, files, o));
    const code = await runTests(picked.files, { server: opts.server, ...(opts.pr !== undefined ? { ci: true, pr: opts.pr } : {}) });
    if (code === EXIT.ok && normal) {
      io.out("The target's tests pass.");
      return EXIT.ok;
    }
    io.out(code === EXIT.ok ? "The tests pass, but the turn didn't finish; a person should check the change." : "The target's tests still fail (or couldn't be reported).");
    return EXIT.failed;
  } finally {
    clearTimeout(timer);
    process.off("SIGINT", stop);
    process.off("SIGTERM", stop);
    await bridge.stop();
  }
}
