import { randomUUID } from "node:crypto";
import { hostname } from "node:os";
import { LintRunSchema, MCP_TOOL_SCHEMAS, TestRunSchema, issuesOf } from "@reporealm/shared/schemas";
import { normalizeServer, readCredentials, resolveAuth, writeCredentials } from "./config.ts";
import { headSha, repoName, repoRoot, toRepoPath, trackedFiles } from "./git.ts";
import { HttpError, request, type HttpOptions } from "./http.ts";
import { LINTABLE, runLinter, type Linter } from "./lint.ts";
import { ciContext, runVitest, toResults, type VitestJson } from "./vitest.ts";
import { AgentMissingError, FamiliarBridge } from "./acp/bridge.ts";
import { scrub } from "./acp/mapping.ts";
import { runStream, type StreamRunOptions } from "./stream.ts";

/** A stream's title: the scrubbed command line, at most 120 characters. */
export const STREAM_TITLE_MAX = 120;

/** Exit codes: 0 ok, 1 tests failed or lint errors, 2 usage or setup problem, 3 couldn't reach the server. */
export const EXIT = { ok: 0, failed: 1, usage: 2, network: 3 } as const;

export interface Io {
  out: (s: string) => void;
  err: (s: string) => void;
  cwd: string;
  env: NodeJS.ProcessEnv;
  http?: HttpOptions;
  credentialsPath?: string;
  sleep?: (ms: number) => Promise<void>;
}

/* ---------------- rr login ---------------- */

export async function login(io: Io, opts: { server?: string }): Promise<number> {
  const server = normalizeServer(opts.server ?? io.env.RR_SERVER_URL ?? (await readCredentials(io.credentialsPath)).current ?? "http://localhost:8787");
  const start = await request<{ deviceCode: string; userCode: string; verificationUri: string; expiresIn: number; interval: number }>("POST", `${server}/auth/device/start`, { label: `rr on ${hostname()}`.slice(0, 80) }, null, io.http);
  io.out(`Open ${start.verificationUri} and enter the code ${start.userCode}`);
  io.out("Waiting for you to approve it in the browser…");
  const sleep = io.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const deadline = Date.now() + start.expiresIn * 1000;
  let wait = start.interval * 1000;
  while (Date.now() < deadline) {
    await sleep(wait);
    const r = await request<{ status: string; token?: string; realmId?: string; realmName?: string }>("POST", `${server}/auth/device/poll`, { deviceCode: start.deviceCode }, null, io.http);
    if (r.status === "pending") continue;
    if (r.status === "slow_down") {
      wait += 2000;
      continue;
    }
    if (r.status === "approved" && r.token && r.realmId) {
      const creds = await readCredentials(io.credentialsPath);
      creds.profiles[server] = { token: r.token, realmId: r.realmId, realmName: r.realmName ?? r.realmId };
      creds.current = server;
      await writeCredentials(creds, io.credentialsPath);
      io.out(`Logged in to ${r.realmName ?? r.realmId}. Saving a test file now updates the world.`);
      return EXIT.ok;
    }
    io.err(r.status === "denied" ? "Login was denied in the browser." : "The login code expired. Run `rr login` again.");
    return EXIT.usage;
  }
  io.err("The login code expired. Run `rr login` again.");
  return EXIT.usage;
}

export async function logout(io: Io, opts: { server?: string }): Promise<number> {
  const { server, token } = await resolveAuth({ server: opts.server, env: io.env, path: io.credentialsPath });
  if (token) await request("DELETE", `${server}/api/tokens/current`, undefined, token, io.http).catch(() => undefined);
  const creds = await readCredentials(io.credentialsPath);
  delete creds.profiles[server];
  if (creds.current === server) creds.current = undefined;
  await writeCredentials(creds, io.credentialsPath);
  io.out("Logged out.");
  return EXIT.ok;
}

/* ---------------- rr test ---------------- */

export interface TestOptions {
  server?: string;
  changed?: string;
  ci?: boolean;
  quiet?: boolean;
  /** Use this Vitest JSON instead of running Vitest (tests and CI pipelines that already ran it). */
  fromJson?: VitestJson;
  /**
   * Report the run for this pull request, at the checked-out HEAD (a headless Familiar on a
   * `workflow_dispatch`, whose event file names no pull request).
   */
  pr?: number;
}

