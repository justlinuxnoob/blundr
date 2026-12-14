import { describe, expect, it } from 'vitest';
import { classifyMove, effectiveSacrifice, isFreeCapture, sacrificeInfo, sacrificeSize } from '../src/shared/classify';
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
    // 13...Rxd7 takes back on d7, where the rook can be taken again (not a free piece).
    const m = operaMove(13, 'Rxd7', 'b');
    const base = { ...m, pre: ev(0.3, { best: m.uci, second: { move: 'e7e6', win: 60 } }), post: ev(0.3), isBook: false };
    expect(classifyMove({ ...base, lastMove: { to: 'd7', captured: true } }).classification).toBe('best');
    expect(classifyMove(base).classification).toBe('great');
  });
  it('is not awarded for taking a piece that was simply hanging', () => {
    // 11.Bxb5+ picks up the b5 pawn for free.
    const m = operaMove(11, 'Bxb5+');
    const r = classifyMove({ ...m, pre: ev(0.8, { best: m.uci, second: { move: 'c4d5', win: 50 } }), post: ev(0.8), isBook: false });
    expect(r.classification).toBe('best');
  });
  it('a turning point needs a smaller gap: the best move holds, the 2nd-best loses', () => {
    // 0.40 vs 0.33: only 0.07 apart, but the 2nd-best drops into a losing position.
    const pre = (second: number) => ev(0.4, { best: 'e2e4', second: { move: 'd2d4', win: second } });
    expect(classifyMove({ fenBefore: START, uci: 'e2e4', mover: 'white', pre: pre(33), post: ev(0.4), isBook: false }).classification).toBe('great');
    expect(classifyMove({ fenBefore: START, uci: 'e2e4', mover: 'white', pre: pre(37), post: ev(0.4), isBook: false }).classification).toBe('best');
  });
  it('is not awarded when the 2nd-best move still wins easily', () => {
    const r = classifyMove({ fenBefore: START, uci: 'e2e4', mover: 'white', pre: ev(1, { cp: 2000, best: 'e2e4', second: { move: 'd2d4', win: 95, cp: 800 } }), post: ev(1, { cp: 2000 }), isBook: false });
    expect(r.classification).toBe('best');
  });
  it('is not awarded when the "best" move still loses a lot (engine disagreement)', () => {
    const r = classifyMove({ fenBefore: START, uci: 'e2e4', mover: 'white', pre: ev(0.6, { best: 'e2e4', second: { move: 'd2d4', win: 30 } }), post: ev(0.5), isBook: false });
    expect(r.classification).toBe('best');
  });
  it('is not awarded in an already lost position', () => {
    const r = classifyMove({ fenBefore: START, uci: 'e2e4', mover: 'white', pre: ev(0.1, { best: 'e2e4', second: { move: 'd2d4', win: 0 } }), post: ev(0.1), isBook: false });
    expect(r.classification).toBe('best');
  });
});

