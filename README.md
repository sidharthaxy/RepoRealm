<p align="center">
  <img src="docs/logo.png" width="320" alt="The RepoRealm logo: a wooden plank board with an iron frame, a shield with two gold towers, a sword, vines set with green and amber gems, and a green griffin shield, over a ribbon reading RepoRealm">
</p>

# 🎃 RepoRealm

**Remote work that feels like a shared world, built from your own code.**

Your GitHub organization, turned into a haunted pixel-art world. Failing tests rise as Ghosts, a failing pull request summons the Merge Lich, and your Kiro agent works beside you as a Familiar. A **Kiroween 2026** hackathon entry in the **Frankenstein** category.

**Live demo:** [https://repo-realm.vercel.app](https://repo-realm.vercel.app): click **Enter as Guest** for the Demo Realm, which runs entirely in your browser. **The full version is self-hosted:** a company runs the RepoRealm server on its own infrastructure, connects its GitHub organization with a read-only GitHub App, and adapts it to its needs (sign-in with GitHub or Google, its real repositories, voice, Kiro). The video shows the full version on a real GitHub organization; [run it locally](#-run-it-locally) or see [docs/deploy.md](docs/deploy.md) to host it.

**Built by Dhrutinandan and Sidhartha.** The story behind it, with screenshots: [docs/blog/reporealm-medium.md](docs/blog/reporealm-medium.md).

![The Haunted Tavern at night: candles lit, the hearth burning, people at the feast table, chat on the left](docs/screenshots/tavern-night.png)

<table>
  <tr>
    <td><img src="docs/screenshots/guild-hall-dusk.png" width="300" alt="The Frontend Guild Hall at dusk, with Portals to each Crypt"></td>
    <td><img src="docs/screenshots/crypt-ghost-night.png" width="300" alt="A haunted Crypt Room: a cyan Ghost from a failing test, the Room dark and foggy"></td>
    <td><img src="docs/screenshots/haunted-forest-night.png" width="300" alt="The Haunted Forest at night: lanterns, a hut, a campfire, pumpkins"></td>
  </tr>
  <tr>
    <td align="center"><sub>A Guild Hall at dusk</sub></td>
    <td align="center"><sub>A Crypt with a fresh Ghost</sub></td>
    <td align="center"><sub>The Haunted Forest</sub></td>
  </tr>
</table>

---

## Contents

[The story](#-the-story) · [The pitch](#-the-pitch) · [How it differs](#-how-it-differs) · [Feature tour](#-feature-tour) · [Principles](#-principles-and-how-the-code-keeps-them) · [Tech stack](#-tech-stack) · [Run it locally](#-run-it-locally) · [Kiro and MCP](#-kiro-mcp-and-the-optional-rr-cli) · [Testing](#-testing-and-the-16-correctness-properties) · [Built with Kiro](#-built-with-kiro) · [Status](#-status) · [Team, licenses, and credits](#-team-licenses-and-credits)

---

## 👻 The story

Remote engineering teams kept their tools and lost the room around them. Code lives in GitHub, tasks in Jira, talk in Slack, meetings in Zoom, and none of it shows who's around, what anyone is fighting, or where help is needed. The hallway chats that build trust in an office have no remote version, and AI coding agents work out of sight in a sidebar.

RepoRealm adds the missing pieces, **presence, place, and play**, on top of the structure your company already has: GitHub organizations, teams, and repository permissions. It doesn't replace Slack, Jira, or GitHub. It links out to them.

### The world

- Your **GitHub organization is a Realm**. Each **team is a Guild** with its own **Guild Hall**, and the team's maintainers are **Guildmasters**.
- Each repository the team can read is a **Crypt** behind a Portal in the Hall. Each **folder is a Room**, with its own chat channel. Big files stand as Pillars, and files untouched for 90 days become Gravestones.
- **Failing tests are Ghosts, issues are Gremlins, lint errors are spike traps**, and a **failing pull request summons the Merge Lich**, which seals the main-branch Vault until the tests pass. Haunted Rooms go dark and foggy. Clean Rooms get their torches back.
- **The Haunted Tavern** is the company's common room. Everyone walks in through **one door**, so everyone arrives the same way and bumps into each other.
- There's no giant continuous map. You walk around your own Hall and Crypts, walk to the Tavern, and **teleport by Waystone** with the **Realm Map** (Tab): every place you can go, with what haunts it right now. Teams come and go without re-laying the world.
- **The Haunted Forest** outside each Hall holds the small bugs a team has opened up to anyone (`help wanted`, `good first issue`, unclaimed Ghosts). Wander into them, or **Roll the Dice** at the Bounty Board. Guildmasters can call a **Blood Moon Hunt** (a bug bash).
- **Familiars** are Kiro agents, drawn as the round white Kiro ghost with a purple glow. Their real actions, read over the Agent Client Protocol, become animations, and when Kiro needs permission it raises its hand so you can answer in the world.

### Vocabulary

| Real world | In RepoRealm |
|---|---|
| Company (GitHub org) | Realm |
| Team / team maintainer | Guild / Guildmaster |
| Team home | Guild Hall (a Foyer for visitors) |
| Company common room | The Haunted Tavern |
| Repository / folder | Crypt / Room |
| Issue / task | Quest on the Bounty Board; Gremlin in the Crypt |
| Pull request | Raid; a failing one summons the Merge Lich |
| Failing test / lint error | Ghost / spike trap |
| Profile / role | Adventurer Card / Class (Illusionist, Warlock, Artificer, Ghost Hunter, Bard, Oracle) |
| AI coding agent | Familiar |
| Asking for help / focus time | Signal Flare / Sealed Chamber |
| Teams that share a repo | Alliance |
| Picking up small open bugs / bug bash | Haunted Forest, Roll the Dice / Blood Moon Hunt |

---

## ⚡ The pitch

### Why Frankenstein

RepoRealm stitches together parts that were never meant to share a body:

| Part | What it brings |
|---|---|
| **GitHub** (a read-only App, webhooks, a git mirror) | Teams, permissions, tests, issues, and PRs become the world and its monsters |
| **An isometric pixel-art diorama** (PixiJS v8) | Every tile, sprite, and UI frame is drawn by code at start-up. The repo has no image assets |
| **WebRTC proximity voice** | Walk up to someone and talk; their voice fades as you walk away |
| **Kiro over ACP** (`rr familiar` spawns `kiro-cli acp`) | Your agent's real reads, edits, and test runs play out as a Familiar in the Crypt |
| **An MCP server** | Kiro can read the dungeon, walk its Familiar to a Room, and post progress |
| **Google Calendar** | The Almanac, an in-world calendar that can show your Google events and copy RepoRealm events into Google |

It all runs as one game, with one serial event queue per Realm keeping the parts in line.

### The demo, in order

A **guided tour** starts the first time you enter: a gold ring and an arrow show one thing at a time, and in the guest Demo Realm its **Show me** buttons play these moments. Take it again from Settings. Click any door's name board to go straight there.

1. **Save a broken test.** A Kiro hook runs `rr test --changed`, a Ghost rises, and the Room goes dark.
2. **Claim it and fix it.** Press **E** on the Ghost. When a passing run lands, the Ghost is banished and the torches light up.
3. **Open a failing pull request.** The Merge Lich appears and seals the Vault. Its HP is the PR's failing-test count.
4. **Fix the PR's tests.** Each passing test hits the Lich, and the Vault opens at 0 HP.

<table>
  <tr>
    <td><img src="docs/screenshots/crypt-ghost-night.png" width="440" alt="A Ghost from a failing test in src/lib; the chat shows the Kiro hook's rr test run with 1 failing"></td>
    <td><img src="docs/screenshots/crypt-merge-lich.png" width="440" alt="The Merge Lich, 8 of 8 HP, in front of the sealed Vault in the Crypt Lobby"></td>
  </tr>
  <tr>
    <td align="center"><sub>Step 1: the hook reports 1 failing test and a Ghost rises</sub></td>
    <td align="center"><sub>Step 3: a failing PR summons the Merge Lich</sub></td>
  </tr>
</table>

5. **Summon your Familiar.** Press **F**. Kiro reads the test, edits the code, and raises its hand to run the tests. Press **Y** to allow or **N** to deny, right there in the world.

![Kiro asks permission to run pnpm rr test --changed src/lib/brew.ts, with Allow once (Y) and Deny (N) buttons; the Familiar has a raised hand next to the claimed Ghost](docs/screenshots/familiar-permission.png)

6. **Walk through the Tavern door.** Bump into someone, swap Adventurer Cards (**C**), and high-five (**4**).
7. **Roll the Dice in the Haunted Forest.** Open the Bounty Board (**B**) and let Morwen of the Wood pick your next small bug.
8. **Open the Realm Map.** Press **Tab** to see every place you can go and what haunts it, then travel there.
9. **Ask to join someone.** They get a Join Card, and nobody moves until they accept.
10. **Answer a Meet.** Press **Y** to gather at a Spot, or **N** for not now.

![The Haunted Forest at night, with the path back to the Guild Hall, lanterns, a hut, and Morwen's campfire](docs/screenshots/haunted-forest-night.png)

---

## 🧩 How it differs

| | What it does | What RepoRealm does differently |
|---|---|---|
| [**Gather**](https://www.gather.town/) | A virtual office: your avatar walks up to teammates to talk | The place is generated from your GitHub org. Rooms are folders, doors follow GitHub access, and the monsters are your real failing tests and pull requests |
| [**Pixel Agents**](https://github.com/pablodelucca/pixel-agents) | A VS Code extension that shows your own AI agents as pixel characters in an office | The world is shared by the whole team. Agents and people stand in the same Room, you answer an agent's permission request there, and no agent can change an enemy |
| [**CodeCity**](https://wettel.github.io/codecity.html) | Research from 2007: code as a 3D city, classes as buildings sized by metrics | It shows live state (tests, issues, PRs, reviews), not just structure, and you share it with other people |

---

## 🗺️ Feature tour

### The world

Every place sits in ground that fits it: grass around the Forest, cobbles and puddles around the Tavern and Halls, rubble with glowing lava cracks around a Crypt. The world follows your own clock. Windows show the sky outside (moon and snow at night, then dawn, day, and dusk), and the Haunted Forest brightens by day. Wherever daylight reaches, the hearth, candles, lanterns, and jack-o'-lanterns go out while the sun is up and light one by one at dusk. Crypts are underground with no windows, so their torches burn at every hour unless a Room is haunted. Click the clock under the counters to pick **Fast cycle** (a whole day every 4 minutes) or a fixed hour.

<table>
  <tr>
    <td><img src="docs/screenshots/tavern-day.png" width="440" alt="The Tavern at noon: the hearth is cold and the candles are out"></td>
    <td><img src="docs/screenshots/tavern-night.png" width="440" alt="The same Tavern at 21:00: the hearth burns and candles light the tables"></td>
  </tr>
  <tr>
    <td align="center"><sub>12:00, the hearth is cold</sub></td>
    <td align="center"><sub>21:00, candles and hearth lit</sub></td>
  </tr>
</table>

- **Halloween dressing:** jack-o'-lanterns, pumpkin piles, and garlands everywhere. Hazel the Hedge Witch brews at the Tavern cauldron and reads your Guild's fortune from its real Ghosts and Gremlins. Morwen of the Wood keeps the Forest campfire. At night a witch on a broomstick crosses the Forest sky and bats circle overhead.
- **Music:** one looping track per Area (title, Tavern, Guild Hall, Crypt, Forest, War Room), a Lich-fight loop, a Blood Moon loop, a History loop, and short stingers for a banish, a fallen Lich, the Vault opening, and a level-up. Sound effects (including a crackling hearth) are synthesized with Web Audio. **M** mutes everything on any screen.

### Enemies from real repository state

| Enemy | Comes from | Goes away when |
|---|---|---|
| **Ghost** (cyan, tattered, angry) | A failure GitHub Actions reported on the main branch, in its file's Room (or `.github/workflows` when the check named no file); optionally a local `rr test` run | The next run on main passes (or shows that test passing) |
| **Gremlin** | An open GitHub issue, placed in a Room by an `area:<path>` label or the first path in the body | The issue closes |
| **Merge Lich** | A pull request with failing tests (PR test runs, `check_suite` webhooks) | Its tests pass (HP 0) and the Vault opens |
| **Spike trap** | Lint errors in a file (`rr lint`, ESLint or oxlint) | The file lints clean |
| **Headless Horseman** | An open, non-draft pull request waiting for its review, from the moment it opens (`reviewPeriodMs`, default 0; `pull_request`, `pull_request_review` webhooks) | A review, a draft, or a close |
| **Mummy** | An open Dependabot or Renovate pull request | It merges or closes |
| **Banshee** (green fog, tense music) | The latest check suite on the default branch failed | A later one succeeds |

The last three are warnings, not fights: they stand in their own Crypt's Lobby with a sign naming the pull request (or "main is red"), **E** or a click opens the pull request on GitHub, nobody gets XP, and each Player only sees them for repositories they can read. In the Guild Hall, walk up to a Portal to see what waits inside. At most one Horseman rides in a Hall and three creatures stand in a Room; the Realm Map counts them all. The crypt's Keeper hears about a new Horseman or Banshee when online. The map's **Bestiary** tab says what everything means.

**Click a creature to open what it stands for** on GitHub, in a new tab: a Gremlin its issue, the Merge Lich, a Horseman, or a Mummy its pull request (a list when one stands for several), the Banshee the repository's Actions. The cursor turns into a hand over anything clickable. This is for signed-in Players; the Demo Realm's repositories aren't real, so there a click walks you up to the creature instead.

**Creatures feel alive:** Gremlins, Ghosts, Mummies, the Banshee, and the Lich wander a little around their spot, stop for a few seconds, and set off again; only the drawing moves, so each stays in its Room by its sign. A claimed creature stands still. The Haunted Forest's creatures walk and rest on their own beat. Spookiness **Low** keeps everything still.

**The Haunted Forest** fills itself from GitHub: an open issue labelled `good first issue` or `help wanted` in one of the team's repositories becomes a creature there (`size:S`, `size:M`, or `size:L` sets its size), and so does an unclaimed Ghost. Closing the issue or removing the label sends it away. Press **E** next to one to claim it, or open the Bounty Board (**B**) and **Roll the Dice**.

Haunted Rooms dim by up to 85 %, turn green, and fill with fog, and their torches go out. XP comes only from finished work: a claimed Ghost banished (25), Lich damage (15 per point, to the commit author), a Gremlin's issue closed (40), and opening a loot chest (5).

### Social

- **The Haunted Tavern:** one door, a barkeep, a hearth, a notice board of recent wins, a feast table, and small Tables with topic signs. Sit at a Table to join its chat and voice group.
- **Encounters** (opt-in): walk within 3 tiles of someone and you both get a prompt to Wave, Swap cards, High-five, or say Later. At most once per pair every 10 minutes.
- **Adventurer Cards** (**C**): name, Class, Guild, local time, status line, current quest, and trophies. A quest in a repo the viewer can't read shows as "On a quest".
- **Guides:** a **Will-o'-Wisp** floats ahead of you to what you claimed or to whoever's Join Card you accepted. Portals glow **green** for a clean Crypt and **purple** for a haunted one. The **Town Crier** by the Tavern's notice board and a **Scarecrow** by each Forest's Bounty Board are the faces of those boards. **Spookiness** in Settings (Low, Normal, Max) scales fog, bats, moonlight, and flicker; Low is the default when your browser asks for reduced motion.
- **Town Crier:** the witch by the Tavern's notice board reads each Guild's last 24 hours: Ghosts risen and banished, Gremlins in and out, Liches summoned and defeated, and the creatures there now. Counts only, never names, over the repos you can read. An agent can pin a morning summary with the MCP tool `post_notice`.
- **High-fives:** two people standing next to each other who both press **4** within 3 seconds get a joint high-five. **Q** opens the emotes (wave, cheer, dance, high-five) and the **Signal Flare**, which lets your Guild teleport to your side.
- **Chat** (**Enter**): one channel per Crypt Room, Hall, Tavern, and Table, the last 50 messages on entry. **Expand** opens a large chat window (the last 60 messages); **Esc** shrinks it back. A Guildmaster can add the Guild's Slack link to the Hall.
- **Getting together:** **Ask to join** someone from the Realm Map or their card (nothing moves until they accept), or **Call a Meet** at a Tavern Table, a Crypt Room, or a War Room for up to 8 people. Invites, flares, knocks, joins, and Meets all arrive as one **Join Card**: **Y** to accept, **N** for not now. GitHub access is checked again when a card is accepted.
- **Sealed Chamber:** focus mode from Settings. No encounters, cards, or flares reach you. The Almanac can seal you automatically during "Focus time" events.
- **Keepers:** every Crypt has at most one **Keeper**, the person to ask about it, shown on its Portal's signpost, the Lobby's plaque, and the Realm Map. The default is the first `*` user in CODEOWNERS who is in the Realm and can read the repo, else a team maintainer; a Guildmaster or an organization owner can change it. **Ask the Keeper** sends a Join Card. A Portal you can't read says only "Private repository" and whom to ask. A Keeper gets no extra access.
- **Company and projects** (the **Portal**: its HUD button or the Realm Map's **Portal** tab): a company admin creates **projects** and chooses their **managers**; a manager founds **teams**, adds repositories they maintain on GitHub, and invites people with a **Raven**, a single-use link that works for any GitHub account. GitHub teams still sync on their own. **Two keys:** roles here organize people and can take access away, but a Crypt always needs read access on GitHub too (Property 22). Removing someone is private and immediate. In the Demo Realm every Guest gets their own copy to try.
- **Company mode** (the default): connect GitHub once by installing the read-only RepoRealm App on your organization and choosing its repositories. Organization owners are the first admins. Admins and project managers put repositories into projects from the Portal, and being in a project (as a team member, manager, or admin) is what opens its Crypts. Nobody's own GitHub access is asked, so a designer in a project sees that project's code. `ACCESS_MODE=github` keeps v1's behaviour, where GitHub teams and each person's GitHub access decide.
- **The Portal**, one tab per role: **Admin** (people, admins, who may sign in, every project, the change log), **Projects** for managers (their teams, repositories, invites, and who may sign in to their teams), **Team** for Guildmasters (members and invites), and **Me** for everyone (your roles, teams, managers, and Guildmasters).
- **Sign in with Google** for people who don't use GitHub (designers, PMs, QA). Only people the company lets in can: an admin adds emails or the company's whole domain (`@yourcompany.com`, never `@gmail.com`), a project manager adds emails for their own teams, and an invite link works too. Everyone else is turned away and nothing is stored about them. They land in the team their entry names and get the Tavern, Halls, chat, Meets, and the Almanac. They never read code, because GitHub grants a Google account nothing. No passwords are stored.
- **Name boards:** every door and Portal has its name painted on a wooden board above the lintel, so names never float over each other.
- **Foyers and Alliances:** visit another Guild's Foyer from the Realm Map (**Tab**, or **T** for Guilds and people). Guildmasters set it to open, knock, or hidden. Guilds that share a repo are allies, and Guildmasters can also form a manual Alliance with a **War Room**: a lantern-lit map room with a war table and a Bounty Board of issues carrying the Alliance's label.
- **Proximity voice** (**V**, signed-in Players): WebRTC to the nearest people in the same Room or at the same Table (at most 6 peers, 10-tile radius), with volume that falls off with distance. Press **V** or **Room voice** on a card to talk to everyone near you. For **one person only**, walk up to them and press **E** ("Call … privately"), or **Call privately** on their card: they get a card, and if they press **Talk**, only the two of you hear each other (others see a lock); a call bar shows the time and **Hang up**, and walking away ends it. A "Voice is on" banner and a breathing green ring on the microphone show when you can be heard; a badge over each character shows who is speaking. Nothing about voice is stored. It needs no keys: public STUN connects most people, and `TURN_URLS`/`TURN_SECRET` are only for strict networks.

### Work tools

- **Familiars:** your Kiro agent in the world, summoned with **F** or from a Ghost, Gremlin, or Lich card. It goes for the enemy nearest you, you walk along behind it, and it waits if you fall behind. See [Kiro Familiars](#kiro-familiars).
- **MCP server:** five tools Kiro can call from any session. See [MCP tools](#mcp-tools).
- **Terminal Streams** (`rr stream -- <command>`): share a command's live output, read-only and with secrets redacted, with everyone in your Room. Your character gets a red LIVE tag, and others press **E** next to you to watch in an xterm panel.
- **Diff View:** open a PR's changed files from the Lich card, or "Latest change" from a Ghost or Pillar card. Everyone in the Room sees the same diff, which always links to GitHub.
- **History Replay** (**H** in a Crypt): drag the slider (or press **,** and **.**) to see the Crypt as it was at an earlier commit, in sepia, with the enemies recorded back then. Only you see the memory, and **H** or **Esc** brings you back.

![History Replay: the Crypt in sepia at commit 877aa47 (Add checkout.tsx), with the History slider and the commit list](docs/screenshots/history-replay.png)

- **The Almanac** (**K**): an in-world calendar (month, week, agenda) for personal and Guild events, reminders, Claim expiries, milestone due dates, and Blood Moon Hunts. Press **N** for a new event. Connect Google Calendar to see your events (read-only, in the browser only, the token stays in memory), and optionally sync RepoRealm events into a "RepoRealm" calendar in Google. You can also share a "busy" marker on your character during meetings (opt-in, never stored).

![The Almanac week view with stand-ups, focus time, a Blood Moon Hunt, and a release deadline](docs/screenshots/almanac.png)

- **Guild leaderboard** (opt-in): ranks XP from finished work only. You're off it until you turn it on in Settings, and a Guildmaster can turn it off for the whole Guild.
- **Loot buffs:** a green push to the default branch gives its author a 30-minute buff (spike traps can't hurt you) and drops a loot chest in the Room with the most changed files.

### The guest Demo Realm: "Hollowmere Inc."

Choose **Enter as Guest** (or open `/?guest=1`) to play without an account. Hollowmere Inc. has three Guilds (Frontend, Backend, Platform), three repositories (`hollowmere-web`, `hollowmere-api`, `hollowmere-infra`), nine people, and the Residents. Every Guest is a "Wandering Soul #n" in the Frontend Guild for 2 hours.

The Demo Realm runs the **same simulation and the same event paths** as a real Realm. A Demo Director feeds it synthetic test runs every 40 seconds, so Ghosts rise and fall and the Lich comes back after it's defeated. The demo Familiar plays the same steps a real bridge would relay from ACP. Enemy state resets every 30 minutes. If the server is unreachable, the browser runs an offline copy of the Demo Realm, so the demo still works.

### Keys

| Key | Action |
|---|---|
| WASD / arrows, or click | Move |
| E | Interact with what's in front of you (doors, Portals, enemies, windows, people) |
| Tab | Realm Map (fast travel) |
| Y / N | Answer a Join Card (or a Familiar's permission request) |
| T | Guilds and people (search, Foyers, Alliances) |
| B | Bounty Board and Roll the Dice |
| F | Summon your Kiro Familiar (in a Crypt) |
| Q, 1–4 | Emotes: 1 wave, 2 cheer, 3 dance, 4 high-five |
| C | Your Adventurer Card |
| K | The Almanac (**N** inside it: new event) |
| H | History Replay (in a Crypt; **,** / **.** step through commits) |
| V, or the **Room voice** switch under the clock | Room voice (everyone near you): On hears and speaks, Off neither; V also mutes |
| E next to a teammate | Ask for a private one-on-one call |
| Y / N | Allow or deny a Familiar's permission request |
| Enter | Chat |
| Click | Walk there, or up to someone or something |
| Drag your character | Walk it to where you let go |
| Drag anywhere else, two-finger scroll, or mouse wheel | Look around (walking brings the view back; ◎ beside Settings too) |
| Pinch, + / −, or the + / − buttons beside Settings | Zoom |
| M | Mute music and sound |
| Esc | Close a panel, or open Settings |

---

## 🛡️ Principles, and how the code keeps them

| Principle | How it's enforced |
|---|---|
| **Two keys, and GitHub's is never skipped.** If you can't see a repo on GitHub, you can't enter its Crypt. | Every entry, Transition, search result, card, and board goes through `canEnter` in `packages/shared/src/access.ts`. Alliances, knocks, Foyers, projects, roles, and invites never grant Crypt access (Properties 9 and 22). |
| **Fun, not surveillance.** | XP only from finished work, through a ledger with unique event keys (Property 5). Encounters, location sharing, busy status, and the leaderboard are opt-in. Positions and presence live only in memory; no location history or time online is ever stored. |
| **Real state only.** Familiars and MCP never change enemies. | The `familiar` and MCP modules may not import the ghost, gremlin, lich, or spike reducers (`packages/server/test/familiarImports.test.ts`), and Property 6 checks it over random interleavings. Damage comes only from a real passing test run. |
| **Read-only on GitHub.** | The App manifest asks for read permissions only (`packages/server/scripts/setup-github-app.ts`). The server never writes to GitHub. |
| **Link, don't rebuild.** | Threads go to Slack, diffs and issues link to GitHub, meetings stay in your calendar. |
| **Validate everything.** | Every REST body, socket payload, MCP input, and bridge message is parsed with the Zod schemas in `packages/shared/src/schemas.ts`. Invalid input changes nothing. |
| **Summaries only from your machine.** | The Familiar_Bridge sends an action kind, a file path, a title of at most 80 characters (paths and secrets scrubbed), and a status. Never file contents or command output. |

---

## 🧪 Tech stack

TypeScript everywhere (`strict`, ES modules) in a pnpm workspace with five packages. Versions are pinned exactly.

### Client (`packages/client`)

| Concern | Choice |
|---|---|
| World renderer | PixiJS 8.23.0 (WebGL), a 2:1 isometric diorama rendered at native pixel resolution and scaled by whole numbers with `nearest` filtering |
| Art | The Sprite Forge (`src/forge`), see below |
| UI | React 19.3.1, Tailwind CSS 4.3.5 (tokens in `design/tokens.css`), Zustand 5.1.0 |
| Build | Vite 8.4.0 with `@vitejs/plugin-react` 6.3.0 |
| Networking | socket.io-client 4.8.4 |
| Audio | howler 2.2.4 for music loops; Web Audio for stingers and synthesized effects |
| Voice | Browser WebRTC with a Web Audio `GainNode` per peer |
| Terminal panel | `@xterm/xterm` 6.0.0, read-only, in a lazy chunk |
| Diff panel | Own unified-diff parser and renderer (`src/ui/diffParse.ts`, `src/ui/Diff.tsx`) |
| Calendar | Google Identity Services token client and the Google Calendar REST API, in the browser only |
| Fonts | Pixelify Sans and Silkscreen (`@fontsource`, 5.3.0) |

### Server (`packages/server`)

| Concern | Choice |
|---|---|
| Runtime | Node 20+ (CI uses Node 24), run with tsx 4.23.15 |
| HTTP | Express 5.3.0, helmet 8.3.0, cors 2.8.6, express-rate-limit 8.7.5 |
| Realtime | Socket.io 4.8.4 (namespaces `/`, `/familiar`, `/stream`) |
| Database | Prisma 7.10.1 (`prisma-client` generator, `@prisma/adapter-pg`) on PostgreSQL (Neon in production, a local Postgres 16+ in development) |
| GitHub | octokit 5.0.5 (GitHub App), simple-git 4.1.0 (blobless mirror for file ages, diffs, and history), smee-client 5.0.0 for local webhooks |
| Auth | jose 6.2.18 (HS256 session and guest tokens) |
| Validation and logs | Zod 4.6.7, pino 10.4.0 |

### Shared, CLI, and MCP

| Package | Choice |
|---|---|
| `packages/shared` | Zod 4.6.7; types, schemas, the socket protocol, access rules, pure domain reducers, layout generators, tile-grid physics (circle against solid tiles, eased velocity, A*), and `RealmSim`, the world simulation run by both the server and the offline demo |
| `packages/cli` | commander 15.1.0, `@agentclientprotocol/sdk` 2.12.0 (the Familiar_Bridge), socket.io-client 4.8.4 |
| `packages/mcp-server` | `@modelcontextprotocol/sdk` 1.32.2 over stdio |

### Tooling

TypeScript 7.0.2, Vitest 5.1.2, fast-check 4.11.0, Playwright 1.65.1, oxlint 1.96.0 (typescript-eslint doesn't support TypeScript 7 yet), pnpm 12.23.0. Hosting: self-hosted. The client is a static site (the public guest demo runs on Vercel). The server needs a long-running Node process with WebSockets (any VM or container host; `render.yaml` sets up Render) and PostgreSQL (Neon works).

### Architecture

```mermaid
flowchart LR
  subgraph Browser["Browser"]
    UI["React HUD and panels"]
    Game["Game controller and shared mover"]
    World["PixiJS diorama and Sprite Forge"]
  end
  subgraph Server["Server: one Node process"]
    API["Express REST and webhooks"]
    IO["Socket.io"]
    Queue["Event queue, one per Realm"]
    Red["Pure reducers"]
    Sim["RealmSim game loop, 60 Hz"]
    Bc["Broadcaster, 20 Hz"]
    Sync["GitHub sync and git mirror"]
  end
  DB[("PostgreSQL")]
  GH["GitHub, read-only App"]
  CLI["rr test, rr lint"]
  Bridge["rr familiar"]
  Kiro["kiro-cli acp"]
  MCP["reporealm-mcp"]

  GH -- "webhooks" --> API
  Sync --> GH
  CLI -- "test and lint runs" --> API
  Kiro -- "stdio" --> MCP
  MCP -- "HTTPS" --> API
  Bridge -- "ACP over stdio" --> Kiro
  Bridge -- "summaries" --> IO
  API --> Queue
  Queue --> Red
  Red --> DB
  Red -- "WorldCommand" --> Sim
  IO -- "moves and actions" --> Sim
  Sim -- "HostEvent" --> Queue
  Sim --> Bc
  Bc -- "snapshots and deltas" --> IO
  IO --> Game
  Game --> World
  Game --> UI
```

**How an event flows**, using a failing test as the example:

1. You save a file. A Kiro hook runs `rr test --changed <file>`, which runs Vitest and posts the results to `POST /api/test-runs` with your Repo_Token.
2. The server parses the body with Zod, checks access, and puts the run on the Realm's **serial event queue**. Webhooks, Claims, chat, and Familiar and MCP calls go through the same queue, one at a time.
3. A **pure reducer** (`(state, event) → { state, changes }`, no clock, no randomness) works out the new Ghosts. The handler writes the changes, and any XP ledger rows, in **one Prisma transaction**.
4. Only then does it push a `WorldCommand` into the simulation's inbox (**persist, then command**).
5. The **game loop** (60 Hz, no I/O at all, checked by a test) applies it to the shared `RealmSim`. Anything the simulation needs stored, such as a Claim or a chest, leaves as a `HostEvent` back onto the queue.
6. The **Broadcaster** (20 Hz) sends each connected client a delta. The client predicts its own movement with the same tile mover and reconciles. The Ghost appears, and the Room's light and fog follow its health.

### The Sprite Forge

There are no image files in this repo. About 7,000 lines of TypeScript in `packages/client/src/forge` draw every floor tile, wall, prop, character, monster, icon, and UI frame at start-up: a pixel buffer, an isometric box and cylinder rasterizer, material shaders that texture each pixel from world coordinates, wall decals, layered chibi characters with hats and poses, monsters (Ghost, Gremlin, Merge Lich, the Headless Horseman, the Mummy, the Banshee, the Kiro Familiar, forest Creatures, the witch, bats), nine-slice UI frames, and an ink-outline pass. Noise comes from integer hashes, so the art is deterministic and can react to state (lit or unlit pumpkins, an open or sealed Vault). The renderer adds a multiply lightmap for candles, torches, and hearths, then scales by whole numbers so pixels stay crisp. See `design/art-direction.md` for the visual rules.

### Repository layout

```
.kiro/
  specs/repo-realm/      v1: requirements (1–36), design (16 properties), tasks
  specs/realm-v2/        v2: requirements (37–53), design (Properties 17–22), tasks
  agents/                ghost-hunter, lich-raider, realm-oracle
  steering/              product, tech, architecture, and workflow rules
  hooks/                 rr test and rr lint on save (shell commands)
  settings/mcp.json      the reporealm MCP server for this workspace
.github/workflows/       ci.yml, familiar.yml (headless Familiar), keepalive.yml
CLAUDE.md                rules for Claude Code (v2); progress/PROGRESS.md is its status board
design/                  tokens.css and art-direction.md
assets/                  audio/music/ and LICENSES.md
powers/reporealm/        the RepoRealm Kiro Power
docs/                    screenshots/, devpost.md, kiro.md, testing-guide.md, crew/, proposals/
scripts/                 dev-db.sh, screenshots.mjs, trim-mp3.mjs
packages/
  shared/src/            types, schemas, protocol, config, access, calendar, diff;
                         domain/, layout/, physics/, sim/ (RealmSim), demo/
  server/src/            auth/, github/, http/, mcp/, realms/, runtime/, realtime.ts
  server/prisma/         schema.prisma and migrations
  client/src/            forge/, world/, game/, ui/, store/, net/, audio/, calendar/, voice/
  cli/src/               commands, acp/ (Familiar_Bridge), headless, stream, lint, vitest, redact
  mcp-server/src/        the stdio MCP server
```

---

## 🕯️ Run it locally

**For a company:** RepoRealm is self-hosted. Run the server on your own infrastructure (a machine with Node and PostgreSQL that GitHub can reach) and serve the client; [docs/deploy.md](docs/deploy.md) walks through one way, with Vercel, Render, Neon, and a GitHub App made from the server's `/setup` page. After that, people only open the link and sign in. This section is for running RepoRealm on your own machine.

You need Node 20+ and pnpm (`corepack enable pnpm`).

### Guest mode only

```bash
pnpm install
pnpm dev
```

Open http://localhost:5173 and choose **Enter as Guest** (or go straight to http://localhost:5173/?guest=1). Without the server, guests get the offline copy of the Demo Realm.

### The full stack, with a pretend GitHub org

This needs a PostgreSQL database: either PostgreSQL 16+ binaries on your PATH for `scripts/dev-db.sh` (macOS: `brew install postgresql@18`), or a free [Neon](https://neon.tech) branch, with its pooled and direct URLs as `DATABASE_URL` and `DIRECT_URL` in `packages/server/.env` (then skip `dev-db.sh`).

```bash
sh scripts/dev-db.sh start                        # a private Postgres on port 5433 (reporealm, reporealm_test)
cp packages/server/.env.example packages/server/.env
pnpm --filter @reporealm/server db:migrate        # create the tables
pnpm dev:server                                   # server on http://localhost:8787, in its own terminal
pnpm dev                                          # client on http://localhost:5173, in another
```

The example `.env` sets `GITHUB_FIXTURE=1`, so **Sign in with GitHub** signs you in to a pretend organization called **crypt-keepers** (three teams, one of them secret, four repositories, one shared by two teams). Everything works without a GitHub App. `sh scripts/dev-db.sh stop` stops the database.

### Optional extras

| Want | Do |
|---|---|
| **Real GitHub** | Remove `GITHUB_FIXTURE=1`, run `pnpm --filter @reporealm/server setup:github-app [--org <org>]` (it creates a read-only App from a manifest and writes its keys to `.env`), install the App on an organization, then run `pnpm --filter @reporealm/server webhooks` to forward webhooks from smee.io. |
| **Google Calendar in the Almanac** | Create a Google OAuth client (Web) with the Calendar API enabled and `http://localhost:5173` as an authorised origin, then set `VITE_GOOGLE_CLIENT_ID` in `packages/client/.env.local` (see `packages/client/.env.example`). Without it, the Almanac shows the demo calendar. |
| **Sign in with Google** | Create a Google OAuth client (Web) with `<SERVER_URL>/auth/google/callback` as a redirect URI and set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in `packages/server/.env`. Or set `GOOGLE_FIXTURE=1` to sign in as a pretend Google account, Rosa Vale (`rosa@hollowmere.test`); add that email (or `@hollowmere.test`) in the Portal first, or she is turned away. |
| **Voice across networks** | Public STUN works on most home networks. For a TURN relay, set `TURN_URLS` and `TURN_SECRET` in `packages/server/.env`. |

### Share a local run with teammates

To try the full version together without hosting it, run everything on one laptop and share it through a single tunnel. The client's dev server passes the server's paths (`/api`, `/auth`, `/socket.io`, `/mcp`, `/webhooks`, `/setup`, `/healthz`) on to `localhost:8787`, so one address is enough.

1. Run `pnpm dev`. In VS Code, open **Ports** → **Forward a Port** → `5173`, then right-click it → **Port Visibility** → **Public**. Copy the address (`https://…-5173.….devtunnels.ms`); call it TUNNEL.
2. Set `VITE_SERVER_URL=TUNNEL` in `packages/client/.env.local`, and `SERVER_URL=TUNNEL` and `CLIENT_ORIGIN=TUNNEL,http://localhost:5173` in `packages/server/.env`. Restart `pnpm dev`.
3. Create the GitHub App after step 2 (`pnpm --filter @reporealm/server setup:github-app --org <org>`), or add `TUNNEL/auth/github/callback` to an existing App's callback URLs. Install it on the organization.
4. Run `pnpm dev:server` and `pnpm --filter @reporealm/server webhooks`.
5. Everyone, you included, opens TUNNEL and signs in with GitHub. Someone who has their own realm too picks the company's realm on the title screen.

Voice connects people directly (public STUN), so a strict office network may need a TURN relay (`TURN_URLS`, `TURN_SECRET`).

---

## 🔮 Kiro, MCP, and the optional `rr` CLI

**Web only (the default).** RepoRealm is a website: deploy it once ([docs/deploy.md](docs/deploy.md)), and people only open the link and sign in. Ghosts come from the repository's own GitHub Actions checks on the main branch, so nobody runs tests for RepoRealm. Kiro CLI is the one thing on a computer: **Portal → Me → Connect Kiro** makes a key and the config for `~/.kiro/settings/mcp.json`, and Kiro reaches the Server's `POST /mcp` (MCP over Streamable HTTP) directly. When Kiro reads a Crypt, your Familiar appears there and shows its progress; after 10 quiet minutes it goes home.

**The `rr` CLI is optional**, for developers who want more: Ghosts from local test runs, lint spike traps, live terminal streams, and a Familiar whose actions you approve in the world. In this repo, run it with `pnpm rr <command>`. In another repository, use `node <path-to-RepoRealm>/packages/cli/bin/rr.mjs <command>`. Add `--server <url>` to point it at another server (default: your saved login, `RR_SERVER_URL`, or http://localhost:8787).

| Command | What it does |
|---|---|
| `rr login` | Connects this machine to your Realm: shows a code to approve in the browser, then saves a Repo_Token |
| `rr logout` | Revokes this machine's token and forgets it |
| `rr test [files…] [--changed <file>] [--ci] [--quiet]` | Runs Vitest and reports the results. Failing tests rise as Ghosts; with `--ci` it reads the PR number and head SHA from GitHub Actions and feeds the Merge Lich |
| `rr lint [files…] [--linter eslint\|oxlint] [--quiet]` | Runs ESLint or oxlint and reports error counts as spike traps |
| `rr note "<text>" [--status working\|blocked\|done]` | Your Familiar says one short line in the world (80 characters, scrubbed); `--quiet` for agent hooks |
| `rr stream [--title <t>] -- <command…>` | Runs a command and shares its live, redacted output with your Room |
| `rr familiar [--agent <command>]` | Brings your Kiro agent into the world as a Familiar (runs `kiro-cli acp` here) |
| `rr familiar --headless …` | One target, one agent turn, then the target's tests (for CI) |

```bash
pnpm rr login                                     # approve the code in the browser
pnpm rr test                                      # failing tests rise as Ghosts in your repo's Crypt
pnpm rr lint                                      # lint errors become spike traps
pnpm rr note "Tests are green" --status done      # your Familiar says it in the world
pnpm rr stream -- pnpm build                      # everything after -- runs without a shell
pnpm rr stream --title "nightly build" -- pnpm test --run
pnpm rr stream -- sh -c "pnpm build && pnpm test" # a whole command line needs a shell
```

**About `rr stream`:** the command runs here as usual (colours kept, Ctrl+C goes to it, `rr` exits with its exit code). Before anything leaves your machine, tokens, API keys, private keys, `KEY=` / `TOKEN=` / `SECRET=` / `PASSWORD=` values, and credentials in URLs become `[redacted]`. Paths inside the repo become relative and other absolute paths become `…`. You need to be in the world in a browser first. The server relays at most 32 KB/s and 5 MB per stream, keeps only the last 64 KB in memory for late viewers, and stores nothing.

### Kiro hooks

Two shell-command hooks in `.kiro/hooks/` fire when Kiro saves a TypeScript file under `packages/*/src`, `test`, or `e2e`:

| Hook | Runs |
|---|---|
| `rr-test-on-save.json` | `pnpm -s rr test --changed "{{filePath}}" --quiet` |
| `rr-lint-on-save.json` | `pnpm -s rr lint "{{filePath}}" --quiet` |

They stay silent until you run `pnpm rr login`. After that, if Kiro breaks a test, a Ghost rises in that Room.

### Kiro Familiars

1. Install the [Kiro CLI](https://kiro.dev/cli/) and run `kiro-cli login`.
2. Run `pnpm rr login`, then, in your repository, `pnpm rr familiar`. Kiro appears as your Familiar in that repo's Crypt.
3. Press **F** in the Crypt (or **Summon Familiar** on a Ghost, Gremlin, or Merge Lich card). Without a card, Kiro takes the enemy nearest you (your own Room first), heads for its Room, and **you follow it automatically** ("Following Kiro"; any key, click, or drag stops that). If you fall behind, Kiro waits for you with a "This way!". There it gets a prompt built from the target and starts working: reading shows as studying scrolls, edits as attacks, shell commands as spells.
4. When Kiro needs permission, the Familiar raises its hand. Press **Y** or **N** in the world, or answer in the terminal. No answer in 2 minutes means no.

Custom agents: if Kiro offers the workspace's `ghost-hunter` or `lich-raider` agent (`.kiro/agents/`) as a session mode, as the CLI's V3 engine can, a summon onto a Ghost or a Merge Lich switches to it; otherwise the summon runs as usual. On the V2 engine, start one yourself: `pnpm rr familiar --agent "kiro-cli acp --agent ghost-hunter"`.

Only a summary (action kind, file path, a title of 80 characters or fewer, status) leaves your machine; your local path never does. To rehearse without Kiro, use the fake ACP agent:

```bash
pnpm rr familiar --agent "node node_modules/tsx/dist/cli.mjs packages/cli/src/acp/fake-agent.ts"
```

### MCP tools

`.kiro/settings/mcp.json` registers `node packages/mcp-server/bin/reporealm-mcp.mjs` for this workspace, with `get_dungeon_state` and `report_progress` auto-approved. Copy that entry to use it from another repo. It uses the token `rr login` saved, or `RR_TOKEN` and `RR_SERVER_URL`.

| Tool | What it does |
|---|---|
| `get_dungeon_state { repo? }` | Rooms, Ghosts, Gremlins, Merge Liches, spike traps, creatures, open Forest items, and the last 24 hours in counts, of a repo you can read |
| `dispatch_agent_to_room { room }` | Walks your Familiar to a Room of its Crypt |
| `report_progress { message, status? }` | A chat line and a speech bubble above the Familiar |
| `post_notice { guild, text }` | Pins a note (500 characters) to the notice board of one of your Guilds; 10 an hour |
| `apply_commit_damage { repo, commitSha }` | Claims a commit for you, so when a PR test run for that SHA damages the Lich, the XP goes to you |

None of the tools can hurt an enemy. Only a real test run does.

### The RepoRealm Power

`powers/reporealm/` is a Kiro Power: the MCP server, two skills (hunting Ghosts, fighting the Merge Lich), and the world's rules. In Kiro's **Powers** panel choose **Add Custom Power**, then **Import power from a folder** and pick `powers/reporealm` in your checkout, or **Import power from a repository URL**. Its MCP path is relative to this repository; in another repository, make the path in `mcp.json` absolute.

### Headless Familiar in CI

```bash
pnpm rr familiar --headless --pr 42 --allow 'pnpm (rr )?(test|vitest)( [^ ]+)*' --allow 'git (status|diff|log)'
```

A headless run picks one target (`--target lich|ghost|gremlin`, `--pr`, `--test <testId>`, `--issue <n>`; by default the Lich of `--pr`, else the first unclaimed Ghost), runs one agent turn with your Familiar visible in the Crypt, and stops after `--timeout-min` (default 20). A permission request is allowed only when its actual shell command matches an `--allow` pattern as a whole (`^(?:pattern)$`). A command containing `;`, `&&`, `||`, `|`, a backtick, `$(`, `>`, `<`, or a newline is never auto-allowed. Anything else waits for a Player in the world and is denied after 2 minutes. Then `rr` reruns the target's tests and exits 0 if they pass, 1 if they still fail, and 2 if it couldn't start.

`.github/workflows/familiar.yml` does this by hand-dispatch with a PR number, using the secrets `RR_SERVER_URL`, `RR_TOKEN`, and `KIRO_API_KEY` ([Kiro headless auth](https://kiro.dev/docs/cli/headless/)). It refuses PRs from forks, runs the CLI from the default branch with the PR checked out separately, uploads the agent's change as a `familiar.patch` artifact, and never commits or pushes. The agent runs the PR's code with those secrets, so only dispatch it for PRs you trust.

---

## ✅ Testing and the 16 correctness properties

```bash
sh scripts/dev-db.sh start
TEST_DATABASE_URL=postgresql://reporealm@localhost:5433/reporealm_test pnpm test   # every Vitest project
pnpm e2e          # Playwright: the offline demo in every Area at 22:00 and 12:00, plus the Almanac
pnpm typecheck
pnpm lint         # oxlint
pnpm build
```

The suite has **908 tests in 98 files**. Without `TEST_DATABASE_URL`, 100 of them (15 files) are skipped and the other 808 run. CI (`.github/workflows/ci.yml`) runs typecheck, lint, tests against a Postgres 18 service, build, and the Playwright smoke test on every push and PR. `.github/workflows/keepalive.yml` pings the deployed server so it doesn't fall asleep (off until the `SERVER_URL` repository variable is set).

The design (`.kiro/specs/repo-realm/design.md`) names 16 correctness properties. Each one is a fast-check property test with at least 100 random runs (300 for Properties 1, 2, and 9).

| # | Property | What it guarantees | Test |
|---|---|---|---|
| 1 | Ghosts mirror the latest run per test file | Any delivery order, with duplicates, gives the same Ghosts: the failing tests of each file's latest run, at most one per test | `shared/test/ghosts.property.test.ts` |
| 2 | Merge Lich HP is exact and never negative | HP equals the latest run's failing count, never below 0 or above max; a Lich is active only while its PR is open | `shared/test/layer3.property.test.ts` |
| 3 | Reducers are idempotent | Applying an event twice changes nothing the second time | `shared/test/layer3.property.test.ts` |
| 4 | Gremlins follow the latest issue state | One Gremlin per issue, present exactly when the newest known state is open | `shared/test/layer3.property.test.ts` |
| 5 | XP is awarded once, for finished work only | Repeats give identical ledgers; presence, movement, chat, and time never earn XP | `shared/test/layer3.property.test.ts` |
| 6 | Familiars and MCP can't change enemies | Mixing in any MCP calls, Familiar actions, decisions, and summons leaves enemy state as the enemy events alone would | `shared/test/familiar.property.test.ts` |
| 7 | Crypt layouts are deterministic and well-formed | Same tree, same Crypt; no overlapping Rooms; every Room reachable; every object on a floor tile | `shared/test/crypt.property.test.ts` |
| 8 | Clients converge to the server's view | After dropped deltas and reconnects, each client sees exactly what the server says it may see | `server/test/convergence.property.test.ts` |
| 9 | Access follows GitHub, exactly | `canEnter` matches the rule table; Alliances, knocks, and Foyers never grant Crypt access; Guests stay in the Demo Realm | `shared/test/access.property.test.ts` |
| 10 | The Forest offers only open, unclaimed, readable work | Every pool item is open, unclaimed, and readable, and every such item is in the pool | `shared/test/layer3.property.test.ts` |
| 11 | Daylight is consistent and monotonic | Sky weights sum to 1; lights only switch on as the sun sets and off as it rises | `shared/test/daylight.property.test.ts` |
| 12 | Every Area is navigable | Spawns are free and every door, Portal, Waystone, board, and seat can be reached | `shared/test/navigable.property.test.ts` |
| 13 | Terminal Stream redaction never leaks a secret | Secrets split across chunks anywhere are still removed; clean text passes through | `cli/test/redact.test.ts` |
| 14 | History Replay is the live generator at a past time | A replayed commit builds exactly the Crypt the live generator would, with enemies in the right Rooms | `shared/test/replay.property.test.ts` |
| 15 | War Rooms and their boards follow GitHub access | Only the two Guilds' members enter; the board lists only labelled issues the viewer can read | `shared/test/warroom.property.test.ts` |
| 16 | Loot is granted once per green commit | Any order or repeat of green pushes gives at most one buff and one chest per commit, to its author | `shared/test/loot.property.test.ts` |

(Test paths are under `packages/`.)

v2 (`.kiro/specs/realm-v2/design.md`) adds Properties 17–22, also fast-check tests (`packages/shared/test/*.property.test.ts`): the Realm Map, Join and Meet, creatures, the Town Crier, Keepers, and the two keys.

---

## 🤖 Built with Kiro

The first version was built spec-first in Kiro. `.kiro/specs/repo-realm/` holds 36 requirements, a design with the 16 properties above, and a task plan in six layers. `.kiro/steering/` gives every session the product, the stack, and 14 architecture rules, and the important rules have tests that enforce them. Kiro's own hooks report its test and lint runs into the world, and Kiro shows up in the world as a Familiar over ACP with the RepoRealm MCP tools. Version 2 (the Realm Map, Join Cards, Keepers, creatures, the Town Crier) was built with Claude Code from a spec in the same format, `.kiro/specs/realm-v2/`, including its property tests and the custom agents, Power, and hooks made for Kiro. Who built what, and what hasn't been seen in real Kiro yet, is in [docs/kiro.md](docs/kiro.md), and the Devpost draft is in [docs/devpost.md](docs/devpost.md).

---

## 🧭 Status

**Everything in this README is built and tested.** About 1,000 Vitest tests cover the simulation, the server, the client logic, the CLI, and the MCP server, including the 22 fast-check correctness properties; the database tests run against a Neon test branch.

**Checked live on a real GitHub organization**, with two people on separate laptops: GitHub sign-in, the company Portal (projects, teams, Raven invites), the organization's repositories with their issues and pull requests in the world, GitHub webhooks forwarded to the server, and Room voice between the two. The guest Demo Realm is live at [repo-realm.vercel.app](https://repo-realm.vercel.app).

**Ideas beyond this entry:** a shared Hall per project, turning a synced GitHub team into a RepoRealm one, and several GitHub organizations in one company ([proposal](docs/proposals/company-hierarchy.md)).

---

## 📜 Team, licenses, and credits

- **Team:** Dhrutinandan and Sidhartha.

- **Code:** MIT, see [LICENSE](LICENSE).
- **Art:** every tile, sprite, icon, and UI frame is generated by the Sprite Forge and covered by the MIT license. Sound effects are synthesized in code.
- **Music:** the 13 tracks in `assets/audio/music/` were generated by the RepoRealm team with Google Gemini (Lyria) for this project. They aren't covered by the MIT license. See [assets/LICENSES.md](assets/LICENSES.md).
- **Fonts:** Pixelify Sans (Stefie Justprince) and Silkscreen (Jason Kottke), both SIL Open Font License 1.1.
- **Kiro:** the Familiar is a code-drawn homage to the Kiro ghost. Kiro and the Kiro ghost mark are trademarks of their owner, used only to refer to Kiro in this hackathon entry, and aren't covered by the MIT license.

**Screenshots** in `docs/screenshots/` and `docs/blog/img/` come from the guest Demo Realm, taken with a headless Chromium browser (`scripts/screenshots.mjs` retakes the ones in `docs/screenshots/`). With `pnpm dev` (and `pnpm dev:server`) running, `node scripts/screenshots.mjs` retakes them all and `--only <name>` saves just one.
