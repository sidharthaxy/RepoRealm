import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { admitBySignIn, applyCompany, openInvite, type CompanyChange, type CompanyState } from "@reporealm/shared";
import express from "express";
import { pino } from "pino";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { TokenService } from "../src/auth/tokens.ts";
import type { Db } from "../src/db.ts";
import { companyRoutes } from "../src/http/company.ts";
import { inviteHash, newInviteCode } from "../src/realms/company.ts";
import { companyWrites, inviteStates } from "../src/realms/companyWrites.ts";
import { HttpError } from "../src/realms/RealmHost.ts";
import type { Realms } from "../src/realms/Realms.ts";

/** Tasks 4.9 and 4.10 without a database: what is written, and the invite route (Requirements 51, 52). */

const NOW = 1_800_000_000_000;
const person = (id: string, over: object = {}) => ({ id, name: id, login: id, admin: false, owner: false, ...over });
const state = (): CompanyState => ({
  people: { ann: person("ann", { admin: true }), pam: person("pam"), max: person("max") },
  projects: { atlas: { id: "atlas", name: "Atlas", archived: false, managers: ["pam"] } },
  teams: {
    crew: { id: "crew", name: "Crew", source: "realm", projectId: "atlas", archived: false, members: [{ id: "max", lead: false }] },
    web: { id: "web", name: "Web", source: "github", projectId: null, archived: false, members: [{ id: "max", lead: true }] },
  },
  repos: { altar: { name: "altar", projectId: "atlas" }, hush: { name: "hush", projectId: null } },
  invites: {},
  allowed: {},
  log: [],
});
function writes(by: string, c: CompanyChange, s = state()) {
  const r = applyCompany(s, by, c, { now: NOW, newId: "new1", githubLevel: "admin" });
  if (!r.ok) throw new Error(r.why);
  return companyWrites(s, r.state).filter((w) => w.w !== "log");
}

describe("what a change writes", () => {
  it("nothing for no change, and one log row for any change", () => {
    expect(companyWrites(state(), state())).toEqual([]);
    const s = state();
    const r = applyCompany(s, "ann", { t: "project:create", name: "New" }, { now: NOW, newId: "p2" });
    expect(companyWrites(s, (r as { state: CompanyState }).state).filter((w) => w.w === "log")).toMatchObject([{ by: "ann", text: "created the project New" }]);
  });

  it("a new Guild gets its Project's repositories, and a repository all its Guilds", () => {
    expect(writes("pam", { t: "team:create", projectId: "atlas", name: "Two" })).toEqual([
      { w: "team", create: true, id: "two", name: "Two", projectId: "atlas", archived: false },
      { w: "teamRepo", teamId: "two", repo: "altar", on: true },
    ]);
    expect(writes("pam", { t: "repo:set", repo: "hush", projectId: "atlas" })).toEqual([
      { w: "repo", name: "hush", projectId: "atlas" },
      { w: "teamRepo", teamId: "crew", repo: "hush", on: true },
    ]);
  });

  it("archiving lets go of people and repositories", () => {
    expect(writes("ann", { t: "project:edit", projectId: "atlas", archived: true })).toEqual([
      { w: "project", id: "atlas", name: "Atlas", archived: true },
      { w: "team", create: false, id: "crew", name: "Crew", projectId: "atlas", archived: true },
      { w: "member", teamId: "crew", playerId: "max", on: false },
      { w: "repo", name: "altar", projectId: null },
      { w: "teamRepo", teamId: "crew", repo: "altar", on: false },
    ]);
  });

  it("removing someone never writes a GitHub team's rows here", () => {
    const w = writes("ann", { t: "member:remove", playerId: "max" });
    expect(w).toEqual([{ w: "member", teamId: "crew", playerId: "max", on: false }, { w: "removed", playerId: "max" }]);
  });

  it("a joined invite makes a member; an invite is used once", () => {
    const s = state();
    const made = applyCompany(s, "pam", { t: "invite:create", guildId: "crew", login: "nia" }, { now: NOW, newId: "i1" }) as { state: CompanyState };
    expect(companyWrites(s, made.state).find((w) => w.w === "invite")).toMatchObject({ create: true, id: "i1", status: "open", login: "nia" });
    const used = openInvite(made.state, "i1", { id: "nia", name: "Nia", login: "nia" }, { now: NOW, removed: false }) as { state: CompanyState };
    expect(companyWrites(made.state, used.state).filter((w) => w.w !== "log")).toEqual([
      { w: "joined", playerId: "nia" },
      { w: "member", teamId: "crew", playerId: "nia", on: true, lead: false },
      { w: "invite", create: false, id: "i1", teamId: "crew", login: "nia", createdById: "pam", expiresAt: expect.any(Number) as number, status: "accepted", usedById: "nia" },
    ]);
    expect(inviteStates("waiting")).toEqual(["open"]);
  });

  it("an allowed sign-in is written when made, when it lets someone in, and when removed (Requirement 57)", () => {
    const s = state();
    expect(writes("pam", { t: "allow:add", pattern: "Nia@Beacon.dev", guildId: "crew" }, s)).toEqual([{ w: "allow", create: true, id: "new1", pattern: "nia@beacon.dev", teamId: "crew", addedById: "pam", at: NOW, usedBy: [] }]);
    const made = applyCompany(s, "pam", { t: "allow:add", pattern: "nia@beacon.dev", guildId: "crew" }, { now: NOW, newId: "a1" }) as { state: CompanyState };
    const let_in = admitBySignIn(made.state, { id: "nia", name: "Nia", login: "google:9" }, "nia@beacon.dev", { now: NOW, removedAt: null }) as { state: CompanyState };
    expect(companyWrites(made.state, let_in.state).filter((w) => w.w !== "log")).toEqual([
      { w: "joined", playerId: "nia" },
      { w: "member", teamId: "crew", playerId: "nia", on: true, lead: false },
      { w: "allow", create: false, id: "a1", pattern: "nia@beacon.dev", teamId: "crew", addedById: "pam", at: NOW, usedBy: ["nia"] },
    ]);
    expect(writes("ann", { t: "allow:remove", allowId: "a1" }, let_in.state)).toEqual([{ w: "allowGone", id: "a1" }]);
  });
});

