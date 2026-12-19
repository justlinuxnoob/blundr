import { expectedPoints } from '../shared/analysis';
import { brilliantCandidate } from '../shared/brilliant';
import { classifyMove, moveFacts, type ClassifyResult, type MoveFacts } from '../shared/classify';
import { CLASSIFY } from '../shared/classify-config';
import { terminalEval, toPositionEval, toReplyLines } from '../shared/evaluate';
import { trickyCandidate } from '../shared/tricky';
import type { Color, PositionEval, ReplyLine } from '../shared/types';
import type { AnalyzeOptions, Budget } from './engine';
import type { EnginePool } from './pool';

/*
 * Progressive game analysis on an engine pool.
 *
 *  1. Book: leading opening-book moves are not searched at all.
 *  2. Quick pass: every other position, 2 lines, tiny node budget. Enough for
 *     the eval graph, accuracy and mistakes within seconds, and a rough idea of
 *     the gap to the 2nd-best move.
 *  3. Full pass: the real node budget, 1 line, except positions where the move
 *     played could be Great or Brilliant: those get 2 lines.
 *  4. Checks (after the full pass): a move that looks like a Mistake/Blunder gets the position after
 *     it re-searched with a bigger budget (a shallow search that misses the
 *     refutation makes a good move look bad). A move that turns out to be a
 *     Great/Brilliant candidate after the full pass gets a 2-line search.
 *  5. Tricky: a Good-or-better move whose quick 2-line pass already shows the
 *     opponent's 2nd reply clearly worse gets a 3-line search of the position
 *     after it (about 2 positions per game).
 *
 * Every search starts with a cleared hash, and each phase starts only when the
 * previous one is finished, so results don't depend on how many workers ran. Brilliant/Great are only awarded once the
 * 2nd-best line is known.
 */

export interface AnalyzerPly {
  uci: string;
  color: Color;
  fenBefore: string;
  fenAfter: string;
  to: string;
  book: boolean;
  captured: boolean;
}

export type Quality = 'none' | 'book' | 'quick' | 'full' | 'verified' | 'terminal';
const RANK: Record<Quality, number> = { none: 0, book: 1, quick: 2, full: 3, verified: 4, terminal: 5 };

export interface MoveResult extends ClassifyResult {
  provisional: boolean;
}

export interface AnalysisStats {
  quickMs: number;
  totalMs: number;
  /** Time spent on the Tricky pass. */
  trickyMs: number;
  searches: { quick: number; full: number; multipv: number; recheck: number; verify: number; tricky: number };
  bookPlies: number;
}


export class GameAnalysis {
  readonly evals: (PositionEval | undefined)[];
  readonly quality: Quality[];
  readonly results: (MoveResult | undefined)[];
  quickDone = false;
  done = false;
  readonly stats: AnalysisStats = {
    quickMs: 0,
    totalMs: 0,
    trickyMs: 0,
    searches: { quick: 0, full: 0, multipv: 0, recheck: 0, verify: 0, tricky: 0 },
    bookPlies: 0,
  };
  private quickEvals: (PositionEval | undefined)[];
  private cancelled = false;
  private bookPlies: number;
  private verified = new Set<number>();
  private facts = new Map<number, MoveFacts>();
  /** The side to move's best three moves at a position, from the Tricky pass. */
  private replies = new Map<number, ReplyLine[]>();

  constructor(
    private fens: string[],
    private plies: AnalyzerPly[],
    private ratings: { white?: number; black?: number },
    private pool: EnginePool,
    private budget: Budget,
    private onChange: () => void = () => {},
  ) {
    this.evals = new Array(fens.length).fill(undefined);
    this.quickEvals = new Array(fens.length).fill(undefined);
    this.quality = new Array(fens.length).fill('none');
    this.results = new Array(plies.length).fill(undefined);
    let b = 0;
    while (b < plies.length && plies[b].book) b++;
    this.bookPlies = b;
    this.stats.bookPlies = b;
  }

  cancel() {
    this.cancelled = true;
  }

  private search(i: number, opts: AnalyzeOptions | (() => AnalyzeOptions)) {
    return this.pool.run(this.fens[i], typeof opts === 'function' ? () => ({ ...opts(), fresh: true }) : { ...opts, fresh: true });
  }

