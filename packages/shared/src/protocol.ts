import type { CompanyChange, CompanyView } from "./domain/company.ts";
import type { Digest } from "./domain/crier.ts";
import type { Appearance, Entity, FxEvent, Pose } from "./entities.ts";
import type { AreaKind, AreaRef, ClassName, RepoFile } from "./types.ts";

/**
 * The real-time protocol between a Client and the Server (or the offline demo, which
 * speaks the same messages in-process). Every Client → Server payload is validated with
 * the schemas in `schemas.ts`.
 */

export interface Counts {
  ghosts: number;
  gremlins: number;
  liches: number;
  spikes: number;
}

export interface SelfInfo {
  id: string;
  name: string;
  cls: ClassName;
  appearance: Appearance;
  guild: string;
  guildName: string;
  hp: number;
  maxHp: number;
  xp: number;
  claimed: string[];
  isGuest: boolean;
  /** Position fence: bumped whenever the host moves the Player itself (see `InputMsg.fence`). */
  fence: number;
  /** Guilds this Player leads (Guildmaster settings, Blood_Moon_Hunts). */
  guildmasterOf: string[];
  /** The primary Guild's current settings, for a Guildmaster to edit. */
  guildSettings?: { foyer: "open" | "knock" | "hidden"; openLabels: string[]; slack: string; leaderboard: boolean };
  sealed: boolean;
  /** Opted in to the Guild leaderboard (Requirement 29.2). */
  leaderboard: boolean;
}

/** A Guild's leaderboard (Requirement 29): opted-in members by XP from finished work. */
export interface Leaderboard {
  guildId: string;
  guildName: string;
  /** False when the Guildmaster turned it off: no ranking is shown. */
  enabled: boolean;
  entries: { id: string; name: string; xp: number; rank: number }[];
}

export interface ChatLine {
  from: string;
  body: string;
  tone: "person" | "familiar" | "system";
}

/**
 * What a Join_Card asks. `invite`: come to me; `flare`: my Guild needs help here; `knock`: let
 * me into your Foyer; `join`: may I come to you; `meet`: let's gather at this Spot.
 */
export type CardKind = "invite" | "flare" | "knock" | "join" | "meet" | "call";

/** A place to meet (Requirement 41.1): a Tavern Table, a Room of a Crypt ("" is the Lobby), or a War_Room. */
export type SpotRef = { kind: "table"; zoneId: string } | { kind: "room"; repo: string; room: string } | { kind: "warroom"; id: string };

/** The Spots a Player may pick for a Meet. Rooms are listed for one Crypt at a time. */
export interface MeetSpots {
  tables: { zoneId: string; label: string; topic: string; free: number }[];
  crypts: string[];
  warRooms: { id: string; name: string }[];
  /** The Rooms of the asked Crypt, when the Player can read it. */
  rooms?: { id: string; label: string }[];
}

/** A request to be somewhere together (Requirement 42): the one prompt for all of them. */
export interface JoinCard {
  id: string;
  kind: CardKind;
  fromId: string;
  fromName: string;
  cls: ClassName;
  appearance: Appearance;
  /** Where, as this receiver may know it, e.g. "in the Tavern". */
  place: string;
  /** Sent through "Ask the Keeper" (Requirement 50.3): the Crypt it is about, and whether they ask for GitHub access. */
  about?: { repo: string; access: boolean };
}

/** A pull request a creature stands for (Requirement 43). */
export interface CreatureRef {
  repo: string;
  pr: number;
  title: string;
  /** The pull request on GitHub ("" in the Demo_Realm). */
  url: string;
}

/** One Guild's news of the last 24 hours, over the repositories its reader can read (Requirement 46). Counts only. */
export interface GuildDigest {
  guildId: string;
  guildName: string;
  color: string;
  mine: boolean;
  digest: Digest;
}

/** A Crypt's health, as its Portal glows (Requirement 45.2). */
export type PortalHealth = "clean" | "haunted";

/** The creatures of one Area, only of repositories its viewer can read. Drawn by the Client; they never change anything. */
export interface AreaCreatures {
  horsemen: CreatureRef[];
  mummies: CreatureRef[];
  banshee: boolean;
  /** In a Hall: the Crypts whose main is red (their Portals say so). */
  bansheeIn?: string[];
}

