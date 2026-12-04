import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { admitBySignIn, applyCompany, cleanName, cleanSignIn, COMPANY_LIMITS, companyRoles, companyView, openInvite, teamSlug, type CompanyChange, type CompanyState } from "../src/domain/company.ts";

/** Tasks 4.9 and 4.10: the company's rules (Requirements 51 and 52). */

const NOW = 1_800_000_000_000;
let n = 0;
const ctx = (over: object = {}) => ({ now: NOW, newId: `id${++n}`, githubLevel: "admin", ...over });

/** olga owns the org; ann is a made admin; pam manages Atlas, lee leads Crew, max and kim are in it; zed is in nothing. */
function state(): CompanyState {
  const person = (id: string, over: object = {}) => ({ id, name: id[0]!.toUpperCase() + id.slice(1), login: id, admin: false, owner: false, ...over });
  return {
    people: Object.fromEntries([person("olga", { admin: true, owner: true }), person("ann", { admin: true }), person("pam"), person("lee"), person("max"), person("kim"), person("zed")].map((p) => [p.id, p])),
    projects: { atlas: { id: "atlas", name: "Atlas", archived: false, managers: ["pam"] }, comet: { id: "comet", name: "Comet", archived: false, managers: [] } },
    teams: {
      crew: { id: "crew", name: "Crew", source: "realm", projectId: "atlas", archived: false, members: [{ id: "lee", lead: true }, { id: "max", lead: false }, { id: "kim", lead: false }] },
      pilots: { id: "pilots", name: "Pilots", source: "realm", projectId: "comet", archived: false, members: [{ id: "kim", lead: false }] },
      web: { id: "web", name: "Web", source: "github", projectId: null, archived: false, members: [{ id: "max", lead: true }] },
    },
    repos: { altar: { name: "altar", projectId: "atlas" }, hush: { name: "hush", projectId: null } },
    invites: {},
    allowed: {},
    log: [],
  };
}
const run = (s: CompanyState, by: string, c: CompanyChange, over: object = {}) => applyCompany(s, by, c, ctx(over));
function ok(s: CompanyState, by: string, c: CompanyChange, over: object = {}): CompanyState {
  const r = run(s, by, c, over);
  if (!r.ok) throw new Error(`${by} ${c.t}: ${r.why}`);
  return r.state;
}
const no = (s: CompanyState, by: string, c: CompanyChange, over: object = {}) => expect(run(s, by, c, over).ok, `${by} ${JSON.stringify(c)}`).toBe(false);
const members = (s: CompanyState, t: string) => s.teams[t]!.members.map((m) => m.id);

describe("projects", () => {
  it("are made, renamed, archived, and given managers by admins only", () => {
    let s = ok(state(), "ann", { t: "project:create", name: "  Night   Shift " });
    expect(Object.values(s.projects).map((p) => p.name)).toContain("Night Shift");
    for (const who of ["pam", "lee", "max", "zed", "nobody"]) {
      no(s, who, { t: "project:create", name: "Mine" });
      no(s, who, { t: "project:edit", projectId: "atlas", name: "Mine" });
      no(s, who, { t: "project:manager", projectId: "atlas", playerId: "zed", on: true });
    }
    no(s, "ann", { t: "project:create", name: "atlas" });
    no(s, "ann", { t: "project:create", name: "x" });
    s = ok(s, "ann", { t: "project:manager", projectId: "comet", playerId: "zed", on: true });
    expect(companyRoles(s, "zed").managerOf.has("comet")).toBe(true);
    s = ok(s, "olga", { t: "project:manager", projectId: "comet", playerId: "zed", on: false });
    expect(companyRoles(s, "zed").managerOf.size).toBe(0);
    no(s, "ann", { t: "project:manager", projectId: "comet", playerId: "ann", on: true });
  });

  it("let go of their Guilds' people and their repositories when archived", () => {
    const s = ok(state(), "ann", { t: "project:edit", projectId: "atlas", archived: true });
    expect(s.teams.crew).toMatchObject({ archived: true, members: [] });
    expect(s.repos.altar!.projectId).toBeNull();
    expect(companyRoles(s, "pam").managerOf.size).toBe(0);
    no(s, "pam", { t: "team:create", projectId: "atlas", name: "New" });
    no(s, "ann", { t: "team:edit", guildId: "crew", archived: false });
    const back = ok(ok(s, "ann", { t: "project:edit", projectId: "atlas", archived: false }), "pam", { t: "team:edit", guildId: "crew", archived: false });
    expect(back.teams.crew).toMatchObject({ archived: false, members: [] });
  });
});

