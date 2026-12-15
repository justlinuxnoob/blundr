/*
 * Fetches the test sets for the Brilliant/Great scale check (tests/scale.test.ts).
 * Both sources are CC0 (database.lichess.org). Nothing is downloaded in full:
 * the compressed stream is decoded on the fly and dropped as soon as enough
 * positions or games are collected. Output goes to SCALE_DIR (default
 * .scale-data/, git-ignored).
 *
 *   node scripts/scale-fetch.mjs puzzles   # ~2,000 sacrifice + ~2,000 plain-tactic puzzles
 *   node scripts/scale-fetch.mjs games     # 100 rated games, both players 800-2000
 *
 * SCALE_GAMES sets the number of games and SCALE_RATING the rating range of
 * both players, e.g. the red-flag audit (tests/audit.test.ts):
 *
 *   SCALE_DIR=.scale-data/audit SCALE_GAMES=300 SCALE_RATING=500-1200 node scripts/scale-fetch.mjs games
 */
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { Chess } from 'chess.js';

const DIR = process.env.SCALE_DIR ?? '.scale-data';
const PUZZLES_URL = 'https://database.lichess.org/lichess_db_puzzle.csv.zst';
const GAMES_MONTH = process.env.SCALE_MONTH ?? '2026-11';
const GAMES_URL = `https://database.lichess.org/standard/lichess_db_standard_rated_${GAMES_MONTH}.pgn.zst`;
const PER_SET = Number(process.env.SCALE_PUZZLES ?? 2000);
const GAMES = Number(process.env.SCALE_GAMES ?? 100);
const [MIN_RATING, MAX_RATING] = (process.env.SCALE_RATING ?? '800-2000').split('-').map(Number);

/** Lines of a remote .zst file, decoded as they arrive. `stop()` ends the download. */
function streamLines(url) {
  const curl = spawn('curl', ['-sfL', url], { stdio: ['ignore', 'pipe', 'inherit'] });
  const zstd = spawn('zstd', ['-dcq'], { stdio: ['pipe', 'pipe', 'inherit'] });
  curl.stdout.pipe(zstd.stdin);
  zstd.stdin.on('error', () => {});
  const rl = createInterface({ input: zstd.stdout });
  const stop = () => {
    rl.close();
    curl.kill();
    zstd.kill();
  };
  return { rl, stop };
}

async function puzzles() {
  const sac = [];
  const plain = [];
  let seen = 0;
  const { rl, stop } = streamLines(PUZZLES_URL);
  for await (const line of rl) {
    if (seen++ === 0) continue; // header
    const [id, fen, moves, rating, , , , themes] = line.split(',');
    const t = themes.split(' ');
    const [setup, first] = moves.split(' ');
    const c = new Chess(fen);
    const s = c.move({ from: setup.slice(0, 2), to: setup.slice(2, 4), promotion: setup[4] });
    const before = c.fen();
    const m = c.move({ from: first.slice(0, 2), to: first.slice(2, 4), promotion: first[4] });
    const row = { id, fen: before, uci: first, setup, setupCaptured: !!s.captured, solution: moves.split(' ').slice(1), rating: Number(rating), themes: t };
    if (t.includes('sacrifice')) {
      if (sac.length < PER_SET) sac.push(row);
    } else if (plain.length < PER_SET && !m.promotion && !m.isKingsideCastle() && !m.isQueensideCastle()) {
      const recapture = !!m.captured && setup.slice(2, 4) === m.to;
      if (m.captured || m.san.includes('+') || recapture) plain.push({ ...row, kind: recapture ? 'recapture' : m.captured ? 'capture' : 'check' });
    }
    if (sac.length >= PER_SET && plain.length >= PER_SET) break;
  }
  stop();
  writeFileSync(join(DIR, 'puzzles.json'), JSON.stringify({ sacrifice: sac, plain }));
  console.log(`read ${seen - 1} puzzles: ${sac.length} sacrifice, ${plain.length} plain`);
}

const header = (pgn, key) => pgn.match(new RegExp(`\\[${key} "([^"]*)"\\]`))?.[1];

async function games() {
  // Spread evenly over bands of the average rating (six bands across the range).
  const step = Math.max(50, Math.round((MAX_RATING - MIN_RATING) / 6 / 50) * 50);
  const bands = [];
  for (let b = MIN_RATING; b < MAX_RATING; b += step) bands.push(b);
  const per = Math.ceil(GAMES / bands.length);
  const picked = new Map(bands.map((b) => [b, []]));
  const total = () => [...picked.values()].reduce((s, a) => s + a.length, 0);
  let seen = 0;
  let buf = [];
  const { rl, stop } = streamLines(GAMES_URL);
  const consider = (pgn) => {
    seen++;
    const event = header(pgn, 'Event') ?? '';
    if (!/^Rated (Blitz|Rapid|Classical) game/.test(event)) return;
    if (header(pgn, 'Termination') !== 'Normal') return;
    const w = Number(header(pgn, 'WhiteElo'));
    const b = Number(header(pgn, 'BlackElo'));
    if (!(w >= MIN_RATING && w < MAX_RATING && b >= MIN_RATING && b < MAX_RATING)) return;
    const plies = (pgn.match(/\d+\.\s/g) ?? []).length;
    if (plies < 20) return;
    const band = bands.findLast((x) => (w + b) / 2 >= x);
    const list = picked.get(band);
    if (list.length < per && total() < GAMES) list.push(pgn);
  };
  for await (const line of rl) {
    if (line.startsWith('[Event ') && buf.length) {
      consider(buf.join('\n'));
      buf = [];
      if (total() >= GAMES) break;
    }
    buf.push(line);
  }
  stop();
  const all = [...picked.values()].flat();
  // Only what the review needs: no player names, links or game ids.
  const keep = ['Event', 'Result', 'WhiteElo', 'BlackElo', 'TimeControl', 'Termination'];
  const clean = all.map((pgn) => {
    // Keep the clocks; drop other comments, Lichess's own evals and ?/! glyphs (chess.js trips on some).
    const moves = pgn
      .split('\n\n')
      .slice(1)
      .join('\n')
      .replace(/\{(?![^}]*%clk)[^}]*\}\s*/g, '')
      .replace(/\[%eval [^\]]*\]\s*/g, '')
      .replace(/([a-hNBRQKO1-8=+#])[?!]+/g, '$1')
      .trim();
    const tags = keep.map((k) => `[${k} "${header(pgn, k) ?? ''}"]`).join('\n');
    return `${tags}\n\n${moves}\n`;
  });
  writeFileSync(join(DIR, 'games.pgn'), clean.join('\n'));
  console.log(`read ${seen} games, kept ${all.length}:`, [...picked].map(([k, v]) => `${k}s ${v.length}`).join(', '));
}

mkdirSync(DIR, { recursive: true });
const what = process.argv[2];
if (what === 'puzzles') await puzzles();
else if (what === 'games') await games();
else {
  console.error('usage: node scripts/scale-fetch.mjs puzzles|games');
  process.exit(1);
}
