# RepoRealm

RepoRealm shows a GitHub organization as a shared haunted world. This Power gives Kiro its five MCP tools and the know-how
to use them.

| Tool | Use it to |
|---|---|
| `get_dungeon_state` | See failing tests, lint errors, issues, the Merge Lich, creatures, and the last 24 hours in counts |
| `dispatch_agent_to_room` | Show teammates which folder you are working in |
| `report_progress` | Put one short line above your Familiar |
| `post_notice` | Pin a note to one of your developer's Guilds (10 an hour) |
| `apply_commit_damage` | Claim a commit you made, so its XP goes to your developer |

Connect once from the browser: RepoRealm → Portal → Me → **Connect Kiro** makes a key and the exact config. Or set
`RR_SERVER_URL` (the RepoRealm server, no trailing slash) and `RR_TOKEN` (that key) for this Power. Nothing else is
installed. Call `get_dungeon_state` with the repository (`owner/name`) first: that brings your Familiar into its Crypt.
No tool can change an enemy: only the repository's own checks do.
