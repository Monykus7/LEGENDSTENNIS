import sharp from 'sharp';
import { readFile } from 'node:fs/promises';
const input = await readFile(new URL('../apps/web/public/favicon.svg', import.meta.url));
for (const [name, size] of [['icon-192', 192], ['icon-512', 512], ['icon-maskable', 512], ['apple-touch-icon', 180]]) {
  await sharp(input).resize(size, size).png().toFile(new URL(`../apps/web/public/${name}.png`, import.meta.url).pathname.replace(/^\/(\w:)/, '$1'));
}