describe("Guilds", () => {
  it("are founded and edited by the project's manager or an admin, in that project only", () => {
    const s = ok(state(), "pam", { t: "team:create", projectId: "atlas", name: "Crew Two!" });
    expect(s.teams["crew-two"]).toMatchObject({ name: "Crew Two!", source: "realm", projectId: "atlas", members: [] });
    no(s, "pam", { t: "team:create", projectId: "comet", name: "Spies" });
    no(s, "lee", { t: "team:create", projectId: "atlas", name: "Mine" });
    no(s, "lee", { t: "team:edit", guildId: "crew", name: "Lee's" });
    no(s, "pam", { t: "team:edit", guildId: "pilots", name: "Mine" });
    no(s, "pam", { t: "team:create", projectId: "atlas", name: "CREW" });
    expect(teamSlug("Crew", (x) => x === "crew")).toBe("crew-2");
    expect(teamSlug("日本", () => false)).toBe("guild");
  });

  it("from GitHub are never changed here, even by an owner", () => {
    for (const c of [{ t: "team:edit", guildId: "web", name: "X2" }, { t: "team:add", guildId: "web", playerId: "zed" }, { t: "team:remove", guildId: "web", playerId: "max" }, { t: "team:lead", guildId: "web", playerId: "max", on: false }, { t: "invite:create", guildId: "web" }] as CompanyChange[]) no(state(), "olga", c);
    no(state(), "max", { t: "team:remove", guildId: "web", playerId: "max" });
  });

  it("people: a Guildmaster adds and removes members, not other leads or managers; anyone may leave", () => {
    let s = ok(state(), "lee", { t: "team:add", guildId: "crew", playerId: "zed" });
    expect(members(s, "crew")).toContain("zed");
    s = ok(s, "lee", { t: "team:remove", guildId: "crew", playerId: "zed" });
    s = ok(s, "pam", { t: "team:lead", guildId: "crew", playerId: "max", on: true });
    no(s, "lee", { t: "team:remove", guildId: "crew", playerId: "max" });
    no(s, "lee", { t: "team:lead", guildId: "crew", playerId: "kim", on: true });
    no(s, "max", { t: "team:lead", guildId: "crew", playerId: "max", on: false });
    s = ok(s, "pam", { t: "team:add", guildId: "crew", playerId: "pam" });
    no(s, "lee", { t: "team:remove", guildId: "crew", playerId: "pam" });
    s = ok(s, "pam", { t: "team:remove", guildId: "crew", playerId: "max" });
    s = ok(s, "kim", { t: "team:remove", guildId: "crew", playerId: "kim" });
    expect(members(s, "crew")).toEqual(["lee", "pam"]);
    for (const who of ["kim", "zed"]) no(s, who, { t: "team:add", guildId: "crew", playerId: who });
  });
});

describe("repositories", () => {
  it("need the project's manager with maintain or admin on GitHub, and both projects' say to move", () => {
    const s = ok(state(), "pam", { t: "repo:set", repo: "hush", projectId: "atlas" }, { githubLevel: "maintain" });
    expect(s.repos.hush!.projectId).toBe("atlas");
    for (const level of ["write", "triage", "read", "none", undefined]) no(state(), "pam", { t: "repo:set", repo: "hush", projectId: "atlas" }, { githubLevel: level });
    no(state(), "ann", { t: "repo:set", repo: "hush", projectId: "atlas" }, { githubLevel: "read" });
    no(state(), "lee", { t: "repo:set", repo: "hush", projectId: "atlas" });
    const zed = ok(state(), "ann", { t: "project:manager", projectId: "comet", playerId: "zed", on: true });
    no(zed, "zed", { t: "repo:set", repo: "altar", projectId: "comet" });
    no(zed, "zed", { t: "repo:set", repo: "altar", projectId: null });
    expect(ok(zed, "pam", { t: "repo:set", repo: "altar", projectId: null }).repos.altar!.projectId).toBeNull();
    for (const repo of ["nope", "__proto__", "constructor"]) no(state(), "ann", { t: "repo:set", repo, projectId: "atlas" });
  });
});

