import { Chess, type Move } from 'chess.js';
import { expectedPoints } from './analysis';
import { brilliance, type Brilliance } from './brilliant';
import { CLASSIFY, PIECE_VALUE } from './classify-config';
import { trickyInfo } from './tricky';
import type { Classification, Color, PositionEval, ReplyLine, TrickyInfo } from './types';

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
  const caps = chess.moves({ verbose: true }).filter((m) => m.to === square && m.captured && m.captured !== 'k');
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
    if (!m.captured || m.captured === 'k') continue;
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
  /** Value of the piece the opponent's best capture takes (0 if none). */
  target?: number;
  /** Square of that capture. */
  targetSquare?: string;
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
  return { size: before - after, movedPiece: capture.move?.to === m.to, ...(capture.move ? { target: PIECE_VALUE[capture.move.captured!], targetSquare: capture.move.to } : {}) };
}

/**
 * The position with `color` to move swapped for the opponent (a "pass"), for
 * asking what the opponent could already take. No en passant after a pass.
 */
export function passed(fen: string, color: Color): Chess {
  const parts = fen.split(' ');
  parts[1] = color === 'white' ? 'b' : 'w';
  parts[3] = '-';
  return new Chess(parts.join(' '), { skipValidation: true });
}

/**
 * Pieces (knight or bigger) of `color` that are attacked and either undefended
 * or attacked by something cheaper.
 */
export function threatenedPieces(chess: Chess, color: Color): number {
  const us = color[0] as 'w' | 'b';
  const them = us === 'w' ? 'b' : 'w';
  let n = 0;
  for (const row of chess.board())
    for (const sq of row) {
      if (!sq || sq.color !== us || sq.type === 'p' || sq.type === 'k') continue;
      const attackers = chess.attackers(sq.square, them);
      if (!attackers.length) continue;
      const cheapest = Math.min(...attackers.map((a) => PIECE_VALUE[chess.get(a)!.type] || 100));
      if (!chess.attackers(sq.square, us).length || cheapest < PIECE_VALUE[sq.type]) n++;
    }
  return n;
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

/**
 * The sacrifice a move *creates*: what it puts en prise beyond what the
 * opponent could already win on that piece before the move (pawns, 0 if
 * none). Walking out of a fork, or moving a piece that is attacked anyway to
 * another attacked square, is not a sacrifice. Material hanging elsewhere
 * (a loose pawn) doesn't reduce a real sacrifice.
 */
export function createdSacrifice(fenBefore: string, uci: string, info = sacrificeInfo(fenBefore, uci)): number {
  const counted = effectiveSacrifice(info);
  if (counted <= 0 || !info.targetSquare) return counted > 0 ? counted : 0;
  const mover: Color = fenBefore.split(' ')[1] === 'w' ? 'white' : 'black';
  // The same piece before the move: where the moved piece came from, or the target square itself.
  const square = info.targetSquare === uci.slice(2, 4) ? uci.slice(0, 2) : info.targetSquare;
  return Math.max(0, counted - exchangeOn(passed(fenBefore, mover), square));
}

/** A capture that wins the whole piece: nothing comes back after the exchange. */
export function isFreeCapture(fenBefore: string, uci: string): boolean {
  const chess = new Chess(fenBefore);
  const m = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  if (!m.captured) return false;
  return exchangeOn(chess, m.to) === 0;
}

/* ------------------------------ Classification ------------------------------ */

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
  /**
   * The mover's own previous turn: the engine's best move then and the move
   * played. When the same best move was skipped then, missing it again is not
   * a new Miss.
   */
  lastTurn?: { best?: string; played: string };
  /** Early result before the 2nd-best line is known: never Brilliant or Great yet. */
  provisional?: boolean;
  /** Precomputed facts about the move (computed here when missing). */
  facts?: MoveFacts;
  /** The opponent's best three replies after the move (MultiPV 3), for Tricky. */
  replies?: ReplyLine[];
  /** The opponent's actual reply and the eval after it (did they fall for a Tricky move?). */
  next?: { uci: string; post: PositionEval };
}

/** Static facts about a move that don't depend on the engine. */
export interface MoveFacts {
  legalMoves: number;
  /** Pawns of material the move newly puts en prise (see createdSacrifice). */
  sacrifice: number;
  /** Pawns the mover is down after the opponent's best capture, hanging before or not. */
  rawSacrifice: number;
  /** Value of the piece the opponent's best capture takes. */
  target: number;
  /** Mover's material balance before the move (pawns). */
  balanceBefore: number;
  givesMate: boolean;
  givesCheck: boolean;
  inCheck: boolean;
  capture: boolean;
  freeCapture: boolean;
  /** The move leaves fewer of the mover's pieces threatened (it saves something). */
  rescues: boolean;
  /** The move takes a piece the opponent can't take back. */
  capturesUndefended: boolean;
  /** A capture that gives nothing up. */
  evenTrade: boolean;
  /** In check, and the move is a king move or takes the checking piece. */
  obviousCheckReply: boolean;
}

