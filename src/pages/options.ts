import '@fontsource-variable/inter';
import './styles/base.css';
import './page.css';
import { BUDGETS } from '../engine/engine';
import { clearAll, countGames } from '../shared/db';
import { clearPendingGames, getSettings, saveSettings } from '../shared/storage';
import type { BoardTheme, DepthSetting, PieceSet, Settings } from '../shared/types';
import { confirmDialog, renderTopbar, toast } from './lib/chrome-ui';
import { BOARD_THEMES, PIECE_SETS, boardSvg, initBoardLook, pieceUrl } from './lib/board-look';

const app = document.getElementById('app')!;
renderTopbar('settings');
initBoardLook();

const DEPTH_INFO: Record<DepthSetting, string> = {
  normal: 'Recommended',
  deep: 'Most accurate, about 3× slower',
};

let settings: Settings;

async function render() {
  settings = await getSettings();
  const count = await countGames().catch(() => 0);
  app.innerHTML = `<div class="page settings">
    <div class="page-head"><div><h1>Settings</h1></div></div>

    <div class="card">
      <div class="section">
        <div><h3>Show popup after games</h3><p>Offer a review in the corner of Chess.com when a game ends.</p></div>
        <label class="switch"><input type="checkbox" id="autoPopup" ${settings.autoPopup ? 'checked' : ''}><span class="track"></span></label>
      </div>

      <div class="section">
        <div><h3>Evaluate my moves when exploring</h3><p>When you play your own moves on the review board, check each one with the engine for about a second.</p></div>
        <label class="switch"><input type="checkbox" id="exploreEval" ${settings.exploreEval ? 'checked' : ''}><span class="track"></span></label>
      </div>

      <div class="section stack">
        <div><h3>Analysis depth</h3><p>Deeper analysis is more precise and takes longer. Applies to new reviews.</p></div>
        <div class="segmented" role="radiogroup">
          ${(Object.keys(BUDGETS) as DepthSetting[])
            .map(
              (d) => `<button role="radio" aria-checked="${settings.depth === d}" class="${settings.depth === d ? 'on' : ''}" data-depth="${d}">
                <b>${BUDGETS[d].label}</b><span>${DEPTH_INFO[d]}</span></button>`,
            )
            .join('')}
        </div>
      </div>

      <div class="section">
        <div><h3>Sounds</h3><p>Play move, capture and check sounds on the review board.</p></div>
        <label class="switch"><input type="checkbox" id="sounds" ${settings.sounds ? 'checked' : ''}><span class="track"></span></label>
      </div>

      <div class="section stack">
        <div><h3>Board theme</h3><p>Used on the review board.</p></div>
        <div class="themes">
          ${(Object.keys(BOARD_THEMES) as BoardTheme[])
            .map((t) => {
              const th = BOARD_THEMES[t];
              return `<button class="theme ${settings.boardTheme === t ? 'on' : ''}" data-theme="${t}">
                <div class="sw" style='background-image:${boardSvg(th.light, th.dark)};background-size:50% 100%'></div>
                <div class="tl"><span>${th.label}</span><span class="check"></span></div></button>`;
            })
            .join('')}
        </div>
      </div>

      <div class="section stack">
        <div><h3>Piece set</h3></div>
        <div class="themes">
          ${(Object.keys(PIECE_SETS) as PieceSet[])
            .map((p) => {
              const th = BOARD_THEMES[settings.boardTheme] ?? BOARD_THEMES.slate;
              const pieces = (
                [
                  ['white', 'king'],
                  ['white', 'queen'],
                  ['black', 'knight'],
                  ['black', 'bishop'],
                ] as const
              )
                .map(([c, r]) => `<img src="${pieceUrl(p, c, r)}" alt="" draggable="false">`)
                .join('');
              return `<button class="theme pieceset ${settings.pieceSet === p ? 'on' : ''}" data-pieces="${p}">
                <div class="sw" style='background-image:${boardSvg(th.light, th.dark)};background-size:50% 100%'>${pieces}</div>
                <div class="tl"><span>${PIECE_SETS[p].label}</span><span class="check"></span></div></button>`;
            })
            .join('')}
        </div>
      </div>

      <div class="section">
        <div><h3>Saved games</h3><p class="num">${count} game${count === 1 ? '' : 's'} in My games.</p></div>
        <button class="btn danger" id="wipe" ${count ? '' : 'disabled'}>Delete all saved games</button>
      </div>
    </div>
  </div>`;

  document.getElementById('autoPopup')!.addEventListener('change', async (e) => {
    await saveSettings({ autoPopup: (e.target as HTMLInputElement).checked });
    toast('Saved');
  });
  document.getElementById('sounds')!.addEventListener('change', async (e) => {
    await saveSettings({ sounds: (e.target as HTMLInputElement).checked });
    toast('Saved');
  });
  document.getElementById('exploreEval')!.addEventListener('change', async (e) => {
    await saveSettings({ exploreEval: (e.target as HTMLInputElement).checked });
    toast('Saved');
  });
  app.querySelectorAll<HTMLElement>('[data-depth]').forEach((b) =>
    b.addEventListener('click', async () => {
      await saveSettings({ depth: b.dataset.depth as DepthSetting });
      await render();
      toast('Saved');
    }),
  );
  app.querySelectorAll<HTMLElement>('[data-theme]').forEach((b) =>
    b.addEventListener('click', async () => {
      await saveSettings({ boardTheme: b.dataset.theme as BoardTheme });
      await render();
      toast('Saved');
    }),
  );
  app.querySelectorAll<HTMLElement>('[data-pieces]').forEach((b) =>
    b.addEventListener('click', async () => {
      await saveSettings({ pieceSet: b.dataset.pieces as PieceSet });
      await render();
      toast('Saved');
    }),
  );
  document.getElementById('wipe')!.addEventListener('click', async () => {
    const ok = await confirmDialog({
      title: 'Delete all saved games?',
      body: `This permanently removes ${count} game${count === 1 ? '' : 's'} and their analysis from this browser. This can't be undone.`,
      confirm: 'Delete all',
      danger: true,
    });
    if (!ok) return;
    await clearAll();
    await clearPendingGames();
    await render();
    toast('All saved games deleted');
  });
}

void render();
