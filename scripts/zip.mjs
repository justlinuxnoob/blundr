// Zips dist/ into release/afterboard-<version>.zip for Chrome Web Store upload.
import { readFile, mkdir, rm } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const manifest = JSON.parse(await readFile(resolve(root, 'dist/manifest.json'), 'utf8'));
const outDir = resolve(root, 'release');
const out = resolve(outDir, `afterboard-${manifest.version}.zip`);

await mkdir(outDir, { recursive: true });
await rm(out, { force: true });
execFileSync('zip', ['-r', '-X', '-q', out, '.'], { cwd: resolve(root, 'dist'), stdio: 'inherit' });
console.log(`Created ${out}`);
