import { decide, ownership, type Detected, type Ownership } from '../shared/fair-play';
import { countMoves, findBoard, findMoveList, isLoggedOut, loggedInUser, RESULT_RE, scrapePlayers } from './scrape';

/*
 * Fair-play rule: we only treat a game as finished on positive evidence
 * (game-over dialog, result in the move list, post-game buttons). A game
 * without that evidence counts as the user's game in progress, unless the
 * page shows it's someone else's (the logged-in user isn't one of the
 * players). The rules themselves are in shared/fair-play.ts.
 */

const GAME_PATH = /^\/(game|play|live|daily)(\/|$)/;

const GAME_OVER_SEL = [
  '.game-over-modal-shell-container',
  '.game-over-modal-shell-content',
  '.game-over-modal-header-component',
  '.game-over-modal-content',
  '.game-over-modal-container',
  '.game-over-header-component',
  '.game-over-buttons-component',
  '.game-over-review-button-component',
  '[data-cy="game-over-modal-content"]',
  '[data-cy="game-over-modal"]',
  '.game-result-component',
].join(',');

const PLAYING_SEL = [
  '[data-cy="resign-button"]',
  '[data-cy="resign-button-with-confirmation"]',
  '[data-cy="abort-button"]',
  '[data-cy="draw-button"]',
  '.resign-button-component',
  '.abort-button-component',
  '.draw-button-component',
  'button[aria-label="Resign"]',
  'button[aria-label="Abort"]',
  'button[aria-label="Offer Draw"]',
  'button[aria-label="Draw"]',
].join(',');

/** A running clock: the game is live, but spectators see it too. */
const LIVE_SEL = '.clock-player-turn, .clock-running, [class*="clock-player-turn"]';

const POST_GAME_BUTTONS = /^(game review|rematch|review game|new \d+ min|new game)$/i;

export function isAnalysisPage(): boolean {
  return location.pathname.startsWith('/analysis/game');
}

export function isGamePage(): boolean {
  return GAME_PATH.test(location.pathname) || location.pathname.startsWith('/analysis/game');
}

export function hasGameOverDialog(): boolean {
  return !!document.querySelector(GAME_OVER_SEL);
}

function hasResultInMoveList(): boolean {
  const list = findMoveList();
  if (!list) return false;
  for (const el of list.querySelectorAll('.game-result, [class*="result"], span, div')) {
    if (el.children.length) continue;
    if (RESULT_RE.test(el.textContent?.trim() ?? '')) return true;
  }
  return false;
}

function hasPostGameButtons(): boolean {
  for (const el of document.querySelectorAll('button, a[role="button"]')) {
    const t = el.textContent?.replace(/\s+/g, ' ').trim() ?? '';
    if (t.length < 20 && POST_GAME_BUTTONS.test(t)) {
      // "New game" alone exists on some lobby panels; only count it next to a game-over hint.
      if (/^new/i.test(t) && !hasGameOverDialog()) continue;
      return true;
    }
  }
  return false;
}

/** Resign / abort / draw buttons: only a player in the game has them. */
function hasPlayerControls(): boolean {
  return !!document.querySelector(PLAYING_SEL);
}

export type { Detected };

/** The players on the board and whether the logged-in user is one of them. */
export function pageOwnership(knownUser?: string): { owner: Ownership; players: string[] } {
  const { top, bottom } = scrapePlayers();
  const players = [top?.name, bottom?.name].filter((n): n is string => !!n);
  const user = loggedInUser() ?? knownUser;
  return { owner: ownership({ players, user, loggedOut: !user && isLoggedOut() }), players };
}

/** Remembers recent move-list growth: moves appearing means a game is live. */
export class GameWatcher {
  private lastCount = 0;
  private lastGrowth = 0;
  owner: Ownership = 'unsure';
  players: string[] = [];

  /** `knownUser`: the username from the import, used when the page doesn't show who is logged in. */
  detect(knownUser?: string): Detected {
    const gamePage = isGamePage();
    const board = gamePage && !!findBoard();
    if (!board) return 'none';
    const count = countMoves();
    if (count > this.lastCount && this.lastCount > 0) this.lastGrowth = Date.now();
    this.lastCount = count;
    ({ owner: this.owner, players: this.players } = pageOwnership(knownUser));
    return decide({
      gamePage,
      board,
      finished: hasGameOverDialog() || hasResultInMoveList() || hasPostGameButtons(),
      controls: hasPlayerControls(),
      analysis: isAnalysisPage(),
      live: !!document.querySelector(LIVE_SEL) || Date.now() - this.lastGrowth < 60_000,
      moves: count,
      owner: this.owner,
    });
  }
}
