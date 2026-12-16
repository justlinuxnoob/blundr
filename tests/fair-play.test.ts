import { describe, expect, it } from 'vitest';
import { clearTab, decide, lockingTabs, ownership, popupMode, reportTab, PLAYING_TTL, type PageFacts } from '../src/shared/fair-play';
import { isMine, migrateOwners, migrationUsername, withOwner } from '../src/shared/owner';
import { analyzedStats, openingsTable, ratingSeries, userGames, wdl } from '../src/shared/stats';
import type { GameEntry } from '../src/shared/types';
import { game, summary } from './fixtures';

/* Synthetic names only. "me" is the user; "alice" and "bob" are other players. */

const facts = (f: Partial<PageFacts>): PageFacts => ({
  gamePage: true,
  board: true,
  finished: false,
  controls: false,
  analysis: false,
  live: false,
  moves: 12,
  owner: 'unsure',
  ...f,
});

const T0 = 1_000_000;

describe('ownership of the game on screen', () => {
  it('is own when the logged-in user is one of the players (any case)', () => {
    expect(ownership({ players: ['alice', 'Me'], user: 'me', loggedOut: false })).toBe('own');
  });
  it("is other when the logged-in user isn't a player", () => {
    expect(ownership({ players: ['alice', 'bob'], user: 'me', loggedOut: false })).toBe('other');
  });
  it('is other for a logged-out visitor when neither player is a guest', () => {
    expect(ownership({ players: ['alice', 'bob'], loggedOut: true })).toBe('other');
    expect(ownership({ players: ['Guest123456', 'bob'], loggedOut: true })).toBe('unsure');
  });
  it("is unsure when the page hasn't loaded the players or doesn't show who is logged in", () => {
    expect(ownership({ players: ['Opponent', 'Player'], user: 'me', loggedOut: false })).toBe('unsure');
    expect(ownership({ players: ['alice'], user: 'me', loggedOut: false })).toBe('unsure');
    expect(ownership({ players: ['alice', 'bob'], loggedOut: false })).toBe('unsure');
  });
});

describe('own live game: locked', () => {
  it('resign / draw / abort buttons mean the user is playing, whoever the page says is logged in', () => {
    expect(decide(facts({ controls: true, owner: 'own' }))).toBe('playing');
    expect(decide(facts({ controls: true, owner: 'other' }))).toBe('playing');
    expect(decide(facts({ controls: true, moves: 0 }))).toBe('playing');
  });
  it('a running game of the user counts as playing even if the buttons are not found', () => {
    expect(decide(facts({ live: true, owner: 'own' }))).toBe('playing');
  });
  it("a running game we can't place counts as the user's (conservative)", () => {
    expect(decide(facts({ live: true, owner: 'unsure' }))).toBe('playing');
  });
  it('sets the lock, and every tab\'s popup shows "Finish your game first"', () => {
    const map = reportTab({}, 7, true, T0)!;
    expect(lockingTabs(map, T0 + 1000)).toEqual([7]);
    expect(popupMode('finished', { busy: true, hasGame: true })).toBe('locked');
    expect(popupMode('playing', { busy: false, hasGame: false })).toBe('locked');
  });
});

describe("spectating someone else's live game: not locked, that game not reviewable", () => {
  const spectating = facts({ live: true, owner: 'other' });

  it('is spectating, not playing', () => {
    expect(decide(spectating)).toBe('spectating');
  });
  it('reports no lock, so the rest of Blundr stays open', () => {
    expect(reportTab({}, 3, decide(spectating) === 'playing', T0)).toBeNull();
    expect(popupMode('finished', { busy: false, hasGame: true })).toBe('review'); // another tab's finished game
  });
  it("doesn't offer a review of the live game; with a game id the popup asks the archive first", () => {
    expect(popupMode('spectating', { busy: false, hasGame: false })).toBe('not-over');
    expect(popupMode('spectating', { busy: false, hasGame: false, gameId: '123456' })).toBe('check-archive');
    expect(popupMode('unknown', { busy: false, hasGame: false })).toBe('not-over');
  });
  it('a lobby or empty board is no game at all', () => {
    expect(decide(facts({ moves: 0 }))).toBe('none');
    expect(decide(facts({ gamePage: false }))).toBe('none');
  });
});

