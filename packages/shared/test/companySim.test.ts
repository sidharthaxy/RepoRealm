import { describe, expect, it } from "vitest";
import type { Notify } from "../src/protocol.ts";
import { ClientActionSchema, InviteCodeSchema, RequestSchema } from "../src/schemas.ts";
import { RealmSim, type Outbound } from "../src/sim/realm.ts";

/** Tasks 4.9 and 4.11: the company in the simulation and in the Demo_Realm (Requirement 53.4). */

const notes = (out: Outbound[], id: string): Notify[] => out.flatMap((o) => (o.to === "player" && o.id === id ? [o.notify] : []));

describe("in the Demo_Realm", () => {
  const demo = () => {
    const s = new RealmSim({});
    for (const id of ["guest-a", "guest-b"]) s.join({ id, name: id, guild: "frontend", isGuest: true });
    s.drain();
    return s;
  };

  it("each Guest has their own company to try, and nothing of it reaches the world or anyone else", () => {
    const s = demo();
    const before = { facts: s.facts(s.players.get("guest-a")!), guilds: s.world.guilds.length };
    const v = s.request("guest-a", { kind: "company" })!;
    expect(v).toMatchObject({ admin: true, manages: true, sandbox: true });
    expect(v.projects.map((p) => p.name)).toEqual(["Lantern Launch", "Night Forge"]);
    s.act("guest-a", { type: "company", change: { t: "project:create", name: "My Project" } });
    expect(notes(s.drain(), "guest-a")).toContainEqual({ kind: "company" });
    expect(s.request("guest-a", { kind: "company" })!.projects.map((p) => p.name)).toContain("My Project");
    expect(s.request("guest-b", { kind: "company" })!.projects.map((p) => p.name)).not.toContain("My Project");
    expect(s.world.guilds.length).toBe(before.guilds);
    expect(s.facts(s.players.get("guest-a")!)).toEqual(before.facts);
    s.leave("guest-a");
    s.join({ id: "guest-a", name: "guest-a", guild: "frontend", isGuest: true });
    expect(s.request("guest-a", { kind: "company" })!.projects.map((p) => p.name)).not.toContain("My Project");
  });

  it("every team has people who exist, a lead, and a project that does", () => {
    const v = demo().request("guest-a", { kind: "company" })!;
    for (const p of v.projects) {
      expect(p.managers.length).toBeGreaterThan(0);
      for (const t of p.teams) expect([t.members.length > 0, t.members[0]!.lead]).toEqual([true, true]);
    }
    expect(v.github.map((t) => t.id)).toEqual(["frontend"]);
  });

  it("answers a refusal with a reason, and an invite with a pretend code", () => {
    const s = demo();
    s.act("guest-a", { type: "company", change: { t: "project:create", name: "Lantern Launch" } });
    expect(notes(s.drain(), "guest-a")).toMatchObject([{ kind: "toast", text: "There is already a project with that name." }]);
    s.act("guest-a", { type: "company", change: { t: "invite:create", guildId: "lantern-crew" } });
    expect(notes(s.drain(), "guest-a")).toContainEqual({ kind: "invite", code: "demo", guildName: "Lantern Crew", login: null });
  });
});

describe("in a GitHub Realm", () => {
  const NOW = 1_800_000_000_000;
  const real = () => {
    const s = new RealmSim({
      world: {
        realmId: "gh-1", name: "R", isDemo: false, people: [],
        guilds: [{ id: "web", name: "Web", color: "#fff", emblem: 0, foyer: "open", repos: ["altar", "hush"], motto: "", trophies: [], slack: "" }],
        repos: Object.fromEntries(["altar", "hush"].map((name) => [name, { name, fullName: `o/${name}`, color: "#fff", files: [{ path: "a.ts", bytes: 1, lastModified: NOW }], at: NOW }])),
        company: { people: { a: { id: "a", name: "Ada", login: "ada", admin: true, owner: true } }, projects: {}, teams: {}, repos: { altar: { name: "altar", projectId: null }, hush: { name: "hush", projectId: null } }, invites: {}, allowed: {}, log: [] },
      },
    });
    s.join({ id: "a", name: "Ada", guild: "web", isGuest: false, readable: ["altar"] });
    s.drain();
    return s;
  };

  it("changes go to the host, which decides; an unreadable repository looks unknown", () => {
    const s = real();
    s.act("a", { type: "company", change: { t: "project:create", name: "Atlas" } });
    expect(s.drain()).toEqual([{ to: "host", event: { kind: "company", playerId: "a", change: { t: "project:create", name: "Atlas" } } }]);
    for (const repo of ["hush", "nope"]) {
      s.act("a", { type: "company", change: { t: "repo:set", repo, projectId: "p" } });
      expect(s.drain()).toMatchObject([{ to: "player", notify: { kind: "toast", text: "You can't change that." } }]);
    }
    expect(s.request("a", { kind: "company" })!.repos.map((r) => r.name)).toEqual(["altar"]);
  });

  it("in company mode passes placing an unread repository to the host, which decides (Requirement 60.2)", () => {
    const s = real();
    (s as unknown as { world: { company: { mode: string } } }).world.company.mode = "company";
    s.act("a", { type: "company", change: { t: "repo:set", repo: "hush", projectId: "p" } });
    expect(s.drain()).toEqual([{ to: "host", event: { kind: "company", playerId: "a", change: { t: "repo:set", repo: "hush", projectId: "p" } } }]);
    expect(s.request("a", { kind: "company" })!.repos.map((r) => r.name)).toEqual(["altar", "hush"]);
  });

  it("tells open panels when the company changed, and only then", () => {
    const s = real();
    s.setWorld({ ...s.world });
    expect(notes(s.drain(), "a").some((n) => n.kind === "company")).toBe(false);
    s.setWorld({ ...s.world, company: { ...s.world.company!, projects: { p: { id: "p", name: "Atlas", archived: false, managers: [] } } } });
    expect(notes(s.drain(), "a").some((n) => n.kind === "company")).toBe(true);
  });
});

it("is validated", () => {
  const ok = (change: unknown) => ClientActionSchema.safeParse({ type: "company", change }).success;
  expect(RequestSchema.safeParse({ kind: "company" }).success).toBe(true);
  expect(ok({ t: "project:create", name: "x" })).toBe(true);
  for (const bad of [{ t: "nope" }, { t: "project:create" }, { t: "project:create", name: "x".repeat(121) }, { t: "admin:set", playerId: "a" }, { t: "repo:set", repo: "a" }, { t: "invite:answer", inviteId: "", accept: true }]) expect(ok(bad)).toBe(false);
  expect(InviteCodeSchema.safeParse({ code: "a".repeat(43) }).success).toBe(true);
  for (const code of ["", "short", "a".repeat(65), "a".repeat(40) + "/"]) expect(InviteCodeSchema.safeParse({ code }).success).toBe(false);
});
