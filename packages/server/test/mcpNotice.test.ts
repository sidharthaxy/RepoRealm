import { createHash, randomBytes } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import express from "express";
import { pino } from "pino";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { newToken } from "../src/auth/repoTokens.ts";
import type { Db } from "../src/db.ts";
import { mcpRoutes, NOTICES_PER_HOUR } from "../src/mcp/routes.ts";
import { HttpError } from "../src/realms/RealmHost.ts";
import type { Realms } from "../src/realms/Realms.ts";

/** Task 4.3: `post_notice` through the real route, without a database (Requirement 46.3). */
let http: Server;
let base = "";
let posted: [string, string, string][] = [];
const tokens = new Map<string, { id: string; realmId: string; playerId: string; tokenHash: string; revokedAt: null }>();
const issue = () => {
  const token = newToken();
  const tokenHash = createHash("sha256").update(token).digest("hex");
  tokens.set(tokenHash, { id: randomBytes(4).toString("hex"), realmId: "gh-1", playerId: "p1", tokenHash, revokedAt: null });
  return token;
};

beforeAll(async () => {
  const db = { repoToken: { findUnique: async ({ where }: { where: { tokenHash: string } }) => tokens.get(where.tokenHash) ?? null } } as unknown as Db;
  const host = {
    runtime: { sim: {} },
    postNotice: async (playerId: string, guild: string, text: string) => {
      if (guild !== "web") throw new HttpError(403, "not_member", "You aren't in a Guild called that here.");
      posted.push([playerId, guild, text]);
      return { guildName: "Web" };
    },
  };
  const realms = { hostForMember: async () => host } as unknown as Realms;
  const app = express();
  app.use(mcpRoutes({ db, realms, log: pino({ level: "silent" }) }));
  http = createServer(app);
  await new Promise<void>((r) => http.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((r) => http.close(() => r())));
beforeEach(() => {
  posted = [];
});

const call = (token: string, body: unknown, tool = "post_notice") => fetch(`${base}/api/mcp/${tool}`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify(body) });

describe("POST /api/mcp/post_notice", () => {
  it("pins a note for the token's Player", async () => {
    const r = await call(issue(), { guild: "web", text: "Morning: 2 Ghosts rose,\n1 banished." });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ ok: true, message: "Pinned to the Web Guild's notice board." });
    expect(posted).toEqual([["p1", "web", "Morning: 2 Ghosts rose,\n1 banished."]]);
  });

  it("refuses unknown tokens, bad notes, and other Guilds", async () => {
    const t = issue();
    expect((await call(`rr_${"x".repeat(60)}`, { guild: "web", text: "hi" })).status).toBe(401);
    for (const bad of [{ guild: "web" }, { guild: "web", text: "" }, { guild: "web", text: "x".repeat(501) }, { guild: "web", text: "a\u0000b" }, { guild: "web", text: "hi", to: "everyone" }]) expect((await call(t, bad)).status, JSON.stringify(bad).slice(0, 40)).toBe(400);
    const r = await call(t, { guild: "api", text: "hi" });
    expect(r.status).toBe(403);
    expect(posted).toEqual([]);
  });

  it("takes only a few an hour per token, and other tools and tokens aren't slowed", async () => {
    const t = issue();
    for (let k = 0; k < NOTICES_PER_HOUR; k++) expect((await call(t, { guild: "web", text: `note ${k}` })).status).toBe(200);
    const r = await call(t, { guild: "web", text: "one too many" });
    expect(r.status).toBe(429);
    expect(((await r.json()) as { error: { code: string } }).error.code).toBe("too_many_notices");
    expect(posted).toHaveLength(NOTICES_PER_HOUR);
    expect((await call(t, { message: "" }, "report_progress")).status).toBe(400);
    expect((await call(issue(), { guild: "web", text: "someone else" })).status).toBe(200);
  });
});
