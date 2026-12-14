// Renders assets/logo.svg into the PNG sizes the extension and store need.
import { Resvg } from '@resvg/resvg-js';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const svg = await readFile(resolve(root, 'assets/logo.svg'), 'utf8');
await mkdir(resolve(root, 'public/icons'), { recursive: true });
for (const size of [16, 32, 48, 128]) {
  const png = new Resvg(svg, { fitTo: { mode: 'width', value: size } }).render().asPng();
  await writeFile(resolve(root, `public/icons/icon${size}.png`), png);
}
console.log('Icons written to public/icons/');