/** The Keeper of a Crypt (Requirement 50): a name and a portrait, never a permission. */
export interface KeeperInfo {
  id: string;
  name: string;
  cls: ClassName;
  appearance: Appearance;
}

/** What one viewer may know about a Crypt's Keeper. */
export interface KeeperView {
  /** The Crypt's id, or the opaque id of one the viewer can't read. */
  place: string;
  /** The repository's name, or "Private repository". */
  label: string;
  locked: boolean;
  keeper: KeeperInfo | null;
  /** The viewer is the Keeper. */
  mine: boolean;
  /** "Ask the Keeper" can be sent now: they are online, sharing their location, and not in a Sealed_Chamber. */
  canAsk: boolean;
  canSet: boolean;
}

/** A manual Alliance proposed to a Guild, shown to that Guild's Guildmasters (Requirement 31.1). */
export interface AllianceProposal {
  id: string;
  /** The proposing Guild and the Guild asked. */
  fromGuild: { id: string; name: string };
  toGuild: { id: string; name: string };
  /** The Guildmaster who proposed it. */
  fromId: string;
  fromName: string;
  name: string;
  label?: string;
  /** When it lapses (epoch ms, 7 days after it was made); absent in the Demo_Realm. */
  expiresAt?: number;
}

/** The War_Room an Area snapshot is of. Guild names are blank where the viewer can't see the Guild. */
export interface WarRoomInfo {
  id: string;
  name: string;
  label?: string;
  guilds: { id: string; name: string }[];
}

export interface Hunt {
  guildId: string;
  guildName: string;
  /** Host time (seconds) when it ends. */
  endsAt: number;
  leaderboard: { name: string; count: number }[];
}

export interface Notice {
  id: string;
  guildName: string;
  text: string;
}

/** Sent on every Transition and on request: everything the Client needs to draw the Area. */
export interface AreaSnapshot {
  areaId: string;
  /** Changes whenever this viewer's layout of the Area does (a push, a repository they may now read). */
  layoutKey: string;
  areaKind: AreaKind;
  areaName: string;
  channel: string;
  /** Per-connection sequence number; deltas continue from it. */
  seq: number;
  /** Simulation time on the host when the snapshot was made (seconds). */
  serverTime: number;
  self: SelfInfo;
  entities: Entity[];
  vaultOpen: boolean;
  /** True when the Player is visiting this Guild's Foyer (held behind the velvet rope). */
  visitor: boolean;
  /** Guild-wide enemy counts for the HUD outside Crypts. */
  counts: Counts;
  /** Table topics that differ from the layout's signs. */
  topics: Record<string, string>;
  /** The Guild's Slack link, shown in its Hall when set. */
  slack?: string;
  /** Keepers of the Crypts behind a Hall's Portals, or of the Crypt itself, by place (Requirement 50.3). */
  keepers?: Record<string, KeeperInfo>;
  /** The health of the Crypts behind a Hall's Portals, for those the viewer can read. */
  portals?: Record<string, PortalHealth>;
  /** Halloween creatures of a Hall or a Crypt (Requirement 43). */
  creatures?: AreaCreatures;
  /** A Blood_Moon_Hunt running for this Area's Guild. */
  hunt?: Hunt | null;
  /** The Hall's trophy wall. */
  trophies?: string[];
  /** The War_Room's Alliance, in a `warroom` Area. */
  warRoom?: WarRoomInfo;
  realmId: string;
}

/** [id, x, y, view (0 front, 1 back), flip (0/1), pose] */
export type PositionTuple = [string, number, number, 0 | 1, 0 | 1, Pose | string];

export interface AreaDelta {
  seq: number;
  serverTime: number;
  /** The last input sequence number the host applied for this Player. */
  ackInput: number;
  upserts: Entity[];
  removes: string[];
  positions: PositionTuple[];
  vaultOpen?: boolean;
}

export type ToastIcon = "ghost" | "gremlin" | "lich" | "spike" | "xp" | "familiar" | "flag" | "star" | "door" | "waystone" | "chat" | "dice" | "sun" | "moon";

