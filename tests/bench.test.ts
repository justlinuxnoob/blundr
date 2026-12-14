import { describe, it } from 'vitest';
import { GameAnalysis } from '../src/engine/analyzer';
import { BUDGETS } from '../src/engine/engine';
import { EnginePool } from '../src/engine/pool';
import { nodeEngine } from './node-engine';
import { KASPAROV_TOPALOV } from './games';
import { OPERA, plyList } from './opera';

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
