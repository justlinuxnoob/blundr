// Generates the board sounds in public/sounds/ (16-bit mono WAV).
// The sounds are synthesized here, so they are original and free of third-party
// licenses: released under CC0 like this script. Run: npm run sounds
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const RATE = 24000;
const out = resolve(dirname(fileURLToPath(import.meta.url)), '../public/sounds');

/** Deterministic noise, so every run writes the same bytes. */
function noise(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 31 - 1;
  };
}

const buf = (ms) => new Float32Array(Math.round((RATE * ms) / 1000));

/** A wooden knock: a few damped resonances plus a short filtered click. */
function knock(b, at, { pitch = 1, gain = 1, bright = 1, seed = 1 } = {}) {
  const start = Math.round((RATE * at) / 1000);
  const modes = [
    [190 * pitch, 0.032, 0.55],
    [410 * pitch, 0.02, 0.7],
    [1180 * pitch, 0.009, 0.32 * bright],
    [2550 * pitch, 0.004, 0.16 * bright],
  ];
  const rnd = noise(seed);
  let lp = 0;
  for (let i = 0; start + i < b.length; i++) {
    const t = i / RATE;
    let v = 0;
    for (const [f, decay, a] of modes) v += a * Math.sin(2 * Math.PI * f * t) * Math.exp(-t / decay);
    // the click: noise smoothed by a one-pole low-pass, gone after ~4 ms
    lp += 0.35 * (rnd() - lp);
    v += 0.9 * bright * lp * Math.exp(-t / 0.0012);
    const attack = Math.min(1, i / (RATE * 0.0006));
    b[start + i] += gain * attack * v;
    if (t > 0.25) break;
  }
}

/** A soft bell tone (sine with two partials). */
function bell(b, at, freq, { gain = 0.3, decay = 0.18 } = {}) {
  const start = Math.round((RATE * at) / 1000);
  for (let i = 0; start + i < b.length; i++) {
    const t = i / RATE;
    const env = Math.min(1, i / (RATE * 0.004)) * Math.exp(-t / decay);
    const v = Math.sin(2 * Math.PI * freq * t) + 0.35 * Math.sin(2 * Math.PI * freq * 2.01 * t) + 0.12 * Math.sin(2 * Math.PI * freq * 3.02 * t);
    b[start + i] += gain * env * v;
  }
}

function normalize(b, peak) {
  let max = 0;
  for (const v of b) max = Math.max(max, Math.abs(v));
  const k = max ? peak / max : 1;
  // short fade-out so no file ends on a click
  const fade = Math.round(RATE * 0.01);
  for (let i = 0; i < b.length; i++) b[i] *= k * Math.min(1, (b.length - i) / fade);
  return b;
}

function wav(samples) {
  const data = Buffer.alloc(samples.length * 2);
  samples.forEach((v, i) => data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), i * 2));
  const h = Buffer.alloc(44);
  h.write('RIFF', 0);
  h.writeUInt32LE(36 + data.length, 4);
  h.write('WAVEfmt ', 8);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20); // PCM
  h.writeUInt16LE(1, 22); // mono
  h.writeUInt32LE(RATE, 24);
  h.writeUInt32LE(RATE * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36);
  h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}

const sounds = {
  move() {
    const b = buf(140);
    knock(b, 0, { seed: 3 });
    return normalize(b, 0.6);
  },
  capture() {
    const b = buf(180);
    knock(b, 0, { pitch: 1.12, bright: 1.6, seed: 7 });
    knock(b, 38, { pitch: 0.92, gain: 0.55, bright: 1.3, seed: 11 });
    return normalize(b, 0.75);
  },
  castle() {
    const b = buf(250);
    knock(b, 0, { seed: 5 });
    knock(b, 105, { pitch: 0.9, gain: 0.85, seed: 9 });
    return normalize(b, 0.6);
  },
  check() {
    const b = buf(320);
    knock(b, 0, { pitch: 1.05, bright: 1.3, seed: 13 });
    bell(b, 18, 1046.5, { gain: 0.22, decay: 0.09 });
    return normalize(b, 0.65);
  },
  promote() {
    const b = buf(420);
    knock(b, 0, { seed: 17 });
    bell(b, 40, 784, { gain: 0.2, decay: 0.12 });
    bell(b, 130, 1175, { gain: 0.2, decay: 0.16 });
    return normalize(b, 0.6);
  },
  end() {
    const b = buf(900);
    bell(b, 0, 659.3, { gain: 0.35, decay: 0.3 });
    bell(b, 160, 987.8, { gain: 0.3, decay: 0.36 });
    return normalize(b, 0.5);
  },
};

await mkdir(out, { recursive: true });
for (const [name, make] of Object.entries(sounds)) {
  const file = wav(make());
  await writeFile(resolve(out, `${name}.wav`), file);
  console.log(`${name}.wav ${(file.length / 1024).toFixed(1)} KB`);
}
