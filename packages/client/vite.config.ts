import { createReadStream, existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

/** Repo-root `assets/audio/music/*.mp3`, served at `/audio/music/` with an `index.json` of what exists. */
const MUSIC_DIR = fileURLToPath(new URL("../../assets/audio/music/", import.meta.url));
const MUSIC_URL = "/audio/music/";
const TRACK_FILE = /^[a-z0-9-]+\.mp3$/;

function musicFiles(): string[] {
  if (!existsSync(MUSIC_DIR)) return [];
  return readdirSync(MUSIC_DIR).filter((f) => TRACK_FILE.test(f) && statSync(join(MUSIC_DIR, f)).isFile());
}

const manifest = () => JSON.stringify({ tracks: musicFiles().map((f) => f.slice(0, -4)) });

function music(): Plugin {
  return {
    name: "reporealm-music",
    configureServer(server) {
      server.middlewares.use(MUSIC_URL, (req, res, next) => {
        if (req.method !== "GET" && req.method !== "HEAD") return next();
        const name = (req.url ?? "").split("?")[0]!.replace(/^\//, "");
        if (name === "index.json") {
          res.setHeader("Content-Type", "application/json");
          res.setHeader("Cache-Control", "no-cache");
          res.end(req.method === "HEAD" ? undefined : manifest());
          return;
        }
        if (!TRACK_FILE.test(name) || !musicFiles().includes(name)) return next();
        const file = join(MUSIC_DIR, name);
        const size = statSync(file).size;
        res.setHeader("Content-Type", "audio/mpeg");
        res.setHeader("Accept-Ranges", "bytes");
        // Streamed <audio> asks for byte ranges (to seek and loop); answer them like a static host.
        const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? "");
        let start = 0;
        let end = size - 1;
        if (range && (range[1] || range[2])) {
          start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
          end = range[1] && range[2] ? Math.min(size - 1, Number(range[2])) : size - 1;
          if (start > end || start >= size) {
            res.statusCode = 416;
            res.setHeader("Content-Range", `bytes */${size}`);
            return void res.end();
          }
          res.statusCode = 206;
          res.setHeader("Content-Range", `bytes ${start}-${end}/${size}`);
        }
        res.setHeader("Content-Length", String(end - start + 1));
        if (req.method === "HEAD") return void res.end();
        createReadStream(file, { start, end }).pipe(res);
      });
    },
    generateBundle() {
      for (const f of musicFiles()) this.emitFile({ type: "asset", fileName: `audio/music/${f}`, source: readFileSync(join(MUSIC_DIR, f)) });
      this.emitFile({ type: "asset", fileName: "audio/music/index.json", source: manifest() });
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), music()],
  server: {
    port: 5173,
    fs: { allow: ["../.."] },
    // Sharing a local run through one tunnel (VS Code port forwarding, `*.devtunnels.ms`): the dev
    // server passes the Server's paths on to localhost:8787, so a teammate needs only this address.
    // Set VITE_SERVER_URL (client) and SERVER_URL / CLIENT_ORIGIN (server) to the tunnel address.
    allowedHosts: [".devtunnels.ms"],
    proxy: Object.fromEntries(
      ["/api", "/auth", "/healthz", "/mcp", "/setup", "/webhooks", "/socket.io"].map((path) => [
        path,
        { target: "http://localhost:8787", ws: path === "/socket.io" },
      ]),
    ),
  },
});
