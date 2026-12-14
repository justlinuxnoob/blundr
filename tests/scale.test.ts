import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { Chess } from 'chess.js';
import { describe, it } from 'vitest';
import { BUDGETS } from '../src/engine/engine';
import { EnginePool } from '../src/engine/pool';
import { analyzeRecord } from '../src/engine/review-builder';
import { expectedPoints, formatEval } from '../src/shared/analysis';
import { pgnHeaders } from '../src/shared/chesscom';
import { classifyMove, moveFacts } from '../src/shared/classify';
import { toPositionEval } from '../src/shared/evaluate';
import type { Color, GameRecord, GameResult, PositionEval, SavedReview } from '../src/shared/types';
import { nodeEngine } from './node-engine';

/*
 * Opt-in scale check for Brilliant and Great (nothing here runs in `npm test`).
 * Fetch the data first with `node scripts/scale-fetch.mjs puzzles|games`, then:
 *
 *   SCALE=puzzles npx vitest run tests/scale.test.ts --silent=false
 *   SCALE=games   npx vitest run tests/scale.test.ts --silent=false
 *
 * Engine results are cached in SCALE_DIR (default .scale-data/), so re-runs
 * after a threshold change only re-classify. SCALE_TAG names the output folder
 * for a run (e.g. "before" / "after"); SCALE_RECLASSIFY=1 re-classifies the
 * game reviews saved under that tag with the current rules instead of
 * re-running the engine (fast, for tuning).
 */

const DIR = process.env.SCALE_DIR ?? '.scale-data';
const TAG = process.env.SCALE_TAG ?? 'current';
const OUT = join(DIR, TAG);
const MOVER = (fen: string): Color => (fen.split(' ')[1] === 'w' ? 'white' : 'black');
const pct = (n: number, d: number) => (d ? `${((100 * n) / d).toFixed(1)}%` : '-');

async function makePool() {
  const pool = new EnginePool(nodeEngine, Math.max(1, Math.min(8, availableParallelism() - 1)));
  await pool.init();
  return pool;
}

/* ------------------------------ Puzzles ------------------------------ */

interface Puzzle {
  id: string;
  fen: string;
  uci: string;
  setup: string;
  setupCaptured: boolean;
  solution: string[];
  rating: number;
  themes: string[];
  kind?: string;
}

/** 2 lines before the move, 1 line (with its PV) after it, at the Normal multipv budget. */
async function puzzleEvals(puzzles: Puzzle[]) {
  const path = join(DIR, 'puzzle-evals.json');
  const cache: Record<string, { pre: PositionEval; post: PositionEval }> = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : {};
  const todo = puzzles.filter((p) => !cache[p.id]);
  if (todo.length) {
    const pool = await makePool();
    let done = 0;
    await Promise.all(
      todo.map(async (p) => {
        const after = new Chess(p.fen);
        after.move({ from: p.uci.slice(0, 2), to: p.uci.slice(2, 4), promotion: p.uci[4] });
        const [pre, post] = await Promise.all([
          pool.run(p.fen, { nodes: BUDGETS.normal.multipv, multipv: 2, fresh: true }),
          after.isGameOver() ? null : pool.run(after.fen(), { nodes: BUDGETS.normal.full, multipv: 1, fresh: true }),
        ]);
        cache[p.id] = {
          pre: toPositionEval(p.fen, pre),
          post: post ? toPositionEval(after.fen(), post) : { win: after.turn() === 'w' ? 0 : 100, mate: 0, pv: [], depth: 0, terminal: 'checkmate' },
        };
        if (++done % 500 === 0) process.stdout.write(`  evals ${done}/${todo.length}\n`);
      }),
    );
    pool.terminate();
    writeFileSync(path, JSON.stringify(cache));
  }
  return cache;
}

function classifyPuzzle(p: Puzzle, ev: { pre: PositionEval; post: PositionEval }) {
  const facts = moveFacts(p.fen, p.uci);
  const r = classifyMove({
    fenBefore: p.fen,
    uci: p.uci,
    mover: MOVER(p.fen),
    pre: ev.pre,
    post: ev.post,
    isBook: false,
    lastMove: { to: p.setup.slice(2, 4), captured: p.setupCaptured },
    facts,
  });
  return { facts, r };
}

