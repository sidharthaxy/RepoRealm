import { defineConfig } from "@playwright/test";

// The normal dev port: locally a running `pnpm dev` is reused (Vite allows one dev server per project).
const PORT = 5173;

/**
 * Browser smoke tests against the Vite dev server in offline mode (no game server needed).
 * Locally they use the installed Chrome; CI uses Playwright's bundled Chromium.
 */
export default defineConfig({
  testDir: "e2e",
  timeout: 240_000,
  fullyParallel: false,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: `http://localhost:${PORT}`,
    viewport: { width: 1280, height: 760 },
    channel: process.env.CI ? undefined : "chrome",
    launchOptions: { args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] },
  },
  webServer: {
    command: `pnpm exec vite --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
