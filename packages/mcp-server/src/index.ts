import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createServer, type Forward } from "./server.ts";

/**
 * Entry point: `reporealm-mcp` over stdio. Server and token come from `RR_SERVER_URL` and
 * `RR_TOKEN`, or from the credentials `rr login` saved. Logs go to stderr; stdout is the protocol.
 */

interface Credentials {
  current?: string;
  profiles?: Record<string, { token?: string }>;
}

export async function resolve(env: NodeJS.ProcessEnv = process.env): Promise<{ server: string; token: string | null }> {
  let creds: Credentials = {};
  try {
    creds = JSON.parse(await readFile(join(env.XDG_CONFIG_HOME || join(homedir(), ".config"), "reporealm", "credentials.json"), "utf8")) as Credentials;
  } catch {
    /* not logged in yet */
  }
  const server = (env.RR_SERVER_URL ?? creds.current ?? "http://localhost:8787").trim().replace(/\/+$/, "");
  return { server, token: env.RR_TOKEN || creds.profiles?.[server]?.token || null };
}

export function httpForward(server: string, token: string | null, fetchImpl: typeof fetch = fetch): Forward {
  return async (tool, args) => {
    if (!token) return { status: 401, body: { error: { code: "unauthorized", message: "Not logged in. Run `pnpm rr login`, or set RR_TOKEN." } } };
    const res = await fetchImpl(`${server}/api/mcp/${tool}`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify(args),
      signal: AbortSignal.timeout(10_000),
    });
    let body: unknown = null;
    try {
      body = await res.json();
    } catch {
      /* empty or non-JSON body */
    }
    return { status: res.status, body };
  };
}

async function main(): Promise<void> {
  const { server, token } = await resolve();
  if (!token) process.stderr.write("reporealm-mcp: no Repo_Token found; tools will ask you to run `pnpm rr login`.\n");
  await createServer(httpForward(server, token)).connect(new StdioServerTransport());
}

if (process.argv[1]?.endsWith("index.ts")) {
  main().catch((err) => {
    process.stderr.write(`reporealm-mcp: ${(err as Error).message}\n`);
    process.exit(1);
  });
}
