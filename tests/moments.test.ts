import { describe, expect, it } from 'vitest';
import { clockData, explainMove, formatClock, isTimeTrouble, parseClocks } from '../src/shared/moments';
import type { MoveReview, PositionEval } from '../src/shared/types';

const ev = (win: number, extra: Partial<PositionEval> = {}): PositionEval => ({ win, pv: [], depth: 16, ...extra });

describe('explainMove', () => {
  const fenBefore = 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3';
  it('names a hanging piece', () => {
    const p = { san: 'Ng5', uci: 'f3g5', color: 'white' as const, fenBefore, fenAfter: 'r1bqkbnr/pppp1ppp/2n5/4p1N1/4P3/8/PPPP1PPP/RNBQKB1R b KQkq - 3 3' };
    expect(explainMove(p, ev(55, { best: 'f1c4' }), ev(20), 0.55, 0.2)).toBe('hangs the knight');
  });
  it('reports allowing mate', () => {
    const p = { san: 'a3', uci: 'a2a3', color: 'white' as const, fenBefore, fenAfter: fenBefore };
    expect(explainMove(p, ev(55), ev(0, { mate: -2 }), 0.55, 0)).toBe('allows mate in 2');
  });
  it('reports a missed mate', () => {
    const p = { san: 'a3', uci: 'a2a3', color: 'white' as const, fenBefore, fenAfter: fenBefore };
    expect(explainMove(p, ev(100, { mate: 3 }), ev(80, { cp: 300 }), 1, 0.8)).toBe('misses mate in 3');
  });
});

describe('clocks', () => {
  const pgn = `[TimeControl "180+2"]\n\n1. e4 {[%clk 0:03:02]} 1... e5 {[%clk 0:03:01.5]} 2. Nf3 {[%clk 0:02:50]} 2... Nc6 {[%clk 0:00:20]} *`;
  const plies = ['white', 'black', 'white', 'black'].map((color) => ({ color: color as 'white' | 'black' }));
  it('parses %clk comments', () => {
    expect(parseClocks(pgn)).toEqual([182, 181.5, 170, 20]);
  });
  it('computes time spent and time left before each move', () => {
    const c = clockData(pgn, plies, '180+2')!;
    expect(c[2]).toEqual({ left: 170, before: 182, spent: 14 });
    expect(c[3].before).toBe(181.5);
    expect(c[3].spent).toBeCloseTo(163.5);
  });
  it('skips games without clocks or with daily time controls', () => {
    expect(clockData('1. e4 e5 *', plies.slice(0, 2), '180+2')).toBeUndefined();
    expect(clockData(pgn, plies, '1/86400')).toBeUndefined();
  });
  it('flags blunders made under 30 seconds as time trouble', () => {
    const m = { classification: 'blunder', clockBefore: 12 } as MoveReview;
    expect(isTimeTrouble(m)).toBe(true);
    expect(isTimeTrouble({ ...m, clockBefore: 45 })).toBe(false);
    expect(isTimeTrouble({ ...m, classification: 'mistake' })).toBe(false);
  });
  it('formats clocks', () => {
    expect(formatClock(5.25)).toBe('5.3s');
    expect(formatClock(75)).toBe('1:15');
  });
});
