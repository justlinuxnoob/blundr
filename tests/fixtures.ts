import type { ColorSummary, GameEntry } from '../src/shared/types';

/* Synthetic games and archives. No real player data. */

let n = 0;
export function game(p: Partial<GameEntry> & { score: 'win' | 'draw' | 'loss'; color?: 'white' | 'black' }): GameEntry {
  const color = p.color ?? 'white';
  const result = p.score === 'draw' ? '1/2-1/2' : (p.score === 'win') === (color === 'white') ? '1-0' : '0-1';
  n++;
  return {
    id: String(1000 + n),
    pgn: '1. e4 e5 *',
    white: { name: color === 'white' ? 'me' : `opp${n}`, rating: color === 'white' ? p.white?.rating ?? 1500 : 1500 },
    black: { name: color === 'black' ? 'me' : `opp${n}`, rating: color === 'black' ? p.black?.rating ?? 1500 : 1500 },
    userColor: color,
    result,
    endedAt: Date.UTC(2026, 0, n),
    source: 'api',
    timeClass: 'blitz',
    ...p,
  } as GameEntry;
}

export function summary(s: Partial<ColorSummary>): ColorSummary {
  return {
    accuracy: 80,
    inaccuracies: 0,
    mistakes: 0,
    blunders: 0,
    blundersByPhase: { opening: 0, middlegame: 0, endgame: 0 },
    timeTroubleBlunders: 0,
    blundersWithClock: 0,
    ...s,
  };
}

const PGN = (w: string, b: string, res: string, eco: string) =>
  `[White "${w}"]\n[Black "${b}"]\n[Result "${res}"]\n[ECO "B01"]\n[ECOUrl "https://www.chess.com/openings/${eco}"]\n[TimeControl "180"]\n\n1. e4 d5 ${res}`;

export function apiGame(id: number, endSec: number, opts: { rules?: string; white?: string; black?: string; res?: string } = {}) {
  const res = opts.res ?? '1-0';
  const white = opts.white ?? 'TestUser';
  const black = opts.black ?? 'Rival';
  return {
    url: `https://www.chess.com/game/live/${100000 + id}`,
    pgn: PGN(white, black, res, 'Scandinavian-Defense-Mieses-Kotrocz-Variation-2...Qxd5'),
    time_control: '180',
    time_class: 'blitz',
    end_time: endSec,
    rules: opts.rules ?? 'chess',
    white: { username: white, rating: 1510 },
    black: { username: black, rating: 1490 },
  };
}
