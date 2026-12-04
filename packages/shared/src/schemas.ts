import { z } from "zod";
import { CONFIG } from "./config.ts";
import type { CompanyChange } from "./domain/company.ts";
import type { CreatureFacts } from "./domain/creatures.ts";
import { isDiffPath } from "./diff.ts";
import type { BridgeAction, BridgePermission, ClientAction, InputMsg, ReplayEnemies, Request, SpotRef, VoiceSignal } from "./protocol.ts";

/**
 * Validation for everything that crosses a trust boundary. Invalid input changes nothing:
 * callers parse with `safeParse` and reply with `invalid_payload`.
 */

const id = z.string().min(1).max(300);
const coord = z.number().finite().min(-1000).max(1000);

/**
 * A "busy until" time (Requirement 36.5): whole epoch milliseconds in a sane range. Whether it
 * is in the next 24 hours depends on the clock, so the host checks that, not the schema.
 */
export const BUSY_UNTIL_MIN = Date.UTC(2020, 0, 1);
export const BUSY_UNTIL_MAX = Date.UTC(2100, 0, 1);
const busy = z.object({ until: z.number().int().min(BUSY_UNTIL_MIN).max(BUSY_UNTIL_MAX) }).strict();

export const AreaRefSchema = z.object({
  kind: z.enum(["hall", "crypt", "tavern", "forest", "warroom"]),
  id: id,
});

/** No control characters in names shown to other people. */
const printable = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .regex(/^[^\p{Cc}]+$/u, "must not contain control characters");

/** A manual Alliance's name, and its issue label (GitHub labels are at most 50 characters). */
export const AllianceNameSchema = printable(40);
export const AllianceLabelSchema = printable(50);

/** A git commit SHA (abbreviated or full; SHA-1 or SHA-256). */
export const CommitShaSchema = z.string().regex(/^[0-9a-f]{7,64}$/i);

/** A pull request number. */
export const PrNumberSchema = z.number().int().positive().max(1_000_000_000);

/** A file path for a Diff_View: repository-relative and safe to pass to git after `--` (Requirement 33). */
export const DiffPathSchema = z.string().refine(isDiffPath, "must be a repository-relative file path of at most 300 characters");

export const InputSchema = z.object({
  seq: z.number().int().nonnegative(),
  x: coord,
  y: coord,
  fence: z.number().int().nonnegative(),
}) satisfies z.ZodType<InputMsg>;

/** A place to meet. A Room id may be empty: that is the Crypt's Lobby. */
export const SpotRefSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("table"), zoneId: id }),
  z.object({ kind: z.literal("room"), repo: id, room: z.string().max(300) }),
  z.object({ kind: z.literal("warroom"), id }),
]) satisfies z.ZodType<SpotRef>;

const companyName = z.string().max(120);
/** A change to the company (Requirements 51, 52): what it may do is decided by `applyCompany`. */
export const CompanyChangeSchema = z.discriminatedUnion("t", [
  z.object({ t: z.literal("project:create"), name: companyName }),
  z.object({ t: z.literal("project:edit"), projectId: id, name: companyName.optional(), archived: z.boolean().optional() }),
  z.object({ t: z.literal("project:manager"), projectId: id, playerId: id, on: z.boolean() }),
  z.object({ t: z.literal("team:create"), projectId: id, name: companyName }),
  z.object({ t: z.literal("team:edit"), guildId: id, name: companyName.optional(), archived: z.boolean().optional() }),
  z.object({ t: z.literal("team:add"), guildId: id, playerId: id }),
  z.object({ t: z.literal("team:remove"), guildId: id, playerId: id }),
  z.object({ t: z.literal("team:lead"), guildId: id, playerId: id, on: z.boolean() }),
  z.object({ t: z.literal("repo:set"), repo: id, projectId: id.nullable() }),
  z.object({ t: z.literal("admin:set"), playerId: id, on: z.boolean() }),
  z.object({ t: z.literal("member:remove"), playerId: id }),
  z.object({ t: z.literal("invite:create"), guildId: id, login: z.string().max(60).optional() }),
  z.object({ t: z.literal("invite:revoke"), inviteId: id }),
  z.object({ t: z.literal("invite:answer"), inviteId: id, accept: z.boolean() }),
  z.object({ t: z.literal("allow:add"), pattern: z.string().max(260), guildId: id.nullable().optional() }),
  z.object({ t: z.literal("allow:remove"), allowId: id }),
]) satisfies z.ZodType<CompanyChange>;

