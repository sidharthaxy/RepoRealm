import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { canAddRepo, canEnter, canManageGuild, canPlaceRepo, readableInCompany, canManageMembers, canManageProject, canRemoveFromGuild, canRemoveFromRealm, canSetAdmin, canSetLead, canSetManager, projectsOf, rankIn, readableIn, type CompanyGuild, type CompanyRoles } from "../src/access.ts";

/**
 * Property 22: Two keys.
 * Validates: Requirements 51.3, 51.4, 52.3, 53.1, 53.2
 */

const REPOS = ["web", "api", "ops", "lab", "site"];
const PROJECTS = ["p1", "p2"];
const GUILDS = ["g1", "g2", "g3", "gh"];

const guilds = fc.tuple(...GUILDS.map((id) => fc.record({ source: fc.constantFrom<"github" | "realm">("github", "realm"), project: fc.option(fc.constantFrom(...PROJECTS)) }).map(({ source, project }): CompanyGuild => ({ id, source, projectId: source === "realm" ? project : null }))));
const roles: fc.Arbitrary<CompanyRoles> = fc.record({ admin: fc.boolean(), owner: fc.boolean(), managers: fc.subarray(PROJECTS), member: fc.subarray(GUILDS), leads: fc.subarray(GUILDS) }).map((r) => ({ admin: r.admin || r.owner, owner: r.owner, managerOf: new Set(r.managers), memberOf: new Set(r.member), leadOf: new Set(r.leads.filter((g) => r.member.includes(g))) }));
const projectOfRepo = fc.record(Object.fromEntries(REPOS.map((r) => [r, fc.option(fc.constantFrom(...PROJECTS))])) as Record<string, fc.Arbitrary<string | null>>);
const reads = (r: CompanyRoles, gs: CompanyGuild[], github: string[], of: Record<string, string | null>) => readableIn(github, (x) => of[x], projectsOf(r, gs), r.admin);

describe("Property 22: two keys", () => {
  it("what a Player can read is a subset of what GitHub allows, whatever their roles", () => {
    fc.assert(
      fc.property(roles, guilds, fc.subarray(REPOS), projectOfRepo, (r, gs, github, of) => {
        const out = reads(r, gs, github, of);
        for (const x of out) expect(github).toContain(x);
        // Exactly: no Project, or an admin, or someone of that Project.
        for (const x of github) {
          const p = of[x];
          const inside = !p || r.admin || r.managerOf.has(p) || gs.some((g) => g.projectId === p && r.memberOf.has(g.id));
          expect(out.includes(x)).toBe(inside);
        }
        const facts = { isGuest: false, realmIsDemo: false, realmMember: true, guildsOf: r.memberOf, readableRepos: new Set(out), foyer: {}, admittedByKnock: new Set<string>() };
        for (const x of REPOS) if (!github.includes(x)) expect(canEnter(facts, { kind: "crypt", id: x })).toBe(false);
      }),
      { numRuns: 500 },
    );
  });

  it("without Projects nothing changes", () => {
    fc.assert(
      fc.property(roles, guilds, fc.subarray(REPOS), (r, gs, github) => {
        expect(reads(r, gs, github, {})).toEqual(github);
      }),
    );
  });

  it("being given any role, Guild, or admin rights never adds a repository GitHub keeps closed", () => {
    fc.assert(
      fc.property(roles, roles, guilds, fc.subarray(REPOS), projectOfRepo, (r, more, gs, github, of) => {
        const grown: CompanyRoles = { admin: r.admin || more.admin, owner: r.owner, managerOf: new Set([...r.managerOf, ...more.managerOf]), memberOf: new Set([...r.memberOf, ...more.memberOf]), leadOf: new Set([...r.leadOf, ...more.leadOf]) };
        for (const x of reads(grown, gs, github, of)) expect(github).toContain(x);
        // Losing roles never opens anything either.
        const before = new Set(reads(grown, gs, github, of));
        for (const x of reads(r, gs, github, of)) expect(before.has(x)).toBe(true);
      }),
      { numRuns: 300 },
    );
  });

  it("nobody changes their own role, and nobody below admin touches someone of their rank or higher", () => {
    fc.assert(
      fc.property(roles, roles, guilds, (by, target, gs) => {
        expect([canSetManager(by, true), canSetAdmin(by, by, true), canRemoveFromRealm(by, by, true)]).toEqual([false, false, false]);
        for (const g of gs) {
          expect(canSetLead(by, by, g, true)).toBe(false);
          if (!by.admin && canRemoveFromGuild(by, target, g, false)) expect(rankIn(target, g)).toBeLessThan(rankIn(by, g));
          if (!by.admin && canSetLead(by, target, g, false)) expect(rankIn(target, g)).toBeLessThan(2);
          // GitHub teams are never managed here.
          if (g.source === "github") expect([canManageGuild(by, g), canManageMembers(by, g), canRemoveFromGuild(by, target, g, true), canSetLead(by, target, g, false)]).toEqual([false, false, false, false]);
          // A Guildmaster manages people, not the Guild itself.
          if (canManageGuild(by, g)) expect(canManageMembers(by, g)).toBe(true);
        }
        if (!by.admin) expect([canSetManager(by, false), canSetAdmin(by, target, false), canRemoveFromRealm(by, target, false)]).toEqual([false, false, false]);
        if (target.owner) expect([canSetAdmin(by, target, false), canRemoveFromRealm(by, target, false)]).toEqual([false, false]);
      }),
      { numRuns: 500 },
    );
  });

  it("a repository joins a Project only with maintain or admin on GitHub, and a say in both Projects", () => {
    fc.assert(
      fc.property(roles, fc.constantFrom(...PROJECTS), fc.constantFrom("admin", "maintain", "write", "triage", "read", "none"), fc.option(fc.constantFrom(...PROJECTS)), (by, p, level, cur) => {
        const ok = canAddRepo(by, p, level, cur);
        expect(ok).toBe((by.admin || by.managerOf.has(p)) && ["admin", "maintain"].includes(level) && (!cur || by.admin || by.managerOf.has(cur)));
        if (ok) expect(canManageProject(by, p)).toBe(true);
      }),
      { numRuns: 300 },
    );
  });
});

