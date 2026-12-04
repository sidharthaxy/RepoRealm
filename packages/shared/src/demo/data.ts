import type { Creatures } from "../domain/creatures.ts";
import type { CrierKind } from "../domain/crier.ts";
import type { HairStyle } from "../entities.ts";
import type { ClassName, RepoFile } from "../types.ts";

/** Fixed "now" for the Demo Realm, so layouts and Gravestones never change between visits. */
export const DEMO_NOW = Date.UTC(2026, 10, 29, 18, 0, 0);
const DAY = 86_400_000;
const recent = (d: number) => DEMO_NOW - d * DAY;

export interface DemoGuild {
  id: string;
  name: string;
  color: string;
  emblem: number;
  foyer: "open" | "knock" | "hidden";
  repos: string[];
  motto: string;
  trophies: string[];
  slack: string;
}

export const GUILDS: DemoGuild[] = [
  {
    id: "frontend",
    name: "Frontend",
    color: "#7e58ae",
    emblem: 1,
    foyer: "open",
    repos: ["hollowmere-api", "hollowmere-web"],
    motto: "We make the lanterns glow.",
    trophies: ["Lich Slayer · PR #31", "Blood Moon Hunt · 1st", "Clean Crypt · 7 days"],
    slack: "#team-frontend",
  },
  {
    id: "backend",
    name: "Backend",
    color: "#3e7244",
    emblem: 2,
    foyer: "open",
    repos: ["hollowmere-api"],
    motto: "Every request returns home.",
    trophies: ["Lich Slayer · PR #12", "Zero Ghosts · 3 days"],
    slack: "#team-backend",
  },
  {
    id: "platform",
    name: "Platform",
    color: "#c8401a",
    emblem: 3,
    foyer: "knock",
    repos: ["hollowmere-infra"],
    motto: "Keep the fires lit.",
    trophies: ["Blood Moon Hunt · 2nd", "Uptime Wardens"],
    slack: "#team-platform",
  },
  {
    id: "security",
    name: "Security",
    color: "#22408a",
    emblem: 0,
    foyer: "hidden",
    repos: [],
    motto: "",
    trophies: [],
    slack: "#team-security",
  },
];

export const REPO_COLORS: Record<string, string> = {
  "hollowmere-web": "#4aa0ff",
  "hollowmere-api": "#6ea23a",
  "hollowmere-infra": "#f07a22",
};

const f = (path: string, bytes: number, daysAgo: number): RepoFile => ({ path, bytes, lastModified: recent(daysAgo) });

export const REPOS: Record<string, RepoFile[]> = {
  "hollowmere-web": [
    f("README.md", 4200, 3),
    f("package.json", 1800, 2),
    f("vite.config.ts", 900, 40),
    f("index.html", 700, 120),
    f("src/main.tsx", 1200, 15),
    f("src/App.tsx", 6800, 4),
    f("src/components/CandleButton.tsx", 3400, 1),
    f("src/components/CandleButton.test.tsx", 2100, 1),
    f("src/components/Cauldron.tsx", 9800, 2),
    f("src/components/PumpkinCard.tsx", 4100, 9),
    f("src/components/Lantern.tsx", 2500, 130),
    f("src/routes/checkout.tsx", 12000, 1),
    f("src/routes/checkout.test.tsx", 5200, 1),
    f("src/routes/home.tsx", 3000, 22),
    f("src/lib/brew.ts", 7400, 5),
    f("src/lib/brew.test.ts", 3300, 5),
    f("src/lib/moon.ts", 1500, 200),
    f("tests/haunted-checkout.spec.ts", 6100, 2),
    f("tests/setup.ts", 800, 60),
    f("docs/legacy-spells.md", 9000, 400),
    f("docs/runbook.md", 3000, 150),
  ],
  "hollowmere-api": [
    f("README.md", 3000, 6),
    f("package.json", 1500, 3),
    f("src/server.ts", 5200, 3),
    f("src/routes/orders.ts", 8800, 1),
    f("src/routes/webhooks.ts", 7100, 4),
    f("src/auth/tokens.ts", 6400, 2),
    f("src/auth/tokens.test.ts", 4000, 2),
    f("src/db/schema.ts", 9100, 30),
    f("src/db/migrate.ts", 2000, 300),
    f("tests/orders.test.ts", 5000, 1),
  ],
  "hollowmere-infra": [
    f("README.md", 2000, 10),
    f("terraform/main.tf", 9000, 7),
    f("terraform/variables.tf", 2400, 100),
    f("k8s/web.yaml", 3100, 4),
    f("k8s/api.yaml", 3300, 4),
    f("scripts/deploy.sh", 1800, 200),
  ],
};

