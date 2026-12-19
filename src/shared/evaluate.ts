import { Chess } from 'chess.js';
import type { EngineResult } from '../engine/engine';
import { winFromScore } from './analysis';
import type { PositionEval, ReplyLine } from './types';

/** Positions the engine can't search: checkmate, stalemate, dead draws. */
export function terminalEval(fen: string): PositionEval | null {
  const c = new Chess(fen);
  if (c.isCheckmate()) return { win: c.turn() === 'w' ? 0 : 100, mate: 0, pv: [], depth: 0, terminal: 'checkmate' };
  if (c.isStalemate()) return { win: 50, cp: 0, pv: [], depth: 0, terminal: 'stalemate' };
  if (c.isInsufficientMaterial()) return { win: 50, cp: 0, pv: [], depth: 0, terminal: 'draw' };
  return null;
}

/** Every line of a MultiPV search as a candidate move with its eval, White POV, best first. */
export function toReplyLines(fen: string, r: EngineResult): ReplyLine[] {
  const sign = fen.split(' ')[1] === 'w' ? 1 : -1;
  return r.lines
    .filter((l) => l.pv[0])
    .map((l) => {
      const cp = l.cp !== undefined ? l.cp * sign : undefined;
      const mate = l.mate !== undefined ? l.mate * sign : undefined;
      return { move: l.pv[0], cp, mate, win: winFromScore(cp, mate) };
    });
}

/** Converts engine output (side-to-move POV) into a PositionEval (White POV). */
export function toPositionEval(fen: string, r: EngineResult): PositionEval {
  const sign = fen.split(' ')[1] === 'w' ? 1 : -1;
  const white = (l: { cp?: number; mate?: number }) => {
    const cp = l.cp !== undefined ? l.cp * sign : undefined;
    const mate = l.mate !== undefined ? l.mate * sign : undefined;
    return { cp, mate, win: winFromScore(cp, mate) };
  };
  const [first, second] = r.lines;
  const main = first ? white(first) : { cp: 0, mate: undefined, win: 50 };
  const ev: PositionEval = { ...main, best: r.best ?? first?.pv[0], pv: (first?.pv ?? []).slice(0, 10), depth: r.depth };
  if (second?.pv[0]) ev.second = { move: second.pv[0], ...white(second) };
  return ev;
}
