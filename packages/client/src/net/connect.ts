import type { SourceHandlers, WorldSource } from "./source.ts";

/** The Server to use: `VITE_SERVER_URL` when set; the local dev Server in development. */
export function serverUrl(): string | null {
  const configured = import.meta.env.VITE_SERVER_URL as string | undefined;
  if (configured) return configured.replace(/\/$/, "");
  if (import.meta.env.DEV) return "http://localhost:8787";
  return null;
}

/**
 * Connect to the Server, or fall back to the offline demo when it can't be reached within
 * 4 seconds (or `?offline=1` is in the URL). Both sources are loaded on demand so neither
 * socket.io nor the local simulation weighs down the title screen.
 */
export async function connectWorld(h: SourceHandlers): Promise<WorldSource> {
  const params = new URLSearchParams(location.search);
  const url = serverUrl();
  if (url && params.get("offline") !== "1") {
    const { ServerSource } = await import("./server.ts");
    const server = new ServerSource(url);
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
