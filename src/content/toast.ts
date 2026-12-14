import css from './toast.css?inline';
import { ICON, logoMark } from '../shared/icons';
import { escapeHtml, formatTimeControl, opponentOf, outcomeFor, resultHeadline } from '../shared/format';
import type { GameRecord } from '../shared/types';

const AUTO_HIDE_MS = 20_000;
let current: { host: HTMLElement; update: (g: GameRecord) => void } | null = null;
let fontLoaded = false;

function loadFont() {
  if (fontLoaded) return;
  fontLoaded = true;
  try {
    const face = new FontFace('Afterboard Inter', `url(${chrome.runtime.getURL('fonts/inter.woff2')})`, {
      weight: '100 900',
    });
    face.load().then((f) => document.fonts.add(f)).catch(() => {});
  } catch {
    /* system font fallback */
  }
}

function metaHtml(game: GameRecord): string {
  const opp = game.userColor ? `vs <b>${escapeHtml(opponentOf(game))}</b>` : escapeHtml(`${game.white.name} vs ${game.black.name}`);
  const tc = formatTimeControl(game.timeControl);
  return tc ? `${opp} · ${escapeHtml(tc)}` : opp;
}

export function hideToast() {
  if (!current) return;
  const { host } = current;
  current = null;
  const card = host.shadowRoot?.querySelector('.card');
  card?.classList.add('out');
  setTimeout(() => host.remove(), 220);
}

export function updateToast(game: GameRecord) {
  current?.update(game);
}

export function showToast(game: GameRecord, onReview: () => void) {
  hideToast();
  loadFont();

  const host = document.createElement('afterboard-toast');
  host.style.cssText = 'all: initial; position: fixed; top: 0; right: 0; z-index: 2147483647;';
  const root = host.attachShadow({ mode: 'open' });
  const outcome = outcomeFor(game.result, game.userColor);

  root.innerHTML = `
    <style>${css}</style>
    <div class="card" role="dialog" aria-label="Afterboard game review">
      <div class="head">
        ${logoMark(20)}
        <span class="brand">Afterboard</span>
        <span class="brand-sub">Game finished</span>
        <button class="close" aria-label="Close">${ICON.close}</button>
      </div>
      <div class="body">
        <div class="result"><span class="dot ${outcome}"></span><span class="headline">${escapeHtml(resultHeadline(game))}</span></div>
        <div class="meta">${metaHtml(game)}</div>
        <button class="btn review">Review game ${ICON.arrowRight}</button>
        <div class="note">Analyzed privately on your device</div>
      </div>
      <div class="timer"><i style="animation-duration:${AUTO_HIDE_MS}ms"></i></div>
    </div>`;

  const card = root.querySelector<HTMLElement>('.card')!;
  root.querySelector('.close')!.addEventListener('click', hideToast);
  root.querySelector('.review')!.addEventListener('click', () => {
    onReview();
    hideToast();
  });
  // Auto-hide when the drain bar finishes (pauses while hovered).
  root.querySelector('.timer i')!.addEventListener('animationend', hideToast);

  document.documentElement.appendChild(host);
  requestAnimationFrame(() => requestAnimationFrame(() => card.classList.add('in')));

  current = {
    host,
    update(g) {
      root.querySelector('.headline')!.textContent = resultHeadline(g);
      root.querySelector('.dot')!.className = `dot ${outcomeFor(g.result, g.userColor)}`;
      root.querySelector('.meta')!.innerHTML = metaHtml(g);
    },
  };
}
