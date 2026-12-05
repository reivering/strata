// Draws the Strata mark (the layers logo on the purple square) into PNG app icons, with no image libraries.
import fs from 'node:fs';
import zlib from 'node:zlib';

const PURPLE = [0x7c, 0x66, 0xdc];
const diamond = [[2, 4.5], [8, 2], [14, 4.5], [8, 7]];
const strokes = [
  { pts: [[2, 8], [8, 10.5], [14, 8]], alpha: 0.8 },
  { pts: [[2, 11.2], [8, 13.7], [14, 11.2]], alpha: 0.55 },
];

const inPoly = (x, y, poly) => {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
};
const segDist = (x, y, [ax, ay], [bx, by]) => {
  const dx = bx - ax, dy = by - ay;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(x - (ax + t * dx), y - (ay + t * dy));
};

/** White coverage of the mark at a point in its 16 unit box. */
function mark(x, y) {
  if (inPoly(x, y, diamond)) return 1;
  let a = 0;
  for (const s of strokes) {
    for (let i = 0; i < s.pts.length - 1; i++) if (segDist(x, y, s.pts[i], s.pts[i + 1]) <= 0.75) a = Math.max(a, s.alpha);
  }
  return a;
}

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

/** Full-bleed square so it also works as a maskable icon; the mark sits in the middle half. */
function png(size) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const scale = 16 / (size * 0.5);
  const off = size * 0.25;
  const SS = 4;
  for (let py = 0; py < size; py++) {
    raw[py * (size * 4 + 1)] = 0;
    for (let px = 0; px < size; px++) {
      let cov = 0;
      for (let sy = 0; sy < SS; sy++)
        for (let sx = 0; sx < SS; sx++) cov += mark((px + (sx + 0.5) / SS - off) * scale, (py + (sy + 0.5) / SS - off) * scale);
      cov /= SS * SS;
      const i = py * (size * 4 + 1) + 1 + px * 4;
      for (let ch = 0; ch < 3; ch++) raw[i + ch] = Math.round(PURPLE[ch] * (1 - cov) + 255 * cov);
      raw[i + 3] = 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

fs.mkdirSync('public/icons', { recursive: true });
for (const size of [180, 192, 512]) fs.writeFileSync(`public/icons/icon-${size}.png`, png(size));
console.log('Wrote public/icons/icon-180.png, icon-192.png, icon-512.png');
