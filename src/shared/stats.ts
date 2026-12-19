import { cleanOpeningName } from './game-meta';
import { isTimeTrouble } from './moments';
import { isMine } from './owner';
import { phaseOf } from './phases';
import type { Color, ColorSummary, GameEntry, Phase, SavedReview, TimeClass } from './types';

/* ------------------------------ Per-review summary ------------------------------ */

export function reviewSummary(review: SavedReview): Record<Color, ColorSummary> {
  const make = (color: Color): ColorSummary => {
    const s: ColorSummary = {
      accuracy: review.accuracy[color],
      inaccuracies: 0,
      mistakes: 0,
      misses: 0,
      tricky: 0,
      trickyFell: 0,
      blunders: 0,
      blundersByPhase: { opening: 0, middlegame: 0, endgame: 0 },
      timeTroubleBlunders: 0,
      blundersWithClock: 0,
    };
    for (const m of review.moves) {
      if (m.color !== color) continue;
      if (m.classification === 'inaccuracy') s.inaccuracies++;
      if (m.classification === 'mistake') s.mistakes++;
      if (m.classification === 'miss') s.misses = (s.misses ?? 0) + 1;
      if (m.classification === 'tricky') {
        s.tricky = (s.tricky ?? 0) + 1;
        if (m.tricky?.fell) s.trickyFell = (s.trickyFell ?? 0) + 1;
      }
      if (m.classification !== 'blunder') continue;
      s.blunders++;
      s.blundersByPhase[phaseOf(m.fenBefore, m.ply - 1)]++;
      if (m.clockBefore !== undefined) s.blundersWithClock++;
      if (isTimeTrouble(m)) s.timeTroubleBlunders++;
    }
    return s;
  };
  return { white: make('white'), black: make('black') };
}

/* ------------------------------ Filters ------------------------------ */

export interface StatsFilter {
  timeClass?: TimeClass | 'all';
  /** Only games ending at or after this time (ms). */
  since?: number;
}

/** The user's own games (never other players' reviewed games), matching the filter. */
export function userGames(games: GameEntry[], f: StatsFilter = {}): GameEntry[] {
  return games.filter(
    (g) =>
      isMine(g) &&
      g.result !== '*' &&
      (!f.timeClass || f.timeClass === 'all' || g.timeClass === f.timeClass) &&
      (f.since === undefined || g.endedAt >= f.since),
  );
}

export type Score = 'win' | 'draw' | 'loss';
export function scoreOf(g: GameEntry): Score {
  if (g.result === '1/2-1/2') return 'draw';
  return (g.result === '1-0') === (g.userColor === 'white') ? 'win' : 'loss';
}

/* ------------------------------ Results ------------------------------ */

export interface Wdl {
  games: number;
  win: number;
  draw: number;
  loss: number;
}

const emptyWdl = (): Wdl => ({ games: 0, win: 0, draw: 0, loss: 0 });

export function wdl(games: GameEntry[]): { overall: Wdl; white: Wdl; black: Wdl } {
  const out = { overall: emptyWdl(), white: emptyWdl(), black: emptyWdl() };
  for (const g of games) {
    const s = scoreOf(g);
    for (const bucket of [out.overall, out[g.userColor!]]) {
      bucket.games++;
      bucket[s]++;
    }
  }
  return out;
}

export const pct = (part: number, total: number) => (total ? (part / total) * 100 : 0);

/* ------------------------------ Rating ------------------------------ */

export function ratingSeries(games: GameEntry[]): Partial<Record<TimeClass, { t: number; rating: number }[]>> {
  const out: Partial<Record<TimeClass, { t: number; rating: number }[]>> = {};
  for (const g of [...games].sort((a, b) => a.endedAt - b.endedAt)) {
    const rating = g[g.userColor!].rating;
    if (!g.timeClass || !rating) continue;
    (out[g.timeClass] ??= []).push({ t: g.endedAt, rating });
  }
  return out;
}

/** One point per day: the rating after that day's last game (local time), like chess.com's graph. */
export function dailyRatings(points: { t: number; rating: number }[]): { t: number; rating: number }[] {
  const out: { t: number; rating: number }[] = [];
  let lastDay = '';
  for (const p of [...points].sort((a, b) => a.t - b.t)) {
    const d = new Date(p.t);
    const day = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
    if (day === lastDay) out[out.length - 1] = p;
    else out.push(p);
    lastDay = day;
  }
  return out;
}

