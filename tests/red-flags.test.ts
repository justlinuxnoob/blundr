import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { parseGame } from '../src/engine/review-builder';
import { brilliance, materialPath } from '../src/shared/brilliant';
import { classifyMove, moveFacts, type ClassifyInput } from '../src/shared/classify';
import { bookName, isBookPosition } from '../src/shared/openings';
import { wrongLabelUrl } from '../src/shared/report-link';
import type { GameRecord, PositionEval } from '../src/shared/types';
import { operaMove } from './opera';

/*
 * One test (or more) per red-flag category of the audit (tests/audit.test.ts):
 * the general rules that keep Brilliant, Great and Miss off moves that should
 * never carry them. Evals are hand-built so that only the rule decides.
 */

/** White-POV centipawn eval. */
const cp = (c: number, extra: Partial<PositionEval> = {}): PositionEval => ({
  win: 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * c)) - 1),
  cp: c,
  pv: [],
  depth: 18,
  ...extra,
});
/** Eval from White's win chance (0..1). */
const win = (w: number, extra: Partial<PositionEval> = {}): PositionEval => ({ win: w * 100, pv: [], depth: 18, ...extra });

const fenAfter = (sans: string) => {
  const c = new Chess();
  for (const s of sans.split(' ')) c.move(s);
  return c.fen();
};
const withMoveNo = (fen: string, n: number) => fen.split(' ').slice(0, 5).concat(String(n)).join(' ');

/** The engine fully agrees with the move: best, 2nd-best 1.5 pawns worse, eval holds; `pv` after the move. */
function agreed(fen: string, uci: string, whiteCp: number, pv: string[] = [], extra: Partial<ClassifyInput> = {}): ClassifyInput {
  const white = fen.split(' ')[1] === 'w';
  const second = whiteCp + (white ? -150 : 150);
  return {
    fenBefore: fen,
    uci,
    mover: white ? 'white' : 'black',
    pre: cp(whiteCp, { best: uci, second: { move: 'a1a1', win: cp(second).win, cp: second } }),
    post: cp(whiteCp, { pv }),
    isBook: false,
    ...extra,
  };
}
const label = (i: ClassifyInput) => classifyMove(i).classification;
const ruledOut = (i: ClassifyInput) => brilliance(i, moveFacts(i.fenBefore, i.uci)).ruledOut;

describe('Opening book (Lichess chess-openings)', () => {
  it('knows the named lines and their names', () => {
    expect(bookName(fenAfter('e4 e5 Nf3 Nc6 Bb5'))).toBe('Ruy Lopez');
    expect(isBookPosition(fenAfter('d4 d5 e3'))).toBe(true);
    expect(isBookPosition(fenAfter('e4 e5 f4'))).toBe(true);
  });
  it('finds a position reached by another move order', () => {
    expect(isBookPosition(fenAfter('Nf3 d5 d4'))).toBe(isBookPosition(fenAfter('d4 d5 Nf3')));
    expect(isBookPosition(fenAfter('Nf3 d5 d4'))).toBe(true);
  });
  it('does not contain made-up positions', () => {
    expect(isBookPosition(fenAfter('d4 d5 e3 c5'))).toBe(false);
    expect(isBookPosition(fenAfter('a4 h5 Ra3 Rh6 Rb3'))).toBe(false);
  });
  it('a move into a book position is Book, even after leaving the book and coming back', () => {
    const rec = { id: 't', pgn: '1. Nf3 d5 2. d4 Nf6 *', white: { name: 'W' }, black: { name: 'B' }, result: '*', endedAt: 0, source: 'api' } as GameRecord;
    expect(parseGame(rec)!.plies.map((p) => p.book)).toEqual([true, true, true, true]);
  });
  it('Book wins over everything else', () => {
    const fen = fenAfter('e4 e5 Nf3 Nc6 Bc4 Bc5');
    expect(label({ ...agreed(fen, 'c4f7', 0, ['e8f7']), isBook: true })).toBe('book');
  });
});

