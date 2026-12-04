# RepoRealm: Devpost write-up (draft, task 37)

> Draft, updated 3 Dec 2026 for v2. The owner adds the app URL, the video, and screenshots. Placeholders: `https://repo-realm.vercel.app` (guest link), `[VIDEO URL]`, and `[TO FILL: …]` for Kiro work that isn't done yet. Replace or delete every one before submitting.

## Tagline

Your GitHub organization as a haunted pixel-art world, where failing tests are Ghosts and Kiro is your Familiar.

## Elevator pitch

A shared isometric world built from your GitHub org: failing tests rise as Ghosts, failing PRs summon a Merge Lich, and your Kiro agent works beside you as a Familiar.

## Inspiration

Remote teams kept the tools and lost the room. GitHub, Slack, and Zoom don't show who is around, what they are fighting, or who needs help, and AI agents work out of sight in a sidebar. We wanted the hallway back without adding a permission system or a way to watch people.

## What it does

A GitHub organization becomes a **Realm**. Each team is a **Guild** with a Hall, each repository it can read is a **Crypt**, and each folder is a **Room** with its own chat channel.

Every enemy comes from real repository state. **Failing tests are Ghosts**, **issues are Gremlins**, **lint errors are spike traps**, and a **failing pull request summons the Merge Lich**. The Lich's HP is the PR's failing-test count, and it seals the main-branch Vault until those tests pass. Haunted Rooms go dark and foggy; clean Rooms get their torches back.

The **Haunted Tavern** is the company's common room, entered through one door. It has opt-in chance encounters, Adventurer Cards, Tables with topic signs, and joint high-fives. The **Haunted Forest** outside each Hall holds `help wanted` and `good first issue` bugs, and **Roll the Dice** picks one for you.

**Familiars** are Kiro agents, drawn as the white Kiro ghost. Their real ACP actions become animations (reading scrolls, casting test spells, attacking code). When Kiro needs permission, it raises its hand and you approve or deny it in the world.

Also built: the **Almanac** (an in-world calendar with optional Google Calendar), **War Rooms** for allied Guilds, **Terminal Streams** (redacted, read-only `rr stream` output), a shared **Diff View**, **History Replay** (a Crypt at a past commit, in sepia), proximity **voice**, and a music loop per Area.

**New in version 2.** The **Realm Map** (Tab) shows every place you can go and what haunts it, and travels there. **Join Cards** put every invite behind one prompt: **Ask to join** someone, or call a **Meet**, and nobody moves until they accept. Each Crypt has a **Keeper**, the person to ask about that repository, taken from CODEOWNERS; it's a label, never a permission. A pull request with no review for 72 hours brings the **Headless Horseman**, an open dependency update a **Mummy**, and a red main branch a **Banshee**. The **Town Crier** reads each Guild's last 24 hours as counts, never names. A **Spookiness** setting keeps it calm. Every place now sits in ground that fits it (grass, cobbles, lava-cracked rubble), and creatures stand in their own Crypt with a sign saying which pull request they mean.

**Company and projects.** A company admin creates projects and chooses project managers. A manager founds teams, adds repositories they maintain on GitHub, and invites anyone with a single-use link (a **Raven**). People who don't use GitHub sign in with Google. There are **two keys**: RepoRealm decides who is in which project, and GitHub decides who can read the code. A role here can take access away but never open a repository GitHub keeps closed (Property 22).

Judges can enter the guest **Demo Realm "Hollowmere Inc."** without signing up. It runs the same simulation and handlers as a real Realm.

## How it differs

