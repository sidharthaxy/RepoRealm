#!/usr/bin/env node
// Runs the TypeScript CLI through tsx, so `rr` works from a checkout without a build step.
// Signals are forwarded, so stopping this process stops the CLI (and `rr familiar`'s agent).
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const tsx = join(dirname(require.resolve("tsx/package.json")), "dist", "cli.mjs");
const child = spawn(process.execPath, [tsx, join(here, "..", "src", "index.ts"), ...process.argv.slice(2)], { stdio: "inherit" });
for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(sig, () => child.kill(sig));
child.on("exit", (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
