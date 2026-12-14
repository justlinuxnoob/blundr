import { countMoves, findBoard, findMoveList, RESULT_RE } from './scrape';

/*
 * Fair-play rule: we only treat a game as finished on positive evidence
 * (game-over dialog, result in the move list, post-game buttons). Anything
 * that looks like a game page without that evidence counts as in progress.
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
  '.clock-player-turn',
].join(',');

const POST_GAME_BUTTONS = /^(game review|rematch|review game|new \d+ min|new game)$/i;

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

function hasActiveControls(): boolean {
  return !!document.querySelector(PLAYING_SEL);
}

export type Detected = 'none' | 'playing' | 'unknown' | 'finished';

/** Remembers recent move-list growth: moves appearing means a game is live. */
export class GameWatcher {
  private lastCount = 0;
  private lastGrowth = 0;

  detect(): Detected {
    if (!isGamePage() || !findBoard()) return 'none';
    const finished = hasGameOverDialog() || hasResultInMoveList() || hasPostGameButtons();
    const count = countMoves();
    if (count > this.lastCount && this.lastCount > 0) this.lastGrowth = Date.now();
    this.lastCount = count;
    if (finished) return 'finished';
    if (hasActiveControls() || Date.now() - this.lastGrowth < 60_000) return 'playing';
    return 'unknown';
  }
}
