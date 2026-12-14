import { Chess, type Move } from 'chess.js';
import { expectedPoints } from './analysis';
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

/** What a move offers up, once the opponent's best capture and the recaptures are resolved. */
export interface SacrificeInfo {
  /** Pawns of material the mover is down afterwards. Positive = sacrifice. */
  size: number;
  /** Whether the material the opponent wins is the piece that just moved. */
  movedPiece: boolean;
}

/**
 * Castling and promotions are never sacrifices: castling can uncover a pawn
 * the king used to guard (13...O-O-O leaving f7), and a promoted piece being
 * taken back is not an offer.
 */
export function sacrificeInfo(fenBefore: string, uci: string): SacrificeInfo {
  const chess = new Chess(fenBefore);
  const mover: Color = chess.turn() === 'w' ? 'white' : 'black';
  const before = materialBalance(chess, mover);
  const m = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  if (m.isKingsideCastle() || m.isQueensideCastle() || m.promotion) return { size: 0, movedPiece: false };
  if (chess.isCheckmate()) return { size: 0, movedPiece: false };
  const capture = bestCaptureGain(chess);
  const after = materialBalance(chess, mover) - capture.gain;
  return { size: before - after, movedPiece: capture.move?.to === m.to };
}

/**
 * How many pawns of material the mover gives up with this move, once the
 * opponent's best capture and the recaptures are resolved. Positive = sacrifice.
 */
export function sacrificeSize(fenBefore: string, uci: string): number {
  return sacrificeInfo(fenBefore, uci).size;
}

/**
 * The sacrifice that counts for Brilliant: the piece that moved, or at least a
 * minor piece's worth left hanging elsewhere. A pawn that was simply left
 * unguarded is not a sacrifice.
 */
export function effectiveSacrifice(info: SacrificeInfo): number {
  return info.movedPiece || info.size >= PIECE_VALUE.n ? Math.max(0, info.size) : 0;
}

/** A capture that wins the whole piece: nothing comes back after the exchange. */
export function isFreeCapture(fenBefore: string, uci: string): boolean {
  const chess = new Chess(fenBefore);
  const m = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  if (!m.captured) return false;
  return exchangeOn(chess, m.to) === 0;
}

/* ------------------------------ Classification ------------------------------ */

export function isCheckmateMove(fen: string, uci: string): boolean {
  const c = new Chess(fen);
  c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  return c.isCheckmate();
}

/** Lichess win% (White POV, 0..100) to the mover's 0..1. */
export const toMover = (whiteWin: number, mover: Color) => (mover === 'white' ? whiteWin : 100 - whiteWin) / 100;

export interface ClassifyInput {
  fenBefore: string;
  uci: string;
  mover: Color;
  /** Evaluation of the position before the move (best + 2nd-best line). */
  pre: PositionEval;
  /** Evaluation of the position after the move. */
  post: PositionEval;
  /** Evaluation before the opponent's previous move (to spot a Miss). */
  prev?: PositionEval;
  isBook: boolean;
  /** Mover's rating, if known: shapes the win-chance curve and the Brilliant thresholds. */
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
  /** Sacrifice that counts for Brilliant (see effectiveSacrifice). */
  sacrifice: number;
  givesMate: boolean;
  freeCapture: boolean;
}

export function moveFacts(fenBefore: string, uci: string): MoveFacts {
  return {
    legalMoves: new Chess(fenBefore).moves().length,
    sacrifice: effectiveSacrifice(sacrificeInfo(fenBefore, uci)),
    givesMate: isCheckmateMove(fenBefore, uci),
    freeCapture: isFreeCapture(fenBefore, uci),
  };
}

export interface ClassifyResult {
  classification: Classification;
  /** Expected points lost vs the best move, 0..1. */
  loss: number;
  winBefore: number;
  winAfter: number;
}

/** Sacrifice size and allowed loss for Brilliant at this rating. */
export function brilliantNeeds(rating: number | undefined, sacrifice: number): { minSacrifice: number; maxLoss: number } {
  const B = CLASSIFY.brilliant;
  const low = rating !== undefined && rating < B.lowRatedBelow;
  return {
    minSacrifice: low ? B.minSacrificeLowRated : B.minSacrifice,
    maxLoss: low && sacrifice >= PIECE_VALUE.n ? B.maxLossLowRated : B.maxLoss,
  };
}

