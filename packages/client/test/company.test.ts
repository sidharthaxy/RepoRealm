import { RealmSim, type CompanyView } from "@reporealm/shared";
import { describe, expect, it } from "vitest";
import { addableRepos, allowedOn, companyRole, inviteCodeIn, inviteLink, myRoles, myTeams, notIn, portalTabs, timeLeft } from "../src/ui/companyModel.ts";

/** Task 4.11: the Company tab's words and lists. */
const view = () => {
  const s = new RealmSim({});
  s.join({ id: "me", name: "Me", guild: "frontend", isGuest: true });
  return s.request("me", { kind: "company" })!;
};

describe("the Company tab", () => {
  it("puts an invite's code in the fragment and reads it back, and nothing else", () => {
    const code = "aB3_-".repeat(8);
    const link = inviteLink("https://realm.example", code);
    expect(new URL(link).search).toBe("");
    expect(inviteCodeIn(new URL(link).hash)).toBe(code);
    for (const bad of ["", "#invite=", "#invite=short", `#invite=${code}&x=1`, `#other=${code}`]) expect(inviteCodeIn(bad)).toBeNull();
  });

  it("offers repositories not in the project, and people not in the team", () => {
    const v = view();
    expect(addableRepos(v, "demo-lantern")).not.toContain("hollowmere-web");
    expect(addableRepos(v, "demo-lantern")).toContain("hollowmere-api");
    const team = v.projects[0]!.teams[0]!;
    const rest = notIn(v, team.members.map((m) => m.id)).map((p) => p.id);
    for (const m of team.members) expect(rest).not.toContain(m.id);
    expect(rest.length).toBe(v.people.length - team.members.length);
  });

  it("says how long an invite lasts and what the viewer is", () => {
    const H = 3_600_000;
    expect([7 * 24 * H, 30 * H, H, 10].map((ms) => timeLeft(ms, 0))).toEqual(["7 days left", "30 hours left", "1 hour left", "less than an hour left"]);
    const v = view();
    expect(companyRole(v)).toContain("only for you");
    const plain = { ...v, sandbox: undefined };
    expect(companyRole(plain)).toContain("company admin");
    expect(companyRole({ ...plain, admin: false, projects: [], github: [], manages: false })).toContain("Ask a project manager");
  });
});

describe("the Portal (Requirement 58)", () => {
  it("gives the demo Guest every tab, highest role first", () => {
    const v = view();
    expect(portalTabs(v)).toEqual(["admin", "projects", "team", "me"]);
    expect(myRoles(v)).toEqual(["Company admin", "Project manager of Night Forge", "Guildmaster of Night Forge", "Member of Frontend"]);
    expect(myTeams(v).map((t) => [t.team.name, t.project?.name ?? null])).toEqual([["Night Forge", "Night Forge"], ["Frontend", null]]);
  });

  it("shows everyone Me, and only the tabs of the roles they have", () => {
    const base = view();
    const member: CompanyView = { ...base, admin: false, projects: base.projects.map((p) => ({ ...p, managers: p.managers.filter((m) => m.id !== base.you), teams: p.teams.map((t) => ({ ...t, members: t.members.map((m) => ({ ...m, lead: m.id === base.you ? false : m.lead })) })) })) };
    expect(portalTabs(member)).toEqual(["me"]);
    const lead: CompanyView = { ...member, projects: base.projects.map((p) => ({ ...p, managers: p.managers.filter((m) => m.id !== base.you) })) };
    expect(portalTabs(lead)).toEqual(["team", "me"]);
  });

  it("lists every allowed sign-in under Admin, and only the manager's own teams' under Projects", () => {
    const v = view();
    expect(allowedOn(v, "admin").map((a) => a.pattern).sort()).toEqual(["@hollowmere.test", "ike@nightforge.test", "rosa@hollowmere.test"]);
    expect(allowedOn(v, "projects").map((a) => a.pattern)).toEqual(["ike@nightforge.test"]);
  });
});
