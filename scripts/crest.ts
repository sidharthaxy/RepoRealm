// Renders the RepoRealm crest (drawn by the Sprite Forge, packages/client/src/forge/crest.ts)
// to PNG files for places that can't run code, such as the README.
//
//   pnpm crest [--out docs] [--scale 4]
//
// Writes crest.png (the full crest with its ribbon) and crest-icon.png (the 32 × 32 icon).
// Pixels are scaled up with nearest-neighbour sampling, so the art stays crisp.

import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { crc32, deflateSync } from "node:zlib";
import { crest, crestIcon, upscale } from "../packages/client/src/forge/crest.ts";
import type { PixelBuffer } from "../packages/client/src/forge/pixel.ts";

const arg = (name: string, fallback: string) => {
  const k = process.argv.indexOf(name);
  return k > 0 && process.argv[k + 1] ? process.argv[k + 1]! : fallback;
};

/** Encode a buffer as an 8-bit RGBA PNG. Its colours are already in ImageData byte order. */
function png(b: PixelBuffer): Buffer {
  const row = b.w * 4 + 1;
  const raw = Buffer.alloc(row * b.h);
  const bytes = Buffer.from(b.data.buffer, b.data.byteOffset, b.data.byteLength);
  for (let y = 0; y < b.h; y++) bytes.copy(raw, y * row + 1, y * b.w * 4, (y + 1) * b.w * 4);
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body) >>> 0);
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(b.w, 0);
  ihdr.writeUInt32BE(b.h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

const out = resolve(arg("--out", "docs"));
const k = Number(arg("--scale", "4"));
mkdirSync(out, { recursive: true });
writeFileSync(resolve(out, "crest.png"), png(upscale(crest(), k)));
writeFileSync(resolve(out, "crest-icon.png"), png(upscale(crestIcon(), k)));
console.log(`Wrote crest.png and crest-icon.png to ${out} at ${k}×`);
