import { describe, expect, it } from 'vitest';
import { cleanOpeningName, entryFromRecord, openingFamily, openingNameFromUrl, timeClassOf } from '../src/shared/game-meta';
import { phaseOf } from '../src/shared/phases';
import { analyzedStats, dailyRatings, openingsTable, ratingSeries, rollingAverage, splitAtGaps, userGames, wdl } from '../src/shared/stats';
import { soundForSan } from '../src/pages/lib/sound';
import { game, summary } from './fixtures';

describe('game metadata', () => {
  it('reads opening names from chess.com ECOUrl', () => {
    expect(openingNameFromUrl('https://www.chess.com/openings/Sicilian-Defense-Old-Sicilian-3.Nc3')).toBe('Sicilian Defense Old Sicilian');
    expect(openingNameFromUrl('https://www.chess.com/openings/Queens-Pawn-Opening-Accelerated-London-System-2...Bf5')).toBe(
      "Queen's Pawn Opening Accelerated London System",
    );
    expect(openingNameFromUrl(undefined)).toBeUndefined();
    expect(openingNameFromUrl('https://www.chess.com/openings/Undefined')).toBeUndefined();
  });
  it('puts back apostrophes and hyphens that URL slugs drop', () => {
    expect(cleanOpeningName('Queens Pawn Opening')).toBe("Queen's Pawn Opening");
    expect(cleanOpeningName('Kings Pawn Opening')).toBe("King's Pawn Opening");
    expect(cleanOpeningName('Kings Indian Defense')).toBe("King's Indian Defense");
    expect(cleanOpeningName('Queens Gambit Declined')).toBe("Queen's Gambit Declined");
    expect(cleanOpeningName('Bishops Opening')).toBe("Bishop's Opening");
    expect(cleanOpeningName('Alekhines Defense')).toBe("Alekhine's Defense");
    expect(cleanOpeningName('Caro Kann Defense')).toBe('Caro-Kann Defense');
    expect(cleanOpeningName('Nimzowitsch Larsen Attack')).toBe('Nimzowitsch-Larsen Attack');
    expect(cleanOpeningName("King's Gambit")).toBe("King's Gambit");
    expect(cleanOpeningName('Three Knights Opening')).toBe('Three Knights Opening');
    expect(cleanOpeningName('Undefined')).toBeUndefined();
  });
  it('groups openings into families', () => {
    expect(openingFamily('Sicilian Defense Old Sicilian')).toBe('Sicilian Defense');
    expect(openingFamily('Queens Pawn Opening Accelerated London System')).toBe("Queen's Pawn Opening");
    expect(openingFamily('Italian Game Two Knights Defense')).toBe('Italian Game');
    expect(openingFamily('Ruy Lopez')).toBe('Ruy Lopez');
  });
  it('derives time classes like chess.com', () => {
    expect(timeClassOf('60')).toBe('bullet');
    expect(timeClassOf('120+1')).toBe('bullet');
    expect(timeClassOf('180+2')).toBe('blitz');
    expect(timeClassOf('600')).toBe('rapid');
    expect(timeClassOf('1/86400')).toBe('daily');
    expect(timeClassOf('600', 'blitz')).toBe('blitz');
  });
  it('builds an entry from a record', () => {
    const e = entryFromRecord({
      id: '1', pgn: '[ECO "C50"]\n[ECOUrl "https://www.chess.com/openings/Italian-Game-Two-Knights-Defense"]\n\n1. e4 e5 *',
      white: { name: 'a' }, black: { name: 'b' }, result: '*', endedAt: 0, source: 'api', timeControl: '300',
    });
    expect([e.eco, e.openingFamily, e.timeClass]).toEqual(['C50', 'Italian Game', 'blitz']);
  });
});

describe('game phases', () => {
  it('opening, middlegame, endgame', () => {
    const start = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
    expect(phaseOf(start, 4)).toBe('opening');
    expect(phaseOf(start, 30)).toBe('middlegame');
    expect(phaseOf('4k3/pp3r2/8/8/8/8/PP2R3/4K1N1 w - - 0 40', 80)).toBe('endgame');
  });
});

