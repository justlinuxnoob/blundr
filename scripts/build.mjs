// Builds the extension into dist/.
//  1. Extension pages via vite.config.ts (multi-page, ES modules)
//  2. Content script and service worker as single self-contained IIFE files
//  3. Copies manifest + Stockfish engine files
import { build } from 'vite';
import { cp, copyFile, mkdir } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = resolve(root, 'dist');

await build({ configFile: resolve(root, 'vite.config.ts'), logLevel: 'warn' });

for (const [name, entry] of [
  ['content', 'src/content/index.ts'],
  ['background', 'src/background.ts'],
]) {
  await build({
    configFile: false,
    logLevel: 'warn',
    publicDir: false,
    build: {
      outDir: dist,
      emptyOutDir: false,
      target: 'chrome120',
      lib: {
        entry: resolve(root, entry),
        formats: ['iife'],
        name: `afterboard_${name}`,
        fileName: () => `${name}.js`,
      },
    },
  });
}

await copyFile(resolve(root, 'src/manifest.json'), resolve(dist, 'manifest.json'));

const engineDir = resolve(dist, 'engine');
await mkdir(engineDir, { recursive: true });
for (const f of ['stockfish-19-lite-single.js', 'stockfish-19-lite-single.wasm']) {
  await cp(resolve(root, 'node_modules/stockfish/bin', f), resolve(engineDir, f));
}
await copyFile(resolve(root, 'node_modules/stockfish/Copying.txt'), resolve(engineDir, 'COPYING.txt'));

console.log('Built extension into dist/');
