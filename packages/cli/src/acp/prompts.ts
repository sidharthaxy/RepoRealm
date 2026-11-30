import type { SummonTarget } from "@reporealm/shared";

/**
 * What a summon asks the agent to do (Requirement 15.6). Each prompt is about one enemy,
 * says how to prove it's fixed, and ends with the MCP reminder from the design.
 */
const END = "Use the reporealm MCP tools to report progress.";

/**
 * Test names, failure messages, and issue titles come from repository content anyone with push
 * access controls: one line, no control characters or backticks (they would close the prompt's
 * code spans), clipped.
 */
export function untrusted(s: string, n = 200): string {
  // eslint-disable-next-line no-control-regex
  const one = s.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, " ").replace(/`/g, "'").replace(/\s+/g, " ").trim();
  return one.length <= n ? one : `${one.slice(0, n - 1)}…`;
}

/** A file path the agent may paste into a shell command: path characters only. */
const pathArg = (s: string) => untrusted(s, 200).replace(/[^\w@./+-]/g, "");

/**
 * @param rr how to run the RepoRealm CLI from this repository (the bridge passes the command
 * it was started with, so it works in repositories that don't have an `rr` script).
 */
export function promptFor(t: SummonTarget, rr = "pnpm rr"): string {
  switch (t.kind) {
    case "ghost": {
      const name = untrusted(t.testId.split(" > ").slice(1).join(" > ") || t.testId);
      const file = pathArg(t.testFile);
      return [
        `A test is failing in ${untrusted(t.repo, 100)}: "${name}" in ${file}.`,
        `The failure: ${untrusted(t.message, 600)}`,
        `Find out why and fix the code (not the test, unless the test is wrong). Keep the change small.`,
        `When you think it's fixed, run \`${rr} test --changed ${file}\` to report the result.`,
        END,
      ].join("\n");
    }
    case "gremlin":
      return [
        `Issue #${t.number} in ${untrusted(t.repo, 100)}: "${untrusted(t.title)}".`,
        t.labels.length ? `Labels: ${t.labels.slice(0, 20).map((l) => untrusted(l, 50)).join(", ")}.` : "",
        t.url ? `Read it at ${untrusted(t.url, 300).replace(/\s/g, "")}.` : "",
        `Start in ${pathArg(t.room) || "the repository root"}. Make a focused change that resolves it and run the relevant tests with \`${rr} test\`.`,
        `Don't close the issue or push; a person reviews and closes it.`,
        END,
      ]
        .filter(Boolean)
        .join("\n");
    case "lich":
      return [
        `Pull request #${t.pr} in ${untrusted(t.repo, 100)} ("${untrusted(t.title)}") has ${t.failing.length} failing test${t.failing.length === 1 ? "" : "s"}:`,
        ...t.failing.slice(0, 20).map((id) => `- ${untrusted(id)}`),
        `Fix them one at a time. After each fix, run \`${rr} test --changed <file>\`. If you commit, call apply_commit_damage with the commit SHA.`,
        END,
      ].join("\n");
  }
}