describe("finished game of others: reviewable, goes to Other games", () => {
  it('a result on the page or an analysis page means finished', () => {
    expect(decide(facts({ finished: true, owner: 'other' }))).toBe('finished');
    expect(decide(facts({ analysis: true, owner: 'other' }))).toBe('finished');
    expect(decide(facts({ analysis: true, owner: 'unsure', live: true }))).toBe('finished');
    expect(popupMode('finished', { busy: false, hasGame: true })).toBe('review');
    expect(popupMode('finished', { busy: false, hasGame: false, gameId: '123456' })).toBe('check-archive');
  });
  it("is saved as someone else's game: no You, not in My games or Stats", () => {
    const rec = withOwner({ ...game({ score: 'win' }), white: { name: 'alice' }, black: { name: 'bob' }, account: undefined, userColor: undefined }, 'me');
    expect(rec.owner).toBe('other');
    expect(rec.userColor).toBeUndefined();
    expect(isMine(rec)).toBe(false);
    expect(userGames([rec])).toHaveLength(0);
  });
  it('a stale "you" from an old capture is dropped when the user is not a player', () => {
    const rec = withOwner({ ...game({ score: 'win' }), white: { name: 'alice' }, black: { name: 'bob' }, account: 'alice', userColor: 'white' }, 'me');
    expect([rec.owner, rec.userColor, rec.account]).toEqual(['other', undefined, undefined]);
  });
  it("the user's own game is mine, with their side", () => {
    const rec = withOwner({ ...game({ score: 'win', color: 'black' }), userColor: undefined, account: undefined }, 'ME');
    expect([rec.owner, rec.userColor]).toEqual(['mine', 'black']);
  });
});

describe('stale locks', () => {
  it('a closed tab clears its lock', () => {
    const map = reportTab(reportTab({}, 7, true, T0)!, 9, true, T0)!;
    const after = clearTab(map, 7)!;
    expect(lockingTabs(after, T0 + 1000)).toEqual([9]);
    expect(clearTab(after, 7)).toBeNull();
  });
  it('the game ending (a "not playing" report) clears it', () => {
    const map = reportTab({}, 7, true, T0)!;
    expect(lockingTabs(reportTab(map, 7, false, T0 + 500)!, T0 + 1000)).toEqual([]);
  });
  it('a tab that stopped sending heartbeats, or no longer exists, no longer locks', () => {
    const map = reportTab({}, 7, true, T0)!;
    expect(lockingTabs(map, T0 + PLAYING_TTL + 1)).toEqual([]);
    expect(lockingTabs(map, T0 + 1000, () => false)).toEqual([]);
  });
});

describe('stats ignore other games', () => {
  const mine = [
    game({ score: 'win', white: { name: 'me', rating: 1500 }, openingFamily: 'Italian Game', analyzed: true, summary: { white: summary({ accuracy: 90 }), black: summary({}) } }),
    game({ score: 'loss', color: 'black', openingFamily: 'Italian Game' }),
  ];
  const other: GameEntry = {
    ...game({ score: 'win', openingFamily: 'Sicilian Defense', analyzed: true, summary: { white: summary({ accuracy: 40, blunders: 9 }), black: summary({}) } }),
    white: { name: 'alice', rating: 2800 },
    black: { name: 'bob', rating: 2700 },
    owner: 'other',
  };

  it('results, rating, openings and accuracy use only my games', () => {
    const list = userGames([...mine, other]);
    expect(list).toHaveLength(2);
    expect(wdl(list).overall).toEqual({ games: 2, win: 1, draw: 0, loss: 1 });
    expect(ratingSeries(list).blitz?.map((p) => p.rating)).toEqual([1500, 1500]);
    expect(openingsTable(list, 1).map((r) => r.name)).toEqual(['Italian Game']);
    expect(analyzedStats(list).accuracy.map((a) => a.value)).toEqual([90]);
  });
});

describe('migration of saved games', () => {
  const own = { ...game({ score: 'win' }), account: 'me' };
  const ownNoAccount = { ...game({ score: 'loss', color: 'black' }), account: undefined };
  // A game of two other players that an older version tagged with a player's name as "you".
  const mislabeled = { ...game({ score: 'win' }), white: { name: 'alice' }, black: { name: 'bob' }, account: 'alice', userColor: 'white' as const };

  it('anything where neither player is the known username becomes other', () => {
    const [a, b, c] = migrateOwners([own, ownNoAccount, mislabeled], 'Me');
    expect([a.owner, a.userColor]).toEqual(['mine', 'white']);
    expect([b.owner, b.userColor]).toEqual(['mine', 'black']);
    expect([c.owner, c.userColor, c.account]).toEqual(['other', undefined, undefined]);
  });
  it('without an import username, the account most games were saved with is the user', () => {
    expect(migrationUsername([own, own, mislabeled])).toBe('me');
    expect(migrationUsername([own], 'Imported')).toBe('Imported');
    expect(migrationUsername([])).toBeUndefined();
  });
  it('with no username at all, a game counts as mine only when its saved account played in it', () => {
    const [a, b] = migrateOwners([own, ownNoAccount]);
    expect(a.owner).toBe('mine');
    expect(b.owner).toBe('other');
  });
});
