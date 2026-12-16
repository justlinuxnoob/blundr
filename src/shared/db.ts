import { entryFromRecord } from './game-meta';
import { isMine, migrateOwners, migrationUsername, withOwner } from './owner';
import { reviewSummary } from './stats';
import { getImportState, knownUsername } from './storage';
import type { GameEntry, SavedReview } from './types';

/*
 * Two stores, same ids:
 *  - games:   one small entry per game (My games, Stats). Imported, captured
 *             after a game, or reviewed.
 *  - reviews: the full analysis of a reviewed game (every position and move).
 */

const DB_NAME = 'blundr';
const DB_VERSION = 2;
const REVIEWS = 'reviews';
const GAMES = 'games';

let dbPromise: Promise<IDBDatabase> | undefined;

/** The My games entry for a finished review. */
export function entryFromReview(review: SavedReview, base?: GameEntry): GameEntry {
  const { positions: _p, moves: _m, startFen: _s, counts: _c, depth: _d, budget: _b, ...rec } = review;
  return {
    ...entryFromRecord(rec),
    ...(base ? { imported: base.imported, timeClass: base.timeClass ?? entryFromRecord(rec).timeClass } : {}),
    analyzed: true,
    reviewedAt: review.reviewedAt,
    accuracy: review.accuracy,
    opening: review.opening,
    summary: reviewSummary(review),
  };
}

function open(): Promise<IDBDatabase> {
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => {
      const db = req.result;
      if (!db.objectStoreNames.contains(REVIEWS)) db.createObjectStore(REVIEWS, { keyPath: 'id' }).createIndex('endedAt', 'endedAt');
      if (!db.objectStoreNames.contains(GAMES)) {
        db.createObjectStore(GAMES, { keyPath: 'id' }).createIndex('endedAt', 'endedAt');
        // Migrate reviews saved by earlier versions into My games entries.
        if (e.oldVersion >= 1) {
          const tx = req.transaction!;
          const games = tx.objectStore(GAMES);
          tx.objectStore(REVIEWS).openCursor().onsuccess = (ev) => {
            const cursor = (ev.target as IDBRequest<IDBCursorWithValue | null>).result;
            if (!cursor) return;
            try {
              games.put(entryFromReview(cursor.value as SavedReview));
            } catch {
              /* skip a broken record */
            }
            cursor.continue();
          };
        }
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

async function tx<T>(stores: string[], mode: IDBTransactionMode, fn: (t: IDBTransaction) => T | Promise<T>): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(stores, mode);
    let out: T;
    Promise.resolve(fn(t)).then((v) => (out = v), reject);
    t.oncomplete = () => resolve(out);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

const req = <T>(r: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });

/* ------------------------------ Reviews ------------------------------ */

export const getReview = (id: string) => tx([REVIEWS], 'readonly', (t) => req(t.objectStore(REVIEWS).get(id)) as Promise<SavedReview | undefined>);

/** Saves a finished review and marks its My games entry as analyzed. */
export async function saveReview(input: SavedReview): Promise<void> {
  const review = withOwner(input, await knownUsername());
  return tx([REVIEWS, GAMES], 'readwrite', async (t) => {
    t.objectStore(REVIEWS).put(review);
    const games = t.objectStore(GAMES);
    const base = (await req(games.get(review.id))) as GameEntry | undefined;
    games.put(entryFromReview(review, base));
  });
}

/* ------------------------------ Games ------------------------------ */

export const getGame = (id: string) => tx([GAMES], 'readonly', (t) => req(t.objectStore(GAMES).get(id)) as Promise<GameEntry | undefined>);

/** Adds games, never overwriting an analyzed entry. Each gets its owner (mine / other). */
export async function putGames(input: GameEntry[]): Promise<void> {
  const known = await knownUsername();
  // An imported game belongs to the username it was imported for.
  const entries = input.map((e) => withOwner(e, (e.imported && e.account) || known));
  return tx([GAMES], 'readwrite', async (t) => {
    const store = t.objectStore(GAMES);
    for (const e of entries) {
      const old = (await req(store.get(e.id))) as GameEntry | undefined;
      if (old?.analyzed) store.put({ ...e, ...old });
      else store.put({ ...old, ...e });
    }
  });
}

export const putGame = (entry: GameEntry) => putGames([entry]);

/** Every saved game, newest first: the user's own and other players'. */
export async function listGames(): Promise<GameEntry[]> {
  await ensureOwners();
  const all = (await tx([GAMES], 'readonly', (t) => req(t.objectStore(GAMES).getAll()))) as GameEntry[];
  return all.sort((a, b) => b.endedAt - a.endedAt);
}

/** My games: only games the user played. */
export const listMyGames = async () => (await listGames()).filter(isMine);

/** Other games: reviewed games of other players. */
export const listOtherGames = async () => (await listGames()).filter((g) => !isMine(g));

const OWNERS_KEY = 'ownersMigrated';
let ownersDone: Promise<void> | undefined;

/**
 * One-time migration (1.9): every saved game gets an owner. Games where
 * neither player is the user's username become "other".
 */
export function ensureOwners(): Promise<void> {
  ownersDone ??= (async () => {
    if ((await chrome.storage.local.get(OWNERS_KEY))[OWNERS_KEY]) return;
    const games = (await tx([GAMES], 'readonly', (t) => req(t.objectStore(GAMES).getAll()))) as GameEntry[];
    const username = migrationUsername(games, (await getImportState()).username);
    const reviews = (await tx([REVIEWS], 'readonly', (t) => req(t.objectStore(REVIEWS).getAll()))) as SavedReview[];
    await tx([GAMES, REVIEWS], 'readwrite', (t) => {
      for (const g of migrateOwners(games, username)) t.objectStore(GAMES).put(g);
      for (const r of migrateOwners(reviews, username)) t.objectStore(REVIEWS).put(r);
    });
    await chrome.storage.local.set({ [OWNERS_KEY]: 1 });
  })().catch(() => {
    ownersDone = undefined;
  });
  return ownersDone;
}

export const gameIds = () => tx([GAMES], 'readonly', (t) => req(t.objectStore(GAMES).getAllKeys())).then((k) => new Set(k.map(String)));
export const countGames = () => tx([GAMES], 'readonly', (t) => req(t.objectStore(GAMES).count()));

export function deleteGame(id: string): Promise<void> {
  return tx([GAMES, REVIEWS], 'readwrite', (t) => {
    t.objectStore(GAMES).delete(id);
    t.objectStore(REVIEWS).delete(id);
  });
}

export async function clearAll(): Promise<void> {
  await chrome.storage.local.remove(OWNERS_KEY);
  ownersDone = undefined;
  await tx([GAMES, REVIEWS], 'readwrite', (t) => {
    t.objectStore(GAMES).clear();
    t.objectStore(REVIEWS).clear();
  });
}
