import { describe, expect, it } from 'vitest';
import { importGames, rangeStart } from '../src/shared/importer';
import type { GameEntry } from '../src/shared/types';

/*
 * Opt-in: LIVE_USER=<public chess.com username> npm run test:live
 * Reads public archive data for the last month; nothing is written to disk.
 */
const user = process.env.LIVE_USER;
const fetchJson = async (url: string) => {
  const r = await fetch(url, { headers: { 'User-Agent': 'blundr-tests' } });
  return r.ok ? r.json() : null;
};

describe.runIf(user)('live import (last month)', () => {
  it('imports, then finds nothing new on a second run', async () => {
    const saved: GameEntry[] = [];
    const first = await importGames({ username: user!, since: rangeStart('1m'), knownIds: new Set(), fetchJson, delayMs: 300, onGames: (g) => void saved.push(...g) });
    console.log(`first run: ${first.added} games from ${first.archives} archive(s), ${first.failed} failed`);
    expect(first.added).toBeGreaterThan(0);
    expect(saved.every((g) => g.userColor && g.pgn && g.timeClass)).toBe(true);
    const second = await importGames({ username: user!, since: rangeStart('1m'), knownIds: new Set(saved.map((g) => g.id)), fetchJson, delayMs: 300 });
    console.log(`second run: ${second.added} new, ${second.skipped} skipped`);
    expect(second.added).toBe(0);
    expect(second.skipped).toBe(first.added);
  }, 120_000);
});
