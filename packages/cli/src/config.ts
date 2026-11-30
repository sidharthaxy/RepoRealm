import { chmod, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

/**
 * Credentials live in the user's config directory, readable only by them:
 * `$XDG_CONFIG_HOME/reporealm/credentials.json` (default `~/.config/...`).
 * CI uses `RR_TOKEN` and `RR_SERVER_URL` instead.
 */

export interface Profile {
  token: string;
  realmId: string;
  realmName: string;
}

export interface Credentials {
  current?: string;
  profiles: Record<string, Profile>;
}

export const DEFAULT_SERVER = "http://localhost:8787";

export function credentialsPath(env: NodeJS.ProcessEnv = process.env): string {
  const base = env.XDG_CONFIG_HOME || join(homedir(), ".config");
  return join(base, "reporealm", "credentials.json");
}

export async function readCredentials(path = credentialsPath()): Promise<Credentials> {
  try {
    const c = JSON.parse(await readFile(path, "utf8")) as Credentials;
    return { current: c.current, profiles: c.profiles ?? {} };
  } catch {
    return { profiles: {} };
  }
}

export async function writeCredentials(c: Credentials, path = credentialsPath()): Promise<void> {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  const tmp = `${path}.${process.pid}.tmp`;
  await writeFile(tmp, JSON.stringify(c, null, 2) + "\n", { mode: 0o600 });
  await rename(tmp, path);
  await chmod(path, 0o600);
}

export function normalizeServer(url: string): string {
  return url.trim().replace(/\/+$/, "");
}

/** The server and token to use: flags, then environment, then the saved profile. */
export async function resolveAuth(opts: { server?: string; env?: NodeJS.ProcessEnv; path?: string }): Promise<{ server: string; token: string | null; realmName?: string }> {
  const env = opts.env ?? process.env;
  const creds = await readCredentials(opts.path);
  const server = normalizeServer(opts.server ?? env.RR_SERVER_URL ?? creds.current ?? DEFAULT_SERVER);
  if (env.RR_TOKEN) return { server, token: env.RR_TOKEN };
  const p = creds.profiles[server];
  return { server, token: p?.token ?? null, realmName: p?.realmName };
}