describe("admins and removal", () => {
  it("admins make and unmake admins, never themselves or an owner", () => {
    const s = ok(state(), "ann", { t: "admin:set", playerId: "zed", on: true });
    expect(s.people.zed!.admin).toBe(true);
    no(s, "ann", { t: "admin:set", playerId: "ann", on: false });
    no(s, "ann", { t: "admin:set", playerId: "olga", on: false });
    no(s, "pam", { t: "admin:set", playerId: "pam", on: true });
  });

  it("removing someone takes them out of everything, and their waiting invites end", () => {
    let s = ok(state(), "pam", { t: "invite:create", guildId: "crew" });
    const inv = Object.keys(s.invites)[0]!;
    const w = openInvite(s, inv, { id: "zed", name: "Zed", login: "zed" }, { now: NOW, removed: false });
    expect(w).toMatchObject({ ok: true, outcome: "waiting" });
    s = ok((w as { state: CompanyState }).state, "ann", { t: "member:remove", playerId: "zed" });
    expect(s.people.zed).toBeUndefined();
    expect(s.invites[inv]!.status).toBe("refused");
    s = ok(s, "ann", { t: "member:remove", playerId: "kim" });
    expect([members(s, "crew").includes("kim"), members(s, "pilots").includes("kim")]).toEqual([false, false]);
    no(s, "ann", { t: "member:remove", playerId: "ann" });
    no(s, "ann", { t: "member:remove", playerId: "olga" });
    no(s, "pam", { t: "member:remove", playerId: "max" });
  });

  it("there is always an admin left, whatever anyone does", () => {
    const id = fc.constantFrom("olga", "ann", "pam", "lee", "max", "kim", "zed");
    const change: fc.Arbitrary<CompanyChange> = fc.oneof(
      fc.record({ t: fc.constant("admin:set" as const), playerId: id, on: fc.boolean() }),
      fc.record({ t: fc.constant("member:remove" as const), playerId: id }),
      fc.record({ t: fc.constant("project:manager" as const), projectId: fc.constantFrom("atlas", "comet"), playerId: id, on: fc.boolean() }),
      fc.record({ t: fc.constant("team:lead" as const), guildId: fc.constantFrom("crew", "pilots", "web"), playerId: id, on: fc.boolean() }),
      fc.record({ t: fc.constant("team:remove" as const), guildId: fc.constantFrom("crew", "pilots", "web"), playerId: id }),
      fc.record({ t: fc.constant("project:edit" as const), projectId: fc.constantFrom("atlas", "comet"), archived: fc.boolean() }),
    );
    fc.assert(
      fc.property(fc.array(fc.tuple(id, change), { maxLength: 30 }), (steps) => {
        let s = state();
        s = { ...s, people: { ...s.people, olga: { ...s.people.olga!, owner: false, admin: false } } };
        for (const [by, c] of steps) {
          const before = companyRoles(s, by);
          const r = run(s, by, c);
          if (!r.ok) continue;
          // Nobody's own rank ever goes up by what they do.
          const after = companyRoles(r.state, by);
          expect(after.admin && !before.admin).toBe(false);
          for (const p of after.managerOf) expect(before.managerOf.has(p) || before.admin).toBe(true);
          s = r.state;
        }
        expect(Object.values(s.people).some((p) => p.admin)).toBe(true);
        // GitHub's Guild is untouched by all of it (except for people removed from the company).
        expect(s.teams.web!.members.length).toBe(s.people.max ? 1 : 0);
      }),
      { numRuns: 300 },
    );
  });
});

