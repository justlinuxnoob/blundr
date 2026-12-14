import { Chess } from 'chess.js';
import { expectedPoints, MATE_CP } from './analysis';
import { bestCaptureGain, materialBalance, type MoveFacts } from './classify';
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
}

export interface BrillianceInput {
  fenBefore: string;
  uci: string;
  mover: Color;
  pre: PositionEval;
  post: PositionEval;
  rating?: number;
}

const clamp = (x: number) => Math.max(0, Math.min(1, x));
/** 0 at or below `zero`, 1 at or above `full`. */
const up = (x: number, zero: number, full: number) => (full === zero ? (x >= full ? 1 : 0) : clamp((x - zero) / (full - zero)));
/** 1 at or below `full`, 0 at or above `zero`. */
const down = (x: number, full: number, zero: number) => 1 - up(x, full, zero);

function thresholds(rating?: number) {
  const B = CLASSIFY.brilliant;
  const low = rating !== undefined && rating < B.lowRatedBelow;
  return { best: low ? B.bestMove.lowRated : B.bestMove, sac: low ? B.sacrifice.lowRated : B.sacrifice };
}

/** Could a move with this sacrifice and loss (win% points) still score as Brilliant? */
export function brilliantCandidate(facts: MoveFacts, lossPct: number, rating?: number, margin = 0): boolean {
  const t = thresholds(rating);
  return facts.legalMoves > 1 && facts.sacrifice > t.sac.zero && lossPct < t.best.zeroLoss + margin;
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

/** Scores every brilliancy type for a move and returns the best one. */
export function brilliance(input: BrillianceInput, facts: MoveFacts): Brilliance {
  const B = CLASSIFY.brilliant;
  const { pre, post, mover, rating, uci } = input;
  const t = thresholds(rating);
  const winBefore = expectedPoints(pre, mover, rating) * 100;
  const winAfter = expectedPoints(post, mover, rating) * 100;
  const isBest = pre.best === uci;
  const loss = Math.max(0, winBefore - winAfter);
  const sacrifice = up(heldSacrifice(input.fenBefore, uci, post, mover, facts), t.sac.zero, t.sac.full);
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
  if (sacrifice <= 0 || facts.legalMoves < 2) return best;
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