/**
 * Property 23: Company mode.
 * Validates: Requirements 60.2, 60.3
 */
describe("Property 23: in company mode the Project is the key", () => {
  const readsCompany = (r: CompanyRoles, gs: CompanyGuild[], all: string[], of: Record<string, string | null>) => readableInCompany(all, (x) => of[x], projectsOf(r, gs), r.admin);

  it("a Player reads exactly the repositories of their Projects (all placed ones as an admin), and never one in no Project", () => {
    fc.assert(
      fc.property(roles, guilds, fc.subarray(REPOS), projectOfRepo, (r, gs, all, of) => {
        const out = readsCompany(r, gs, all, of);
        for (const x of all) {
          const p = of[x];
          const inside = !!p && (r.admin || r.managerOf.has(p) || gs.some((g) => g.projectId === p && r.memberOf.has(g.id)));
          expect(out.includes(x)).toBe(inside);
        }
        for (const x of out) expect(all).toContain(x);
      }),
      { numRuns: 500 },
    );
  });

  it("being in no Project and not an admin opens nothing", () => {
    fc.assert(
      fc.property(fc.subarray(REPOS), projectOfRepo, (all, of) => {
        const nobody: CompanyRoles = { admin: false, managerOf: new Set(), leadOf: new Set(), memberOf: new Set() };
        expect(readsCompany(nobody, [], all, of)).toEqual([]);
      }),
    );
  });

  it("only an admin or the Project's manager places a repository, with a say in the Project it leaves", () => {
    fc.assert(
      fc.property(roles, fc.constantFrom(...PROJECTS), fc.option(fc.constantFrom(...PROJECTS)), (r, to, from) => {
        expect(canPlaceRepo(r, to, from)).toBe(canManageProject(r, to) && (!from || canManageProject(r, from)));
        if (!r.admin && r.managerOf.size === 0) expect(canPlaceRepo(r, to, from)).toBe(false);
      }),
    );
  });
});