| | What it does | What RepoRealm does differently |
|---|---|---|
| [**Gather**](https://www.gather.town/) | A virtual office: your avatar walks up to teammates to talk | The place is generated from your GitHub org. Rooms are folders, doors follow GitHub access, and the monsters are your real failing tests and pull requests |
| [**Pixel Agents**](https://github.com/pablodelucca/pixel-agents) | A VS Code extension that shows your own AI agents as pixel characters in an office | The world is shared by the whole team. Agents and people stand in the same Room, you answer an agent's permission request there, and no agent can change an enemy |
| [**CodeCity**](https://wettel.github.io/codecity.html) | Research from 2007: code as a 3D city, classes as buildings sized by metrics | It shows live state (tests, issues, PRs, reviews), not just structure, and you share it with other people |

## How we built it

It is a TypeScript monorepo with five packages: `shared`, `server`, `client`, `cli`, and `mcp-server`.

- **GitHub.** A read-only GitHub App syncs teams, maintainers, and repository access. Webhooks are HMAC-checked. A blobless git mirror supplies each file's last-modified time.
- **Server.** Each Realm has one serial event queue. Every input goes through Zod validation, an access check, a pure `(state, event) → { state, changes }` reducer, and one Prisma transaction, and only then reaches the simulation.
- **Simulation.** `RealmSim` runs at 60 Hz, on the server and in the browser for the offline demo. Its loop does no I/O. Clients predict their own movement with the shared tile mover and reconcile against 20 Hz deltas.
- **Diorama.** PixiJS v8 draws the isometric scene at native resolution and scales it by whole numbers, with a lightmap, fog, and day and night windows. React draws the panels.
- **Sprite Forge.** About 7,000 lines of TypeScript generate every tile, sprite, and UI frame at start-up from integer hashes. The project has no image files.
- **Agents.** `rr familiar` spawns `kiro-cli acp` and turns its updates into Familiar actions. A stdio MCP server offers five tools.
- **Voice and calendar.** WebRTC connects up to six nearby people, with distance-based gain. Google Calendar runs in the browser only, and its token stays in memory.

## How Kiro built it

**Two versions, two agents.** Kiro built version 1 (the first 24 commits). Version 2 was built with Claude Code from a spec in Kiro's format, steered by the same `.kiro/steering/` files. Claude Code also wrote version 2's property tests and its Kiro files (three custom agents, a Power, three hooks, scoped steering, a Crew prompt) from Kiro's documentation. `[TO FILL: what ran in real Kiro]`

**Spec-driven.** `.kiro/specs/repo-realm/` holds 36 requirements with 213 EARS-style `SHALL` clauses, a design with 16 correctness properties, and a task plan in six layers. Each property is a fast-check test. For example, Requirement 8.3 ("the Merge Lich's HP shall never be negative") became Property 2, which `shared/test/layer3.property.test.ts` checks over 300 random sequences of PR events. The repo now has 908 Vitest tests; 808 pass without a database and 100 need one.

**Steering that kept agents honest.** `.kiro/steering/` holds the product, the stack, and 14 architecture rules. The rule "Familiars and MCP never touch enemies" is enforced by `server/test/familiarImports.test.ts`, which fails if an agent module imports an enemy reducer.

**Hooks.** Shell-command hooks in `.kiro/hooks/` run `rr test --changed` and `rr lint` on every file Kiro saves. If Kiro breaks a test, a Ghost rises in that Room.

**MCP inside the world.** `.kiro/settings/mcp.json` registers our MCP server. Kiro can read the dungeon, walk its Familiar to a Room, post progress, pin a notice for its Guild, and claim a commit so its human gets the XP.

**Kiro as a Familiar.** In a live rehearsal we summoned Kiro onto a Ghost and approved its test run in the world. The Ghost was banished about 18 s after the summon. Automated tests use a fake ACP agent instead of `kiro-cli`.

**Sub-agents and security.** Sub-agents built features in parallel and ran a security review. The fixes, in two commits, covered authorization gaps, trust in client-sent data, rate limits and queue caps, information leaks, and CI trust boundaries.

The full write-up, feature by feature (IDE, CLI, Web, and Crew, agents, hooks, spec, steering, MCP, property tests, Powers), with who built what, is in [docs/kiro.md](https://github.com/sidharthaxy/RepoRealm/blob/main/docs/kiro.md).

## Challenges we ran into

- **ACP agents that omit `kind`.** The Kiro CLI sends `other` with titles like "Run Command", so `inferKind` reads the title and input instead.
- **Secrets in summaries.** Titles are cut to 80 characters with paths and secrets removed.
- **TypeScript 7 tooling.** We use Prisma 7 with TypeScript 7. typescript-eslint doesn't support TypeScript 7 yet, so we lint with oxlint.
- **Lazy blobs.** A blobless mirror fetches blobs on demand, so every git command needs auth, not just the clone.
- **Convergence.** Layouts must be deterministic, and clients must converge after dropped deltas (Property 8).
- **Audio.** Loops stream, stingers use Web Audio, and missing files stay silent.
- **Calendar privacy.** Google data never reaches our server.

## Accomplishments that we're proud of

- Property tests cover access, XP, and the rule that agents can't touch enemies.
- A complete world with no image files.
- Kiro's real actions are visible and can be approved in a shared space.

## What we learned

Pure reducers behind one serial queue made re-delivered webhooks harmless. Steering rules work best when a test enforces them.

## What's next

Deploy to Vercel, Render, and Neon. Test against a live GitHub organization (so far it has been checked against a fixture organization). Add TURN for voice across networks. Later: a shared Hall per project, turning a synced GitHub team into a RepoRealm one, and sign-in for people without GitHub.

## Fun, not surveillance

XP comes only from finished work, never from time online. Encounters, location sharing, busy status, and the leaderboard are opt-in. No location history is stored. RepoRealm never writes to GitHub: if you can't see a repo there, you can't enter its Crypt.

## Built with

TypeScript, Node.js, Express, Socket.io, Prisma, PostgreSQL, Neon, Zod, pino, Octokit, simple-git, React, Vite, Tailwind CSS, Zustand, PixiJS, howler.js, Web Audio, WebRTC, xterm.js, Google Calendar API, commander, Agent Client Protocol SDK, Model Context Protocol SDK, Kiro, Vitest, fast-check, Claude Code, Playwright, oxlint, pnpm, GitHub Actions, Vercel, Render.

## Try it out

- App (guest Demo Realm in the browser, no sign-up): `https://repo-realm.vercel.app`. The full version (GitHub organization, sign-in, voice, Kiro) is self-hosted on a company's own infrastructure; the video shows it running on a real organization.
- Repository: https://github.com/sidharthaxy/RepoRealm
- Video: `[VIDEO URL]`

## Judges' quick tour

Open `[APP URL]` and click **Enter as Guest**. Move with **WASD** or by clicking, and press **E** to interact. A guided tour starts by itself: an arrow points at each thing, and **Show me** plays each moment below. Click any door's name board to go straight there.

1. **Save a broken test.** In the `hollowmere-web` Crypt, a Ghost rises and its Room goes dark.
2. **Claim and fix it.** Press **E** on the Ghost. When the fix lands, the torches light up.
3. **Open a failing pull request.** The Merge Lich seals the Vault.
4. **Fix the PR's tests.** Each passing test hits the Lich, and the Vault opens at 0 HP.
5. **Summon your Familiar.** Press **F**, then **Y** or **N** when Kiro raises its hand.
6. **Walk into the Tavern.** Meet someone, swap cards (**C**), and high-five (**4**).
7. **Roll the Dice.** In the Forest, open the Bounty Board (**B**) and roll.
8. **Open the Realm Map.** Press **Tab** and pick a place to travel.
9. **Ask to join someone.** They accept on a Join Card before you move.
10. **Answer a Meet.** Press **Y** to gather at the Spot.

Other keys: **Tab** Realm Map, **T** Guilds and people, **K** Almanac, **H** History Replay, **M** mute.

## Images to attach

Planned for `docs/screenshots/` (filenames to confirm in task 43):

- A haunted Crypt Room at night with a Ghost.
- The same Room with its torches lit.
- The Merge Lich in front of the sealed Vault.
- The Kiro Familiar raising its hand.
- The Tavern at dusk: encounter, card, high-five.
- The Haunted Forest and Roll the Dice.
- The Almanac, History Replay, and the Diff View.
- The Realm Map with its Company and Bestiary tabs, and the Headless Horseman (not captured yet).
