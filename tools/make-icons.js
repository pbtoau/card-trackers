#!/usr/bin/env node
/* Writes the app icons as PNG files with no dependencies: a colored square with a white rounded card and a letter.
   Runs in the mirror workflow when an icon is missing. */
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const root = path.join(__dirname, '..');
const APPS = { pokemon: { color: [0xe3, 0x35, 0x0d], letter: 'P' }, mtg: { color: [0x14, 0x21, 0x3d], letter: 'M' } };
// 5x7 bitmap glyphs
const GLYPHS = {
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001']
};
function crc32(buf) { let c, crc = 0xffffffff; for (let n = 0; n < buf.length; n++) { c = (crc ^ buf[n]) & 0xff; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crc = (crc >>> 8) ^ c; } return (crc ^ 0xffffffff) >>> 0; }
function chunk(type, data) { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td)); return Buffer.concat([len, td, crc]); }
function png(size, pixel) {
  const raw = Buffer.alloc((size * 3 + 1) * size);
  for (let y = 0; y < size; y++) { raw[y * (size * 3 + 1)] = 0; for (let x = 0; x < size; x++) { const [r, g, b] = pixel(x, y); const o = y * (size * 3 + 1) + 1 + x * 3; raw[o] = r; raw[o + 1] = g; raw[o + 2] = b; } }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
function icon(size, app) {
  const bg = app.color, white = [255, 255, 255], m = Math.round(size * 0.18), r = Math.round(size * 0.08);
  const g = GLYPHS[app.letter], cell = Math.floor(size * 0.42 / 7), gw = cell * 5, gh = cell * 7, gx = Math.floor((size - gw) / 2), gy = Math.floor((size - gh) / 2);
  return png(size, (x, y) => {
    const inCard = x >= m && x < size - m && y >= m && y < size - m;
    if (!inCard) return bg;
    // rounded corners of the card
    const cx = x < m + r ? m + r : x >= size - m - r ? size - m - r - 1 : x, cy = y < m + r ? m + r : y >= size - m - r ? size - m - r - 1 : y;
    if ((cx !== x || cy !== y) && (x - cx) ** 2 + (y - cy) ** 2 > r * r) return bg;
    const gxI = Math.floor((x - gx) / cell), gyI = Math.floor((y - gy) / cell);
    if (gxI >= 0 && gxI < 5 && gyI >= 0 && gyI < 7 && g[gyI][gxI] === '1') return bg;
    return white;
  });
}
let wrote = 0;
for (const key of Object.keys(APPS)) for (const [name, size] of [['icon-192.png', 192], ['icon-512.png', 512], ['apple-touch-icon.png', 180]]) {
  const file = path.join(root, key, name);
  if (fs.existsSync(file) && !process.argv.includes('--force')) continue;
  fs.writeFileSync(file, icon(size, APPS[key])); wrote++;
}
console.log('icons written: ' + wrote);
