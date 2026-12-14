import type { Color, GameRecord, GameResult } from './types';

/** Extracts the numeric Chess.com game ID from a game URL, if present. */
export function gameIdFromUrl(url: string): string | null {
  const patterns = [
    /\/game\/(?:live\/|daily\/|computer\/)?(\d{4,})/,
    /\/(?:live|daily)\/game\/(\d{4,})/,
    /[#?&]g(?:ame)?=(\d{4,})/,
  ];
  for (const p of patterns) {
    const m = url.match(p);
    if (m) return m[1];
  }
  return null;
}

interface ApiPlayer {
  username: string;
  rating?: number;
  result?: string;
}

interface ApiGame {
  url: string;
  pgn?: string;
  time_control?: string;
  time_class?: string;
  end_time?: number;
  rules?: string;
  white: ApiPlayer;
  black: ApiPlayer;
}

export function pgnHeaders(pgn: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of pgn.matchAll(/^\s*\[(\w+)\s+"((?:[^"\\]|\\.)*)"\]/gm)) out[m[1]] = m[2];
  return out;
}

function normalizeResult(r?: string): GameResult {
  if (r === '1-0' || r === '0-1' || r === '1/2-1/2') return r;
  return '*';
}

async function fetchJson(url: string, timeoutMs = 6000): Promise<any | null> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal, cache: 'no-store' });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

/**
 * Looks a finished game up in the public monthly archives of the given players
 * (https://api.chess.com/pub/player/{username}/games/{YYYY}/{MM}).
 */
export async function fetchApiGame(gameId: string, usernames: string[], around: number): Promise<ApiGame | null> {
  const months = new Set<string>();
  for (const offset of [0, -1]) {
    const d = new Date(around);
    d.setUTCDate(1);
    d.setUTCMonth(d.getUTCMonth() + offset);
    months.add(`${d.getUTCFullYear()}/${String(d.getUTCMonth() + 1).padStart(2, '0')}`);
  }
  const names = [...new Set(usernames.map((u) => u.trim().toLowerCase()).filter((u) => /^[a-z0-9_-]{2,}$/.test(u)))];
  for (const name of names) {
    for (const month of months) {
      const data = await fetchJson(`https://api.chess.com/pub/player/${encodeURIComponent(name)}/games/${month}`);
      const games: ApiGame[] = data?.games ?? [];
      const match = games.find((g) => g.url && gameIdFromUrl(g.url) === gameId);
      if (match?.pgn) return match;
    }
  }
  return null;
}

/** Turns an API game into a GameRecord, keeping what we already knew (like the user's side). */
export function recordFromApi(api: ApiGame, base?: Partial<GameRecord>): GameRecord {
  const h = pgnHeaders(api.pgn!);
  const id = gameIdFromUrl(api.url) ?? base?.id ?? api.url;
  let userColor: Color | undefined = base?.userColor;
  const baseUser = base?.userColor ? base[base.userColor]?.name?.toLowerCase() : undefined;
  if (baseUser) {
    if (api.white.username.toLowerCase() === baseUser) userColor = 'white';
    else if (api.black.username.toLowerCase() === baseUser) userColor = 'black';
  }
  return {
    id,
    url: api.url,
    pgn: api.pgn!,
    white: { name: api.white.username, rating: api.white.rating },
    black: { name: api.black.username, rating: api.black.rating },
    userColor,
    result: normalizeResult(h.Result),
    termination: h.Termination,
    timeControl: api.time_control ?? h.TimeControl,
    timeClass: api.time_class,
    endedAt: api.end_time ? api.end_time * 1000 : base?.endedAt ?? Date.now(),
    source: 'api',
  };
}

/**
 * Replaces a page-scraped record with the official one from the public API when
 * possible. Returns the original record if the game isn't in the archive (yet).
 */
export async function enrichFromApi(game: GameRecord): Promise<GameRecord> {
  if (game.source === 'api') return game;
  const gameId = gameIdFromUrl(game.url ?? '') ?? (/^\d+$/.test(game.id) ? game.id : null);
  if (!gameId) return game;
  const users = game.userColor
    ? [game[game.userColor].name, game[game.userColor === 'white' ? 'black' : 'white'].name]
    : [game.white.name, game.black.name];
  const api = await fetchApiGame(gameId, users, game.endedAt);
  if (!api) return game;
  const rec = recordFromApi(api, game);
  // If the API disagrees on the result but the page knew it, keep the page's.
  if (rec.result === '*' && game.result !== '*') rec.result = game.result;
  return rec;
}
