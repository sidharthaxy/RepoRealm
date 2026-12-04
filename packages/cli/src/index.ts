import { Command } from "commander";
import { EXIT, familiar, lint, login, logout, note, stream, test, type Io } from "./commands.ts";
import { headless } from "./headless.ts";

/** `rr`: the RepoRealm CLI (Requirement 17). */
const io: Io = { out: (s) => console.log(s), err: (s) => console.error(s), cwd: process.env.INIT_CWD ?? process.cwd(), env: process.env };

const program = new Command()
  .name("rr")
  .description("Report test and lint runs to RepoRealm, so failing tests rise as Ghosts in your team's Crypt.")
  .option("--server <url>", "RepoRealm server (default: saved login, RR_SERVER_URL, or http://localhost:8787)");

let code: number = EXIT.ok;
const server = () => program.opts<{ server?: string }>().server;

program
  .command("login")
  .description("Connect this machine to your Realm (opens a code to approve in the browser)")
  .action(async () => {
    code = await login(io, { server: server() });
  });

program
  .command("logout")
  .description("Revoke this machine's token and forget it")
  .action(async () => {
    code = await logout(io, { server: server() });
  });

program
  .command("test")
  .description("Run Vitest and report the results")
  .argument("[files...]", "test files to run (default: all)")
  .option("--changed <file>", "run only the tests related to this saved file")
  .option("--ci", "read the pull request number and head SHA from GitHub Actions")
  .option("--quiet", "print nothing but errors (for editor hooks)")
  .action(async (files: string[], o: { changed?: string; ci?: boolean; quiet?: boolean }) => {
    code = await test(io, files, { server: server(), ...o });
  });

program
  .command("lint")
  .description("Run ESLint (or oxlint) and report error counts as Spike Traps")
  .argument("[files...]", "files to lint (default: every tracked source file)")
  .option("--linter <name>", "eslint or oxlint (default: whichever is installed)")
  .option("--quiet", "print nothing but errors (for editor hooks)")
  .action(async (files: string[], o: { linter?: "eslint" | "oxlint"; quiet?: boolean }) => {
    if (o.linter && o.linter !== "eslint" && o.linter !== "oxlint") {
      io.err("rr: --linter must be eslint or oxlint");
      code = EXIT.usage;
      return;
    }
    code = await lint(io, files, { server: server(), ...o });
  });

program
  .command("stream")
  .description("Run a command and share its live output (secrets redacted) with your Room: rr stream -- pnpm build")
  .usage("[--title <t>] -- <command...>")
  .argument("<command...>", "the command and its arguments, after `--` (for a shell command line: -- sh -c \"…\")")
  .option("--title <t>", "what viewers see instead of the command (120 characters at most)")
  .showHelpAfterError("(put the command after --, e.g. rr stream -- pnpm build --watch)")
  .action(async (argv: string[], o: { title?: string }) => {
    code = await stream(io, argv, { server: server(), title: o.title });
  });

program
  .command("note")
  .description("Your Familiar says one short line in the world, e.g. rr note \"Tests are green\" --status done")
  .argument("<text...>", "what to say (80 characters at most; secrets and absolute paths are removed)")
  .option("--status <status>", "working, blocked, or done")
  .option("--quiet", "print nothing and never fail when there is no login, server, or Familiar (for agent hooks)")
  .action(async (words: string[], o: { status?: string; quiet?: boolean }) => {
    code = await note(io, words, { server: server(), ...o });
  });

program
  .command("familiar")
  .description("Bring your Kiro agent into the world as a Familiar (runs `kiro-cli acp` here)")
  .option("--agent <command>", "the ACP agent to run (default: kiro-cli acp)")
  .option("--headless", "no terminal: one target, one agent turn, then run its tests (for CI)")
  .option("--target <kind>", "headless target: lich, ghost, or gremlin")
  .option("--pr <n>", "headless: the pull request whose Merge Lich to fight", Number)
  .option("--test <testId>", "headless: the Ghost to fix")
  .option("--issue <n>", "headless: the Gremlin (issue) to fix", Number)
  .option("--allow <regex>", "headless: allow shell commands that match the whole regex, with no ; && | ` $( > < (repeatable)", (v: string, prev: string[] = []) => [...prev, v])
  .option("--timeout-min <m>", "headless: stop the agent after this many minutes (default 20)", Number)
  .action(async (o: { agent?: string; headless?: boolean; target?: string; pr?: number; test?: string; issue?: number; allow?: string[]; timeoutMin?: number }) => {
    const { headless: isHeadless, target, pr, test: testId, issue, allow, timeoutMin, agent } = o;
    if (!isHeadless) {
      if ([target, pr, testId, issue, allow, timeoutMin].some((v) => v !== undefined)) {
        io.err("rr: --target, --pr, --test, --issue, --allow, and --timeout-min need --headless");
        code = EXIT.usage;
        return;
      }
      code = await familiar(io, { server: server(), agent });
      return;
    }
    if (target !== undefined && target !== "lich" && target !== "ghost" && target !== "gremlin") {
      io.err("rr: --target must be lich, ghost, or gremlin");
      code = EXIT.usage;
      return;
    }
    code = await headless(io, { server: server(), agent, target, pr, test: testId, issue, allow, timeoutMin });
  });

program.exitOverride();
try {
  await program.parseAsync(process.argv);
} catch (err) {
  const e = err as { code?: string; exitCode?: number; message?: string };
  if (e.code === "commander.helpDisplayed" || e.code === "commander.version") code = EXIT.ok;
  else if (e.code?.startsWith("commander.")) code = EXIT.usage;
  else {
    io.err(`rr: ${e.message ?? String(err)}`);
    code = EXIT.usage;
  }
}
process.exitCode = code;