/** CODEOWNERS of the demo repositories; hollowmere-infra has none, so its Guildmaster keeps it. */
export const CODEOWNERS: Record<string, string> = {
  "hollowmere-web": "# The lanterns\n* @hollowmere/frontend @mira\n/docs/ @theo\n",
  "hollowmere-api": "* @rowan @juno\n",
};

export interface DemoPerson {
  id: string;
  name: string;
  cls: ClassName;
  guild: string;
  guildmaster?: boolean;
  tz: string;
  status: string;
  quest: string;
  questRepo: string;
  trophies: string[];
  hair: string;
  hairStyle: HairStyle;
  skin: number;
  /** XP from finished work, for the Demo_Realm's Guild leaderboards (Requirement 29). */
  xp?: number;
}

export const PEOPLE: DemoPerson[] = [
  { id: "mira", name: "Mira Vex", cls: "illusionist", guild: "frontend", guildmaster: true, tz: "Europe/Lisbon", status: "Reviewing the lantern redesign", quest: "Raid #44 · Moonlit theme", questRepo: "hollowmere-web", trophies: ["Lich Slayer ×3"], hair: "violet", hairStyle: "long", skin: 0, xp: 1240 },
  { id: "theo", name: "Theo Park", cls: "bard", guild: "frontend", tz: "Asia/Seoul", status: "Writing the release notes", quest: "Gremlin #34 · Lantern flickers in Safari", questRepo: "hollowmere-web", trophies: ["Blood Moon · 1st"], hair: "black", hairStyle: "swept", skin: 1, xp: 860 },
  { id: "ada", name: "Ada Quill", cls: "artificer", guild: "frontend", tz: "Europe/London", status: "Pairing on the checkout ghost", quest: "Ghost · checkout › rejects cursed coupons", questRepo: "hollowmere-web", trophies: ["Clean Crypt"], hair: "red", hairStyle: "bun", skin: 0, xp: 1015 },
  { id: "rowan", name: "Rowan Ash", cls: "warlock", guild: "backend", guildmaster: true, tz: "America/New_York", status: "On call this week", quest: "Raid #58 · Idempotent webhooks", questRepo: "hollowmere-api", trophies: ["Lich Slayer ×2"], hair: "white", hairStyle: "spiky", skin: 2, xp: 1380 },
  { id: "juno", name: "Juno Sato", cls: "oracle", guild: "backend", tz: "Asia/Kolkata", status: "Refactoring the auth crypt", quest: "Ghost · tokens › rejects revoked", questRepo: "hollowmere-api", trophies: ["Blood Moon · 2nd"], hair: "blue", hairStyle: "long", skin: 0, xp: 940 },
  { id: "bram", name: "Bram Holt", cls: "artificer", guild: "backend", tz: "Europe/Berlin", status: "Coffee first", quest: "Gremlin #57 · Retry webhook deliveries", questRepo: "hollowmere-api", trophies: [], hair: "brown", hairStyle: "curly", skin: 1, xp: 520 },
  { id: "sable", name: "Sable Okafor", cls: "ghost-hunter", guild: "platform", guildmaster: true, tz: "Africa/Lagos", status: "Migrating the cluster", quest: "Gremlin #8 · Rotate the TLS wards", questRepo: "hollowmere-infra", trophies: ["Uptime Warden"], hair: "black", hairStyle: "bun", skin: 3, xp: 1105 },
  { id: "iris", name: "Iris Lund", cls: "oracle", guild: "platform", tz: "Europe/Stockholm", status: "Sealed until 3 pm", quest: "On a quest", questRepo: "hollowmere-infra", trophies: [], hair: "blonde", hairStyle: "bob", skin: 0, xp: 760 },
  { id: "kip", name: "Kip Moreau", cls: "bard", guild: "platform", tz: "America/Montreal", status: "Ask me about Terraform", quest: "Spike trap · deploy.sh", questRepo: "hollowmere-infra", trophies: ["Clean Crypt"], hair: "pink", hairStyle: "pony", skin: 1, xp: 690 },
];

