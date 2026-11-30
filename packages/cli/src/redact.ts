import { homedir } from "node:os";

/**
 * What leaves this machine in a failure message: the assertion itself, never stack frames
 * or absolute paths (they reveal usernames and folder layouts). Paths inside the repository
 * become repository-relative; any other absolute path becomes "…".
 */
export function redactMessage(message: string, root: string, home = homedir()): string {
  // eslint-disable-next-line no-control-regex
  let s = message.replace(/\u001b\[[0-9;]*m/g, "");
  // Keep the text before the first stack frame.
  const frame = s.search(/\n\s+at\s/);
  if (frame >= 0) s = s.slice(0, frame);
  const rootSlash = root.endsWith("/") ? root : `${root}/`;
  s = s.split(`file://${rootSlash}`).join("").split(rootSlash).join("");
  if (home && home !== "/") s = s.split(home).join("~");
  // Only absolute paths: a path that starts a token (not the middle of `src/lib/brew.ts`).
  s = s.replace(/(^|[\s'"`=(,~])(?:file:\/\/)?(?:\/[^\s/:'"`()]+){2,}/g, "$1…");
  return s.trim().slice(0, 2000) || "Test failed";
}

export const REDACTED = "[redacted]";

/**
 * Secret shapes that must never leave this machine in a Familiar title, speech, or (later)
 * `rr stream` output. Order matters: whole blocks and assignments first, then bare tokens.
 */
const SECRET_PATTERNS: [RegExp, string][] = [
  // PEM private keys, terminated or cut off.
  [/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$)/g, REDACTED],
  // Credentials in URLs: scheme://user:pass@host → scheme://[redacted]@host.
  [/\b([a-z][a-z0-9+.-]*:\/\/)[^\s/?#'"`]+@/gi, `$1${REDACTED}@`],
  // NAME=value / NAME: value / "name": "value" where the name says it's a secret (API_KEY, GITHUB_TOKEN, --password=…).
  [/\b([A-Za-z0-9_.-]*(?:KEY|TOKEN|SECRET|PASSWORD|PASSWD|PWD|CREDENTIALS?)[A-Za-z0-9_]*["']?\s*[=:]\s*)("[^"\n]*"|'[^'\n]*'|[^\s'"`]+)/gi, `$1${REDACTED}`],
  // The same as a command-line flag with a separate value: --token abc, -password abc.
  [/((?<![\w-])--?[A-Za-z0-9_-]*(?:key|token|secret|password|passwd)[A-Za-z0-9_-]*\s+)("[^"\n]*"|'[^'\n]*'|[^\s'"`-][^\s'"`]*)/gi, `$1${REDACTED}`],
  // Authorization headers.
  [/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/g, `$1 ${REDACTED}`],
  // JSON Web Tokens.
  [/eyJ[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]*/g, REDACTED],
  // GitHub tokens: classic (ghp_, gho_, ghu_, ghs_, ghr_) and fine-grained.
  [/github_pat_[A-Za-z0-9_]{8,}/g, REDACTED],
  [/gh[pousr]_[A-Za-z0-9]{8,}/g, REDACTED],
  // OpenAI / Anthropic style keys (sk-…, sk-proj-…, sk-ant-…), not the middle of a word like "task-…".
  [/(?<![A-Za-z0-9])sk-[A-Za-z0-9_-]{12,}/g, REDACTED],
  // Slack tokens.
  [/xox[abposr]-[A-Za-z0-9-]{8,}/g, REDACTED],
  // AWS access key ids.
  [/(?:AKIA|ASIA)[0-9A-Z]{16}/g, REDACTED],
];

/**
 * Replace anything shaped like a secret (API keys, GitHub/Slack/AWS tokens, JWTs, private-key
 * blocks, `KEY=…`/`TOKEN=…`/`SECRET=…`/`PASSWORD=…` assignments, credentials in URLs) with
 * "[redacted]". Run it on the whole text before clipping, so a cut can't leave half a secret.
 */
export function redactSecrets(text: string): string {
  let s = text;
  for (const [re, to] of SECRET_PATTERNS) s = s.replace(re, to);
  return s;
}
