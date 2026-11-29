# Requirements Document

## Introduction

RepoRealm is a Halloween-themed, multiplayer, HD-2D world for remote engineering teams, built from their own GitHub repositories. A company's GitHub organization becomes a Realm; each GitHub team becomes a Guild with its own Guild Hall; each repository the team can access becomes a crypt behind that hall, with one Room per folder. Failing tests haunt rooms as Ghosts, open issues become Gremlins, pull requests with failing tests summon a Merge_Lich that seals the main-branch Vault, and lint errors become Spike_Traps. Every Realm has one shared Haunted Tavern for chance encounters between teams. Each Guild has a Haunted Forest of small bugs anyone may pick up. AI coding agents (Kiro) appear as Familiars whose real actions drive what they do in the world.

RepoRealm adds no permission system of its own: access follows GitHub organization membership, team membership, and repository permissions. It sits on top of the tools teams already use (GitHub, Slack, Jira) and links to them rather than replacing them.

The system is a TypeScript monorepo with five workspaces: `client` (React, Vite, Tailwind, Three.js via react-three-fiber), `server` (Node, Express, Socket.io, PostgreSQL with Prisma), `mcp-server`, `cli`, and `shared`. The Server is authoritative for all game state. Each Area's 60 Hz Game_Loop never writes to the database.

Visual design of the user interface (colors, typography, panel layouts) is specified in `/design`. Art assets (tiles, sprites, audio) are sourced under licenses that permit public distribution.

---

## Glossary

- **Realm**: The world of one GitHub organization (or one personal account). All its members can enter its Tavern.
- **Guild**: A GitHub team inside a Realm. For a personal account, the Realm has one Guild.
- **Guildmaster**: A maintainer of the GitHub team behind a Guild.
- **Adventurer** / **Player**: An authenticated human user controlling a character.
- **Area**: One separately simulated space: a Guild_Hall, a Crypt, the Tavern, a Haunted_Forest, or the Demo_Realm's equivalents. Moving between Areas is a Transition, not continuous walking.
- **Guild_Hall**: A Guild's home Area. Its front part is the Foyer.
- **Foyer**: The part of a Guild_Hall that visitors from other Guilds may enter, subject to the Guild's Foyer_Setting.
- **Foyer_Setting**: `open`, `knock`, or `hidden`, chosen by the Guildmaster.
- **Tavern**: The Realm's shared Area, entered through its single Tavern_Door.
- **Tavern_Door**: The one entrance through which every Player walks into the Tavern from their Guild_Hall.
- **Waystone**: An object in every Guild_Hall and in the Tavern that opens the Waystone_Directory and teleports the Player.
- **Waystone_Directory**: A searchable list of the Realm's visible Guilds and people, styled as a fast-travel menu.
- **Portal**: A doorway in a Guild_Hall leading into one of the Guild's Crypts.
- **Crypt**: The Area generated from one repository.
- **Room**: A part of a Crypt corresponding to one repository directory; also a chat channel.
- **Lobby**: The Room for the repository root; contains the Antechamber and Vault.
- **Corridor**: A passage joining a parent directory's Room to a child directory's Room.
- **Pillar**: A static obstacle in a Room representing one source file; its footprint scales with file size.
- **Gravestone**: A static obstacle in a Room's graveyard strip representing a source file not modified for the staleness period.
- **Test_ID**: The test file's repository-relative path joined with the test's full name (describe titles and test title), separated by ` > `.
- **Test_Run**: One CLI submission with the results of every test executed in one Vitest invocation, the list of test files included, a run timestamp, the commit SHA, and an optional pull request number.
- **Ghost**: An enemy representing one currently failing test, keyed by Test_ID, in the Room of the test file's directory.
- **Gremlin**: An enemy representing one open GitHub issue, keyed by issue number.
- **Merge_Lich**: A boss representing one open pull request to the default branch whose latest Test_Run has failing tests.
- **Antechamber** / **Vault**: The area in the Lobby where Merge_Liches appear, and the sealed area behind it representing the default branch.
- **Spike_Trap**: A hazard representing one source file with at least one lint error.
- **Player_HP**: A character's hit points, reduced by Spike_Traps and restored on respawn.
- **XP**: Experience points awarded only for verified, finished work.
- **Loot_Buff** / **Loot_Chest**: A temporary speed bonus, and a collectible that grants one.
- **Quest**: An issue or Ghost presented as a task card; quests are shown on the Bounty_Board.
- **Bounty_Board**: A board in each Guild_Hall listing the Guild's open quests from repositories the viewer can access.
- **Open_Pool**: The set of quests a Guild has opened up to anyone: open issues carrying one of the Guild's open labels (default `help wanted`, `good first issue`) and unclaimed Ghosts, in the Guild's Crypts.
- **Haunted_Forest**: A Guild's Area where creatures drawn from the Open_Pool wander and can be encountered.
- **Roll_the_Dice**: A Bounty_Board action that offers one random quest from the Open_Pool.
- **Blood_Moon_Hunt**: A time-boxed event started by a Guildmaster in which the Haunted_Forest holds the entire Open_Pool and a hunt leaderboard runs.
- **Alliance**: A link between two Guilds. Automatic when both GitHub teams can access the same repository; manual when two Guildmasters create one.
- **War_Room**: A shared Area for the members of two allied Guilds.
- **Adventurer_Card**: A Player's profile card: name, avatar, Class, Guilds, local time, status line, and Current_Quest.
- **Class**: A role a Player chooses (Illusionist, Warlock, Artificer, Ghost Hunter, Bard, Oracle).
- **Current_Quest**: The Player's most recent active work: a claimed Ghost or Gremlin, or their most recently updated open pull request.
- **Encounter**: An opt-in prompt shown when two Players come within range of each other in the Tavern.
- **Table**: A seating zone in the Tavern with an optional topic sign; Players seated at it share one voice group.
- **Invite**: A request sent to another Player to join the inviter in the Tavern.
- **Signal_Flare**: A help request shown as a beam over a Player's position and as a notification to their Guild.
- **Sealed_Chamber**: A Player's focus mode that blocks Encounters, Invites, and voice, except Signal_Flares from their own Guilds.
- **Emote**: A short character animation (wave, cheer, dance, high-five).
- **Familiar**: An in-world character representing one AI coding agent session (Kiro).
- **Familiar_Bridge**: The CLI process that runs a Kiro agent over the Agent Client Protocol (ACP) on the developer's machine and reports its activity to the Server.
- **Summon**: An in-game request that starts a Familiar session on the requesting Player's own machine, through their Familiar_Bridge.
- **Permission_Request**: An agent's request to perform an action that needs approval, shown in the world as the Familiar raising its hand.
- **Repo_Token**: A secret, revocable token authorizing the CLI and MCP_Server for one Realm. A CI token is not tied to a Player; a personal token (from `rr login`) is bound to one Player.
- **GitHub_App**: The read-only RepoRealm GitHub App, installed on organizations or accounts; it delivers Webhooks and authorizes sign-in.
- **Repo_Mirror**: A server-side blobless git clone of a repository, used to read trees, sizes, history, and diffs.
- **Game_Loop**: An Area's fixed-rate (60 Hz) authoritative simulation.
- **Snapshot_Broadcast**: The Server's network update to clients at the broadcast rate (default 20 Hz).
- **Batch_Writer**: The subsystem that persists state outside the Game_Loop.
- **State_Snapshot**: A persisted record of a Crypt's enemies at a commit SHA.
- **History_Slider**: A per-Player control that shows a Crypt as it was at a chosen commit.
- **Demo_Realm**: A sandboxed Realm with several Guilds built from bundled demo repositories, for guests and judges.
- **Guest_Adventurer**: A user signed in with a guest token, allowed only in the Demo_Realm.
- **Diff_View** / **Terminal_Stream**: A read-only diff shared with a Room, and a read-only broadcast of one command's output.
- **TURN_Relay**: A WebRTC relay server for voice traffic that cannot connect directly.

