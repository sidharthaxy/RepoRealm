import type { Card, Entity } from "@reporealm/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Harness, type Client, slow } from "./harness.ts";

/**
 * Task 53.3 end to end, on a real database with the fixture organization: a Player's shared
 * "busy until" shows on their character and on their Adventurer_Card for others, anything
 * besides the time is refused, and nothing of it is stored (Requirement 36.5).
 */

const DB_URL = process.env.TEST_DATABASE_URL;
const busyOf = (c: Client, id: string) => (c.entity(id) as (Entity & { busy?: number }) | undefined)?.busy;

describe.skipIf(!DB_URL)("Busy sharing (database)", () => {
  const h = new Harness();
  let m: Client;
  let w: Client;
  let miraId = "";

  beforeAll(async () => {
    await h.start(DB_URL!);
    m = h.client(await h.signIn("mira"));
    w = h.client(await h.signIn("wren"));
    await m.open();
    await w.open();
    miraId = m.snapshot!.self.id;
  }, slow(30_000));

  afterAll(async () => {
    m?.close();
    w?.close();
    await h.stop();
  });

  it("reaches Mira's character and her card for Wren, refuses junk, clears on null, and is never stored", async () => {
    const until = Date.now() + 30 * 60_000;
    m.act({ type: "settings", busy: { until, title: "1:1 with Rowan" } });
    await m.until(() => m.notes.some((n) => n.kind === "error" && n.code === "invalid_payload"), 3000, "a title refused");
    m.act({ type: "settings", busy: { until: "soon" } });
    m.act({ type: "settings", busy: { until } });
    await m.until(() => busyOf(m, miraId) === until, 3000, "busy marker");
    expect((await w.req<Card>({ kind: "card", id: miraId })).busyUntil).toBe(until);
    expect((await m.req<Card>({ kind: "card", id: miraId })).busyUntil).toBe(until);

    const row = await h.db.player.findUniqueOrThrow({ where: { id: miraId } });
    expect(JSON.stringify(row)).not.toContain(String(until));
    expect(JSON.stringify(row.settings ?? {})).not.toMatch(/busy|Rowan/);

    m.act({ type: "settings", busy: null });
    await m.until(() => busyOf(m, miraId) === undefined, 3000, "busy cleared");
    expect((await w.req<Card>({ kind: "card", id: miraId })).busyUntil).toBeUndefined();
  });
});
