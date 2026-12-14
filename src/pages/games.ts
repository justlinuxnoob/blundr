import '@fontsource-variable/inter';
import './styles/base.css';
import './page.css';
import { deleteReview, listReviews } from '../shared/db';
import { escapeHtml, formatDate, formatTimeControl, outcomeFor } from '../shared/format';
import { ICON, logoMark } from '../shared/icons';
import { watchGameInProgress } from '../shared/storage';
import type { Color, SavedReview } from '../shared/types';
import { blockedHtml, confirmDialog, renderTopbar, toast } from './lib/chrome-ui';

const app = document.getElementById('app')!;
renderTopbar('games');

let all: SavedReview[] = [];
let query = '';
let started = false;
let blocked = false;

watchGameInProgress((playing) => {
  if (playing) {
    blocked = true;
    app.innerHTML = blockedHtml();
  } else if (blocked) {
    location.reload();
  } else if (!started) {
    started = true;
    void load();
  }
});

async function load() {
  all = await listReviews();
  render();
}

function resultLabel(r: SavedReview): { cls: string; text: string } {
  const o = outcomeFor(r.result, r.userColor);
  if (o === 'win') return { cls: 'win', text: 'Win' };
  if (o === 'loss') return { cls: 'loss', text: 'Loss' };
  if (o === 'draw') return { cls: 'draw', text: 'Draw' };
  return { cls: 'unknown', text: r.result === '1/2-1/2' ? '½–½' : r.result };
}

function playerLine(r: SavedReview, c: Color) {
  const p = r[c];
  return `<span class="line ${r.userColor === c ? 'me' : ''}"><span class="chipdot ${c}"></span>${escapeHtml(p.name)}${
    p.rating ? `<span class="r num">${p.rating}</span>` : ''
  }</span>`;
}

function render() {
  const q = query.trim().toLowerCase();
  const rows = all.filter(
    (r) => !q || [r.white.name, r.black.name, r.opening ?? ''].some((s) => s.toLowerCase().includes(q)),
  );

  const head = `<div class="page-head">
    <div><h1>My games</h1><p>${all.length ? `${all.length} reviewed game${all.length === 1 ? '' : 's'}, stored on this device` : 'Reviewed games are saved here, on this device'}</p></div>
    ${all.length ? `<label class="search">${ICON.search}<input id="q" placeholder="Search players or openings" value="${escapeHtml(query)}"></label>` : ''}
  </div>`;

  if (!all.length) {
    app.innerHTML = `<div class="page">${head}<div class="card empty">
      <div class="mark">${logoMark(56)}</div>
      <h2>No reviews yet</h2>
      <p>Finish a game on Chess.com and click <b>Review game</b>. Every review is saved here so you can reopen it instantly.</p>
    </div></div>`;
    return;
  }

  const body = rows
    .map((r, i) => {
      const res = resultLabel(r);
      const me: Color = r.userColor ?? 'white';
      const opp: Color = me === 'white' ? 'black' : 'white';
      const tc = formatTimeControl(r.timeControl);
      return `<div class="trow" data-id="${escapeHtml(r.id)}" style="animation-delay:${Math.min(i, 12) * 18}ms" role="link" tabindex="0">
        <span class="cell-date">${escapeHtml(formatDate(r.endedAt))}</span>
        <span class="cell-players">${playerLine(r, 'white')}${playerLine(r, 'black')}</span>
        <span><span class="pill ${res.cls}">${res.text}</span></span>
        <span class="cell-acc num" title="${r.userColor ? 'Your accuracy / opponent' : 'White / Black accuracy'}">${r.accuracy[me].toFixed(1)}<span class="opp">/ ${r.accuracy[opp].toFixed(1)}</span></span>
        <span class="cell-open">${escapeHtml(r.opening ?? '—')}${tc ? `<span class="tc">${escapeHtml(tc)}</span>` : ''}</span>
        <button class="btn icon ghost del" data-del="${escapeHtml(r.id)}" title="Delete review">${ICON.trash}</button>
      </div>`;
    })
    .join('');

  app.innerHTML = `<div class="page">${head}
    <div class="card table">
      <div class="thead"><span>Date</span><span>Players</span><span>Result</span><span>Accuracy</span><span>Opening</span><span></span></div>
      ${body || '<div class="empty"><p>No games match your search.</p></div>'}
    </div></div>`;

  const input = document.getElementById('q') as HTMLInputElement | null;
  input?.addEventListener('input', () => {
    query = input.value;
    const pos = input.selectionStart;
    render();
    const again = document.getElementById('q') as HTMLInputElement;
    again.focus();
    again.setSelectionRange(pos, pos);
  });

  app.querySelectorAll<HTMLElement>('.trow').forEach((row) => {
    const open = () => (location.href = `review.html?id=${encodeURIComponent(row.dataset.id!)}`);
    row.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).closest('[data-del]')) return;
      open();
    });
    row.addEventListener('keydown', (e) => e.key === 'Enter' && open());
  });
  app.querySelectorAll<HTMLElement>('[data-del]').forEach((b) =>
    b.addEventListener('click', async (e) => {
      e.stopPropagation();
      const ok = await confirmDialog({
        title: 'Delete this review?',
        body: 'The saved analysis for this game will be removed from this device.',
        confirm: 'Delete',
        danger: true,
      });
      if (!ok) return;
      await deleteReview(b.dataset.del!);
      all = all.filter((r) => r.id !== b.dataset.del);
      render();
      toast('Review deleted');
    }),
  );
}
