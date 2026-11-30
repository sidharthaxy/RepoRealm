import type { SummonTarget } from "@reporealm/shared";

/**
 * What a summon asks the agent to do (Requirement 15.6). Each prompt is about one enemy,
 * says how to prove it's fixed, and ends with the MCP reminder from the design.
 */
const END = "Use the reporealm MCP tools to report progress.";

/**
 * @param rr how to run the RepoRealm CLI from this repository (the bridge passes the command
 * it was started with, so it works in repositories that don't have an `rr` script).
 */
export function promptFor(t: SummonTarget, rr = "pnpm rr"): string {
  switch (t.kind) {
    case "ghost": {
      const name = t.testId.split(" > ").slice(1).join(" > ") || t.testId;
      return [
        `A test is failing in ${t.repo}: "${name}" in ${t.testFile}.`,
        `The failure: ${t.message.slice(0, 600)}`,
        `Find out why and fix the code (not the test, unless the test is wrong). Keep the change small.`,
        `When you think it's fixed, run \`${rr} test --changed ${t.testFile}\` to report the result.`,
        END,
      ].join("\n");
    }
    case "gremlin":
      return [
        `Issue #${t.number} in ${t.repo}: "${t.title}".`,
        t.labels.length ? `Labels: ${t.labels.join(", ")}.` : "",
        t.url ? `Read it at ${t.url}.` : "",
        `Start in ${t.room || "the repository root"}. Make a focused change that resolves it and run the relevant tests with \`${rr} test\`.`,
        `Don't close the issue or push; a person reviews and closes it.`,
        END,
      ]
        .filter(Boolean)
        .join("\n");
    case "lich":
      return [
        `Pull request #${t.pr} in ${t.repo} ("${t.title}") has ${t.failing.length} failing test${t.failing.length === 1 ? "" : "s"}:`,
        ...t.failing.slice(0, 20).map((id) => `- ${id}`),
        `Fix them one at a time. After each fix, run \`${rr} test --changed <file>\`. If you commit, call apply_commit_damage with the commit SHA.`,
        END,
      ].join("\n");
  }
}
