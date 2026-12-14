import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEPTHS, type Engine } from '../src/engine/engine';
import { terminalEval, toPositionEval } from '../src/shared/evaluate';
import { classifyMove } from '../src/shared/classify';
import type { PositionEval } from '../src/shared/types';
import { nodeEngine } from './node-engine';
import { operaMove } from './opera';

/* Real Stockfish 19 (the same lite build the extension ships) at Normal depth. */

let engine: Engine;
beforeAll(async () => {
  engine = nodeEngine();
  await engine.init();
});
afterAll(() => engine?.terminate());

async function evaluate(fen: string): Promise<PositionEval> {
  const t = terminalEval(fen);
  if (t) return t;
  await engine.newGame();
  return toPositionEval(fen, await engine.analyze(fen, DEPTHS.normal.depth, DEPTHS.normal.ms));
}

async function classifyOpera(moveNo: number, san: string) {
  const m = operaMove(moveNo, san);
  return classifyMove({ ...m, pre: await evaluate(m.fenBefore), post: await evaluate(m.fenAfter), isBook: false });
}

describe('Opera Game with real Stockfish', () => {
  it('16.Qb8+ is Brilliant', async () => {
    expect((await classifyOpera(16, 'Qb8+')).classification).toBe('brilliant');
  });
  it('15.Bxd7+ is a top move but not Brilliant', async () => {
    const c = (await classifyOpera(15, 'Bxd7+')).classification;
    expect(['best', 'great', 'excellent']).toContain(c);
  });
  it('17.Rd8# is Best', async () => {
    expect(['best', 'great']).toContain((await classifyOpera(17, 'Rd8#')).classification);
  });
  it('15...Nxd7 is not the engine move (Black was already lost, so it costs little)', async () => {
    const r = await classifyOpera(15, 'Nxd7');
    expect(['best', 'great', 'brilliant']).not.toContain(r.classification);
    expect(r.winBefore).toBeLessThan(0.05);
  });
});
