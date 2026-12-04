/** Configuration defaults. Mirrors the table in the design document. */
export const CONFIG = {
  maxDepth: 3,
  staleDays: 90,

  tickHz: 60,
  broadcastHz: 20,
  /** An empty delta after this long without one, so a Client always notices a missed delta. */
  heartbeatMs: 1_000,

  graceMs: 30_000,
  claimTimeoutMs: 30 * 60_000,

  speed: 4.2,
  radius: 0.3,
  /** Extra distance a client may claim per input beyond speed × elapsed time. */
  moveSlack: 0.35,
  /** Server corrects the client when their positions differ by more than this (tiles). */
  snapDistance: 1.2,

  chatHistory: 50,
  chatMaxLen: 500,
  /** At most this many messages per Player in `chatWindowMs`. */
  chatBurst: 5,
  chatWindowMs: 10_000,
  inviteTtlMs: 2 * 60_000,
  flareTtlMs: 5 * 60_000,
  /** People one Meet may call (Requirement 41.1). */
  meetMaxPeople: 8,
  /** Two Players high-fiving each other within this window (and 1.5 tiles) get a joint high-five. */
  jointHighFiveMs: 3_000,
  noticeLimit: 30,

  /**
   * An open pull request without a review for this long has a Headless_Horseman (Requirement 43.1).
   * 0: every pull request waiting for its first review shows at once, so new ones are seen too.
   */
  reviewPeriodMs: 0,
  /** Creatures drawn at once (Requirement 43.6); the Realm_Map counts them all. */
  creaturesPerRoomMax: 3,
  horsemenPerHallMax: 1,
  /** The Town_Crier looks back this far (Requirement 46.1). */
  crierWindowMs: 24 * 60 * 60_000,
  /** A note posted to a Guild's notice board (Requirement 46.3). */
  noticeMaxLen: 500,
  /** How far ahead of its Player a Will_o_Wisp floats, along the path (Requirement 44.1). */
  wispLeadTiles: 3,

  playerMaxHp: 100,
  spikeDamage: 5,
  spikeTickMs: 500,

  XP_GHOST: 25,
  XP_PER_DAMAGE: 15,
  XP_GREMLIN: 40,
  XP_CHEST: 5,
  startingXp: 465,

  /** Loot (Requirement 30): a green default-branch commit gives its author a buff and leaves a chest. */
  lootBuffMs: 30 * 60_000,
  lootChestMs: 24 * 60 * 60_000,
  /** Leaderboard rows shown per Guild (Requirement 29). */
  leaderboardSize: 20,
  /** Busy sharing (Requirement 36.5): the furthest ahead a "busy until" time may be. */
  busyMaxMs: 24 * 60 * 60_000,

  encounterRange: 3,
  encounterClearRange: 4.2,
  encounterCooldownMs: 10 * 60_000,
  encounterEntryDelayMs: 3_600,

  knockTimeoutMs: 120_000,
  highFiveRange: 2.2,

  /** Proximity voice (Requirement 25): peers join within `voiceRadius` tiles and drop beyond `voiceDropRadius`. */
  voiceRadius: 10,
  voiceDropRadius: 11.5,
  voiceMaxPeers: 6,
  /** A private call (Requirement 65): asked within `callRange` tiles, ended beyond `callEndRange`; a request lasts `callAskMs`. */
  callRange: 3,
  callEndRange: 8,
  callAskMs: 30_000,

  forestEpochMs: 10 * 60_000,
  forestMaxCreatures: 12,
  openLabels: ["good first issue", "help wanted"],

  permissionTimeoutMs: 120_000,

  cycleSecondsPerDay: 240,

  guestTokenMs: 2 * 60 * 60_000,
  demoResetMs: 30 * 60_000,
} as const;