describe("invites (Ravens)", () => {
  const made = (by = "lee", login?: string) => {
    const s = ok(state(), by, { t: "invite:create", guildId: "crew", ...(login ? { login } : {}) });
    return { s, id: Object.keys(s.invites)[0]! };
  };
  const nia = { id: "nia", name: "Nia", login: "Nia-Dev" };
  const open = (s: CompanyState, id: string, who = nia, over: object = {}) => openInvite(s, id, who, { now: NOW + 1000, removed: false, ...over });

  it("for a login work for that account only, once, and make them a member with no repositories", () => {
    const { s, id } = made("lee", "@Nia-Dev");
    expect(s.invites[id]!.login).toBe("nia-dev");
    expect(open(s, id, { ...nia, id: "x", login: "other" })).toMatchObject({ ok: false });
    const r = open(s, id);
    expect(r).toMatchObject({ ok: true, outcome: "joined" });
    const joined = (r as { state: CompanyState }).state;
    expect(members(joined, "crew")).toContain("nia");
    expect(joined.people.nia).toMatchObject({ admin: false, owner: false });
    expect(joined.repos).toEqual(s.repos);
    expect(open(joined, id, { ...nia, id: "x" }).ok).toBe(false);
  });

  it("without a login wait for someone who may manage the Guild", () => {
    const { s, id } = made();
    const w = (open(s, id) as { state: CompanyState }).state;
    expect(w.people.nia).toBeUndefined();
    expect(open(w, id, { ...nia, id: "other" }).ok).toBe(false);
    for (const who of ["max", "zed", "nia"]) no(w, who, { t: "invite:answer", inviteId: id, accept: true });
    expect(members(ok(w, "pam", { t: "invite:answer", inviteId: id, accept: true }), "crew")).toContain("nia");
    expect(ok(w, "lee", { t: "invite:answer", inviteId: id, accept: false }).people.nia).toBeUndefined();
  });

  it("lapse after 7 days, when cancelled, and when their maker loses the right", () => {
    const { s, id } = made();
    expect(open(s, id, nia, { now: NOW + COMPANY_LIMITS.inviteTtlMs }).ok).toBe(false);
    expect(open(ok(s, "lee", { t: "invite:revoke", inviteId: id }), id).ok).toBe(false);
    const demoted = ok(s, "pam", { t: "team:lead", guildId: "crew", playerId: "lee", on: false });
    expect(demoted.invites[id]!.status).toBe("revoked");
    expect(ok(s, "pam", { t: "team:edit", guildId: "crew", archived: true }).invites[id]!.status).toBe("revoked");
    no(state(), "max", { t: "invite:create", guildId: "crew" });
    no(state(), "lee", { t: "invite:create", guildId: "crew", login: "not a login" });
  });

  it("bring back someone removed from the company only when an admin sent them", () => {
    const a = made("lee", "nia-dev");
    expect(open(a.s, a.id, nia, { removed: true }).ok).toBe(false);
    const b = made("ann", "nia-dev");
    expect(open(b.s, b.id, nia, { removed: true }).ok).toBe(true);
  });
});

describe("the view", () => {
  const view = (s: CompanyState, id: string, readable: string[] = []) => companyView(s, id, new Set(readable), NOW);

  it("shows an admin everything, a manager their project, a member their Guild, others nothing", () => {
    const s = state();
    expect(view(s, "ann").projects.map((p) => p.name)).toEqual(["Atlas", "Comet"]);
    expect(view(s, "pam").projects.map((p) => [p.name, p.can])).toEqual([["Atlas", { edit: false, manage: true }]]);
    const max = view(s, "max");
    expect(max.projects.map((p) => p.teams.map((t) => t.id))).toEqual([["crew"]]);
    expect([max.manages, max.people, max.repos, max.invites, max.log]).toEqual([false, [], [], [], []]);
    expect(max.github.map((t) => [t.id, t.can])).toEqual([["web", { edit: false, invite: false }]]);
    expect(view(s, "zed").projects).toEqual([]);
    expect(view(s, "nobody").projects).toEqual([]);
  });

  it("names only repositories the viewer can read, log included", () => {
    const s = ok(ok(state(), "ann", { t: "repo:set", repo: "hush", projectId: "atlas" }), "ann", { t: "repo:set", repo: "hush", projectId: null });
    for (const who of ["ann", "pam", "lee", "max"]) {
      expect(JSON.stringify(view(s, who))).not.toMatch(/hush|altar/);
      expect(JSON.stringify(view(s, who, ["altar"]))).not.toContain("hush");
    }
    expect(view(s, "pam", ["altar"]).projects[0]!.repos).toEqual(["altar"]);
  });

  it("offers exactly what applyCompany allows", () => {
    const s = state();
    for (const who of Object.keys(s.people)) {
      const v = view(s, who, ["altar", "hush"]);
      for (const p of v.projects) for (const t of p.teams) for (const m of t.members) {
        expect(run(s, who, { t: "team:remove", guildId: t.id, playerId: m.id }).ok).toBe(m.can.remove);
        expect(run(s, who, { t: "team:lead", guildId: t.id, playerId: m.id, on: !m.lead }).ok).toBe(m.can.lead);
      }
      for (const q of v.people) {
        expect(run(s, who, { t: "admin:set", playerId: q.id, on: true }).ok).toBe(q.can.admin);
        expect(run(s, who, { t: "member:remove", playerId: q.id }).ok).toBe(q.can.remove);
      }
    }
  });

  it("cleans names", () => {
    expect([cleanName("  a  b\n c "), cleanName("x"), cleanName("y".repeat(41)), cleanName("ok‮evil")]).toEqual(["a b c", null, null, "ok evil"]);
  });
});