describe('No Brilliant in the first 10 moves without a lasting piece sacrifice', () => {
  it('1.d4 d5 2.e3 c5 (a pawn, at 700) is not Brilliant', () => {
    const fen = fenAfter('d4 d5 e3');
    const i = agreed(fen, 'c7c5', 0, ['d4c5', 'e7e5'], { rating: 700 });
    expect(label(i)).not.toBe('brilliant');
    expect(ruledOut(i)).toBe('pawnOnly');
  });
  it('a piece offered and won straight back (the fork trick 4...Nxe4) is not Brilliant', () => {
    const fen = fenAfter('e4 e5 Nf3 Nc6 Bc4 Nf6 Nc3');
    const i = agreed(fen, 'f6e4', 0, ['c3e4', 'd7d5', 'c4d3', 'd5e4', 'd3e4']);
    expect(label(i)).not.toBe('brilliant');
    expect(ruledOut(i)).toBe('opening');
  });
  it('a lasting piece sacrifice in the opening can still be Brilliant', () => {
    const fen = fenAfter('e4 e5 Nf3 Nc6 Bc4 Bc5');
    expect(ruledOut(agreed(fen, 'c4f7', 0, ['e8f7', 'f3g5', 'f7g8', 'd1f3', 'd8e7', 'f3f7']))).toBeUndefined();
  });
});

describe('Pawn sacrifices', () => {
  // King's Gambit 2.f4 with the move counter at 25, so the opening rule doesn't apply.
  const KG = withMoveNo('rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2', 25);
  it('a single pawn won back within 4 moves counts for nothing, at any rating', () => {
    for (const rating of [600, 1600]) {
      const i = agreed(KG, 'f2f4', 30, ['e5f4', 'g1f3', 'g7g5', 'd2d4', 'd7d6', 'c1f4'], { rating });
      expect(brilliance(i, moveFacts(KG, 'f2f4')).principles.sacrifice).toBe(0);
      expect(label(i)).not.toBe('brilliant');
    }
  });
  it('a pawn that stays given up is still never Brilliant (2.0: pawn-only sacrifices are a hard rule)', () => {
    const i = agreed(KG, 'f2f4', 30, ['e5f4', 'g1f3', 'g7g5', 'h2h4', 'g5g4', 'f3e5', 'd8h4'], { rating: 600 });
    expect(ruledOut(i)).toBe('pawnOnly');
    expect(label(i)).not.toBe('brilliant');
  });
});

describe('Recaptures', () => {
  // Black just took on d5; Qxd5 takes back where the c6 pawn can take the queen.
  const REC = '4k3/8/2p5/3p4/8/8/8/3QK3 w - - 0 30';
  it('a recapture is never Brilliant', () => {
    const i = agreed(REC, 'd1d5', 0, ['c6d5'], { lastMove: { to: 'd5', captured: true } });
    expect(ruledOut(i)).toBe('recapture');
    expect(label(i)).not.toBe('brilliant');
  });
  it('the same move without the capture before it is not ruled out', () => {
    expect(ruledOut(agreed(REC, 'd1d5', 0, ['c6d5']))).toBeUndefined();
  });
  it('a recapture is never Great', () => {
    const m = operaMove(13, 'Rxd7', 'b');
    const i = { ...m, pre: win(0.3, { best: m.uci, second: { move: 'e7e6', win: 60 } }), post: win(0.3), isBook: false, lastMove: { to: 'd7', captured: true } };
    expect(label(i)).toBe('best');
  });
});

describe('Answering a check', () => {
  // White's queen on d5 checks the king on g8; ...Be6 blocks.
  const FORK = 'r1bq2kr/ppp3pp/3p4/2bQ4/4n3/8/PPPP1PPP/RNB1K2R b KQ - 0 9';
  it('a block, the only good reply, is not Great', () => {
    const i: ClassifyInput = { fenBefore: FORK, uci: 'c8e6', mover: 'black', pre: win(0.5, { best: 'c8e6', second: { move: 'g8f8', win: 80 } }), post: win(0.5), isBook: false };
    expect(label(i)).toBe('best');
  });
  it('is never Brilliant', () => {
    expect(label(agreed(FORK, 'c8e6', 300, ['d5e6']))).not.toBe('brilliant');
  });
});

