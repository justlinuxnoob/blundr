import { describe, it } from 'vitest';
import { GameAnalysis } from '../src/engine/analyzer';
import { BUDGETS } from '../src/engine/engine';
import { EnginePool } from '../src/engine/pool';
import { nodeEngine } from './node-engine';
import { OPERA, plyList } from './opera';

/** Kasparov vs Topalov, Wijk aan Zee 1999 (87 plies). */
const KASPAROV_TOPALOV =
  'e4 d6 d4 Nf6 Nc3 g6 Be3 Bg7 Qd2 c6 f3 b5 Nge2 Nbd7 Bh6 Bxh6 Qxh6 Bb7 a3 e5 O-O-O Qe7 Kb1 a6 Nc1 O-O-O Nb3 exd4 Rxd4 c5 Rd1 Nb6 g3 Kb8 Na5 Ba8 Bh3 d5 Qf4+ Ka7 Rhe1 d4 Nd5 Nbxd5 exd5 Qd6 Rxd4 cxd4 Re7+ Kb6 Qxd4+ Kxa5 b4+ Ka4 Qc3 Qxd5 Ra7 Bb7 Rxb7 Qc4 Qxf6 Kxa3 Qxa6+ Kxb4 c3+ Kxc3 Qa1+ Kd2 Qb2+ Kd1 Bf1 Rd2 Rd7 Rxd7 Bxc4 bxc4 Qxh8 Rd3 Qa8 c3 Qa4+ Ke1 f4 f5 Kc1 Rd2 Qa7';

/* Opt-in benchmark: BENCH=1 npm run bench. Uses Node child processes as workers. */
describe.runIf(process.env.BENCH)('benchmark (Normal)', () => {
  it('times 1, 2, 4 and max workers', async () => {
    const max = Math.max(1, Math.min(8, (await import('node:os')).availableParallelism() - 1));
    const rows: string[] = [];
    for (const [name, sans] of [['Opera Game', OPERA], ['Kasparov–Topalov', KASPAROV_TOPALOV]] as const) {
      const { fens, plies } = plyList(sans);
      for (const workers of [...new Set([1, 2, 4, max])]) {
        const pool = new EnginePool(nodeEngine, workers);
        await pool.init();
        const a = new GameAnalysis(fens, plies, {}, pool, BUDGETS.normal);
        await a.run();
        pool.terminate();
        rows.push(`${name.padEnd(18)} ${String(plies.length).padStart(3)} plies  ${String(workers).padStart(2)} workers  first results ${(a.stats.quickMs / 1000).toFixed(1)}s  done ${(a.stats.totalMs / 1000).toFixed(1)}s`);
      }
    }
    console.log('\n' + rows.join('\n'));
  }, 1_800_000);
});
