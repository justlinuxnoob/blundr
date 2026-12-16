import { enrichFromApi, fetchApiGame, recordFromApi } from './shared/chesscom';
import { ensureOwners, putGame } from './shared/db';
import { clearTab, reportTab, type PlayingMap } from './shared/fair-play';
import { entryFromRecord } from './shared/game-meta';
import { withOwner } from './shared/owner';
import { getPendingGame, knownUsername, putPendingGame } from './shared/storage';
import type { GameRecord, Message } from './shared/types';

/* ---------- Fair play: tabs where the user's own game is in progress ---------- */

/** Updates run one at a time so two tabs reporting together can't lose an entry. */
let lockQueue = Promise.resolve();
function updateLock(change: (map: PlayingMap) => PlayingMap | null) {
  lockQueue = lockQueue
    .then(async () => {
      const map = ((await chrome.storage.session.get('playing')).playing ?? {}) as PlayingMap;
      const next = change(map);
      if (next) await chrome.storage.session.set({ playing: next });
    })
    .catch(() => {});
}

// Stale locks: a tab that closes, loads another page or is replaced drops its
// lock. If its game is still running, the page reports it again within seconds.
chrome.tabs.onRemoved.addListener((tabId) => updateLock((m) => clearTab(m, tabId)));
chrome.tabs.onReplaced.addListener((_added, removed) => updateLock((m) => clearTab(m, removed)));
chrome.tabs.onUpdated.addListener((tabId, info) => {
  if (info.status === 'loading' || info.url !== undefined) updateLock((m) => clearTab(m, tabId));
});
chrome.runtime.onStartup.addListener(() => void chrome.storage.session.set({ playing: {} }));

/* ---------- Finished games ---------- */

/** Archives can lag a few seconds behind the game, so retry a few times. */
async function enrichLater(game: GameRecord) {
  for (const delay of [1500, 8000, 30000]) {
    await new Promise((r) => setTimeout(r, delay));
    const current = (await getPendingGame(game.id)) ?? game;
    if (current.source === 'api') return;
    const rich = await enrichFromApi(current);
    if (rich.source === 'api') {
      // Same game, official PGN. Keep the page's ID so existing links still work.
      await putPendingGame({ ...rich, id: game.id }, false);
      await putGame(entryFromRecord({ ...rich, id: game.id })).catch(() => {});
      return;
    }
  }
}

async function openReview(id: string) {
  await chrome.tabs.create({ url: chrome.runtime.getURL(`review.html?id=${encodeURIComponent(id)}`) });
}

chrome.runtime.onMessage.addListener((msg: Message, sender, reply) => {
  switch (msg.type) {
    case 'page-state': {
      const tabId = sender.tab?.id;
      if (tabId !== undefined) updateLock((m) => reportTab(m, tabId, msg.playing, Date.now()));
      break;
    }
    case 'game-finished':
      if (msg.game.result !== '*' || msg.game.pgn) {
        void (async () => {
          const game = withOwner(msg.game, await knownUsername());
          // Only the user's own games become the popup's "Last game".
          await putPendingGame(game, game.owner === 'mine');
          await putGame(entryFromRecord(game)).catch(() => {});
          await enrichLater(game);
        })();
      }
      break;
    case 'resolve-game':
      // The public archive only lists finished games, so a hit proves the game is over.
      void (async () => {
        const api = await fetchApiGame(msg.gameId, msg.players, Date.now()).catch(() => null);
        reply(api ? withOwner(recordFromApi(api, { account: msg.account }), await knownUsername()) : null);
      })();
      return true;
    case 'open-review':
      void (async () => {
        if (msg.game) {
          const game = withOwner(msg.game, await knownUsername());
          await putPendingGame(game, false);
          await putGame(entryFromRecord(game)).catch(() => {});
        }
        const id = msg.game?.id ?? msg.id;
        if (id) await openReview(id);
        reply(true);
      })();
      return true;
  }
  return undefined;
});

chrome.runtime.onInstalled.addListener(() => {
  void chrome.storage.session.set({ playing: {} });
  void ensureOwners();
});