/** An invite link's code, as the browser sends it back (Requirement 52.1). */
export const InviteCodeSchema = z.object({ code: z.string().regex(/^[A-Za-z0-9_-]{32,64}$/) });

export const ClientActionSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("travel"), to: AreaRefSchema, visitor: z.boolean().optional() }),
  z.object({ type: z.literal("door"), zoneId: id }),
  z.object({ type: z.literal("claim"), id }),
  z.object({ type: z.literal("release"), id }),
  z.object({ type: z.literal("emote"), kind: z.enum(["wave", "cheer", "dance", "highfive"]) }),
  z.object({ type: z.literal("highfive"), id }),
  z.object({ type: z.literal("sit"), zoneId: id }),
  z.object({ type: z.literal("stand") }),
  z.object({ type: z.literal("chat"), body: z.string().trim().min(1).max(CONFIG.chatMaxLen) }),
  z.object({ type: z.literal("talk"), id }),
  z.object({ type: z.literal("chest"), id }),
  z.object({ type: z.literal("summon"), ghostId: id.optional() }),
  z.object({ type: z.literal("decision"), requestId: id, allow: z.boolean() }),
  z.object({ type: z.literal("vanquish"), itemKey: id }),
  z.object({ type: z.literal("encounter:done") }),
  z.object({
    type: z.literal("settings"),
    encounters: z.boolean().optional(),
    sealed: z.boolean().optional(),
    hideLocation: z.boolean().optional(),
    status: z.string().trim().max(80).optional(),
    timeZone: z.string().max(60).regex(/^[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+){0,2}$/).optional(),
    leaderboard: z.boolean().optional(),
    // Only "busy until": anything else (an event title, say) makes the whole action invalid.
    busy: busy.nullable().optional(),
  }),
  z.object({ type: z.literal("topic"), zoneId: id, topic: z.string().trim().min(1).max(40) }),
  z.object({ type: z.literal("invite"), id }),
  z.object({ type: z.literal("flare") }),
  z.object({ type: z.literal("join:ask"), id }),
  z.object({ type: z.literal("keeper:ask"), place: id }),
  z.object({ type: z.literal("keeper:list"), repo: id }),
  z.object({ type: z.literal("keeper:set"), repo: id, playerId: id.nullable() }),
  z.object({ type: z.literal("meet"), spot: SpotRefSchema, people: z.array(id).min(1).max(CONFIG.meetMaxPeople) }),
  z.object({ type: z.literal("card:answer"), cardId: id, accept: z.boolean() }),
  z.object({ type: z.literal("alliance:propose"), guildId: id, name: AllianceNameSchema, label: AllianceLabelSchema.optional() }),
  z.object({ type: z.literal("alliance:answer"), allianceId: id, accept: z.boolean() }),
  z.object({ type: z.literal("alliance:dissolve"), allianceId: id }),
  z.object({ type: z.literal("hunt:start"), minutes: z.number().int().min(5).max(240) }),
  z.object({ type: z.literal("hunt:end") }),
  z.object({ type: z.literal("company"), change: CompanyChangeSchema }),
  z.object({ type: z.literal("demo"), step: z.number().int().min(0).max(9) }),
  z.object({ type: z.literal("replay:open"), repo: id }),
  z.object({ type: z.literal("replay:pick"), repo: id, sha: CommitShaSchema }),
  z.object({ type: z.literal("replay:close") }),
  z.object({ type: z.literal("stream:watch"), streamId: z.string().min(1).max(100) }),
  z.object({ type: z.literal("stream:unwatch"), streamId: z.string().min(1).max(100) }),
  z.object({ type: z.literal("diff:files"), repo: id, pr: PrNumberSchema }),
  z.object({ type: z.literal("diff:open"), repo: id, path: DiffPathSchema, pr: PrNumberSchema.optional() }),
  z.object({ type: z.literal("diff:close") }),
  z.object({ type: z.literal("voice"), state: z.enum(["off", "on", "muted"]) }),
  z.object({ type: z.literal("call"), id }),
  z.object({ type: z.literal("call:end") }),
  z.object({ type: z.literal("debug:teleport"), x: coord, y: coord }),
  z.object({ type: z.literal("debug:travel"), areaId: id, arrival: id.optional() }),
]) satisfies z.ZodType<ClientAction>;

