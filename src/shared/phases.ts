import type { Phase } from './types';

/**
 * Game phase of a position, a simple version of Lichess's divider:
 * endgame once at most 6 knights, bishops, rooks and queens remain (both
 * sides together); opening for the first 10 moves; middlegame otherwise.
 */
export function phaseOf(fen: string, ply: number): Phase {
  const board = fen.split(' ')[0];
  const pieces = (board.match(/[nbrqNBRQ]/g) ?? []).length;
  if (pieces <= 6) return 'endgame';
  return ply < 20 ? 'opening' : 'middlegame';
}
