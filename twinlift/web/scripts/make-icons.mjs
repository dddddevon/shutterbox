// Writes icon-192.png and icon-512.png (blue rounded square with a white pulse line)
// using only Node built-ins (zlib for PNG compression), so no image library is needed.
import { deflateSync } from "node:zlib";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };

// Pulse polyline in a 512 grid (same as icon.svg).
const pts = [[96, 272], [168, 272], [208, 152], [296, 368], [336, 272], [416, 272]];
function distToSeg(px, py, [ax, ay], [bx, by]) {
  const dx = bx - ax, dy = by - ay; const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}
function make(size) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const s = 512 / size, r = 112;
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const X = (x + 0.5) * s, Y = (y + 0.5) * s;
      const cx = Math.min(Math.max(X, r), 512 - r), cy = Math.min(Math.max(Y, r), 512 - r);
      const inside = Math.hypot(X - cx, Y - cy) <= r;
      let d = Infinity; for (let i = 0; i < pts.length - 1; i++) d = Math.min(d, distToSeg(X, Y, pts[i], pts[i + 1]));
      const line = d <= 20;
      const o = y * (size * 4 + 1) + 1 + x * 4;
      if (!inside) { raw[o + 3] = 0; continue; }
      const [R, G, B] = line ? [255, 255, 255] : [0x1b, 0x64, 0xbe];
      raw[o] = R; raw[o + 1] = G; raw[o + 2] = B; raw[o + 3] = 255;
    }
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
for (const n of [192, 512]) writeFileSync(path.join(here, "..", "public", `icon-${n}.png`), make(n));
console.log("icons written");
