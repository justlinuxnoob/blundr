import { describe, expect, it } from 'vitest';
import { QuickEval } from '../src/engine/quick-eval';
import { VariationTree, isMain, isPromotion, legalDests, sameCursor, type Cursor } from '../src/shared/variations';
import { nodeEngine } from './node-engine';
import { plyList } from './opera';

const game = plyList('e4 e5 Nf3 Nc6 Bb5');
const tree = () => new VariationTree(game.fens, game.plies);

describe('variation tree', () => {
  it('playing the game move stays on the main line', () => {
    expect(tree().play({ main: 2 }, 'g1f3')).toEqual({ main: 3 });
  });

  it('a different move starts a variation under that position', () => {
    const t = tree();
    const c = t.play({ main: 2 }, 'f1c4')!;
    expect(isMain(c)).toBe(false);
    const n = t.node(c)!;
    expect(n.san).toBe('Bc4');
    expect(n.moveNo).toBe(2);
    expect(n.color).toBe('white');
    expect(t.branches.get(2)).toEqual([n.id]);
    expect(t.root(c)).toBe(2);
  });

  it('variations continue and branch again', () => {
    const t = tree();
    const a = t.play({ main: 2 }, 'f1c4')!;
    const b = t.play(a, 'g8f6')!;
    const b2 = t.play(a, 'f8c5')!;
    expect(t.node(a)!.children).toHaveLength(2);
    expect(t.path(b2).map((n) => n.san)).toEqual(['Bc4', 'Bc5']);
    expect(t.next(a)).toEqual(b);
    expect(t.prev(b)).toEqual(a);
    expect(t.prev(a)).toEqual({ main: 2 });
    expect(t.root(b2)).toBe(2);
  });

  it('replaying a move reuses the existing variation', () => {
    const t = tree();
    const a = t.play({ main: 0 }, 'd2d4')!;
    expect(t.play({ main: 0 }, 'd2d4')).toEqual(a);
    expect(t.nodes.size).toBe(1);
  });

  it('rejects illegal moves', () => {
    expect(tree().play({ main: 0 }, 'e2e5')).toBeNull();
  });

  it('walks the main line with next/prev and stops at both ends', () => {
    const t = tree();
    let c: Cursor = { main: 0 };
    for (let i = 0; i < 10; i++) c = t.next(c);
    expect(c).toEqual({ main: 5 });
    expect(t.prev({ main: 0 })).toEqual({ main: 0 });
    expect(sameCursor(t.next({ main: 4 }), { main: 5 })).toBe(true);
  });

  it('a variation move with no continuation stays put on next()', () => {
    const t = tree();
    const a = t.play({ main: 5 }, 'a7a6')!;
    expect(t.next(a)).toEqual(a);
  });
});

describe('legal moves and promotion', () => {
  it('lists legal destinations for chessground', () => {
    const d = legalDests(game.fens[0]);
    expect(d.get('e2')).toEqual(['e3', 'e4']);
    expect(d.get('g1')?.sort()).toEqual(['f3', 'h3']);
    expect(d.has('e1')).toBe(false);
  });

  it('detects promotions, including capture-promotions', () => {
    const fen = '1r5k/P7/8/8/8/8/8/K7 w - - 0 1';
    expect(isPromotion(fen, 'a7', 'a8')).toBe(true);
    expect(isPromotion(fen, 'a7', 'b8')).toBe(true);
    expect(isPromotion(fen, 'a1', 'a2')).toBe(false);
  });

  it('plays an under-promotion into a variation', () => {
    const fen = '1r5k/P7/8/8/8/8/8/K7 w - - 0 1';
    const t = new VariationTree([fen], []);
    const n = t.node(t.play({ main: 0 }, 'a7b8n')!)!;
    expect(n.san).toBe('axb8=N');
    expect(n.captured).toBe(true);
  });
});

describe('quick engine check', () => {
  it('a new request supersedes the one in progress', async () => {
    const q = new QuickEval(nodeEngine, { ms: 3000, nodes: 50_000_000 });
    const t0 = Date.now();
    const first = q.evaluate([game.fens[0]]);
    await new Promise((r) => setTimeout(r, 300));
    const second = q.evaluate([game.fens[1]]);
    expect(await first).toBeNull();
    const r = await second;
    expect(r).toHaveLength(1);
    expect(r![0].best).toMatch(/^[a-h][1-8][a-h][1-8]/);
    // The first search was stopped, so both together take about one search, not two.
    expect(Date.now() - t0).toBeLessThan(5500);
    q.terminate();
  }, 30_000);

  it('cancel() drops the pending result', async () => {
    const q = new QuickEval(nodeEngine, { ms: 2000, nodes: 50_000_000 });
    const p = q.evaluate([game.fens[2]]);
    q.cancel();
    expect(await p).toBeNull();
    q.terminate();
  }, 30_000);
});
