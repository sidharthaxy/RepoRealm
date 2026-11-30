/**
 * Forwards GitHub webhooks from the smee.io channel in packages/server/.env (SMEE_URL) to the
 * local server, for development: `pnpm --filter @reporealm/server webhooks`.
 */
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import SmeeClient from "smee-client";

const envPath = fileURLToPath(new URL("../.env", import.meta.url));
if (existsSync(envPath)) process.loadEnvFile(envPath);
const source = process.env.SMEE_URL;
if (!source) {
  console.error("SMEE_URL isn't set. Run `pnpm --filter @reporealm/server setup:github-app` first.");
  process.exit(2);
}
const target = `${(process.env.SERVER_URL ?? "http://localhost:8787").replace(/\/$/, "")}/webhooks/github`;
const client = new SmeeClient({ source, target, logger: console });
await client.start();
console.log(`Forwarding ${source} → ${target}`);
