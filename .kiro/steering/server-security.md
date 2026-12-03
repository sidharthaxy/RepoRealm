---
inclusion: fileMatch
fileMatchPattern: "packages/server/**"
---

# Server security rules

- Parse every body, query, socket payload, and MCP input with a Zod schema before using it. Invalid input changes nothing.
- Check who may do it first, with `shared/src/access.ts`, and check membership before loading a Realm (`hostForMember`).
- Never trust the client for identity, time, XP, or which repository it can read.
- GitHub read access is always needed for a Crypt. Projects, roles, invites, and Guilds only narrow access.
- Don't tell someone that a thing they can't see exists: answer the same as for one that doesn't.
- Store only hashes of tokens and invite codes. Never log tokens, codes, cookies, webhook bodies, or `.env` values.
- Changes go through the Realm's Event_Queue: one transaction, then the world command. The game loop does no I/O.
- Rate-limit anything a script could repeat, and cap lists and text lengths.
- GitHub is read-only. Webhooks are checked by HMAC and de-duplicated by delivery id.
