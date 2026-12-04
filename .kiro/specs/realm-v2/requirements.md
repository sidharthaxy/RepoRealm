# Requirements Document: RepoRealm v2

## Introduction

RepoRealm v2 makes the world easier to move around and easier to meet in, makes it more haunted
without making it louder, and goes deeper with Kiro. It extends the original spec in
`.kiro/specs/repo-realm/` (Requirements 1–36, Properties 1–16); numbering continues from there.
Every rule of the original spec still holds: access comes only from GitHub, every enemy comes from
real repository state, Familiars and MCP never change enemies, RepoRealm never writes to GitHub,
and nothing tracks individuals.

### Why

- **Moving around is confusing.** There are four ways to travel (doors and portals, the Waystone,
  the back arrow, exits), no map, and no way to see which Crypt is haunted before entering it.
- **Meeting people is tricky.** Invites, Signal Flares, knocks, Tables, and Encounters each work
  differently and each has its own prompt. An invite can only pull someone to you.
- **The HUD is cryptic.** Ten buttons labelled with single letters; guest-only dead ends (voice,
  Google sync) look broken.
- **Kiro coverage has gaps.** No custom agents, no Powers, no Crew or Web use, shell-only hooks.

### Scope

In scope: Requirements 37–50 and the launch tasks in `tasks.md`. Out of scope: new runtime services,
paid services, anything that writes to GitHub, per-person activity data.

### Decisions (3 Dec 2026)

- The map opens with **Tab** (M stays mute).
- Joining a person **always asks them first**.
- No film or game characters. Public-domain folklore only, in original designs.
- Each repository gets one **Keeper** (Requirement 50). A full admin "build your own Guilds" set-up is
  roadmap only: it does not fit the deadline.
- Superseded on 3 Dec, 23:30: companies, projects, and RepoRealm-made teams are in scope (Requirements 51–53),
  by the owner's decision. See `docs/proposals/company-hierarchy.md`.
- All accounts and API keys are added at the end (Phase 5). Development runs on the offline Demo
  Realm and the fixture GitHub organization.

---

## Glossary (new terms)

- **Realm_Map**: A panel showing every Area a Player can reach, with live counts, opened with Tab
  or at a Waystone. Replaces the Waystone_Directory list.
- **Room_Map**: The Realm_Map's view while the Player is inside a Crypt: that Crypt's Rooms.
- **Join_Card**: The single prompt used for every request to be somewhere together: join, meet,
  invite, Signal Flare, and knock.
- **Meet**: A request from one Player to several people to gather at one Spot.
- **Spot**: A place to meet: a Tavern Table, a Room of a Crypt, or a War_Room.
- **Will_o_Wisp**: A small floating light that leads a Player along a path; decoration with a job.
- **Headless_Horseman**: A creature for a ready-for-review pull request with no submitted review
  for the review period (default 0: from the moment it waits for review).
- **Mummy**: A creature for an open dependency-update pull request opened by Dependabot or Renovate.
- **Banshee**: A creature for a failing latest check suite on a repository's default branch.
- **Town_Crier**: A Guild-level daily digest on the Tavern notice board, read by the Witch.
- **Spookiness**: A per-device setting, Low, Normal, or Max, for fog, particles, and motion.
- **Bestiary**: A tab of the Realm_Map with one picture and one line per creature.
- **RepoRealm_Power**: A Kiro Power bundling the RepoRealm MCP server, steering, and hooks.
- **Keeper**: The one Player responsible for a repository's Crypt. A label and a notification target,
  never a permission.

---

### Requirement 37: Realm Map

**User Story:** As a developer, I want one map of every place I can go, with what is happening
there, so I can travel in one step and see where help is needed.

#### Acceptance Criteria

1. WHEN a Player presses Tab outside a text field, or interacts with a Waystone, THE Client SHALL
   open the Realm_Map; Tab or Esc SHALL close it.