---

## Requirements

### Requirement 1: Sign-in and Realm Onboarding

**User Story:** As a team lead, I want to sign in with GitHub and bring my organization into RepoRealm, so that my teams appear as Guilds without any manual setup.

#### Acceptance Criteria

1. WHEN a user selects "Sign in with GitHub", THE Auth_Service SHALL authenticate the user through the GitHub_App's user authorization flow and create or update a Player keyed by GitHub user ID.
2. WHEN the GitHub_App is installed on an organization, THE Realm_Service SHALL create a Realm for that organization; WHEN it is installed on a personal account, THE Realm_Service SHALL create a Realm with one Guild for that account.
3. IF a signed-in Player belongs to no Realm with the GitHub_App installed, THEN THE Client SHALL show a link to install the GitHub_App and an option to enter the Demo_Realm.
4. THE GitHub_App SHALL request only read permissions and SHALL subscribe to installation, membership, team, organization, issue, pull request, check suite, and push events.
5. WHEN a Webhook arrives, THE Server SHALL route it to the Realm and Area it concerns.
6. WHEN a Realm admin creates a Repo_Token, THE Realm_Service SHALL display it once and store only its hash; WHEN a token is revoked, THE Server SHALL reject requests made with it.
7. WHEN a developer runs the CLI's login command, THE Auth_Service SHALL authenticate the developer through the GitHub device flow and issue a personal Repo_Token bound to that Player and Realm.
8. THE Auth_Service SHALL associate each Player's GitHub user ID with commit authors, issue closers, and pull request authors, so that repository events can be attributed to Players.
9. IF a repository event's GitHub user matches no Player in the Realm, THEN THE Progress_Service SHALL apply the event's effect on world state without awarding XP.

---

### Requirement 2: Realm, Guilds, and Access

**User Story:** As a developer, I want RepoRealm to follow my company's existing GitHub structure, so that I see exactly what I could see on GitHub and nothing more.

#### Acceptance Criteria

1. THE Realm_Service SHALL create one Guild per GitHub team in the organization and keep Guild membership and Guildmasters (team maintainers) synchronized from GitHub on installation, on team and membership Webhooks, and at least every 6 hours.
2. THE Realm_Service SHALL assign to each Guild one Crypt per repository the GitHub team can access.
3. THE Access_Service SHALL allow a Player into the Tavern only if the Player is a member of the Realm's organization.
4. THE Access_Service SHALL allow a Player into a Guild_Hall beyond its Foyer only if the Player is a member of that Guild.
5. THE Access_Service SHALL allow a Player into a Crypt only if the Player has at least read permission on its repository on GitHub.
6. THE Access_Service SHALL apply a Guild's Foyer_Setting to Players who are not members: `open` admits them, `knock` admits them after a member accepts their knock, `hidden` admits no one.
7. WHERE a GitHub team is secret, THE Realm_Service SHALL treat its Guild's Foyer_Setting as `hidden` and SHALL list the Guild only to its members.
8. WHEN GitHub access changes so that a Player in an Area no longer has access to it, THE Server SHALL move the Player to their own Guild_Hall within 10 seconds.
9. THE Access_Service SHALL make the same decision for the same membership and permission inputs. *(Property: a Player can enter an Area if and only if the access rules above allow it.)*

---

### Requirement 3: Areas and Navigation

**User Story:** As a developer, I want to move between my Guild Hall, my crypts, the Tavern, and other Guilds quickly, so that the world feels connected without one giant map.

#### Acceptance Criteria

