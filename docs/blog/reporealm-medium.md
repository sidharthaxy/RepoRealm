# We turned our GitHub org into a haunted pixel-art village (and our bugs into monsters)

### The story of RepoRealm: a game-shaped home for remote teams, built for Kiroween 2026

*By Dhrutinandan and Sidhartha*

![The RepoRealm title screen: a skeleton Lich, five adventurers, a ghost, and the RepoRealm crest](img/01-title.png)
*Every sprite you see in this post was drawn by code. No image files, no asset packs, just a lot of rectangles with opinions.*

---

## It started with a very boring problem

Remote work is great until you realise you haven't *bumped into* a teammate in three weeks.

In an office you overhear "ugh, the checkout tests are red again" and wander over to help. On Slack you get 47 unread messages and a CI bot screaming into the void. Nobody reads the CI bot. The CI bot has feelings too.

We kept asking ourselves one question:

> What if your codebase was a *place*? Somewhere you could walk around, see what's broken, and run into the people fixing it?

Not another dashboard. Dashboards are where charts go to be ignored. We wanted something you'd actually *want* to open in the morning.

So we built a game. Sort of.

## Meet RepoRealm

RepoRealm connects to your GitHub organization (read-only, it never writes a single byte back) and turns it into a shared, cosy, slightly haunted pixel-art world:

- Your **organization** becomes a Realm.
- Your **teams** become Guilds, each with its own **Guild Hall**.
- Every **repository** becomes a **Crypt**, with a room for each folder.
- Your **open work** becomes… monsters. 👻

![The Frontend Guild Hall at night: a purple rug, a glowing Waystone, portals on the back wall, and a ghost following the player](img/02-guild-hall.png)
*A Guild Hall. Each glowing portal on the back wall leads into one of your repositories.*

## Your bugs are now monsters (and that's a feature)

This is the part that made us giggle for a full afternoon. Every creature in RepoRealm comes from **real repository state**. We never spawn a monster for fun; if it's there, something in GitHub put it there.

| On GitHub | In RepoRealm |
|---|---|
| A failing test | A **Ghost** haunts the room where that code lives, and the room goes dark |
| An open issue | A **Gremlin** sneaks around the Crypt |
| A pull request with failing tests | The **Merge Lich** seals the Vault. Its HP is the number of failing tests |
| A PR nobody has reviewed yet | The **Headless Horseman** rides through the Hall |
| A Dependabot or Renovate PR | A **Mummy**, wrapped in version bumps |
| A red main branch | The **Banshee** wails until the checks pass |

