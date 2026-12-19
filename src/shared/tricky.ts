import { Chess, type Move } from 'chess.js';
import { expectedPoints } from './analysis';
import { exchangeOn, threatenedPieces } from './classify';
import { PIECE_VALUE, TRICKY } from './classify-config';
import type { Classification, Color, PositionEval, ReplyLine, TrickyInfo } from './types';

/*
 * Tricky moves (chess.com added the label in 2026): a good move, not
 * necessarily the best, that leaves the opponent only one good answer.
 * Thresholds live in classify-config.ts (TRICKY).
 */

const BASES: Classification[] = ['best', 'excellent', 'good'];
const other = (c: Color): Color => (c === 'white' ? 'black' : 'white');

function play(chess: Chess, uci: string): Move | null {
  try {
    return chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  } catch {
    return null;
  }
}

/**
 * Is a move with this classification and loss worth the 3-line search? Uses
 * the quick 2-line eval of the position after it (`quickAfter`), when known.
 */
export function trickyCandidate(classification: Classification, loss: number, winBefore: number, mover: Color, quickAfter?: PositionEval): boolean {
  if (!BASES.includes(classification) || loss > TRICKY.maxLoss) return false;
  if (winBefore < TRICKY.minWinBefore || winBefore > TRICKY.maxWinBefore) return false;
  if (!quickAfter || quickAfter.terminal) return false;
  if (!quickAfter.second) return false; // a single legal reply (or no 2-line search): nothing to choose
  const opp = other(mover);
  return expectedPoints(quickAfter, opp) - expectedPoints(quickAfter.second, opp) >= TRICKY.prefilterGap;
}

/**
 * The one good answer is obvious, so the move isn't hard to respond to:
 * taking back on the square the move captured on, taking the piece that just
 * moved, taking material that is simply free, or moving away a piece the move
 * newly attacks.
 */
function obviousReply(fenBefore: string, uci: string, reply: string): boolean {
  const chess = new Chess(fenBefore);
  const opp = other(chess.turn() === 'w' ? 'white' : 'black');
  const threatenedBefore = threatenedPieces(chess, opp);
  const m = play(chess, uci);
  if (!m) return true;
  const threatenedAfter = threatenedPieces(chess, opp);
  const r = play(chess, reply);
  if (!r) return true;
  if (r.captured && r.to === m.to) return true;
  if (r.captured && PIECE_VALUE[r.captured] - exchangeOn(chess, r.to) >= 1) return true;
  // Moving a newly attacked piece out of danger.
  return threatenedAfter > threatenedBefore && threatenedPieces(chess, opp) < threatenedAfter;
}

export interface TrickyInput {
  fenBefore: string;
  uci: string;
  mover: Color;
  classification: Classification;
  loss: number;
  /** Mover's expected points before the move (rating-aware, as the classifier uses). */
  winBefore: number;
  /** The opponent's best three replies on the position after the move, best first (White POV). */
  replies: ReplyLine[];
  /** The opponent's actual next move and the eval after it, when the game went on. */
  next?: { uci: string; post: PositionEval };
  /** Eval of the position after the move (before the opponent's reply). */
  post: PositionEval;
}

/** Tricky details when the move qualifies, otherwise undefined. */
export function trickyInfo(t: TrickyInput): TrickyInfo | undefined {
  if (!BASES.includes(t.classification) || t.loss > TRICKY.maxLoss) return undefined;
  if (t.winBefore < TRICKY.minWinBefore || t.winBefore > TRICKY.maxWinBefore) return undefined;
  if (t.replies.length < TRICKY.minReplies) return undefined;
  const opp = other(t.mover);
  const e = t.replies.map((r) => expectedPoints(r, opp));
  if (e.slice(1).some((x) => e[0] - x < TRICKY.replyGap)) return undefined;
  const reply = t.replies[0].move;
  if (obviousReply(t.fenBefore, t.uci, reply)) return undefined;

  const after = new Chess(t.fenBefore);
  play(after, t.uci);
  const fenAfter = after.fen();
  let trap: string | undefined;
  for (const r of t.replies.slice(1)) {
    const m = play(new Chess(fenAfter), r.move);
    if (m && (m.captured || m.san.includes('+'))) {
      trap = m.san;
      break;
    }
  }
  let fell = false;
  if (t.next && t.next.uci !== reply) {
    fell = expectedPoints(t.post, opp) - expectedPoints(t.next.post, opp) >= TRICKY.fellLoss;
  }
  return { base: t.classification, reply, ...(trap ? { trap } : {}), fell };
}

/** The class to show: Tricky moves fall back to their base class when the setting is off. */
export function shownClass(m: { classification: Classification; tricky?: TrickyInfo }, showTricky: boolean): Classification {
  return !showTricky && m.classification === 'tricky' && m.tricky ? m.tricky.base : m.classification;
}

/** Moves as the page should show them. */
export function withTrickySetting<T extends { classification: Classification; tricky?: TrickyInfo }>(moves: (T | undefined)[], showTricky: boolean): (T | undefined)[] {
  return showTricky ? moves : moves.map((m) => (m && m.classification === 'tricky' && m.tricky ? { ...m, classification: m.tricky.base } : m));
}
