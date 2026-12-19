import { Chess, type Move } from 'chess.js';
import { expectedPoints, MATE_CP } from './analysis';
import { bestCaptureGain, materialBalance, passed, sacrificeInfo, type MoveFacts } from './classify';
import { CLASSIFY } from './classify-config';
import type { Color, PositionEval } from './types';

/*
 * Brilliant moves, after the LiChess Tools detector (Siderite, MIT): each
 * principle is a 0..1 value, each type of brilliancy a weighted average of
 * some of them, mapped to a 0..100 score. Thresholds and weights live in
 * classify-config.ts (CLASSIFY.brilliant).
 */

export type Principle =
  | 'bestMove'
  | 'notAlreadyWinning'
  | 'soundAfter'
  | 'sacrifice'
  | 'heavySacrifice'
  | 'independence'
  | 'quietMove'
  | 'onlyMove'
  | 'matingAttack'
  | 'compensation'
  | 'regainsMaterial'
  | 'lastingSacrifice';

export type BrilliantType = keyof typeof CLASSIFY.brilliant.types;

export interface Brilliance {
  /** The best-scoring type. */
  type: BrilliantType;
  /** 0..100; `CLASSIFY.brilliant.minScore` or more is Brilliant. */
  score: number;
  principles: Record<Principle, number>;
  /** A hard rule that rules Brilliant out, whatever the score. */
  ruledOut?: 'inCheck' | 'recapture' | 'pawnOnly' | 'opening' | 'regained' | 'counterThreat' | 'notNeeded' | 'notTopLine';
}

export interface BrillianceInput {
  fenBefore: string;
  uci: string;
  mover: Color;
  pre: PositionEval;
  post: PositionEval;
  rating?: number;
  /** The opponent's previous move (a recapture is never Brilliant). */
  lastMove?: { to: string; captured: boolean };
}

const clamp = (x: number) => Math.max(0, Math.min(1, x));
/** 0 at or below `zero`, 1 at or above `full`. */
const up = (x: number, zero: number, full: number) => (full === zero ? (x >= full ? 1 : 0) : clamp((x - zero) / (full - zero)));
/** 1 at or below `full`, 0 at or above `zero`. */
const down = (x: number, full: number, zero: number) => 1 - up(x, full, zero);

function thresholds(rating?: number) {
  const B = CLASSIFY.brilliant;
  const low = rating !== undefined && rating < B.lowRatedBelow;
  return { best: low ? B.bestMove.lowRated : B.bestMove, sac: B.sacrifice };
}

/** Could a move with this sacrifice and loss (win% points) still score as Brilliant? */
export function brilliantCandidate(facts: MoveFacts, lossPct: number, rating?: number, margin = 0): boolean {
  const t = thresholds(rating);
  return facts.legalMoves > 1 && !facts.inCheck && facts.target >= CLASSIFY.brilliant.minTarget && facts.sacrifice >= t.sac.zero && lossPct < t.best.zeroLoss + margin;
}

/**
 * The material along the engine line after the move: whether the opponent
 * takes the offered material (the mover's balance drops below where it
 * started), whether the mover is back to at least that within the next
 * `moves` moves, the balance after them (`net`, pawns, from the mover's
 * side), and whether the line mates for the mover by then.
 *
 * Only the offered piece counts as the drop: an unrelated trade further down
 * the line (19.Nf3 ...Rxd1+ 20.Rxd1, with the knight still en prise) is not
 * "the sacrifice won back". If the mover moves the offered piece away, the
 * offer is withdrawn and nothing later counts as a drop. Without a capturable
 * piece (no target square), any drop in balance counts, as before 2.0.
 * `declined`: there was an offered piece and the line never takes it.
 */
export function materialPath(fenBefore: string, uci: string, pv: string[], mover: Color, moves: number) {
  const chess = new Chess(fenBefore);
  const start = materialBalance(chess, mover);
  // Where the offered piece stands; null once the mover has moved it away.
  let offered: string | null | undefined = sacrificeInfo(fenBefore, uci).targetSquare;
  chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  let dropped = false;
  let regained = false;
  let mine = 1;
  let net = materialBalance(chess, mover) - start;
  for (const mv of pv) {
    let m: Move;
    try {
      m = chess.move({ from: mv.slice(0, 2), to: mv.slice(2, 4), promotion: mv[4] });
    } catch {
      break;
    }
    const bal = materialBalance(chess, mover) - start;
    const ours = m.color === mover[0];
    if (offered === undefined) {
      if (bal < 0) dropped = true;
    } else if (offered !== null) {
      if (!ours && m.captured && m.to === offered && bal < 0) dropped = true;
      else if (ours && m.from === offered && !dropped) offered = null;
    }
    if (chess.isCheckmate()) return { dropped, regained, net, mate: chess.turn() !== mover[0], declined: offered !== undefined && !dropped };
    if (chess.turn() !== mover[0]) {
      // The mover just moved.
      if (++mine > moves + 1) break;
      net = bal;
      if (dropped && bal >= 0) regained = true;
    }
  }
  return { dropped, regained, net, mate: false, declined: offered !== undefined && !dropped };
}

