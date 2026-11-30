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

  playerMaxHp: 100,
  spikeDamage: 5,
  spikeTickMs: 500,

  XP_GHOST: 25,
  XP_PER_DAMAGE: 15,
  XP_GREMLIN: 40,
  XP_CHEST: 5,
  startingXp: 465,

  encounterRange: 2.1,
  encounterClearRange: 3.4,
  encounterCooldownMs: 90_000,
  encounterEntryDelayMs: 3_600,

  knockTimeoutMs: 120_000,
  highFiveRange: 2.2,

  forestEpochMs: 10 * 60_000,
  forestMaxCreatures: 12,
  openLabels: ["good first issue", "help wanted"],

  permissionTimeoutMs: 120_000,
  familiarIdleMs: 10 * 60_000,

  cycleSecondsPerDay: 240,

  guestTokenMs: 2 * 60 * 60_000,
  demoResetMs: 30 * 60_000,
} as const;
