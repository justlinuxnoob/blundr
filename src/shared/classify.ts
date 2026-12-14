import { Chess, type Move } from 'chess.js';
import { CLASSIFY, PIECE_VALUE } from './classify-config';
import type { Classification, Color, PositionEval } from './types';

/* ------------------------------ Material & exchanges ------------------------------ */

/** Material balance in pawns from `color`'s point of view. */
export function materialBalance(chess: Chess, color: Color): number {
  let sum = 0;
  for (const row of chess.board())
    for (const sq of row) if (sq) sum += (sq.color === color[0] ? 1 : -1) * PIECE_VALUE[sq.type];
  return sum;
}

function moveGain(m: Move): number {
  return (m.captured ? PIECE_VALUE[m.captured] : 0) + (m.promotion ? PIECE_VALUE[m.promotion] - 1 : 0);
}

/**
 * Static exchange on `square` for the side to move: what it gains by capturing
 * there with its least valuable piece, assuming both sides may stop at any point.
 * Uses legal moves, so pins, checks and x-rays are handled by the move generator.
 */
export function exchangeOn(chess: Chess, square: string, depth = 0): number {
  if (depth > 12) return 0;
  const caps = chess.moves({ verbose: true }).filter((m) => m.to === square && m.captured);
  if (!caps.length) return 0;
  caps.sort((a, b) => PIECE_VALUE[a.piece] - PIECE_VALUE[b.piece]);
  const m = caps[0];
  chess.move(m);
  const reply = exchangeOn(chess, square, depth + 1);
  chess.undo();
  return Math.max(0, moveGain(m) - reply);
}

/** The most material the side to move can win with one capture, after the exchange plays out. */
export function bestCaptureGain(chess: Chess): { gain: number; move?: Move } {
  let best: { gain: number; move?: Move } = { gain: 0 };
  for (const m of chess.moves({ verbose: true })) {
    if (!m.captured) continue;
    chess.move(m);
    const g = moveGain(m) - exchangeOn(chess, m.to);
    chess.undo();
    if (g > best.gain) best = { gain: g, move: m };
  }
  return best;
}

/**
 * How many pawns of material the mover gives up with this move, once the
 * opponent's best capture and the recaptures are resolved. Positive = sacrifice.
 */
export function sacrificeSize(fenBefore: string, uci: string): number {
  const chess = new Chess(fenBefore);
  const mover: Color = chess.turn() === 'w' ? 'white' : 'black';
  const before = materialBalance(chess, mover);
  chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  if (chess.isCheckmate()) return 0;
  const after = materialBalance(chess, mover) - bestCaptureGain(chess).gain;
  return before - after;
}

/* ------------------------------ Classification ------------------------------ */

export function isCheckmateMove(fen: string, uci: string): boolean {
  const c = new Chess(fen);
  c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  return c.isCheckmate();
}

export const toMover = (whiteWin: number, mover: Color) => (mover === 'white' ? whiteWin : 100 - whiteWin) / 100;

export interface ClassifyInput {
  fenBefore: string;
  uci: string;
  mover: Color;
  /** Evaluation of the position before the move (best + 2nd-best line). */
  pre: PositionEval;
  /** Evaluation of the position after the move. */
  post: PositionEval;
  isBook: boolean;
  /** Mover's rating, if known (affects the sacrifice threshold). */
  rating?: number;
  /** The opponent's previous move, used to spot plain recaptures. */
  lastMove?: { to: string; captured: boolean };
  /** Early result before the 2nd-best line is known: never Brilliant or Great yet. */
  provisional?: boolean;
  /** Precomputed facts about the move (computed here when missing). */
  facts?: MoveFacts;
}

/** Static facts about a move that don't depend on the engine. */
export interface MoveFacts {
  legalMoves: number;
  sacrifice: number;
  givesMate: boolean;
}

export function moveFacts(fenBefore: string, uci: string): MoveFacts {
  return {
    legalMoves: new Chess(fenBefore).moves().length,
    sacrifice: sacrificeSize(fenBefore, uci),
    givesMate: isCheckmateMove(fenBefore, uci),
  };
}

export interface ClassifyResult {
  classification: Classification;
  /** Expected points lost vs the best move, 0..1. */
  loss: number;
  winBefore: number;
  winAfter: number;
}

export function classifyMove(input: ClassifyInput): ClassifyResult {
  const { pre, post, mover, uci } = input;
  const winBefore = toMover(pre.win, mover);
  const winAfter = toMover(post.win, mover);
  // Rounded so the published cutoffs are inclusive despite floating point.
  const loss = Math.round(Math.max(0, winBefore - winAfter) * 1e6) / 1e6;
  const result = (classification: Classification): ClassifyResult => ({ classification, loss, winBefore, winAfter });

  if (input.isBook) return result('book');

  const legal = input.facts?.legalMoves ?? new Chess(input.fenBefore).moves().length;
  const isBest = pre.best === uci || legal === 1;
  const second = pre.second ? toMover(pre.second.win, mover) : undefined;

  // Brilliant: a sound sacrifice.
  const B = CLASSIFY.brilliant;
  if (!input.provisional && legal > 1 && loss <= B.maxLoss) {
    const sac = input.facts?.sacrifice ?? sacrificeSize(input.fenBefore, uci);
    const need = input.rating !== undefined && input.rating < B.lowRatedBelow ? B.minSacrificeLowRated : B.minSacrifice;
    if (sac >= need) {
      // Forced mate for the mover after the move (White POV mate > 0 means White mates).
      const mateIn = post.mate !== undefined ? (mover === 'white' ? post.mate : -post.mate) : undefined;
      const quickMate = mateIn !== undefined && mateIn > 0 && mateIn <= B.mateWithin;
      const notVictoryLap = second === undefined || second < B.completelyWinning;
      if (quickMate || (winAfter >= B.minWinAfter && notVictoryLap)) return result('brilliant');
    }
  }

  if (isBest) {
    const G = CLASSIFY.great;
    const mates = G.excludeCheckmates && (input.facts?.givesMate ?? isCheckmateMove(input.fenBefore, uci));
    const recapture = G.excludeRecaptures && !!input.lastMove?.captured && input.lastMove.to === uci.slice(2, 4);
    if (
      !input.provisional &&
      legal > 1 &&
      !mates &&
      !recapture &&
      second !== undefined &&
      winBefore >= G.minWinBefore &&
      winBefore - second >= G.secondBestGap
    ) {
      return result('great');
    }
    return result('best');
  }
  if (loss <= CLASSIFY.excellentMax) return result('excellent');
  if (loss <= CLASSIFY.goodMax) return result('good');
  if (loss <= CLASSIFY.inaccuracyMax) return result('inaccuracy');
  if (loss <= CLASSIFY.mistakeMax) return result('mistake');
  return result('blunder');
}
