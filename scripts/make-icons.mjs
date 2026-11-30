import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const PAPER = [20, 18, 16, 255];
const STAMP = [238, 90, 63, 255];
const SIZES = [180, 192, 512];
const outputDir = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'icons');

const crcTable = new Uint32Array(256);
for (let index = 0; index < crcTable.length; index += 1) {
  let value = index;
  for (let bit = 0; bit < 8; bit += 1) {
    value = (value & 1) ? (0xEDB88320 ^ (value >>> 1)) : (value >>> 1);
  }
  crcTable[index] = value >>> 0;
}

function crc32(buffer) {
  let value = 0xFFFFFFFF;
  for (const byte of buffer) value = crcTable[(value ^ byte) & 0xFF] ^ (value >>> 8);
  return (value ^ 0xFFFFFFFF) >>> 0;
}

function chunk(type, data) {
  const name = Buffer.from(type, 'ascii');
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(Buffer.concat([name, data])));
  return Buffer.concat([length, name, data, checksum]);
}

function isStampPixel(x, y, size) {
  const center = size / 2;
  const dx = x + 0.5 - center;
  const dy = y + 0.5 - center;
  const distance = Math.hypot(dx, dy);
  const outer = size * 0.315;
  const ring = size * 0.036;
  const bar = size * 0.035;
  const ledgerTop = center - size * 0.105;
  const ledgerBottom = center + size * 0.11;
  const ledgerLeft = center - size * 0.15;
  const ledgerRight = center + size * 0.15;

  const circularSeal = distance <= outer && distance >= outer - ring;
  const verticalRule = Math.abs(dx) <= bar / 2 && y >= ledgerTop && y <= ledgerBottom;
  const topRule = y >= ledgerTop && y <= ledgerTop + bar && x >= ledgerLeft && x <= ledgerRight;
  const middleRule = Math.abs(y + 0.5 - center) <= bar / 2 && x >= ledgerLeft && x <= ledgerRight;
  const bottomRule = y >= ledgerBottom - bar && y <= ledgerBottom && x >= ledgerLeft && x <= ledgerRight;
  const leftEdge = x >= ledgerLeft && x <= ledgerLeft + bar && y >= ledgerTop && y <= ledgerBottom;
  const rightEdge = x >= ledgerRight - bar && x <= ledgerRight && y >= ledgerTop && y <= ledgerBottom;

  return circularSeal || verticalRule || topRule || middleRule || bottomRule || leftEdge || rightEdge;
}

function makePng(size) {
  const stride = size * 4 + 1;
  const pixels = Buffer.alloc(stride * size);

  for (let y = 0; y < size; y += 1) {
    const row = y * stride;
    pixels[row] = 0;
    for (let x = 0; x < size; x += 1) {
      const color = isStampPixel(x, y, size) ? STAMP : PAPER;
      const offset = row + 1 + x * 4;
      pixels[offset] = color[0];
      pixels[offset + 1] = color[1];
      pixels[offset + 2] = color[2];
      pixels[offset + 3] = color[3];
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(pixels, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

await mkdir(outputDir, { recursive: true });
for (const size of SIZES) {
  const file = resolve(outputDir, `icon-${size}.png`);
  await writeFile(file, makePng(size));
  console.log(`Generado ${file} (${size}x${size})`);
}