export interface PermissionPrompt {
  requestId: string;
  familiarName: string;
  title: string;
  kind: string;
  room: string;
  /** Milliseconds until the request is denied automatically. */
  expiresInMs: number;
}

export interface EncounterPrompt {
  personId: string;
  name: string;
  guild: string;
  cls: ClassName;
  appearance: Appearance;
}

/* ---------------- History_Replay (Requirement 34) ---------------- */

/** A default-branch commit in the History_Slider: its date (epoch ms) and first-line message. */
export interface CommitInfo {
  sha: string;
  date: number;
  message: string;
}

/** A Crypt's enemies as a State_Snapshot records them: enough to place them, nothing more. */
export interface ReplayEnemies {
  ghosts: { testId: string; testFile: string; message: string; claimant?: string }[];
  /** `room`: the Room an issue names (a folder, or a file in one), as in IssueRec.roomHint. */
  gremlins: { number: number; title: string; labels: string[]; room: string; url?: string; claimant?: string }[];
  spikes: { file: string; errors: number }[];
  liches: { pr: number; title: string; hp: number; maxHp: number; failing?: string[]; url?: string }[];
}

/* ---------------- Diff_View (Requirement 33) ---------------- */

/** A file a pull request changes, as GitHub lists it. */
export interface DiffFile {
  path: string;
  status: "added" | "removed" | "modified" | "renamed" | "copied" | "changed" | "unchanged";
  additions: number;
  deletions: number;
}

/**
 * A Diff_View shown to everyone in a Crypt Room: one file's unified diff (against the pull
 * request's merge base, or the latest default-branch commit that changed it), read-only,
 * capped at 2,000 lines and 256 KB (`truncated`), with a link to GitHub.
 */
export interface DiffView {
  id: string;
  repo: string;
  path: string;
  pr?: number;
  text: string;
  /** The pull request's files or the commit on GitHub (https only). */
  url: string;
  truncated: boolean;
  openedBy: string;
  openedByName: string;
  /** The Crypt Room it is shown in ("" for the Lobby). */
  room: string;
}

