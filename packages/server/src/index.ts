import { FixtureGoogle, RealGoogle } from "./auth/google.ts";
import { existsSync } from "node:fs";
import { createServer } from "node:http";
import { pino } from "pino";
import { DeviceFlow, LoginCodes } from "./auth/device.ts";
import { TokenService } from "./auth/tokens.ts";
import { createDb } from "./db.ts";
import { loadEnv } from "./env.ts";
import type { GitHubApi } from "./github/api.ts";
import { FixtureGitHub } from "./github/fixture.ts";
import { AppGitHub } from "./github/octokit.ts";
import { createApp } from "./http/app.ts";
import { Realms } from "./realms/Realms.ts";
import { attachRealtime } from "./realtime.ts";

// Local development reads packages/server/.env (git-ignored); hosts set real env vars.
if (process.env.NODE_ENV !== "production" && existsSync(".env")) process.loadEnvFile(".env");

const env = loadEnv();
const log = pino({ level: env.LOG_LEVEL });
const tokens = new TokenService(env.JWT_SECRET);
const db = env.DATABASE_URL ? createDb(env.DATABASE_URL) : null;
const gh: GitHubApi | null = env.github ? new AppGitHub(env.github, env.MIRROR_DIR) : env.githubFixture ? new FixtureGitHub(undefined, env.SERVER_URL) : null;
if (gh instanceof FixtureGitHub && env.GITHUB_FIXTURE_LOGIN) gh.defaultLogin = env.GITHUB_FIXTURE_LOGIN;
// Debug actions (teleport, jump to an Area) exist for development and tests only.
const google = env.google ? new RealGoogle(env.google) : env.googleFixture ? new FixtureGoogle(env.SERVER_URL) : null;
const realms = new Realms({ db, gh, log, allowDebug: env.NODE_ENV !== "production" });
const app = createApp({ env, tokens, realms, log, db, gh, google, device: new DeviceFlow(), loginCodes: new LoginCodes() });
const http = createServer(app);
const io = attachRealtime(http, { env, tokens, realms, db, log });

realms.start();
http.listen(env.PORT, () =>
  log.info({ port: env.PORT, origins: env.origins, env: env.NODE_ENV, github: gh?.kind ?? "off", database: db ? "on" : "off" }, "RepoRealm server listening"),
);
if (!db || !gh) log.warn("GitHub Realms are off: set DATABASE_URL and the GitHub App settings (or GITHUB_FIXTURE=1). Guests can still play the Demo Realm.");

function shutdown(signal: string) {
  log.info({ signal }, "shutting down");
  void realms.stop();
  io.close();
  http.close(() => {
    void db?.$disconnect().finally(() => process.exit(0));
  });
  setTimeout(() => process.exit(0), 3000).unref();
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
