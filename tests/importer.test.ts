import { describe, expect, it } from 'vitest';
import { archivesSince, importGames, rangeStart } from '../src/shared/importer';
import type { GameEntry } from '../src/shared/types';
import { apiGame } from './fixtures';

const BASE = 'https://api.chess.com/pub/player/testuser/games';
const sec = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d) / 1000;

/** A fake archive server: Jan–Mar 2026, with one variant game. */
function fakeApi() {
  const requests: string[] = [];
  const data: Record<string, unknown> = {
    [`${BASE}/archives`]: { archives: [`${BASE}/2026/01`, `${BASE}/2026/02`, `${BASE}/2026/03`] },
    [`${BASE}/2026/01`]: { games: [apiGame(1, sec(2026, 1, 5)), apiGame(2, sec(2026, 1, 20), { black: 'TestUser', white: 'Rival', res: '0-1' })] },
    [`${BASE}/2026/02`]: { games: [apiGame(3, sec(2026, 2, 3)), apiGame(4, sec(2026, 2, 9), { rules: 'chess960' })] },
    [`${BASE}/2026/03`]: { games: [apiGame(5, sec(2026, 3, 1)), apiGame(6, sec(2026, 3, 2), { res: '1/2-1/2' })] },
  };
  return {
    requests,
    fetchJson: async (url: string) => {
      requests.push(url);
      return data[url] ?? null;
    },
  };
}

describe('archive selection', () => {
  it('keeps months that can contain games after the start, newest first', () => {
    const urls = [`${BASE}/2025/12`, `${BASE}/2026/01`, `${BASE}/2026/02`];
    expect(archivesSince(urls, Date.UTC(2026, 0, 15))).toEqual([`${BASE}/2026/02`, `${BASE}/2026/01`]);
    expect(archivesSince(urls, 0)).toHaveLength(3);
  });
  it('computes range starts', () => {
    const now = Date.UTC(2026, 3, 15);
    expect(rangeStart('3m', now)).toBe(Date.UTC(2026, 0, 15));
    expect(rangeStart('all', now)).toBe(0);
  });
});

describe('importGames', () => {
  it('imports standard games, one archive at a time, newest first', async () => {
    const api = fakeApi();
    const saved: GameEntry[] = [];
    const res = await importGames({ username: 'TestUser', since: 0, knownIds: new Set(), fetchJson: api.fetchJson, onGames: (g) => void saved.push(...g) });
    expect(res).toEqual({ added: 5, skipped: 0, archives: 3, failed: 0 });
    expect(api.requests.slice(1)).toEqual([`${BASE}/2026/03`, `${BASE}/2026/02`, `${BASE}/2026/01`]);
    expect(saved.map((g) => g.id).sort()).toEqual(['100001', '100002', '100003', '100005', '100006']); // chess960 skipped
    const g2 = saved.find((g) => g.id === '100002')!;
    expect([g2.userColor, g2.result, g2.timeClass, g2.openingFamily, g2.imported]).toEqual(['black', '0-1', 'blitz', 'Scandinavian Defense', true]);
  });

  it('skips games that are already saved', async () => {
    const api = fakeApi();
    const res = await importGames({ username: 'testuser', since: 0, knownIds: new Set(['100001', '100002', '100003']), fetchJson: api.fetchJson });
    expect(res.added).toBe(2);
    expect(res.skipped).toBe(3);
  });

  it('only imports games inside the period', async () => {
    const api = fakeApi();
    const res = await importGames({ username: 'testuser', since: Date.UTC(2026, 1, 5), knownIds: new Set(), fetchJson: api.fetchJson });
    expect(res.added).toBe(2); // Mar 1 and Mar 2; Feb 9 is chess960 and Feb 3 is before the start
    expect(api.requests).not.toContain(`${BASE}/2026/01`);
  });

  it('rejects bad usernames and unknown players', async () => {
    const api = fakeApi();
    await expect(importGames({ username: 'a b', since: 0, knownIds: new Set(), fetchJson: api.fetchJson })).rejects.toThrow();
    await expect(importGames({ username: 'nobodyhere', since: 0, knownIds: new Set(), fetchJson: api.fetchJson })).rejects.toThrow(/Couldn/);
  });
});