export type Notify =
  | { kind: "toast"; text: string; icon: ToastIcon }
  | { kind: "chat"; channel: string; from: string; body: string; tone: "person" | "familiar" | "system" }
  | { kind: "permission"; request: PermissionPrompt | null }
  | { kind: "encounter"; encounter: EncounterPrompt | null }
  | { kind: "self"; hp?: number; xp?: number; claimed?: string[]; sealed?: boolean; leaderboard?: boolean }
  /** The last messages of a channel, sent when the Player joins it. */
  | { kind: "history"; channel: string; lines: ChatLine[] }
  /** A Join_Card to show (Requirement 42), or one to take off the screen (answered, lapsed, or withdrawn). */
  | { kind: "card"; card: JoinCard }
  | { kind: "card"; card: null; id: string }
  /** An Alliance proposal for a Guild this Player leads, or null when none is open (Requirement 31.1). */
  | { kind: "alliance"; proposal: AllianceProposal | null }
  | { kind: "topic"; zoneId: string; topic: string }
  | { kind: "hunt"; hunt: Hunt | null }
  | { kind: "counts"; counts: Counts }
  | { kind: "fx"; fx: Omit<FxEvent, "at"> }
  | { kind: "demoStep"; step: number }
  /** Move the Player's predicted position (seat, stand, respawn, teleport). */
  | { kind: "snap"; x: number; y: number; fence: number }
  /** Ask the Client to walk somewhere on its own (the demo guide). */
  | { kind: "walkTo"; x: number; y: number }
  | { kind: "panel"; panel: "bounty" | "map" }
  /** A Guild calendar event was added, changed, or removed: refetch the Almanac. */
  | { kind: "calendar"; guildId: string; text: string }
  | { kind: "channel"; channel: string }
  /** A Crypt behind one of this Hall's Portals became clean or haunted. */
  | { kind: "portals"; portals: Record<string, PortalHealth> }
  /** The creatures of this Area changed. */
  | { kind: "creatures"; creatures: AreaCreatures }
  /** The Keepers shown in this Area changed. */
  | { kind: "keepers"; keepers: Record<string, KeeperInfo> }
  /** Who could be a Crypt's Keeper, for someone who may change it. */
  | { kind: "keeper:list"; repo: string; people: KeeperInfo[] }
  /** The company changed: an open Company tab asks again. */
  | { kind: "company" }
  /** A new invite's code, sent once to whoever made it (Requirement 52.1). */
  | { kind: "invite"; code: string; guildName: string; login: string | null }
  /** History_Replay (Requirement 34), to the asking Player only: recent commits, newest first. */
  | { kind: "replay:list"; repo: string; commits: CommitInfo[] }
  /**
   * One past commit of a Crypt: its file tree (the Client builds the layout with the live
   * generator at `date`) and the enemies of the nearest State_Snapshot at or before it
   * (`snapshotSha`), or no enemies when there is none.
   */
  | { kind: "replay:view"; repo: string; sha: string; date: number; message: string; files: RepoFile[]; enemies?: ReplayEnemies; snapshotSha?: string }
  /**
   * Terminal_Stream (Requirement 32), to its watchers only: the stream being watched (with the
   * backlog when it is first opened; later updates carry `backlog: ""`), or null when watching stops.
   */
  | { kind: "stream"; stream: StreamInfo | null }
  /** More output of the watched stream (already redacted by the streamer's CLI). */
  | { kind: "streamData"; streamId: string; chunk: string }
  /**
   * Proximity voice (Requirement 25): the Player's current voice peers and the volume (0–1) to
   * play each at. Sent only when the set or a gain changes; an empty list means "no one".
   */
  | { kind: "voice"; peers: VoicePeer[] }
  /** A private call started (with whom, since when) or ended (null), Requirement 65. */
  | { kind: "call"; with: { id: string; name: string } | null; since?: number }
  /** Diff_View (Requirement 33), to the asking Player only: a pull request's changed files (empty when refused). */
  | { kind: "diffFiles"; repo: string; pr: number; files: DiffFile[] }
  /** The Diff_View of the Player's Room, or null when it closes or the Player leaves the Room. */
  | { kind: "diff"; diff: DiffView | null }
  | { kind: "error"; code: string; message: string };

export type EmoteKind = "wave" | "cheer" | "dance" | "highfive";