export const RequestSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("board") }),
  z.object({ kind: z.literal("dice"), size: z.enum(["S", "M", "L"]).optional() }),
  z.object({ kind: z.literal("directory"), q: z.string().max(100).optional() }),
  z.object({ kind: z.literal("map") }),
  z.object({ kind: z.literal("spots"), repo: id.optional() }),
  z.object({ kind: z.literal("keeper"), place: id }),
  z.object({ kind: z.literal("crier") }),
  z.object({ kind: z.literal("company") }),
  z.object({ kind: z.literal("card"), id }),
  z.object({ kind: z.literal("notices") }),
  z.object({ kind: z.literal("leaderboard"), guildId: id }),
]) satisfies z.ZodType<Request>;

/* ---------------- Ingestion (CLI → Server) ---------------- */

/** A repository-relative path: no leading slash, no `..`, no backslashes. */
const repoPath = z
  .string()
  .min(1)
  .max(500)
  .refine((p) => !p.startsWith("/") && !p.includes("\\") && !p.split("/").includes(".."), "must be a repository-relative path");

export const TestResultSchema = z
  .object({
    testId: z.string().min(1).max(1000),
    testFile: repoPath,
    status: z.enum(["pass", "fail", "skip"]),
    failureMessage: z.string().max(4000).optional(),
  })
  // A Test_ID is the test file's path, " > ", then the test's full name.
  .refine((r) => r.testId.startsWith(`${r.testFile} > `), { message: "testId must start with the test file path and ' > '", path: ["testId"] });

export const TestRunSchema = z.object({
  repo: z.string().min(1).max(200),
  runId: z.string().min(1).max(100),
  commitSha: z.string().regex(/^[0-9a-f]{7,40}$/),
  prNumber: z.number().int().positive().optional(),
  prHeadSha: z.string().regex(/^[0-9a-f]{7,40}$/).optional(),
  runAt: z.number().int().nonnegative(),
  testFiles: z.array(repoPath).max(5000),
  results: z.array(TestResultSchema).max(50_000),
});
export type TestRunInput = z.infer<typeof TestRunSchema>;

export const LintRunSchema = z.object({
  repo: z.string().min(1).max(200),
  runId: z.string().min(1).max(100),
  commitSha: z.string().regex(/^[0-9a-f]{7,40}$/),
  runAt: z.number().int().nonnegative(),
  files: z.array(z.object({ path: repoPath, errorCount: z.number().int().nonnegative().max(100_000) })).max(10_000),
});
export type LintRunInput = z.infer<typeof LintRunSchema>;

/** A State_Snapshot's enemies (Requirement 34), checked when the Server reads one back from storage. */
export const ReplayEnemiesSchema = z.object({
  ghosts: z.array(z.object({ testId: z.string().max(1000), testFile: z.string().max(500), message: z.string().max(4000) })).max(10_000),
  gremlins: z.array(z.object({ number: z.number().int().positive(), title: z.string().max(1000), labels: z.array(z.string().max(200)).max(200), room: z.string().max(500) })).max(10_000),
  spikes: z.array(z.object({ file: z.string().max(500), errors: z.number().int().nonnegative() })).max(10_000),
  liches: z.array(z.object({ pr: z.number().int().positive(), title: z.string().max(1000), hp: z.number().int().nonnegative(), maxHp: z.number().int().nonnegative() })).max(1000),
}) satisfies z.ZodType<ReplayEnemies>;