/**
 * The cast's meetings, so Guests see busy sharing (Requirement 36.5): Theo is in one for the
 * first 15 minutes of every half hour (UTC). Like a Player's, it is only "busy until".
 */
const DEMO_MEETINGS: Record<string, { everyMs: number; forMs: number }> = {
  theo: { everyMs: 30 * 60_000, forMs: 15 * 60_000 },
};

/** Until when a cast member is in a meeting at `now` (epoch ms), or null. Same input, same answer. */
export function demoBusyUntil(personId: string, now: number): number | null {
  const m = Object.hasOwn(DEMO_MEETINGS, personId) ? DEMO_MEETINGS[personId] : undefined;
  if (!m || !Number.isFinite(now)) return null;
  const start = now - (((now % m.everyMs) + m.everyMs) % m.everyMs);
  return now < start + m.forMs ? start + m.forMs : null;
}

export interface DemoGhost {
  repo: string;
  testId: string;
  testFile: string;
  message: string;
  claimant?: string;
}

export const GHOSTS: DemoGhost[] = [
  { repo: "hollowmere-web", testFile: "src/components/CandleButton.test.tsx", testId: "src/components/CandleButton.test.tsx > CandleButton > lights on hover", message: "AssertionError: expected 'lit' to be 'flicker'" },
  { repo: "hollowmere-web", testFile: "src/routes/checkout.test.tsx", testId: "src/routes/checkout.test.tsx > checkout > rejects cursed coupons", message: "AssertionError: expected 200 to be 403" },
  { repo: "hollowmere-web", testFile: "tests/haunted-checkout.spec.ts", testId: "tests/haunted-checkout.spec.ts > haunted checkout > survives midnight", message: "TimeoutError: waiting for 'Pay' exceeded 5000 ms" },
  { repo: "hollowmere-api", testFile: "src/auth/tokens.test.ts", testId: "src/auth/tokens.test.ts > tokens > rejects revoked", message: "AssertionError: expected true to be false" },
];

/** The failing test a "broken save" adds in the demo script. */
export const SCRIPTED_GHOST: DemoGhost = {
  repo: "hollowmere-web",
  testFile: "src/lib/brew.test.ts",
  testId: "src/lib/brew.test.ts > brew > steeps for three minutes",
  message: "AssertionError: expected 120 to be 180",
};

export interface DemoIssue {
  repo: string;
  number: number;
  title: string;
  labels: string[];
  room: string;
}

export const ISSUES: DemoIssue[] = [
  { repo: "hollowmere-web", number: 13, title: "Checkout breaks at midnight", labels: ["bug", "area:src/routes"], room: "src/routes" },
  { repo: "hollowmere-web", number: 21, title: "Fog too thick on mobile", labels: ["good first issue", "size:S"], room: "src/components" },
  { repo: "hollowmere-web", number: 34, title: "Lantern flickers in Safari", labels: ["help wanted", "size:M"], room: "src/components" },
  { repo: "hollowmere-web", number: 40, title: "Brew timer drifts by a second", labels: ["bug"], room: "src/lib" },
  { repo: "hollowmere-api", number: 57, title: "Retry webhook deliveries", labels: ["help wanted", "size:L"], room: "src/routes" },
  { repo: "hollowmere-api", number: 61, title: "Orders endpoint returns stale totals", labels: ["bug"], room: "src/routes" },
  { repo: "hollowmere-infra", number: 8, title: "Rotate the TLS wards", labels: ["good first issue", "size:S"], room: "terraform" },
  // The Pumpkin Spice Checkout War_Room's board (label `war-room`, Requirement 31.6).
  { repo: "hollowmere-web", number: 47, title: "Spice discount shows before tax", labels: ["war-room", "size:S"], room: "src/routes" },
  { repo: "hollowmere-api", number: 64, title: "Checkout totals ignore pumpkin coupons", labels: ["war-room", "bug", "size:M"], room: "src/routes" },
];