  async run(): Promise<void> {
    const t0 = performance.now();
    const n = this.fens.length;
    const b = this.bookPlies;

    for (let i = 0; i < n; i++) {
      const t = terminalEval(this.fens[i]);
      if (t) this.setEval(i, t, 'terminal');
    }
    for (let k = 0; k < b; k++) {
      this.results[k] = { classification: 'book', loss: 0, winBefore: 0.5, winAfter: 0.5, provisional: false };
    }

    // Positions before the last book move are never searched.
    const todo = Array.from({ length: n }, (_, i) => i).filter((i) => i >= b && this.quality[i] !== 'terminal');

    // Quick pass.
    await Promise.all(
      todo.map((i) =>
        this.search(i, { nodes: this.budget.quick, multipv: 2 }).then((r) => {
          this.stats.searches.quick++;
          const ev = toPositionEval(this.fens[i], r);
          this.quickEvals[i] = ev;
          this.setEval(i, ev, 'quick');
        }),
      ),
    );
    if (this.cancelled) return;
    this.quickDone = true;
    this.stats.quickMs = performance.now() - t0;
    this.onChange();

    // Full pass: 2 lines where the quick pass says the move may be special.
    await Promise.all(
      todo.map((i) => {
        const two = i < this.plies.length && this.mightBeSpecial(i, true);
        return this.search(i, two ? { nodes: this.budget.multipv, multipv: 2 } : { nodes: this.budget.full, multipv: 1 }).then((r) => {
          if (two) this.stats.searches.multipv++;
          else this.stats.searches.full++;
          this.setEval(i, toPositionEval(this.fens[i], r), 'full');
        });
      }),
    );
    if (this.cancelled) return;

    // Checks, in rounds decided from the state at the start of each round.
    for (let round = 0; round < 3 && !this.cancelled; round++) {
      const jobs = new Map<number, { verify: boolean; multipv: 1 | 2 }>();
      for (let k = b; k < this.plies.length; k++) {
        const i = k + 1;
        const r = this.results[k];
        if (r && r.loss > CLASSIFY.inaccuracyMax && this.quality[i] === 'full' && !this.verified.has(i)) {
          jobs.set(i, { verify: true, multipv: this.evals[i]?.second ? 2 : 1 });
        }
      }
      for (let k = b; k < this.plies.length; k++) {
        if (this.evals[k]?.second || this.quality[k] === 'terminal' || !this.mightBeSpecial(k, false)) continue;
        const j = jobs.get(k);
        jobs.set(k, { verify: j?.verify ?? false, multipv: 2 });
      }
      if (!jobs.size) break;
      await Promise.all(
        [...jobs].map(([i, job]) => {
          if (job.verify) this.verified.add(i);
          const nodes = job.verify ? this.budget.verify : this.budget.multipv;
          return this.search(i, { nodes, multipv: job.multipv }).then((r) => {
            if (job.verify) this.stats.searches.verify++;
            else this.stats.searches.recheck++;
            this.setEval(i, toPositionEval(this.fens[i], r), job.verify || this.quality[i] === 'verified' ? 'verified' : 'full');
          });
        }),
      );
    }
    if (this.cancelled) return;

    // Tricky: 3 lines for the opponent, only where the quick pass hints at a single good reply.
    const t1 = performance.now();
    for (let k = b; k < this.plies.length; k++) this.classify(k);
    const tricky = [];
    for (let k = b; k < this.plies.length; k++) {
      const r = this.results[k];
      const i = k + 1;
      if (!r || r.provisional || this.quality[i] === 'terminal') continue;
      if (trickyCandidate(r.classification, r.loss, r.winBefore, this.plies[k].color, this.quickEvals[i])) tricky.push(i);
    }
    await Promise.all(
      tricky.map((i) =>
        this.search(i, { nodes: this.budget.tricky, multipv: 3 }).then((r) => {
          this.stats.searches.tricky++;
          this.replies.set(i, toReplyLines(this.fens[i], r));
        }),
      ),
    );
    this.stats.trickyMs = performance.now() - t1;
    if (this.cancelled) return;
    for (let k = 0; k < this.plies.length; k++) this.classify(k);
    this.done = true;
    this.stats.totalMs = performance.now() - t0;
    this.onChange();
  }

