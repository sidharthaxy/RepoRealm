import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

/**
 * Database tests run against TEST_DATABASE_URL (locally: `sh scripts/dev-db.sh start`, then
 * postgresql://reporealm@localhost:5433/reporealm_test; in CI a Postgres service). The schema
 * is migrated once here; each test file empties the tables it uses.
 */
export default function setup(): void {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) return;
  const cwd = fileURLToPath(new URL("..", import.meta.url));
  execFileSync("./node_modules/.bin/prisma", ["migrate", "deploy"], { cwd, env: { ...process.env, DATABASE_URL: url, DIRECT_URL: url }, stdio: "pipe" });
}
