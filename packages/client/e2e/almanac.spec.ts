import { expect, test } from "@playwright/test";

/**
 * Tasks 53.1–53.2: a Guest presses K and the Almanac shows the Hollowmere demo calendar;
 * Esc closes it; Settings has a Calendar section; Google's script never loads for a Guest.
 * Requirement 36.3, 36.7.
 */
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
  await expect(calendar.getByRole("checkbox", { name: /Share when I'm busy/ })).toBeDisabled();

  expect(google).toEqual([]);
  expect(errors).toEqual([]);
});
