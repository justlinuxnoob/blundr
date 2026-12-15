import { BOOK_CHECKS, BOOK_HASHES, BOOK_NAMES, BOOK_NAME_INDEX } from './openings-data';

/*
 * The opening book: every position on a named line of the Lichess
 * chess-openings dataset (CC0), about 8,000 positions. A move that reaches one
 * of them is "Book" and is never Brilliant, Great or Miss. Built by
 * scripts/openings.mjs; stored as position hashes (see there).
 */

/** Position key ignoring move counters and en passant (stable across move orders). */
export function positionKey(fen: string): string {
  return fen.split(' ').slice(0, 3).join(' ');
}

/** FNV-1a, 32 bit. Must match scripts/openings.mjs. */
function fnv(s: string, basis: number): number {
  let h = basis >>> 0;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  return h >>> 0;
}

const bytes = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

let book: { hashes: Uint32Array; checks: Uint8Array; names: Uint16Array; nameList: string[] } | undefined;

function load() {
  const h = bytes(BOOK_HASHES);
  const n = bytes(BOOK_NAME_INDEX);
  return {
    hashes: new Uint32Array(h.buffer, h.byteOffset, h.length / 4),
    checks: bytes(BOOK_CHECKS),
    names: new Uint16Array(n.buffer, n.byteOffset, n.length / 2),
    nameList: BOOK_NAMES.split('\n'),
  };
}

/** Index of the position in the book, or -1. */
function find(fen: string): number {
  book ??= load();
  const key = positionKey(fen);
  const h = fnv(key, 0x811c9dc5);
  const c = fnv(key, 0x050c5d1f) & 0xff;
  const { hashes, checks } = book;
  let lo = 0;
  let hi = hashes.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (hashes[mid] < h) lo = mid + 1;
    else if (hashes[mid] > h) hi = mid - 1;
    else {
      // Equal hashes sit next to each other; compare the check byte across them.
      let i = mid;
      while (i > 0 && hashes[i - 1] === h) i--;
      for (; i < hashes.length && hashes[i] === h; i++) if (checks[i] === c) return i;
      return -1;
    }
  }
  return -1;
}

/** Whether this position is on a known opening line. */
export function isBookPosition(fen: string): boolean {
  return find(fen) >= 0;
}

/** The name of the opening line that ends at this position, if one does. */
export function bookName(fen: string): string | undefined {
  const i = find(fen);
  if (i < 0) return undefined;
  const n = book!.names[i];
  return n === 0xffff ? undefined : book!.nameList[n];
}
