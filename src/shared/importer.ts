import { gameIdFromUrl, recordFromApi, type ApiGame } from './chesscom';
import { entryFromRecord } from './game-meta';
import type { GameEntry } from './types';

export type ImportRange = '1m' | '3m' | '12m' | 'all';

export const RANGE_LABEL: Record<ImportRange, string> = {
  '1m': 'Last month',
  '3m': '3 months',
  '12m': '12 months',
  all: 'All time',
};

/** Earliest game time (ms) for a range; 0 means everything. */
export function rangeStart(range: ImportRange, now = Date.now()): number {
  if (range === 'all') return 0;
  const months = { '1m': 1, '3m': 3, '12m': 12 }[range];
  const d = new Date(now);
  d.setUTCMonth(d.getUTCMonth() - months);
  return d.getTime();
}

/** ".../games/2026/03" → first millisecond of that month (UTC). */
export function archiveMonth(url: string): number | undefined {
  const m = url.match(/\/games\/(\d{4})\/(\d{2})\/?$/);
  return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, 1) : undefined;
}

/** Monthly archives that can contain games ending at or after `since`, newest first. */
export function archivesSince(urls: string[], since: number): string[] {
  return urls
    .filter((u) => {
      const start = archiveMonth(u);
      if (start === undefined) return false;
      const end = new Date(start);
      end.setUTCMonth(end.getUTCMonth() + 1);
      return end.getTime() > since;
    })
    .sort((a, b) => (archiveMonth(b) ?? 0) - (archiveMonth(a) ?? 0));
}

export interface ImportProgress {
  archive: number;
  archives: number;
  /** "March 2026" */
  month?: string;
  added: number;
  skipped: number;
}

export interface ImportOptions {
  username: string;
  since: number;
  /** IDs of games already saved; they're skipped. */
  knownIds: Set<string>;
  fetchJson: (url: string) => Promise<any | null>;
  /** Called with each archive's new games, so they can be saved and shown right away. */
  onGames?: (games: GameEntry[]) => Promise<void> | void;
  onProgress?: (p: ImportProgress) => void;
  /** Pause between archive requests, to be gentle with the API. */
  delayMs?: number;
  signal?: AbortSignal;
}

export interface ImportResult {
  added: number;
  skipped: number;
  archives: number;
  failed: number;
}

/** Turns one archive game into a My games entry, or null for variants and broken records. */
export function entryFromApi(api: ApiGame, username: string): GameEntry | null {
  if (!api.pgn || !api.url || (api.rules && api.rules !== 'chess')) return null;
  const id = gameIdFromUrl(api.url);
  if (!id) return null;
  return entryFromRecord(recordFromApi(api, { account: username }), { id, imported: true });
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Imports a player's games from the public archives, one month at a time,
 * newest first. Read-only; no login involved.
 */
export async function importGames(o: ImportOptions): Promise<ImportResult> {
  const user = o.username.trim().toLowerCase();
  if (!/^[a-z0-9_-]{3,25}$/.test(user)) throw new Error('That doesn’t look like a Chess.com username.');
  const index = await o.fetchJson(`https://api.chess.com/pub/player/${encodeURIComponent(user)}/games/archives`);
  if (!index || !Array.isArray(index.archives)) throw new Error(`Couldn’t find games for “${o.username}”. Check the username.`);

  const archives = archivesSince(index.archives as string[], o.since);
  const res: ImportResult = { added: 0, skipped: 0, archives: archives.length, failed: 0 };
  const seen = new Set(o.knownIds);

  for (let i = 0; i < archives.length; i++) {
    if (o.signal?.aborted) break;
    const start = archiveMonth(archives[i])!;
    const month = new Date(start).toLocaleDateString(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' });
    o.onProgress?.({ archive: i + 1, archives: archives.length, month, added: res.added, skipped: res.skipped });
    if (i > 0 && o.delayMs) await sleep(o.delayMs);
    const data = await o.fetchJson(archives[i]);
    if (!data || !Array.isArray(data.games)) {
      res.failed++;
      continue;
    }
    const fresh: GameEntry[] = [];
    for (const api of data.games as ApiGame[]) {
      if ((api.end_time ?? 0) * 1000 < o.since) continue;
      const entry = entryFromApi(api, user);
      if (!entry) continue;
      if (seen.has(entry.id)) {
        res.skipped++;
        continue;
      }
      seen.add(entry.id);
      fresh.push(entry);
    }
    if (fresh.length) await o.onGames?.(fresh);
    res.added += fresh.length;
    o.onProgress?.({ archive: i + 1, archives: archives.length, month, added: res.added, skipped: res.skipped });
  }
  return res;
}
