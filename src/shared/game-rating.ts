/**
 * "Game rating": a rough performance rating for one game, from how accurately
 * a player played. Accuracy maps to a rating along a fixed curve (typical
 * accuracy at each level), then the result is nudged toward the player's real
 * rating, more so in short games where a few moves say little.
 */

/** Typical accuracy → rating, piecewise linear. */
const CURVE: [accuracy: number, rating: number][] = [
  [0, 100],
  [40, 150],
  [50, 250],
  [60, 550],
  [65, 750],
  [70, 950],
  [75, 1200],
  [80, 1500],
  [85, 1850],
  [90, 2300],
  [95, 2800],
  [100, 3200],
];

export function ratingFromAccuracy(accuracy: number): number {
  const a = Math.max(0, Math.min(100, accuracy));
  for (let i = 1; i < CURVE.length; i++) {
    const [a1, r1] = CURVE[i];
    const [a0, r0] = CURVE[i - 1];
    if (a <= a1) return r0 + ((a - a0) / (a1 - a0)) * (r1 - r0);
  }
  return CURVE[CURVE.length - 1][1];
}

/** How much the player's own rating pulls the estimate, for a game with `moves` moves by that player. */
export function ratingPull(moves: number): number {
  return Math.min(0.5, 2 / Math.max(1, moves));
}

/** Estimated performance rating, rounded to 10. Undefined for games with no real moves. */
export function gameRating(accuracy: number, moves: number, rating?: number): number | undefined {
  if (moves < 1) return undefined;
  const fromAccuracy = ratingFromAccuracy(accuracy);
  const est = rating === undefined ? fromAccuracy : fromAccuracy + ratingPull(moves) * (rating - fromAccuracy);
  return Math.round(est / 10) * 10;
}