describe('Material won back within 4 moves', () => {
  // The fork trick again, in the middlegame: a tactic, not a sacrifice.
  const FORK_TRICK = withMoveNo(fenAfter('e4 e5 Nf3 Nc6 Bc4 Nf6 Nc3'), 20);
  it('a piece offered and won back (no mate, less than a piece more) is not Brilliant', () => {
    const i = agreed(FORK_TRICK, 'f6e4', 0, ['c3e4', 'd7d5', 'c4d3', 'd5e4', 'd3e4']);
    expect(ruledOut(i)).toBe('regained');
    expect(label(i)).not.toBe('brilliant');
  });
  it('materialPath sees the drop and the regain', () => {
    expect(materialPath(FORK_TRICK, 'f6e4', ['c3e4', 'd7d5', 'c4d3', 'd5e4', 'd3e4'], 'black', 4)).toMatchObject({ dropped: true, regained: true, mate: false, net: 1 });
  });
  it('an unrelated trade in the line is not the sacrifice won back (19.Nf3, knight left to ...Rxf3)', () => {
    // 632-rated calibration game: chess.com marks 19.Nf3 Brilliant. ...Rxf3 loses to Qg8+; the line trades on d1 instead.
    const fen = '2kr1r2/ppp3pQ/4p3/1q6/6P1/Pn5P/1PP2P2/1K1R2NR w - - 1 19';
    const pv = ['d8d1', 'h1d1', 'b5e2', 'd1g1', 'b3c5', 'f3g5', 'e2f2', 'g1c1'];
    expect(materialPath(fen, 'g1f3', pv, 'white', 4)).toMatchObject({ dropped: false, regained: false, declined: true });
    const i: ClassifyInput = {
      fenBefore: fen,
      uci: 'g1f3',
      mover: 'white',
      rating: 632,
      pre: cp(110, { best: 'd1d8', second: { move: 'g1f3', win: cp(34).win, cp: 34 } }),
      post: cp(20, { pv }),
      isBook: false,
      lastMove: { to: 'b3', captured: false },
    };
    expect(label(i)).toBe('brilliant');
  });
  it('a check the king steps out of, winning material, is a tactic (puzzle 009XT, ...Bxh2+ then ...hxg6)', () => {
    const fen = 'rn1qk2r/pp3ppp/3bp1N1/3p4/3Pn3/3BB3/PPP2PPP/RN1Q1RK1 b kq - 0 10';
    const i: ClassifyInput = {
      fenBefore: fen,
      uci: 'd6h2',
      mover: 'black',
      pre: cp(-690, { best: 'd6h2', second: { move: 'h7g6', win: cp(26).win, cp: 26 } }),
      post: cp(-664, { pv: ['g1h1', 'h7g6', 'd1g4', 'h8h4', 'e3g5', 'd8g5', 'g4g5', 'e4g5'] }),
      isBook: false,
      lastMove: { to: 'g6', captured: true },
    };
    expect(ruledOut(i)).toBe('regained');
  });
  it('13.Rxd7!! still counts: its line ends in mate (Opera Game)', () => {
    const m = operaMove(13, 'Rxd7');
    const pv = ['d8d7', 'h1d1', 'e7e6', 'b5d7', 'f6d7', 'b3b8', 'd7b8', 'd1d8'];
    expect(materialPath(m.fenBefore, m.uci, pv, 'white', 4)).toMatchObject({ dropped: true, mate: true });
    const i: ClassifyInput = { ...m, pre: cp(450, { best: m.uci, second: { move: 'h1e1', win: cp(250).win, cp: 250 } }), post: cp(450, { pv }), isBook: false };
    expect(label(i)).toBe('brilliant');
  });
});

