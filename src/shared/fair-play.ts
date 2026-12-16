/*
 * Fair play. The lock (every Blundr page shows "Finish your game first")
 * applies only while the logged-in user is a player in a game in progress.
 * Watching someone else's live game locks nothing; Blundr just doesn't offer
 * a review of that game until it's over.
 *
 * Everything here is pure, so the rules can be tested without a browser.
 */

/** What a Chess.com tab shows. */
export type Detected = 'none' | 'playing' | 'spectating' | 'unknown' | 'finished';

/** Whose game it is: the logged-in user's, someone else's, or can't tell. */
export type Ownership = 'own' | 'other' | 'unsure';

/** Names Chess.com shows before the real players load. */
const PLACEHOLDER = /^(opponent|player|white|black|you|computer)?$/i;
const GUEST = /^guest\d*$/i;

export interface OwnershipInput {
  /** The two players' names as the page shows them. */
  players: string[];
  /** The logged-in Chess.com username, when the page (or the import) tells us. */
  user?: string;
  /** The page shows Log In / Sign Up: nobody is logged in. */
  loggedOut: boolean;
}

export function ownership(o: OwnershipInput): Ownership {
  const players = o.players.map((p) => p.trim().toLowerCase());
  if (players.length < 2 || players.some((p) => PLACEHOLDER.test(p))) return 'unsure';
  const user = o.user?.trim().toLowerCase();
  if (user) return players.includes(user) ? 'own' : 'other';
  // A logged-out visitor can only play as a guest.
  if (o.loggedOut && !players.some((p) => GUEST.test(p))) return 'other';
  return 'unsure';
}

export interface PageFacts {
  gamePage: boolean;
  board: boolean;
  /** Positive evidence the game is over: game-over dialog, result in the move list, post-game buttons. */
  finished: boolean;
  /** Resign / abort / draw buttons: only a player has them. */
  controls: boolean;
  /** /analysis/game/... : Chess.com opens analysis only for finished games. */
  analysis: boolean;
  /** A clock is running or moves appeared in the last minute. */
  live: boolean;
  /** Moves in the move list. */
  moves: number;
  owner: Ownership;
}

/**
 * Conservative: a game counts as the user's game in progress unless the page
 * shows it is over, or shows it is someone else's game.
 */
export function decide(f: PageFacts): Detected {
  if (!f.gamePage || !f.board) return 'none';
  if (f.finished) return 'finished';
  if (f.controls) return 'playing';
  if (f.analysis) return 'finished';
  if (!f.live && f.moves === 0) return 'none'; // a lobby or an empty board
  if (f.owner === 'other') return 'spectating';
  return f.live ? 'playing' : 'unknown';
}

/* ---------------------------- The lock ---------------------------- */

/** Tab id → time of the tab's last "my game is in progress" heartbeat. */
export type PlayingMap = Record<string, number>;

/** Tabs send a heartbeat every 5 s while the user's game runs; older entries are stale. */
export const PLAYING_TTL = 20_000;

/** The map after a tab's report, or null when nothing changes. */
export function reportTab(map: PlayingMap, tabId: number, playing: boolean, now: number): PlayingMap | null {
  const key = String(tabId);
  if (playing) return { ...map, [key]: now };
  return clearTab(map, tabId);
}

/** Drops a tab's lock (tab closed, navigated, game over). Null when it had none. */
export function clearTab(map: PlayingMap, tabId: number): PlayingMap | null {
  const key = String(tabId);
  if (!(key in map)) return null;
  const next = { ...map };
  delete next[key];
  return next;
}

/** Tabs whose lock is still fresh. `isOpen` drops tabs that no longer exist. */
export function lockingTabs(map: PlayingMap, now: number, isOpen: (tabId: number) => boolean = () => true): number[] {
  return Object.entries(map)
    .filter(([, t]) => now - t < PLAYING_TTL)
    .map(([k]) => Number(k))
    .filter(isOpen);
}

/* ---------------------------- The popup ---------------------------- */

export type PopupMode =
  /** The user's own game is in progress (here or in another tab). */
  | 'locked'
  /** A finished game is on screen: "Review this game". */
  | 'review'
  /** The page can't confirm the game ended; ask the public archive, which only has finished games. */
  | 'check-archive'
  /** Someone else's game, or one we can't place, still in progress: no review of it. */
  | 'not-over'
  /** No game on screen. */
  | 'idle';

export function popupMode(kind: Detected, opts: { busy: boolean; hasGame: boolean; gameId?: string }): PopupMode {
  if (opts.busy || kind === 'playing') return 'locked';
  if (kind === 'finished') return opts.hasGame ? 'review' : opts.gameId ? 'check-archive' : 'idle';
  if (kind === 'spectating' || kind === 'unknown') return opts.gameId ? 'check-archive' : 'not-over';
  return 'idle';
}
