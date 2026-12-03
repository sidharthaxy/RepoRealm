import { EMPTY_COMPANY, type CompanyState, type CompanyTeam } from "../domain/company.ts";
import { GUILDS, PEOPLE, REPOS } from "./data.ts";

/**
 * Hollowmere Inc. as a company (Requirement 53.4): the Demo_Realm's cast in projects and teams.
 * Each Guest gets their own copy with themself as an admin, so they can try everything; their
 * changes are theirs alone and never touch the world or anyone's access.
 */
export function demoCompany(you: { id: string; name: string }): CompanyState {
  const people = Object.fromEntries(PEOPLE.map((p) => [p.id, { id: p.id, name: p.name, login: p.id, admin: false, owner: false }]));
  people[you.id] = { id: you.id, name: you.name, login: "you", admin: true, owner: false };
  const of = (guild: string) => PEOPLE.filter((p) => p.guild === guild);
  const teams: CompanyTeam[] = GUILDS.filter((g) => g.foyer !== "hidden").map((g) => ({ id: g.id, name: g.name, source: "github", projectId: null, archived: false, members: of(g.id).map((p) => ({ id: p.id, lead: !!p.guildmaster })) }));
  const pick = (guild: string, k: number) => of(guild)[k % Math.max(1, of(guild).length)]!.id;
  const made = (id: string, name: string, projectId: string, ids: string[]): CompanyTeam => ({ id, name, source: "realm", projectId, archived: false, members: [...new Set(ids)].map((m, k) => ({ id: m, lead: k === 0 })) });
  teams.push(
    made("lantern-crew", "Lantern Crew", "demo-lantern", [pick("frontend", 0), pick("frontend", 1), pick("backend", 0)]),
    made("moonlit-testers", "Moonlit Testers", "demo-lantern", [pick("backend", 1), pick("platform", 0)]),
    made("night-forge", "Night Forge", "demo-forge", [pick("platform", 1), pick("backend", 0)]),
  );
  teams.find((t) => t.id === "frontend")!.members.push({ id: you.id, lead: false });
  return {
    ...EMPTY_COMPANY,
    people,
    projects: {
      "demo-lantern": { id: "demo-lantern", name: "Lantern Launch", archived: false, managers: [pick("frontend", 2)] },
      "demo-forge": { id: "demo-forge", name: "Night Forge", archived: false, managers: [pick("platform", 0)] },
    },
    teams: Object.fromEntries(teams.map((t) => [t.id, t])),
    repos: Object.fromEntries(Object.keys(REPOS).map((name) => [name, { name, projectId: name === "hollowmere-web" ? "demo-lantern" : name === "hollowmere-infra" ? "demo-forge" : null }])),
  };
}
