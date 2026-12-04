# How we used Kiro to build RepoRealm

> **Draft, 3 Dec 2026.** One section per judging question. Lines marked `[TO FILL: …]` describe things that must be seen in real Kiro first (our teammate tests them). Before submitting, replace each one with what really happened, or delete it.

RepoRealm has two versions, and two different coding agents wrote most of the code. We'd rather say so plainly.

- **v1** (30 Nov to 1 Dec, the first 24 commits on `main`) was built **with Kiro**, which did nearly all of the implementation.
- **v2** (3 Dec, branch `feat/realm-map`) was built **with Claude Code** from a spec in Kiro's format. That includes the files made *for* Kiro: the custom agents, the Power, the new hooks, scoped steering, and the Crew prompt. We had planned to make those in Kiro; with no Kiro credits on the building laptop, Claude Code wrote them from Kiro's documentation.
- In both versions **Kiro is part of the product**: it shows up in the world as a Familiar over ACP, and RepoRealm hands it tools over MCP.

## Who built what

| Part | Built with | Status |
|---|---|---|
| v1: world, server, GitHub sync, enemies, social layer, Familiars, MCP server, Almanac, War Rooms, Diff View, History Replay (Requirements 1–36) | Kiro IDE | Done |
| Property tests 1–16 | Kiro IDE | Done, passing |
| v1 hooks, steering, and MCP registration | Kiro IDE | Done |
| v2 spec (`.kiro/specs/realm-v2/`), `CLAUDE.md`, `workflow-rules.md`, rule 13 wording | Claude Code | Done |
| v2 features: Realm Map, Join Card, Join and Meet, Keepers, creatures, Town Crier, `rr note`, `post_notice`, agent-aware summons, company and projects (Requirements 37–53) | Claude Code | Built, unit tested; its four database migrations have not run yet |
| Property tests 17–22 | Claude Code | Done, passing |
| Custom agents, Power, v2 hooks, scoped steering, Crew prompt | Claude Code, from Kiro's docs | Written and checked by tests for their format; `[TO FILL: loaded and used in real Kiro, by whom]` |
| A live Familiar run with the agents, the Crew job, a Kiro Web task | Kiro CLI, Crew, Web | `[TO FILL: not run yet]` |
| This page, the README, and the Devpost text for v2 | Claude Code | Draft |

Every v2 commit written with Claude Code carries a `Co-Authored-By: Claude` line, so the split can be checked in `git log`. The full v2 session log is in [`progress/PROGRESS.md`](../progress/PROGRESS.md).

| | v1 | v2 |
|---|---|---|
| Requirements | 36 (213 EARS-style `SHALL` clauses) | 17 more, numbers 37–53 |
| Correctness properties | 16, all with passing fast-check tests | 6 more (17–22), all with passing fast-check tests |
| Tasks | 6 layers | 5 phases plus set-up, each task tagged with who does it |
| Tests | 643 in 60 files | 908 in 98 files: 808 pass, 100 need a database and are skipped without one |

## 1. Kiro IDE, CLI, Web, and Crew

We used two Kiro apps for two different jobs.

