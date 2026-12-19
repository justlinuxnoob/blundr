import { Chess } from 'chess.js';
import { emptyCounts, gameAccuracy, moveAccuracy } from '../shared/analysis';
import { gameRating } from '../shared/game-rating';
import { clockData } from '../shared/moments';
import { bookName, isBookPosition } from '../shared/openings';
import type { Color, GameRecord, MoveReview, PositionEval, SavedReview } from '../shared/types';
import { GameAnalysis, type MoveResult } from './analyzer';
import type { Budget } from './engine';
import type { EnginePool } from './pool';

/* Turning a game into a review: shared by the review page and "Analyze all". */

export interface ParsedPly {
  san: string;
  uci: string;
  from: string;
  to: string;
  color: Color;
  fenBefore: string;
  fenAfter: string;
  book: boolean;
  captured: boolean;
}

export interface ParsedGame {
  fens: string[];
  plies: ParsedPly[];
  /** Deepest opening-book name reached. */
  opening?: string;
  clocks: ReturnType<typeof clockData>;
}

export function parseGame(rec: GameRecord): ParsedGame | null {
  const chess = new Chess();
  try {
    chess.loadPgn(rec.pgn);
  } catch {
    return null;
  }
  const hist = chess.history({ verbose: true });
  const fens = [hist[0]?.before ?? chess.fen(), ...hist.map((m) => m.after)];
  let opening: string | undefined;
  const plies: ParsedPly[] = hist.map((m) => {
    // Any move that reaches a known opening position is Book, also after a transposition.
    const book = isBookPosition(m.after);
    if (book) opening = bookName(m.after) ?? opening;
    return {
      san: m.san,
      uci: m.lan,
      from: m.from,
      to: m.to,
      color: m.color === 'w' ? 'white' : 'black',
      fenBefore: m.before,
      fenAfter: m.after,
      book,
      captured: !!m.captured,
    };
  });
  return { fens, plies, opening, clocks: clockData(rec.pgn, plies, rec.timeControl) };
}

export function movesFromResults(g: ParsedGame, results: (MoveResult | undefined)[]): (MoveReview | undefined)[] {
  return g.plies.map((p, k) => {
    const r = results[k];
    const clock = g.clocks?.[k];
    return (
      r && {
        ply: k + 1,
        color: p.color,
        san: p.san,
        uci: p.uci,
        fenBefore: p.fenBefore,
        fenAfter: p.fenAfter,
        winDrop: r.loss * 100,
        winBefore: r.winBefore * 100,
        accuracy: moveAccuracy(r.winBefore * 100, r.winAfter * 100),
        classification: r.classification,
        ...(r.tricky ? { tricky: r.tricky } : {}),
        clockBefore: clock?.before,
        clockLeft: clock?.left,
        timeSpent: clock?.spent,
      }
    );
  });
}

export function totals(
  fens: string[],
  evals: (PositionEval | undefined)[],
  moves: (MoveReview | undefined)[],
  ratings: { white?: number; black?: number } = {},
) {
  const firstMover: Color = fens[0].split(' ')[1] === 'w' ? 'white' : 'black';
  const accuracy = gameAccuracy(evals as PositionEval[], firstMover, ratings);
  const counts = { white: emptyCounts(), black: emptyCounts() };
  const played = { white: 0, black: 0 };
  for (const m of moves) {
    if (!m) continue;
    counts[m.color][m.classification]++;
    if (m.classification !== 'book') played[m.color]++;
  }
  const gr = {
    white: gameRating(accuracy.white, played.white, ratings.white),
    black: gameRating(accuracy.black, played.black, ratings.black),
  };
  return { accuracy, counts, gameRating: gr };
}

export const ratingsOf = (rec: GameRecord) => ({ white: rec.white.rating, black: rec.black.rating });

export function assembleReview(
  rec: GameRecord,
  g: ParsedGame,
  evals: (PositionEval | undefined)[],
  moves: (MoveReview | undefined)[],
  budgetLabel: string,
): SavedReview {
  const { accuracy, counts, gameRating } = totals(g.fens, evals, moves, ratingsOf(rec));
  return {
    ...rec,
    reviewedAt: Date.now(),
    depth: 0,
    budget: budgetLabel,
    startFen: g.fens[0],
    positions: evals as PositionEval[],
    moves: moves as MoveReview[],
    accuracy,
    counts,
    gameRating,
    opening: g.opening,
  };
}

/** Analyzes a whole game on a pool and returns the finished review (null if cancelled or unreadable). */
export async function analyzeRecord(
  rec: GameRecord,
  pool: EnginePool,
  budget: Budget,
  signal?: { cancelled: boolean },
): Promise<SavedReview | null> {
  const g = parseGame(rec);
  if (!g || !g.plies.length) return null;
  const a = new GameAnalysis(g.fens, g.plies, ratingsOf(rec), pool, budget);
  const watch = setInterval(() => signal?.cancelled && a.cancel(), 100);
  try {
    await a.run();
  } finally {
    clearInterval(watch);
  }
  if (!a.done || signal?.cancelled) return null;
  return assembleReview(rec, g, a.evals, movesFromResults(g, a.results), budget.label);
}
