import { Command } from "commander";
import { EXIT, familiar, lint, login, logout, test, type Io } from "./commands.ts";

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
  .command("familiar")
  .description("Bring your Kiro agent into the world as a Familiar (runs `kiro-cli acp` here)")
  .option("--agent <command>", "the ACP agent to run (default: kiro-cli acp)")
  .action(async (o: { agent?: string }) => {
    code = await familiar(io, { server: server(), ...o });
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