/** The Demo_Realm's manual Alliance between Frontend and Backend, with its War_Room (Requirement 31.6). */
export const DEMO_ALLIANCES: readonly { id: string; name: string; guilds: readonly [string, string]; label?: string }[] = [{ id: "pumpkin-spice", name: "Pumpkin Spice Checkout", guilds: ["frontend", "backend"], label: "war-room" }];

export const LINT: { repo: string; file: string; errors: number; room: string }[] = [
  { repo: "hollowmere-web", file: "src/components/Cauldron.tsx", errors: 3, room: "src/components" },
  { repo: "hollowmere-web", file: "src/lib/brew.ts", errors: 1, room: "src/lib" },
  { repo: "hollowmere-infra", file: "scripts/deploy.sh", errors: 2, room: "scripts" },
];

export interface DemoPr {
  repo: string;
  number: number;
  title: string;
  failing: string[];
}

export const PRS: DemoPr[] = [
  {
    repo: "hollowmere-web",
    number: 42,
    title: "Add pumpkin spice checkout",
    failing: [
      "src/routes/checkout.test.tsx > checkout > applies spice discount",
      "src/routes/checkout.test.tsx > checkout > rounds to the nearest copper",
      "src/routes/checkout.test.tsx > checkout > rejects cursed coupons",
      "tests/haunted-checkout.spec.ts > haunted checkout > survives midnight",
    ],
  },
];

/** The Demo_Realm's creatures (Requirement 43.8): a stalled review, a dependency update, and a red main. */
export const DEMO_CREATURES: Record<string, Creatures> = {
  "hollowmere-web": { horsemen: [{ pr: 44, title: "Moonlit theme", url: "" }], mummies: [{ pr: 46, title: "Bump candlewick from 3.1.0 to 3.2.4", url: "" }], banshee: false },
  "hollowmere-api": { horsemen: [], mummies: [], banshee: true },
};

/** Yesterday in the Demo_Realm, for the Town_Crier (Requirement 46). */
export const DEMO_CRIER: readonly { repo: string; kind: CrierKind; hoursAgo: number }[] = [
  { repo: "hollowmere-web", kind: "ghost-risen", hoursAgo: 20 },
  { repo: "hollowmere-web", kind: "ghost-risen", hoursAgo: 9 },
  { repo: "hollowmere-web", kind: "ghost-risen", hoursAgo: 3 },
  { repo: "hollowmere-web", kind: "ghost-banished", hoursAgo: 8 },
  { repo: "hollowmere-web", kind: "gremlin-opened", hoursAgo: 14 },
  { repo: "hollowmere-web", kind: "lich-summoned", hoursAgo: 5 },
  { repo: "hollowmere-api", kind: "ghost-risen", hoursAgo: 11 },
  { repo: "hollowmere-api", kind: "ghost-banished", hoursAgo: 10 },
  { repo: "hollowmere-api", kind: "gremlin-closed", hoursAgo: 6 },
  { repo: "hollowmere-infra", kind: "gremlin-opened", hoursAgo: 2 },
];

/** The Demo_Realm's resident characters, by entity id. */
export const RESIDENTS: Record<string, string> = {
  moss: "Old Moss",
  hazel: "Hazel the Hedge Witch",
  morwen: "Morwen of the Wood",
};

/** Every Area of the Demo_Realm, for tests and tools. */
export function demoAreaIds(): string[] {
  return ["tavern:demo", ...GUILDS.flatMap((g) => [`hall:${g.id}`, `forest:${g.id}`]), ...Object.keys(REPOS).map((r) => `crypt:${r}`), ...DEMO_ALLIANCES.map((a) => `warroom:${a.id}`)];
}