async function runPuzzles() {
  const { sacrifice, plain } = JSON.parse(readFileSync(join(DIR, 'puzzles.json'), 'utf8')) as { sacrifice: Puzzle[]; plain: Puzzle[] };
  const evals = await puzzleEvals([...sacrifice, ...plain]);
  const out: string[] = [];
  const summary: Record<string, unknown> = {};
  for (const [name, set] of [
    ['sacrifice', sacrifice],
    ['plain', plain],
  ] as const) {
    let sac = 0;
    let bril = 0;
    let great = 0;
    const byKind: Record<string, { n: number; bril: number; sac: number }> = {};
    const fps: string[] = [];
    for (const p of set) {
      const { facts, r } = classifyPuzzle(p, evals[p.id]);
      const k = (byKind[p.kind ?? 'all'] ??= { n: 0, bril: 0, sac: 0 });
      k.n++;
      // The rules' own sacrifice principle when they report one, else the static count.
      const held = (r as { brilliance?: { principles: { sacrifice: number } } }).brilliance?.principles.sacrifice;
      if ((held ?? facts.sacrifice) > 0) {
        sac++;
        k.sac++;
      }
      if (r.classification === 'brilliant') {
        bril++;
        k.bril++;
        if (name === 'plain') fps.push(`    ${p.id} ${p.kind} ${p.fen} ${p.uci} ${describe1(r)}`);
      }
      if (r.classification === 'great') great++;
    }
    summary[name] = { n: set.length, sacrifice: sac, brilliant: bril, great, byKind };
    out.push(`${name.padEnd(10)} n=${set.length}  sacrifice detected ${pct(sac, set.length)}  Brilliant ${pct(bril, set.length)}  Great ${pct(great, set.length)}`);
    for (const [kind, v] of Object.entries(byKind)) out.push(`    ${kind.padEnd(10)} n=${v.n}  sacrifice ${pct(v.sac, v.n)}  Brilliant ${pct(v.bril, v.n)}`);
    if (fps.length) out.push(`  Brilliant false positives (${fps.length}):`, ...fps.slice(0, 30));
  }
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, 'puzzles-summary.json'), JSON.stringify(summary, null, 1));
  process.stdout.write(out.join('\n') + '\n');
}

/** "sacrifice 82 (bestMove 1, sacrifice 1, ...)" when the classifier explains itself. */
function describe1(r: ReturnType<typeof classifyMove>): string {
  const b = (r as { brilliance?: { type: string; score: number; principles: Record<string, number> } }).brilliance;
  const base = `before ${(r.winBefore * 100).toFixed(0)} after ${(r.winAfter * 100).toFixed(0)} loss ${(r.loss * 100).toFixed(1)}`;
  if (!b) return base;
  const pr = Object.entries(b.principles)
    .map(([k, v]) => `${k} ${v.toFixed(2)}`)
    .join(', ');
  return `${base} | ${b.type} ${b.score.toFixed(0)} (${pr})`;
}

/* ------------------------------ Games ------------------------------ */

