import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const ICONS_DIR = path.resolve(process.cwd(), 'public', 'icons');
fs.mkdirSync(ICONS_DIR, { recursive: true });

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  const combined = Buffer.concat([typeBuf, data]);
  crcBuf.writeUInt32BE(crc32(combined), 0);
  return Buffer.concat([len, combined, crcBuf]);
}

function encodePng(width, height, rgba) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (width * 4 + 1);
    raw[rowStart] = 0; // filter none
    rgba.copy(raw, rowStart + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const compressed = zlib.deflateSync(raw);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', compressed),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function drawIcon(size) {
  const buf = Buffer.alloc(size * size * 4);
  const radius = size * 0.22;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      // Rounded square mask
      const dx = Math.max(0, Math.abs(x + 0.5 - size / 2) - (size / 2 - radius));
      const dy = Math.max(0, Math.abs(y + 0.5 - size / 2) - (size / 2 - radius));
      const dist = Math.hypot(dx, dy);

      if (dist > radius) {
        buf[idx + 3] = 0;
        continue;
      }

      // Indigo -> violet studio gradient
      const t = (x + y) / (2 * size);
      let r = Math.round(79 + t * 50);
      let g = Math.round(70 - t * 15);
      let b = Math.round(229 - t * 15);

      // White play triangle in center
      const nx = x / size;
      const ny = y / size;
      const inTri =
        nx >= 0.36 &&
        nx <= 0.72 &&
        Math.abs(ny - 0.5) <= ((0.72 - nx) / (0.72 - 0.36)) * 0.22;

      if (inTri) {
        r = 255;
        g = 255;
        b = 255;
      }

      buf[idx] = r;
      buf[idx + 1] = g;
      buf[idx + 2] = b;
      buf[idx + 3] = 255;
    }
  }

  return encodePng(size, size, buf);
}

for (const size of [16, 48, 128]) {
  fs.writeFileSync(path.join(ICONS_DIR, `icon${size}.png`), drawIcon(size));
}
console.log('Generated Chrome Extension icons (16, 48, 128) in public/icons/');
