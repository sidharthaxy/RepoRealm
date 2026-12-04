import { defineConfig } from "vitest/config";

/** A remote test database (Neon) is a few hundred milliseconds a query away: give its tests more time (see `slow` in the server's test harness). */
const dbUrl = process.env.TEST_DATABASE_URL ?? "";
const dbScale = Number(process.env.DB_TIME_SCALE) || (dbUrl && !/@(localhost|127\.0\.0\.1)[:/]/.test(dbUrl) ? 20 : 1);

/** One Vitest run for the whole workspace: unit, property, and integration tests per package. */
export default defineConfig({
  test: {
    projects: [
      { test: { name: "shared", root: "packages/shared", include: ["test/**/*.test.ts"], environment: "node" } },
      // Database tests need TEST_DATABASE_URL (they are skipped without it); the schema is migrated first.
      { test: { name: "server", root: "packages/server", include: ["test/**/*.test.ts"], environment: "node", globalSetup: ["test/globalSetup.ts"], testTimeout: 30_000 * dbScale, hookTimeout: 10_000 * dbScale, fileParallelism: false } },
      { test: { name: "cli", root: "packages/cli", include: ["test/**/*.test.ts"], environment: "node" } },
      { test: { name: "mcp-server", root: "packages/mcp-server", include: ["test/**/*.test.ts"], environment: "node" } },
      { test: { name: "client", root: "packages/client", include: ["test/**/*.test.ts"], environment: "node" } },
    ],
  },
});