/** Creature facts (Requirement 43), checked when the Server reads them back from storage. */
export const CreatureFactsSchema = z.object({
  pulls: z.record(
    z.string().regex(/^\d{1,10}$/),
    z.object({ number: z.number().int().positive(), title: z.string().max(300), url: z.string().max(500), author: z.string().max(100), open: z.boolean(), draft: z.boolean(), readyAt: z.number(), reviewedAt: z.number(), updatedAt: z.number(), version: z.string().max(3000) }),
  ),
  suite: z.object({ id: z.number().int().positive(), at: z.number(), failed: z.boolean() }).optional(),
}) satisfies z.ZodType<CreatureFacts>;

/* ---------------- GitHub webhooks (GitHub → Server, after the signature check) ---------------- */

const ghId = z.number().int().positive();
const ghDate = z.string().max(40).refine((s) => !Number.isNaN(Date.parse(s)), "must be a date");
const ghSha = z.string().regex(/^[0-9a-f]{40,64}$/);

/** The fields the Server reads from a webhook payload; anything else in it is dropped. */
export const GitHubWebhookSchema = z.object({
  action: z.string().max(100).optional(),
  installation: z.object({ id: ghId, account: z.object({ id: ghId }).optional() }).optional(),
  repository: z.object({ id: ghId, owner: z.object({ id: ghId }).optional() }).optional(),
  organization: z.object({ id: ghId }).optional(),
  ref: z.string().max(300).optional(),
  sender: z.object({ login: z.string().min(1).max(100) }).optional(),
  issue: z
    .object({
      number: ghId,
      title: z.string().max(1000),
      state: z.string().max(20),
      labels: z.array(z.union([z.string().max(200), z.object({ name: z.string().max(200).optional() })])).max(200),
      body: z.string().max(1_000_000).nullable().optional(),
      html_url: z.string().max(500),
      updated_at: ghDate,
      closed_at: ghDate.nullable().optional(),
      closed_by: z.object({ login: z.string().max(100) }).nullable().optional(),
      // For the Almanac's milestone items (Requirement 36.4). GitHub allows 10 assignees; the bounds are generous.
      assignees: z.array(z.object({ login: z.string().min(1).max(100) })).max(100).nullable().optional(),
      milestone: z.object({ title: z.string().max(1000), due_on: ghDate.nullable().optional() }).nullable().optional(),
      pull_request: z.unknown().optional(),
    })
    .optional(),
  pull_request: z
    .object({
      number: ghId,
      title: z.string().max(1000),
      state: z.string().max(20),
      merged: z.boolean().nullable().optional(),
      merged_at: ghDate.nullable().optional(),
      base: z.object({ ref: z.string().min(1).max(300) }),
      head: z.object({ sha: ghSha }),
      html_url: z.string().max(500),
      updated_at: ghDate,
      // For the creatures (Requirement 43): who opened it, when, and whether it is a draft.
      created_at: ghDate.optional(),
      draft: z.boolean().nullable().optional(),
      user: z.object({ login: z.string().min(1).max(100) }).nullable().optional(),
    })
    .optional(),
  review: z.object({ submitted_at: ghDate.nullable().optional() }).optional(),
  check_suite: z
    .object({
      id: ghId,
      status: z.string().max(40).nullable().optional(),
      conclusion: z.string().max(40).nullable().optional(),
      head_branch: z.string().max(300).nullable().optional(),
      head_sha: ghSha.optional(),
      updated_at: ghDate.optional(),
      pull_requests: z.array(z.object({ number: ghId })).max(500).optional(),
    })
    .optional(),
});
export type GitHubWebhook = z.infer<typeof GitHubWebhookSchema>;

