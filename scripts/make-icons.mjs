// Generates PNG icons from public/favicon.svg. Run: npm run icons
import sharp from 'sharp';
import { readFileSync } from 'node:fs';

const svg = readFileSync('public/favicon.svg', 'utf8');
// Maskable: full-bleed square background, symbol shrunk into the safe zone.
const maskable = svg
  .replace('rx="112"', 'rx="0"')
  .replace('scale(0.92)', 'scale(0.72)');

const out = [
  ['icons/icon-192.png', svg, 192],
  ['icons/icon-512.png', svg, 512],
  ['icons/maskable-192.png', maskable, 192],
  ['icons/maskable-512.png', maskable, 512],
  ['icons/apple-touch-icon.png', maskable, 180],
];
for (const [file, src, size] of out) {
  await sharp(Buffer.from(src), { density: 300 }).resize(size, size).png().toFile(`public/${file}`);
  console.log('wrote', file);
}
