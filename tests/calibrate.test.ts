import { readFileSync, writeFileSync } from 'node:fs';
import { Chess } from 'chess.js';
import { describe, it } from 'vitest';
import { BUDGETS } from '../src/engine/engine';
import { EnginePool } from '../src/engine/pool';
import { analyzeRecord } from '../src/engine/review-builder';
import { CLASSIFICATIONS, formatEval } from '../src/shared/analysis';
import { pgnHeaders } from '../src/shared/chesscom';
import type { GameRecord, GameResult } from '../src/shared/types';
import { KASPAROV_TOPALOV } from './games';
import { nodeEngine } from './node-engine';
import { OPERA } from './opera';

/*
 * Opt-in calibration report: CALIBRATE=1 npx vitest run tests/calibrate.test.ts
 * Runs the full pipeline at Normal on the Opera Game and Kasparov–Topalov, plus
 * any local PGN files in CALIBRATE_PGN (comma-separated paths). Prints every
 * non-trivial move and the totals. Nothing is written unless CALIBRATE_DUMP
 * names a folder for the finished reviews (JSON).
 */

function record(pgn: string, id: string): GameRecord {
  const h = pgnHeaders(pgn);
  const rating = (v?: string) => (v && /^\d+$/.test(v) ? Number(v) : undefined);
  return {
    id,
    pgn,
    white: { name: h.White ?? 'White', rating: rating(h.WhiteElo) },
    black: { name: h.Black ?? 'Black', rating: rating(h.BlackElo) },
    result: (h.Result as GameResult) ?? '*',
    timeControl: h.TimeControl,
    endedAt: 0,
    source: 'api',
  };
}

const sansToPgn = (sans: string) => {
  const c = new Chess();
  for (const s of sans.split(' ')) c.move(s);
  return c.pgn();
};

const SHOWN = new Set(['brilliant', 'great', 'miss', 'inaccuracy', 'mistake', 'blunder']);

describe.runIf(process.env.CALIBRATE)('calibration report (Normal)', () => {
  it('prints classifications and totals', async () => {
    const games: [string, GameRecord][] = [
      ['Opera Game', record(sansToPgn(OPERA), 'opera')],
      ['Kasparov–Topalov', record(sansToPgn(KASPAROV_TOPALOV), 'kt')],
    ];
    for (const [i, path] of (process.env.CALIBRATE_PGN ?? '').split(',').filter(Boolean).entries()) {
      games.push([`Local game ${i + 1}`, record(readFileSync(path, 'utf8'), `local${i}`)]);
    }
    const pool = new EnginePool(nodeEngine, Math.max(1, Math.min(8, (await import('node:os')).availableParallelism() - 1)));
    await pool.init();
    const out: string[] = [];
    for (const [name, rec] of games) {
      const r = await analyzeRecord(rec, pool, BUDGETS.normal);
      if (!r) throw new Error(`${name}: analysis failed`);
      if (process.env.CALIBRATE_DUMP) writeFileSync(`${process.env.CALIBRATE_DUMP}/${rec.id}.json`, JSON.stringify(r));
      out.push(`\n=== ${name} (${rec.white.rating ?? '?'} vs ${rec.black.rating ?? '?'})`);
      for (const m of r.moves) {
        if (!SHOWN.has(m.classification) && !process.env.CALIBRATE_ALL) continue;
        const no = `${m.fenBefore.split(' ')[5]}${m.color === 'white' ? '.' : '...'}${m.san}`;
        const pre = r.positions[m.ply - 1];
        const post = r.positions[m.ply];
        const second = pre.second ? ` 2nd ${pre.second.move} ${formatEval({ ...pre.second, pv: [], depth: 0 })}` : '';
        out.push(
          `  ${no.padEnd(12)} ${m.classification.padEnd(10)} drop ${m.winDrop.toFixed(1).padStart(5)}  acc ${m.accuracy.toFixed(0).padStart(3)}  ${formatEval(pre).padStart(6)} → ${formatEval(post).padEnd(6)} best ${pre.best ?? '-'}${second}`,
        );
      }
      for (const c of ['white', 'black'] as const) {
        const counts = CLASSIFICATIONS.filter((k) => r.counts[c][k]).map((k) => `${k} ${r.counts[c][k]}`).join(', ');
        const rating = r.gameRating?.[c] !== undefined ? `  game rating ${r.gameRating[c]}` : '';
        out.push(`  ${c.padEnd(5)} accuracy ${r.accuracy[c].toFixed(1)}${rating}  ${counts}`);
      }
    }
    pool.terminate();
    process.stdout.write(out.join('\n') + '\n');
  }, 1_800_000);
});