export function moveFacts(fenBefore: string, uci: string): MoveFacts {
  const chess = new Chess(fenBefore);
  const mover: Color = chess.turn() === 'w' ? 'white' : 'black';
  const them = chess.turn() === 'w' ? 'b' : 'w';
  const legalMoves = chess.moves().length;
  const inCheck = chess.inCheck();
  const checkers = inCheck ? chess.attackers(chess.findPiece({ type: 'k', color: chess.turn() })[0], them) : [];
  const threatenedBefore = threatenedPieces(chess, mover);
  const balanceBefore = materialBalance(chess, mover);
  const info = sacrificeInfo(fenBefore, uci);
  const sacrifice = createdSacrifice(fenBefore, uci, info);
  const m = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  const capture = !!m.captured;
  const retakes = capture && chess.moves({ verbose: true }).some((x) => x.to === m.to && x.captured);
  return {
    legalMoves,
    sacrifice,
    rawSacrifice: info.size,
    target: info.target ?? 0,
    balanceBefore,
    givesMate: chess.isCheckmate(),
    givesCheck: chess.inCheck(),
    inCheck,
    capture,
    freeCapture: isFreeCapture(fenBefore, uci),
    rescues: threatenedPieces(chess, mover) < threatenedBefore,
    capturesUndefended: capture && !retakes,
    evenTrade: capture && sacrifice <= 0,
    obviousCheckReply: inCheck && (m.piece === 'k' || checkers.includes(m.to)),
  };
}

export interface ClassifyResult {
  classification: Classification;
  /** Expected points lost vs the best move, 0..1. */
  loss: number;
  winBefore: number;
  winAfter: number;
  /** How the move scored as a sacrifice, when it is one. */
  brilliance?: Brilliance;
  /** Set when the classification is "tricky". */
  tricky?: TrickyInfo;
}

const round6 = (x: number) => Math.round(x * 1e6) / 1e6;

export function classifyMove(input: ClassifyInput): ClassifyResult {
  const r = classifyBase(input);
  if (!input.replies || input.provisional) return r;
  const tricky = trickyInfo({ ...input, classification: r.classification, loss: r.loss, winBefore: r.winBefore, replies: input.replies });
  return tricky ? { ...r, classification: 'tricky', tricky } : r;
}

function classifyBase(input: ClassifyInput): ClassifyResult {
  const { pre, post, mover, uci, rating } = input;
  const winBefore = expectedPoints(pre, mover, rating);
  const winAfter = expectedPoints(post, mover, rating);
  // Rounded so the published cutoffs are inclusive despite floating point.
  const loss = round6(Math.max(0, winBefore - winAfter));
  let scored: Brilliance | undefined;
  const result = (classification: Classification): ClassifyResult => ({ classification, loss, winBefore, winAfter, ...(scored ? { brilliance: scored } : {}) });

  if (input.isBook) return result('book');

  const facts = input.facts ?? moveFacts(input.fenBefore, uci);
  const legal = facts.legalMoves;
  const isBest = pre.best === uci || legal === 1;
  const second = pre.second ? expectedPoints(pre.second, mover, rating) : undefined;
  // "Already completely winning" is judged on the plain Lichess curve: a +6 position is
  // decided whatever the rating, even where the rating-aware curve says only 85%.
  const secondPlain = pre.second ? expectedPoints(pre.second, mover) : undefined;

  // Brilliant: a sound sacrifice, scored by type (see brilliant.ts).
  if (!input.provisional && legal > 1 && facts.sacrifice >= 1) {
    scored = brilliance(input, facts);
    if (scored.score >= CLASSIFY.brilliant.minScore) return result('brilliant');
  }

  if (isBest) {
    if (!input.provisional && second !== undefined && isGreat(input, facts, winBefore, second, secondPlain!, loss)) return result('great');
    return result('best');
  }
  if (loss <= CLASSIFY.excellentMax) return result('excellent');
  if (loss <= CLASSIFY.goodMax) return result('good');
  if (loss <= CLASSIFY.inaccuracyMax) return result('inaccuracy');

  // Miss: the opponent just handed over a real chance and this move gives most of it back.
  // Not when the mover was already completely winning before the gift, nor when the move
  // goes clearly below where the mover stood before it (then it's a mistake of its own).
  if (input.prev) {
    const M = CLASSIFY.miss;
    const start = expectedPoints(input.prev, mover, rating);
    const gift = round6(winBefore - start);
    const decided = expectedPoints(input.prev, mover) >= M.completelyWinning;
    const beyond = round6(start - winAfter) > M.maxBelowStart;
    const again = !!input.lastTurn?.best && input.lastTurn.best === pre.best && input.lastTurn.played !== input.lastTurn.best;
    if (gift >= M.minGift && loss >= M.minGiveBack * gift && !decided && !beyond && !again) return result('miss');
  }
  if (loss <= CLASSIFY.mistakeMax) return result('mistake');
  return result('blunder');
}

/**
 * Great: the best move when it really matters. Either the only good move (the
 * 2nd-best is ≥ 0.10 worse), or a turning point: the best move holds a losing
 * position or keeps a winning one where the 2nd-best wouldn't (≥ 0.06 worse).
 * Never for checkmate, recaptures, free pieces or answering a check.
 */
function isGreat(input: ClassifyInput, facts: MoveFacts, winBefore: number, second: number, secondPlain: number, loss: number): boolean {
  const G = CLASSIFY.great;
  if (facts.legalMoves < 2 || loss > CLASSIFY.excellentMax) return false;
  if (G.excludeCheckmates && facts.givesMate) return false;
  if (G.excludeRecaptures && input.lastMove?.captured && input.lastMove.to === input.uci.slice(2, 4)) return false;
  if (G.excludeFreeCaptures && facts.freeCapture) return false;
  if (G.excludeCheckReplies && facts.inCheck) return false;
  if (winBefore < G.minWinBefore || secondPlain >= G.completelyWinning) return false;
  const gap = winBefore - second;
  if (gap >= G.secondBestGap) return true;
  const turningPoint =
    (winBefore >= G.losingBelow && second < G.losingBelow) || (winBefore >= G.winningAbove && second < G.winningAbove);
  return turningPoint && gap >= G.turningPointGap;
}
