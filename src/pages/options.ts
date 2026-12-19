import '@fontsource-variable/inter';
import './styles/base.css';
import './page.css';
import { BUDGETS } from '../engine/engine';
import { clearAll, listGames } from '../shared/db';
import { isMine } from '../shared/owner';
import { clearPendingGames, getSettings, saveSettings } from '../shared/storage';
import type { BoardTheme, DepthSetting, PieceSet, Settings } from '../shared/types';
import { confirmDialog, renderTopbar, toast } from './lib/chrome-ui';
import { BOARD_THEMES, PIECE_SETS, boardSvg, initBoardLook, pieceUrl } from './lib/board-look';
import { Sounds } from './lib/sound';
import { ICON } from '../shared/icons';

const app = document.getElementById('app')!;
renderTopbar('settings');
initBoardLook();

const DEPTH_INFO: Record<DepthSetting, string> = {
  normal: 'Recommended',
  deep: 'Most accurate, about 3× slower',
};

let settings: Settings;
let preview: Sounds | null = null;

async function render() {
  settings = await getSettings();
  const saved = await listGames().catch(() => []);
  const mine = saved.filter(isMine).length;
  const others = saved.length - mine;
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

      <div class="section">
        <div><h3>Show Tricky moves</h3><p>Mark good moves that leave the opponent only one good answer. Off: they show as Best, Excellent or Good.</p></div>
        <label class="switch"><input type="checkbox" id="showTricky" ${settings.showTricky ? 'checked' : ''}><span class="track"></span></label>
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
        <div class="section-end">
          <label class="volume ${settings.sounds ? '' : 'off'}" id="volume-wrap" title="Volume">${ICON.volume}
            <input type="range" class="range" id="volume" min="0" max="100" step="5" value="${Math.round(settings.soundVolume * 100)}" aria-label="Sound volume" ${settings.sounds ? '' : 'disabled'} style="--v:${Math.round(settings.soundVolume * 100)}%">
            <output class="num" id="volume-out">${Math.round(settings.soundVolume * 100)}%</output></label>
          <label class="switch"><input type="checkbox" id="sounds" ${settings.sounds ? 'checked' : ''} aria-label="Sounds"><span class="track"></span></label>
        </div>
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
        <div><h3>Saved games</h3><p class="num">${mine.toLocaleString()} game${mine === 1 ? '' : 's'} in My games${others ? `, ${others.toLocaleString()} in Other games` : ''}.</p></div>
        <button class="btn danger" id="wipe" ${saved.length ? '' : 'disabled'}>Delete all saved games</button>
      </div>
    </div>
  </div>`;

  document.getElementById('autoPopup')!.addEventListener('change', async (e) => {
    await saveSettings({ autoPopup: (e.target as HTMLInputElement).checked });
    toast('Saved');
  });
  const volume = document.getElementById('volume') as HTMLInputElement;
  document.getElementById('sounds')!.addEventListener('change', async (e) => {
    const on = (e.target as HTMLInputElement).checked;
    volume.disabled = !on;
    document.getElementById('volume-wrap')!.classList.toggle('off', !on);
    await saveSettings({ sounds: on });
    toast('Saved');
  });
  volume.addEventListener('input', () => {
    volume.style.setProperty('--v', `${volume.value}%`);
    document.getElementById('volume-out')!.textContent = `${volume.value}%`;
  });
  volume.addEventListener('change', async () => {
    const v = Number(volume.value) / 100;
    await saveSettings({ soundVolume: v });
    // Let the new level be heard: a move sound at that volume.
    preview ??= new Sounds(true, v);
    preview.setVolume(v);
    void preview.playWhenReady('move');
    toast('Saved');
  });
  document.getElementById('showTricky')!.addEventListener('change', async (e) => {
    await saveSettings({ showTricky: (e.target as HTMLInputElement).checked });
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
      body: `This permanently removes ${saved.length.toLocaleString()} game${saved.length === 1 ? '' : 's'} and their analysis from this browser. This can't be undone.`,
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
