/**
 * Every threshold the move classifier uses, in one place.
 *
 * Win chances are "expected points" from the mover's side: 0 = lost, 0.5 = equal,
 * 1 = won (Lichess win% model / 100). "Loss" is how much expected points the
 * played move gives up compared with the engine's best move.
 */
export const CLASSIFY = {
  /** chess.com's published expected-points cutoffs. */
  excellentMax: 0.02,
  goodMax: 0.05,
  inaccuracyMax: 0.1,
  mistakeMax: 0.2,

  great: {
    /** The 2nd-best move must be at least this much worse than the best (the only good move). */
    secondBestGap: 0.1,
    /** Don't award "Great" when the position was already lost before the move. */
    minWinBefore: 0.2,
    /** Delivering checkmate is just Best. */
    excludeCheckmates: true,
    /** Taking back a piece that was just captured on the same square is just Best. */
    excludeRecaptures: true,
  },

  brilliant: {
    /** a) best or near-best */
    maxLoss: 0.02,
    /** b) a real sacrifice: material the mover is down after static exchanges (pawns) */
    minSacrifice: 2,
    /** ...for players rated below `lowRatedBelow` */
    minSacrificeLowRated: 1,
    lowRatedBelow: 1200,
    /** c) win chance after the move */
    minWinAfter: 0.5,
    /** d) no "victory lap": the 2nd-best move must not also be completely winning */
    completelyWinning: 0.9,
    /** Exception: a sacrifice followed by forced mate within this many moves always counts. */
    mateWithin: 6,
  },
} as const;

export const PIECE_VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