export async function test(io: Io, files: string[], opts: TestOptions): Promise<number> {
  const quiet = !!opts.quiet;
  const { server, token } = await resolveAuth({ server: opts.server, env: io.env, path: io.credentialsPath });
  if (!token) {
    // On save (quiet) stay silent-ish: a hook shouldn't fail every save before you've logged in.
    io.err("rr: not logged in to RepoRealm (run `rr login`); tests were not reported.");
    return quiet ? EXIT.ok : EXIT.usage;
  }
  const root = await repoRoot(io.cwd);
  let changed: string | undefined;
  if (opts.changed) {
    const rel = toRepoPath(root, opts.changed, io.cwd);
    if (!rel) {
      io.err(`rr: ${opts.changed} is outside this repository.`);
      return EXIT.usage;
    }
    changed = rel;
  }
  const repo = await repoName(root);
  const json = opts.fromJson ?? (await runVitest({ root, files, changed, quiet }));
  const { testFiles, results } = toResults(json, root);
  if (testFiles.length === 0) {
    if (!quiet) io.out("No tests ran, so there is nothing to report.");
    return EXIT.ok;
  }
  let ci = opts.ci ? await ciContext(io.env) : {};
  if (opts.pr && ci.prNumber !== opts.pr) {
    const head = await headSha(root);
    ci = { commitSha: head, prNumber: opts.pr, prHeadSha: head };
  }
  const run = {
    repo,
    runId: randomUUID(),
    commitSha: ci.commitSha ?? (await headSha(root)),
    ...(ci.prNumber ? { prNumber: ci.prNumber } : {}),
    ...(ci.prHeadSha ? { prHeadSha: ci.prHeadSha } : {}),
    runAt: Date.now(),
    testFiles,
    results,
  };
  const parsed = TestRunSchema.safeParse(run);
  if (!parsed.success) {
    io.err(`rr: couldn't build a valid Test_Run: ${issuesOf(parsed.error).join("; ")}`);
    return EXIT.usage;
  }
  const failed = results.filter((r) => r.status === "fail").length;
  try {
    const res = await request<{ skippedFiles?: string[] }>("POST", `${server}/api/test-runs`, parsed.data, token, io.http);
    if (!quiet) {
      io.out(failed ? `Reported ${results.length} tests to RepoRealm: ${failed} failing (Ghosts in ${repo}).` : `Reported ${results.length} tests to RepoRealm: all passing.`);
      if (res.skippedFiles?.length) io.out(`Skipped (a newer run already covered them): ${res.skippedFiles.join(", ")}`);
    }
  } catch (err) {
    io.err(`rr: couldn't report the test run: ${(err as Error).message}`);
    if (failed) return EXIT.failed;
    return err instanceof HttpError && err.status === 0 ? EXIT.network : EXIT.usage;
  }
  return failed ? EXIT.failed : EXIT.ok;
}

/* ---------------- rr lint ---------------- */

export async function lint(io: Io, files: string[], opts: { server?: string; quiet?: boolean; linter?: Linter; counts?: Map<string, number> }): Promise<number> {
  const quiet = !!opts.quiet;
  const { server, token } = await resolveAuth({ server: opts.server, env: io.env, path: io.credentialsPath });
  if (!token) {
    io.err("rr: not logged in to RepoRealm (run `rr login`); lint results were not reported.");
    return quiet ? EXIT.ok : EXIT.usage;
  }
  const root = await repoRoot(io.cwd);
  const repo = await repoName(root);
  const targets = files.length
    ? files.map((f) => toRepoPath(root, f, io.cwd)).filter((f): f is string => !!f && LINTABLE.test(f))
    : (await trackedFiles(root)).filter((f) => LINTABLE.test(f));
  if (targets.length === 0) return EXIT.ok;
  const counts = opts.counts ?? (await runLinter(root, targets, opts.linter));
  const run = { repo, runId: randomUUID(), commitSha: await headSha(root), runAt: Date.now(), files: [...counts].map(([path, errorCount]) => ({ path, errorCount })) };
  const parsed = LintRunSchema.safeParse(run);
  if (!parsed.success) {
    io.err(`rr: couldn't build a valid Lint_Run: ${issuesOf(parsed.error).join("; ")}`);
    return EXIT.usage;
  }
  const errors = [...counts.values()].reduce((a, b) => a + b, 0);
  try {
    await request("POST", `${server}/api/lint-runs`, parsed.data, token, io.http);
    if (!quiet) io.out(errors ? `Reported ${errors} lint errors in ${[...counts.values()].filter(Boolean).length} files (Spike Traps).` : `Reported ${counts.size} clean files.`);
  } catch (err) {
    io.err(`rr: couldn't report the lint run: ${(err as Error).message}`);
    return errors ? EXIT.failed : err instanceof HttpError && err.status === 0 ? EXIT.network : EXIT.usage;
  }
  return errors ? EXIT.failed : EXIT.ok;
}

/* ---------------- rr stream ---------------- */

export interface StreamCommandOptions {
  server?: string;
  title?: string;
  /** Tests: a fake socket, quieter limits, no signal handlers, captured output. */
  run?: Partial<Pick<StreamRunOptions, "connect" | "limits" | "signals" | "stdout" | "stderr">>;
}

