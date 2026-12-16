import '@fontsource-variable/inter';
import './styles/base.css';
import './popup.css';
import { ICON, logoMark } from '../shared/icons';
import { escapeHtml, formatDate, formatTimeControl, opponentOf, outcomeFor, resultHeadline } from '../shared/format';
import { popupMode } from '../shared/fair-play';
import { getLastGame, isAnyGameInProgress } from '../shared/storage';
import type { GameRecord, Message, PageGame, PageState } from '../shared/types';

const app = document.getElementById('app')!;

async function activeTabState(): Promise<PageState> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.id === undefined) return { kind: 'none' };
  try {
    const res = (await chrome.tabs.sendMessage(tab.id, { type: 'get-page-state' } satisfies Message)) as PageState | undefined;
    return res ?? { kind: 'none' };
  } catch {
    return { kind: 'none' }; // not a Chess.com tab
  }
}

function shell(inner: string, links = true) {
  app.innerHTML = `<div class="wrap">
    <div class="head">${logoMark(20)}<span>Blundr</span>${
      links
        ? `<nav class="links"><a href="games.html" target="_blank">${ICON.games}My games</a><a href="options.html" target="_blank" title="Settings" aria-label="Settings">${ICON.settings}</a></nav>`
        : ''
    }</div>
    ${inner}
  </div>`;
}

function gameCard(label: string, game: GameRecord, cta: string, note = '') {
  const outcome = outcomeFor(game.result, game.userColor);
  const tc = formatTimeControl(game.timeControl);
  const meta = [game.userColor ? `vs ${opponentOf(game)}` : `${game.white.name} vs ${game.black.name}`, tc, formatDate(game.endedAt)]
    .filter(Boolean)
    .join(' · ');
  shell(`${note}<div class="panel">
    <div class="label">${label}</div>
    <div class="title"><span class="dot ${outcome}"></span>${escapeHtml(resultHeadline(game))}</div>
    <div class="meta">${escapeHtml(meta)}</div>
    <button class="btn primary" id="review">${cta}</button>
  </div>`);
  document.getElementById('review')!.addEventListener('click', async () => {
    await chrome.runtime.sendMessage({ type: 'open-review', game } satisfies Message);
    window.close();
  });
}

function waiting() {
  shell(
    `<div class="panel wait">
      <div class="ic">${ICON.clock}</div>
      <h2>Finish your game first</h2>
    </div>`,
    false,
  );
}

/** Asks the public archive for the game; it only lists finished games. */
async function fromArchive(gameId: string, players: string[], account?: string): Promise<GameRecord | null> {
  try {
    return ((await chrome.runtime.sendMessage({ type: 'resolve-game', gameId, players, account } satisfies Message)) as GameRecord | null) ?? null;
  } catch {
    return null;
  }
}

const NOT_OVER = `<div class="note">This game is still in progress. Blundr can review it once it ends.</div>`;

async function main() {
  const [page, busy, last] = await Promise.all([activeTabState(), isAnyGameInProgress(), getLastGame()]);
  const game = page.kind === 'finished' ? page.game : null;
  const where: PageGame = page.kind === 'none' ? {} : page;
  let mode = popupMode(page.kind, { busy, hasGame: !!game, gameId: where.gameId });

  if (mode === 'locked') return waiting();
  if (mode === 'review' && game) return gameCard('This game', game, 'Review this game');
  if (mode === 'check-archive') {
    shell(`<div class="panel wait"><div class="ic">${ICON.clock}</div><h2>Checking this game…</h2></div>`);
    const found = await fromArchive(where.gameId!, where.players ?? [], where.account);
    if (found) return gameCard('This game', found, 'Review this game');
    mode = page.kind === 'finished' ? 'idle' : 'not-over';
  }
  if (mode === 'not-over') {
    if (last) return gameCard('Last game', last, 'Review last game', NOT_OVER);
    return shell(`<div class="panel wait"><div class="ic">${ICON.clock}</div><h2>Not over yet</h2>
      <p>This game is still in progress. Blundr can review it once it ends.</p></div>`);
  }
  if (last) return gameCard('Last game', last, 'Review last game');

  shell(`<div class="panel wait">
    <div class="ic">${logoMark(22)}</div>
    <h2>No games yet</h2>
    <p>Finish a game on Chess.com and it will show up here, ready to review.</p>
  </div>`);
}

void main();
