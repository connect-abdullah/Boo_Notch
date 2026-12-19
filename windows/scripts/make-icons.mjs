// Renders the BOO companion (Lavender look, the same shapes as CompanionFace) into the app icon, tray icons
// and a multi-size .ico, with no image libraries: a tiny SDF rasteriser plus a PNG/ICO encoder on node:zlib.
// Run: npm run icons   (outputs are committed, so this only needs re-running if the design changes)
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const body = hex('#8c80c7');
const top = mix(body, [1, 1, 1], 0.28);
const bottom = mix(body, [0, 0, 0], 0.14);

function rrect(px, py, x0, y0, x1, y1, r) {
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const qx = Math.abs(px - cx) - ((x1 - x0) / 2 - r);
  const qy = Math.abs(py - cy) - ((y1 - y0) / 2 - r);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

/** Colour at a point in the 100×100 face space, as premultiplied-free [r,g,b,a]. */
function shade(x, y) {
  let c = [0, 0, 0, 0];
  const over = (rgb, a) => {
    const oa = a + c[3] * (1 - a);
    if (oa <= 0) return;
    c = [0, 1, 2].map((i) => (rgb[i] * a + c[i] * c[3] * (1 - a)) / oa).concat(oa);
  };
  const dBody = rrect(x, y, 1, 1, 99, 99, 20);
  if (dBody < 0) {
    const t = Math.min(1, Math.max(0, y / 100));
    const g = t < 0.5 ? mix(top, body, t * 2) : mix(body, bottom, (t - 0.5) * 2);
    over(g, 1);
    if (dBody > -2.5) over([1, 1, 1], 0.35); // light rim
  }
  const ink = [0, 0, 0];
  if (rrect(x, y, 27, 35, 39, 49, 6) < 0 || rrect(x, y, 61, 35, 73, 49, 6) < 0) over(ink, 0.75);
  if (rrect(x, y, 36, 57, 64, 65, 4) < 0) over(ink, 0.55);
  return c;
}

function render(size, faceFraction = 0.86) {
  const ss = 4; // 4×4 supersampling
  const px = Buffer.alloc(size * size * 4);
  const face = size * faceFraction;
  const off = (size - face) / 2;
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    let acc = [0, 0, 0, 0];
    for (let sj = 0; sj < ss; sj++) for (let si = 0; si < ss; si++) {
      const fx = ((i + (si + 0.5) / ss) - off) / face * 100;
      const fy = ((j + (sj + 0.5) / ss) - off) / face * 100;
      const c = shade(fx, fy);
      acc = [acc[0] + c[0] * c[3], acc[1] + c[1] * c[3], acc[2] + c[2] * c[3], acc[3] + c[3]];
    }
    const a = acc[3] / (ss * ss);
    const k = (j * size + i) * 4;
    px[k] = a ? Math.round((acc[0] / acc[3]) * 255) : 0;
    px[k + 1] = a ? Math.round((acc[1] / acc[3]) * 255) : 0;
    px[k + 2] = a ? Math.round((acc[2] / acc[3]) * 255) : 0;
    px[k + 3] = Math.round(a * 255);
  }
  return png(size, px);
}

const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(size, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) { raw[y * (size * 4 + 1)] = 0; rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4); }
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
function ico(images) {
  const header = Buffer.alloc(6); header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2); header.writeUInt16LE(images.length, 4);
  let offset = 6 + images.length * 16;
  const entries = images.map(({ size, data }) => {
    const e = Buffer.alloc(16);
    e[0] = size >= 256 ? 0 : size; e[1] = size >= 256 ? 0 : size; e[2] = 0; e[3] = 0;
    e.writeUInt16LE(1, 4); e.writeUInt16LE(32, 6); e.writeUInt32LE(data.length, 8); e.writeUInt32LE(offset, 12);
    offset += data.length;
    return e;
  });
  return Buffer.concat([header, ...entries, ...images.map((i) => i.data)]);
}

fs.mkdirSync(path.join(root, 'assets'), { recursive: true });
fs.mkdirSync(path.join(root, 'build'), { recursive: true });
fs.writeFileSync(path.join(root, 'assets', 'icon.png'), render(256));
fs.writeFileSync(path.join(root, 'build', 'icon.png'), render(512));
// Tray: Electron picks tray@2x.png on 200% displays automatically. A fuller face reads better at 16 px.
fs.writeFileSync(path.join(root, 'assets', 'tray.png'), render(16, 0.94));
fs.writeFileSync(path.join(root, 'assets', 'tray@1.5x.png'), render(24, 0.94));
fs.writeFileSync(path.join(root, 'assets', 'tray@2x.png'), render(32, 0.94));
fs.writeFileSync(path.join(root, 'build', 'icon.ico'), ico([16, 24, 32, 48, 64, 128, 256].map((size) => ({ size, data: render(size, size <= 32 ? 0.94 : 0.86) }))));
console.log('icons written');
