import { entryFromRecord } from './game-meta';
import { reviewSummary } from './stats';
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
export function saveReview(review: SavedReview): Promise<void> {
  return tx([REVIEWS, GAMES], 'readwrite', async (t) => {
    t.objectStore(REVIEWS).put(review);
    const games = t.objectStore(GAMES);
    const base = (await req(games.get(review.id))) as GameEntry | undefined;
    games.put(entryFromReview(review, base));
  });
}

/* ------------------------------ Games ------------------------------ */

export const getGame = (id: string) => tx([GAMES], 'readonly', (t) => req(t.objectStore(GAMES).get(id)) as Promise<GameEntry | undefined>);

/** Adds games, never overwriting an analyzed entry. */
export function putGames(entries: GameEntry[]): Promise<void> {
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

export async function listGames(): Promise<GameEntry[]> {
  const all = (await tx([GAMES], 'readonly', (t) => req(t.objectStore(GAMES).getAll()))) as GameEntry[];
  return all.sort((a, b) => b.endedAt - a.endedAt);
}

export const gameIds = () => tx([GAMES], 'readonly', (t) => req(t.objectStore(GAMES).getAllKeys())).then((k) => new Set(k.map(String)));
export const countGames = () => tx([GAMES], 'readonly', (t) => req(t.objectStore(GAMES).count()));

export function deleteGame(id: string): Promise<void> {
  return tx([GAMES, REVIEWS], 'readwrite', (t) => {
    t.objectStore(GAMES).delete(id);
    t.objectStore(REVIEWS).delete(id);
  });
}

export function clearAll(): Promise<void> {
  return tx([GAMES, REVIEWS], 'readwrite', (t) => {
    t.objectStore(GAMES).clear();
    t.objectStore(REVIEWS).clear();
  });
}