2. THE Realm_Map SHALL show the Tavern, the Player's Guild_Hall(s), each Crypt the Player can read,
   each of their Guilds' Haunted_Forests, their War_Rooms, and other visible Guilds' Halls.
3. THE Realm_Map SHALL lay places out like the Guild_Hall: Crypts in a row in the same order as the
   Portals on the Hall's back wall; Tavern, Forest, and War_Room doors on the left in the same
   order as the Hall's left wall; other Guilds to the side.
4. Each place SHALL show live counts (Ghosts, Gremlins, Merge_Liches, Spike_Traps, open Forest
   items as relevant) and the number of Players there, never names of Players who hide their
   location.
5. THE Realm_Map SHALL mark the Player's current place ("You are here").
6. WHEN a Player clicks a place they can enter, THE Client SHALL send the existing `travel` action;
   access SHALL be decided only by `canEnter`.
7. Places the Player cannot enter SHALL be shown greyed with the reason (for example "Knock to
   enter", "GitHub doesn't give you access"); hidden Guilds SHALL not be shown at all.
8. THE Realm_Map SHALL have a "Guilds & People" tab with everything the Waystone_Directory offered
   (search, people, Visit Foyer, Knock, Propose and Dissolve Alliance).
9. THE Realm_Map SHALL work the same for Guests in the Demo_Realm and offline in `LocalSource`.

### Requirement 38: Room Map inside a Crypt

**User Story:** As a developer in a big repository, I want to see its Rooms and walk to the
haunted one without getting lost.

#### Acceptance Criteria

1. WHILE the Player is in a Crypt, THE Realm_Map SHALL open on the Room_Map, with a button back
   to the whole Realm.
2. THE Room_Map SHALL draw each Room with its folder name, coloured by Room health (clean, haunted),
   with markers for Ghosts, Gremlins, the Merge_Lich, and Spike_Traps, the exit, and the Player.
3. WHEN a Player clicks a Room, THE Client SHALL walk the character there with the shared path
   finder (`findPath`) and SHALL close the map.

### Requirement 39: Clear navigation

**User Story:** As a first-time visitor, I want every button and door to say what it does.

#### Acceptance Criteria

1. Every HUD button SHALL show a name on hover and focus, and the bar SHALL group actions apart
   from system buttons (settings, mute).
2. THE back arrow SHALL become a labelled "Map" button that opens the Realm_Map; leaving to the
   title screen SHALL move into Settings.
3. Every door, Portal, and exit SHALL show a permanent signpost with its destination.
4. Guests SHALL not see controls they cannot use (voice, Google Calendar connection); the
   Almanac SHALL still open with the demo calendar.

### Requirement 40: Join a person

**User Story:** As a developer, I want to go to a teammate who could use help, if they agree.

#### Acceptance Criteria

1. THE Realm_Map's people list and every Adventurer_Card SHALL offer "Ask to join" for online
   Players who share their location.
2. WHEN a Player asks to join, THE Server SHALL send the other Player a Join_Card; nothing SHALL
   move until they accept.
3. WHEN the other Player accepts and the asker can enter that Area by `canEnter`, THE Server SHALL
   place the asker next to them; otherwise THE Server SHALL tell the asker why and move nobody.
4. Players in a Sealed_Chamber SHALL not receive requests; requests SHALL expire after the
   existing invite TTL; a Player SHALL have at most one open join request.

### Requirement 41: Meet (team-ups)

**User Story:** As a developer, I want to pull a few people together at one spot with one click.

#### Acceptance Criteria

1. THE HUD SHALL have a "Meet" button that lets the Player pick a Spot (a Tavern Table, a Room of a
   Crypt they can read, or one of their War_Rooms) and up to 8 online people.
2. THE Server SHALL send each person one Join_Card naming the Spot and the organiser.
3. WHEN a person accepts, THE Server SHALL check `canEnter` for the Spot's Area; if allowed, it
   SHALL place them at the Spot (seated, when the Spot is a Table); if not, it SHALL tell the
   organiser that this person can't enter there.
4. THE organiser SHALL be moved to the Spot when they send the Meet.
5. A Meet SHALL never grant access that `canEnter` denies (Property 18).

### Requirement 42: One Join Card

**User Story:** As a developer, I want every "come here" request to look and work the same.

#### Acceptance Criteria

1. Invites, Signal Flares, knocks, join requests, and Meets SHALL use one Join_Card component and
   one notification kind, with a line saying what kind it is.
2. A Join_Card SHALL show who, where, and Accept / Not now; Y and N SHALL answer it when no
   permission prompt is open.
3. WHEN several cards arrive, THE Client SHALL queue them and show one at a time.
4. The Server's existing rules for each kind (TTLs, Sealed_Chamber, knock admission) SHALL stay.

### Requirement 43: Halloween creatures from real state

**User Story:** As a team, I want the world to warn us about stalled reviews, stale dependencies,
and a red main branch, in the same playful way as Ghosts.

#### Acceptance Criteria

1. THE Server SHALL keep a Headless_Horseman for each open, non-draft pull request that has had no
   submitted review for the review period (default 0, so a new pull request shows at once) since it was opened or marked ready;
   it SHALL leave when a review is submitted, the pull request becomes a draft, or it closes.
2. THE Server SHALL keep a Mummy for each open pull request opened by `dependabot[bot]` or
   `renovate[bot]`; it SHALL leave when the pull request closes or merges.
3. THE Server SHALL keep one Banshee per repository WHILE the latest check suite on its default
   branch has failed; it SHALL leave when a later one succeeds.
4. Each creature SHALL come only from GitHub webhooks and stored state, through pure domain
   reducers; Familiars and MCP SHALL not change them (Property 6 extends to them).
5. Interacting with a Horseman or Mummy SHALL open its pull request on GitHub; no XP SHALL be
   awarded for creatures.
6. At most one Headless_Horseman SHALL ride in a Guild_Hall at a time and at most 3 creatures
   SHALL be drawn per Room; the Realm_Map SHALL show the full counts (Property 19).
7. The GitHub App manifest SHALL add the `pull_request_review` event; permissions SHALL stay
   read-only.
8. THE Demo_Realm SHALL include one of each creature.

### Requirement 44: Guides and keepers

**User Story:** As a developer, I want the world itself to show me the way.

#### Acceptance Criteria

1. WHILE a Player has a claimed target or an accepted Join_Card destination in their Area, a
   Will_o_Wisp SHALL float a few tiles ahead along the path to it.
2. A Witch at the Tavern notice board SHALL open the Town_Crier when a Player interacts with her.
3. A Scarecrow beside each Forest Bounty_Board SHALL open the board when a Player interacts with it.

### Requirement 45: Ambience, Spookiness, Bestiary

**User Story:** As a developer, I want a hauntingly beautiful world that never gets in my way.

#### Acceptance Criteria

1. Guild_Halls and Crypts SHALL gain moonlight through windows, drifting floor fog, flickering
   candles, and bats; all drawn by the Sprite Forge.
2. Each Portal SHALL glow by its Crypt's health: green when clean, purple when haunted.
3. THE Settings panel SHALL offer Spookiness (Low, Normal, Max), kept on the device; Low SHALL turn
   off fog, particles, and screen shake, and SHALL be the default when the browser asks for
   reduced motion.
4. THE Realm_Map SHALL have a Bestiary tab: each creature's picture and one line saying what it
   means in code.

### Requirement 46: Town Crier

**User Story:** As a team, I want a short morning summary of the dungeon, without anyone being
watched.

#### Acceptance Criteria

1. THE Town_Crier SHALL show, per Guild, counts for the last 24 hours: Ghosts risen and banished,
   Gremlins opened and closed, Merge_Liches summoned and defeated, and creatures present now.
2. The digest SHALL contain no per-person data: no names, no times online, no activity counts
   (Property 20).
3. THE MCP_Server SHALL offer `post_notice { guild, text }`, which posts a short note (at most 500
   characters, Zod-validated, rate-limited) to that Guild's notice board and can change nothing else.
4. A Kiro Crew scheduled job SHALL call `get_dungeon_state` and `post_notice` each morning to post
   the digest; without Crew, the Server's own digest SHALL still show.

### Requirement 47: RepoRealm Kiro Power

**User Story:** As a developer joining a RepoRealm team, I want to give Kiro the game's tools and
know-how in one install.

#### Acceptance Criteria

1. `powers/reporealm/` SHALL contain `plugin.json` (name, version, description, and keywords such as
   ghost, failing test, merge lich, flaky), `mcp.json` (the RepoRealm MCP server), and skills for
   hunting Ghosts and fighting the Merge_Lich. (Kiro's current format; `POWER.md` is its legacy one.)
2. THE README SHALL explain installing it from a local path or from GitHub.

### Requirement 48: Custom agents

**User Story:** As a developer, I want ready-made Kiro agents scoped to one job each.

#### Acceptance Criteria

1. `.kiro/agents/` SHALL contain `ghost-hunter` (fix one failing test), `lich-raider` (make a pull
   request's failing tests pass, then claim the commit), and `realm-oracle` (read-only: suggest
   what to fix first).
2. Each agent SHALL list only the tools its job needs; write access SHALL be limited to source and
   test paths; `realm-oracle` SHALL have no write or shell access.
3. Summon prompts SHALL be able to name an agent when the Kiro CLI supports it.

### Requirement 49: Hooks and steering v2

**User Story:** As a team using Kiro, I want guard rails that fire at the right moment.

#### Acceptance Criteria

1. A hook on Pre Tool Use for writes under `packages/shared/src/domain/` SHALL remind Kiro of
   architecture rule 8. (A tool hook can't match on paths, so it is a command that prints the reminder.)
2. A hook on Post Task Execution SHALL run the property tests.
3. A hook on Agent Stop SHALL report "done" through `rr` so the Familiar shows it in the world.
4. Steering SHALL add file-scoped files (art rules for `packages/client/src/forge/**`, security
   rules for `packages/server/**`) and one manual file with the demo script.

### Requirement 50: Keeper of each Crypt

**User Story:** As a developer, I want to know who looks after each repository, so I know whom to
ask; as an admin, I want to set that person.

#### Acceptance Criteria

1. Each Crypt SHALL have at most one Keeper. By default THE Server SHALL take the first user listed
   for `*` in the repository's CODEOWNERS file (`.github/CODEOWNERS`, `CODEOWNERS`, or
   `docs/CODEOWNERS`) who is a member of the Realm; otherwise a maintainer of a GitHub team that can
   read the repository; otherwise none.
2. A Guildmaster of a Guild that can read the repository, or a Realm admin (a GitHub organization
   owner), SHALL be able to change the Keeper to any Realm member who can read the repository.
3. THE Keeper's name and portrait SHALL show on the Crypt's Portal signpost, in the Lobby, and on the
   Realm_Map, with an "Ask the Keeper" button that sends a Join_Card (Requirement 40).
4. Headless_Horseman and Banshee notices for a repository SHALL go to its Keeper when online.
5. Being a Keeper SHALL never grant access: entering a Crypt SHALL still depend only on `canEnter`,
   and a Player who cannot read a repository SHALL see its Portal as locked with "Ask the Keeper
   for GitHub access" and no repository details (Property 21).
6. THE Demo_Realm SHALL give each demo Crypt a Keeper.

### Requirement 51: Company, projects, and teams

**User Story:** As a company admin, I want to set up projects with their own managers, teams, and
repositories, so the world matches how we work even when our GitHub teams don't.

#### Acceptance Criteria

1. A Realm admin SHALL be able to create, rename, and archive a Project and to choose its
   Project_Managers. Organization owners SHALL be Realm admins; an admin SHALL be able to make other
   members admins. THE Server SHALL refuse any change that leaves a Realm without an admin.
2. A Project_Manager of a Project, or a Realm admin, SHALL be able to create, rename, and archive
   Guilds in it, choose their Guildmasters, and add or remove their members.
3. A Project_Manager or admin SHALL be able to add a repository to a Project only WHEN the App can
   see it and their own GitHub permission on it is maintain or admin; a repository SHALL belong to at
   most one Project.
4. Nobody SHALL be able to change their own role, or remove or demote someone of a higher rank; only
   a Realm admin SHALL be able to change Project_Managers and admins.
5. A GitHub sync SHALL change only Guilds and members that came from GitHub; Guilds and members made
   in RepoRealm SHALL survive it. Without any Project, a Realm SHALL behave as before.
6. THE Server SHALL record each role change (who, whom, what, when) for admins and that Project's
   managers, and SHALL record no activity.

### Requirement 52: Invites and removal

**User Story:** As a project manager, I want to invite people to a team and remove them again.

#### Acceptance Criteria

1. WHEN a Guildmaster, Project_Manager, or admin makes an invite (a Raven) for a Guild they may
   manage, THE Server SHALL return a single-use link valid for 7 days and store only its hash.
2. WHEN a signed-in Player opens a valid invite, THE Server SHALL make them a Realm member and a
   member of the Guild. An invite that names a GitHub login SHALL work only for that login; any other
   SHALL wait until someone who may manage the Guild confirms it.
3. An invite or membership SHALL NOT grant access to any repository: entering a Crypt SHALL still
   need GitHub read access.
4. WHEN a Player is removed from a Guild, Project, or Realm, THE Server SHALL within 10 seconds move
   them out of Areas they may no longer enter, end their Claims there, and clear Keeper roles there.
   Removal from a Realm SHALL also revoke their Repo_Tokens and stop a sync from adding them back.
5. Removal SHALL be private: no notice board, chat, trophy, or animation SHALL mention it.

### Requirement 53: Two keys

**User Story:** As a security lead, I want roles in RepoRealm never to open code that GitHub keeps
closed.

#### Acceptance Criteria

1. A Player SHALL enter a Crypt only WHEN GitHub grants them read access AND, if its repository is in
   a Project, they are a member of one of its Guilds, one of its Project_Managers, or a Realm admin.
2. No Project, role, invite, or Guild made in RepoRealm SHALL ever add a repository to the ones a
   Player can read (Property 22).
3. Forest creatures and Bounty_Board items SHALL be shown only for repositories the viewer can read.
4. THE Demo_Realm SHALL show a company with Projects, managers, and teams that a Guest can explore.

### Requirement 54: Surroundings that fit the place

**User Story:** As a player, I want the space around a room to look like part of the world, not a flat colour.

#### Acceptance Criteria

1. Outside the floor and walls, every Area SHALL show a textured ground drawn by the Sprite Forge that fits its theme:
   grass in the Forest, cobbles around the Tavern and Halls, rubble with lava cracks around a Crypt, earth around a War_Room.
2. It SHALL move with the world, follow the time of day and lighting, and cost no more per frame than one sprite.
3. Moving parts (the lava's glow) SHALL scale with Spookiness and stop at Low.

### Requirement 55: Creatures in their own Crypt

**User Story:** As a developer, I want a creature to stand where its repository is, so I know what it is about.

#### Acceptance Criteria

1. Headless_Horsemen, Mummies, and the Banshee SHALL be drawn only inside the Crypt of their repository, in its Lobby,
   each with a sign naming what it stands for (a pull request number and title, or "main is red"). This replaces the
   Hall ride of Requirement 43.6; the per-Room cap stays.
2. In a Guild_Hall, a Portal whose Crypt has creatures SHALL show a small marker, for viewers who can read it.
3. The Realm_Map and the Bestiary SHALL say where creatures are found.

### Requirement 56: Sign in with Google

**User Story:** As a team member who isn't a developer, I want to sign in with my Google account.

#### Acceptance Criteria

1. The title screen SHALL offer "Sign in with Google" beside GitHub, using Google's OAuth code flow on the Server with the
   `openid email profile` scopes only. RepoRealm SHALL store the Google account id, name, and picture, never a Google token.
2. A Google account SHALL join a Realm only through an invite (Requirement 52). It SHALL never read a repository: with no
   GitHub account, GitHub grants it nothing (Requirement 53).
3. Without Google settings the button SHALL be hidden; `GOOGLE_FIXTURE=1` SHALL offer a pretend Google account for local tests.
4. No passwords SHALL be stored.


### Requirement 57: Who may sign in with Google

**User Story:** As a company admin or project manager, I want to say which email addresses may sign in, so that
people who aren't developers can join without an invite link, and nobody else can.

#### Acceptance Criteria

1. A company admin SHALL keep a list of allowed sign-ins for the Realm: single email addresses, or a whole company
   domain written `@company.com`. A domain that anyone can sign up for (gmail.com, outlook.com and the like) SHALL be refused.
2. A project manager SHALL add and remove single email addresses for the Guilds of the Projects they manage, never a
   domain and never for the whole Realm. An entry may name a Guild made in a Project; the person then lands in it.
3. A Google account SHALL be let in only when it is already a member of a Realm, its verified email matches an entry
   that is still good (its maker may still add it, its Guild is open), or it carries an open invite (Requirement 52).
   Anyone else SHALL see "Ask your company admin to add your email" and no Player SHALL be made.
4. At sign-in, and when an entry is added for someone already in the Realm, matching entries SHALL make them a member
   and put them in the entry's Guild, once per entry: someone later taken out of that Guild is not put back by it.
   Someone removed from the Realm comes back only through an entry made after the removal.
5. Removing an entry SHALL stop new sign-ins through it; it SHALL never remove a member (that is `member:remove`).
6. RepoRealm SHALL store the verified email of a Google account, lowercased, to match entries, and show it only to
   admins and the managers who may add entries. GitHub accounts keep joining through GitHub (Requirement 50).
   Requirement 56.1 and 56.2 change accordingly.

### Requirement 58: A portal for every role

**User Story:** As anyone in the company, I want one place that shows what my role lets me see and change.

#### Acceptance Criteria

1. The Portal SHALL be the Realm Map's Company tab, renamed Portal, also opened by a HUD button (no new shortcut). It SHALL show
   one tab per role the viewer has: Admin (people, admins, allowed sign-ins including domains, every Project, the
   change log), Projects (the Projects they manage: teams, repositories, allowed emails for their Guilds, invites),
   Team (the Guilds they lead: members, invites), and Me (their Projects, Guilds, managers and Guildmasters, and how
   they signed in). Everyone has Me.
2. Every button SHALL appear only for who may use it; the Server decides again (Requirement 53).
3. The Guest's Demo_Realm SHALL offer the same Portal on its own copy of the company.

### Requirement 59: Name boards over doors

**User Story:** As a player, I want to read where a door or Portal leads without labels floating over each other.

#### Acceptance Criteria

1. The name of a door, Portal, Guild_Hall, Crypt, or War_Room SHALL be painted on a wooden board fixed above its
   doorway, in the pixel font at a legible size, at most two lines, with "…" when longer.
2. Boards SHALL stay where they are (no bobbing) and SHALL not overlap one another in any built-in layout.
3. Labels of people, Keepers, and creatures stay as they are and appear only when near.
4. Clicking a name board SHALL take the Player through that door or Portal at once, by the same rules as walking into
   it (a locked Portal stays locked). The pointer SHALL show a hand over a board, and HUD boxes SHALL not catch clicks
   meant for the boards behind them.

### Requirement 60: Company mode

**User Story:** As a company admin, I want to connect GitHub once and decide in RepoRealm which repositories each project
has and who is in it, without mirroring every GitHub team and permission.

#### Acceptance Criteria

1. A Realm SHALL be in company mode by default (`ACCESS_MODE=company`; `github` keeps the v1 behaviour of Requirements 2
   and 53). In company mode the company's read-only GitHub App reads the repositories it was given; only the GitHub
   organization's owners (the account owner for a personal account) come from GitHub, as the first admins; GitHub teams
   are not mirrored, and everyone else joins through the Portal (allowed sign-ins, invites).
2. An admin, or a Project's manager, SHALL put any repository the App reads into the Project, without a GitHub
   permission of their own; moving one out of another Project needs a say there too.
3. A Crypt SHALL open to the members of its Project's teams, its managers, and admins, and to nobody else; a repository
   in no Project opens to nobody. No one's own GitHub access is asked (Property 23). This replaces the two keys of
   Requirement 53.1 in company mode: a Google account in a Project sees that Project's code.
4. Keepers, MCP, the Familiar, and `rr` SHALL follow the same rule. GitHub stays read-only.
5. The Portal SHALL say which repositories are in no Project yet, and the title screen SHALL tell someone with no Realm
   to ask for an invite.

### Requirement 61: Looking around

**User Story:** As a player on a laptop, I want to look around the world like in a map or a game, without zooming by
accident.

#### Acceptance Criteria

1. Two fingers on a trackpad, or a mouse wheel, SHALL move the view, never zoom. A pinch SHALL zoom one step at a time
   and SHALL not zoom the page.
2. Pressing and dragging on the world SHALL move the view; a click without a drag walks there as before.
3. Zoom in, zoom out, and "Back to you" SHALL be buttons beside Settings; `+` and `-` keep working. Walking brings the
   view back to the player; the view goes at most about 12 tiles from them.
4. The world SHALL fill its window whenever the window or the space around it changes size, with no empty band.
5. Pressing on one's own character and dragging SHALL walk it to the world spot under the pointer (a hand cursor shows
   over it, and while it is held the character glows green in a pulsing green ring); pressing anywhere else and dragging moves the view. Zooming or resizing SHALL never cut the rooms or move
   the name boards off their doors.

### Requirement 62: A guided tour

**User Story:** As a first-time visitor, I want to be shown around one thing at a time, instead of reading a list.

#### Acceptance Criteria

1. A guided tour SHALL replace the Demo guide panel. Each step SHALL ring one thing (a HUD button, the player, a name
   board, a Ghost, the Merge Lich, the Familiar) with a gold outline and a bobbing arrow, and say in one or two sentences
   what it is, with Back, Next, Skip, and the step count.
2. In the Demo_Realm, a Guest's steps SHALL have "Show me", which plays the scripted moment (`DEMO_STEPS`); others get
   the steps without them.
3. It SHALL start by itself the first time someone enters a world, never again unless asked, and Settings SHALL offer
   "Take the tour". It SHALL never block the game, add a shortcut, or move when motion is reduced.

### Requirement 63: Talk to someone

**User Story:** As a signed-in player, I want E next to a teammate to start talking, and to see clearly that I'm heard.

#### Acceptance Criteria

1. Next to a signed-in Player, when voice is allowed and off, E SHALL say "Talk to … (voice)" and join proximity voice
   (Requirement 25); otherwise E SHALL open their card. Tavern residents still talk.
2. Every person's card SHALL have "Talk (voice)". For a Guest or offline it SHALL say that voice is for signed-in
   teammates and point to chat.
3. When voice turns on, a banner SHALL say so and how many people near can hear; the microphone button SHALL breathe with
   a green ring while it is live (still when motion is reduced). Leaving voice SHALL say so briefly.
4. Voice SHALL need no new keys: public STUN, and TURN only through the existing optional `TURN_URLS`/`TURN_SECRET`.

### Requirement 64: Web only

**User Story:** As a company, I want RepoRealm to be a website: set up once in web dashboards, used by opening a link,
with Kiro CLI the only thing on anyone's computer.

#### Acceptance Criteria

1. Nobody SHALL need to run a script or install anything to set up or use RepoRealm, except Kiro CLI for those who want
   their agent in the world. `docs/deploy.md` SHALL take the owner through Neon, Render, Vercel, and GitHub by clicking.
2. The Server SHALL offer `/setup`: GitHub's app-manifest flow for the owner's organization (read permissions only), then
   the six settings to paste into the host's environment, shown once. Once the Server has an App, the page SHALL only say
   how to install it. It replaces `setup:github-app` for deployments.
3. The Server SHALL serve the MCP tools at `POST /mcp` (Streamable HTTP, stateless, JSON answers) with a Repo_Token as a
   Bearer header, with the same validation, rate limits, and rules as `POST /api/mcp/:tool`. The Portal's Me tab SHALL make
   a Repo_Token for the current Realm, show the Kiro config with it once, and list and revoke keys.
4. Without a Familiar_Bridge, a tool call that reads a repository the Player can read SHALL bring their Familiar into its
   Crypt; `report_progress` and `dispatch_agent_to_room` then work as with the bridge. Ten quiet minutes SHALL send it home.
5. A completed check suite on a repository's default branch SHALL stand in for a Test_Run: each failure annotation is a
   Ghost in its file's Room, a failed check without one is a Ghost in `.github/workflows`, at most 40 per suite; a green
   suite banishes the CI Ghosts. Other Ghosts are left alone. No tool or agent can make or remove one.
6. The `rr` CLI and the stdio MCP server stay as optional extras (local Ghosts, lint traps, streams, a bridged Familiar).

### Requirement 65: Private calls

**User Story:** As a signed-in player, I want to talk with one teammate privately, the way I'd step aside in an office.

#### Acceptance Criteria

1. Next to a signed-in Player (within 3 tiles, the same place), E SHALL say "Call … privately" and send them a "Private
   call" card; their card SHALL also offer "Call privately". Nothing starts until they answer Talk; the card lapses after
   30 seconds. Guests, demo teammates, Players in a Sealed_Chamber, and anyone already in a call can't be called.
2. In a call the two SHALL hear only each other at full volume, and nobody else SHALL hear either of them or be paired with
   them (Property: no third person is ever a voice peer of someone in a call). Voice opens by itself when the call starts.
3. Others SHALL see a lock over both characters, never who they are talking to. Both SHALL see a call bar with the other's
   name, the time, and Hang up.
4. A call SHALL end when either hangs up, leaves voice, enters a Sealed_Chamber, leaves the world, goes to another place,
   or walks more than 8 tiles away; the other is told why. Room voice comes back as before.
5. The old "Talk" SHALL be called "Room voice" and say that everyone near hears you. Nothing about a call is stored, and
   audio still goes browser to browser; the Server only decides who is paired. This supersedes Requirement 63.1.

### Requirement 66: A Room voice switch

**User Story:** As a signed-in player, I want one clear switch for voice where I can always see it.

#### Acceptance Criteria

1. The top-right corner, under the clock, SHALL show a "Room voice" switch for signed-in Players (Guests have no voice).
2. On SHALL join voice: the Player hears the people near them and is heard. Off SHALL close voice both ways: no hearing,
   no speaking, the microphone released, and any private call ended.
3. It SHALL show On (green, breathing) and Off plainly, and its tooltip SHALL say what each means. Mute (V) stays
   separate: still hearing, not heard.