/** Mover's forced mate in N after the move, if any. */
function mateFor(e: PositionEval, mover: Color): number | undefined {
  if (e.mate === undefined) return undefined;
  const m = mover === 'white' ? e.mate : -e.mate;
  return m > 0 ? m : undefined;
}

/**
 * How much of the sacrificed material the engine's line after the move wins
 * back, 0..1. Plays the line, then settles any capture left hanging at its end.
 */
export function materialRecovery(fenBefore: string, uci: string, post: PositionEval, mover: Color, facts: MoveFacts): number {
  if (mateFor(post, mover)) return 1;
  if (facts.rawSacrifice <= 0) return 1;
  if (!post.pv.length) return 0;
  const chess = new Chess(fenBefore);
  chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  for (const mv of post.pv) {
    try {
      chess.move({ from: mv.slice(0, 2), to: mv.slice(2, 4), promotion: mv[4] });
    } catch {
      break;
    }
    if (chess.isCheckmate()) return chess.turn() === mover[0] ? 0 : 1;
  }
  const pending = bestCaptureGain(chess).gain;
  const settled = materialBalance(chess, mover) + (chess.turn() === mover[0] ? pending : -pending);
  const lowest = facts.balanceBefore - facts.rawSacrifice;
  return clamp((settled - lowest) / facts.rawSacrifice);
}

/**
 * The sacrifice that still stands after the mover's next move in the engine
 * line. When the opponent takes the offer and the mover simply takes material
 * straight back (a deflecting check, then the queen), nothing was really
 * given up: the same test the Lichess puzzle tagger uses for its "sacrifice"
 * theme. It applies when the reply was forced: the move gives check, or only
 * one piece can take. An offer that is declined, or followed by mate, keeps
 * its size.
 */
export function heldSacrifice(fenBefore: string, uci: string, post: PositionEval, mover: Color, facts: MoveFacts): number {
  const [reply, next] = post.pv;
  if (!reply || !next) return facts.sacrifice;
  const chess = new Chess(fenBefore);
  chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  try {
    // With several ways to take and no check, giving material back was the opponent's choice.
    const takers = chess.moves({ verbose: true }).filter((m) => m.to === reply.slice(2, 4) && m.captured).length;
    if (takers > 1 && !facts.givesCheck) return facts.sacrifice;
    if (!chess.move({ from: reply.slice(0, 2), to: reply.slice(2, 4), promotion: reply[4] }).captured) return facts.sacrifice;
    chess.move({ from: next.slice(0, 2), to: next.slice(2, 4), promotion: next[4] });
  } catch {
    return facts.sacrifice;
  }
  if (chess.isCheckmate()) return facts.sacrifice;
  const deficit = facts.balanceBefore - (materialBalance(chess, mover) - bestCaptureGain(chess).gain);
  return Math.max(0, Math.min(facts.sacrifice, deficit));
}

/**
 * The offer can't really be taken: the move itself threatens at least as much
 * material as it leaves en prise (a discovered attack on the queen, say), and
 * in the engine line the opponent doesn't take. The point of the move is the
 * threat, not the sacrifice.
 */
export function counterThreat(fenBefore: string, uci: string, post: PositionEval, mover: Color): boolean {
  const info = sacrificeInfo(fenBefore, uci);
  if (!info.target || !info.targetSquare) return false;
  const reply = post.pv[0];
  if (reply && reply.slice(2, 4) === info.targetSquare) return false;
  const chess = new Chess(fenBefore);
  chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  if (chess.inCheck()) return false;
  // What the mover could take next if the opponent ignored everything.
  const threat = bestCaptureGain(passed(chess.fen(), mover === 'white' ? 'black' : 'white')).gain;
  return threat >= info.target;
}