describe("POST /api/invites/accept", () => {
  const tokens = new TokenService("test-secret-test-secret-test-secret-00");
  const good = newInviteCode();
  let http: Server;
  let base = "";
  const used: unknown[] = [];
  beforeAll(async () => {
    const db = {
      player: { findUnique: async ({ where }: { where: { id: string } }) => (where.id === "nia" ? { id: "nia", name: null, login: "nia-dev" } : null) },
      invite: { findUnique: async ({ where }: { where: { codeHash: string } }) => (where.codeHash === good.codeHash ? { realmId: "gh-1" } : null) },
    } as unknown as Db;
    const host = {
      name: "Crypt Keepers",
      useInvite: async (code: string, who: unknown) => {
        if (used.length) throw new HttpError(403, "bad_invite", "This invite isn't valid any more. Ask for a new one.");
        used.push([code, who]);
        return { outcome: "joined", guildName: "Crew" };
      },
    };
    const app = express();
    app.use(express.json());
    app.use(companyRoutes({ tokens, db, realms: { host: async () => host } as unknown as Realms, log: pino({ level: "silent" }) }));
    http = createServer(app);
    await new Promise<void>((r) => http.listen(0, "127.0.0.1", r));
    base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
  });
  afterAll(() => new Promise<void>((r) => http.close(() => r())));
  const accept = async (code: unknown, token?: string) => {
    const res = await fetch(`${base}/api/invites/accept`, { method: "POST", headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ code }) });
    return [res.status, await res.json()] as const;
  };

  it("stores only a hash, and codes are long and random", () => {
    expect(good.code).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(good.codeHash).toBe(inviteHash(good.code));
    expect(good.codeHash).not.toContain(good.code);
    expect(newInviteCode().code).not.toBe(good.code);
  });

  it("needs a sign-in, a well-formed code, and a real one; works once", async () => {
    const nia = await tokens.issueSession({ id: "nia", login: "nia-dev", name: "Nia" });
    expect((await accept(good.code))[0]).toBe(401);
    expect((await accept(good.code, (await tokens.issueGuest()).token))[0]).toBe(403);
    expect((await accept("short", nia))[0]).toBe(400);
    const wrong = await accept(newInviteCode().code, nia);
    expect(used).toEqual([]);
    expect(await accept(good.code, nia)).toEqual([200, { outcome: "joined", guildName: "Crew", realmName: "Crypt Keepers" }]);
    expect(used).toEqual([[good.code, { id: "nia", name: "nia-dev", login: "nia-dev" }]]);
    // Used and unknown codes look the same.
    expect(await accept(good.code, nia)).toEqual(wrong);
  });
});
