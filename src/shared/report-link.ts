/*
 * "Wrong label?" on the review page: a link to a pre-filled GitHub issue
 * (.github/ISSUE_TEMPLATE/wrong-label.yml). Nothing is sent anywhere until the
 * person submits the issue on GitHub themselves. Only the position and the
 * engine's view go in: no player names, no game link.
 */

export const ISSUES_URL = 'https://github.com/justlinuxnoob/blundr/issues/new';

export interface WrongLabelReport {
  /** Position before the move. */
  fen: string;
  /** "16. Qb8+" */
  move: string;
  uci: string;
  /** Blundr's label, e.g. "Brilliant". */
  label: string;
  version: string;
  /** "Normal" or "Deep". */
  depth: string;
  /** Eval before → after and the engine's best move, as shown on the page. */
  engine: string;
  /** Mover's rating rounded to 100 (the classifier is rating-aware), if known. */
  rating?: number;
}

export function wrongLabelUrl(r: WrongLabelReport): string {
  const q = new URLSearchParams({
    template: 'wrong-label.yml',
    title: `Wrong label: ${r.move} is not ${r.label}`,
    fen: r.fen,
    move: `${r.move} (${r.uci})`,
    label: r.label,
    engine: r.engine,
    rating: r.rating !== undefined ? `about ${Math.round(r.rating / 100) * 100}` : 'unknown',
    version: `${r.version}, ${r.depth}`,
  });
  return `${ISSUES_URL}?${q}`;
}
