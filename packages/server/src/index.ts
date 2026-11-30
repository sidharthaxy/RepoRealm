import { createServer } from "node:http";
import { pino } from "pino";
import { TokenService } from "./auth/tokens.ts";
import { loadEnv } from "./env.ts";
import { createApp } from "./http/app.ts";
import { attachRealtime } from "./realtime.ts";
import { RealmRuntime } from "./runtime/RealmRuntime.ts";

const env = loadEnv();
const log = pino({ level: env.LOG_LEVEL });
const tokens = new TokenService(env.JWT_SECRET);
// Debug actions (teleport, jump to an Area) exist for development and tests only.
const runtime = new RealmRuntime(undefined, { allowDebug: env.NODE_ENV !== "production" });
const app = createApp({ env, tokens, runtime, log });
const http = createServer(app);
const io = attachRealtime(http, { env, tokens, runtime, log });

runtime.start();
http.listen(env.PORT, () => log.info({ port: env.PORT, origins: env.origins, env: env.NODE_ENV }, "RepoRealm server listening"));

function shutdown(signal: string) {
  log.info({ signal }, "shutting down");
  runtime.stop();
  io.close();
  http.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
