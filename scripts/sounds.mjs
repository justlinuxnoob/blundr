// Builds the board sounds in public/sounds/ from Kenney's CC0 recordings.
//
// Sources (both CC0, https://kenney.nl):
//   Impact Sounds     https://kenney.nl/assets/impact-sounds     impactWood_light_*.ogg
//   Interface Sounds  https://kenney.nl/assets/interface-sounds  glass_*.ogg, confirmation_001.ogg
//
// Download and unzip both packs, then run:
//   npm run sounds -- <impact-sounds folder> <interface-sounds folder>
// Needs ffmpeg with libvorbis. Output: small mono Ogg Vorbis files, quiet peaks.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, statSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const [impactDir, ifaceDir] = process.argv.slice(2);
if (!impactDir || !ifaceDir) {
  console.error('Usage: npm run sounds -- <impact-sounds folder> <interface-sounds folder>');
  process.exit(1);
}
const out = resolve(dirname(fileURLToPath(import.meta.url)), '../public/sounds');
mkdirSync(out, { recursive: true });

const wood = (n) => join(impactDir, 'Audio', `impactWood_light_00${n}.ogg`);
/** The wood knocks are over after ~0.2 s; the rest of each file is near-silence. */
const WOOD_LEN = 0.2;
const ui = (name) => join(ifaceDir, 'Audio', `${name}.ogg`);

/**
 * One layer: a source file, cut to its first sound, pitched by `rate`
 * (1.1 = 10% higher and shorter), delayed by `at` ms, scaled by `gain`, cut to `len` s.
 */
const layer = (file, { at = 0, gain = 1, rate = 1, len = 1 } = {}) => ({ file, at, gain, rate, len });

/** peak: target peak in dBFS (quiet on purpose). ms: total length. */
const SOUNDS = {
  move: { peak: -9, ms: 140, layers: [layer(wood(1), { len: WOOD_LEN })] },
  // sharper than a move: higher pitch, a second knock right after (the captured piece)
  capture: { peak: -7.5, ms: 170, hp: 160, layers: [layer(wood(3), { len: WOOD_LEN, rate: 1.2 }), layer(wood(0), { len: WOOD_LEN, at: 22, gain: 0.55, rate: 1.08 })] },
  castle: { peak: -9, ms: 260, layers: [layer(wood(2), { len: WOOD_LEN }), layer(wood(4), { len: WOOD_LEN, at: 115, gain: 0.85, rate: 0.96 })] },
  // a move plus a soft glass tone
  check: { peak: -8.5, ms: 300, layers: [layer(wood(1), { len: WOOD_LEN }), layer(ui('glass_001'), { at: 12, gain: 0.22 })] },
  promote: { peak: -8.5, ms: 320, layers: [layer(wood(0), { len: WOOD_LEN }), layer(ui('glass_002'), { at: 35, gain: 0.2 }), layer(ui('glass_001'), { at: 110, gain: 0.16, rate: 1.26 })] },
  // short rising four-note chime
  end: { peak: -14, ms: 420, layers: [layer(ui('confirmation_001'))] },
};

function build(name, { peak, ms, hp = 70, layers }) {
  const args = ['-v', 'error', '-y'];
  for (const l of layers) args.push('-i', l.file);
  const chains = layers.map((l, i) => {
    const f = [
      'aformat=channel_layouts=mono',
      'silenceremove=start_periods=1:start_threshold=-45dB', // start on the hit
      'aresample=48000',
      `atrim=0:${l.len}`,
      'areverse,afade=t=in:d=0.03,areverse', // fade each layer's own tail: no click where it ends
    ];
    if (l.rate !== 1) f.push(`asetrate=${Math.round(48000 * l.rate)}`, 'aresample=48000');
    f.push(`volume=${l.gain}`);
    if (l.at) f.push(`adelay=${l.at}`);
    return `[${i}:a]${f.join(',')}[l${i}]`;
  });
  const mix = layers.length > 1 ? `${layers.map((_, i) => `[l${i}]`).join('')}amix=inputs=${layers.length}:normalize=0:duration=longest,` : `[l0]`;
  const tail = `highpass=f=${hp},atrim=0:${ms / 1000},afade=t=out:st=${(ms - 40) / 1000}:d=0.04`;
  const pre = `${chains.join(';')};${layers.length > 1 ? mix : '[l0]'}${tail}`;

  // Pass 1: measure the peak. Pass 2: write it with the target peak.
  const log = spawnSync('ffmpeg', [...args, '-v', 'info', '-filter_complex', `${pre},volumedetect`, '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
  const max = Number(/max_volume: (-?[\d.]+) dB/.exec(log)?.[1] ?? 0);
  const file = join(out, `${name}.ogg`);
  execFileSync('ffmpeg', [...args, '-filter_complex', `${pre},volume=${(peak - max).toFixed(2)}dB`, '-c:a', 'libvorbis', '-q:a', '4', '-ac', '1', file]);
  console.log(`${name}.ogg  ${(statSync(file).size / 1024).toFixed(1)} KB  peak ${peak} dBFS`);
}

for (const [name, spec] of Object.entries(SOUNDS)) build(name, spec);
