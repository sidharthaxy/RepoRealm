import { defineConfig } from "vitest/config";

/** One Vitest run for the whole workspace: unit, property, and integration tests per package. */
export default defineConfig({
  test: {
    projects: [
      { test: { name: "shared", root: "packages/shared", include: ["test/**/*.test.ts"], environment: "node" } },
      { test: { name: "server", root: "packages/server", include: ["test/**/*.test.ts"], environment: "node" } },
    ],
  },
});