describe('sacrifice detection (static exchange)', () => {
  // f7 is guarded only by the king and attacked by the queen on f4.
  const CASTLE = 'r3k2r/ppp2ppp/8/8/5Q2/8/PPP2PPP/R3K2R b KQkq - 0 1';
  it('castling queenside is never a sacrifice, even when it leaves a pawn unguarded', () => {
    expect(sacrificeInfo(CASTLE, 'e8c8')).toEqual({ size: 0, movedPiece: false });
  });
  it('castling kingside is never a sacrifice', () => {
    expect(sacrificeSize(CASTLE, 'e8g8')).toBe(0);
  });
  it('the same pawn left behind by a king walk would be 1 pawn, but not the moved piece', () => {
    const info = sacrificeInfo(CASTLE, 'e8d8');
    expect(info).toMatchObject({ size: 1, movedPiece: false });
    expect(effectiveSacrifice(info)).toBe(0);
  });
  it('castling is not Brilliant for a low-rated player', () => {
    const r = classifyMove({
      fenBefore: CASTLE,
      uci: 'e8c8',
      mover: 'black',
      pre: ev(0.5, { cp: 0, best: 'h7h5', second: { move: 'e8c8', win: 50, cp: 0 } }),
      post: ev(0.5, { cp: 0 }),
      isBook: false,
      rating: 525,
    });
    expect(r.classification).not.toBe('brilliant');
  });
  it('a knight left hanging elsewhere still counts', () => {
    // Nothing guards the c3 knight from the b4 bishop; White plays h3 anyway.
    const fen = 'rnbqk2r/pppp1ppp/5n2/4p3/1b2P3/2N5/P1P2PPP/R1BQKBNR w KQkq - 0 4';
    const info = sacrificeInfo(fen, 'h2h3');
    expect(info).toMatchObject({ size: 3, movedPiece: false });
    expect(effectiveSacrifice(info)).toBe(3);
  });
  it('en passant: a pawn taken back is no sacrifice, a free one is a free capture', () => {
    const traded = 'k7/2p5/8/3pP3/8/8/8/K7 w - d6 0 1';
    expect(sacrificeSize(traded, 'e5d6')).toBe(0);
    expect(isFreeCapture(traded, 'e5d6')).toBe(false);
    const free = 'k7/8/8/3pP3/8/8/8/K7 w - d6 0 1';
    expect(sacrificeSize(free, 'e5d6')).toBe(-1);
    expect(isFreeCapture(free, 'e5d6')).toBe(true);
  });
  it('promotions are never sacrifices, even when the new queen is taken', () => {
    const fen = '3r3k/4P3/8/8/8/8/8/4K3 w - - 0 1';
    expect(sacrificeSize(fen, 'e7e8q')).toBe(0);
    expect(sacrificeSize(fen, 'e7d8q')).toBe(0);
  });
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

  it('below 1200, a piece sacrifice may be short of best (up to an Inaccuracy)', () => {
    // 16.Qb8+ as a stand-in for a sacrifice that costs 0.08 expected points.
    const m = operaMove(16, 'Qb8+');
    const base = { ...m, pre: ev(0.6, { cp: 120, best: 'b3b7', second: { move: m.uci, win: 55, cp: 30 } }), post: ev(0.52, { cp: 20 }), isBook: false };
    expect(classifyMove({ ...base, rating: 630 }).classification).toBe('brilliant');
    expect(classifyMove({ ...base, rating: 1600 }).classification).not.toBe('brilliant');
  });

  it('no "victory lap" for low-rated players either: +6 is decided at any rating', () => {
    const m = operaMove(16, 'Qb8+');
    const r = classifyMove({
      ...m,
      pre: ev(0.98, { cp: 700, best: m.uci, second: { move: 'b3b7', win: 96, cp: 660 } }),
      post: ev(0.98, { cp: 700 }),
      isBook: false,
      rating: 600,
    });
    expect(r.classification).not.toBe('brilliant');
  });

  it('a book move stays Book', () => {
    const m = operaMove(16, 'Qb8+');
    const r = classifyMove({ ...m, pre: ev(1, { mate: 2, best: m.uci }), post: ev(1, { mate: 1 }), isBook: true });
    expect(r.classification).toBe('book');
  });
});

describe('Miss', () => {
  // White POV cp evals; Black just blundered (prev → pre), White's reply is classified.
  const base = {
    fenBefore: START,
    uci: 'a2a3',
    mover: 'white' as const,
    isBook: false,
  };
  const cp = (c: number, extra: Partial<PositionEval> = {}) => ev(0.5, { cp: c, ...extra });

  it('gives back most of what the opponent handed over', () => {
    const r = classifyMove({ ...base, prev: cp(0), pre: cp(500, { best: 'e2e4' }), post: cp(50) });
    expect(r.classification).toBe('miss');
  });
  it('is a plain Mistake/Blunder when there was no gift', () => {
    const r = classifyMove({ ...base, prev: cp(480), pre: cp(500, { best: 'e2e4' }), post: cp(50) });
    expect(r.classification).toBe('blunder');
  });
  it('is not a Miss when most of the gift is kept', () => {
    // Gift of a whole queen, then a mistake that still leaves White clearly better.
    const r = classifyMove({ ...base, prev: cp(-100), pre: cp(900, { best: 'e2e4' }), post: cp(450) });
    expect(r.classification).not.toBe('miss');
  });
  it('an inaccuracy after a gift stays an Inaccuracy', () => {
    const r = classifyMove({ ...base, prev: cp(0), pre: cp(300, { best: 'e2e4' }), post: cp(200) });
    expect(r.classification).toBe('inaccuracy');
  });
});