export type ClientAction =
  | { type: "travel"; to: AreaRef; visitor?: boolean }
  /** Go through a door or Portal of the current Area, as if walking into it (a click on its name board, Requirement 59.4). */
  | { type: "door"; zoneId: string }
  | { type: "claim"; id: string }
  | { type: "release"; id: string }
  | { type: "emote"; kind: EmoteKind }
  | { type: "highfive"; id: string }
  | { type: "sit"; zoneId: string }
  | { type: "stand" }
  | { type: "chat"; body: string }
  | { type: "talk"; id: string }
  | { type: "chest"; id: string }
  | { type: "summon"; ghostId?: string }
  | { type: "decision"; requestId: string; allow: boolean }
  | { type: "vanquish"; itemKey: string }
  | { type: "encounter:done" }
  /**
   * `busy` (Requirement 36.5, opt-in): only that the Player is in a calendar event and until
   * when (epoch ms), never the event itself; `null` clears it. The host never stores it.
   */
  | { type: "settings"; encounters?: boolean; sealed?: boolean; hideLocation?: boolean; status?: string; timeZone?: string; leaderboard?: boolean; busy?: { until: number } | null }
  | { type: "topic"; zoneId: string; topic: string }
  | { type: "invite"; id: string }
  | { type: "flare" }
  /** "May I come to you?" (Requirement 40): sends a Join_Card; nothing moves until they accept. */
  | { type: "join:ask"; id: string }
  /** Ask a Crypt's Keeper (Requirement 50.3): a Join_Card, also for a locked Portal's opaque id. */
  | { type: "keeper:ask"; place: string }
  /** Change a Crypt's Keeper (Guildmasters and Realm admins); null goes back to the default. */
  | { type: "keeper:list"; repo: string }
  /** Change the company (Requirements 51, 52). */
  | { type: "company"; change: CompanyChange }
  | { type: "keeper:set"; repo: string; playerId: string | null }
  /** Gather people at a Spot (Requirement 41): one Join_Card each; the organiser goes there at once. */
  | { type: "meet"; spot: SpotRef; people: string[] }
  /** Answer a Join_Card: an invite, a flare, a knock, a request to join, or a Meet. */
  | { type: "card:answer"; cardId: string; accept: boolean }
  /** Manual Alliances (Requirement 31): Guildmasters only; the host checks again. */
  | { type: "alliance:propose"; guildId: string; name: string; label?: string }
  | { type: "alliance:answer"; allianceId: string; accept: boolean }
  | { type: "alliance:dissolve"; allianceId: string }
  | { type: "hunt:start"; minutes: number }
  | { type: "hunt:end" }
  | { type: "demo"; step: number }
  /** History_Replay (Requirement 34): list a readable Crypt's commits, view one, close the slider. */
  | { type: "replay:open"; repo: string }
  | { type: "replay:pick"; repo: string; sha: string }
  | { type: "replay:close" }
  /** Terminal_Stream (Requirement 32): watch a stream in your Room (read-only), or stop watching. */
  | { type: "stream:watch"; streamId: string }
  | { type: "stream:unwatch"; streamId: string }
  /**
   * Diff_View (Requirement 33): list a pull request's changed files (to you), show a file's
   * diff to your Room (in the PR, or its latest default-branch change), close the one you opened.
   */
  | { type: "diff:files"; repo: string; pr: number }
  | { type: "diff:open"; repo: string; path: string; pr?: number }
  | { type: "diff:close" }
  /** Proximity voice (Requirement 25): joined (`on`), joined with the microphone off (`muted`), or left (`off`). Signed-in Players only. */
  | { type: "voice"; state: "off" | "on" | "muted" }
  /** Ask the Player next to you for a private call (Requirement 65), or hang up. */
  | { type: "call"; id: string }
  | { type: "call:end" }
  /** Development and offline tools: refused by a production Server. */
  | { type: "debug:teleport"; x: number; y: number }
  | { type: "debug:travel"; areaId: string; arrival?: string };

/** The Client reports where its predicted character is; the host validates and moves it. */
export interface InputMsg {
  seq: number;
  x: number;
  y: number;
  /**
   * The latest fence the Client has seen. Reports made before a host teleport carry an older
   * fence and are ignored, so they can't drag the character back toward where it was.
   */
  fence: number;
}

export interface PoolItem {
  itemKey: string;
  title: string;
  repo: string;
  size: "S" | "M" | "L";
  source: "issue" | "ghost";
  ref: string;
  labels: string[];
}

export interface DirectoryGuild {
  id: string;
  name: string;
  color: string;
  foyer: "open" | "knock" | "hidden";
  online: number;
  liches: number;
  trophies: number;
  mine: boolean;
  /** Shares a repository with one of the viewer's Guilds, or has a manual Alliance with one. */
  ally: boolean;
  /** The viewer is a Guildmaster who may propose a manual Alliance to this Guild (Requirement 31.1). */
  canPropose: boolean;
}

/** A War_Room the viewer may enter (Requirement 31.2). */
export interface DirectoryWarRoom extends WarRoomInfo {
  online: number;
  /** The viewer leads one of its two Guilds. */
  canDissolve: boolean;
}

export interface DirectoryPerson {
  id: string;
  name: string;
  cls: ClassName;
  guild: string;
  guildName: string;
  /** "in the Tavern", "in the Frontend Hall", or "away" (hidden or offline). */
  place: string;
  appearance: Appearance;
  isPlayer: boolean;
  /** "Ask to join" may be offered: online, sharing their location, and not in a Sealed_Chamber (Requirement 40.1). */
  canJoin: boolean;
}

export interface Directory {
  guilds: DirectoryGuild[];
  people: DirectoryPerson[];
  /** The War_Rooms of the viewer's Guilds. */
  warRooms: DirectoryWarRoom[];
}

/* ---------------- Realm_Map (Requirements 37, 38) ---------------- */

/** Where a place sits on the Realm_Map: the Hall's walls, the Player's Halls, or the other Guilds beside them. */
export type MapGroup = "tavern" | "hall" | "crypt" | "forest" | "warroom" | "guild";