  private setEval(i: number, ev: PositionEval, q: Quality) {
    if (this.cancelled) return;
    if (RANK[q] < RANK[this.quality[i]]) return;
    this.evals[i] = ev;
    this.quality[i] = q;
    if (i === this.bookPlies && this.bookPlies > 0) {
      // Book positions borrow the eval of the first position after the book.
      for (let j = 0; j < this.bookPlies; j++) {
        this.evals[j] = { win: ev.win, cp: ev.cp, mate: ev.mate, pv: [], depth: 0 };
        this.quality[j] = 'book';
      }
    }
    if (i > 0) this.classify(i - 1);
    if (i < this.plies.length) this.classify(i);
    // The next two moves look back at this position to spot a Miss.
    if (i + 1 < this.plies.length) this.classify(i + 1);
    if (i + 2 < this.plies.length) this.classify(i + 2);
    this.onChange();
  }

  private settled(i: number) {
    return RANK[this.quality[i]] >= RANK.full;
  }

  private factsFor(k: number): MoveFacts {
    let f = this.facts.get(k);
    if (!f) this.facts.set(k, (f = moveFacts(this.plies[k].fenBefore, this.plies[k].uci)));
    return f;
  }

  /**
   * Could the move from position k be Great or Brilliant? `early` uses quick
   * evals with wider thresholds since they're noisy. Brilliant needs a real
   * sacrifice (a static check), Great needs the move to be best with a clear
   * gap to the 2nd-best move (estimated from the quick 2-line pass).
   */
  private mightBeSpecial(k: number, early: boolean): boolean {
    const p = this.plies[k];
    if (!p || k < this.bookPlies) return false;
    const facts = this.factsFor(k);
    if (facts.legalMoves < 2) return false;
    const pre = early ? this.quickEvals[k] : this.evals[k];
    const post = early ? this.quickEvals[k + 1] ?? this.evals[k + 1] : this.evals[k + 1];
    if (!pre || !post) return early;
    const rating = this.ratings[p.color];
    const winBefore = expectedPoints(pre, p.color, rating);
    const winAfter = expectedPoints(post, p.color, rating);
    const loss = Math.max(0, winBefore - winAfter);
    const G = CLASSIFY.great;

    // Quick evals are noisy: allow 5 more win% points of loss for a sacrifice.
    if (brilliantCandidate(facts, loss * 100, rating, early ? 5 : 0)) return true;

    const isBest = pre.best === p.uci || (early && loss <= CLASSIFY.excellentMax);
    if (!isBest || winBefore < G.minWinBefore - (early ? 0.05 : 0)) return false;
    if (G.excludeCheckmates && facts.givesMate) return false;
    if (G.excludeFreeCaptures && facts.freeCapture) return false;
    const prev = this.plies[k - 1];
    if (G.excludeRecaptures && prev?.captured && prev.to === p.uci.slice(2, 4)) return false;
    if (G.excludeCheckReplies && facts.inCheck) return false;
    // Gap to the 2nd-best move, from the quick 2-line pass.
    const q = this.quickEvals[k];
    if (q?.second) {
      const gap = expectedPoints(q, p.color, rating) - expectedPoints(q.second, p.color, rating);
      if (gap < G.turningPointGap / 2) return false;
    }
    return true;
  }

  /** Final once both positions are fully searched (and a 2nd line exists when it matters). */
  private classify(k: number) {
    const pre = this.evals[k];
    const post = this.evals[k + 1];
    const p = this.plies[k];
    if (!pre || !post || k < this.bookPlies) return;
    const settled = this.settled(k) && this.settled(k + 1);
    // While the quick pass runs, skip the costlier checks: nothing special is awarded yet.
    const provisional = !settled || (!pre.second && this.mightBeSpecial(k, false));
    const prev = this.plies[k - 1];
    const r = classifyMove({
      fenBefore: p.fenBefore,
      uci: p.uci,
      mover: p.color,
      pre,
      post,
      prev: k > this.bookPlies ? this.evals[k - 1] : undefined,
      isBook: p.book,
      rating: this.ratings[p.color],
      lastMove: prev ? { to: prev.to, captured: prev.captured } : undefined,
      lastTurn: k >= 2 && k - 2 >= this.bookPlies ? { best: this.evals[k - 2]?.best, played: this.plies[k - 2].uci } : undefined,
      provisional,
      facts: this.factsFor(k),
      replies: this.replies.get(k + 1),
      next: this.plies[k + 1] && this.evals[k + 2] ? { uci: this.plies[k + 1].uci, post: this.evals[k + 2]! } : undefined,
    });
    this.results[k] = { ...r, provisional };
  }
}
