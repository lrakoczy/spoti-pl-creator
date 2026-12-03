// Draws the extension icon (a rounded green square with three "playlist" lines) without image tools.
import { writeFileSync, mkdirSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const out = join(dirname(fileURLToPath(import.meta.url)), "..", "public", "icons");
mkdirSync(out, { recursive: true });

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
};

function icon(size) {
  const ss = 4; // supersampling for smooth edges
  const px = Buffer.alloc(size * (size * 4 + 1));
  const r = size * 0.22;
  const inside = (x, y) => {
    const cx = Math.min(Math.max(x, r), size - r);
    const cy = Math.min(Math.max(y, r), size - r);
    return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
  };
  // three horizontal bars (playlist) + a dot (note)
  const bars = [
    [0.22, 0.3, 0.78, 0.38],
    [0.22, 0.46, 0.78, 0.54],
    [0.22, 0.62, 0.56, 0.7],
  ];
  const onBar = (x, y) =>
    bars.some(([x0, y0, x1, y1]) => x >= x0 * size && x <= x1 * size && y >= y0 * size && y <= y1 * size) ||
    (x - 0.7 * size) ** 2 + (y - 0.68 * size) ** 2 <= (0.09 * size) ** 2;
  for (let y = 0; y < size; y++) {
    px[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      let a = 0, w = 0;
      for (let sy = 0; sy < ss; sy++)
        for (let sx = 0; sx < ss; sx++) {
          const fx = x + (sx + 0.5) / ss, fy = y + (sy + 0.5) / ss;
          if (inside(fx, fy)) { a++; if (onBar(fx, fy)) w++; }
        }
      const n = ss * ss, t = a ? w / a : 0;
      const o = y * (size * 4 + 1) + 1 + x * 4;
      px[o] = Math.round(0x1d + (255 - 0x1d) * t);
      px[o + 1] = Math.round(0xb9 + (255 - 0xb9) * t);
      px[o + 2] = Math.round(0x54 + (255 - 0x54) * t);
      px[o + 3] = Math.round((255 * a) / n);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(px)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

for (const s of [16, 32, 48, 128]) writeFileSync(join(out, `${s}.png`), icon(s));
console.log("icons written to", out);
