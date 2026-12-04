import type { Entity } from "../world/model.ts";

/**
 * Creatures that stand for something on GitHub open it when clicked, in a new tab: a Gremlin its
 * issue, the Merge Lich its pull request, a Horseman or Mummy its pull request, the Banshee the
 * repository's Actions (the failing checks on main). Only real github.com addresses are opened.
 */

const GITHUB = "https://github.com/";
const FULL_NAME = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

const safe = (url: string | undefined): string | null => (url && url.startsWith(GITHUB) && !/[\s"'<>]/.test(url) ? url : null);
const repoUrl = (repo: string, rest: string): string | null => (FULL_NAME.test(repo) ? `${GITHUB}${repo}/${rest}` : null);

export type CreatureLink = { kind: "url"; url: string } | { kind: "list" } | null;

/** What clicking this entity opens; null when it stands for nothing on GitHub. */
export function creatureLink(e: Entity): CreatureLink {
  let url: string | null = null;
  switch (e.kind) {
    case "gremlin":
      url = safe(e.url) ?? repoUrl(e.repo, `issues/${e.number}`);
      break;
    case "lich":
      url = safe(e.url) ?? repoUrl(e.repo, `pull/${e.pr}`);
      break;
    case "horseman":
    case "mummy":
      if (e.pulls.length > 1) return { kind: "list" };
      url = safe(e.pulls[0]?.url) ?? (e.pulls[0] ? repoUrl(e.pulls[0].repo, `pull/${e.pulls[0].pr}`) : null);
      break;
    case "banshee":
      url = repoUrl(e.repo, "actions");
      break;
    default:
      return null;
  }
  return url ? { kind: "url", url } : null;
}

/** Open a link in a new tab, with no way back to this page. */
export function openInNewTab(url: string): void {
  window.open(url, "_blank", "noopener,noreferrer");
}