function records(): GameRecord[] {
  const text = readFileSync(join(DIR, 'games.pgn'), 'utf8');
  return text
    .split(/\n(?=\[Event )/)
    .filter((s) => s.trim())
    .map((pgn, i) => {
      const h = pgnHeaders(pgn);
      return {
        id: `g${i}`,
        pgn,
        white: { name: 'White', rating: Number(h.WhiteElo) },
        black: { name: 'Black', rating: Number(h.BlackElo) },
        result: (h.Result as GameResult) ?? '*',
        timeControl: h.TimeControl,
        endedAt: 0,
        source: 'api',
      };
    });
}

/** Re-classifies a saved review's moves with the current rules (same evals). */
function reclassify(r: SavedReview): SavedReview {
  const moves = r.moves.map((m, k) => {
    if (m.classification === 'book') return m;
    const prevMove = r.moves[k - 1];
    const lastCaptured = prevMove ? new Chess(prevMove.fenBefore).move(prevMove.san).captured !== undefined : false;
    const res = classifyMove({
      fenBefore: m.fenBefore,
      uci: m.uci,
      mover: m.color,
      pre: r.positions[k],
      post: r.positions[k + 1],
      prev: k > 0 && r.moves[k - 1].classification !== 'book' ? r.positions[k - 1] : undefined,
      isBook: false,
      rating: r[m.color].rating,
      lastMove: prevMove ? { to: prevMove.uci.slice(2, 4), captured: lastCaptured } : undefined,
      provisional: !r.positions[k].second,
    });
    return { ...m, classification: res.classification };
  });
  return { ...r, moves };
}

interface Suspect {
  score: number;
  line: string;
}

function suspicion(r: SavedReview, k: number): Suspect {
  const m = r.moves[k];
  const pre = r.positions[k];
  const post = r.positions[k + 1];
  const c = new Chess(m.fenBefore);
  const legal = c.moves().length;
  const inCheck = c.inCheck();
  const mv = c.move(m.san);
  const prev = r.moves[k - 1];
  const prevCaptured = prev ? !!new Chess(prev.fenBefore).move(prev.san).captured : false;
  const recapture = !!mv.captured && prevCaptured && prev.uci.slice(2, 4) === mv.to;
  const winPlain = expectedPoints(pre, m.color);
  const flags: string[] = [];
  if (legal <= 3) flags.push(`forced (${legal} legal)`);
  if (inCheck) flags.push('answers check');
  if (recapture) flags.push('recapture');
  if (mv.captured) flags.push('capture');
  if (mv.san.includes('+')) flags.push('check');
  if (winPlain > 0.8) flags.push(`already winning ${(winPlain * 100).toFixed(0)}%`);
  const res = classifyMove({
    fenBefore: m.fenBefore,
    uci: m.uci,
    mover: m.color,
    pre,
    post,
    isBook: false,
    rating: r[m.color].rating,
    lastMove: prev ? { to: prev.uci.slice(2, 4), captured: prevCaptured } : undefined,
  });
  const weight = flags.filter((f) => !['capture', 'check'].includes(f)).length * 2 + flags.length;
  const no = `${m.fenBefore.split(' ')[5]}${m.color === 'white' ? '.' : '...'}${m.san}`;
  return {
    score: weight,
    line: `  ${r.id} ${no} (${r[m.color].rating})  ${m.fenBefore}  ${m.uci}\n      ${formatEval(pre)} → ${formatEval(post)}  2nd ${pre.second?.move ?? '-'} ${pre.second ? formatEval({ ...pre.second, pv: [], depth: 0 }) : ''}  [${flags.join(', ') || 'no flags'}]\n      ${describe1(res)}`,
  };
}

async function runGames() {
  const gamesDir = join(OUT, 'games');
  mkdirSync(gamesDir, { recursive: true });
  const recs = records();
  let reviews: SavedReview[];
  if (process.env.SCALE_RECLASSIFY) {
    reviews = recs.map((rec) => reclassify(JSON.parse(readFileSync(join(gamesDir, `${rec.id}.json`), 'utf8'))));
  } else {
    const pool = await makePool();
    reviews = new Array(recs.length);
    let next = 0;
    // A few games at once keep every worker busy between analysis phases.
    await Promise.all(
      Array.from({ length: 3 }, async () => {
        while (next < recs.length) {
          const k = next++;
          const path = join(gamesDir, `${recs[k].id}.json`);
          if (existsSync(path)) {
            reviews[k] = JSON.parse(readFileSync(path, 'utf8'));
            continue;
          }
          const r = await analyzeRecord(recs[k], pool, BUDGETS.normal);
          if (!r) throw new Error(`${recs[k].id}: analysis failed`);
          writeFileSync(path, JSON.stringify(r));
          reviews[k] = r;
          if (k % 10 === 0) process.stdout.write(`  game ${k + 1}/${recs.length}\n`);
        }
      }),
    );
    pool.terminate();
  }

  const out: string[] = [];
  let bril = 0;
  let great = 0;
  const perGame: string[] = [];
  const suspects: Suspect[] = [];
  const bands: Record<string, { games: number; bril: number; great: number }> = {};
  for (const r of reviews) {
    const b = r.moves.filter((m) => m.classification === 'brilliant').length;
    const g = r.moves.filter((m) => m.classification === 'great').length;
    bril += b;
    great += g;
    const band = `${Math.floor(((r.white.rating! + r.black.rating!) / 2) / 200) * 200}`;
    const bb = (bands[band] ??= { games: 0, bril: 0, great: 0 });
    bb.games++;
    bb.bril += b;
    bb.great += g;
    perGame.push(`${r.id}:${b}/${g}`);
    r.moves.forEach((m, k) => m.classification === 'brilliant' && suspects.push(suspicion(r, k)));
  }
  const n = reviews.length;
  out.push(`games ${n}: Brilliant ${bril} (${(bril / n).toFixed(2)}/game, 1 per ${(n / Math.max(1, bril)).toFixed(1)} games), Great ${great} (${(great / n).toFixed(2)}/game)`);
  for (const [band, v] of Object.entries(bands)) out.push(`  ${band}-${Number(band) + 199}: ${v.games} games, Brilliant ${v.bril}, Great ${v.great} (${(v.great / v.games).toFixed(2)}/game)`);
  out.push(`per game (Brilliant/Great): ${perGame.join(' ')}`);
  suspects.sort((a, b) => b.score - a.score);
  out.push(`Brilliants, most suspicious first (${suspects.length}):`, ...suspects.slice(0, 20).map((s) => s.line));
  writeFileSync(join(OUT, 'games-summary.json'), JSON.stringify({ games: n, brilliant: bril, great, bands }, null, 1));
  writeFileSync(join(OUT, 'games-report.txt'), out.join('\n') + '\n');
  process.stdout.write(out.join('\n') + '\n');
}

describe.runIf(process.env.SCALE)('scale check', () => {
  it.runIf(process.env.SCALE === 'puzzles' || process.env.SCALE === 'all')('puzzles', runPuzzles, 3_600_000);
  it.runIf(process.env.SCALE === 'games' || process.env.SCALE === 'all')('games', runGames, 7_200_000);
});