describe('Offers that the move itself makes impossible to take', () => {
  // 20.Nc4 uncovers the d1 rook on the d7 queen: ...Rxc4 loses the queen, so Black moves it.
  const DISCOVERED = '2r1k2r/3q1ppp/p7/4P3/5B2/2P5/PP1N1PPP/2KR3R w k - 0 20';
  it('a knight left en prise by a discovered attack on the queen is not a sacrifice', () => {
    const i = agreed(DISCOVERED, 'd2c4', 90, ['d7a4', 'c4d6', 'e8e7', 'f4g5']);
    expect(ruledOut(i)).toBe('counterThreat');
    expect(label(i)).not.toBe('brilliant');
  });
  it('a piece won back plus two pawns within 4 moves is a tactic, not a Brilliant', () => {
    // 12.Nxd5 Nxd5 13.c4 (the knight is pinned) ...h5 14.Bxd5 Qg6 15.Bxb7: two pawns up.
    const fen = 'r3kb1r/1ppbpp2/p1q2n1p/3p2p1/3P4/2N1PB2/PPPB1PPP/2RQ1RK1 w kq - 2 12';
    const i = agreed(fen, 'c3d5', 350, ['f6d5', 'c2c4', 'h6h5', 'f3d5', 'c6g6', 'd5b7']);
    expect(ruledOut(i)).toBe('regained');
  });
});

describe('Sacrifices that were not needed', () => {
  it('a rook given for the last pawn in a dead draw (the 2nd-best is just as drawn) is not Brilliant', () => {
    const fen = '8/8/5K2/6R1/5k2/6p1/8/8 w - - 0 44';
    const i: ClassifyInput = { fenBefore: fen, uci: 'g5g3', mover: 'white', pre: cp(0, { best: 'g5g3', second: { move: 'g5g6', win: 50, cp: 0 } }), post: cp(0, { pv: ['f4g3'] }), isBook: false };
    expect(ruledOut(i)).toBe('notNeeded');
    expect(label(i)).not.toBe('brilliant');
  });
  it('an exchange offered at -6 when the 2nd-best is as good is not Brilliant', () => {
    const fen = 'r4rk1/1bpn1pbp/p5p1/1p4B1/8/2P2N2/PP1K1PPP/R3R3 b - - 0 17';
    const i: ClassifyInput = { fenBefore: fen, uci: 'a8d8', mover: 'black', pre: cp(-596, { best: 'a8d8', second: { move: 'b7f3', win: cp(-593).win, cp: -593 } }), post: cp(-499, { pv: ['g5d8', 'f8d8', 'd2e2', 'd7b6'] }), isBook: false };
    expect(ruledOut(i)).toBe('notNeeded');
  });
  it("a move outside the engine's top two lines is not Brilliant, even below 1200", () => {
    // Real evals from the audit: Black is +6 either way, ...Rad8 is neither the best (...Nc5) nor the 2nd-best (...Bxf3).
    const fen = 'r4rk1/1bpn1pbp/p5p1/1p4B1/8/2P2N2/PP1K1PPP/R3R3 b - - 0 17';
    const i: ClassifyInput = { fenBefore: fen, uci: 'a8d8', mover: 'black', rating: 991, pre: cp(-596, { best: 'd7c5', second: { move: 'b7f3', win: cp(-593).win, cp: -593 } }), post: cp(-499, { pv: ['g5d8', 'f8d8', 'd2e2', 'd7b6'] }), isBook: false };
    expect(ruledOut(i)).toBe('notTopLine');
    expect(label(i)).not.toBe('brilliant');
  });
  it('the same sacrifice is fine when it forces mate', () => {
    const m = operaMove(16, 'Qb8+');
    const i: ClassifyInput = { ...m, pre: { win: 100, mate: 2, pv: [], depth: 18, best: m.uci, second: { move: 'b3b7', win: 99 } }, post: { win: 100, mate: 1, pv: ['d7b8', 'd1d8'], depth: 18 }, isBook: false };
    expect(label(i)).toBe('brilliant');
  });
});

