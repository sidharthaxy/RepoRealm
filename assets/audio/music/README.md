# Music

The Client looks for these MP3 files here and serves them at `/audio/music/` (the Vite plugin in `packages/client/vite.config.ts` lists what exists in `/audio/music/index.json` and copies the files into the build). A missing file means silence for that track.

List every file with its source in `assets/LICENSES.md`.

## Loops

| File | Plays |
|---|---|
| `title.mp3` | Sign-in and Realm picker screens |
| `tavern.mp3` | The Haunted Tavern |
| `guild-hall.mp3` | A Guild Hall, and other Guilds' Foyers |
| `crypt.mp3` | A Crypt with no Merge Lich |
| `forest.mp3` | The Haunted Forest |
| `war-room.mp3` | A War Room shared by allied Guilds |
| `lich-fight.mp3` | A Crypt while a Merge Lich is active |
| `blood-moon.mp3` | The Haunted Forest during a Blood Moon Hunt |
| `history.mp3` | While the History Replay slider is open |

Loops crossfade over 1.5 seconds.

## Stingers

| File | Plays |
|---|---|
| `stinger-vault-open.mp3` | The Vault opens (after the Lich-defeated stinger) |
| `stinger-banish.mp3` | A Ghost is banished |
| `stinger-lich-defeated.mp3` | A Merge Lich is defeated |
| `stinger-level-up.mp3` | The Player gains a level |

Stingers lower the loop by 60 % while they play. Only the first 4 seconds are used.