/**
 * `rr stream [--title <t>] -- <command…>` (Requirement 32): run the command here and share its
 * output, redacted, with your Room. Exits with the command's exit code.
 */
export async function stream(io: Io, argv: string[], opts: StreamCommandOptions): Promise<number> {
  if (argv.length === 0) {
    io.err("rr: say which command to stream, e.g. `rr stream -- pnpm build`.");
    return EXIT.usage;
  }
  if (argv.length === 1 && /\s/.test(argv[0]!.trim())) {
    io.err(`rr: \`${argv[0]}\` is one word with spaces in it. Pass the command as separate words (\`rr stream -- pnpm build\`), or run a shell for a command line: \`rr stream -- sh -c "${argv[0]}"\`.`);
    return EXIT.usage;
  }
  const { server, token } = await resolveAuth({ server: opts.server, env: io.env, path: io.credentialsPath });
  // Outside a repository every absolute path is redacted (the working directory stands in as the root).
  const root = await repoRoot(io.cwd).catch(() => io.cwd);
  const repo = await repoName(root).catch(() => undefined);
  const title = scrub((opts.title?.trim() || argv.join(" ")).replace(/\p{Cc}/gu, " "), root, STREAM_TITLE_MAX) || "a command";
  return runStream({ argv, title, cwd: io.cwd, root, env: io.env, server, token, repo, log: io.err, ...opts.run });
}

/* ---------------- rr note ---------------- */

export type NoteStatus = "working" | "blocked" | "done";
export const NOTE_STATUSES: readonly NoteStatus[] = ["working", "blocked", "done"];

/**
 * `rr note <text>` (Requirement 49.3): your Familiar says one short line in the world, through
 * the same route as MCP `report_progress`. Kiro's Stop hook uses it to say "done". The line is
 * scrubbed first (secrets, absolute paths, 80 characters; architecture rule 9), and it changes
 * nothing but the bubble.
 */
export async function note(io: Io, words: string[], opts: { server?: string; status?: string; quiet?: boolean }): Promise<number> {
  // In a hook (quiet) a note nobody can see must never fail the agent's turn.
  const miss = (code: number, message: string): number => {
    if (opts.quiet) return EXIT.ok;
    io.err(`rr: ${message}`);
    return code;
  };
  if (opts.status !== undefined && !(NOTE_STATUSES as readonly string[]).includes(opts.status)) {
    io.err("rr: --status must be working, blocked, or done");
    return EXIT.usage;
  }
  const root = await repoRoot(io.cwd).catch(() => io.cwd);
  const message = scrub(words.join(" ").replace(/\p{Cc}+/gu, " ").trim(), root);
  const body = MCP_TOOL_SCHEMAS.report_progress.safeParse({ message, ...(opts.status ? { status: opts.status } : {}) });
  if (!body.success) {
    io.err("rr: say what to note, e.g. `rr note \"Tests are green\"`.");
    return EXIT.usage;
  }
  const { server, token } = await resolveAuth({ server: opts.server, env: io.env, path: io.credentialsPath });
  if (!token) return miss(EXIT.usage, "not logged in to RepoRealm (run `rr login`); the note wasn't shown.");
  try {
    const res = await request<{ ok: boolean; message?: string }>("POST", `${server}/api/mcp/report_progress`, body.data, token, { attempts: 2, ...io.http });
    if (!res.ok) return miss(EXIT.usage, res.message ?? "the note wasn't shown.");
    if (!opts.quiet) io.out("Your Familiar passed it on.");
    return EXIT.ok;
  } catch (err) {
    return miss(err instanceof HttpError && err.status === 0 ? EXIT.network : EXIT.usage, `couldn't send the note: ${(err as Error).message}`);
  }
}

/* ---------------- rr familiar ---------------- */

export async function familiar(io: Io, opts: { server?: string; agent?: string }): Promise<number> {
  const { server, token } = await resolveAuth({ server: opts.server, env: io.env, path: io.credentialsPath });
  if (!token) {
    io.err("rr: not logged in to RepoRealm. Run `rr login` first.");
    return EXIT.usage;
  }
  const root = await repoRoot(io.cwd);
  const repo = await repoName(root);
  const agent = (opts.agent ?? io.env.RR_ACP_AGENT)?.split(" ").filter(Boolean);
  const bridge = new FamiliarBridge({ server, token, repo, cwd: root, agent, log: io.out });
  try {
    await bridge.start();
  } catch (err) {
    io.err(`rr: ${(err as Error).message}`);
    await bridge.stop();
    return err instanceof AgentMissingError ? EXIT.usage : EXIT.network;
  }
  io.out("Your Familiar is in the world. Summon it onto a Ghost, Gremlin, or Merge Lich (F), or type a prompt here. Ctrl+C to stop.");
  const stop = () => void bridge.stop();
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  await bridge.finished;
  return EXIT.ok;
}