describe('Already winning', () => {
  it('no Brilliant when the 2nd-best move is still completely winning (+7)', () => {
    const m = operaMove(13, 'Rxd7');
    const pv = ['d8d7', 'h1d1', 'e7e6', 'b5d7', 'f6d7', 'b3b8', 'd7b8', 'd1d8'];
    const i: ClassifyInput = { ...m, pre: cp(850, { best: m.uci, second: { move: 'h1e1', win: cp(700).win, cp: 700 } }), post: cp(850, { pv: pv.slice(0, 4) }), isBook: false };
    expect(label(i)).not.toBe('brilliant');
  });
  it('no Great when the 2nd-best move is still completely winning (+7)', () => {
    const fen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
    const i: ClassifyInput = { fenBefore: fen, uci: 'e2e4', mover: 'white', pre: cp(1200, { best: 'e2e4', second: { move: 'd2d4', win: cp(700).win, cp: 700 } }), post: cp(1200), isBook: false };
    expect(label(i)).toBe('best');
  });
  const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  const miss = (prev: number, before: number, after: number) =>
    label({ fenBefore: START, uci: 'a2a3', mover: 'white', prev: win(prev), pre: win(before, { best: 'e2e4', second: { move: 'd2d4', win: before * 100 - 1 } }), post: win(after), isBook: false });
  it('a real Miss: from equal, the gift makes White winning, the move gives it back', () => {
    expect(miss(0.5, 0.8, 0.55)).toBe('miss');
  });
  it('no Miss when the move ends clearly below where the mover stood before the gift (a blunder of its own)', () => {
    expect(miss(0.5, 0.8, 0.3)).not.toBe('miss');
    expect(miss(0.5, 0.8, 0.45)).toBe('miss');
  });
  it('the same chance skipped twice in a row is one Miss, not two', () => {
    const base = { fenBefore: START, uci: 'a2a3', mover: 'white' as const, prev: win(0.5), pre: win(0.8, { best: 'e2e4', second: { move: 'd2d4', win: 79 } }), post: win(0.55), isBook: false };
    expect(label({ ...base, lastTurn: { best: 'e2e4', played: 'h2h3' } })).not.toBe('miss');
    expect(label({ ...base, lastTurn: { best: 'g1f3', played: 'h2h3' } })).toBe('miss');
  });
  it('no Miss when the mover was already completely winning before the gift', () => {
    expect(miss(0.92, 1, 0.7)).not.toBe('miss');
  });
});

describe('Wrong label? link', () => {
  const url = wrongLabelUrl({
    fen: 'r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/2N2N2/PPPP1PPP/R1BQK2R b KQkq - 5 4',
    move: '4... Nxe4',
    uci: 'f6e4',
    label: 'Brilliant',
    version: '9.9.9',
    depth: 'Normal',
    engine: '+0.20 → +0.10, best Nxe4',
    rating: 734,
  });
  const q = new URL(url).searchParams;
  it('opens the issue form on the Blundr repository, pre-filled', () => {
    expect(url.startsWith('https://github.com/justlinuxnoob/blundr/issues/new?')).toBe(true);
    expect(q.get('template')).toBe('wrong-label.yml');
    expect(q.get('fen')).toBe('r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/2N2N2/PPPP1PPP/R1BQK2R b KQkq - 5 4');
    expect(q.get('label')).toBe('Brilliant');
    expect(q.get('version')).toBe('9.9.9, Normal');
    expect(q.get('rating')).toBe('about 700');
  });
  it('carries nothing but these fields', () => {
    expect([...q.keys()].sort()).toEqual(['engine', 'fen', 'label', 'move', 'rating', 'template', 'title', 'version']);
  });
});
