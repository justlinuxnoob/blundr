import type { SavedReview } from './types';

const DB_NAME = 'afterboard';
const DB_VERSION = 1;
const STORE = 'reviews';

let dbPromise: Promise<IDBDatabase> | undefined;

function open(): Promise<IDBDatabase> {
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const store = db.createObjectStore(STORE, { keyPath: 'id' });
        store.createIndex('endedAt', 'endedAt');
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const req = fn(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(req.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export const getReview = (id: string) => run<SavedReview | undefined>('readonly', (s) => s.get(id));
export const putReview = (r: SavedReview) => run('readwrite', (s) => s.put(r));
export const deleteReview = (id: string) => run('readwrite', (s) => s.delete(id));
export const clearReviews = () => run('readwrite', (s) => s.clear());
export const countReviews = () => run<number>('readonly', (s) => s.count());

export async function listReviews(): Promise<SavedReview[]> {
  const all = await run<SavedReview[]>('readonly', (s) => s.getAll());
  return all.sort((a, b) => b.endedAt - a.endedAt);
}
