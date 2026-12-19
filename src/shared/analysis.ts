import { RATING_CURVE } from './classify-config';
import type { Classification, ClassCounts, Color, PositionEval } from './types';

/** Lichess win% model: maps centipawns (White POV) to White's winning chances, 0..100. */
export function winFromCp(cp: number, scale = 1): number {
  const c = Math.max(-1000, Math.min(1000, cp));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * scale * c)) - 1);
}

/**
 * How steep the win-chance curve is for a player of this rating, relative to
 * the Lichess curve (1 = Lichess). Lower-rated players convert advantages less
 * reliably, so the same eval is worth fewer expected points and the same eval
 * swing costs fewer. Linear between the two anchors in classify-config.
 */
export function ratingScale(rating?: number): number {
  const { lowRating, lowScale, highRating } = RATING_CURVE;
  if (rating === undefined || !Number.isFinite(rating)) return 1;
  const t = Math.max(0, Math.min(1, (rating - lowRating) / (highRating - lowRating)));
  return lowScale + (1 - lowScale) * t;
}

/**
 * Expected points (0..1) for `color` in a position, for a player of `rating`.
 * A forced mate counts as ±1000 cp, the same ceiling Lichess uses: about 97.5%
 * on the Lichess curve, less for lower-rated players, who don't always convert.
 */
export function expectedPoints(e: Pick<PositionEval, 'win' | 'cp' | 'mate'>, color: Color, rating?: number): number {
  const mateSign = e.mate === undefined ? 0 : e.mate !== 0 ? Math.sign(e.mate) : e.win > 50 ? 1 : e.win < 50 ? -1 : 0;
  const cp = e.mate !== undefined ? MATE_CP * mateSign : e.cp;
  const white = cp !== undefined ? winFromCp(cp, ratingScale(rating)) / 100 : e.win / 100;
  return color === 'white' ? white : 1 - white;
}

/** Centipawn value of a forced mate in the expected-points curve (Lichess's ceiling). */
export const MATE_CP = 1000;

export function winFromScore(cp?: number, mate?: number): number {
  if (mate !== undefined) return mate > 0 ? 100 : mate < 0 ? 0 : 50;
  return winFromCp(cp ?? 0);
}

/** Lichess move accuracy from the mover's win% before and after the move. */
export function moveAccuracy(winBefore: number, winAfter: number): number {
  if (winAfter >= winBefore) return 100;
  const raw = 103.1668100711649 * Math.exp(-0.04354415386753951 * (winBefore - winAfter)) - 3.166924740191411;
  return Math.max(0, Math.min(100, raw + 1));
}

export const CLASSIFICATIONS: Classification[] = [
  'brilliant',
  'great',
  'tricky',
  'best',
  'excellent',
  'good',
  'book',
  'inaccuracy',
  'mistake',
  'miss',
  'blunder',
];

export const CLASS_LABEL: Record<Classification, string> = {
  brilliant: 'Brilliant',
  great: 'Great',
  tricky: 'Tricky',
  book: 'Book',
  best: 'Best',
  excellent: 'Excellent',
  good: 'Good',
  inaccuracy: 'Inaccuracy',
  mistake: 'Mistake',
  miss: 'Miss',
  blunder: 'Blunder',
};

export function emptyCounts(): ClassCounts {
  return { brilliant: 0, great: 0, tricky: 0, book: 0, best: 0, excellent: 0, good: 0, inaccuracy: 0, mistake: 0, miss: 0, blunder: 0 };
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const stdDev = (xs: number[]) => {
  const m = mean(xs);
  return Math.sqrt(mean(xs.map((x) => (x - m) ** 2)));
};

/**
 * Game accuracy per Lichess: the average of a volatility-weighted mean and a
 * harmonic mean of per-move accuracies. Each move's accuracy uses the mover's
 * rating-aware expected points; the volatility weights use the plain Lichess
 * curve (they describe the game, not a player).
 */
export function gameAccuracy(
  evals: Pick<PositionEval, 'win' | 'cp' | 'mate'>[],
  firstMover: Color,
  ratings: { white?: number; black?: number } = {},
): { white: number; black: number } {
  const wins = evals.map((e) => e.win);
  const moves = wins.length - 1;
  if (moves < 1) return { white: 0, black: 0 };
  const windowSize = Math.max(2, Math.min(8, Math.floor(moves / 10)));
  const windows: number[][] = [];
  const head = wins.slice(0, windowSize);
  for (let i = 0; i < Math.min(windowSize, wins.length) - 2; i++) windows.push(head);
  for (let i = 0; i + windowSize <= wins.length; i++) windows.push(wins.slice(i, i + windowSize));
  while (windows.length < moves) windows.push(wins.slice(-windowSize));
  const weights = windows.map((w) => Math.max(0.5, Math.min(12, stdDev(w))));

  const per: Record<Color, { acc: number[]; w: number[] }> = { white: { acc: [], w: [] }, black: { acc: [], w: [] } };
  for (let i = 0; i < moves; i++) {
    const color: Color = (i % 2 === 0) === (firstMover === 'white') ? 'white' : 'black';
    const before = expectedPoints(evals[i], color, ratings[color]) * 100;
    const after = expectedPoints(evals[i + 1], color, ratings[color]) * 100;
    per[color].acc.push(moveAccuracy(before, after));
    per[color].w.push(weights[i]);
  }
  const score = ({ acc, w }: { acc: number[]; w: number[] }) => {
    if (!acc.length) return 0;
    const weighted = acc.reduce((s, a, i) => s + a * w[i], 0) / w.reduce((a, b) => a + b, 0);
    const harmonic = acc.length / acc.reduce((s, a) => s + 1 / Math.max(a, 1), 0);
    return Math.max(0, Math.min(100, (weighted + harmonic) / 2));
  };
  return { white: score(per.white), black: score(per.black) };
}

/** "+1.24", "-0.30", "M3", "-M2", "1-0" */
export function formatEval(e: PositionEval | undefined): string {
  if (!e) return '';
  if (e.terminal === 'checkmate') return e.win > 50 ? '1-0' : '0-1';
  if (e.terminal === 'stalemate' || e.terminal === 'draw') return '½-½';
  if (e.mate !== undefined) return `${e.mate < 0 ? '-' : ''}M${Math.abs(e.mate)}`;
  const v = (e.cp ?? 0) / 100;
  return `${v > 0 ? '+' : ''}${v.toFixed(Math.abs(v) >= 10 ? 1 : 2)}`;
}