/** Format zod issues for an `invalid_payload` error without echoing the input back. */
export function issuesOf(err: z.ZodError): string[] {
  return err.issues.slice(0, 5).map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`);
}

/* ---------------- Familiar_Bridge (bridge → Server) ---------------- */

const title80 = z.string().trim().max(80);

export const BridgeHelloSchema = z.object({ repo: z.string().min(1).max(200) });

export const BridgeActionSchema = z.object({
  kind: z.enum(["plan", "study", "attack", "cast", "channel", "speak", "success", "fizzle"]),
  path: repoPath.optional(),
  title: title80,
  status: z.enum(["pending", "in_progress", "completed", "failed"]),
}) satisfies z.ZodType<BridgeAction>;

export const BridgePermissionSchema = z.object({
  requestId: z.string().min(1).max(100),
  title: title80,
  kind: z.string().max(30),
  path: repoPath.optional(),
}) satisfies z.ZodType<BridgePermission>;

export const BridgePermissionDoneSchema = z.object({ requestId: z.string().min(1).max(100), allowed: z.boolean() });
export const BridgeBusySchema = z.object({ busy: z.boolean() });

/* ---------------- MCP tools (agent → MCP_Server → Server) ---------------- */

export const McpDungeonStateSchema = z.object({ repo: z.string().min(1).max(200).optional() }).strict();
export const McpDispatchSchema = z.object({ room: z.string().max(300), reason: z.string().trim().max(200).optional() }).strict();
export const McpReportProgressSchema = z.object({ message: z.string().trim().min(1).max(200), status: z.enum(["working", "blocked", "done"]).optional() }).strict();
export const McpCommitDamageSchema = z.object({ repo: z.string().min(1).max(200), commitSha: z.string().trim().toLowerCase().regex(/^[0-9a-f]{40}$/, "use the full 40-character SHA (git rev-parse HEAD)") }).strict();

/** A short note for a Guild's notice board (Requirement 46.3): lines of plain text. */
export const McpPostNoticeSchema = z
  .object({
    guild: z.string().trim().min(1).max(100),
    text: z
      .string()
      .trim()
      .min(1)
      .max(CONFIG.noticeMaxLen)
      .regex(/^(?:\n|[^\p{Cc}\u2028\u2029])*$/u, "no control characters"),
  })
  .strict();

export const MCP_TOOL_SCHEMAS = {
  get_dungeon_state: McpDungeonStateSchema,
  dispatch_agent_to_room: McpDispatchSchema,
  report_progress: McpReportProgressSchema,
  apply_commit_damage: McpCommitDamageSchema,
  post_notice: McpPostNoticeSchema,
} as const;
export type McpToolName = keyof typeof MCP_TOOL_SCHEMAS;

/* ---------------- Terminal_Stream (`rr stream` → Server, namespace `/stream`, Requirement 32) ---------------- */

/** Most characters in one `stream:data` chunk (the CLI sends at most 8 KB at a time). */
export const STREAM_CHUNK_MAX = 16 * 1024;

export const StreamStartSchema = z
  .object({
    title: printable(120),
    repo: z.string().min(1).max(200).optional(),
    resume: z.string().min(1).max(100).optional(),
  })
  .strict();

// Output is text with ANSI colour codes; only NUL is refused (nothing a terminal shows needs it).
export const StreamDataSchema = z
  .object({
    seq: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
    chunk: z.string().min(1).max(STREAM_CHUNK_MAX).refine((s) => !s.includes("\u0000"), "must not contain NUL"),
  })
  .strict();

export const StreamEndSchema = z.object({ code: z.number().int().min(0).max(255).nullable() }).strict();

/* ---------------- Proximity voice signalling (Requirement 25) ---------------- */

/** Size limits for relayed WebRTC signalling: a session description, and one ICE candidate line. */
export const VOICE_SDP_MAX = 16 * 1024;
export const VOICE_CANDIDATE_MAX = 1024;

const VoiceCandidateSchema = z
  .object({
    // "" is the end-of-candidates marker.
    candidate: z.string().max(VOICE_CANDIDATE_MAX),
    sdpMid: z.string().max(64).nullable().optional(),
    sdpMLineIndex: z.number().int().min(0).max(64).nullable().optional(),
    usernameFragment: z.string().max(256).nullable().optional(),
  })
  .strict();

export const VoiceSignalSchema = z.discriminatedUnion("kind", [
  z.object({ to: id, kind: z.enum(["offer", "answer"]), sdp: z.string().min(1).max(VOICE_SDP_MAX) }).strict(),
  z.object({ to: id, kind: z.literal("ice"), candidate: VoiceCandidateSchema }).strict(),
  z.object({ to: id, kind: z.literal("bye") }).strict(),
]) satisfies z.ZodType<VoiceSignal>;