/** Scores every brilliancy type for a move and returns the best one. */
export function brilliance(input: BrillianceInput, facts: MoveFacts): Brilliance {
  const B = CLASSIFY.brilliant;
  const { pre, post, mover, rating, uci } = input;
  const t = thresholds(rating);
  const winBefore = expectedPoints(pre, mover, rating) * 100;
  const winAfter = expectedPoints(post, mover, rating) * 100;
  const isBest = pre.best === uci;
  const loss = Math.max(0, winBefore - winAfter);
  const R = B.regain;
  const held = heldSacrifice(input.fenBefore, uci, post, mover, facts);
  const path = materialPath(input.fenBefore, uci, post.pv, mover, R.moves);
  // A line that mates (or an eval that says mate) is not "winning the material back".
  const mates = path.mate || mateFor(post, mover) !== undefined;
  const wonBack = path.dropped && path.regained && !mates;
  const sacrifice = up(held, t.sac.zero, t.sac.full);
  const second = pre.second ? expectedPoints(pre.second, mover, rating) * 100 : undefined;
  // A mate only counts when the 2nd-best move doesn't mate as well: then the sacrifice wasn't needed.
  const mate = pre.second && mateFor({ ...pre.second, pv: [], depth: 0 }, mover) ? undefined : mateFor(post, mover);
  const recovery = sacrifice > 0 ? materialRecovery(input.fenBefore, uci, post, mover, facts) : 0;
  // Centipawns from the mover's side, a mate counting as the curve's ceiling.
  const cp = (e: PositionEval) => {
    const white = e.mate !== undefined ? Math.sign(e.mate || (e.win > 50 ? 1 : -1)) * MATE_CP : (e.cp ?? 0);
    return mover === 'white' ? white : -white;
  };
  const size = Math.max(facts.rawSacrifice, facts.sacrifice, 1);
  // Winning chances without this move (chess.com: "not completely winning even without finding it"):
  // the 2nd-best line, or the position before when that is lower. Plain Lichess curve.
  const withoutIt = Math.min(expectedPoints(pre, mover), pre.second ? expectedPoints(pre.second, mover) : 1) * 100;

  const principles: Record<Principle, number> = {
    bestMove: down(loss, t.best.fullLoss, t.best.zeroLoss),
    notAlreadyWinning: down(withoutIt, B.notAlreadyWinning.full, B.notAlreadyWinning.zero),
    soundAfter: up(winAfter, B.soundAfter.zero, B.soundAfter.full),
    sacrifice,
    heavySacrifice: sacrifice * clamp((facts.target - 1) / 8),
    independence: facts.inCheck || facts.rescues || facts.capturesUndefended || facts.evenTrade ? 0 : 1,
    quietMove: facts.inCheck || facts.capture || facts.givesCheck ? 0 : 1,
    onlyMove: isBest && second !== undefined ? clamp((winBefore - second) / B.onlyMoveGap) : 0,
    matingAttack: mate !== undefined ? down(mate, B.mate.full, B.mate.zero) : 0,
    compensation: sacrifice * clamp(((cp(post) - cp(pre)) / 100 + size) / size),
    regainsMaterial: sacrifice * recovery,
    lastingSacrifice: sacrifice * (1 - recovery),
  };

  let best: Brilliance = { type: 'sacrifice', score: 0, principles };
  if (facts.legalMoves < 2) return best;
  if (facts.target < B.minTarget) return { ...best, ruledOut: 'pawnOnly' };
  if (sacrifice <= 0) return best;

  // Hard rules: no score can make these Brilliant.
  const moveNo = Number(input.fenBefore.split(' ')[5]) || 1;
  // The engine's choice: ranked first, or about as good as its best line on the deeper look after the move.
  const effectiveBest = isBest || loss <= B.choiceLoss;
  const topLine = effectiveBest || (B.topLines >= 2 && pre.second?.move === uci);
  // How much better the move is than the best other move (win%).
  const gapToAlternative = isBest ? (second !== undefined ? winBefore - second : undefined) : winAfter - winBefore;
  const ruledOut = ((): Brilliance['ruledOut'] => {
    if (facts.inCheck) return 'inCheck';
    if (input.lastMove?.captured && facts.capture && input.lastMove.to === uci.slice(2, 4)) return 'recapture';
    if (!topLine) return 'notTopLine';
    if (moveNo <= B.opening.untilMove && !(facts.target >= B.opening.minTarget && held >= t.sac.full && !wonBack)) return 'opening';
    // Won back with less than a piece more, or a check the king just steps out of while the mover comes out ahead: a tactic.
    if (wonBack && path.net < R.minNet) return 'regained';
    if (facts.givesCheck && path.declined && !mates && path.net >= R.declinedNet) return 'regained';
    if (counterThreat(input.fenBefore, uci, post, mover)) return 'counterThreat';
    if (effectiveBest && !mates && gapToAlternative !== undefined && gapToAlternative < B.minGapToSecond) return 'notNeeded';
    return undefined;
  })();
  if (ruledOut) return { ...best, ruledOut };
  for (const [type, def] of Object.entries(B.types) as [BrilliantType, (typeof B.types)[BrilliantType]][]) {
    if ((def.required as readonly Principle[]).some((p) => principles[p] < B.requiredMin)) continue;
    const weights = Object.entries(def.weights) as [Principle, number][];
    const total = weights.reduce((s, [, w]) => s + w, 0);
    const avg = weights.reduce((s, [p, w]) => s + w * principles[p], 0) / total;
    const base = weights.reduce((s, [p, w]) => s + ((B.baseline as readonly string[]).includes(p) ? w : 0), 0) / total;
    const score =
      avg >= def.full ? B.minScore + ((100 - B.minScore) * (avg - def.full)) / (1 - def.full) : B.minScore * Math.max(0, (avg - base) / (def.full - base));
    if (score > best.score) best = { type, score, principles };
  }
  return best;
}
