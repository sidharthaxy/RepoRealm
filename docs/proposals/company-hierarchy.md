# Proposal: company, projects, and teams inside RepoRealm

> **Not approved, not built.** 3 Dec 2026. It changes principle 1 and architecture rule 5, so it needs the owner's yes first.

## The idea in one line

**Two keys.** RepoRealm decides the *office* (who is in which project and team, and who leads). GitHub decides the *code* (who can read a repository). A RepoRealm role can take access away. It can never open a private repository that GitHub keeps closed.

## The hierarchy

| Level | In the world | Who leads | Comes from |
|---|---|---|---|
| Company | Realm | **Company admin** (Realm Warden) | Created at set-up. Organization owners start as admins |
| Project (new) | Campaign | **Project manager** (Marshal) | Created by an admin |
| Team | Guild, with its Hall | **Team lead** (Guildmaster) | Created by a project manager, or synced from a GitHub team |
| Person | Adventurer | – | Invited, or synced from the GitHub organization |
| Repository | Crypt | Keeper | Added to a project by its project manager |

GitHub teams still sync as today, into a default project called **Company**, so existing set-ups keep working with no extra steps. A person can be in several teams and projects. A repository belongs to one project, so it's always clear who manages it.

## Who can do what

| Action | Admin | Project manager (own projects) | Team lead (own team) | Member |
|---|---|---|---|---|
| Create, rename, archive a project; choose its managers | Yes | – | – | – |
| Connect the GitHub App | Yes | – | – | – |
| Add a repository to a project | Yes* | Yes* | – | – |
| Create, rename, archive a team | Yes | Yes | – | – |
| Invite, move, or remove people | Yes | Yes | Invite and remove, own team | – |
| Choose a team lead | Yes | Yes | – | – |
| Choose a Keeper | Yes | Yes | Yes | – |
| Foyer, labels, Slack link, hunts | Yes | Yes | Yes | – |
| Leave a team | Yes | Yes | Yes | Yes |

\* Only a repository the App can see and where **their own GitHub permission is maintain or admin**. Otherwise a manager could expose someone else's repository.

Safety rules: the last admin can't be removed or demoted. Nobody can remove someone of equal or higher rank (admins can remove managers and other admins). Nobody can raise themselves. Archive replaces delete, so nothing is lost by a click.

## Inviting someone

1. The manager picks a team and role and gets a **Raven**: a single-use link that expires in 7 days. They send it themselves, so no email service is needed. Only a hash is stored.
2. The person opens it and registers by signing in with GitHub. **Any GitHub account works; they don't need to be in the organization.**
3. If the Raven names a GitHub username, only that account can use it. If not, the manager gets a **Join Card** to confirm who arrived, so a forwarded link isn't enough.
4. They land in their Guild Hall with a welcome.

**Repositories.** Being in a project doesn't grant private code. RepoRealm stays read-only on GitHub, so the manager sees "Needs GitHub access" with a link to that repository's access page. Until access is granted, the person sees a locked "Private repository" Portal and **Ask the Keeper**, both already built. Everything else works: Hall, Tavern, chat, Meets, Almanac.

## Removing someone

- **From a project:** they leave its teams at once, are moved to the Tavern, and lose its Crypts *in RepoRealm* even if GitHub still lets them read. Their claims and unused invites there end, and Keeper roles go back to the default.
- **From the company:** all of that, plus sign-out and revoked `rr` tokens. A block stops the next GitHub sync from adding them back.
- The manager is reminded, with a link, that **GitHub access must be removed on GitHub**.
- It is private. No announcement, no leaderboard entry, no animation that shames anyone. XP and trophies stay theirs.

## The access rule

`canEnter` stays the only gate:

| Area | Today | Proposed |
|---|---|---|
| Crypt | GitHub read | GitHub read **and** member of its project (default project: GitHub read, as today) **and** not blocked |
| Hall, Forest | Guild member | Same; Guild members can now come from RepoRealm too |
| Tavern | Organization member | Company member |
| War Room | Both Guilds' members | Same |

Every Crypt entry the new rule allows is one the old rule also allowed. That is a testable property (a new Property 22), and it keeps the safety promise true: *if you can't see a repository on GitHub, you can't enter its Crypt.*

## The game side

- **Charter Desk** in the Tavern opens one Company panel: projects, teams, people, invites. Buttons appear only for those who can use them.
- **Ravens** deliver invites. Founding a team raises its banner, and a new lead gets a short fanfare (sounds and sprites we already have).
- **Campaign Hall** (later): the War Room layout, shared by all teams in a project, with one Bounty Board.
- No XP for roles, invites, or time. Managers see team progress, never a person's activity.
- A short log records role changes (who changed whose role, when), visible to admins and that project's managers only. It records decisions, not activity.

## What changes in the code

| Part | Change |
|---|---|
| Database | `Project`, `ProjectManager`, `Invite`, `RoleChange`; `source` (`github` or `realm`) on `Guild` and `OrgMember`; `blockedAt` on `OrgMember`; `projectId` on `Guild` and `Repo` |
| Sync | Touch only `github` rows. Today it deletes every Guild and member GitHub doesn't list |
| Access | New pure functions beside `canSetKeeper` in `shared/src/access.ts`; one project check in `canEnter` |
| Forest | Creatures become per viewer. **Must come first:** today the whole Guild shares them, which would leak issues to members without GitHub read |
| Sign-in | Invite acceptance in `server/src/http/auth.ts` |
| Client | One lazy-loaded Company panel |

`Player.githubId` stays required at first, so signing in stays GitHub-only.

## Stages

**A. Core.** (1) per-viewer Forest, (2) tables and `source`-safe sync, (3) access rules, (4) projects, teams, roles, (5) invites and removal, (6) Company panel, (7) Demo Realm hierarchy so judges can see it.

**B. Later.** Campaign Hall; turn a synced GitHub team into a RepoRealm one; several GitHub organizations in one company.

**C. Later.** People without GitHub (Google sign-in or passkeys); companies with no GitHub at all.

## Risks

- It touches sign-in, sync, and access at once, and 95 database tests haven't run yet. **Stage A should start only after 5.1**, so each step can be checked on a real database.
- It moves Properties 9 and 21. **The teammate should hold task 2.3 (Property 21)** until this is decided.
- Judges use the Demo Realm, so only step 7 is visible to them.
