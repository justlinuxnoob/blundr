import { describe, expect, it } from 'vitest';
import { classifyMove, moveFacts } from '../src/shared/classify';
import type { PositionEval } from '../src/shared/types';
import { PUZZLE_CASES, type RegressionCase } from './brilliant-puzzles';
import { operaMove } from './opera';

/*
 * Regression set for Brilliant. Hand-built positions use evals where the
 * engine fully agrees with the move (best, equal or better afterwards), so
 * only the static rules (what counts as a sacrifice, independence) decide.
 * Puzzle positions (Lichess puzzle database, CC0) carry Stockfish 19 Lite
 * evals from the Normal budget.
 */

/** White-POV centipawn eval; `extra` for best move, 2nd line, mate, PV. */
const cp = (c: number, extra: Partial<PositionEval> = {}): PositionEval => ({
  win: 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * c)) - 1),
  cp: c,
  pv: [],
  depth: 18,
  ...extra,
});
const mate = (m: number, extra: Partial<PositionEval> = {}): PositionEval => ({ win: m > 0 ? 100 : 0, mate: m, pv: [], depth: 18, ...extra });

/** The engine agrees: the move is best, the 2nd-best is 1.5 pawns worse, the eval holds. */
function agree(fen: string, uci: string, whiteCp: number, extra: Partial<RegressionCase> = {}): Omit<RegressionCase, 'name' | 'brilliant'> {
  const white = fen.split(' ')[1] === 'w';
  return {
    fen,
    uci,
    pre: cp(whiteCp, { best: uci, second: { move: 'a1a1', win: cp(whiteCp + (white ? -150 : 150)).win, cp: whiteCp + (white ? -150 : 150) } }),
    post: cp(whiteCp),
    ...extra,
  };
}

const FORK = 'r1bq2kr/ppp3pp/3p4/2bQ4/4n3/8/PPPP1PPP/RNB1K2R b KQ - 0 9';
const CASTLE = 'r3k2r/ppp2ppp/8/8/5Q2/8/PPP2PPP/R3K2R b KQkq - 0 1';
const op = (n: number, san: string, color?: 'w' | 'b') => operaMove(n, san, color);