1. THE Server SHALL simulate each Guild_Hall, Crypt, Tavern, Haunted_Forest, and War_Room as a separate Area and SHALL keep each Player in exactly one Area at a time.
2. WHEN a Player signs in, THE Server SHALL place the Player in the Area they were last in if they still have access to it, otherwise in their primary Guild's Guild_Hall.
3. WHERE a Player belongs to several Guilds, THE Client SHALL let the Player choose a primary Guild and switch between their Guild_Halls through a Waystone.
4. WHEN a Player walks through a Guild_Hall's Tavern exit, THE Server SHALL transfer the Player into the Tavern at the Tavern_Door, so that every Player enters the Tavern through the same door.
5. WHEN a Player walks through the Tavern_Door from inside the Tavern, THE Server SHALL transfer the Player to their primary Guild's Guild_Hall.
6. WHEN a Player walks through a Portal in a Guild_Hall, THE Server SHALL transfer the Player into that Portal's Crypt at its Lobby spawn point, subject to Requirement 2.5.
7. WHEN a Player uses a Waystone and selects a destination from the Waystone_Directory, THE Server SHALL transfer the Player to the destination Guild's Foyer, the Tavern, or their own Guild_Hall, subject to Requirement 2.
8. WHEN a Player walks through a Guild_Hall's Forest exit, THE Server SHALL transfer the Player into that Guild's Haunted_Forest.
9. WHILE a Transition is in progress, THE Client SHALL show a fade or teleport effect and SHALL complete the Transition within 1 second on a broadband connection.
10. THE Client SHALL never require Guilds to be placed relative to one another; adding or removing Guilds SHALL NOT change any Area's layout other than the Waystone_Directory's contents.

---

### Requirement 4: Crypt Generation from Repository Structure

**User Story:** As a developer, I want each repository mapped to a navigable crypt, so that I can explore my codebase as a place.

#### Acceptance Criteria

1. WHEN the Server ingests a repository's file tree, THE Crypt_Generator SHALL create exactly one Room per included directory, where included directories exclude `.git`, `node_modules`, build output directories, and paths matched by the repository's `.gitignore`.
2. THE Crypt_Generator SHALL use the repository root as the Lobby.
3. WHEN two included directories are parent and child, THE Crypt_Generator SHALL connect their Rooms with a Corridor.
4. WHERE a directory is deeper than the configured maximum depth (default 6), THE Crypt_Generator SHALL merge its files into the Room of its ancestor at the maximum depth.
5. IF the Room count would exceed the configured maximum (default 200), THEN THE Crypt_Generator SHALL merge the smallest leaf directories into their parents until the limit is met.
6. THE Crypt_Generator SHALL size each Room in proportion to its number of source files, within configured bounds.
7. WHEN a source file is ingested, THE Crypt_Generator SHALL create one Pillar in its Room with a footprint scaled to the file's size in bytes, within configured bounds.
8. WHEN a source file has not been modified for at least the staleness period (default 90 days), THE Crypt_Generator SHALL represent it as a Gravestone in the Room's graveyard strip instead of a Pillar.
9. THE Crypt_Generator SHALL give each Room an identifier equal to its repository-relative directory path.
10. WHEN a push to the default branch is received, THE Crypt_Generator SHALL regenerate the layout and update the Crypt without recreating Rooms whose paths still exist.
11. WHEN a directory no longer exists after regeneration, THE Crypt_Generator SHALL move Players and Familiars in its Room to the parent Room before removing it.
12. THE Crypt_Generator SHALL produce the same layout for the same file tree. *(Property: generation is deterministic and well-formed.)*

---

### Requirement 5: Chat

**User Story:** As a developer, I want to chat where I am, so that conversations sit next to the code and the people they concern.

#### Acceptance Criteria

1. THE Chat_Service SHALL provide one chat channel per Crypt Room, one per Guild_Hall, one per War_Room, one per Tavern Table, and one for the Tavern as a whole.
2. WHEN a Player enters a channel's space, THE Chat_Service SHALL subscribe the Player and display the most recent messages (default 50).
3. WHEN a Player sends a message, THE Chat_Service SHALL broadcast it to all Players in that channel's space.
4. WHEN a Player leaves a channel's space, THE Chat_Service SHALL unsubscribe the Player.
5. WHILE a Player is in a space, THE Client SHALL display a roster of the Players and Familiars present.
6. THE Chat_Service SHALL persist each message with its channel, sender, and timestamp, SHALL reject messages longer than the configured maximum, and SHALL rate-limit each sender.
7. WHERE a Guild has a linked Slack channel URL, THE Client SHALL show a link to it in the Guild_Hall chat panel.

---

### Requirement 6: Movement and the Authoritative Server

**User Story:** As a developer, I want movement to feel smooth and immediate, so that the world is pleasant to spend time in.

#### Acceptance Criteria

1. EACH Area's Game_Loop SHALL run at 60 Hz on the Server and be the sole authority for the positions of Players and Familiars in that Area.
2. WHEN a Player sends a movement input, THE Game_Loop SHALL resolve it against walls and obstacles using Matter.js before applying it, with free (not grid-locked) movement in any direction.
3. THE Server SHALL send each client a Snapshot_Broadcast of changed state at the broadcast rate (default 20 Hz), limited to the client's interest set within its Area.
4. WHILE a Player's input is unconfirmed, THE Client SHALL render the Player's character at its predicted position, using the same movement and collision code as the Server.
5. WHEN the authoritative position differs from the prediction, THE Client SHALL correct toward it within 100 ms.
6. THE Client SHALL interpolate other characters between Snapshot_Broadcasts and SHALL apply acceleration and deceleration of no more than 100 ms so that starts and stops do not look abrupt.
7. THE Batch_Writer SHALL persist state no more often than once every 500 ms per Area, and THE Game_Loop SHALL NOT call the database.

---

### Requirement 7: Synchronization and Reconnection

**User Story:** As a developer, I want my view to match everyone else's, even after my connection drops.

#### Acceptance Criteria

