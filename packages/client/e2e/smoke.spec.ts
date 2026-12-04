import { expect, test, type Page } from "@playwright/test";

/**
 * Every Area of the Demo_Realm at night (22:00) and midday (12:00), offline, stepped by
 * hand through `window.__step` (headless Chrome throttles timers). Fails on any page error.
 * Requirements 18.1, 20.3.
 */

declare global {
  interface Window {
    __areas: () => string[];
    __step: (n?: number, dt?: number) => void;
    __act: (a: unknown) => void;
    __ui: { getState: () => { connection: string; areaId: string; setSettings: (s: Record<string, unknown>) => void } };
    __game: { ready: boolean; areaId: string; state: { entities: Map<string, unknown>; hour: number } };
  }
}

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(`console.error: ${m.text()}`);
  });
  return errors;
}

test("every Area renders at 22:00 and 12:00 without errors", async ({ page }, info) => {
  const errors = collectErrors(page);
  await page.addInitScript(() => localStorage.setItem("reporealm.tourDone", "1"));
  await page.goto("/?offline=1&guest=1");
  await page.waitForFunction(() => window.__game?.ready && window.__ui.getState().connection === "offline", null, { timeout: 90_000 });
  const areas = await page.evaluate(() => window.__areas());
  expect(areas.length).toBeGreaterThan(5);

  for (const areaId of areas) {
    await page.evaluate((id) => {
      window.__act({ type: "debug:travel", areaId: id });
      window.__step(10);
    }, areaId);
    await expect.poll(() => page.evaluate(() => window.__game.areaId)).toBe(areaId);
    for (const hour of [22, 12]) {
      const state = await page.evaluate((h) => {
        window.__ui.getState().setSettings({ clock: "fixed", fixedHour: h });
        window.__step(30);
        return { hour: window.__game.state.hour, entities: window.__game.state.entities.size };
      }, hour);
      expect(state.hour).toBeCloseTo(hour, 1);
      expect(state.entities, `${areaId} has no entities`).toBeGreaterThan(0);
      await info.attach(`${areaId}@${hour}`, { body: await page.screenshot(), contentType: "image/png" });
    }
  }
  expect(errors).toEqual([]);
});

test("the Demo_Realm's moments (the tour's Show me buttons) play through offline", async ({ page }) => {
  const errors = collectErrors(page);
  // The guided tour would start by itself; these steps drive the moments directly.
  await page.addInitScript(() => localStorage.setItem("reporealm.tourDone", "1"));
  await page.goto("/?offline=1&guest=1");
  await page.waitForFunction(() => window.__game?.ready, null, { timeout: 90_000 });
  const play = (step: number) =>
    page.evaluate((s) => {
      window.__act({ type: "demo", step: s });
      window.__step(240);
    }, step);
  for (let step = 0; step <= 6; step++) await play(step);
  await expect.poll(() => page.evaluate(() => window.__game.areaId)).toMatch(/^forest:/);
  // v2: the map, asking to join, and a Meet's Join_Card.
  await page.keyboard.press("Escape");
  await play(7);
  await expect(page.getByRole("dialog", { name: "Realm Map" })).toContainText("The Haunted Tavern");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("dialog", { name: "Realm Map" })).toBeHidden();
  await play(8);
  await expect.poll(() => page.evaluate(() => window.__game.areaId)).toMatch(/^tavern:/);
  await play(9);
  await expect(page.getByRole("alertdialog")).toContainText("Mira Vex is gathering people");
  await page.keyboard.press("y");
  await expect(page.getByRole("alertdialog")).toBeHidden();
  expect(errors).toEqual([]);
});
