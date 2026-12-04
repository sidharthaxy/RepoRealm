import type { Entry } from "../net/connect.ts";
import type { Me } from "../net/account.ts";
import type { AllianceProposal, CreatureRef, DiffFile, DiffView, Hunt, JoinCard, KeeperInfo, StreamInfo, WarRoomInfo } from "@reporealm/shared";
import type { Appearance, AreaKind, ClassName, CommitInfo } from "@reporealm/shared";
import { create } from "zustand";
import { loadAudioPrefs, saveAudioPrefs } from "../audio/prefs.ts";
import type { CalendarEvent } from "../calendar/events.ts";
import { googleClientId } from "../calendar/google.ts";
import { loadSpookiness, saveSpookiness, type Spookiness } from "./prefs.ts";
import { loadCalendarPrefs, saveCalendarPrefs } from "../calendar/prefs.ts";

export type Panel =
  | { kind: "inspect"; id: string }
  | { kind: "card"; personId: string }
  /** The Realm_Map (Requirement 37). */
  | { kind: "map"; tab: "realm" | "people" | "company" | "bestiary" }
  /** A Crypt's Keeper (Requirement 50), by place: a repository, or a locked Portal's opaque id. */
  | { kind: "keeper"; place: string }
  /** A Headless_Horseman's or Mummy's pull requests (Requirement 43.5). */
  | { kind: "creature"; creature: "horseman" | "mummy"; pulls: CreatureRef[] }
  /** The Town_Crier (Requirement 46). */
  | { kind: "crier" }
  /** Gather people at a Spot (Requirement 41). */
  | { kind: "meet" }
  | { kind: "bounty" }
  | { kind: "settings" }
  | { kind: "emotes" }
  | { kind: "notices" }
  | { kind: "trophies" }
  | { kind: "leaderboard"; guildId: string }
  | { kind: "topic"; zoneId: string }
  | { kind: "almanac" }
  | { kind: "chat" }
  /** A Pillar or Gravestone: the file it stands for (Diff_View "Latest change"). */
  | { kind: "file"; repo: string; path: string; prop: "pillar" | "grave" }
  | null;

export interface Toast {
  id: number;
  text: string;
  icon: "ghost" | "gremlin" | "lich" | "spike" | "xp" | "familiar" | "flag" | "star" | "door" | "waystone" | "chat" | "dice" | "sun" | "moon" | "calendar" | "reminder" | "deadline";
  at: number;
  /** An Almanac entry the toast opens when clicked (calendar reminders). */
  open?: string;
}

export type CalendarStatus = "unconfigured" | "disconnected" | "connecting" | "connected" | "expired" | "error";

/** The Almanac's calendar (Requirement 36), in this browser's memory only. */
export interface CalendarState {
  /** `unconfigured`: no Google client ID in this build, so nobody can connect. */
  status: CalendarStatus;
  events: CalendarEvent[];
  /** The Player's own Google Calendar, or the Hollowmere demo calendar. */
  source: "google" | "demo";
  /** When the events were last read (epoch ms); null before the first read. */
  lastUpdated: number | null;
  /** Why connecting stopped, or what went wrong. */
  message: string | null;
}

export interface ChatMessage {
  id: number;
  channel: string;
  from: string;
  body: string;
  tone: "person" | "familiar" | "system";
}

export interface PermissionRequest {
  requestId: string;
  familiarName: string;
  title: string;
  kind: string;
  room: string;
  deadline: number;
}

export interface Encounter {
  personId: string;
  name: string;
  guild: string;
  cls: ClassName;
  appearance: Appearance;
}

export type ClockMode = "local" | "cycle" | "fixed";

export interface Settings {
  /** How haunted the world is drawn, kept on this device (`rr.spookiness`). */
  spookiness: Spookiness;
  encounters: boolean;
  shareLocation: boolean;
  names: boolean;
  /** local: follow this device's clock; cycle: a whole day every 4 minutes; fixed: `fixedHour`. */
  clock: ClockMode;
  fixedHour: number;
  /** Sound (0–1); these three are kept in localStorage (`rr.audio`). */
  musicVolume: number;
  effectsVolume: number;
  muted: boolean;
  /** Reminder and deadline toasts. The four calendar switches are kept in localStorage (`rr.calendar`). */
  calendarReminders: boolean;
  /** Enter the Sealed_Chamber while a Focus time event runs. */
  focusSeal: boolean;
  /** Share "busy until <time>" while a meeting runs, so others see "In a meeting until …" (Requirement 36.5; off by default). */
  shareBusy: boolean;
  /** Copy RepoRealm events and deadlines into the "RepoRealm" Google calendar (Requirement 36.7; off by default). */
  googleSync: boolean;
}

