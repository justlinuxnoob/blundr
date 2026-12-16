import type { Color, GameEntry, GameRecord } from './types';

/*
 * Whose game is it? "mine" when the user's Chess.com username is one of the
 * two players, otherwise "other". My games, Stats and Analyze all use only
 * "mine"; reviewed games of other players go to Other games. "You" only ever
 * marks the user's own side.
 */

export type Owner = 'mine' | 'other';

/** The side `name` played, if any (case-insensitive, like Chess.com usernames). */
export function sideOf(rec: Pick<GameRecord, 'white' | 'black'>, name?: string): Color | undefined {
  const n = name?.trim().toLowerCase();
  if (!n) return undefined;
  if (rec.white.name.trim().toLowerCase() === n) return 'white';
  if (rec.black.name.trim().toLowerCase() === n) return 'black';
  return undefined;
}

/**
 * Sets `owner` and `userColor`. `known` is the user's username (from the
 * import); without it the logged-in account the page showed when the game was
 * saved decides. Someone else's game never keeps a `userColor` or `account`.
 */
export function withOwner<T extends GameRecord>(rec: T, known?: string): T {
  const side = sideOf(rec, known || rec.account);
  if (side) return { ...rec, owner: 'mine', userColor: side, account: rec[side].name };
  const { userColor: _u, account: _a, ...rest } = rec;
  return { ...rest, owner: 'other' } as T;
}

export const isMine = (g: Pick<GameRecord, 'owner' | 'userColor'>) => g.owner !== 'other' && !!g.userColor;
export const isOther = (g: Pick<GameRecord, 'owner' | 'userColor'>) => !isMine(g);

/**
 * The username to migrate saved games with: the import username, or else the
 * account most saved games were captured with.
 */
export function migrationUsername(entries: GameEntry[], importUsername?: string): string | undefined {
  if (importUsername) return importUsername;
  const counts = new Map<string, number>();
  for (const e of entries) {
    if (!e.account || !sideOf(e, e.account)) continue;
    const k = e.account.toLowerCase();
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
}

/** Saved games from before 1.9: anything where neither player is the user becomes "other". */
export function migrateOwners<T extends GameRecord>(records: T[], username?: string): T[] {
  return records.map((r) => withOwner(r, username));
}