describe("allowed sign-ins (Requirement 57)", () => {
  const rosa = { id: "rosa", name: "Rosa", login: "google:rosa" };
  const admit = (s: CompanyState, email: string, removedAt: number | null = null) => admitBySignIn(s, rosa, email, { now: NOW + 1, removedAt });

  it("checks what is typed", () => {
    expect(cleanSignIn("  Rosa@Beacon.DEV ")).toEqual({ pattern: "rosa@beacon.dev", domain: false });
    expect(cleanSignIn("@beacon.dev")).toEqual({ pattern: "@beacon.dev", domain: true });
    for (const bad of ["", "rosa", "rosa@", "@", "@localhost", "a..b@x.io", ".a@x.io", "rosa@-x.io", "rosa beacon@x.io", "x".repeat(300)]) expect(cleanSignIn(bad), bad).toBeNull();
  });

  it("lets admins add anything but a public domain, and managers only emails for their own Guilds", () => {
    let s = ok(state(), "ann", { t: "allow:add", pattern: "@beacon.dev" });
    s = ok(s, "ann", { t: "allow:add", pattern: "zoe@else.io" });
    no(s, "ann", { t: "allow:add", pattern: "@gmail.com" });
    no(s, "ann", { t: "allow:add", pattern: "@beacon.dev" });
    no(s, "ann", { t: "allow:add", pattern: "kai@x.io", guildId: "web" });
    s = ok(s, "pam", { t: "allow:add", pattern: "kai@x.io", guildId: "crew" });
    no(s, "pam", { t: "allow:add", pattern: "@x.io", guildId: "crew" });
    no(s, "pam", { t: "allow:add", pattern: "kai@x.io" });
    no(s, "pam", { t: "allow:add", pattern: "kai@x.io", guildId: "pilots" });
    for (const who of ["lee", "max", "zed", "nobody"]) no(s, who, { t: "allow:add", pattern: "kai@y.io", guildId: "crew" });
    const domain = Object.values(s.allowed).find((a) => a.pattern === "@beacon.dev")!;
    const kai = Object.values(s.allowed).find((a) => a.pattern === "kai@x.io")!;
    no(s, "pam", { t: "allow:remove", allowId: domain.id });
    no(s, "lee", { t: "allow:remove", allowId: kai.id });
    s = ok(s, "pam", { t: "allow:remove", allowId: kai.id });
    expect(s.allowed[kai.id]).toBeUndefined();
  });

  it("shows entries to who may change them, and only those", () => {
    let s = ok(state(), "ann", { t: "allow:add", pattern: "@beacon.dev" });
    s = ok(s, "pam", { t: "allow:add", pattern: "kai@x.io", guildId: "crew" });
    const view = (who: string) => companyView(s, who, new Set(), NOW);
    expect(view("ann").allowed.map((a) => a.pattern)).toEqual(["kai@x.io", "@beacon.dev"]);
    expect(view("pam").allowed.map((a) => a.pattern)).toEqual(["kai@x.io"]);
    expect(view("pam").allowTo.map((t) => t.id)).toEqual(["crew"]);
    for (const who of ["lee", "max", "zed"]) expect(view(who).allowed).toEqual([]);
    expect(view("ann").allowTo.map((t) => t.id)).toEqual(["crew", "pilots"]);
  });

  it("lets a matching email in once, into the entry's Guild", () => {
    let s = ok(state(), "pam", { t: "allow:add", pattern: "rosa@beacon.dev", guildId: "crew" });
    expect(admit(s, "other@beacon.dev").ok).toBe(false);
    const r = admit(s, "ROSA@beacon.dev");
    if (!r.ok) throw new Error("not let in");
    expect(r.joined).toBe(true);
    expect(r.guilds).toEqual(["Crew"]);
    expect(members(r.state, "crew")).toContain("rosa");
    expect(r.state.log[0]!.text).toMatch(/joined Crew/);
    // Taken out of the Guild later, the same entry doesn't put her back.
    s = ok(r.state, "lee", { t: "team:remove", guildId: "crew", playerId: "rosa" });
    expect(admit(s, "rosa@beacon.dev").ok).toBe(false);
    expect(members(s, "crew")).not.toContain("rosa");
  });

  it("lets a whole domain in, to the Realm alone", () => {
    const s = ok(state(), "ann", { t: "allow:add", pattern: "@beacon.dev" });
    const r = admit(s, "rosa@beacon.dev");
    if (!r.ok) throw new Error("not let in");
    expect(r.state.people.rosa).toBeDefined();
    expect(r.guilds).toEqual([]);
    expect(admit(s, "rosa@beacon.dev.evil.io").ok).toBe(false);
    expect(admit(s, "rosa@sub.beacon.dev").ok).toBe(false);
  });

  it("stops working when its maker can't add it any more, or its Guild is archived", () => {
    let s = ok(state(), "pam", { t: "allow:add", pattern: "rosa@beacon.dev", guildId: "crew" });
    expect(companyView(s, "ann", new Set(), NOW).allowed[0]!.live).toBe(true);
    const demoted = ok(s, "ann", { t: "project:manager", projectId: "atlas", playerId: "pam", on: false });
    expect(admit(demoted, "rosa@beacon.dev").ok).toBe(false);
    expect(companyView(demoted, "ann", new Set(), NOW).allowed[0]!.live).toBe(false);
    s = ok(s, "ann", { t: "team:edit", guildId: "crew", archived: true });
    expect(admit(s, "rosa@beacon.dev").ok).toBe(false);
  });

  it("brings back someone removed from the Realm only with an entry made after the removal", () => {
    const s = ok(state(), "ann", { t: "allow:add", pattern: "@beacon.dev" });
    expect(admit(s, "rosa@beacon.dev", NOW + 10).ok).toBe(false);
    const later = applyCompany(s, "ann", { t: "allow:add", pattern: "rosa@beacon.dev" }, ctx({ now: NOW + 20 }));
    if (!later.ok) throw new Error(later.why);
    expect(admit(later.state, "rosa@beacon.dev", NOW + 10).ok).toBe(true);
  });

  it("never gives anyone a role, and never more than its Guild (property)", () => {
    fc.assert(
      fc.property(fc.constantFrom("crew", "pilots", null), fc.boolean(), (guildId, domain) => {
        const s = ok(state(), "ann", { t: "allow:add", pattern: domain ? "@beacon.dev" : "rosa@beacon.dev", ...(guildId ? { guildId } : {}) });
        const r = admit(s, "rosa@beacon.dev");
        if (!r.ok) return false;
        const roles = companyRoles(r.state, "rosa");
        return !roles.admin && roles.managerOf.size === 0 && roles.leadOf.size === 0 && [...roles.memberOf].every((g) => g === guildId);
      }),
    );
  });

  it("refuses more than the limit", () => {
    let s = state();
    s = { ...s, allowed: Object.fromEntries(Array.from({ length: COMPANY_LIMITS.allowed }, (_, k) => [`a${k}`, { id: `a${k}`, pattern: `p${k}@x.io`, guildId: null, addedById: "ann", at: NOW, usedBy: [] }])) };
    no(s, "ann", { t: "allow:add", pattern: "one@more.io" });
  });
});

