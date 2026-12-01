// README screenshots of the guest Demo Realm, taken with headless Chrome.
//
//   pnpm dev            # client on :5173 (and `pnpm dev:server` for the online demo)
//   node scripts/screenshots.mjs [--out docs/screenshots] [--url http://localhost:5173] [--only tavern-night,almanac]
//
// --only saves just the named shots (the whole tour still runs, since later shots depend on earlier steps).
// Uses the dev-only debug hooks from packages/client/src/main.tsx (window.__game, __ui, __act),
// so it works against `pnpm dev`, not a production build. Needs Google Chrome installed.
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";

const require = createRequire(new URL("../packages/client/package.json", import.meta.url));
const { chromium } = require("@playwright/test");

const arg = (name, fallback) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const url = arg("--url", "http://localhost:5173");
const out = resolve(arg("--out", "docs/screenshots"));
const only = arg("--only", "");
mkdirSync(out, { recursive: true });

const browser = await chromium.launch({
  channel: "chrome",
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 760 } });
page.on("pageerror", (e) => console.error("pageerror:", e.message));

const sleep = (ms) => page.waitForTimeout(ms);
const act = (a) => page.evaluate((x) => window.__act(x), a);
const settings = (s) => page.evaluate((x) => window.__ui.getState().setSettings(x), s);
const ui = (s) => page.evaluate((x) => window.__ui.getState().set(x), s);
const travel = async (areaId) => {
  await act({ type: "debug:travel", areaId });
  await page.waitForFunction((id) => window.__game.areaId === id, areaId, { timeout: 15_000 });
  await sleep(6000); // the area banner fades and the camera settles
};
const clearToasts = () => page.evaluate(() => window.__ui.getState().set({ toasts: [], streamOffer: null })).catch(() => {});
const shot = async (name) => {
  if (only && !only.split(",").includes(name)) return;
  await clearToasts();
  await sleep(300);
  await page.screenshot({ path: join(out, `${name}.png`) });
  console.log("saved", name);
};

await page.goto(`${url}/?guest=1`);
await page.waitForFunction(() => window.__game?.ready, null, { timeout: 90_000 });
console.log("connection:", await page.evaluate(() => window.__ui.getState().connection));
await settings({ guide: false, muted: true, clock: "fixed", fixedHour: 21 });

// The Haunted Tavern, by night and by day.
await travel("tavern:demo");
await shot("tavern-night");
await settings({ fixedHour: 12 });
await sleep(1500);
await shot("tavern-day");

// A Guild Hall at dusk, as the candles come on.
await settings({ fixedHour: 18.75 });
await travel("hall:frontend");
await shot("guild-hall-dusk");

// The Haunted Forest at night.
await settings({ fixedHour: 22 });
await travel("forest:frontend");
await shot("haunted-forest-night");

// A haunted Crypt: a Ghost rises, then a failing PR summons the Merge Lich.
await travel("crypt:hollowmere-web");
await act({ type: "demo", step: 0 });
await sleep(3500);
await shot("crypt-ghost-night");
await act({ type: "demo", step: 2 });
await sleep(3500);
await shot("crypt-merge-lich");

// The Familiar asks permission (demo guide step 5). The guide stays hidden so the card stands alone.
await act({ type: "demo", step: 4 });
await page.waitForFunction(() => !!window.__ui.getState().permission, null, { timeout: 60_000 }).catch(() => console.warn("no permission request"));
await sleep(800);
await shot("familiar-permission");
await page.keyboard.press("y");
await sleep(1500);

// History Replay: the Crypt as it was a few commits ago, in sepia.
await page.evaluate(() => window.__game.openHistory());
await page.waitForFunction(() => !!window.__ui.getState().history, null, { timeout: 15_000 }).catch(() => console.warn("no history"));
await sleep(1500);
await page.keyboard.press(",");
await page.keyboard.press(",");
await page.keyboard.press(",");
await sleep(2500);
await shot("history-replay");
await page.keyboard.press("h");
await sleep(1500);

// The Almanac (K) over the Tavern.
await travel("tavern:demo");
await page.mouse.move(5, 5);
await page.keyboard.press("k");
await sleep(1500);
await shot("almanac");

await browser.close();
