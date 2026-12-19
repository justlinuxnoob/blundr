import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join, resolve } from 'node:path';
import { Chess } from 'chess.js';
import { describe, it } from 'vitest';
import { GameAnalysis } from '../src/engine/analyzer';
import { BUDGETS } from '../src/engine/engine';
import { EnginePool } from '../src/engine/pool';
import { parseGame } from '../src/engine/review-builder';
import { expectedPoints } from '../src/shared/analysis';
import { counterThreat, materialPath } from '../src/shared/brilliant';
import { pgnHeaders } from '../src/shared/chesscom';
import * as current from '../src/shared/classify';
import { isBookPosition } from '../src/shared/openings';
import type { Classification, Color, GameRecord, PositionEval } from '../src/shared/types';
import { nodeEngine } from './node-engine';

/*
 * Red-flag audit of Brilliant, Great and Miss (opt-in, nothing here runs in `npm test`).
 *
 *   SCALE_DIR=.scale-data/audit SCALE_GAMES=300 SCALE_RATING=500-1200 node scripts/scale-fetch.mjs games
 *   AUDIT=1 npx vitest run tests/audit.test.ts --silent=false
 *
 * The engine runs once per game with the Normal budget and every position is
 * searched (book moves too), so the same evals can be classified by different
 * rule sets: the current rules, and optionally an older version's src/shared
 * folder (AUDIT_BASELINE=<folder>, e.g. extracted with `git archive`).
 *
 * AUDIT_CACHED=1 classifies only the games already searched, without the engine.
 *
 * Every Brilliant, Great and Miss is checked against red flags: patterns that
 * should never (or almost never) carry the label. The report lists the rate of
 * each flag per rule set and the flagged moves of the current rules.
 */

const DIR = process.env.SCALE_DIR ?? '.scale-data/audit';
const EVALS = join(DIR, 'evals');
const BASELINE = process.env.AUDIT_BASELINE;
const SPECIAL: Classification[] = ['brilliant', 'great', 'miss'];

interface Ply {
  san: string;
  uci: string;
  color: Color;
  fenBefore: string;
  fenAfter: string;
  to: string;
  captured: boolean;
}
interface GameEvals {
  id: string;
  ratings: { white?: number; black?: number };
  plies: Ply[];
  evals: PositionEval[];
}

/* ------------------------------ Engine pass (cached) ------------------------------ */