/** Live counts on a place card. Only what the viewer may read counts; `here` leaves out Players who hide their location. */
export interface MapCounts extends Counts {
  /** Open items in a Haunted_Forest. */
  forest: number;
  horsemen: number;
  mummies: number;
  banshee: number;
  /** People standing there now. */
  here: number;
}

export interface MapPlace {
  /**
   * What a click travels to. A Crypt the viewer can't read has an opaque id (it names no
   * repository), so a map never reveals one.
   */
  ref: AreaRef;
  label: string;
  group: MapGroup;
  /** Position within its group: Portal order for Crypts, left-wall order for doors. */
  order: number;
  color?: string;
  counts: MapCounts;
  /** `canEnter`'s answer. `knock`: travelling there knocks at the Foyer. */
  enter: { ok: true } | { ok: false; reason: string; knock?: true };
  /** A Crypt's Keeper, also for one the viewer can't read (Requirement 50.5). */
  keeper?: KeeperInfo;
}

/** One Room of the Crypt the Player stands in, on the Room_Map. */
export interface MapRoom {
  id: string;
  label: string;
  i: number;
  j: number;
  w: number;
  d: number;
  counts: Counts;
}

export interface MapView {
  places: MapPlace[];
  /** Where the Player is ("You are here"). */
  current: AreaRef;
  /** As the Directory lists them: someone who hides their location has no place. */
  people: DirectoryPerson[];
  /** The Rooms of the Crypt the Player is in; absent elsewhere. */
  rooms?: MapRoom[];
}

export interface Card {
  id: string;
  name: string;
  cls: ClassName;
  guild: string;
  guildName: string;
  guildmaster: boolean;
  timeZone?: string;
  status: string;
  quest: string;
  trophies: string[];
  appearance: Appearance;
  isSelf: boolean;
  /** "Ask to join" may be offered (Requirement 40.1). */
  canJoin: boolean;
  xp?: number;
  /** A Loot_Buff badge (Requirement 30.2), with whole minutes left. */
  buff?: { kind: "loot"; minutesLeft: number };
  /** Shared from their calendar (Requirement 36.5): in a meeting until then (epoch ms; the viewer formats it). */
  busyUntil?: number;
}

export type Request = { kind: "board" } | { kind: "dice"; size?: "S" | "M" | "L" } | { kind: "directory"; q?: string } | { kind: "map" } | { kind: "spots"; repo?: string } | { kind: "keeper"; place: string } | { kind: "crier" } | { kind: "company" } | { kind: "card"; id: string } | { kind: "notices" } | { kind: "leaderboard"; guildId: string };

export interface ResponseOf {
  board: PoolItem[];
  dice: PoolItem | null;
  directory: Directory;
  map: MapView;
  spots: MeetSpots;
  keeper: KeeperView | null;
  crier: GuildDigest[];
  company: CompanyView | null;
  card: Card | null;
  notices: Notice[];
  /** Null when the viewer may not see it (Requirement 29.5). */
  leaderboard: Leaderboard | null;
}

/** Socket.io event maps. */
export interface ServerToClientEvents {
  "area:enter": (s: AreaSnapshot) => void;
  delta: (d: AreaDelta) => void;
  notify: (n: Notify) => void;
  "voice:signal": (m: VoiceSignalIn) => void;
}

export interface ClientToServerEvents {
  input: (m: InputMsg) => void;
  act: (a: ClientAction) => void;
  req: (r: Request, ack: (res: unknown) => void) => void;
  request_snapshot: () => void;
  "voice:signal": (m: VoiceSignal) => void;
}

/* ---------------- Proximity voice (Requirement 25) ---------------- */

/** One voice peer as the simulation chose it: who, and how loud (1 at the same Table). */
export interface VoicePeer {
  id: string;
  name: string;
  gain: number;
}

/** An ICE candidate as `RTCIceCandidate.toJSON()` gives it. */
export interface VoiceCandidate {
  candidate: string;
  sdpMid?: string | null;
  sdpMLineIndex?: number | null;
  usernameFragment?: string | null;
}

/**
 * WebRTC signalling, Client → Server: relayed only to a current voice peer, never stored or
 * logged. `sdp` for offers and answers, `candidate` for ICE; `bye` hangs up.
 */
