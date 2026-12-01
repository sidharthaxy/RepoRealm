import { expect, test, type Page } from "@playwright/test";

/**
 * Tasks 53.1–53.3: a Guest presses K and the Almanac shows the Hollowmere demo calendar;
 * Esc closes it; Settings has a Calendar section; Google's script never loads for a Guest.
 * The Hall's wall calendar opens the Almanac, and busy sharing puts "In a meeting until …"
 * on the Guest's card. Requirement 36.3, 36.5, 36.7.
 */

type Win = {
  __game: { state: { selfId: string; entities: Map<string, { busy?: number }>; layout: { backWalls: { decor: { kind: string; at: number; width: number }[] }[] } } };
  __ui: { getState: () => { calendar: Record<string, unknown>; set: (p: Record<string, unknown>) => void } };
  __act: (a: unknown) => void;
  __step: (n?: number) => void;
};

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(`console.error: ${m.text()}`);
  });
  return errors;
}
test("a Guest opens the demo Almanac with K, and Settings has a Calendar section", async ({ page }) => {
  const errors: string[] = [];
  const google: string[] = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(`console.error: ${m.text()}`);
  });
  page.on("request", (r) => {
    if (/accounts\.google\.com|googleapis\.com/.test(r.url())) google.push(r.url());
  });

  await page.goto("/?offline=1&guest=1");
  await page.waitForFunction(() => (window as unknown as { __game?: { ready?: boolean } }).__game?.ready, null, { timeout: 90_000 });

  await page.keyboard.press("k");
  const almanac = page.getByRole("dialog", { name: "Almanac" });
  await expect(almanac).toBeVisible();
  await expect(almanac).toContainText("Demo calendar · Hollowmere Inc.");
  for (const title of ["Stand-up", "Pairing on the tokens Ghost", "Lich post-mortem", "Focus time", "Kiroween demo rehearsal"]) await expect(almanac).toContainText(title);
  const links = await almanac.locator("a").evaluateAll((as) => as.map((a) => ({ https: (a.getAttribute("href") ?? "").startsWith("https://"), target: a.getAttribute("target"), rel: a.getAttribute("rel") })));
  expect(links.length).toBeGreaterThan(5);
  for (const link of links) expect(link).toEqual({ https: true, target: "_blank", rel: "noreferrer" });

  await page.keyboard.press("Escape");
  await expect(almanac).toBeHidden();

  await page.keyboard.press("Escape");
  const calendar = page.getByRole("dialog", { name: "Settings" }).getByRole("group", { name: "Calendar" });
  await expect(calendar).toContainText("Guests see the Hollowmere demo calendar.");
  await expect(calendar.getByRole("checkbox", { name: /Meeting reminders/ })).toBeChecked();
  const share = calendar.getByRole("checkbox", { name: /Share when I'm busy/ });
  await expect(share).toBeEnabled();
  await expect(share).not.toBeChecked();

  expect(google).toEqual([]);
  expect(errors).toEqual([]);
});

test("the Hall's wall calendar opens the Almanac, and a Guest who shares busy shows 'In a meeting until …'", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto("/?offline=1&guest=1");
  await page.waitForFunction(() => (window as unknown as { __game?: { ready?: boolean } }).__game?.ready, null, { timeout: 90_000 });

  // Stand in front of the wall calendar and press E.
  const spot = await page.evaluate(() => {
    const w = window as unknown as Win;
    const d = w.__game.state.layout.backWalls.flatMap((b) => b.decor).find((x) => x.kind === "calendar")!;
    return { x: d.at + d.width / 2, y: 0.5 };
  });
  await page.evaluate((p) => {
    const w = window as unknown as Win;
    w.__act({ type: "debug:teleport", x: p.x, y: p.y });
    w.__step(10);
  }, spot);
  await expect(page.getByRole("button", { name: "Read the Almanac" })).toBeVisible();
  await page.keyboard.press("e");
  const almanac = page.getByRole("dialog", { name: "Almanac" });
  await expect(almanac).toBeVisible();
  await expect(almanac).toContainText("Demo calendar · Hollowmere Inc.");
  await page.keyboard.press("Escape");
  await expect(almanac).toBeHidden();

  // A meeting running now, then the switch on: only "busy until" reaches the (local) host.
  const until = await page.evaluate(() => {
    const ui = (window as unknown as Win).__ui;
    const now = Date.now();
    const end = now + 30 * 60_000;
    ui.getState().set({ calendar: { ...ui.getState().calendar, events: [{ id: "e2e-sync", title: "Sync with Rowan", start: now - 60_000, end, allDay: false, htmlLink: null, joinUrl: null, kind: "default", free: false }] } });
    return end;
  });
  const selfBusy = () =>
    page.evaluate(() => {
      const w = window as unknown as Win;
      w.__step(2);
      return w.__game.state.entities.get(w.__game.state.selfId)?.busy ?? null;
    });
  await page.keyboard.press("Escape");
  const share = page.getByRole("dialog", { name: "Settings" }).getByRole("group", { name: "Calendar" }).getByRole("checkbox", { name: /Share when I'm busy/ });
  await share.check();
  await expect.poll(selfBusy).toBe(until);

  await page.keyboard.press("Escape");
  await page.keyboard.press("c");
  const card = page.getByRole("dialog", { name: "Your Adventurer Card" });
  const shown = await page.evaluate((t) => new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(t), until);
  await expect(card).toContainText(`In a meeting until ${shown}`);
  await expect(card).not.toContainText("Rowan");

  // Sharing off clears it.
  await page.keyboard.press("Escape");
  await expect(card).toBeHidden();
  await page.keyboard.press("Escape");
  await share.uncheck();
  await expect.poll(selfBusy).toBeNull();
  expect(errors).toEqual([]);
});
