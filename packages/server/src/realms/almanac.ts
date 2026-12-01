import { canEnter, hashString, shortTest, type AccessFacts, type CalendarItem, type GhostState, type GremlinState } from "@reporealm/shared";

/**
 * The Almanac's read-only items (Requirement 36.4), derived from a Realm's state at request time.
 * Pure: the host passes its state, the viewer's access facts, and wall-clock hunt ends.
 */

export interface AlmanacState {
  /** Each repository's Ghosts and issues, by repository name (the Crypt id). */
  repos: { name: string; ghosts: GhostState; issues: GremlinState }[];
  /** Running Blood_Moon_Hunts with their Guild's name and their end (epoch ms). */
  hunts: { guildId: string; guildName: string; endsAt: number }[];
}

export interface AlmanacViewer {
  playerId: string;
  /** Their GitHub login: issues are assigned by login. */
  login: string;
  /** Their Guilds and the repositories GitHub lets them read. */
  facts: AccessFacts;
}

/**
 * One Player's items due in [from, to), soonest first: their Ghost and Gremlin Claims (each
 * expires `claimTimeoutMs` after its last activity), milestone due dates of open issues assigned
 * to them, and the end of their Guilds' running Blood_Moon_Hunts. Only repositories they can
 * read count (access.ts).
 */
export function almanacItems(state: AlmanacState, viewer: AlmanacViewer, range: { from: number; to: number }, claimTimeoutMs: number): CalendarItem[] {
  const items: CalendarItem[] = [];
  const login = viewer.login.toLowerCase();
  for (const r of state.repos) {
    if (!canEnter(viewer.facts, { kind: "crypt", id: r.name })) continue;
    for (const g of Object.values(r.ghosts.ghosts)) {
      if (g.claimantId !== viewer.playerId) continue;
      // Test ids can be long; the item id stays short (a Google event id is built from it).
      items.push({ id: `claim:ghost:${r.name}:${hashString(g.testId).toString(36)}`, source: "claim", title: `Claim expires: ${shortTest(g.testId) || g.testId}`.slice(0, 200), at: (g.claimedAt ?? 0) + claimTimeoutMs, repo: r.name, detail: g.testFile });
    }
    for (const i of Object.values(r.issues.issues)) {
      if (i.state !== "open") continue;
      if (i.claimantId === viewer.playerId) items.push({ id: `claim:gremlin:${r.name}#${i.number}`, source: "claim", title: `Claim expires: #${i.number} ${i.title}`.slice(0, 200), at: (i.claimedAt ?? 0) + claimTimeoutMs, repo: r.name, url: i.url });
      const due = i.milestone?.dueOn;
      if (typeof due === "number" && (i.assignees ?? []).some((a) => a.toLowerCase() === login))
        items.push({ id: `milestone:${r.name}#${i.number}`, source: "milestone", title: `${i.milestone!.title} due: #${i.number} ${i.title}`.slice(0, 200), at: due, repo: r.name, url: i.url });
    }
  }
  // A Guild's hunt is in its Haunted Forest, which only its members enter.
  for (const h of state.hunts) if (canEnter(viewer.facts, { kind: "forest", id: h.guildId })) items.push({ id: `hunt:${h.guildId}`, source: "hunt", title: "Blood Moon Hunt ends", at: h.endsAt, detail: h.guildName });
  return items.filter((x) => x.at >= range.from && x.at < range.to).sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}
