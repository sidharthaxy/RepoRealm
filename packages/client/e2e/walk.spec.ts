import { expect, test, type Page } from "@playwright/test";

/**
 * Mouse walking, offline: a click walks straight to the spot and leaves a marker; holding
 * the button keeps walking toward the pointer; the keys cancel a mouse walk; clicking
 * someone across the room walks up to them before their card opens. Frames are stepped by
 * hand through `window.__step` (headless Chrome throttles timers).
 */

type Pt = { x: number; y: number };
type W = {
  __step: (n?: number, dt?: number) => void;
  __act: (a: unknown) => void;
  __ui: { getState: () => { panel: { kind: string; personId?: string } | null; setSettings: (s: Record<string, unknown>) => void; set: (p: Record<string, unknown>) => void } };
  __game: {
    ready: boolean;
    me: { x: number; y: number; view: string; flip: boolean; path?: Pt[] };
    grid: { w: number; h: number; solid: ArrayLike<number> };
    state: { layout?: { id: string }; selfId: string; walkMarker?: { x: number; y: number; exact: boolean; doneAt?: number }; entities: Map<string, { id: string; kind: string; guild?: string; x: number; y: number }> };
    renderer: { worldToScreen: (x: number, y: number, z?: number) => Pt; screenToWorld: (cx: number, cy: number) => Pt; pick: (cx: number, cy: number, state: unknown) => string | null };
  };
};

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(`console.error: ${m.text()}`);
  });
  return errors;
}

async function start(page: Page): Promise<void> {
  await page.goto("/?offline=1&guest=1");
  await page.waitForFunction(() => (window as unknown as W).__game?.ready, null, { timeout: 90_000 });
  await page.evaluate(() => {
    const w = window as unknown as W;
    w.__ui.getState().setSettings({ guide: false, muted: true, clock: "fixed", fixedHour: 21 });
    w.__ui.getState().set({ panel: null });
    w.__step(60);
  });
}

const me = (page: Page) => page.evaluate(() => {
  const m = (window as unknown as W).__game.me;
  return { x: m.x, y: m.y, view: m.view, flip: m.flip, path: m.path ? m.path.length : 0 };
});
const marker = (page: Page) => page.evaluate(() => (window as unknown as W).__game.state.walkMarker ?? null);
const step = (page: Page, n: number) => page.evaluate((k) => (window as unknown as W).__step(k), n);
const panel = (page: Page) => page.evaluate(() => (window as unknown as W).__ui.getState().panel);

/** A world direction with at least `len` tiles of open floor ahead of the player, and the canvas pixel `dist` tiles along it. */
async function openFloor(page: Page, len: number, dist: number): Promise<{ dir: Pt; target: Pt; screen: Pt }> {
  const found = await page.evaluate(
    ([len, dist]) => {
      const g = (window as unknown as W).__game;
      const free = (x: number, y: number) => {
        for (const [ox, oy] of [[0, 0], [0.45, 0], [-0.45, 0], [0, 0.45], [0, -0.45]]) {
          const i = Math.floor(x + ox!);
          const j = Math.floor(y + oy!);
          if (i < 0 || j < 0 || i >= g.grid.w || j >= g.grid.h || g.grid.solid[j * g.grid.w + i] === 1) return false;
        }
        return true;
      };
      for (let k = 0; k < 16; k++) {
        const a = (k / 16) * Math.PI * 2;
        const d = { x: Math.cos(a), y: Math.sin(a) };
        let ok = true;
        for (let t = 0.3; t <= len && ok; t += 0.2) ok = free(g.me.x + d.x * t, g.me.y + d.y * t);
        if (!ok) continue;
        const target = { x: g.me.x + d.x * dist, y: g.me.y + d.y * dist };
        return { dir: d, target, screen: g.renderer.worldToScreen(target.x, target.y) };
      }
      return null;
    },
    [len, dist] as const,
  );
  expect(found, "no open floor around the player").not.toBeNull();
  return found!;
}