function records(): GameRecord[] {
  return readFileSync(join(DIR, 'games.pgn'), 'utf8')
    .split(/\n(?=\[Event )/)
    .filter((s) => s.trim())
    .map((pgn, i) => {
      const h = pgnHeaders(pgn);
      return {
        id: `g${i}`,
        pgn,
        white: { name: 'White', rating: Number(h.WhiteElo) },
        black: { name: 'Black', rating: Number(h.BlackElo) },
        result: '*',
        timeControl: h.TimeControl,
        endedAt: 0,
        source: 'api',
      } as GameRecord;
    });
}

async function engineEvals(): Promise<GameEvals[]> {
  mkdirSync(EVALS, { recursive: true });
  const recs = records();
  const out: GameEvals[] = new Array(recs.length);
  const todo = recs.filter((r) => !existsSync(join(EVALS, `${r.id}.json`)));
  // AUDIT_CACHED=1: only the games already searched (to tune rules while the engine pass runs).
  if (process.env.AUDIT_CACHED) {
    return recs.filter((r) => !todo.includes(r)).map((r) => JSON.parse(readFileSync(join(EVALS, `${r.id}.json`), 'utf8')));
  }
  if (todo.length) {
    const pool = new EnginePool(nodeEngine, Math.max(1, Math.min(8, availableParallelism() - 1)));
    await pool.init();
    let next = 0;
    let done = 0;
    await Promise.all(
      Array.from({ length: 3 }, async () => {
        while (next < todo.length) {
          const rec = todo[next++];
          const g = parseGame(rec)!;
          const plies: Ply[] = g.plies.map((p) => ({ san: p.san, uci: p.uci, color: p.color, fenBefore: p.fenBefore, fenAfter: p.fenAfter, to: p.to, captured: p.captured }));
          const ratings = { white: rec.white.rating, black: rec.black.rating };
          // No book: every position gets searched, so any book definition can be applied afterwards.
          const a = new GameAnalysis(g.fens, plies.map((p) => ({ ...p, book: false })), ratings, pool, BUDGETS.normal);
          await a.run();
          const ge: GameEvals = { id: rec.id, ratings, plies, evals: a.evals as PositionEval[] };
          writeFileSync(join(EVALS, `${rec.id}.json`), JSON.stringify(ge));
          if (++done % 10 === 0) process.stdout.write(`  engine ${done}/${todo.length}\n`);
        }
      }),
    );
    pool.terminate();
  }
  recs.forEach((r, i) => (out[i] = JSON.parse(readFileSync(join(EVALS, `${r.id}.json`), 'utf8'))));
  return out;
}

/* ------------------------------ Rule sets ------------------------------ */

interface Rules {
  name: string;
  classifyMove: typeof current.classifyMove;
  moveFacts: typeof current.moveFacts;
  /** Which plies are Book. */
  book: (g: GameEvals) => boolean[];
}

const currentRules: Rules = {
  name: 'current',
  classifyMove: current.classifyMove,
  moveFacts: current.moveFacts,
  book: (g) => g.plies.map((p) => isBookPosition(p.fenAfter)),
};

async function baselineRules(dir: string): Promise<Rules> {
  const root = resolve(dir);
  const cls = await import(join(root, 'classify.ts'));
  const op = await import(join(root, 'openings.ts'));
  return {
    name: 'baseline',
    classifyMove: cls.classifyMove,
    moveFacts: cls.moveFacts,
    // 1.8+: any position in the Lichess book. 1.7.0: only the leading run of moves in its small built-in book.
    book: (g) => {
      if (op.isBookPosition) return g.plies.map((p) => op.isBookPosition(p.fenAfter));
      let inBook = true;
      return g.plies.map((p) => (inBook = inBook && !!op.lookupBook(p.fenAfter)));
    },
  };
}

/** Classifies a game the way the analyzer does once every position is final. */
function classifyGame(rules: Rules, g: GameEvals): Classification[] {
  const book = rules.book(g);
  let leading = 0;
  while (leading < book.length && book[leading]) leading++;
  return g.plies.map((p, k) => {
    if (book[k]) return 'book';
    const prev = g.plies[k - 1];
    return rules.classifyMove({
      fenBefore: p.fenBefore,
      uci: p.uci,
      mover: p.color,
      pre: g.evals[k],
      post: g.evals[k + 1],
      prev: k > leading ? g.evals[k - 1] : undefined,
      isBook: false,
      rating: g.ratings[p.color],
      lastMove: prev ? { to: prev.to, captured: prev.captured } : undefined,
      lastTurn: k >= 2 && k - 2 >= leading ? { best: g.evals[k - 2].best, played: g.plies[k - 2].uci } : undefined,
      // The analyzer only awards Brilliant/Great once the 2nd-best line is known.
      provisional: !g.evals[k].second,
      facts: rules.moveFacts(p.fenBefore, p.uci),
    }).classification;
  });
}

/* ------------------------------ Red flags ------------------------------ */

const plainWin = (e: Pick<PositionEval, "win" | "cp" | "mate">, c: Color) => expectedPoints(e, c);

type Flag = 'book' | 'early' | 'pawnOnly' | 'recapture' | 'inCheck' | 'regained' | 'counterThreat' | 'notNeeded' | 'notTopLine' | 'alreadyWinning' | 'missRun';

const FLAG_LABEL: Record<Flag, string> = {
  book: 'Opening book position',
  early: 'Brilliant in moves 1-10 without a lasting piece sacrifice',
  pawnOnly: 'Pawn-only sacrifice (Brilliant)',
  recapture: 'Recapture',
  inCheck: 'Answers a check',
  regained: 'Material back within 4 moves, no mate, < a piece more (Brilliant)',
  counterThreat: 'Offer declined: the move threatens more than it gives (Brilliant)',
  notNeeded: 'Not needed: 2nd-best as good, no mate (Brilliant)',
  notTopLine: "Not one of the engine's top 2 moves (Brilliant)",
  alreadyWinning: 'Already winning',
  missRun: '4+ Misses in a row by one player',
};

function flagsFor(g: GameEvals, labels: Classification[], k: number): Flag[] {
  const p = g.plies[k];
  const label = labels[k];
  const pre = g.evals[k];
  const post = g.evals[k + 1];
  const flags: Flag[] = [];
  if (isBookPosition(p.fenAfter)) flags.push('book');
  const chess = new Chess(p.fenBefore);
  const inCheck = chess.inCheck();
  const prev = g.plies[k - 1];
  const moveNo = Number(p.fenBefore.split(' ')[5]);
  if (label === 'brilliant' || label === 'great') {
    if (prev?.captured && p.captured && prev.to === p.to) flags.push('recapture');
    if (inCheck) flags.push('inCheck');
    // Still completely winning without this move (2nd-best line, plain curve).
    const without = Math.min(plainWin(pre, p.color), pre.second ? plainWin({ ...pre.second }, p.color) : 1);
    const mates = post.mate !== undefined && (p.color === 'white' ? post.mate > 0 : post.mate < 0);
    if (without >= 0.9 && !(label === 'brilliant' && mates && !(pre.second?.mate !== undefined))) flags.push('alreadyWinning');
  }
  if (label === 'brilliant') {
    const info = current.sacrificeInfo(p.fenBefore, p.uci);
    const path = materialPath(p.fenBefore, p.uci, post.pv, p.color, 4);
    const pieceSac = (info.target ?? 0) >= 3 && info.size >= 2;
    if (!pieceSac) flags.push('pawnOnly');
    const mates = path.mate || (post.mate !== undefined && (p.color === 'white' ? post.mate > 0 : post.mate < 0));
    const wonBack = path.dropped && path.regained && !mates;
    // Won back with less than a piece more (a deflection that wins the queen is fine).
    if (wonBack && path.net < 3) flags.push('regained');
    if (counterThreat(p.fenBefore, p.uci, post, p.color)) flags.push('counterThreat');
    // The engine's choice: ranked first, or no worse than its best line after the move (≤ 1 win%).
    const rating = g.ratings[p.color];
    const before = expectedPoints(pre, p.color, rating) * 100;
    const after = expectedPoints(post, p.color, rating) * 100;
    const choice = pre.best === p.uci || before - after <= 1;
    if (!choice && pre.second?.move !== p.uci) flags.push('notTopLine');
    // The engine's choice, but another move is about as good (and no mate): the sacrifice wasn't needed.
    const gap = pre.best === p.uci ? (pre.second ? before - expectedPoints(pre.second, p.color, rating) * 100 : undefined) : after - before;
    if (choice && !mates && gap !== undefined && gap < 3) flags.push('notNeeded');
    if (moveNo <= 10 && !(pieceSac && !wonBack)) flags.push('early');
  }
  if (label === 'miss') {
    const before = g.evals[k - 1];
    if (before && plainWin(before, p.color) >= 0.9) flags.push('alreadyWinning');
    // Runs of Misses by the same player (every other ply).
    let run = 1;
    for (let j = k - 2; j >= 0 && labels[j] === 'miss'; j -= 2) run++;
    for (let j = k + 2; j < labels.length && labels[j] === 'miss'; j += 2) run++;
    if (run >= 4) flags.push('missRun');
  }
  return flags;
}

/* ------------------------------ Report ------------------------------ */

interface Tally {
  name: string;
  games: number;
  counts: Record<string, number>;
  flagged: Record<string, Record<Flag, number>>;
  anyFlag: Record<string, number>;
  examples: string[];
}

function audit(rules: Rules, games: GameEvals[]): Tally {
  const t: Tally = { name: rules.name, games: games.length, counts: {}, flagged: {}, anyFlag: {}, examples: [] };
  for (const g of games) {
    const labels = classifyGame(rules, g);
    labels.forEach((label, k) => {
      if (!SPECIAL.includes(label)) return;
      t.counts[label] = (t.counts[label] ?? 0) + 1;
      const flags = flagsFor(g, labels, k);
      const f = (t.flagged[label] ??= {} as Record<Flag, number>);
      for (const fl of flags) f[fl] = (f[fl] ?? 0) + 1;
      if (flags.length || label === 'brilliant') {
        if (flags.length) t.anyFlag[label] = (t.anyFlag[label] ?? 0) + 1;
        const p = g.plies[k];
        const no = `${p.fenBefore.split(' ')[5]}${p.color === 'white' ? '.' : '...'}${p.san}`;
        const pre = g.evals[k];
        t.examples.push(
          `  ${label.padEnd(9)} ${g.id} ${no} (${g.ratings[p.color]})  [${flags.join(', ')}]\n      ${p.fenBefore}  ${p.uci}  pre ${pre.cp ?? `#${pre.mate}`} 2nd ${pre.second?.move ?? '-'} ${pre.second?.cp ?? (pre.second?.mate !== undefined ? `#${pre.second.mate}` : '')} post ${g.evals[k + 1].cp ?? `#${g.evals[k + 1].mate}`}  pv ${g.evals[k + 1].pv.slice(0, 8).join(' ')}`,
        );
      }
    });
  }
  return t;
}

function table(tallies: Tally[]): string {
  const out: string[] = [];
  const n = tallies[0].games;
  const head = (s: string) => s.padEnd(58);
  out.push(head(`${n} games`) + tallies.map((t) => t.name.padStart(16)).join(''));
  for (const label of SPECIAL) {
    out.push(head(`${label}: labels (per game)`) + tallies.map((t) => `${t.counts[label] ?? 0} (${((t.counts[label] ?? 0) / n).toFixed(2)})`.padStart(16)).join(''));
    out.push(head(`${label}: with any red flag`) + tallies.map((t) => `${t.anyFlag[label] ?? 0}`.padStart(16)).join(''));
    for (const fl of Object.keys(FLAG_LABEL) as Flag[]) {
      if (!tallies.some((t) => t.flagged[label]?.[fl])) continue;
      out.push(head(`  ${FLAG_LABEL[fl]}`) + tallies.map((t) => `${t.flagged[label]?.[fl] ?? 0}`.padStart(16)).join(''));
    }
  }
  return out.join('\n');
}

describe.runIf(process.env.AUDIT)('red-flag audit', () => {
  it(
    'classifies and flags',
    async () => {
      const games = await engineEvals();
      const sets = [...(BASELINE ? [await baselineRules(BASELINE)] : []), currentRules];
      const tallies = sets.map((r) => audit(r, games));
      const report = `${table(tallies)}\n\nEvery Brilliant, and every flagged label, with the current rules (${tallies.at(-1)!.examples.length}):\n${tallies.at(-1)!.examples.join('\n')}\n`;
      const tag = process.env.AUDIT_TAG ?? 'report';
      writeFileSync(join(DIR, `${tag}.txt`), report);
      writeFileSync(join(DIR, `${tag}.json`), JSON.stringify(tallies.map(({ examples, ...t }) => t), null, 1));
      process.stdout.write(report.split('\n').slice(0, 80).join('\n') + '\n');
    },
    6 * 3_600_000,
  );
});
