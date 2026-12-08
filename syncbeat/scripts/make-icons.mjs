import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const root = path.resolve(import.meta.dirname, '..');
const svgPath = path.join(root, 'assets', 'icon.svg');
const outDir = path.join(root, 'assets');

const sizes = [16, 24, 32, 48, 64, 128, 256, 512];
const pngs = [];

const svg = await fs.readFile(svgPath);
for (const size of sizes) {
  const buffer = await sharp(svg, { density: 384 })
    .resize(size, size, { fit: 'contain' })
    .png()
    .toBuffer();
  pngs.push({ size, buffer });
  if (size === 512) await fs.writeFile(path.join(outDir, 'icon.png'), buffer);
  if (size === 256) await fs.writeFile(path.join(outDir, 'icon-256.png'), buffer);
}

// PNG-compressed ICO (supported by Windows Vista and newer).
const icoSizes = pngs.filter((entry) => entry.size <= 256);
const header = Buffer.alloc(6);
header.writeUInt16LE(0, 0);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(icoSizes.length, 4);

const directory = Buffer.alloc(16 * icoSizes.length);
let offset = 6 + directory.length;
icoSizes.forEach((entry, index) => {
  const base = index * 16;
  directory.writeUInt8(entry.size >= 256 ? 0 : entry.size, base);
  directory.writeUInt8(entry.size >= 256 ? 0 : entry.size, base + 1);
  directory.writeUInt8(0, base + 2);
  directory.writeUInt8(0, base + 3);
  directory.writeUInt16LE(1, base + 4);
  directory.writeUInt16LE(32, base + 6);
  directory.writeUInt32LE(entry.buffer.length, base + 8);
  directory.writeUInt32LE(offset, base + 12);
  offset += entry.buffer.length;
});

const ico = Buffer.concat([header, directory, ...icoSizes.map((entry) => entry.buffer)]);
await fs.writeFile(path.join(outDir, 'icon.ico'), ico);

console.log(`Wrote icon.png, icon-256.png and icon.ico (${icoSizes.length} sizes)`);