const HAND_BUILT: RegressionCase[] = [
  // Fake sacrifices: each would be "best and sound", but gives nothing up.
  { name: '9...Kf8 steps out of a fork check (the bishop/knight was already lost)', brilliant: false, ...agree(FORK, 'g8f8', 300) },
  { name: '9...Kf8 after the fork check, low rated', brilliant: false, rating: 700, ...agree(FORK, 'g8f8', 300) },
  { name: '9...Be6 blocks the check (answering a check is never independent)', brilliant: false, ...agree(FORK, 'c8e6', 300) },
  { name: 'O-O-O leaving f7 unguarded', brilliant: false, ...agree(CASTLE, 'e8c8', 0) },
  { name: 'O-O-O at 525 rating (the castling Brilliant from the calibration game)', brilliant: false, rating: 525, ...agree(CASTLE, 'e8c8', 0) },
  { name: 'O-O', brilliant: false, ...agree(CASTLE, 'e8g8', 0) },
  { name: 'king walk leaving a pawn', brilliant: false, ...agree(CASTLE, 'e8d8', 0) },
  { name: 'h3 while the c3 knight was already hanging', brilliant: false, ...agree('rnbqk2r/pppp1ppp/5n2/4p3/1b2P3/2N5/P1P2PPP/R1BQKBNR w KQkq - 0 4', 'h2h3', 0) },
  {
    name: 'attacked knight moves to another attacked square',
    brilliant: false,
    ...agree('rnbqkbnr/pppp1pp1/7p/4p3/4P1p1/5N2/PPPP1PPP/RNBQKB1R w KQkq - 0 4', 'f3g5', 0),
  },
  { name: 'promotion into a rook that takes the queen', brilliant: false, ...agree('3r3k/4P3/8/8/8/8/8/4K3 w - - 0 1', 'e7d8q', 900) },
  { name: 'promotion on a guarded square', brilliant: false, ...agree('3r3k/4P3/8/8/8/8/8/4K3 w - - 0 1', 'e7e8q', 0) },
  { name: '13...Rxd7 recapture (Opera Game)', brilliant: false, lastMove: { to: 'd7', captured: true }, ...agree(op(13, 'Rxd7', 'b').fenBefore, op(13, 'Rxd7', 'b').uci, 300) },
  { name: '15.Bxd7+ wins material (Opera Game)', brilliant: false, ...agree(op(15, 'Bxd7+').fenBefore, op(15, 'Bxd7+').uci, 300) },
  { name: '11.Bxb5+ takes a free pawn (Opera Game)', brilliant: false, ...agree(op(11, 'Bxb5+').fenBefore, op(11, 'Bxb5+').uci, 200) },
  { name: 'Bxc6 exchange (even trade)', brilliant: false, ...agree('r1bqkbnr/1ppp1ppp/p1n5/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 0 4', 'b5c6', 0) },
  { name: "King's Gambit 2.f4 above 1200 (one pawn)", brilliant: false, rating: 1600, ...agree('rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2', 'f2f4', 30) },

  // A real sacrifice that fails one condition.
  {
    name: '16.Qb8+ when it would leave White worse (unsound)',
    brilliant: false,
    fen: op(16, 'Qb8+').fenBefore,
    uci: op(16, 'Qb8+').uci,
    pre: cp(-60, { best: op(16, 'Qb8+').uci, second: { move: 'b3b7', win: cp(-300).win, cp: -300 } }),
    post: cp(-60),
  },
  {
    name: '16.Qb8+ when a quiet move was much better (not best)',
    brilliant: false,
    fen: op(16, 'Qb8+').fenBefore,
    uci: op(16, 'Qb8+').uci,
    pre: cp(200, { best: 'b3b7', second: { move: op(16, 'Qb8+').uci, win: cp(50).win, cp: 50 } }),
    post: cp(50),
  },
  {
    name: '16.Qb8+ without mate when White is already +8 (victory lap)',
    brilliant: false,
    fen: op(16, 'Qb8+').fenBefore,
    uci: op(16, 'Qb8+').uci,
    pre: cp(800, { best: op(16, 'Qb8+').uci, second: { move: 'b3b7', win: cp(700).win, cp: 700 } }),
    post: cp(800, { pv: ['c6b8', 'd1d8'] }),
  },
  {
    name: '16.Qb8+ when a quiet move mates as well (the sacrifice is not needed)',
    brilliant: false,
    fen: op(16, 'Qb8+').fenBefore,
    uci: op(16, 'Qb8+').uci,
    pre: mate(2, { best: op(16, 'Qb8+').uci, second: { move: 'b3b7', win: 100, mate: 4 } }),
    post: mate(1, { pv: ['d7b8', 'd1d8'] }),
  },

  // Real sacrifices.
  {
    name: '13.Rxd7!! (Opera Game): the rook for a knight, mate follows',
    brilliant: true,
    fen: op(13, 'Rxd7').fenBefore,
    uci: op(13, 'Rxd7').uci,
    pre: cp(450, { best: op(13, 'Rxd7').uci, second: { move: 'h1e1', win: cp(250).win, cp: 250 } }),
    post: cp(450, { pv: ['d8d7', 'h1d1', 'e7e6', 'b5d7', 'f6d7', 'b3b8', 'd7b8', 'd1d8'] }),
  },
  {
    name: '16.Qb8+!! (Opera Game): queen sacrifice, mate next move',
    brilliant: true,
    fen: op(16, 'Qb8+').fenBefore,
    uci: op(16, 'Qb8+').uci,
    pre: mate(2, { best: op(16, 'Qb8+').uci, second: { move: 'b3b7', win: cp(400).win, cp: 400 } }),
    post: mate(1, { pv: ['d7b8', 'd1d8'] }),
  },
  {
    name: "King's Gambit 2.f4 below 1200 (1.7 counted a single pawn below 1200; now no rating does)",
    brilliant: false,
    rating: 900,
    ...agree('rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2', 'f2f4', 30),
  },
];

function check(c: RegressionCase) {
  const mover = c.fen.split(' ')[1] === 'w' ? 'white' : 'black';
  return classifyMove({ fenBefore: c.fen, uci: c.uci, mover, pre: c.pre, post: c.post, isBook: false, rating: c.rating, lastMove: c.lastMove });
}

describe('Brilliant regression set', () => {
  for (const c of [...HAND_BUILT, ...PUZZLE_CASES]) {
    it(`${c.brilliant ? 'Brilliant' : 'not Brilliant'}: ${c.name}`, () => {
      const r = check(c);
      expect(r.classification === 'brilliant', JSON.stringify(r.brilliance ?? r)).toBe(c.brilliant);
    });
  }

  it('9...Kf8 out of the fork check is not a sacrifice at all', () => {
    expect(moveFacts(FORK, 'g8f8')).toMatchObject({ sacrifice: 0, inCheck: true, obviousCheckReply: true });
  });
  it('13.Rxd7 is a 2-pawn sacrifice even though e4 was already loose', () => {
    expect(moveFacts(op(13, 'Rxd7').fenBefore, op(13, 'Rxd7').uci).sacrifice).toBe(2);
  });
  it('13.Rxd7 is a combination; 16.Qb8+ scores the mating attack', () => {
    expect(check(HAND_BUILT.find((c) => c.name.startsWith('13.Rxd7'))!).brilliance?.type).toBe('combination');
    expect(check(HAND_BUILT.find((c) => c.name.startsWith('16.Qb8+!!'))!).brilliance?.principles.matingAttack).toBe(1);
  });
});
