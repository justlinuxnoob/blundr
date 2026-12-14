import { describe, expect, it } from 'vitest';
import { classifyMove, sacrificeSize } from '../src/shared/classify';
import { CLASSIFY } from '../src/shared/classify-config';
import type { PositionEval } from '../src/shared/types';
import { operaMove } from './opera';

/** Builds an eval from White's win chance (0..1) with optional extras. */
const ev = (win: number, extra: Partial<PositionEval> = {}): PositionEval => ({ win: win * 100, pv: [], depth: 16, ...extra });

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

describe('chess.com expected-points cutoffs', () => {
  const cases: [number, string][] = [
    [0.01, 'excellent'],
    [0.02, 'excellent'],
    [0.04, 'good'],
    [0.05, 'good'],
    [0.07, 'inaccuracy'],
    [0.1, 'inaccuracy'],
    [0.15, 'mistake'],
    [0.2, 'mistake'],
    [0.25, 'blunder'],
  ];
  for (const [loss, expected] of cases) {
    it(`loss ${loss} → ${expected}`, () => {
      const r = classifyMove({
        fenBefore: START,
        uci: 'a2a3',
        mover: 'white',
        pre: ev(0.6, { best: 'e2e4', second: { move: 'd2d4', win: 59 } }),
        post: ev(0.6 - loss),
        isBook: false,
      });
      expect(r.classification).toBe(expected);
    });
  }

  it('the engine move is Best', () => {
    const r = classifyMove({ fenBefore: START, uci: 'e2e4', mover: 'white', pre: ev(0.55, { best: 'e2e4', second: { move: 'd2d4', win: 54 } }), post: ev(0.55), isBook: false });
    expect(r.classification).toBe('best');
  });
});

describe('Great', () => {
  it('is the only good move (2nd best ≥ 0.10 worse)', () => {
    const r = classifyMove({ fenBefore: START, uci: 'e2e4', mover: 'white', pre: ev(0.55, { best: 'e2e4', second: { move: 'd2d4', win: 40 } }), post: ev(0.55), isBook: false });
    expect(r.classification).toBe('great');
  });
  it('is not awarded when the 2nd-best move is nearly as good', () => {
    const r = classifyMove({ fenBefore: START, uci: 'e2e4', mover: 'white', pre: ev(0.55, { best: 'e2e4', second: { move: 'd2d4', win: 50 } }), post: ev(0.55), isBook: false });
    expect(r.classification).toBe('best');
  });
  it('is not awarded for delivering checkmate', () => {
    const m = operaMove(17, 'Rd8#');
    const r = classifyMove({ ...m, pre: ev(1, { mate: 1, best: m.uci, second: { move: 'b3b7', win: 30 } }), post: { win: 100, mate: 0, pv: [], depth: 0, terminal: 'checkmate' }, isBook: false });
    expect(r.classification).toBe('best');
  });
  it('is not awarded for a plain recapture', () => {
    const m = operaMove(11, 'Bxb5+');
    const base = { ...m, pre: ev(0.8, { best: m.uci, second: { move: 'c4d5', win: 50 } }), post: ev(0.8), isBook: false };
    expect(classifyMove({ ...base, lastMove: { to: 'b5', captured: true } }).classification).toBe('best');
    expect(classifyMove(base).classification).toBe('great');
  });
  it('is not awarded in an already lost position', () => {
    const r = classifyMove({ fenBefore: START, uci: 'e2e4', mover: 'white', pre: ev(0.1, { best: 'e2e4', second: { move: 'd2d4', win: 0 } }), post: ev(0.1), isBook: false });
    expect(r.classification).toBe('best');
  });
});

describe('sacrifice detection (static exchange)', () => {
  it('16.Qb8+ gives up the queen', () => {
    const m = operaMove(16, 'Qb8+');
    expect(sacrificeSize(m.fenBefore, m.uci)).toBe(9);
  });
  it('15.Bxd7+ wins material, so it is not a sacrifice', () => {
    const m = operaMove(15, 'Bxd7+');
    expect(sacrificeSize(m.fenBefore, m.uci)).toBeLessThan(0);
  });
  it("King's Gambit 2.f4 offers one pawn", () => {
    expect(sacrificeSize('rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2', 'f2f4')).toBe(1);
  });
  it('a defended pawn push is not a sacrifice', () => {
    expect(sacrificeSize(START, 'e2e4')).toBe(0);
  });
});

describe('Brilliant', () => {
  it('16.Qb8+!! (queen sacrifice, mate next move)', () => {
    const m = operaMove(16, 'Qb8+');
    const r = classifyMove({
      ...m,
      pre: ev(1, { mate: 2, best: m.uci, second: { move: 'b3b7', win: 80 } }),
      post: ev(1, { mate: 1 }),
      isBook: false,
    });
    expect(r.classification).toBe('brilliant');
  });

  it('15.Bxd7+ is not brilliant (it wins material)', () => {
    const m = operaMove(15, 'Bxd7+');
    const r = classifyMove({
      ...m,
      pre: ev(0.99, { cp: 1190, best: m.uci, second: { move: 'g5f6', win: 95 } }),
      post: ev(0.99, { cp: 1190 }),
      isBook: false,
    });
    expect(r.classification).not.toBe('brilliant');
  });

  it('no "victory lap": a sacrifice when the 2nd-best move also wins easily', () => {
    const m = operaMove(16, 'Qb8+');
    const r = classifyMove({
      ...m,
      pre: ev(0.97, { cp: 900, best: m.uci, second: { move: 'b3b7', win: 96 } }),
      post: ev(0.97, { cp: 900 }),
      isBook: false,
    });
    expect(r.classification).toBe('best');
  });

  it('the forced-mate exception applies even when already winning', () => {
    const m = operaMove(16, 'Qb8+');
    const r = classifyMove({
      ...m,
      pre: ev(1, { mate: 2, best: m.uci, second: { move: 'b3b7', win: 99 } }),
      post: ev(1, { mate: 1 }),
      isBook: false,
    });
    expect(r.classification).toBe('brilliant');
  });

  it('needs the position to stay good after the sacrifice', () => {
    const m = operaMove(16, 'Qb8+');
    const r = classifyMove({
      ...m,
      pre: ev(0.4, { cp: -50, best: m.uci, second: { move: 'b3b7', win: 30 } }),
      post: ev(0.4, { cp: -50 }),
      isBook: false,
    });
    expect(r.classification).not.toBe('brilliant');
  });

  it(`a 1-pawn sacrifice counts below ${CLASSIFY.brilliant.lowRatedBelow}, not above`, () => {
    const base = {
      fenBefore: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2',
      uci: 'f2f4',
      mover: 'white' as const,
      pre: ev(0.55, { best: 'f2f4', second: { move: 'g1f3', win: 54 } }),
      post: ev(0.55),
      isBook: false,
    };
    expect(classifyMove({ ...base, rating: 900 }).classification).toBe('brilliant');
    expect(classifyMove({ ...base, rating: 1600 }).classification).toBe('best');
  });

  it('a book move stays Book', () => {
    const m = operaMove(16, 'Qb8+');
    const r = classifyMove({ ...m, pre: ev(1, { mate: 2, best: m.uci }), post: ev(1, { mate: 1 }), isBook: true });
    expect(r.classification).toBe('book');
  });
});
