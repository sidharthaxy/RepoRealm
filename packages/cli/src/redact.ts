import { realpathSync } from "node:fs";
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

/* ---------------- `rr stream` output (Requirement 32.2) ---------------- */

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const BEGIN_KEYS = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/g;
const END_KEY = /-----END [A-Z0-9 ]*PRIVATE KEY-----/;
const LINE_END = /\r\n|\r|\n/;
/** A line this long without an end is sent anyway (minified output, a stuck progress bar). */
const LINE_MAX = 16 * 1024;
/** A private-key block that never ends stops hiding output after this many lines. */
const KEY_LINES_MAX = 2000;
/**
 * Words that may start a secret whose value comes later on the line (an assignment, a flag,
 * an Authorization header, a key block): an unfinished line is never sent past one of them.
 */
const SECRET_WORD = /[A-Za-z0-9_.-]*(?:key|token|secret|passw(?:or)?d|pwd|credential|bearer|basic|-----begin)/gi;
/** Absolute paths that start a token, also right after an ANSI colour code. */
// eslint-disable-next-line no-control-regex
const ABS_PATH = /(^|[\s'"`=(,[]|\u001b\[[0-9;]*m)(?:file:\/\/)?(?:\/[^\s/:'"`()\u001b]+){2,}\/?/g;

/**
 * Redacts a command's output as it streams: secrets (as `redactSecrets`, plus private-key blocks
 * that span lines) and absolute paths (inside the repository they become relative, outside
 * "…"). ANSI colour codes are kept. Output is line-buffered: whole lines are redacted as a
 * whole, so a secret split across chunks is still recognised. The 100 ms flush (`flushPartial`)
 * sends an unfinished line only up to its last whitespace and never past a word that may start
 * a secret, so what goes out early never changes when the rest of the line arrives.
 */
export class StreamRedactor {
  private line = "";
  /** Redacted text of `line` already given out. */
  private sent = "";
  private inKey = false;
  private keyLines = 0;
  private roots: string[];

  constructor(root: string) {
    let real = root;
    try {
      real = realpathSync(root);
    } catch {
      // the root may not exist (tests)
    }
    this.roots = [root, real].filter((r, i, a) => r && r !== "/" && a.indexOf(r) === i).sort((a, b) => b.length - a.length);
  }

  /** Raw output in; redacted text that can be sent now (whole lines) out. */
  push(text: string): string {
    let out = "";
    let rest = this.line + text;
    for (let m = LINE_END.exec(rest); m; m = LINE_END.exec(rest)) {
      const end = m.index + m[0].length;
      // A "\r" at the very end may be the first half of "\r\n": wait for the next chunk.
      if (m[0] === "\r" && end === rest.length) break;
      out += this.finish(rest.slice(0, end));
      rest = rest.slice(end);
    }
    this.line = rest;
    if (this.line.length > LINE_MAX) out += this.finish(this.line);
    return out;
  }

  /** The timed flush: the part of the unfinished line that is safe to send already. */
  flushPartial(): string {
    if (!this.line || this.inKey) return "";
    const r = this.redactLine(this.line);
    let limit = r.length;
    for (const m of r.matchAll(SECRET_WORD)) limit = Math.min(limit, m.index);
    let cut = -1;
    for (let k = limit - 1; k >= 0; k--)
      if (/\s/.test(r[k]!)) {
        cut = k + 1;
        break;
      }
    if (cut <= this.sent.length) return "";
    const candidate = r.slice(0, cut);
    if (!candidate.startsWith(this.sent)) return "";
    const out = candidate.slice(this.sent.length);
    this.sent = candidate;
    return out;
  }

  /** The command exited: whatever is left. */
  end(): string {
    // A "\r" held back at the end of a chunk is a line end after all.
    const out = this.line ? this.finish(this.line) : "";
    this.inKey = false;
    return out;
  }

  /** Redact one whole line (with its line end) and give out what hasn't been sent of it. */
  private finish(full: string): string {
    const r = this.redactWhole(full);
    const sent = this.sent;
    this.line = "";
    this.sent = "";
    if (r.startsWith(sent)) return r.slice(sent.length);
    // What was sent early can't be taken back; continue from where the two agree (both are redacted).
    let k = 0;
    while (k < sent.length && k < r.length && sent[k] === r[k]) k++;
    return r.slice(k);
  }

  private redactWhole(full: string): string {
    if (this.inKey) {
      this.keyLines++;
      const e = END_KEY.exec(full);
      if (e) {
        this.inKey = false;
        // The rest of the END line (its line end, or another block starting).
        return this.redactWhole(full.slice(e.index + e[0].length));
      }
      if (this.keyLines > KEY_LINES_MAX) this.inKey = false;
      return "";
    }
    // The last block that starts on this line and doesn't end on it.
    const b = [...full.matchAll(BEGIN_KEYS)].at(-1);
    if (b && !END_KEY.test(full.slice(b.index))) {
      // "[redacted]" stands for the whole block; the END line brings the line end.
      this.inKey = true;
      this.keyLines = 0;
      return this.redactLine(full.slice(0, b.index)) + REDACTED;
    }
    return this.redactLine(full);
  }

  /** Secrets, then the repository root, then other absolute paths. */
  redactLine(line: string): string {
    let s = redactSecrets(line);
    for (const r of this.roots) {
      const re = escapeRe(r);
      // Only where the root starts a path (not `/mnt/work/app/…` for the root `/work/app`).
      const start = "(?<=^|[^\\w./-]|\\u001b\\[[0-9;]*m)(?:file://)?";
      s = s.replace(new RegExp(`${start}${re}/`, "g"), "").replace(new RegExp(`${start}${re}(?![\\w.-])`, "g"), ".");
    }
    return s.replace(ABS_PATH, "$1…");
  }
}

/** Redact a whole stream given as chunks (tests, and anything that isn't live). */
export function redactStream(chunks: string[], root: string): string {
  const r = new StreamRedactor(root);
  return chunks.map((c) => r.push(c)).join("") + r.end();
}