![A Crypt at night: a Ghost has risen in src/lib, a Gremlin for issue #40 stands nearby, and a banner says "A Ghost rose in src/lib"](img/03-ghost.png)
*A test failed, so a Ghost rose in `src/lib`. The torches go out until somebody fixes it.*

Fixing things is the game. Claim a Ghost, push a fix, and it gets **banished** with a little puff and some XP. Make a PR's tests pass one by one and watch the Merge Lich lose HP until it falls.

![The Crypt lobby: the Headless Horseman for PR #44, the Merge Lich guarding the Vault, and a Mummy for a dependency update](img/04-lich-horseman-mummy.png)
*Left to right: the Headless Horseman ("PR #44 waits for review"), the Merge Lich sealing the Vault, and a Mummy for a dependency update. Click any of them and the real PR opens on GitHub.*

The monsters wander around their rooms and stop for a breather now and then, so the world feels alive instead of like a museum of your tech debt. (There's a **Spookiness** setting if your team prefers its monsters calm and still.)

## Kiro lives here too

We built RepoRealm for **Kiroween**, and it felt wrong to leave the AI outside. When you connect **Kiro** (one key from the in-game Portal, nothing to install besides Kiro itself), it shows up in the world as your **Familiar**: a little companion that walks to the room it's working in and narrates what it's doing in the chat.

![Kiro's Familiar in src/components next to a claimed Ghost; the chat shows "Kiro: Summoned to src/components" and its plan](img/05-kiro-familiar.png)
*Kiro's Familiar has claimed a Ghost in `src/components` and is reading the test file. Its plan streams into the room's chat.*

Kiro reads the dungeon over **MCP**, so it can see which Ghosts haunt which files. One rule we never broke: **no tool can change a monster.** Only real test runs and real GitHub events can. Kiro can't cheat its way to a clean Crypt, and neither can you.

## The Haunted Forest: a bounty board for small bugs

Some work isn't urgent, just *available*. Label an issue `good first issue` or `help wanted` and it becomes a creature in your Guild's **Haunted Forest**. Add `size:S`, `size:M` or `size:L`, and the creature grows to match.

![The Haunted Forest's Bounty Board: cards for Ghosts and issues like "#21 Fog too thick on mobile", with size filters and a "Roll the Dice" button](img/06-forest-bounty-board.png)
*The Bounty Board lists every open bug your Guild has put up for grabs. Can't decide? Roll the Dice.*

New teammates love this. It's a gentle, game-shaped way of saying "here's something you can pick up today".

## The Haunted Tavern (a.k.a. the watercooler we lost)

This was the real reason we started. The **Haunted Tavern** is where everyone meets: tables with topics, a bar, a feast table, and **chance encounters**. Walk past someone and you might get a little card: *Wave*, *Swap cards*, or *High-five*.

![The Haunted Tavern: a bar with bottle shelves, a feast table, small tables with topic signs, and a witch by the door](img/07-tavern.png)
*The Tavern. The door on the left takes you home to your Guild Hall.*

Want to pull people together? Call a **Meet** at a table, a Crypt room, or a War Room. Invitations arrive as **Join Cards**, and nobody gets teleported anywhere until they say yes. Consent is the whole design.

![Inside the Tavern: a Meet invitation from Mira Vex with Accept and Not now buttons, and a chance encounter card offering Wave, Swap cards, High-five, or Later](img/08-meet-card.png)
*A Meet invite at the top, a chance encounter at the bottom. Both are one key press away.*

And because talking beats typing: **proximity voice**. Turn on Room voice and you hear the people standing near you, like a real room. Want privacy? Walk up to a teammate and start a **private call**. Others see a little lock and hear nothing.

## Find anything with the Realm Map

Press **Tab** and the whole organization folds out: every Crypt, Hall, Foyer, and War Room, with live monster counts and each repo's **Keeper** (the person to ask, read from CODEOWNERS).

![The Realm Map: tiles for hollowmere-api and hollowmere-web with Keepers, the Haunted Tavern, the Frontend Guild Hall, the Haunted Forest marked "You are here", and a locked Platform Foyer](img/09-realm-map.png)
*The Realm Map. Click a place to travel there. Locked places tell you why they're locked.*

## Things we cared about (a lot)

- **No surveillance.** RepoRealm never tracks who's online when, and there are no productivity scores. The **Town Crier** reads out what happened in the last 24 hours as counts ("3 Ghosts banished"), never names.
- **Read-only GitHub.** The GitHub App only asks for read permissions. RepoRealm reflects your repos; it never changes them.
- **Calm by default.** Spookiness has a Low setting, the effects have caps, and nothing flashes at you.
- **Self-hosted.** Companies run RepoRealm on their own infrastructure and bend it to fit their teams: sign in with GitHub or Google, set up projects and teams, choose who gets in.

## How we built it (the Frankenstein part)

Kiroween's *Frankenstein* category is about stitching mismatched parts into one creature, and RepoRealm is exactly that:

- **A game engine:** PixiJS 8 with an isometric renderer, day and night lighting, and a "Sprite Forge" that draws every character, monster, and torch in code.
- **A web app:** React 19, TypeScript, Vite, and Zustand.
- **A multiplayer server:** Express 5 and Socket.io running the world simulation, with Prisma on Neon Postgres.
- **GitHub plumbing:** a GitHub App plus webhooks that turn pushes, issues, PRs, and CI results into monsters within seconds.
- **Voice:** WebRTC proximity voice and private calls.
- **An AI companion:** Kiro connected over MCP.

We built version 1 spec-first in **Kiro** (requirements, design, and tasks in `.kiro/specs`, plus steering files that every session follows). Version 2 (the Realm Map, Join Cards, Keepers, the creatures, and voice) was built with **Claude Code** from a spec in the same format. Every important rule has a test, and many are **property-based tests** with fast-check, like "the Merge Lich's HP is never negative" checked against hundreds of random event orders. We ended with 900+ tests.

## What we learned

1. **Games are great interfaces for boring data.** A red CI badge is easy to ignore. A wailing Banshee in your hallway is not.
2. **Presence beats notifications.** Seeing a teammate's character standing in the room you're about to fix is weirdly motivating.
3. **Consent makes social features feel safe.** Every "come join me" is a card you can decline, and that tiny choice changed how the whole thing felt.

## Try it

👉 **Play the guest demo (no sign-up):** https://repo-realm.vercel.app — click **Enter as Guest** and wander around Hollowmere Inc., a made-up company with very real problems.

💻 **Source code:** https://github.com/sidharthaxy/RepoRealm

If you run a remote team and this made you smile even a little, give it a spin. We'd love to hear which monster haunts *your* repo the most. (Ours is the Headless Horseman. Please review our PRs.)

---

*Built with way too many pumpkins by **Dhrutinandan** and **Sidhartha** for Kiroween 2026. 🎃*
