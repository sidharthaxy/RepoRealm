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
  /** Signs session and guest tokens. Required in production (at least 32 characters). */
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
  /** Verifies webhook signatures (the App's secret; fixture mode may set one alone). */
  webhookSecret: string | null;
};

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = EnvSchema.safeParse(source);
  if (!parsed.success) {
    const fields = parsed.error.issues.map((i) => i.path.join(".")).join(", ");
    throw new Error(`Invalid server environment: ${fields}`);
  }
  const env = parsed.data;
  if (env.NODE_ENV === "production" && !env.JWT_SECRET) throw new Error("JWT_SECRET must be set in production (at least 32 characters).");
  // Development and tests get a fixed, obviously non-secret key.
  const JWT_SECRET = env.JWT_SECRET ?? "dev-only-secret-do-not-use-in-production-0000";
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
  return { ...env, JWT_SECRET, origins, clientUrl: origins[0] ?? "http://localhost:5173", github, githubFixture, webhookSecret: github?.webhookSecret ?? env.GITHUB_WEBHOOK_SECRET ?? null };
}