test("a click walks straight to the spot, marks it, and arrives without its facing flickering", async ({ page }) => {
  const errors = collectErrors(page);
  await start(page);
  const { target, screen } = await openFloor(page, 4, 3);

  await page.mouse.click(screen.x, screen.y);
  const m = await marker(page);
  expect(m).not.toBeNull();
  expect(m!.exact).toBe(true);
  expect(Math.hypot(m!.x - target.x, m!.y - target.y)).toBeLessThan(0.08);
  // Open floor: one straight leg, not a staircase of tile centres.
  expect((await me(page)).path).toBe(1);

  const facings = new Set<string>();
  let turns = 0;
  let last = "";
  for (let k = 0; k < 90; k++) {
    await step(page, 2);
    const p = await me(page);
    const f = `${p.view}:${p.flip}`;
    if (last && f !== last) turns++;
    last = f;
    facings.add(f);
  }
  expect(turns).toBeLessThanOrEqual(1);
  const end = await me(page);
  expect(Math.hypot(end.x - m!.x, end.y - m!.y)).toBeLessThan(0.12);
  expect(end.path).toBe(0);
  // The marker fades once you arrive.
  await step(page, 40);
  expect(await marker(page)).toBeNull();
  expect(errors).toEqual([]);
});

test("holding the button keeps walking toward the pointer", async ({ page }) => {
  const errors = collectErrors(page);
  await start(page);
  const { screen } = await openFloor(page, 6, 1.5);
  const from = await me(page);

  await page.mouse.move(screen.x, screen.y);
  await page.mouse.down();
  await step(page, 70);
  await page.mouse.up();
  const held = await me(page);
  // A plain click would stop 1.5 tiles away; holding keeps going as the camera follows.
  expect(Math.hypot(held.x - from.x, held.y - from.y)).toBeGreaterThan(2.2);
  // Released: the walk finishes and stops.
  await step(page, 90);
  expect((await me(page)).path).toBe(0);
  expect(errors).toEqual([]);
});

test("an arrow key cancels a mouse walk", async ({ page }) => {
  const errors = collectErrors(page);
  await start(page);
  const { screen } = await openFloor(page, 5, 4.5);
  await page.mouse.click(screen.x, screen.y);
  await step(page, 6);
  expect((await me(page)).path).toBe(1);
  await page.keyboard.down("ArrowUp");
  await step(page, 2);
  await page.keyboard.up("ArrowUp");
  expect((await me(page)).path).toBe(0);
  expect((await marker(page))?.doneAt).toBeDefined();
  expect(errors).toEqual([]);
});

test("clicking someone across the room walks up to them before their card opens", async ({ page }) => {
  const errors = collectErrors(page);
  await start(page);
  // The Tavern always has company.
  await page.evaluate(() => {
    const w = window as unknown as W;
    w.__act({ type: "debug:travel", areaId: "tavern:demo" });
    w.__step(10);
  });
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__game.state.layout?.id)).toBe("tavern:demo");
  await step(page, 120);

  // Someone more than 3.5 tiles away whom a click on their body actually hits (people overlap at the table).
  const found = await page.evaluate(() => {
    const g = (window as unknown as W).__game;
    const people = [...g.state.entities.values()]
      .filter((e) => e.id !== g.state.selfId && (e.kind === "player" || (e.kind === "npc" && e.guild !== "resident")))
      .map((e) => ({ e, d: Math.hypot(e.x - g.me.x, e.y - g.me.y) }))
      .filter((c) => c.d > 3.5)
      .sort((a, b) => a.d - b.d);
    for (const { e } of people) {
      const at = g.renderer.worldToScreen(e.x, e.y, 14);
      if (g.renderer.pick(at.x, at.y, g.state) === e.id) return { id: e.id, at };
    }
    return null;
  });
  expect(found, "nobody across the room to click").not.toBeNull();
  const who = { id: found!.id };
  const at = found!.at;

  await page.mouse.click(at.x, at.y);
  // Not yet: the card waits until you get there.
  expect(await panel(page)).toBeNull();
  expect((await me(page)).path).toBeGreaterThan(0);
  let opened = null;
  for (let k = 0; k < 120 && !opened; k++) {
    await step(page, 4);
    opened = await panel(page);
  }
  expect(opened).toEqual({ kind: "card", personId: who.id });
  const d = await page.evaluate((id) => {
    const g = (window as unknown as W).__game;
    const e = g.state.entities.get(id)!;
    return Math.hypot(e.x - g.me.x, e.y - g.me.y);
  }, who.id);
  expect(d).toBeLessThanOrEqual(2.2);
  expect(errors).toEqual([]);
});