/** Splits a time series wherever two neighbors are more than `maxGap` ms apart. */
export function splitAtGaps<T extends { t: number }>(points: T[], maxGap: number): T[][] {
  const out: T[][] = [];
  for (const p of [...points].sort((a, b) => a.t - b.t)) {
    const seg = out[out.length - 1];
    if (seg && p.t - seg[seg.length - 1].t <= maxGap) seg.push(p);
    else out.push([p]);
  }
  return out;
}

/* ------------------------------ Openings ------------------------------ */

export interface OpeningRow extends Wdl {
  name: string;
  /** Points per game, 0..1 (win 1, draw ½). */
  score: number;
  winPct: number;
  best?: boolean;
  worst?: boolean;
}

export function openingsTable(games: GameEntry[], minGames = 3): OpeningRow[] {
  const map = new Map<string, Wdl>();
  for (const g of games) {
    const name = cleanOpeningName(g.openingFamily ?? g.opening?.split(':')[0]);
    if (!name) continue;
    const row = map.get(name) ?? emptyWdl();
    row.games++;
    row[scoreOf(g)]++;
    map.set(name, row);
  }
  const rows: OpeningRow[] = [...map].map(([name, r]) => ({
    name,
    ...r,
    score: (r.win + r.draw / 2) / r.games,
    winPct: pct(r.win, r.games),
  }));
  rows.sort((a, b) => b.games - a.games || b.score - a.score || a.name.localeCompare(b.name));
  const eligible = rows.filter((r) => r.games >= minGames);
  if (eligible.length >= 2) {
    const best = eligible.reduce((a, b) => (b.score > a.score ? b : a));
    const worst = eligible.reduce((a, b) => (b.score < a.score ? b : a));
    if (best !== worst) {
      best.best = true;
      worst.worst = true;
    }
  }
  return rows;
}

/* ------------------------------ Analyzed games ------------------------------ */

export interface AnalyzedStats {
  games: number;
  accuracy: { t: number; value: number }[];
  avgAccuracy: number;
  blundersPerGame: number;
  mistakesPerGame: number;
  missesPerGame: number;
  /** Tricky moves per game, and how many the opponent fell for (games analyzed with 2.0+ only). */
  trickyPerGame: number;
  trickyFell: number;
  blundersByPhase: Record<Phase, number>;
  blunders: number;
  timeTrouble: { blunders: number; withClock: number; pct: number };
}

export function analyzedStats(games: GameEntry[]): AnalyzedStats {
  const done = games.filter((g) => g.analyzed && g.summary).sort((a, b) => a.endedAt - b.endedAt);
  const out: AnalyzedStats = {
    games: done.length,
    accuracy: [],
    avgAccuracy: 0,
    blundersPerGame: 0,
    mistakesPerGame: 0,
    missesPerGame: 0,
    trickyPerGame: 0,
    trickyFell: 0,
    blundersByPhase: { opening: 0, middlegame: 0, endgame: 0 },
    blunders: 0,
    timeTrouble: { blunders: 0, withClock: 0, pct: 0 },
  };
  let mistakes = 0;
  let misses = 0;
  let tricky = 0;
  let trickyGames = 0;
  for (const g of done) {
    const s = g.summary![g.userColor!];
    out.accuracy.push({ t: g.endedAt, value: s.accuracy });
    out.blunders += s.blunders;
    mistakes += s.mistakes;
    misses += s.misses ?? 0;
    if (s.tricky !== undefined) {
      trickyGames++;
      tricky += s.tricky;
      out.trickyFell += s.trickyFell ?? 0;
    }
    for (const p of ['opening', 'middlegame', 'endgame'] as Phase[]) out.blundersByPhase[p] += s.blundersByPhase[p];
    out.timeTrouble.blunders += s.timeTroubleBlunders;
    out.timeTrouble.withClock += s.blundersWithClock;
  }
  if (done.length) {
    out.avgAccuracy = out.accuracy.reduce((a, b) => a + b.value, 0) / done.length;
    out.blundersPerGame = out.blunders / done.length;
    out.mistakesPerGame = mistakes / done.length;
    out.missesPerGame = misses / done.length;
    out.trickyPerGame = trickyGames ? tricky / trickyGames : 0;
  }
  out.timeTrouble.pct = pct(out.timeTrouble.blunders, out.timeTrouble.withClock);
  return out;
}

/** Trailing average over the last `n` points, for smoothing noisy series. */
export function rollingAverage(points: { t: number; value: number }[], n = 10): { t: number; value: number }[] {
  return points.map((p, i) => {
    const slice = points.slice(Math.max(0, i - n + 1), i + 1);
    return { t: p.t, value: slice.reduce((a, b) => a + b.value, 0) / slice.length };
  });
}
