'use strict';
// Draws the owl icons as PNG without image dependencies (4x supersampled).
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

function png(size, pixel) {
  const S = 4;
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let i = 0; i < S * S; i++) {
        const c = pixel((x + ((i % S) + 0.5) / S) / size, (y + (Math.floor(i / S) + 0.5) / S) / size);
        if (c) { r += c[0]; g += c[1]; b += c[2]; a++; }
      }
      if (a) raw.set([r / a, g / a, b / a, (a / (S * S)) * 255].map(Math.round), y * (size * 4 + 1) + 1 + x * 4);
    }
  }
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(zlib.crc32(body), body.length + 4);
    return out;
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0)),
  ]);
}

const circle = (x, y, cx, cy, r) => (x - cx) ** 2 + (y - cy) ** 2 < r * r;
function triangle(x, y, [ax, ay], [bx, by], [cx, cy]) {
  const s = (px, py, qx, qy) => (x - qx) * (py - qy) - (px - qx) * (y - qy);
  const d = [s(ax, ay, bx, by), s(bx, by, cx, cy), s(cx, cy, ax, ay)];
  return d.every((v) => v >= 0) || d.every((v) => v <= 0);
}
const head = (x, y) => circle(x, y, 0.5, 0.55, 0.42)
  || triangle(x, y, [0.1, 0.05], [0.12, 0.5], [0.48, 0.2])
  || triangle(x, y, [0.9, 0.05], [0.88, 0.5], [0.52, 0.2]);
const beak = (x, y) => triangle(x, y, [0.43, 0.62], [0.57, 0.62], [0.5, 0.76]);

const color = (body, open) => (x, y) => {
  for (const cx of [0.32, 0.68]) {
    if (open) {
      if (circle(x, y, cx + 0.03, 0.46, 0.028)) return [255, 255, 255];
      if (circle(x, y, cx, 0.5, 0.095)) return [27, 33, 43];
      if (circle(x, y, cx, 0.5, 0.18)) return [255, 255, 255];
    } else if (circle(x, y, cx, 0.5, 0.17) && Math.abs(y - 0.52) < 0.04) return [255, 255, 255];
  }
  if (beak(x, y)) return [244, 169, 61];
  return head(x, y) ? body : null;
};
// macOS template images use only the alpha channel.
const template = (open) => (x, y) => {
  for (const cx of [0.32, 0.68]) {
    if (open && circle(x, y, cx, 0.5, 0.08)) return [0, 0, 0];
    if (open ? circle(x, y, cx, 0.5, 0.17) : circle(x, y, cx, 0.5, 0.17) && Math.abs(y - 0.52) < 0.05) return null;
  }
  return head(x, y) && !beak(x, y) ? [0, 0, 0] : null;
};

const root = path.join(__dirname, '..');
const write = (file, size, fn) => fs.writeFileSync(path.join(root, file), png(size, fn));
const TEAL = [31, 138, 128];
const GRAY = [120, 128, 140];
write('build/icon.png', 1024, color(TEAL, true));
write('assets/icon.png', 256, color(TEAL, true));
for (const [suffix, scale] of [['', 1], ['@2x', 2]]) {
  write(`assets/tray${suffix}.png`, 16 * scale, color(TEAL, true));
  write(`assets/tray-paused${suffix}.png`, 16 * scale, color(GRAY, false));
  write(`assets/trayTemplate${suffix}.png`, 16 * scale, template(true));
  write(`assets/tray-pausedTemplate${suffix}.png`, 16 * scale, template(false));
}