- **Kiro IDE built v1.** Most of the work ran in Autopilot, inside a spec session. Kiro would finish one layer of `tasks.md`, check it (typecheck, lint, all tests, Playwright browser checks), commit it, and stop so we could review it. We read every layer before saying "move on".
- **Kiro CLI runs inside the product.** `rr familiar` starts `kiro-cli acp` in the developer's repository and speaks the Agent Client Protocol to it over stdio. Kiro's real actions become animations of the Kiro ghost: studying files, attacking code, casting test spells. When Kiro asks to run a tool, the Familiar raises its hand and the developer answers in the world or in the terminal. In a live run on `kiro-cli` 3.7.1, Kiro read the failing test, fixed `brew.ts`, and ran `rr test` itself. The Ghost was banished 18 seconds after the summon.
- **Kiro CLI headless runs in CI.** `rr familiar --headless` takes one target (a failing PR's Merge Lich, for example). It approves only commands matching an `--allow` allowlist and exits with the test result. `.github/workflows/familiar.yml` runs it with `KIRO_API_KEY` and uploads the change as a patch artifact; it never pushes. We haven't run this workflow on GitHub yet.

The live CLI run found two things the fake agent never would. First, the Kiro CLI leaves out the ACP tool `kind` and sends titles like "Run Command" and "Replace in File", so the bridge now works out the animation from the title and input. Second, command titles carried absolute paths (`cd /private/tmp/spellbook && …`), so titles are now scrubbed before they leave the machine.

**Kiro Web.** We didn't use it for v1. `[TO FILL: task 2.10, one real task in Kiro Web with a custom agent as a sub-agent: which task, what it produced, what we kept]`

**Kiro Crew.** We didn't use it for v1. v2 has one scheduled job ready: each morning an agent reads `get_dungeon_state` (which now includes the creatures and the last 24 hours in counts) and pins a short summary to its Guild's notice board with `post_notice`. The server side is built and tested, and the prompt and steps are in [docs/crew/town-crier.md](crew/town-crier.md). `[TO FILL: task 5.6, one real run]`

## 2. Custom agents

**v1 used Kiro IDE's built-in sub-agents, no custom ones.** How we used them mattered:

- **context-gatherer** mapped unfamiliar code before big changes. Before Layer 5, it found every place in the simulation, layout, access and renderer code that switches on Area kind; that list became the checklist for adding the War Room Area.
- **general-task-execution** ran features in parallel when their files didn't overlap. Music ran alongside headless Familiars and the snapshot tests. War Rooms ran alongside the calendar UI, Terminal Stream alongside History Replay, and the Diff View alongside voice.
  - The spec made this safe. We committed the shared contract first (for example `shared/src/calendar.ts` with its Zod schemas), then sent a server agent and a client agent to build against it at the same time.
  - Each agent was told which files it owned, to make only targeted edits, and to run the full suite before ticking its task.
- **A read-only security review agent** audited the whole repository against the steering rules. It found 14 confirmed issues: faked test-run times and PR runs, claims on unreadable repositories, a CI workflow that ran PR code with secrets, rate limits that could be bypassed, secret team names leaking, and more. Two more agents fixed them, each with a regression test.
- **A test agent** writing unit tests for the Tavern found three real bugs. One Player could be offered an Encounter with someone already in one. The entry delay only applied to the newcomer. The high-five range didn't match the requirement. It recorded them as `it.fails` tests instead of quietly "fixing" the tests, and we fixed the code.

**v2 adds three custom agents** in `.kiro/agents/`, in the CLI V3 and IDE 1.0 Markdown format: `ghost-hunter` (fix one failing test), `lich-raider` (make a pull request's failing tests pass, then claim the commit), and `realm-oracle` (suggest what to fix first, with no write or shell access). Their `permissions` rules allow writes only to source and test folders, deny reading `.env`, and deny `git push`. Claude Code wrote them; a test checks their promises. `[TO FILL: what they did in real Kiro]`

The product side is ready. When Kiro offers `ghost-hunter` or `lich-raider` as a session mode, a summon onto a Ghost or a Merge Lich switches to it (`session/set_mode`); otherwise the summon runs as usual. We built that from Kiro's documentation and tested it with the fake ACP agent. `[TO FILL: task 5.6, whether a live Kiro run offered the modes]`

## 3. Agent hooks: the world reacts to your editor

v1 had two hooks in `.kiro/hooks/`, and both run shell commands only:

```json
{ "name": "rr test on save", "trigger": "PostFileSave",
  "matcher": "packages/[^/]+/(src|test|e2e)/.*\\.(ts|tsx)$",
  "action": { "type": "command", "command": "pnpm -s rr test --changed \"{{filePath}}\" --quiet" } }
```

- **`rr test --changed` on save** runs only the tests related to the saved file and reports them to the server. When Kiro saves a broken test, a Ghost rises in that folder's Room and the Room darkens. When it saves the fix, the torches light up. This is the first demo moment, and it is a Kiro hook.
- **`rr lint` on save** reports lint errors per file, which become spike traps that cost HP.

Design choices:

- **Shell commands, never Agent Prompt hooks** (architecture rule 13). A hook that fires on every save shouldn't spend credits. It should be deterministic and finish in a second or two.
- **Quiet until you log in.** `--quiet` keeps a hook silent before `rr login`, so it never fails a save.
- **What we learned:** file hooks fire for edits Kiro makes, not for saves you make yourself in the editor. That's why the CLI works on its own too (`pnpm rr test`).

That last point showed up again in v2: Claude Code's edits don't fire Kiro's hooks, so v2 work relied on running the checks before every commit.

**v2 adds three hooks**, also shell commands. `guard-domain` reminds Kiro of rule 8 before a write under `shared/src/domain/`; `pbt-after-task` runs every property test after a spec task; `familiar-done` runs `rr note "Done"` when Kiro stops, so the Familiar says so in the world. We had meant `guard-domain` to be an agent prompt, and relaxed rule 13 for it. Reading the docs showed that a tool hook can't match on file paths, so it became a small script that stays silent for every other file and costs no credits. `[TO FILL: seen firing in real Kiro]`

## 4. Spec-driven development, and how it compared with vibe coding

We started by vibe coding. The first two commits are a client prototype (the diorama, the Sprite Forge, a scripted demo). It looked great and was perfect for finding the art style, but it had no server, no access rules, and no tests. The first spec draft assumed a Three.js HD-2D world. Once the prototype showed that an isometric PixiJS diorama looked better, we rewrote the spec around it (the old one was archived, then deleted in the cleanup).

From there everything was spec-driven. How we structured the spec:

- **Requirements in EARS form** ("WHEN a Test_Run…, THE Server SHALL…"), using the product's own words (Ghost, Merge_Lich, Crypt) defined in a glossary, so Kiro and we meant the same thing by every term.
- **A design** with the architecture, protocol tables, data models, a configuration table that mirrors `config.ts`, and 16 numbered correctness properties, each listing the requirements it validates.
- **Tasks in layers that each end in a checkpoint**: 1 multiplayer demo, 2 real GitHub and Ghosts, 3 enemies and social, 4 Kiro Familiars, 5 the extra features, 6 real accounts and deploy. Each task names its requirements, and property tests are tasks of their own ("Write the property test for…"). A JSON dependency graph of waves showed which tasks could run in parallel.

What it changed in practice:

- **Scope changes were cheap and visible.** "Don't deploy after every layer" became one edit that moved all deployment into Layer 6. "Bring back the cut features" became Requirements 28–35 plus a design section before any code. "I want a real calendar, not a read-only agenda" became a rewritten Requirement 36 and three new tasks, and only then did agents start building.
- **Parallel agents worked.** Agents shared a written contract instead of guessing each other's intent.
- **Review was meaningful.** "Is it done?" was answered by ticked tasks plus a green test suite, not a feeling.

Compared with vibe coding, the spec was slower for the first hour. It was much faster from Layer 2 on, because Kiro didn't have to rediscover decisions.

**v2 tested whether the spec is really the source of truth**, because a different agent had to build from it. `.kiro/specs/realm-v2/` uses the same format (EARS requirements, design, numbered properties, tasks that cite requirements), and each task is tagged `[Claude]`, `[Kiro]`, or `[You]`. What we saw:

- **The contract carried over.** A different agent from v1 worked from the spec and steering, one task and one commit at a time.
- **The spec was wrong sometimes, and that was visible.** The design said the server already recorded the counts the Town Crier needs; it didn't. It also asked for a `POWER.md`, which is Kiro's legacy format. Both fixes were written down as decisions instead of slipped in.
- **Scope changed late, in the spec first.** On the last evening we added companies, projects, and teams. It began as a proposal, then Requirements 51–53 and Property 22, and only then code.

## 5. Steering: rules an agent can't quietly break

Four steering files are always included:

- **`product.md`**: the story, the vocabulary table, the five principles (no new permission system, fun not surveillance, real state only, read-only on GitHub, link don't rebuild) and the demo moments.
- **`tech.md`**: the stack with pinned versions, the folder layout, and the exact commands. It also says to check a library's current docs before using it, which sent Kiro to the live docs for the ACP SDK, PixiJS v8, Google Identity Services and the Calendar API scopes.
- **`architecture-rules.md`**: 14 numbered, non-negotiable rules ("The Game_Loop does no I/O", "Familiars and MCP never touch enemies", "The Familiar_Bridge sends summaries only").
- **`workflow-rules.md`** (v2): one branch, never push, install nothing, checks before every commit, for whichever agent is working.

The strategy that made the biggest difference was **writing steering rules as numbered, testable statements and then adding a test for each one we could**:

- `server/test/gameLoop.test.ts` checks that the game loop imports nothing but `@reporealm/shared` (rule 1).
- `server/test/familiarImports.test.ts` checks that no Familiar or MCP module imports the Ghost, Gremlin, Lich or Spike reducers (rule 8).
- Property 6 checks the same rule behaviourally: any mix of Familiar and MCP events leaves enemy state exactly as the real enemy commands alone would.
- Property 9 and Property 15 check rule 5: access follows GitHub, and Alliances never grant Crypt access.

Agents cited rule numbers in their reports and treated them as binding, because breaking a rule turns the build red.

We also learned that stale steering misleads: `tech.md` described the old Three.js client for a while. Refreshing steering after big changes is now a task (51).

In v2 the same files steered Claude Code: its `CLAUDE.md` points at `.kiro/steering/` instead of repeating it, and the import test now covers the new creature code too. Scoped steering is in place: `forge-art` and `server-security` load only for matching files, and `demo-script` by hand.

## 6. MCP: giving Kiro eyes and hands in the world

`packages/mcp-server` is a stdio MCP server, registered in `.kiro/settings/mcp.json`, that forwards to the RepoRealm server with the developer's Repo_Token. It had four tools in v1; v2 added `post_notice` and put creatures and daily counts into `get_dungeon_state`.

| Tool | What it lets Kiro do |
|---|---|
| `get_dungeon_state` | See the Crypt the way the world does: Rooms, Ghosts (failing tests with messages), Gremlins (issues), spike traps, the Merge Lich and its failing tests |
| `dispatch_agent_to_room` | Walk its Familiar to the Room it is working in, so teammates see where it is |
| `report_progress` | Put a short status note above the Familiar |
| `post_notice` | Pin a short note to the notice board of one of its developer's Guilds |
| `apply_commit_damage` | Claim a commit it made, so Merge Lich damage XP is credited when that commit's tests pass |

**Web only (v2, Requirement 64).** So that nobody has to clone or run anything, the Server also serves the same five tools at `POST /mcp` (MCP over Streamable HTTP, stateless, JSON answers), with a Repo_Token as a Bearer header. The Portal's **Connect Kiro** makes the key and the exact `~/.kiro/settings/mcp.json` entry (`url` and `headers`, which Kiro CLI supports for remote servers), and the RepoRealm Power points at the same endpoint. When Kiro reads a Crypt this way, the player's Familiar appears there and shows its `report_progress` notes. Claude Code wrote this; `[TO FILL: Kiro CLI connected to the deployed /mcp, what it did]`.

Together with ACP, MCP is what makes Familiars possible. ACP shows us what Kiro is doing; MCP lets Kiro read the world and act in it without screen-scraping, using the same access rules as a person. Without MCP, Kiro would only see the files, not which tests are failing for the team, which Room it is in, or whether a PR is blocked.

The boundary is as important as the tools. No MCP tool can change an enemy: damage only comes from a real test run (rule 8, Property 6). `apply_commit_damage` only records a claim, and after the security review only for commits the Player actually authored.

## 7. Property-based testing

Properties 1–16 are fast-check tests, each tied to requirements in the design:

- **Order independence and idempotency:** Ghosts follow the latest run per test file whatever order runs arrive in (1); reducers are idempotent (3); Gremlins follow the latest issue state (4); loot is granted once per green commit (16).
- **Invariants:** Merge Lich HP is exact and never negative (2); XP is awarded at most once and only for finished work (5); every Area is navigable (12).
- **Security boundaries:** access follows GitHub exactly (9); the Forest offers only readable work (10); War Rooms follow GitHub access (15); Familiars and MCP can't change enemies (6); Terminal Stream redaction never leaks a secret, even when it is split across chunks (13).
- **Determinism:** Crypt layouts are deterministic and well-formed (7); daylight is consistent (11); History Replay is the live generator at a past time (14).
- **Distributed state:** clients converge to the server's view under random moves, transitions, dropped deltas and reconnects (8).

**Bugs a property found that unit tests missed.** The convergence property (8) runs random operation sequences against a fake network on a manual clock. It found that when the last deltas of a burst were dropped and the Area then went quiet, a client never noticed the gap and stayed out of date for good. The fix is a heartbeat: an empty delta every second (`CONFIG.heartbeatMs`), so a sequence gap is always detected. The shrunk counterexample is kept as a regression test in `convergence.property.test.ts`.

The properties also held the line during the security fixes. Property 2 was extended so PR test runs only count for PRs GitHub has told us about, instead of being weakened to fit the new code.

**v2 adds six, written by Claude Code:** the map never offers what access denies (17), Join and Meet never move anyone where they can't go (18), creatures follow GitHub facts exactly (19), the Town Crier carries no personal data (20), Keepers never change access (21), and roles made in RepoRealm never open a repository that GitHub keeps closed (22). We checked several of them by breaking the code on purpose: each broken rule made its property fail. They found no bug in the finished code; the same author wrote both, which is a weaker check than two authors would be.

## 8. Kiro Powers

We didn't use any Kiro Powers in v1. The bundled expertise came from steering plus live docs checks (ACP SDK, MCP SDK, PixiJS v8, Google Identity Services, Gemini/Lyria for the music).

v2 adds a **RepoRealm Power** in `powers/reporealm/`, in Kiro's current `plugin.json` format: the MCP registration, two skills (hunting Ghosts, fighting the Merge Lich), and the world's rules, so a teammate's Kiro gets the tools and the know-how in one install. Claude Code wrote it. `[TO FILL: task 2.6, installed in real Kiro]`

## What we'd do differently

- Start with the spec, not after the prototype. The prototype was right for finding the art style, but its scripted demo logic had to be rebuilt on the server.
- Commit the contract before parallel work every time. It was the difference between agents that merged cleanly and agents that needed a second pass.
- Turn more steering rules into tests early. Every rule with a test held; prose-only rules needed reminders.
- Write the Kiro-native files (agents, Power, hooks) at the start, with Kiro. They came last and from documentation, so they had the least time to help build v2.