export type VoiceSignal =
  | { to: string; kind: "offer" | "answer"; sdp: string }
  | { to: string; kind: "ice"; candidate: VoiceCandidate }
  | { to: string; kind: "bye" };

/** The same, Server → Client: `from` replaces `to`. */
export type VoiceSignalIn =
  | { from: string; kind: "offer" | "answer"; sdp: string }
  | { from: string; kind: "ice"; candidate: VoiceCandidate }
  | { from: string; kind: "bye" };

/** `GET /api/voice/ice`: STUN servers, and TURN with short-lived credentials when the Server has them. */
export interface VoiceIce {
  iceServers: { urls: string | string[]; username?: string; credential?: string }[];
  ttlSeconds: number;
}

/* ---------------- Familiar_Bridge (`rr familiar`) ⇄ Server, namespace `/familiar` ---------------- */

/** What the bridge reports for one ACP update: summaries only (architecture rule 9). */
export interface BridgeAction {
  kind: "plan" | "study" | "attack" | "cast" | "channel" | "speak" | "success" | "fizzle";
  /** Repository-relative file path, when the update names one inside the repository. */
  path?: string;
  /** At most 80 characters. */
  title: string;
  status: "pending" | "in_progress" | "completed" | "failed";
}

export interface BridgePermission {
  requestId: string;
  title: string;
  kind: string;
  path?: string;
}

/** A summon target, with what the bridge needs to write the agent's prompt. */
export type SummonTarget =
  | { kind: "ghost"; repo: string; testId: string; testFile: string; message: string; room: string }
  | { kind: "gremlin"; repo: string; number: number; title: string; labels: string[]; url?: string; room: string }
  | { kind: "lich"; repo: string; pr: number; title: string; failing: string[]; url?: string };

export interface BridgeToServerEvents {
  "familiar:hello": (m: { repo: string }, ack: (r: { ok: boolean; message: string }) => void) => void;
  "familiar:action": (a: BridgeAction) => void;
  "familiar:permission": (p: BridgePermission) => void;
  /** The request was answered in the terminal, timed out, or the turn ended. */
  "familiar:permission:done": (m: { requestId: string; allowed: boolean }) => void;
  "familiar:busy": (m: { busy: boolean }) => void;
}

export interface ServerToBridgeEvents {
  "familiar:summon": (t: SummonTarget, ack: (r: { accepted: boolean; reason?: string }) => void) => void;
  "familiar:decision": (m: { requestId: string; allow: boolean }) => void;
}

/* ---------------- Terminal_Stream (`rr stream`) ⇄ Server, namespace `/stream` (Requirement 32) ---------------- */

/** A stream as its watchers see it. Never persisted; the backlog is at most the last 64 KB. */
export interface StreamInfo {
  id: string;
  /** The scrubbed command (or `--title`), at most 120 characters. */
  title: string;
  /** The streamer's character (a Player, or a Demo_Realm cast member). */
  by: string;
  byName: string;
  /** Output so far (on the first message of a watch); "" on later updates. */
  backlog: string;
  /** The command exited (`code`), or the stream stopped without one (`null`: replaced, lost, or the streamer left). */
  ended?: { code: number | null };
  /** Over the 5 MB cap: the rest of the output isn't shown. */
  truncated?: true;
}

export interface StreamStartAck {
  ok: boolean;
  streamId?: string;
  message: string;
  /** On a resume: the last chunk `seq` the Server has, so the CLI re-sends only what's missing. */
  lastSeq?: number;
}

export interface StreamToServerEvents {
  /** Start a stream, or `resume` one after a reconnect (within the 30-second grace period). */
  "stream:start": (m: { title: string; repo?: string; resume?: string }, ack: (r: StreamStartAck) => void) => void;
  /** Redacted output, in order; a `seq` the Server already has is ignored. */
  "stream:data": (m: { seq: number; chunk: string }) => void;
  /** The command exited (`code`, or null when it was killed without one). */
  "stream:end": (m: { code: number | null }, ack?: (r: { ok: boolean }) => void) => void;
}

export type ServerToStreamEvents = Record<string, never>;