1. WHEN a client enters an Area or reconnects, THE Sync_Service SHALL send a complete, versioned snapshot of that Area's state visible to the client before any incremental updates.
2. WHEN a client receives a complete snapshot, THE Client SHALL replace its local state for that Area.
3. IF a client receives an incremental update whose sequence number does not follow the last one applied, THEN THE Client SHALL request a complete snapshot.
4. WHEN a Player disconnects, THE Server SHALL keep the Player's character for the grace period (default 30 seconds) and SHALL remove it unless the Player reconnects within it.
5. THE Sync_Service SHALL ensure that after any sequence of disconnects, reconnects, and Transitions, each client's entity set equals the Server's visible set for that client. *(Property: clients converge to the server's view.)*

---

### Requirement 8: Test and Lint Ingestion via CLI

**User Story:** As a developer, I want a CLI that reports test and lint results, so that the world reflects my code within seconds of saving a file.

#### Acceptance Criteria

1. WHEN the CLI's test command runs, THE CLI SHALL run Vitest with the JSON reporter and submit one Test_Run with every executed test's Test_ID, status, failure message, and file, plus the test files included, the run timestamp, the repository, and the commit SHA.
2. WHERE the CLI runs in CI for a pull request, THE CLI SHALL include the pull request number and head commit SHA.
3. WHEN the CLI is given changed file paths, THE CLI SHALL run only the related tests, so that it can be called from an editor save hook.
4. WHEN the CLI's lint command runs, THE CLI SHALL run ESLint with the JSON formatter and submit each linted file's error count.
5. THE CLI SHALL authenticate every submission with a Repo_Token.
6. THE CLI SHALL exit with status 0 when results are submitted, whatever the test or lint outcome, and with a non-zero status only when execution or submission fails.
7. IF the Server is unreachable, THEN THE CLI SHALL retry up to 3 times with backoff and then report the failure.

---

### Requirement 9: Ghosts from Failing Tests

**User Story:** As a developer, I want failing tests to appear as Ghosts in the right Room, so that I can see what is broken and coordinate fixes.

#### Acceptance Criteria

1. WHEN the Server receives a Test_Run, THE Ghost_Manager SHALL reconcile Ghosts only for the test files listed in it.
2. WHEN a reconciled test file contains a failing test with no Ghost for its Test_ID, THE Ghost_Manager SHALL spawn exactly one Ghost in the Room of that file's directory.
3. WHEN a failing test's Ghost exists with a different failure message, THE Ghost_Manager SHALL update the message and SHALL NOT spawn another Ghost.
4. WHEN a failing test's Ghost exists with an identical message, THE Ghost_Manager SHALL leave it unchanged.
5. WHEN a reconciled test file has a Ghost whose Test_ID passed or was absent from the Test_Run, THE Ghost_Manager SHALL remove that Ghost.
6. WHEN a test file no longer exists after regeneration, THE Ghost_Manager SHALL remove its Ghosts.
7. IF a Test_Run for a test file is older than the latest one applied to that file, THEN THE Ghost_Manager SHALL ignore it for that file.
8. THE Ghost_Manager SHALL keep, for every test file, the Ghost set equal to the failing tests of the latest Test_Run applied to that file. *(Property: for any sequence of Test_Runs, including duplicates and out-of-order deliveries, there is at most one Ghost per Test_ID, and the Ghosts match the latest run per file.)*
9. WHEN a Player inspects a Ghost within interaction range, THE Client SHALL show the Test_ID, the failure message, and a link to the test file on GitHub.
10. WHEN a Player claims an unclaimed Ghost, THE Ghost_Manager SHALL record the claim and show the claimant's name on the Ghost to everyone who can see it.
11. WHILE a Ghost is claimed, THE Ghost_Manager SHALL reject other claims on it.
12. WHEN the claimant releases it, disconnects beyond the grace period, or holds it longer than the claim timeout (default 30 minutes), THE Ghost_Manager SHALL release the claim.

---

### Requirement 10: Gremlins from Issues

**User Story:** As a developer, I want open issues to appear as Gremlins in the relevant Room, so that outstanding work is visible where it belongs.

#### Acceptance Criteria

1. THE Server SHALL process a Webhook only after verifying its signature.
2. WHEN an issue is opened or reopened, THE Boss_Manager SHALL ensure exactly one Gremlin exists for it.
3. THE Boss_Manager SHALL place a Gremlin in the Room named by an `area:<path>` label; otherwise in the Room of the first repository path mentioned in the issue body; otherwise in the Lobby.
4. WHEN an issue is closed, THE Boss_Manager SHALL remove its Gremlin.
5. WHEN an issue is edited or relabeled, THE Boss_Manager SHALL update the Gremlin's title and Room and SHALL NOT create another.
6. THE Boss_Manager SHALL apply the claim rules of Requirement 9.10 to 9.12 to Gremlins.
7. THE Boss_Manager SHALL treat repeated delivery of the same Webhook as a no-op. *(Property: there is at most one Gremlin per issue, and it exists exactly when the issue's latest known state is open.)*

---

### Requirement 11: The Merge_Lich

**User Story:** As a team, I want pull requests with failing tests to summon a boss we fight together, so that unblocking a merge feels like a shared win.

#### Acceptance Criteria

1. WHEN a Test_Run for an open pull request to the default branch has failing tests, THE Boss_Manager SHALL ensure exactly one Merge_Lich exists for that pull request, in the Antechamber.
2. THE Boss_Manager SHALL set a Merge_Lich's HP to the number of failing tests in the latest Test_Run for its pull request.
3. IF no Test_Run exists for a pull request whose checks failed, THEN THE Boss_Manager SHALL set HP to the number of failed checks.
4. WHEN a newer Test_Run reports more failing tests, THE Boss_Manager SHALL raise HP to that number.
5. THE Boss_Manager SHALL track maximum HP for display.
6. THE Boss_Manager SHALL never set HP below zero. *(Property: HP is never negative and equals the failing count of the latest applied Test_Run.)*
7. WHILE at least one Merge_Lich exists, THE Boss_Manager SHALL keep the Vault sealed and the Antechamber open to Players and Familiars.
8. WHEN a Merge_Lich's HP reaches zero, THE Boss_Manager SHALL mark it defeated, award XP under Requirement 13, add a trophy to the Guild_Hall's trophy wall, and unseal the Vault if no other Merge_Lich exists.
9. WHEN a pull request is merged or closed while its Merge_Lich exists, THE Boss_Manager SHALL remove it without defeat XP.
10. THE Boss_Manager SHALL treat repeated delivery of the same Test_Run or Webhook as a no-op. *(Property: applying an event twice equals applying it once.)*

---

### Requirement 12: Spike_Traps and Player HP

**User Story:** As a developer, I want lint errors to appear as hazards, so that code quality problems are hard to ignore.

#### Acceptance Criteria

1. WHEN lint results arrive, THE Spike_Trap_Manager SHALL ensure exactly one Spike_Trap exists for each listed file with one or more errors, in that file's Room.
2. WHEN a listed file has no errors, THE Spike_Trap_Manager SHALL remove its Spike_Trap.
3. THE Spike_Trap_Manager SHALL reconcile only the files listed in the submission, ordered by run time.
4. EACH Player character SHALL have Player_HP with the configured maximum (default 100).
5. WHILE a character stands on a Spike_Trap, THE Game_Loop SHALL reduce its Player_HP by the configured amount at the configured interval.
6. WHEN Player_HP reaches zero, THE Game_Loop SHALL respawn the Player at the Crypt's Lobby spawn with full Player_HP and no XP loss.

---

### Requirement 13: XP, Loot, Trophies, and Leaderboards

**User Story:** As a developer, I want recognition for real, finished work, so that good habits are rewarded without turning work into surveillance.

#### Acceptance Criteria

1. WHEN a claimed Ghost is removed because its test passed, THE Progress_Service SHALL award the claimant the configured Ghost XP.
2. WHEN a Merge_Lich's HP decreases between two Test_Runs, THE Progress_Service SHALL attribute one point of damage per fixed test to the Familiar that claimed the commit under Requirement 14.9, otherwise to the Player matched to the commit author.
3. WHEN a Merge_Lich is defeated, THE Progress_Service SHALL award each Player XP proportional to the damage they dealt.
4. WHEN an issue is closed by a Player, THE Progress_Service SHALL award that Player the configured Gremlin XP.
5. WHEN all checks pass on a commit pushed to the default branch, THE Progress_Service SHALL grant the author a Loot_Buff of the configured duration and spawn a Loot_Chest in the Room with the most changed files; each Player SHALL be able to open a chest once.
6. THE Progress_Service SHALL award XP for any single event at most once. *(Property: replaying events never awards XP twice.)*
7. THE Progress_Service SHALL NOT award XP or rank Players for time online, activity counts, messages sent, or presence.
8. THE Leaderboard_Service SHALL rank a Guild's Players by XP and reflect changes within 5 seconds.
9. THE Client SHALL show each Guild_Hall's trophy wall of defeated Merge_Liches, with each pull request's title and the date.

---

### Requirement 14: Familiars (AI Agents)

**User Story:** As a developer, I want my AI coding agent to appear as a Familiar whose real actions I can watch and approve in the world, so that agent work is visible and collaborative instead of hidden in a sidebar.

#### Acceptance Criteria

1. THE MCP_Server SHALL authenticate to the Server with a personal Repo_Token and act only within that token's Realm and the Player's access.
2. THE MCP_Server SHALL expose `get_dungeon_state` (read-only Rooms, Players, Familiars, Ghosts with Test_IDs and messages, Gremlins, Merge_Liches, Spike_Traps, and the Open_Pool for a Crypt or Room), `dispatch_agent_to_room`, `report_progress`, and `apply_commit_damage`.
3. WHEN the developer runs the CLI's familiar command, THE Familiar_Bridge SHALL start the Kiro agent over the Agent Client Protocol in the developer's repository, connect to the Server with the developer's personal Repo_Token, and create a Familiar that follows its Player into Crypts.
4. WHILE a Familiar's agent session runs, THE Familiar_Bridge SHALL translate the agent's session updates into Familiar actions: reading files, editing files, running commands or tests, planning, and replying. THE Client SHALL show each as a distinct animation in the Room of the affected file, with a one-line description.
5. WHEN the agent sends a Permission_Request, THE Familiar_Bridge SHALL forward it to the Server, THE Client SHALL show the Familiar raising its hand with the requested action, and the Player SHALL be able to approve or deny it in the world; THE Familiar_Bridge SHALL return the Player's decision to the agent.
6. IF a Permission_Request receives no decision within the configured timeout (default 2 minutes), THEN THE Familiar_Bridge SHALL deny it.
7. WHEN a Player selects "Summon Familiar" on a Ghost, Gremlin, or Merge_Lich and that Player's Familiar_Bridge is connected and idle, THE Server SHALL send the Familiar_Bridge a summon request, and THE Familiar_Bridge SHALL start an agent session with a prompt built from the target's details.
8. IF the Player's Familiar_Bridge is not connected, THEN THE Client SHALL explain how to start it and SHALL NOT queue the summon.
9. THE `apply_commit_damage` tool SHALL only record that the Familiar produced a commit for a pull request; damage SHALL be applied only when a later Test_Run for that commit reduces the Merge_Lich's HP.
10. THE Familiar_Bridge SHALL send only action summaries (action kind, file path, one-line title, status) and SHALL NOT send file contents or command output to the Server.
11. THE MCP_Server and Familiar_Bridge SHALL NOT change Ghost, Gremlin, Merge_Lich, or Spike_Trap state except through the verified Test_Run, lint, and Webhook paths. *(Property: no sequence of Familiar or MCP actions alone changes enemy state.)*
12. WHILE a Familiar is in a Room, THE Server SHALL include it in Snapshot_Broadcasts; WHEN its session ends or it is idle for the configured period (default 10 minutes), THE Server SHALL remove it.
13. WHERE Kiro shell-command hooks call the CLI's familiar commands, THE Server SHALL show the reported progress on the Player's Familiar.
14. IF an MCP or Familiar call references a Room or entity that does not exist, THEN THE Server SHALL return a structured error without changing state.

---

### Requirement 15: The Tavern and Social Presence

**User Story:** As a remote developer, I want a shared place where I can bump into colleagues from other teams during breaks, so that remote work has the chance encounters of an office.

#### Acceptance Criteria

1. WHILE two Players without Sealed_Chamber, both with encounters enabled, are within the encounter range (default 96 px) in the Tavern, THE Client SHALL show each an Encounter prompt with Wave, Show Card, and Chat actions; THE Client SHALL show the prompt again for the same pair no more than once every 10 minutes.
2. WHEN a Player selects Show Card in an Encounter, THE Client SHALL show the other Player that Player's Adventurer_Card.
3. THE Adventurer_Card SHALL show the Player's name, avatar, Class, Guilds, local time, status line, and Current_Quest. THE Server SHALL include only a Current_Quest from a repository the viewer can also access; otherwise the card SHALL say "On a quest".
4. WHEN a Player sits at a Table, THE Server SHALL add them to that Table's voice group and chat channel; WHEN they stand up, THE Server SHALL remove them.
5. WHEN a Player at an empty Table sets a topic, THE Client SHALL show the topic sign to everyone in the Tavern until the Table is empty.
6. WHEN a Player sends an Invite, THE Server SHALL notify the recipient wherever they are; WHEN the recipient accepts, THE Server SHALL transfer them into the Tavern next to the inviter.
7. WHEN a Player fires a Signal_Flare, THE Server SHALL show a beam above the Player's position to everyone in that Area and SHALL notify the members of the Player's Guilds; WHEN a notified Player selects the notification and has access to the flare's Area, THE Server SHALL transfer them there.
8. WHILE a Player is in Sealed_Chamber, THE Server SHALL suppress Encounters, Invites, knocks, and voice for them, SHALL deliver only Signal_Flares from their own Guilds, and THE Client SHALL show a sealed indicator on their character.
9. WHEN a Player performs an Emote, THE Client SHALL play it for everyone in the Area; WHEN two Players adjacent to each other both choose high-five within 3 seconds, THE Client SHALL play a joint high-five.
10. THE Server SHALL show each Player's presence (in which Area, or Away) to members of their Guilds; THE Client SHALL let a Player hide their location, showing only Online or Away.
11. THE Tavern SHALL have a notice board showing the Realm's recent wins (Merge_Liches defeated, Blood_Moon_Hunt results) from Guilds the viewer can see.
12. THE Client SHALL let each Player turn Encounters off; Encounters SHALL be on by default only in the Tavern.

---

### Requirement 16: Discovery, Foyers, and Alliances

**User Story:** As a developer, I want to find other teams and see what they are working on, within the same rules my company already uses.

#### Acceptance Criteria

1. WHEN a Player opens the Waystone_Directory, THE Directory_Service SHALL list the Realm's Guilds visible to the Player, with each Guild's banner, members online, active Merge_Liches, and recent trophies, and SHALL let the Player search by Guild name, person, or repository name.
2. THE Directory_Service SHALL exclude hidden Guilds and SHALL list only repositories the searching Player can access.
3. WHILE a visitor is in another Guild's Foyer, THE Client SHALL show the Guild's banner, trophy wall, members online, and a read-only Bounty_Board limited to repositories the visitor can access.
4. WHEN a visitor knocks at a `knock` Foyer, THE Server SHALL notify the Guild's members who are online and not sealed; WHEN one accepts, THE Server SHALL admit the visitor to the Foyer; IF no one accepts within 2 minutes, THEN THE Server SHALL tell the visitor.
5. WHEN two GitHub teams can both access the same repository, THE Realm_Service SHALL create an automatic Alliance between their Guilds, and THE Client SHALL show a direct Waystone link between their Guild_Halls.
6. WHEN two Guildmasters both confirm a manual Alliance, THE Realm_Service SHALL create a War_Room that members of both Guilds can enter, with its own chat and a Bounty_Board filtered by a configured label.
7. THE Realm_Service SHALL NOT grant repository access through any Alliance.
8. WHEN a Guildmaster changes the Foyer_Setting, THE Server SHALL apply it to new entries immediately and SHALL move visitors who no longer qualify back to their own Guild_Halls.

---

### Requirement 17: The Haunted Forest, Roll the Dice, and Blood Moon Hunts

**User Story:** As a developer with spare time, I want to pick up small, useful fixes in a playful way, so that free moments turn into progress on the backlog.

#### Acceptance Criteria

1. THE Forest_Service SHALL compute each Guild's Open_Pool from open issues with the Guild's open labels (default `help wanted`, `good first issue`) and unclaimed Ghosts in the Guild's Crypts, limited to repositories the viewing Player can access.
2. WHILE a Player is in a Haunted_Forest, THE Server SHALL show up to the configured number of creatures (default 12) drawn from the Open_Pool, sized by the item's size label (`size:S`, `size:M`, `size:L`; default small).
3. WHEN a Player comes within range of a creature, THE Client SHALL show its quest card with Vanquish and Flee actions.
4. WHEN a Player selects Vanquish, THE Server SHALL claim the item for the Player under the rules of Requirement 9.10 to 9.12 and remove the creature from every other Player's forest.
5. WHEN a Player selects Roll_the_Dice on the Bounty_Board, THE Forest_Service SHALL offer one item chosen uniformly at random from the Player's Open_Pool, optionally filtered by size, with Accept and Reroll actions.
6. THE Forest_Service SHALL NOT include in the Open_Pool any issue without an open label, any claimed item, or any item from a repository the Player cannot access. *(Property: the forest offers only items the team opened up, that are unclaimed, and that the Player may access.)*
7. WHEN a Guildmaster starts a Blood_Moon_Hunt with a duration, THE Forest_Service SHALL show the entire Open_Pool in the Guild's forest, apply a blood-moon visual theme, and keep a hunt leaderboard of XP earned from forest items until the hunt ends.
8. WHEN a Blood_Moon_Hunt ends, THE Server SHALL post the top three hunters to the Tavern notice board and the Guild's trophy wall.
9. THE Progress_Service SHALL award XP for forest items only when the fix lands (test passes or issue closes), under Requirement 13.

---

### Requirement 18: Proximity Voice

**User Story:** As a developer, I want to hear people louder the closer they are, so that talking in the world feels like talking in a room.

#### Acceptance Criteria

1. WHEN a Player first enables voice, THE Client SHALL request microphone permission and SHALL keep voice disabled if it is denied.
2. WHEN two voice-enabled Players are in the same Area and Room within the proximity radius, or at the same Table, THE Voice_Service SHALL connect them over WebRTC, attempting a direct connection first.
3. IF a direct connection fails, THEN THE Voice_Service SHALL relay through the TURN_Relay without user action.
4. WHILE two Players are connected by proximity, THE Client SHALL set each stream's gain from their distance between the configured minimum and maximum; Table members SHALL hear each other at full gain.
5. WHEN the distance exceeds the radius plus a hysteresis margin, THE Voice_Service SHALL disconnect them.
6. THE Voice_Service SHALL limit each Player to the configured maximum number of peers (default 6), nearest first.
7. WHEN a Player mutes, THE Client SHALL stop sending their audio and show a muted indicator.
8. THE Voice_Service SHALL NOT be available to Guest_Adventurers.

---

### Requirement 19: Shared Diff View

**User Story:** As a developer, I want to open a read-only diff everyone in my Room sees, so that we can discuss changes without switching tools.

#### Acceptance Criteria

1. WHEN a Player opens a Diff_View for a file in an open pull request, THE Diff_Service SHALL compute the file's diff against the pull request's base from the Repo_Mirror.
2. WHEN a Player opens a Diff_View for a file outside a pull request, THE Diff_Service SHALL show the diff of the latest default-branch commit that changed it.
3. THE Diff_Service SHALL show the Diff_View to everyone in the Room and to Players who enter while it is open.
4. THE Client SHALL render the Diff_View read-only for every Player.
5. WHEN its opener closes it, leaves the Room, or disconnects beyond the grace period, THE Diff_Service SHALL close it for everyone.
6. THE Diff_Service SHALL NOT require any Player to have a local copy of the repository.

---

### Requirement 20: Terminal Stream

**User Story:** As a developer, I want to share a command's live output with my Room, so that we can watch a build or test run together.

#### Acceptance Criteria

1. WHEN a developer runs the CLI's stream command with a command, THE CLI SHALL run it locally and forward only that command's output over an authenticated connection.
2. THE CLI SHALL require a personal Repo_Token, and THE Terminal_Service SHALL show the stream in the Room where that Player's character is.
3. WHILE a Terminal_Stream is active, THE Client SHALL show a LIVE indicator on the streamer's character and the stream panel.
4. THE CLI SHALL redact values matching configured secret patterns (including API keys, tokens, and `.env`-style assignments) before forwarding.
5. THE Terminal_Service SHALL broadcast output to the Room and SHALL NOT send viewers' input to the developer's machine.
6. THE Terminal_Service SHALL rate-limit and cap each stream's output.
7. WHEN the command exits or the developer stops, THE Terminal_Service SHALL notify viewers and remove the stream.
8. IF the stream's connection drops, THEN THE CLI SHALL try to reconnect for up to 30 seconds before the stream ends.
9. THE Terminal_Service SHALL NOT be available to Guest_Adventurers.

---

### Requirement 21: History Replay

**User Story:** As a developer, I want to drag a slider to a past commit and see the crypt as it was.

#### Acceptance Criteria

1. WHEN a Player opens the History_Slider in a Crypt, THE Replay_Service SHALL present the most recent default-branch commits (default 100) in order.
2. WHEN a Player selects a commit, THE Replay_Service SHALL rebuild the Crypt's layout from the file tree at that commit in the Repo_Mirror, using Requirement 4's rules.
3. WHERE modification dates are available, THE Replay_Service SHALL show Gravestones relative to the selected commit's date.
4. WHEN a State_Snapshot exists at or before the selected commit, THE Replay_Service SHALL show its enemies and its source commit; otherwise it SHALL show the structure with a notice.
5. WHILE the History_Slider is active, THE Client SHALL show the historical Crypt only to that Player.
6. WHEN the Player closes the History_Slider, THE Client SHALL return to the live Crypt.
7. THE Replay_Service SHALL cache generated layouts per commit, and THE Batch_Writer SHALL persist a State_Snapshot for each commit at which enemy state changes.

---

### Requirement 22: Guest Demo Realm

**User Story:** As a hackathon judge, I want to enter a living demo Realm without a GitHub account and actually play.

#### Acceptance Criteria

1. WHEN a user selects "Enter as Guest", THE Auth_Service SHALL issue a guest token valid for the configured period (default 2 hours) that grants access only to the Demo_Realm.
2. THE Demo_Service SHALL build the Demo_Realm from bundled demo repositories, with at least three Guilds, their Guild_Halls and Crypts, a Tavern, and a Haunted_Forest, and SHALL NOT connect it to any real repository.
3. THE Demo_Service SHALL place each Guest_Adventurer in one demo Guild chosen in rotation.
4. WHILE signed in, a Guest_Adventurer SHALL be able to move, chat, use Waystones, Encounters, Emotes, Tables (without voice), Roll_the_Dice and the Haunted_Forest, inspect and claim enemies, open Loot_Chests, and use the History_Slider.
5. WHILE at least one Guest_Adventurer is connected, THE Demo_Service SHALL run scripted activity through the real event paths: Familiars walking, acting and asking permission, Ghosts banished and appearing, a Merge_Lich losing and regaining HP, and scripted residents in the Tavern.
6. THE Demo_Service SHALL keep at least one Ghost, Gremlin, Spike_Trap, Merge_Lich, and forest creature present at all times, and SHALL reset enemy state on the configured interval (default 30 minutes).
7. THE Auth_Service SHALL reject guest tokens outside the Demo_Realm and for voice, terminal streaming, Familiar_Bridge connections, and tokens.
8. WHEN a guest token expires, THE Client SHALL return the user to the sign-in page.
9. THE Demo_Service SHALL support multiple concurrent Guest_Adventurers who can see and meet each other.

---

### Requirement 23: Presentation, Feel, and Accessibility

**User Story:** As a player, I want the world to look and sound atmospheric, and to stay usable, so that spending time in it is a pleasure.

#### Acceptance Criteria

1. THE Client SHALL render Areas in an HD-2D style: pixel-art sprites and tiles in a three-dimensional scene with a tilted camera, dynamic lights, bloom, fog, and depth-of-field.
2. THE Client SHALL render each Crypt Room's lighting from its health: Rooms with Ghosts, Gremlins, or Spike_Traps SHALL be darker and foggier, and Rooms with none SHALL have their torches lit.
3. THE Client SHALL animate characters with at least 8 directions of movement and idle animations.
4. THE Client SHALL play ambient sound per Area kind and sound effects for key events (a Ghost appearing or banished, Lich damage and defeat, the Vault opening, a Signal_Flare, Familiar actions), with separate volume controls and a mute switch.
5. THE Client SHALL hold 60 FPS on a mid-range laptop in an Area with 20 characters and 200 Rooms' worth of geometry, and SHALL offer a reduced-effects setting that turns off depth-of-field, bloom, and dynamic shadows.
6. WHERE the operating system requests reduced motion, THE Client SHALL disable camera shake and screen flashes.
7. THE Client SHALL make every action available from the keyboard and SHALL show all important state (HP, claims, Permission_Requests, notifications) in text as well as visually.

---

### Requirement 24: Security and Privacy

**User Story:** As a team lead, I want RepoRealm to be safe to connect and respectful of my team.

#### Acceptance Criteria

1. THE Server SHALL reject Webhooks with missing or invalid signatures.
2. THE Server SHALL require a valid Repo_Token for all CLI, MCP_Server, and Familiar_Bridge requests and SHALL scope each token to one Realm.
3. THE Server SHALL store Repo_Tokens only as hashes and SHALL keep the GitHub_App private key and Webhook secret in environment configuration.
4. THE Server SHALL rate-limit ingestion, chat, social, and MCP endpoints per token and per Player.
5. THE GitHub_App SHALL request only read permissions, and THE Server SHALL NOT write to GitHub.
6. THE Server SHALL validate all payloads against shared schemas and reject invalid ones without changing state.
7. THE Server SHALL NOT store or show individual activity logs, time-online figures, or location histories; Guildmasters SHALL see only Guild-level progress.

---

### Requirement 25: Performance

**User Story:** As a developer, I want the world to stay smooth for a whole company.

#### Acceptance Criteria

1. THE Server SHALL support at least 50 concurrent Players in a Realm, with up to 20 in one Area, while keeping each Area's Game_Loop at 60 Hz.
2. WHEN a Test_Run is submitted, THE Server SHALL show the resulting Ghost changes to connected clients within 2 seconds.
3. WHEN a Webhook is received, THE Server SHALL show the resulting changes within 5 seconds.
4. WHEN a Familiar_Bridge reports an agent action, THE Server SHALL show it on the Familiar within 1 second.

---

## Delivery Layers

Each layer must be deployable and demoable before the next begins. Priority: **P0** = required for the demo, **P1** = strongly wanted, **P2** = cut first.

| Layer | Scope | Requirements | Priority |
|---|---|---|---|
| 1 | Sign-in, Realm and Guild sync, access, Areas and navigation (Guild_Hall, Portals, Crypts), crypt generation, movement and sync, HD-2D renderer base, Ghosts and CLI, chat, minimal Demo_Realm | 1, 2, 3, 4, 5, 6, 7, 8, 9, 22 (minimal), 23 (base), 24, 25 | P0 |
| 2 | Gremlins, Merge_Lich, Spike_Traps, XP, loot, trophies, leaderboards | 10, 11, 12, 13 | P0 |
| 3 | Tavern, Waystones and directory, Foyers and knocks, automatic Alliances, Adventurer_Cards, Encounters, Tables, Invites, Emotes, Signal_Flares, Sealed_Chamber | 15, 16 | P0 |
| 4 | Familiars: MCP server, Familiar_Bridge over ACP, in-world permission approvals, Summon, hooks | 14 | P0 |
| 5 | Haunted_Forest, Roll_the_Dice, Blood_Moon_Hunt; proximity voice; shared Diff_View | 17, 18, 19 | Forest P0; voice and diff P1 |
| 6 | Full Demo_Realm director, presentation polish and audio, Terminal_Stream, History replay, manual Alliances and War_Rooms | 20, 21, 22, 23, 16.6 | Demo and polish P0; terminal and replay P2; War_Rooms P2 |

---

## Out of Scope

- Visual design of panels and screens (in `/design`).
- Writing to GitHub (assigning issues, commenting, merging).
- Threaded chat, file sharing, message search, video calls, and full screen sharing (left to Slack and video tools; RepoRealm links to them).
- Campfire standups, Seance retrospectives, onboarding tours, cosmetics, and Wandering_Guests from other companies (roadmap).
- Mobile clients; test runners other than Vitest; linters other than ESLint.
