import { GameWatcher, hasGameOverDialog, type Detected } from './detect';
import { detectAccount, isAbortedText, scrapeGame } from './scrape';
import { hideToast, showToast, updateToast } from './toast';
import { gameIdFromUrl } from '../shared/chesscom';
import { getSettings, knownUsername } from '../shared/storage';
import type { GameRecord, Message, PageState } from '../shared/types';

/*
 * Blundr content script. It never evaluates positions. It only watches
 * whether a game is in progress or over, and after the result is final it
 * offers a review that opens in a separate extension tab. Only the user's own
 * game in progress sets the fair-play lock; watching someone else's doesn't.
 */

let watcher = new GameWatcher();
/** The username from the import, for pages that don't show who is logged in. */
let knownUser: string | undefined;
void knownUsername().then((u) => {
  knownUser = u;
  tick();
});
chrome.storage.onChanged.addListener((changes) => {
  if (changes.importState) void knownUsername().then((u) => (knownUser = u));
});
let state: Detected = 'none';
let sawLive = false;
let modalWasOpen = false;
let shownFor = new Set<string>();
let lastReported: boolean | undefined;
let lastHeartbeat = 0;

function send(msg: Message) {
  try {
    chrome.runtime.sendMessage(msg).catch(() => {});
  } catch {
    /* extension reloaded; ignore */
  }
}

function report(playing: boolean) {
  const now = Date.now();
  if (playing !== lastReported || (playing && now - lastHeartbeat > 5000)) {
    lastReported = playing;
    lastHeartbeat = now;
    send({ type: 'page-state', playing });
  }
}

async function onGameEnded() {
  if (isAbortedText()) return;
  const game = scrapeGame(knownUser);
  if (!game || shownFor.has(game.id)) return;
  shownFor.add(game.id);
  send({ type: 'game-finished', game });
  const settings = await getSettings();
  if (settings.autoPopup) {
    showToast(game, () => send({ type: 'open-review', id: game.id }));
  }
}

function tick() {
  const prev = state;
  state = watcher.detect(knownUser);
  report(state === 'playing');

  if (state === 'playing') {
    sawLive = true;
    hideToast();
  }
  // Only the user's own games are captured and offered right away; someone
  // else's game is reviewed on request from the toolbar menu.
  const modalOpen = state === 'finished' && hasGameOverDialog() && watcher.owner !== 'other';
  const justEnded = state === 'finished' && prev !== 'finished' && sawLive;
  const modalAppeared = modalOpen && !modalWasOpen;
  modalWasOpen = modalOpen;
  if (justEnded || modalAppeared) {
    sawLive = false;
    // Give the page a moment to render the final move and result.
    setTimeout(() => void onGameEnded(), 600);
  }
}

let scheduled = false;
const observer = new MutationObserver(() => {
  if (scheduled) return;
  scheduled = true;
  setTimeout(() => {
    scheduled = false;
    tick();
  }, 250);
});
observer.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
setInterval(tick, 3000);
tick();

addEventListener('pagehide', () => send({ type: 'page-state', playing: false }));

// The background enriches games from the public API; reflect it in an open card.
chrome.storage.onChanged.addListener((changes) => {
  const pending = changes.pending?.newValue as Record<string, GameRecord> | undefined;
  if (!pending) return;
  for (const id of shownFor) if (pending[id]) updateToast(pending[id]);
});

chrome.runtime.onMessage.addListener((msg: Message, _sender, reply) => {
  if (msg.type !== 'get-page-state') return;
  tick();
  const where = {
    gameId: gameIdFromUrl(location.href) ?? undefined,
    players: watcher.players,
    account: detectAccount(watcher.players, knownUser),
  };
  let res: PageState;
  if (state === 'finished') res = { kind: 'finished', game: isAbortedText() ? null : scrapeGame(knownUser), ...where };
  else if (state === 'none') res = { kind: 'none' };
  else res = { kind: state, ...where };
  reply(res);
});

// Reset per-game memory on SPA navigations to a different game.
let lastPath = location.pathname;
setInterval(() => {
  if (location.pathname !== lastPath) {
    lastPath = location.pathname;
    modalWasOpen = false;
    watcher = new GameWatcher(); // a different game: forget the old one's move count
    lastReported = undefined; // report this page's state right away
    tick();
    if (shownFor.size > 50) shownFor = new Set();
  }
}, 1000);