export interface VoiceUi {
  /** `joining` while the microphone prompt is open; `denied` when the browser refused it. */
  status: "off" | "joining" | "on" | "denied" | "error";
  muted: boolean;
  /** People connected or being connected. */
  peers: { id: string; name: string; state: string }[];
  message: string | null;
  /** The chosen microphone (`deviceId`, "" for the default); kept for this visit only. */
  device: string;
  /** Voice volume (0–1) for everyone you hear. */
  volume: number;
}

export interface DiceResult {
  itemKey: string;
  title: string;
  repo: string;
  size: "S" | "M" | "L";
  source: "issue" | "ghost";
  ref: string;
}

export interface HistoryUi {
  repo: string;
  commits: CommitInfo[] | null;
  /** The commit picked last (shown once its view arrives). */
  sha: string | null;
  /** The commit on screen and what its snapshot says. */
  view: { sha: string; date: number; message: string; snapshotSha?: string; hasEnemies: boolean } | null;
}

interface UiState {
  screen: "title" | "world" | "device";
  /** How the Player entered the world (set on the title screen). */
  entry: Entry | null;
  /** The signed-in Player, from `GET /api/me`. */
  me: Me | null;
  meStatus: "unknown" | "loading" | "signedOut" | "signedIn";
  /** A message for the title screen (sign-in problems, a refused Realm). */
  notice: string | null;
  areaId: string;
  areaKind: AreaKind;
  areaName: string;
  roomName: string;
  bannerKey: number;
  fading: boolean;
  hp: number;
  maxHp: number;
  xp: number;
  counts: { ghosts: number; gremlins: number; liches: number; spikes: number };
  panel: Panel;
  prompt: { label: string; key: string } | null;
  permission: PermissionRequest | null;
  encounter: Encounter | null;
  toasts: Toast[];
  chat: ChatMessage[];
  channel: string;
  chatFocus: boolean;
  settings: Settings;
  dice: DiceResult | null;
  claimed: string[];
  demoStep: number;
  /** The guided tour's step, or null when it isn't showing (Requirement 62). */
  tour: number | null;
  /** Time of day shown on the HUD clock. */
  hour: number;
  selfId: string;
  selfName: string;
  selfAppearance: Appearance;
  guildName: string;
  /** Join_Cards waiting for an answer, oldest first; one is shown at a time (Requirement 42.3). */
  cards: JoinCard[];
  /** Who could keep a Crypt, as the host last listed them. */
  keeperList: { repo: string; people: KeeperInfo[] } | null;
  /** Bumped when a Keeper changes, so an open panel asks again. */
  keeperTick: number;
  /** Counts changes of the company, so an open Company tab asks again. */
  companyTick: number;
  /** A new invite's code, in memory only and shown once. */
  invite: { code: string; guildName: string; login: string | null } | null;
  /** An Alliance proposal for a Guild this Player leads (Requirement 31.1). */
  alliance: AllianceProposal | null;
  /** The War_Room the Player stands in, if any. */
  warRoom: WarRoomInfo | null;
  /** A Blood_Moon_Hunt in this Area's Guild; `endsAt` in game seconds. */
  hunt: (Hunt & { endsAtLocal: number }) | null;
  /** Main is red in the Crypt the Player stands in (a Banshee, Requirement 43.3). */
  redMain: boolean;
  /** The Hall's Slack link, if its Guild set one. */
  slack: string;
  guildmasterOf: string[];
  guildSettings: { foyer: "open" | "knock" | "hidden"; openLabels: string[]; slack: string; leaderboard: boolean } | null;
  /** This Player opted in to the Guild leaderboard (Requirement 29.2). */
  onLeaderboard: boolean;
  /** Bumped when a Table topic changes, so seated UI re-renders. */
  topicTick: number;
  sealed: boolean;
  /** The current Hall's trophy wall. */
  trophies: string[];
  /** Which Realm the world is (`demo` or `gh-…`). */
  realmId: string;
  /** Where the world comes from: the Server, or the offline demo. */
  connection: "connecting" | "online" | "reconnecting" | "offline" | "expired";
  /** The History_Slider is open (plays the history track): set with `history`. */
  replaying: boolean;
  /** The History_Slider (Requirement 34): the Crypt, its commits (null while loading), and the commit shown. */
  history: HistoryUi | null;
  calendar: CalendarState;
  /** The Terminal_Stream being watched (Requirement 32); its output lives in `streamBus`, not here. */
  stream: Omit<StreamInfo, "backlog"> | null;
  /** Someone in this Room started streaming: offer to watch. */
  streamOffer: { streamId: string; byName: string } | null;
  /** The Diff_View open in this Player's Room (Requirement 33), shown to everyone there. */
  diff: DiffView | null;
  /** A Diff_View someone else opened that this Player hid. */
  diffHidden: string;
  /** A pull request's changed files, asked for by the Lich card (`files` null while loading). */
  diffFiles: { repo: string; pr: number; files: DiffFile[] | null } | null;
  /** Proximity voice (Requirement 25): this browser's side only; audio never goes through the store. */
  voice: VoiceUi;
  /** A private call (Requirement 65): with whom and since when (epoch ms), or null. */
  call: { withId: string; name: string; since: number } | null;
  set: (p: Partial<UiState>) => void;
  toast: (text: string, icon: Toast["icon"], open?: string) => void;
  say: (m: Omit<ChatMessage, "id">) => void;
  setSettings: (p: Partial<Settings>) => void;
}