describe("company mode (Requirement 60)", () => {
  const company = (): CompanyState => ({ ...state(), mode: "company" });

  it("lets a manager place any repository the App reads, without asking GitHub", () => {
    let s = ok(company(), "pam", { t: "repo:set", repo: "hush", projectId: "atlas" }, { githubLevel: undefined });
    expect(s.repos.hush!.projectId).toBe("atlas");
    no(company(), "pam", { t: "repo:set", repo: "hush", projectId: "comet" });
    for (const who of ["lee", "max", "zed"]) no(company(), who, { t: "repo:set", repo: "hush", projectId: "atlas" });
    s = ok(s, "ann", { t: "repo:set", repo: "hush", projectId: "comet" }, { githubLevel: "none" });
    expect(s.repos.hush!.projectId).toBe("comet");
    // Outside company mode GitHub's word is still needed.
    no(state(), "pam", { t: "repo:set", repo: "hush", projectId: "atlas" }, { githubLevel: "read" });
  });

  it("offers managers every repository to place, readable or not", () => {
    const v = companyView(company(), "pam", new Set(), NOW);
    expect(v.companyMode).toBe(true);
    expect(v.repos.map((r) => r.name)).toEqual(["altar", "hush"]);
    expect(v.projects.find((p) => p.id === "atlas")!.repos).toEqual(["altar"]);
    expect(companyView(state(), "pam", new Set(), NOW).repos).toEqual([]);
    expect(companyView(company(), "max", new Set(), NOW).repos).toEqual([]);
  });
});
