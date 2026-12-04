import { z } from "zod";

/**
 * Server configuration from environment variables, validated at start-up. Secrets come
 * only from the environment; nothing secret is ever logged.
 */
const optional = z
  .string()
  .optional()
  .transform((v) => (v && v.trim() ? v.trim() : undefined));

const EnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(8787),
  /** Comma-separated list of allowed browser origins, e.g. the Vercel URL. The first is where sign-in returns. */
  CLIENT_ORIGIN: z.string().default("http://localhost:5173"),
  /** This server's public URL, for the GitHub sign-in callback. */
  SERVER_URL: z.string().url().default("http://localhost:8787"),
  /** Signs session and guest tokens (at least 32 characters). Required in production, with a GitHub App, or with a database that isn't local. */
  JWT_SECRET: z.string().min(32).optional(),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  /** PostgreSQL. Without it the server runs the Demo_Realm only. */
  DATABASE_URL: optional,
  /** Where repository mirrors live (default: a temporary directory). */
  MIRROR_DIR: optional,
  GITHUB_APP_ID: optional,
  GITHUB_APP_SLUG: optional,
  GITHUB_APP_CLIENT_ID: optional,
  GITHUB_APP_CLIENT_SECRET: optional,
  GITHUB_APP_PRIVATE_KEY: optional,
  GITHUB_WEBHOOK_SECRET: optional,
  /** "1" to use the bundled fixture organization instead of GitHub (tests and offline development). */
  GITHUB_FIXTURE: optional,
  /** Who the next fixture sign-in is (default mira; `nia` is outside the organization). */
  GITHUB_FIXTURE_LOGIN: optional,
  /** Sign in with Google (Requirement 56): a Web OAuth client. Without both, the button is hidden. */
  GOOGLE_CLIENT_ID: optional,
  GOOGLE_CLIENT_SECRET: optional,
  /** "1" for a pretend Google account in local tests. */
  GOOGLE_FIXTURE: optional,
  /**
   * How a new Realm decides who enters a Crypt (Requirement 60): "company" (default: the App reads
   * the code and Projects decide) or "github" (GitHub teams and each person's GitHub access).
   */
  ACCESS_MODE: z.enum(["company", "github"]).optional(),
  /**
   * Proximity voice relay (Requirement 25.2): comma-separated `turn:`/`turns:` URLs and the
   * shared secret for time-limited TURN REST credentials. Without both, voice uses STUN only.
   */
  TURN_URLS: optional,
  TURN_SECRET: optional,
});

export interface GitHubAppEnv {
  appId: string;
  slug: string;
  clientId: string;
  clientSecret: string;
  privateKey: string;
  webhookSecret: string;
}

export type Env = Omit<z.infer<typeof EnvSchema>, "JWT_SECRET"> & {
  JWT_SECRET: string;
  origins: string[];
  /** Where sign-in sends the browser back to. */
  clientUrl: string;
  github: GitHubAppEnv | null;
  githubFixture: boolean;
  /** Sign in with Google, when configured. */
  google: { clientId: string; clientSecret: string } | null;
  googleFixture: boolean;
  /** Verifies webhook signatures (the App's secret; fixture mode may set one alone). */
  webhookSecret: string | null;
};

/** Whether a PostgreSQL URL points at this machine: a loopback host or a local Unix socket. */
export function isLocalDatabase(url: string): boolean {
  const local = (h: string) => h === "localhost" || h === "::1" || /^127(\.\d{1,3}){3}$/.test(h);
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^\[|\]$/g, "");
    if (host) return local(host);
    // postgresql:///db?host=/tmp is a Unix socket on this machine.
    const socket = u.searchParams.get("host") ?? "";
    return socket === "" || socket.startsWith("/") || local(socket);
  } catch {
    return false;
  }
}

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = EnvSchema.safeParse(source);
  if (!parsed.success) {
    const fields = parsed.error.issues.map((i) => i.path.join(".")).join(", ");
    throw new Error(`Invalid server environment: ${fields}`);
  }
  const env = parsed.data;
  const origins = env.CLIENT_ORIGIN.split(",").map((s) => s.trim().replace(/\/$/, "")).filter(Boolean);
  const keys = [env.GITHUB_APP_ID, env.GITHUB_APP_SLUG, env.GITHUB_APP_CLIENT_ID, env.GITHUB_APP_CLIENT_SECRET, env.GITHUB_APP_PRIVATE_KEY, env.GITHUB_WEBHOOK_SECRET];
  const someSet = keys.some(Boolean);
  const allSet = keys.every(Boolean);
  const fixtureMode = env.GITHUB_FIXTURE === "1";
  // Fixture mode may set just GITHUB_WEBHOOK_SECRET (to exercise the webhook endpoint).
  if (someSet && !allSet && !fixtureMode) {
    const missing = ["GITHUB_APP_ID", "GITHUB_APP_SLUG", "GITHUB_APP_CLIENT_ID", "GITHUB_APP_CLIENT_SECRET", "GITHUB_APP_PRIVATE_KEY", "GITHUB_WEBHOOK_SECRET"].filter((_, k) => !keys[k]);
    throw new Error(`GitHub App settings are incomplete; missing ${missing.join(", ")}.`);
  }
  const github: GitHubAppEnv | null = allSet
    ? {
        appId: env.GITHUB_APP_ID!,
        slug: env.GITHUB_APP_SLUG!,
        clientId: env.GITHUB_APP_CLIENT_ID!,
        clientSecret: env.GITHUB_APP_CLIENT_SECRET!,
        // Hosts store multi-line keys with literal "\n".
        privateKey: env.GITHUB_APP_PRIVATE_KEY!.replace(/\\n/g, "\n"),
        webhookSecret: env.GITHUB_WEBHOOK_SECRET!,
      }
    : null;
  const githubFixture = env.GITHUB_FIXTURE === "1";
  if (githubFixture && env.NODE_ENV === "production") throw new Error("GITHUB_FIXTURE cannot be used in production.");
  if (env.GOOGLE_FIXTURE === "1" && env.NODE_ENV === "production") throw new Error("GOOGLE_FIXTURE cannot be used in production.");
  const google = env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET ? { clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET } : null;
  // Sessions signed with a key anyone can read would let anyone sign in as anyone: a real key
  // is needed in production, with a GitHub App, or with a database that isn't on this machine.
  const why = env.NODE_ENV === "production" ? "in production" : github ? "when a GitHub App is configured" : env.DATABASE_URL && !isLocalDatabase(env.DATABASE_URL) ? "when DATABASE_URL isn't on this machine" : null;
  if (why && !env.JWT_SECRET) throw new Error(`JWT_SECRET must be set ${why} (at least 32 characters).`);
  // Local development and tests (fixture GitHub, local database) get a fixed, obviously non-secret key.
  const JWT_SECRET = env.JWT_SECRET ?? "dev-only-secret-do-not-use-in-production-0000";
  return { ...env, JWT_SECRET, origins, clientUrl: origins[0] ?? "http://localhost:5173", github, google, googleFixture: env.GOOGLE_FIXTURE === "1", githubFixture, webhookSecret: github?.webhookSecret ?? env.GITHUB_WEBHOOK_SECRET ?? null };
}
