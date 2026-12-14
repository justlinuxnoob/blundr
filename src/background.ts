import { enrichFromApi } from './shared/chesscom';
import { putGame } from './shared/db';
import { entryFromRecord } from './shared/game-meta';
import { getPendingGame, putPendingGame } from './shared/storage';
import type { GameRecord, Message } from './shared/types';

/* ---------- Fair play: track tabs with a game in progress ---------- */

async function setPlaying(tabId: number, playing: boolean) {
  const stored = (await chrome.storage.session.get('playing')).playing;
  const map = { ...((stored ?? {}) as Record<string, number>) };
  const key = String(tabId);
  if (playing) map[key] = Date.now();
  else if (key in map) delete map[key];
  else return;
  await chrome.storage.session.set({ playing: map });
}

chrome.tabs.onRemoved.addListener((tabId) => void setPlaying(tabId, false));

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
    case 'page-state':
      if (sender.tab?.id !== undefined) void setPlaying(sender.tab.id, msg.playing);
      break;
    case 'game-finished':
      if (msg.game.result !== '*' || msg.game.pgn) {
        void putPendingGame(msg.game)
          .then(() => putGame(entryFromRecord(msg.game)).catch(() => {}))
          .then(() => enrichLater(msg.game));
      }
      break;
    case 'open-review':
      void (async () => {
        if (msg.game) {
          await putPendingGame(msg.game, false);
          await putGame(entryFromRecord(msg.game)).catch(() => {});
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
});
