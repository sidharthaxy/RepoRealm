import { z } from "zod";

/**
 * Server configuration from environment variables, validated at start-up. Secrets come
 * only from the environment; nothing secret is ever logged.
 */
const EnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(8787),
  /** Comma-separated list of allowed browser origins, e.g. the Vercel URL. */
  CLIENT_ORIGIN: z.string().default("http://localhost:5173"),
  /** Signs session and guest tokens. Required in production (at least 32 characters). */
  JWT_SECRET: z.string().min(32).optional(),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
});

export type Env = z.infer<typeof EnvSchema> & { JWT_SECRET: string; origins: string[] };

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
  return { ...env, JWT_SECRET, origins };
}
