/**
 * Every threshold the move classifier uses, in one place.
 *
 * Win chances are "expected points" from the mover's side: 0 = lost, 0.5 = equal,
 * 1 = won. They come from the Lichess win% curve, flattened for lower-rated
 * players (RATING_CURVE). "Loss" is how much expected points the played move
 * gives up compared with the engine's best move.
 */

/**
 * Rating-aware win-chance curve. At `highRating` and above (and when the rating
 * is unknown) it is the Lichess curve. Below that it gets flatter, down to
 * `lowScale` × the Lichess slope at `lowRating`: a +3 position is worth about
 * 75% at 2000 but only about 68% at 400, because weaker players convert
 * advantages less reliably. Chess.com says its expected points depend on the
 * player's rating in the same way (it doesn't publish the curve).
 */
export const RATING_CURVE = {
  lowRating: 400,
  lowScale: 0.7,
  highRating: 2000,
} as const;

export const CLASSIFY = {
  /** chess.com's published expected-points cutoffs. */
  excellentMax: 0.02,
  goodMax: 0.05,
  inaccuracyMax: 0.1,
  mistakeMax: 0.2,

  miss: {
    /** The opponent's previous move handed the mover at least this much (a Mistake-sized gift or more). */
    minGift: 0.1,
    /** ...and this move gives back at least this share of it. */
    minGiveBack: 0.5,
  },

  great: {
    /** The 2nd-best move must be at least this much worse than the best (the only good move). */
    secondBestGap: 0.08,
    /**
     * A smaller gap is enough when the best move changes the outcome and the
     * 2nd-best doesn't: losing → holding, or equal → winning.
     */
    turningPointGap: 0.06,
    /** Outcome bands for the turning-point rule (mover's expected points). */
    losingBelow: 0.35,
    winningAbove: 0.65,
    /** Don't award "Great" when the position was already lost before the move. */
    minWinBefore: 0.2,
    /** ...or when the 2nd-best move was still completely winning (plain Lichess curve, about +6). */
    completelyWinning: 0.9,
    /** Delivering checkmate is just Best. */
    excludeCheckmates: true,
    /** Taking back a piece that was just captured on the same square is just Best. */
    excludeRecaptures: true,
    /** Taking a piece that was simply hanging is just Best. */
    excludeFreeCaptures: true,
  },

  brilliant: {
    /** a) best or near-best */
    maxLoss: 0.02,
    /**
     * ...or anything short of a Mistake for a piece sacrifice by a player below
     * `lowRatedBelow` (chess.com is more generous with newer players).
     */
    maxLossLowRated: 0.1,
    /** b) a real sacrifice: material the mover is down after static exchanges (pawns) */
    minSacrifice: 2,
    /** ...for players rated below `lowRatedBelow`. A 1-pawn sacrifice must be the moved pawn itself. */
    minSacrificeLowRated: 1,
    lowRatedBelow: 1200,
    /** c) win chance after the move */
    minWinAfter: 0.5,
    /** d) no "victory lap": the 2nd-best move must not also be completely winning (plain Lichess curve, about +6) */
    completelyWinning: 0.9,
    /** Exception: a sacrifice followed by forced mate within this many moves always counts. */
    mateWithin: 6,
  },
} as const;

export const PIECE_VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
