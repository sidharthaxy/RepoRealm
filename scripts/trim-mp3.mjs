#!/usr/bin/env node
/**
 * Keep the first N seconds of an MP3 by cutting at a frame boundary (no re-encoding).
 * Drops any ID3v2 tag and a Xing/Info header frame (its frame count would be wrong after the cut).
 *
 *   node scripts/trim-mp3.mjs <in.mp3> <out.mp3> [seconds=5]
 */
import { readFileSync, writeFileSync } from "node:fs";

const [input, output, secondsArg = "5"] = process.argv.slice(2);
if (!input || !output) {
  console.error("usage: node scripts/trim-mp3.mjs <in.mp3> <out.mp3> [seconds=5]");
  process.exit(1);
}
const seconds = Number(secondsArg);
if (!(seconds > 0)) throw new Error(`bad seconds: ${secondsArg}`);

const buf = readFileSync(input);

// Kilobits per second by [version is MPEG1][bitrate index], Layer III.
const BITRATES = { 1: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320], 2: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160] };
const RATES = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] };

/** Parse a Layer III frame header at `o`, or null. */
function frameAt(o) {
  if (o + 4 > buf.length || buf[o] !== 0xff || (buf[o + 1] & 0xe0) !== 0xe0) return null;
  const version = (buf[o + 1] >> 3) & 3; // 3 = MPEG1, 2 = MPEG2, 0 = MPEG2.5
  const layer = (buf[o + 1] >> 1) & 3; // 1 = Layer III
  const br = (buf[o + 2] >> 4) & 15;
  const sr = (buf[o + 2] >> 2) & 3;
  const pad = (buf[o + 2] >> 1) & 1;
  if (version === 1 || layer !== 1 || br === 0 || br === 15 || sr === 3) return null;
  const mpeg1 = version === 3;
  const kbps = BITRATES[mpeg1 ? 1 : 2][br];
  const rate = RATES[version][sr];
  const samples = mpeg1 ? 1152 : 576;
  const length = Math.floor(((mpeg1 ? 144 : 72) * kbps * 1000) / rate) + pad;
  const mono = ((buf[o + 3] >> 6) & 3) === 3;
  return { length, rate, samples, mpeg1, mono };
}

let start = 0;
if (buf.subarray(0, 3).toString("latin1") === "ID3") {
  const size = ((buf[6] & 0x7f) << 21) | ((buf[7] & 0x7f) << 14) | ((buf[8] & 0x7f) << 7) | (buf[9] & 0x7f);
  const footer = buf[5] & 0x10 ? 10 : 0;
  start = 10 + size + footer;
}
// Find the first frame whose next frame also parses (avoids false syncs).
let o = start;
while (o < buf.length) {
  const f = frameAt(o);
  if (f && frameAt(o + f.length)) break;
  o++;
}
const first = frameAt(o);
if (!first) throw new Error("no MPEG Layer III frames found");

// Skip a Xing/Info/VBRI header frame.
const sideInfo = first.mpeg1 ? (first.mono ? 17 : 32) : first.mono ? 9 : 17;
const tag = buf.subarray(o + 4 + sideInfo, o + 8 + sideInfo).toString("latin1");
const vbri = buf.subarray(o + 36, o + 40).toString("latin1");
if (tag === "Xing" || tag === "Info" || vbri === "VBRI") o += first.length;

const want = Math.ceil((seconds * first.rate) / first.samples);
const begin = o;
let frames = 0;
while (frames < want) {
  const f = frameAt(o);
  if (!f) break;
  o += f.length;
  frames++;
}
writeFileSync(output, buf.subarray(begin, o));
console.log(`${output}: ${frames} frames, ${((frames * first.samples) / first.rate).toFixed(3)} s, ${o - begin} bytes`);
