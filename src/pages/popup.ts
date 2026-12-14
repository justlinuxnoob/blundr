import '@fontsource-variable/inter';
import './styles/base.css';
import './popup.css';
import { ICON, logoMark } from '../shared/icons';
import { escapeHtml, formatDate, formatTimeControl, opponentOf, outcomeFor, resultHeadline } from '../shared/format';
import { getLastGame, isAnyGameInProgress } from '../shared/storage';
import type { GameRecord, Message, PageState } from '../shared/types';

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
    <div class="head">${logoMark(22)}<span>Afterboard</span><span class="sub">Local</span></div>
    ${inner}
    ${
      links
        ? `<div class="links"><a href="games.html" target="_blank">${ICON.games}My games</a><a href="options.html" target="_blank">${ICON.settings}Settings</a></div>`
        : ''
    }
  </div>`;
}

function gameCard(eyebrow: string, game: GameRecord, cta: string) {
  const outcome = outcomeFor(game.result, game.userColor);
  const tc = formatTimeControl(game.timeControl);
  const meta = [game.userColor ? `vs ${opponentOf(game)}` : `${game.white.name} vs ${game.black.name}`, tc, formatDate(game.endedAt)]
    .filter(Boolean)
    .join(' · ');
  shell(`<div class="panel">
    <div class="eyebrow">${eyebrow}</div>
    <div class="title"><span class="dot ${outcome}"></span>${escapeHtml(resultHeadline(game))}</div>
    <div class="meta">${escapeHtml(meta)}</div>
    <button class="btn primary" id="review">${cta} ${ICON.arrowRight}</button>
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
      <p>Afterboard stays off while a game is in progress.</p>
    </div>`,
    false,
  );
}

async function main() {
  const [page, busy, last] = await Promise.all([activeTabState(), isAnyGameInProgress(), getLastGame()]);

  if (page.kind === 'playing' || page.kind === 'unknown' || busy) return waiting();
  if (page.kind === 'finished' && page.game) return gameCard('This game', page.game, 'Review this game');
  if (last) return gameCard('Last game', last, 'Review last game');

  shell(`<div class="panel wait">
    <div class="ic">${logoMark(22)}</div>
    <h2>No games yet</h2>
    <p>Finish a game on Chess.com and it will show up here, ready to review.</p>
  </div>`);
}

void main();
