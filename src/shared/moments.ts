import { Chess } from 'chess.js';
import { CLASS_LABEL } from './analysis';
import { bestCaptureGain, exchangeOn } from './classify';
import { PIECE_VALUE } from './classify-config';
import type { Color, MoveReview, PositionEval } from './types';

/** Seconds left on the clock at which a blunder counts as "time trouble". */
export const TIME_TROUBLE_SECONDS = 30;

const PIECE_NAME: Record<string, string> = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };

/* ------------------------------ Clocks ------------------------------ */

/** Reads chess.com's {[%clk h:mm:ss.s]} comments, one per move, in order. */
export function parseClocks(pgn: string): number[] {
  const out: number[] = [];
  for (const m of pgn.matchAll(/\[%clk\s+(\d+):(\d{1,2}):(\d{1,2}(?:\.\d+)?)\]/g)) {
    out.push(Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]));
  }
  return out;
}

/**
 * Per-move clock data: seconds left after the move, seconds spent, and seconds
 * left when the move was started. Undefined when the PGN has no usable clocks.
 */
export function clockData(
  pgn: string,
  plies: { color: Color }[],
  timeControl?: string,
): { left: number; spent: number; before: number }[] | undefined {
  const clocks = parseClocks(pgn);
  if (!timeControl || timeControl.includes('/') || clocks.length !== plies.length || !plies.length) return undefined;
  const [base, inc = 0] = timeControl.split('+').map(Number);
  if (!Number.isFinite(base)) return undefined;
  const prev: Record<Color, number> = { white: base, black: base };
  return plies.map((p, k) => {
    const before = prev[p.color];
    const left = clocks[k];
    prev[p.color] = left;
    return { left, before, spent: Math.max(0, before + (k < 2 ? 0 : inc) - left) };
  });
}

export function formatClock(sec: number): string {
  if (sec < 10) return `${sec.toFixed(1)}s`;
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}

/** A blunder made with less than 30 seconds on the clock. */
export function isTimeTrouble(m: MoveReview): boolean {
  return m.classification === 'blunder' && m.clockBefore !== undefined && m.clockBefore < TIME_TROUBLE_SECONDS;
}

/* ------------------------------ Key moments ------------------------------ */

export interface MomentPly {
  san: string;
  uci: string;
  color: Color;
  fenBefore: string;
  fenAfter: string;
}

export interface Moment {
  /** Index into the move list (0-based). */
  k: number;
  swing: number;
  text: string;
  timeTrouble: boolean;
}

const moverMate = (e: PositionEval, mover: Color) => (e.mate === undefined ? undefined : mover === 'white' ? e.mate : -e.mate);

function sanOf(fen: string, uci: string): string | undefined {
  try {
    return new Chess(fen).move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }).san;
  } catch {
    return undefined;
  }
}

/** One plain reason for a bad move, e.g. "hangs the knight". */
export function explainMove(p: MomentPly, pre: PositionEval, post: PositionEval, winBefore: number, winAfter: number): string {
  const opp: Color = p.color === 'white' ? 'black' : 'white';
  const oppMate = moverMate(post, opp);
  if (oppMate !== undefined && oppMate > 0) return `allows mate in ${oppMate}`;
  const ownMate = moverMate(pre, p.color);
  const ownMateAfter = moverMate(post, p.color);
  if (ownMate !== undefined && ownMate > 0 && !(ownMateAfter !== undefined && ownMateAfter > 0)) return `misses mate in ${ownMate}`;

  const after = new Chess(p.fenAfter);
  const hang = bestCaptureGain(after);
  if (hang.move && hang.gain >= 2) {
    const piece = PIECE_NAME[hang.move.captured!];
    return hang.move.to === p.uci.slice(2, 4) ? `hangs the ${piece}` : `leaves the ${piece} hanging`;
  }

  if (pre.best) {
    const c = new Chess(p.fenBefore);
    try {
      const m = c.move({ from: pre.best.slice(0, 2), to: pre.best.slice(2, 4), promotion: pre.best[4] });
      if (m.captured) {
        const net = PIECE_VALUE[m.captured] - exchangeOn(c, m.to);
        if (net >= 2) return `misses winning the ${PIECE_NAME[m.captured]}`;
      }
    } catch {
      /* ignore */
    }
  }

  if (winBefore >= 0.7 && winAfter < 0.6) return 'throws away a winning position';
  if (winBefore >= 0.4 && winAfter < 0.25) return 'turns the game around';
  return `drops winning chances from ${Math.round(winBefore * 100)}% to ${Math.round(winAfter * 100)}%`;
}

/** The biggest win-chance swings of the game, in game order. */
export function keyMoments(
  plies: MomentPly[],
  evals: PositionEval[],
  moves: MoveReview[],
  count = 3,
): Moment[] {
  const candidates = moves
    .filter((m) => m && ['inaccuracy', 'mistake', 'miss', 'blunder'].includes(m.classification) && m.winDrop >= 5)
    .sort((a, b) => b.winDrop - a.winDrop)
    .slice(0, count);
  const swings: Moment[] = candidates
    .map((m) => {
      const k = m.ply - 1;
      const p = plies[k];
      const pre = evals[k];
      const post = evals[k + 1];
      const winBefore = (m.winBefore ?? (p.color === 'white' ? pre.win : 100 - pre.win)) / 100;
      const winAfter = winBefore - m.winDrop / 100;
      const no = Number(p.fenBefore.split(' ')[5]);
      const best = pre.best ? sanOf(p.fenBefore, pre.best) : undefined;
      const timeTrouble = isTimeTrouble(m);
      const text = `Move ${no}${p.color === 'black' ? '…' : ''} ${p.san}: ${CLASS_LABEL[m.classification]}, ${explainMove(p, pre, post, winBefore, winAfter)}.${best ? ` Best was ${best}` : ''}`;
      return { k, swing: m.winDrop, text, timeTrouble };
    });
  // Tricky moves the opponent fell for: the trap worked.
  const tricks: Moment[] = moves
    .filter((m) => m?.classification === 'tricky' && m.tricky?.fell && plies[m.ply])
    .slice(0, 2)
    .map((m) => {
      const k = m.ply - 1;
      const p = plies[k];
      const reply = plies[k + 1];
      const no = Number(p.fenBefore.split(' ')[5]);
      const holds = sanOf(p.fenAfter, m.tricky!.reply);
      const opp = p.color === 'white' ? 'Black' : 'White';
      const text = `Move ${no}${p.color === 'black' ? '…' : ''} ${p.san}: Tricky, ${holds ? `only ${holds} holds` : 'only one reply holds'}. ${opp} fell for it with ${reply.san}.`;
      return { k, swing: 0, text, timeTrouble: false };
    });
  return [...swings, ...tricks].sort((a, b) => a.k - b.k);
}
