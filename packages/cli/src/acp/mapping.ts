import { realpathSync } from "node:fs";
import type { BridgeAction } from "@reporealm/shared";
import { toRepoPath } from "../git.ts";

/**
 * ACP session updates → Familiar actions (Requirement 15.3, the design's mapping table).
 * Pure apart from the clock passed in. Only the action kind, a repository-relative path, a
 * title of at most 80 characters, and the status ever leave the machine (rule 9): no file
 * contents, no tool output, no raw input.
 */

/** The parts of an ACP `session/update` this module reads. */
export interface AcpUpdate {
  sessionUpdate: string;
  content?: { type: string; text?: string };
  toolCallId?: string;
  title?: string | null;
  kind?: string | null;
  status?: string | null;
  locations?: { path: string }[] | null;
  entries?: { content: string; status?: string }[];
  /** Read only to tell a shell command from other tools when `kind` is missing; never sent. */
  rawInput?: unknown;
}

interface ToolState {
  kind: BridgeAction["kind"];
  path?: string;
  title: string;
}

export const TITLE_MAX = 80;
export const SPEAK_EVERY_MS = 2000;

export function clip(s: string, n = TITLE_MAX): string {
  const one = s.replace(/\s+/g, " ").trim();
  return one.length <= n ? one : `${one.slice(0, n - 1)}…`;
}

/** The last `n` characters of the agent's text, at a word boundary when possible. */
export function tail(s: string, n = TITLE_MAX): string {
  const one = s.replace(/\s+/g, " ").trim();
  if (one.length <= n) return one;
  const cut = one.slice(-n + 1);
  const sp = cut.indexOf(" ");
  return `…${sp > 0 && sp < 20 ? cut.slice(sp + 1) : cut}`;
}

function toolKind(kind: string | null | undefined): BridgeAction["kind"] | null {
  switch (kind) {
    case "read":
    case "search":
      return "study";
    case "edit":
    case "delete":
    case "move":
      return "attack";
    case "execute":
      return "cast";
    case "think":
    case "fetch":
    case "other":
      return "channel";
    default:
      return null;
  }
}

/**
 * Agents that leave out the ACP `kind` (Kiro titles its tools "Run Command", "Replace in File",
 * …, and a shell call carries `rawInput.command`): infer it from the title and input shape.
 */
export function inferKind(u: Pick<AcpUpdate, "kind" | "title" | "rawInput">): BridgeAction["kind"] {
  const k = toolKind(u.kind);
  if (k && u.kind !== "other") return k;
  const input = u.rawInput && typeof u.rawInput === "object" ? (u.rawInput as Record<string, unknown>) : {};
  const t = (u.title ?? "").toLowerCase();
  if (typeof input.command === "string" || /\b(run|execute|shell|bash|command|terminal)\b/.test(t)) return "cast";
  if (/\b(replace|write|edit|create|delete|remove|move|rename|patch|apply|append|insert)\b/.test(t)) return "attack";
  if (/\b(read|view|open|search|find|grep|glob|list|look)\b/.test(t)) return "study";
  return k ?? "channel";
}

/**
 * Text that may go to the Server as a title: one line, no absolute paths (the repository root
 * becomes relative, anything else "…"), no leading `cd <dir> &&`, clipped to 80 characters.
 */
export function scrub(text: string, root: string, n = TITLE_MAX): string {
  let s = (text.split("\n")[0] ?? "").trim();
  const roots = [root, realRoot(root)].filter((r, i, a) => r && a.indexOf(r) === i).sort((a, b) => b.length - a.length);
  for (const r of roots) s = s.split(`${r}/`).join("").split(r).join(".");
  s = s.replace(/^cd\s+\S+\s*(&&|;)\s*/, "");
  // Only absolute paths: a path that starts a token (not the middle of `src/lib/brew.ts`).
  s = s.replace(/(^|[\s'"`=(,])(?:file:\/\/)?(?:\/[^\s/:'"`()]+){2,}\/?/g, "$1…");
  return clip(s, n);
}

function realRoot(root: string): string {
  try {
    return realpathSync(root);
  } catch {
    return root;
  }
}

/** A tool title says what the tool does, but may embed a command line or file contents; keep its first line, scrubbed. */
function safeTitle(title: string | null | undefined, kind: BridgeAction["kind"], path: string | undefined, root: string): string {
  const first = scrub(title ?? "", root);
  if (first) return first;
  const verb = kind === "study" ? "Reading" : kind === "attack" ? "Editing" : kind === "cast" ? "Running a command" : "Working";
  return clip(path ? `${verb} ${path}` : verb);
}

export class AcpMapper {
  private tools = new Map<string, ToolState>();
  private speech = "";
  private lastSpokeAt = -Infinity;

  /** @param root the repository root, to turn absolute tool paths into repository-relative ones. */
  constructor(private root: string) {}

  private path(locations: AcpUpdate["locations"]): string | undefined {
    for (const l of locations ?? []) {
      const rel = l?.path ? toRepoPath(this.root, l.path, this.root) : null;
      if (rel) return rel;
    }
    return undefined;
  }

  /** Map one update; null when it shouldn't move the Familiar (or speech is being throttled). */
  map(u: AcpUpdate, now: number): BridgeAction | null {
    switch (u.sessionUpdate) {
      case "plan": {
        const first = u.entries?.find((e) => e.status !== "completed") ?? u.entries?.[0];
        return first ? { kind: "plan", title: scrub(first.content, this.root), status: "in_progress" } : null;
      }
      case "agent_thought_chunk":
        return null;
      case "agent_message_chunk": {
        if (u.content?.type !== "text" || !u.content.text) return null;
        this.speech = (this.speech + u.content.text).slice(-400);
        if (now - this.lastSpokeAt < SPEAK_EVERY_MS) return null;
        this.lastSpokeAt = now;
        return { kind: "speak", title: tail(scrub(this.speech.replace(/\s+/g, " "), this.root, 400)), status: "in_progress" };
      }
      case "tool_call":
      case "tool_call_update": {
        const id = u.toolCallId ?? "";
        const prev = this.tools.get(id);
        const kind = u.kind || u.title || u.rawInput ? inferKind(u) : (prev?.kind ?? "channel");
        const path = this.path(u.locations) ?? prev?.path;
        const title = u.title ? safeTitle(u.title, kind, path, this.root) : (prev?.title ?? safeTitle(null, kind, path, this.root));
        this.tools.set(id, { kind, path, title });
        const status = u.status ?? (u.sessionUpdate === "tool_call" ? "pending" : null);
        if (status === "completed" || status === "failed") {
          this.tools.delete(id);
          return { kind: status === "completed" ? "success" : "fizzle", ...(path ? { path } : {}), title, status };
        }
        // A plain update with nothing new to show isn't worth a message.
        if (u.sessionUpdate === "tool_call_update" && !u.kind && !u.title && !u.locations && !u.status) return null;
        return { kind, ...(path ? { path } : {}), title, status: status === "in_progress" ? "in_progress" : "pending" };
      }
      default:
        return null;
    }
  }

  /** Text the agent said in this turn (for the terminal only; never sent). */
  get transcript(): string {
    return this.speech;
  }
}