let toastId = 1;
let chatId = 1;

export const useUi = create<UiState>((set) => ({
  screen: "title",
  entry: null,
  cards: [],
  redMain: false,
  keeperList: null,
  keeperTick: 0,
  companyTick: 0,
  invite: null,
  alliance: null,
  warRoom: null,
  hunt: null,
  slack: "",
  guildmasterOf: [],
  guildSettings: null,
  onLeaderboard: false,
  topicTick: 0,
  sealed: false,
  trophies: [],
  realmId: "demo",
  me: null,
  meStatus: "unknown",
  notice: null,
  areaId: "",
  areaKind: "hall",
  areaName: "",
  roomName: "",
  bannerKey: 0,
  fading: false,
  hp: 100,
  maxHp: 100,
  xp: 465,
  counts: { ghosts: 0, gremlins: 0, liches: 0, spikes: 0 },
  panel: null,
  prompt: null,
  permission: null,
  encounter: null,
  toasts: [],
  chat: [],
  channel: "",
  chatFocus: false,
  settings: { spookiness: loadSpookiness(), encounters: true, shareLocation: true, names: true, clock: "local", fixedHour: 21, ...loadAudioPrefs(), ...loadCalendarPrefs() },
  replaying: false,
  history: null,
  stream: null,
  streamOffer: null,
  diff: null,
  diffHidden: "",
  diffFiles: null,
  voice: { status: "off", muted: false, peers: [], message: null, device: "", volume: 1 },
  call: null,
  calendar: { status: googleClientId() ? "disconnected" : "unconfigured", events: [], source: "demo", lastUpdated: null, message: null },
  hour: 21,
  selfId: "",
  selfName: "",
  selfAppearance: { preset: "hero", cls: "ghost-hunter", seed: "hero" },
  guildName: "",
  connection: "connecting",
  dice: null,
  claimed: [],
  demoStep: 0,
  tour: null,
  set: (p) => set(p),
  toast: (text, icon, open) =>
    set((s) => ({ toasts: [...s.toasts.slice(-3), { id: toastId++, text, icon, at: performance.now(), ...(open ? { open } : {}) }] })),
  say: (m) => set((s) => ({ chat: [...s.chat.slice(-60), { ...m, id: chatId++ }] })),
  setSettings: (p) =>
    set((s) => {
      const settings = { ...s.settings, ...p };
      if ("musicVolume" in p || "effectsVolume" in p || "muted" in p) saveAudioPrefs(settings);
      if (p.spookiness) saveSpookiness(p.spookiness);
      if ("calendarReminders" in p || "focusSeal" in p || "shareBusy" in p || "googleSync" in p) saveCalendarPrefs(settings);
      return { settings };
    }),
}));
