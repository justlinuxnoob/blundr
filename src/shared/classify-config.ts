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
    /** No Miss when the mover was already completely winning before the gift (plain curve, about +6). */
    completelyWinning: 0.9,
    /**
     * A Miss gives the gift back; it doesn't go further. A move that ends more
     * than this below where the mover stood before the gift is a Mistake or
     * Blunder in its own right (both sides leaving pieces hanging move after
     * move would otherwise be Miss after Miss). And the same chance (same best
     * move) skipped on two turns in a row is one Miss, not two.
     */
    maxBelowStart: 0.1,
  },

  great: {
    /** The 2nd-best move must be at least this much worse than the best (the only good move). */
    secondBestGap: 0.1,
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
    /** Answering a check is never Great (nor Brilliant): the check decides what can be played. */
    excludeCheckReplies: true,
  },

  /**
   * Brilliant: a sound sacrifice. Modelled on the LiChess Tools detector
   * (Siderite, MIT): every move gets a 0..1 value per *principle*, each
   * *type* of brilliancy is a weighted average of some principles, and the
   * average is mapped to a 0..100 score. The best-scoring type wins and
   * `minScore` or more is Brilliant. A type also needs each of its `required`
   * principles at `requiredMin` or more; every type requires a sacrifice.
   *
   * Win% values here are the mover's winning chances, 0..100, on the
   * rating-aware curve (notAlreadyWinning uses the plain Lichess curve: +6 is
   * decided at any rating).
   */
  brilliant: {
    minScore: 70,
    requiredMin: 0.5,
    /**
     * Hard rules come first (conservative: when in doubt, Best). Never Brilliant:
     * answering a check, a recapture, a move into a book position. And in the
     * first `opening.untilMove` moves only a lasting piece sacrifice (knight or more).
     */
    opening: { untilMove: 10, minTarget: 3 },
    /**
     * A sacrifice the engine line wins back within the mover's next `moves`
     * moves, without mating and without netting at least `minNet` pawns (a
     * piece) more than before, was a tactic, not a sacrifice: Best or Great at
     * most. A deflection that wins the queen still counts. Only the offered
     * piece counts as the drop (an unrelated trade in the line doesn't). An
     * offering check the line never takes, while the mover ends `declinedNet`
     * pawns or more ahead, is a tactic too (an in-between check that wins material).
     */
    regain: { moves: 4, minNet: 3, declinedNet: 1 },
    /**
     * When the sacrifice is the engine's choice, it must be at least this many
     * win% better than the best other move, unless it forces mate: a rook
     * given away in a dead draw where every move draws wasn't needed.
     */
    minGapToSecond: 2,
    /**
     * Below `lowRatedBelow` a sacrifice may cost a little (bestMove.lowRated),
     * but the engine must still rank it first or second (or find it no worse
     * than its best line on the deeper search after the move): a move outside
     * its top two lines is never Brilliant.
     */
    topLines: 2,
    /**
     * Pawn-only sacrifices are never Brilliant: the opponent's best capture
     * must take at least a knight's worth (PIECE_VALUE).
     */
    minTarget: 3,
    /**
     * A move the engine didn't rank first still counts as its own choice when
     * it loses at most this many win% against the engine's best line on the
     * deeper search after the move.
     */
    choiceLoss: 2,
    /** Ratings below this get the `lowRated` thresholds (chess.com is more generous with newer players). */
    lowRatedBelow: 1200,
    /** Win% lost vs the engine's best line: full marks up to `fullLoss`, none from `zeroLoss`. */
    bestMove: { fullLoss: 1, zeroLoss: 4, lowRated: { fullLoss: 6, zeroLoss: 15 } },
    /**
     * Win% without this move (the 2nd-best line, or the position before if
     * lower): full marks up to `full`, none from `zero` (plain curve; 90 ≈ +6).
     */
    notAlreadyWinning: { full: 85, zero: 95 },
    /** Win% after the move: none up to `zero`, full marks from `full`. */
    soundAfter: { zero: 44, full: 48 },
    /**
     * Pawns of material the move newly puts en prise, after the opponent's best
     * capture and the recaptures: none up to `zero`, full marks from `full`.
     * Material that was already hanging before the move doesn't count, nor
     * material won straight back with the mover's next move in the engine line
     * when the opponent had to take (a check, or a single piece that can take).
     * Same for every rating (1.7 counted a single pawn below 1200).
     */
    sacrifice: { zero: 1, full: 2 },
    /**
     * Forced mate for the mover after the move: full marks within `full` moves,
     * none from `zero`. None at all when the 2nd-best move also forces mate.
     */
    mate: { full: 6, zero: 10 },
    /** Win% gap to the 2nd-best line for full "only move" marks. */
    onlyMoveGap: 20,
    /**
     * Principles that a plain good move already scores: their share of a type's
     * weight maps to score 0, the type's `full` average maps to `minScore`.
     */
    baseline: ['bestMove', 'soundAfter', 'notAlreadyWinning', 'independence', 'quietMove'],
    /** On equal scores the type listed first is reported. */
    types: {
      mating: {
        required: ['matingAttack', 'sacrifice', 'bestMove'],
        full: 0.77,
        weights: { matingAttack: 28, sacrifice: 22, bestMove: 18, heavySacrifice: 8, soundAfter: 6, onlyMove: 10, compensation: 8 },
      },
      sacrifice: {
        required: ['bestMove', 'sacrifice', 'soundAfter', 'notAlreadyWinning', 'independence'],
        full: 0.8,
        weights: { bestMove: 20, sacrifice: 20, soundAfter: 15, notAlreadyWinning: 13, independence: 13, compensation: 6, heavySacrifice: 6, onlyMove: 7 },
      },
      combination: {
        required: ['bestMove', 'sacrifice', 'regainsMaterial', 'soundAfter', 'notAlreadyWinning', 'independence'],
        full: 0.78,
        weights: { bestMove: 18, sacrifice: 18, regainsMaterial: 18, soundAfter: 15, independence: 15, notAlreadyWinning: 5, compensation: 3, onlyMove: 8 },
      },
      positional: {
        required: ['bestMove', 'sacrifice', 'lastingSacrifice', 'soundAfter', 'notAlreadyWinning', 'independence'],
        full: 0.8,
        weights: { bestMove: 18, sacrifice: 18, lastingSacrifice: 18, soundAfter: 15, notAlreadyWinning: 13, independence: 13, compensation: 5 },
      },
      quiet: {
        required: ['quietMove', 'bestMove', 'sacrifice', 'soundAfter', 'notAlreadyWinning'],
        full: 0.79,
        weights: { quietMove: 16, bestMove: 16, sacrifice: 18, soundAfter: 14, independence: 12, notAlreadyWinning: 6, onlyMove: 12, heavySacrifice: 6 },
      },
    },
  },
} as const;

/**
 * Tricky: a good move that is hard to answer. The move itself loses at most
 * `maxLoss` (Good or better, not already Brilliant or Great), and on the
 * position after it the opponent's best reply holds while the 2nd- and
 * 3rd-best replies each lose at least `replyGap` (plain Lichess curve, like
 * "completely winning": whether a reply loses is a fact about the position).
 * Only one good answer.
 */
export const TRICKY = {
  maxLoss: 0.05,
  /** Not when the game is already decided: the mover's winning chances before the move. */
  minWinBefore: 0.1,
  maxWinBefore: 0.9,
  /** The 2nd-best reply loses at least this much (the 3rd, sorted below it, then does too). */
  replyGap: 0.08,
  /** The opponent needs at least this many legal replies (3 lines to compare). */
  minReplies: 3,
  /**
   * Prefilter on the quick 2-line pass of the position after the move: only
   * when the 2nd reply already looks this much worse does the analyzer spend
   * a 3-line search on it. On 20 audit games this kept ~2 positions per game
   * and lost none of the Tricky moves.
   */
  prefilterGap: 0.05,
  /** The opponent "fell for it" when their actual reply loses at least this much. */
  fellLoss: 0.08,
} as const;

export const PIECE_VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
