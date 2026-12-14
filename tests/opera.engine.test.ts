import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GameAnalysis } from '../src/engine/analyzer';
import { BUDGETS } from '../src/engine/engine';
import { EnginePool } from '../src/engine/pool';
import { nodeEngine } from './node-engine';
import { OPERA, plyList } from './opera';

/* The full pipeline (book skip, quick pass, node budgets, targeted MultiPV 2)
   with the same Stockfish 19 Lite build the extension ships, at Normal. */

let pool: EnginePool;
let classes: Record<string, string> = {};

beforeAll(async () => {
  pool = new EnginePool(nodeEngine, 2);
  await pool.init();
  const { fens, plies } = plyList(OPERA);
  const a = new GameAnalysis(fens, plies, {}, pool, BUDGETS.normal);
  await a.run();
  classes = Object.fromEntries(plies.map((p, k) => [`${Number(p.fenBefore.split(' ')[5])}${p.color === 'white' ? '.' : '...'}${p.san}`, a.results[k]!.classification]));
});
afterAll(() => pool?.terminate());

describe('Opera Game, full pipeline at Normal', () => {
  it('16.Qb8+ is Brilliant', () => expect(classes['16.Qb8+']).toBe('brilliant'));
  it('15.Bxd7+ is a top move but not Brilliant', () => expect(['best', 'great', 'excellent']).toContain(classes['15.Bxd7+']));
  it('17.Rd8# is Best', () => expect(classes['17.Rd8#']).toBe('best'));
  it('the opening is Book', () => expect(classes['1.e4']).toBe('book'));
  it('no move is left unclassified', () => expect(Object.values(classes).every(Boolean)).toBe(true));
});

describe('determinism', () => {
  it('gives identical results with 1 and 3 workers', async () => {
    const { fens, plies } = plyList(OPERA);
    const runWith = async (size: number) => {
      const p = new EnginePool(nodeEngine, size);
      await p.init();
      const a = new GameAnalysis(fens, plies, {}, p, BUDGETS.normal);
      await a.run();
      p.terminate();
      return a.results.map((r) => r!.classification).join(' ');
    };
    expect(await runWith(1)).toBe(await runWith(3));
  });
});
