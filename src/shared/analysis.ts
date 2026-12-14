import type { Classification, ClassCounts, Color, PositionEval } from './types';

/** Lichess win% model: maps centipawns (White POV) to White's winning chances, 0..100. */
export function winFromCp(cp: number): number {
  const c = Math.max(-1000, Math.min(1000, cp));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * c)) - 1);
}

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

export function classify(opts: {
  winDrop: number;
  isBest: boolean;
  isBook: boolean;
  forced: boolean;
}): Classification {
  if (opts.isBook) return 'book';
  if (opts.isBest || opts.forced) return 'best';
  const d = opts.winDrop;
  if (d < 2) return 'excellent';
  if (d < 5) return 'good';
  if (d < 10) return 'inaccuracy';
  if (d < 20) return 'mistake';
  return 'blunder';
}

export const CLASSIFICATIONS: Classification[] = [
  'book',
  'best',
  'excellent',
  'good',
  'inaccuracy',
  'mistake',
  'blunder',
];

export const CLASS_LABEL: Record<Classification, string> = {
  book: 'Book',
  best: 'Best',
  excellent: 'Excellent',
  good: 'Good',
  inaccuracy: 'Inaccuracy',
  mistake: 'Mistake',
  blunder: 'Blunder',
};

export function emptyCounts(): ClassCounts {
  return { book: 0, best: 0, excellent: 0, good: 0, inaccuracy: 0, mistake: 0, blunder: 0 };
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const stdDev = (xs: number[]) => {
  const m = mean(xs);
  return Math.sqrt(mean(xs.map((x) => (x - m) ** 2)));
};

/**
 * Game accuracy per Lichess: the average of a volatility-weighted mean and a
 * harmonic mean of per-move accuracies.
 * `wins` are White win% for every position (length = moves + 1).
 */
export function gameAccuracy(wins: number[], firstMover: Color): { white: number; black: number } {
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
    const before = color === 'white' ? wins[i] : 100 - wins[i];
    const after = color === 'white' ? wins[i + 1] : 100 - wins[i + 1];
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
