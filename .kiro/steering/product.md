---
inclusion: always
---

# Product: RepoRealm

## One line

**RepoRealm: remote work that feels like a shared world, built from your own code.**

## The story

Remote engineering teams have tools for work but have lost the space around it. Code lives in GitHub, tasks in Jira, talk in Slack, meetings in Zoom, and nothing shows who is around, what anyone is fighting, or where help is needed. The chance encounters that build trust in an office have no remote equivalent, and AI coding agents work invisibly in sidebars.

RepoRealm keeps the structure companies already use (GitHub organizations, teams, repository permissions) and adds what is missing: **presence, place, and play**. It does not replace Slack, Jira, or GitHub; it sits on top of them and links to them.

## The world

- A company's GitHub organization is a **Realm**. Each GitHub team is a **Guild** with a **Guild Hall**; the team's maintainers are **Guildmasters**.
- Each repository a team can access is a **Crypt** behind a Portal in the Guild Hall. Each folder is a **Room** (and a chat channel). Big files are Pillars; files untouched for 90 days are Gravestones.
- **Failing tests are Ghosts. Issues are Gremlins. A failing pull request summons the Merge Lich**, which seals the main-branch Vault until the team fixes its tests. **Lint errors are spike traps.** Rooms with problems are dark and foggy; clean Rooms have their torches lit.
- **The Haunted Tavern** is the company's common room. Everyone walks in through **one door**, so everyone arrives the same way. Encounters, Adventurer Cards, Tables with topic signs, invites, high-fives.
- There is **no continuous map**. You walk around your own Hall and Crypts and walk to the Tavern; to visit another Guild you **teleport by Waystone** to their Foyer, chosen from a searchable **Waystone Directory** (a fast-travel menu). Teams can be added or removed without changing the world.
- **The Haunted Forest** outside each Hall holds small bugs the team has opened up to anyone (`help wanted`, `good first issue`, unclaimed Ghosts). Wander and encounter them, or **Roll the Dice** on the Bounty Board. Guildmasters can call a **Blood Moon Hunt** (a bug bash).
- **Familiars** are AI coding agents (Kiro), drawn as the Kiro ghost: round and white with black oval eyes and a Kiro-purple glow. Enemy Ghosts are cyan, tattered, and angry, so the two never look alike. Their real actions, read over the Agent Client Protocol, become animations: studying scrolls, casting test spells, attacking code. When the agent needs permission, the Familiar raises its hand and you approve or deny in the world.

## Vocabulary

| Real world | In RepoRealm |
|---|---|
| Company (GitHub org) | Realm |
| Team / team maintainer | Guild / Guildmaster |
| Team home | Guild Hall (Foyer for visitors) |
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

## Principles

1. **Two keys, and GitHub's is never skipped.** If you can't see a repository on GitHub, you can't enter its Crypt. Alliances never grant access. Projects and roles made in RepoRealm organize people and can only narrow access, never widen it.
2. **Fun, not surveillance.** XP only for finished work (tests fixed, issues closed, PRs merged), never for time online or activity. Encounters and location sharing are opt-in. Guildmasters see team progress, never individual activity logs. No location history is stored.
3. **Real state only.** Every enemy comes from real repository state; Familiars and MCP calls can never change enemies directly.
4. **Read-only on GitHub.** RepoRealm never writes to GitHub.
5. **Link, don't rebuild.** Threaded chat, video, issue tracking, and code review stay in the tools teams already use.

## Hackathon

Kiroween 2026, category **Frankenstein**: GitHub + an isometric pixel-art diorama world (PixiJS) + WebRTC voice + ACP-driven AI agents, stitched into one product. Deadline: 4 Dec 2026, 2:00 PM PT (5 Dec, 3:30 AM IST). Judges need a working URL with a **guest mode** (Demo Realm "Hollowmere Inc.") and a video under 3 minutes.

The demo moments, in order: save a broken test → a Ghost rises and the Room darkens → claim and fix → torches light up → a PR summons the Merge Lich → the party fights it and the Vault opens → summon a Familiar and approve its action in the world → walk through the Tavern door, meet someone, swap Adventurer Cards, high-five → Roll the Dice in the Haunted Forest.
