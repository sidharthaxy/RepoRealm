import type { SourceHandlers, WorldSource } from "./source.ts";

/** The Server to use: `VITE_SERVER_URL` when set; the local dev Server in development. */
export function serverUrl(): string | null {
  const configured = import.meta.env.VITE_SERVER_URL as string | undefined;
  if (configured) return configured.replace(/\/$/, "");
  if (import.meta.env.DEV) return "http://localhost:8787";
  return null;
}

/** Who is entering: a Guest (the Demo_Realm) or a signed-in Player (one of their Realms). */
export type Entry = { kind: "guest" } | { kind: "player"; realmId: string; token: string };

export const sameEntry = (a: Entry | null, b: Entry | null) =>
  !!a && !!b && a.kind === b.kind && (a.kind === "guest" || (b.kind === "player" && a.realmId === b.realmId && a.token === b.token));

/**
 * Connect to the Server. Guests fall back to the offline demo when it can't be reached
 * within 4 seconds (or `?offline=1` is in the URL); signed-in Players have no fallback.
 * Both sources load on demand so neither weighs down the title screen.
 */
/** How long a signed-in Player waits for their Realm before being told the server isn't reachable. */
export const PLAYER_CONNECT_MS = 90_000;

export async function connectWorld(h: SourceHandlers, entry: Entry): Promise<WorldSource> {
  const params = new URLSearchParams(location.search);
  const url = serverUrl();
  if (entry.kind === "player") {
    if (!url) throw new Error("No RepoRealm server is configured.");
    const { ServerSource } = await import("./server.ts");
    const server = new ServerSource(url, entry);
    try {
      // A signed-in Player has no offline copy to fall back on, and a sleeping free-tier server or a
      // Realm loading from a distant database can take a while: wait, rather than give up.
      await server.start(h, PLAYER_CONNECT_MS);
      return server;
    } catch (err) {
      server.stop();
      throw err;
    }
  }
  if (url && params.get("offline") !== "1") {
    const { ServerSource } = await import("./server.ts");
    const server = new ServerSource(url, entry);
    try {
      await server.start(h);
      return server;
    } catch (err) {
      console.warn("[world] server unreachable, using the offline demo:", err);
      server.stop();
    }
  }
  const { LocalSource } = await import("./local.ts");
  const local = new LocalSource();
  await local.start(h);
  return local;
}