const round6 = (x: number) => Math.round(x * 1e6) / 1e6;

export function classifyMove(input: ClassifyInput): ClassifyResult {
  const { pre, post, mover, uci, rating } = input;
  const winBefore = expectedPoints(pre, mover, rating);
  const winAfter = expectedPoints(post, mover, rating);
  // Rounded so the published cutoffs are inclusive despite floating point.
  const loss = round6(Math.max(0, winBefore - winAfter));
  const result = (classification: Classification): ClassifyResult => ({ classification, loss, winBefore, winAfter });

  if (input.isBook) return result('book');

  const facts = input.facts ?? moveFacts(input.fenBefore, uci);
  const legal = facts.legalMoves;
  const isBest = pre.best === uci || legal === 1;
  const second = pre.second ? expectedPoints(pre.second, mover, rating) : undefined;
  // "Already completely winning" is judged on the plain Lichess curve: a +6 position is
  // decided whatever the rating, even where the rating-aware curve says only 85%.
  const secondPlain = pre.second ? expectedPoints(pre.second, mover) : undefined;

  // Brilliant: a sound sacrifice.
  const B = CLASSIFY.brilliant;
  const need = brilliantNeeds(rating, facts.sacrifice);
  if (!input.provisional && legal > 1 && loss <= need.maxLoss && facts.sacrifice >= need.minSacrifice) {
    // Forced mate for the mover after the move (White POV mate > 0 means White mates).
    const mateIn = post.mate !== undefined ? (mover === 'white' ? post.mate : -post.mate) : undefined;
    const quickMate = mateIn !== undefined && mateIn > 0 && mateIn <= B.mateWithin;
    const notVictoryLap = secondPlain === undefined || secondPlain < B.completelyWinning;
    if (quickMate || (winAfter >= B.minWinAfter && notVictoryLap)) return result('brilliant');
  }

  if (isBest) {
    if (!input.provisional && second !== undefined && isGreat(input, facts, winBefore, second, secondPlain!, loss)) return result('great');
    return result('best');
  }
  if (loss <= CLASSIFY.excellentMax) return result('excellent');
  if (loss <= CLASSIFY.goodMax) return result('good');
  if (loss <= CLASSIFY.inaccuracyMax) return result('inaccuracy');

  // Miss: the opponent just handed over a real chance and this move gives most of it back.
  if (input.prev) {
    const M = CLASSIFY.miss;
    const gift = round6(winBefore - expectedPoints(input.prev, mover, rating));
    if (gift >= M.minGift && loss >= M.minGiveBack * gift) return result('miss');
  }
  if (loss <= CLASSIFY.mistakeMax) return result('mistake');
  return result('blunder');
}

/**
 * Great: the best move when it really matters. Either the only good move (the
 * 2nd-best is ≥ 0.08 worse), or a turning point: the best move holds a losing
 * position or keeps a winning one where the 2nd-best wouldn't (≥ 0.06 worse).
 */
function isGreat(input: ClassifyInput, facts: MoveFacts, winBefore: number, second: number, secondPlain: number, loss: number): boolean {
  const G = CLASSIFY.great;
  if (facts.legalMoves < 2 || loss > CLASSIFY.excellentMax) return false;
  if (G.excludeCheckmates && facts.givesMate) return false;
  if (G.excludeRecaptures && input.lastMove?.captured && input.lastMove.to === input.uci.slice(2, 4)) return false;
  if (G.excludeFreeCaptures && facts.freeCapture) return false;
  if (winBefore < G.minWinBefore || secondPlain >= G.completelyWinning) return false;
  const gap = winBefore - second;
  if (gap >= G.secondBestGap) return true;
  const turningPoint =
    (winBefore >= G.losingBelow && second < G.losingBelow) || (winBefore >= G.winningAbove && second < G.winningAbove);
  return turningPoint && gap >= G.turningPointGap;
}