describe('stats on a known set', () => {
  // 10 games: 6 wins, 1 draw, 3 losses. White: 4W 1D 0L. Black: 2W 0D 3L.
  const set = [
    game({ score: 'win', openingFamily: 'Italian Game', white: { name: 'me', rating: 1500 } }),
    game({ score: 'win', openingFamily: 'Italian Game', white: { name: 'me', rating: 1510 } }),
    game({ score: 'win', openingFamily: 'Italian Game', white: { name: 'me', rating: 1520 } }),
    game({ score: 'draw', openingFamily: 'Italian Game' }),
    game({ score: 'win', openingFamily: 'London System', timeClass: 'rapid' }),
    game({ score: 'win', color: 'black', openingFamily: 'Sicilian Defense' }),
    game({ score: 'loss', color: 'black', openingFamily: 'Sicilian Defense' }),
    game({ score: 'loss', color: 'black', openingFamily: 'Sicilian Defense' }),
    game({ score: 'loss', color: 'black', openingFamily: 'Sicilian Defense' }),
    game({ score: 'win', color: 'black', openingFamily: 'French Defense', timeClass: 'bullet' }),
    { ...game({ score: 'win' }), userColor: undefined }, // unknown side: ignored
  ];

  it('counts wins, draws and losses overall and per color', () => {
    const r = wdl(userGames(set));
    expect(r.overall).toEqual({ games: 10, win: 6, draw: 1, loss: 3 });
    expect(r.white).toEqual({ games: 5, win: 4, draw: 1, loss: 0 });
    expect(r.black).toEqual({ games: 5, win: 2, draw: 0, loss: 3 });
  });

  it('filters by time class', () => {
    expect(userGames(set, { timeClass: 'blitz' })).toHaveLength(8);
    expect(userGames(set, { timeClass: 'rapid' })).toHaveLength(1);
  });

  it('builds the openings table with best and worst', () => {
    const rows = openingsTable(userGames(set));
    expect(rows.map((r) => [r.name, r.games])).toEqual([
      ['Italian Game', 4],
      ['Sicilian Defense', 4],
      ['French Defense', 1],
      ['London System', 1],
    ]);
    expect(rows[0].winPct).toBe(75);
    expect(rows[0].best).toBe(true);
    expect(rows[1].worst).toBe(true);
    expect(rows[1].winPct).toBe(25);
  });

  it('tracks the user rating per time class', () => {
    const s = ratingSeries(userGames(set));
    expect(s.blitz!.slice(0, 3).map((p) => p.rating)).toEqual([1500, 1510, 1520]);
    expect(s.rapid).toHaveLength(1);
  });

  it('keeps one rating per day, the last one', () => {
    const day = (d: number, h: number) => new Date(2026, 11, d, h).getTime();
    const pts = [
      { t: day(8, 10), rating: 316 },
      { t: day(8, 11), rating: 351 },
      { t: day(8, 12), rating: 385 },
      { t: day(9, 9), rating: 415 },
      { t: day(9, 20), rating: 361 },
    ];
    expect(dailyRatings(pts).map((p) => p.rating)).toEqual([385, 361]);
  });

  it('splits a series at gaps', () => {
    const d = 86400e3;
    const segs = splitAtGaps([{ t: 0 }, { t: d }, { t: 2 * d }, { t: 20 * d }, { t: 40 * d }, { t: 41 * d }], 7 * d);
    expect(segs.map((s) => s.length)).toEqual([3, 1, 2]);
    expect(splitAtGaps([], d)).toEqual([]);
  });

  it('summarizes analyzed games for the user only', () => {
    const analyzed = [
      { ...set[0], analyzed: true, summary: { white: summary({ accuracy: 90, blunders: 1, blundersByPhase: { opening: 0, middlegame: 1, endgame: 0 }, blundersWithClock: 1, timeTroubleBlunders: 1 }), black: summary({ blunders: 9 }) } },
      { ...set[6], analyzed: true, summary: { white: summary({ blunders: 9 }), black: summary({ accuracy: 70, blunders: 3, mistakes: 2, blundersByPhase: { opening: 1, middlegame: 0, endgame: 2 }, blundersWithClock: 3, timeTroubleBlunders: 0 }) } },
      set[1], // not analyzed
    ];
    const a = analyzedStats(userGames(analyzed));
    expect(a.games).toBe(2);
    expect(a.avgAccuracy).toBe(80);
    expect(a.blundersPerGame).toBe(2);
    expect(a.mistakesPerGame).toBe(1);
    expect(a.blundersByPhase).toEqual({ opening: 1, middlegame: 1, endgame: 2 });
    expect(a.timeTrouble).toEqual({ blunders: 1, withClock: 4, pct: 25 });
  });

  it('smooths with a rolling average', () => {
    expect(rollingAverage([{ t: 1, value: 10 }, { t: 2, value: 20 }, { t: 3, value: 30 }], 2).map((p) => p.value)).toEqual([10, 15, 25]);
  });
});

describe('board sounds', () => {
  it('picks the sound from the move', () => {
    expect(soundForSan('e4')).toBe('move');
    expect(soundForSan('exd5')).toBe('capture');
    expect(soundForSan('O-O')).toBe('castle');
    expect(soundForSan('O-O-O')).toBe('castle');
    expect(soundForSan('Qh7+')).toBe('check');
    expect(soundForSan('Qxf7#')).toBe('check');
    expect(soundForSan('e8=Q')).toBe('promote');
    expect(soundForSan('bxa8=N')).toBe('promote');
  });
});
