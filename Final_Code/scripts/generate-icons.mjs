// Generates the PrudenceMoney icon set (PNG) without external tools:
// a deep-green tile with three rising white bars and a gold baseline.
// Usage: node scripts/generate-icons.mjs
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const GREEN = [0x1f, 0x4d, 0x3f, 255];
const WHITE = [255, 255, 255, 255];
const GOLD = [0xc9, 0xa8, 0x6a, 255];
const CLEAR = [0, 0, 0, 0];

function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

function png(size, pixel) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      // 2x2 supersampling for smooth edges
      let acc = [0, 0, 0, 0];
      for (const [dx, dy] of [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]]) {
        const p = pixel((x + dx) / size, (y + dy) / size);
        acc = acc.map((v, i) => v + (i < 3 ? p[i] * p[3] : p[3]));
      }
      const a = acc[3] / 4;
      const o = y * (size * 4 + 1) + 1 + x * 4;
      raw[o] = a ? Math.round(acc[0] / acc[3]) : 0;
      raw[o + 1] = a ? Math.round(acc[1] / acc[3]) : 0;
      raw[o + 2] = a ? Math.round(acc[2] / acc[3]) : 0;
      raw[o + 3] = Math.round(a);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const inRoundRect = (u, v, x0, y0, x1, y1, r) => {
  if (u < x0 || u > x1 || v < y0 || v > y1) return false;
  const cx = Math.min(Math.max(u, x0 + r), x1 - r);
  const cy = Math.min(Math.max(v, y0 + r), y1 - r);
  return (u - cx) ** 2 + (v - cy) ** 2 <= r * r;
};

/** The mark in a unit box: bars + baseline. `scale` shrinks it about the centre. */
function mark(u, v, scale, fg, accent) {
  const s = (t) => 0.5 + (t - 0.5) / scale;
  const U = s(u), V = s(v);
  const bars = [[0.27, 0.56], [0.44, 0.42], [0.61, 0.28]];
  for (const [x, top] of bars) if (inRoundRect(U, V, x, top, x + 0.12, 0.72, 0.025)) return fg;
  if (inRoundRect(U, V, 0.25, 0.77, 0.75, 0.8, 0.015)) return accent;
  return null;
}

const icon = (u, v) => (inRoundRect(u, v, 0, 0, 1, 1, 0.22) ? mark(u, v, 1, WHITE, GOLD) ?? GREEN : CLEAR);
const fullIcon = (u, v) => mark(u, v, 1, WHITE, GOLD) ?? GREEN; // Play-store style square
const foreground = (u, v) => mark(u, v, 0.62, WHITE, GOLD) ?? CLEAR; // adaptive icon safe zone
const background = () => GREEN;
const monochrome = (u, v) => mark(u, v, 0.62, WHITE, WHITE) ?? CLEAR;
const splash = (u, v) => mark(u, v, 1, WHITE, GOLD) ?? CLEAR;
const notification = (u, v) => mark(u, v, 0.85, WHITE, WHITE) ?? CLEAR;

writeFileSync('assets/icon.png', png(1024, fullIcon));
writeFileSync('assets/android-icon-foreground.png', png(512, foreground));
writeFileSync('assets/android-icon-background.png', png(512, background));
writeFileSync('assets/android-icon-monochrome.png', png(512, monochrome));
writeFileSync('assets/splash-icon.png', png(512, splash));
writeFileSync('assets/notification-icon.png', png(96, notification));
writeFileSync('assets/favicon.png', png(48, icon));
console.log('Icons written to assets/');
