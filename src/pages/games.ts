import '@fontsource-variable/inter';
import './styles/base.css';
import './page.css';
import { BUDGETS, ENGINE_URL, Engine } from '../engine/engine';
import { EnginePool } from '../engine/pool';
import { analyzeRecord } from '../engine/review-builder';
import { fetchJson } from '../shared/chesscom';
import { cleanOpeningName } from '../shared/game-meta';
import { deleteGame, gameIds, getGame, listMyGames, listOtherGames, putGames, saveReview } from '../shared/db';
import { isMine, withOwner } from '../shared/owner';
import { escapeHtml, formatDate, formatTimeControl, outcomeFor } from '../shared/format';
import { ICON, logoMark } from '../shared/icons';
import { RANGE_LABEL, importGames, rangeStart, type ImportRange } from '../shared/importer';
import {
  getBatchState,
  getImportState,
  getPendingGames,
  getSettings,
  setBatchState,
  setImportState,
  watchGameInProgress,
} from '../shared/storage';
import type { Color, GameEntry, TimeClass } from '../shared/types';
import { blockedHtml, confirmDialog, renderTopbar, toast } from './lib/chrome-ui';

/** My games (the user's own) or Other games (reviewed games of other players). */
const VIEW: 'mine' | 'other' = new URLSearchParams(location.search).get('view') === 'other' ? 'other' : 'mine';
const TITLE = VIEW === 'other' ? 'Other games' : 'My games';
document.title = `${TITLE} · Blundr`;

const app = document.getElementById('app')!;
renderTopbar(VIEW === 'other' ? 'other' : 'games');
app.innerHTML = skeletonHtml();

/** Placeholder rows while the games load. */
function skeletonHtml(): string {
  const t = (w: string, h = 12) => `<span class="sk text" style="width:${w};height:${h}px"></span>`;
  const row = (i: number) => `<div class="trow sk-row" aria-hidden="true" style="opacity:${1 - i * 0.1}">
      ${t('56px')}<span class="sk-players">${t('62%')}${t('48%')}</span>${t('44px', 20)}${t('72px', 16)}<span class="sk-players">${t('70%')}${t('36px', 10)}</span><span></span></div>`;
  return `<div class="page wide" aria-busy="true">
    <div class="page-head"><div><h1>${TITLE}</h1><p>${t('140px', 12)}</p></div></div>
    <div class="filters">${t('220px', 34)}${t('150px', 34)}${t('120px', 34)}</div>
    <div class="card table"><div class="thead"><span>Date</span><span>Players</span><span>Result</span><span>Accuracy</span><span>Opening</span><span></span></div>
    ${Array.from({ length: 8 }, (_, i) => row(i)).join('')}</div></div>`;
}

const PAGE = 100;
const SYNC_EVERY = 60 * 60 * 1000;

let all: GameEntry[] = [];
let shown: GameEntry[] = [];
let rendered = 0;
let started = false;
let blocked = false;
const filters = { q: '', time: 'all' as TimeClass | 'all', result: 'all', status: 'all' };

/* ============================== Boot ============================== */

watchGameInProgress((playing) => {
  if (playing) {
    blocked = true;
    stopBatch(false);
    app.innerHTML = blockedHtml();
  } else if (blocked) {
    location.reload();
  } else if (!started) {
    started = true;
    void boot();
  }
});

async function boot() {
  all = VIEW === 'other' ? await listOtherGames() : await listMyGames();
  renderPage();
  if (VIEW === 'other') return;
  void autoSync();
  const b = await getBatchState();
  if (b.active && !b.paused) void runBatch();
}

/* ============================== Page ============================== */

function countLine(): string {
  if (!all.length) return '';
  const analyzed = all.filter((g) => g.analyzed).length;
  return `${all.length.toLocaleString()} game${all.length === 1 ? '' : 's'} · ${analyzed.toLocaleString()} analyzed`;
}

async function renderPage() {
  const { username } = await getImportState();
  if (!all.length && VIEW === 'other') {
    app.innerHTML = `<div class="page">
      <div class="page-head"><div><h1>Other games</h1></div></div>
      <div class="card empty">
        <div class="mark">${logoMark(56)}</div>
        <h2>No other games yet</h2>
        <p>Open a finished game between other players on Chess.com and click <b>Review this game</b> in the Blundr menu. It shows up here, apart from your own games and stats.</p>
      </div></div>`;
    return;
  }
  if (!all.length) {
    app.innerHTML = `<div class="page">
      <div class="page-head"><div><h1>My games</h1></div></div>
      <div class="card empty">
        <div class="mark">${logoMark(56)}</div>
        <h2>No games yet</h2>
        <p>Import your past games from Chess.com, or finish a game and click <b>Review game</b>.</p>
        <p style="margin-top:20px"><button class="btn primary" id="import">Import games</button></p>
      </div></div>`;
    document.getElementById('import')!.addEventListener('click', openImport);
    return;
  }

  app.innerHTML = `<div class="page wide">
    <div class="page-head">
      <div><h1>${TITLE}</h1><p id="count-line" class="num">${countLine()}</p></div>
      ${
        VIEW === 'mine'
          ? `<div class="head-actions">
        <span class="muted small" id="sync-status"></span>
        ${username ? `<button class="btn" id="sync">${ICON.refresh} Sync new games</button>` : ''}
        <button class="btn" id="analyze-all">Analyze all</button>
        <button class="btn primary" id="import">Import games</button>
      </div>`
          : ''
      }
    </div>
    <div id="batch"></div>
    <div class="filters">
      <label class="search">${ICON.search}<input id="q" placeholder="${VIEW === 'mine' ? 'Search opponent' : 'Search player'}" value="${escapeHtml(filters.q)}"></label>
      ${select('time', [['all', 'All time controls'], ['bullet', 'Bullet'], ['blitz', 'Blitz'], ['rapid', 'Rapid'], ['daily', 'Daily']])}
      ${VIEW === 'mine' ? select('result', [['all', 'All results'], ['win', 'Wins'], ['loss', 'Losses'], ['draw', 'Draws']]) : ''}
      ${select('status', [['all', 'All games'], ['analyzed', 'Analyzed'], ['not', 'Not analyzed']])}
      <span class="muted small num" id="shown-count"></span>
    </div>
    <div class="card table">
      <div class="thead"><span>Date</span><span>Players</span><span>Result</span><span>Accuracy</span><span>Opening</span><span></span></div>
      <div id="rows"></div>
      <div id="sentinel"></div>
    </div>
  </div>`;

  document.getElementById('import')?.addEventListener('click', openImport);
  document.getElementById('sync')?.addEventListener('click', () => void sync(false));
  document.getElementById('analyze-all')?.addEventListener('click', () => void startBatch());
  const q = document.getElementById('q') as HTMLInputElement;
  q.addEventListener('input', () => {
    filters.q = q.value;
    applyFilters();
  });
  for (const key of ['time', 'result', 'status'] as const) {
    const el = document.getElementById(`f-${key}`) as HTMLSelectElement | null;
    el?.addEventListener('change', () => {
      (filters as Record<string, string>)[key] = el!.value;
      applyFilters();
    });
  }
  const rows = document.getElementById('rows')!;
  rows.addEventListener('click', onRowClick);
  rows.addEventListener('keydown', (e) => {
    const row = (e.target as HTMLElement).closest<HTMLElement>('.trow');
    if (row && e.key === 'Enter') openGame(row.dataset.id!);
  });
  new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && renderMore(), { rootMargin: '600px' }).observe(
    document.getElementById('sentinel')!,
  );
  applyFilters();
  if (VIEW === 'mine') void renderBatch();
}

function select(key: string, options: [string, string][]) {
  const value = (filters as Record<string, string>)[key];
  return `<select class="select" id="f-${key}">${options
    .map(([v, l]) => `<option value="${v}" ${v === value ? 'selected' : ''}>${l}</option>`)
    .join('')}</select>`;
}

function opponentName(g: GameEntry): string {
  return g.userColor ? g[g.userColor === 'white' ? 'black' : 'white'].name : `${g.white.name} ${g.black.name}`;
}

function applyFilters() {
  const q = filters.q.trim().toLowerCase();
  shown = all.filter((g) => {
    if (filters.time !== 'all' && g.timeClass !== filters.time) return false;
    if (filters.status === 'analyzed' && !g.analyzed) return false;
    if (filters.status === 'not' && g.analyzed) return false;
    if (filters.result !== 'all' && outcomeFor(g.result, g.userColor) !== filters.result) return false;
    if (q && !opponentName(g).toLowerCase().includes(q)) return false;
    return true;
  });
  rendered = 0;
  document.getElementById('rows')!.innerHTML = shown.length ? '' : '<div class="empty slim"><p>No games match these filters.</p></div>';
  const sc = document.getElementById('shown-count');
  if (sc) sc.textContent = shown.length === all.length ? '' : `${shown.length.toLocaleString()} shown`;
  renderMore();
}

/** Appends the next page of rows; called again as the user scrolls. */
function renderMore() {
  const rows = document.getElementById('rows');
  if (!rows || rendered >= shown.length) return;
  const next = shown.slice(rendered, rendered + PAGE);
  rows.insertAdjacentHTML('beforeend', next.map(rowHtml).join(''));
  rendered += next.length;
}

function resultPill(g: GameEntry) {
  const o = outcomeFor(g.result, g.userColor);
  const text = o === 'win' ? 'Win' : o === 'loss' ? 'Loss' : o === 'draw' ? 'Draw' : g.result === '1/2-1/2' ? '½–½' : g.result;
  return `<span class="pill ${o}">${text}</span>`;
}

function playerLine(g: GameEntry, c: Color) {
  const p = g[c];
  return `<span class="line ${g.userColor === c ? 'me' : ''}"><span class="chipdot ${c}"></span>${escapeHtml(p.name)}${
    p.rating ? `<span class="r num">${p.rating}</span>` : ''
  }</span>`;
}

function rowHtml(g: GameEntry): string {
  const me: Color = g.userColor ?? 'white';
  const opp: Color = me === 'white' ? 'black' : 'white';
  const tc = formatTimeControl(g.timeControl);
  const opening = g.opening ?? cleanOpeningName(g.openingName ?? g.openingFamily) ?? '—';
  const acc = g.analyzed && g.accuracy
    ? `<span class="cell-acc num">${g.accuracy[me].toFixed(1)}<span class="opp">/ ${g.accuracy[opp].toFixed(1)}</span></span>`
    : '<span class="not-analyzed">Not analyzed</span>';
  return `<div class="trow" data-id="${escapeHtml(g.id)}" role="link" tabindex="0">
    <span class="cell-date">${escapeHtml(formatDate(g.endedAt))}</span>
    <span class="cell-players">${playerLine(g, 'white')}${playerLine(g, 'black')}</span>
    <span>${resultPill(g)}</span>
    <span>${acc}</span>
    <span class="cell-open" title="${escapeHtml(opening)}">${escapeHtml(opening)}${tc ? `<span class="tc">${escapeHtml(tc)}</span>` : ''}</span>
    <button class="btn icon ghost del" data-del="${escapeHtml(g.id)}" title="Delete">${ICON.trash}</button>
  </div>`;
}

function refreshRow(id: string) {
  const g = all.find((x) => x.id === id);
  const row = document.querySelector<HTMLElement>(`.trow[data-id="${CSS.escape(id)}"]`);
  if (g && row) row.outerHTML = rowHtml(g);
  const cl = document.getElementById('count-line');
  if (cl) cl.textContent = countLine();
}

function openGame(id: string) {
  location.href = `review.html?id=${encodeURIComponent(id)}`;
}

async function onRowClick(e: MouseEvent) {
  const del = (e.target as HTMLElement).closest<HTMLElement>('[data-del]');
  if (del) {
    e.stopPropagation();
    const ok = await confirmDialog({
      title: 'Delete this game?',
      body: 'The game and its analysis will be removed from this browser.',
      confirm: 'Delete',
      danger: true,
    });
    if (!ok) return;
    await deleteGame(del.dataset.del!);
    all = all.filter((g) => g.id !== del.dataset.del);
    if (!all.length) return renderPage();
    applyFilters();
    document.getElementById('count-line')!.textContent = countLine();
    toast('Game deleted');
    return;
  }
  const row = (e.target as HTMLElement).closest<HTMLElement>('.trow');
  if (row) openGame(row.dataset.id!);
}

/** Adds newly saved games to the list without losing the scroll position. */
function mergeGames(entries: GameEntry[]) {
  const byId = new Map(all.map((g) => [g.id, g]));
  for (const e of entries) {
    const merged = withOwner({ ...byId.get(e.id), ...e });
    if (isMine(merged) === (VIEW === 'mine')) byId.set(e.id, merged);
  }
  all = [...byId.values()].sort((a, b) => b.endedAt - a.endedAt);
}

/* ============================== Import ============================== */

async function guessUsername(): Promise<string> {
  const { username } = await getImportState();
  if (username) return username;
  const withAccount = all.find((g) => g.account);
  if (withAccount?.account) return withAccount.account;
  const pending = Object.values(await getPendingGames()).find((g) => g.account);
  return pending?.account ?? '';
}

async function openImport() {
  const username = await guessUsername();
  let range: ImportRange = '3m';
  const ctrl = new AbortController();
  let running = false;

  const back = document.createElement('div');
  back.className = 'modal-backdrop';
  back.innerHTML = `<div class="modal card import" role="dialog" aria-modal="true">
    <h2>Import games</h2>
    <p>Bring in your past games from Chess.com's public archive.</p>
    <label class="field"><span>Chess.com username</span><input id="imp-user" autocomplete="off" spellcheck="false" placeholder="username" value="${escapeHtml(username)}"></label>
    <div class="field"><span>Period</span><div class="segmented four" id="imp-range">
      ${(Object.keys(RANGE_LABEL) as ImportRange[])
        .map((r) => `<button data-r="${r}" class="${r === range ? 'on' : ''}"><b>${RANGE_LABEL[r]}</b></button>`)
        .join('')}
    </div></div>
    <div class="imp-progress" id="imp-progress" hidden><div class="bar"><i id="imp-bar"></i></div><p class="small muted num" id="imp-text"></p></div>
    <p class="imp-error" id="imp-error" hidden></p>
    <div class="actions"><button class="btn ghost" id="imp-cancel">Cancel</button><button class="btn primary" id="imp-go">Import</button></div>
  </div>`;
  document.body.append(back);
  const $ = <T extends HTMLElement>(id: string) => back.querySelector<T>(`#${id}`)!;
  const input = $<HTMLInputElement>('imp-user');
  input.focus();
  input.select();

  const close = () => {
    ctrl.abort();
    back.remove();
  };
  back.addEventListener('click', (e) => e.target === back && !running && close());
  $('imp-cancel').addEventListener('click', close);
  $('imp-range').addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-r]');
    if (!b || running) return;
    range = b.dataset.r as ImportRange;
    back.querySelectorAll('#imp-range button').forEach((x) => x.classList.toggle('on', x === b));
  });
  input.addEventListener('keydown', (e) => e.key === 'Enter' && $('imp-go').click());

  $('imp-go').addEventListener('click', async () => {
    if (running) return;
    const user = input.value.trim();
    if (!user) return input.focus();
    running = true;
    input.disabled = true;
    $('imp-error').hidden = true;
    $('imp-progress').hidden = false;
    $<HTMLButtonElement>('imp-go').disabled = true;
    $('imp-text').textContent = 'Finding your games…';
    try {
      const res = await importGames({
        username: user,
        since: rangeStart(range),
        knownIds: await gameIds(),
        fetchJson,
        delayMs: 250,
        signal: ctrl.signal,
        onGames: async (games) => {
          await putGames(games);
          mergeGames(games);
          if (document.getElementById('rows')) applyFilters();
        },
        onProgress: (p) => {
          $('imp-bar').style.transform = `scaleX(${p.archive / p.archives})`;
          $('imp-text').textContent = `${p.month} · month ${p.archive} of ${p.archives} · ${p.added.toLocaleString()} new game${p.added === 1 ? '' : 's'}`;
        },
      });
      if (ctrl.signal.aborted) return;
      await setImportState({ username: user.toLowerCase(), lastSyncAt: Date.now() });
      $('imp-bar').style.transform = 'scaleX(1)';
      $('imp-text').textContent =
        res.added || res.skipped
          ? `Imported ${res.added.toLocaleString()} game${res.added === 1 ? '' : 's'}${res.skipped ? ` · ${res.skipped.toLocaleString()} already in My games` : ''}.`
          : 'No games found in this period.';
      $('imp-cancel').hidden = true;
      const go = $<HTMLButtonElement>('imp-go');
      go.disabled = false;
      go.textContent = 'Done';
      go.onclick = () => {
        close();
        void renderPage();
      };
      running = false;
    } catch (e) {
      running = false;
      input.disabled = false;
      $<HTMLButtonElement>('imp-go').disabled = false;
      $('imp-progress').hidden = true;
      $('imp-error').hidden = false;
      $('imp-error').textContent = e instanceof Error ? e.message : String(e);
    }
  });
}

/** Imports games since the last sync. Quiet mode runs on page load, at most once an hour. */
async function sync(quiet: boolean) {
  const state = await getImportState();
  if (!state.username) return;
  const status = document.getElementById('sync-status');
  const btn = document.getElementById('sync') as HTMLButtonElement | null;
  if (btn) btn.disabled = true;
  if (status) status.textContent = 'Syncing…';
  const since = state.lastSyncAt ? state.lastSyncAt - 24 * 3600 * 1000 : rangeStart('3m');
  try {
    const res = await importGames({
      username: state.username,
      since,
      knownIds: await gameIds(),
      fetchJson,
      delayMs: 250,
      onGames: async (games) => {
        await putGames(games);
        mergeGames(games);
      },
    });
    await setImportState({ lastSyncAt: Date.now() });
    if (res.added) await renderPage();
    const s = document.getElementById('sync-status');
    if (s) s.textContent = res.added ? `${res.added} new game${res.added === 1 ? '' : 's'}` : 'Up to date';
    if (!quiet || res.added) toast(res.added ? `Synced ${res.added} new game${res.added === 1 ? '' : 's'}` : 'Already up to date');
  } catch {
    const s = document.getElementById('sync-status');
    if (s) s.textContent = quiet ? '' : 'Sync failed';
  } finally {
    const b = document.getElementById('sync') as HTMLButtonElement | null;
    if (b) b.disabled = false;
  }
}

async function autoSync() {
  const state = await getImportState();
  if (state.username && Date.now() - (state.lastSyncAt ?? 0) > SYNC_EVERY) await sync(true);
}

/* ============================== Analyze all ============================== */

let batchPool: EnginePool | null = null;
let batchSignal = { cancelled: false };
let batchRunning = false;
let batchCurrent: GameEntry | null = null;
const failed = new Set<string>();

/** Half the cores at most, so the computer stays usable. */
const batchWorkers = () => Math.max(1, Math.min(4, Math.floor((navigator.hardwareConcurrency || 2) / 2)));

function nextToAnalyze(): GameEntry | undefined {
  return all.find((g) => !g.analyzed && !failed.has(g.id)); // `all` is newest first
}

async function startBatch() {
  if (!nextToAnalyze()) return toast('Every game is already analyzed');
  await setBatchState({ active: true, paused: false });
  void runBatch();
}

function stopBatch(clear: boolean) {
  batchSignal.cancelled = true;
  batchPool?.terminate();
  batchPool = null;
  if (clear) void setBatchState({ active: false, paused: false }).then(renderBatch);
}

async function runBatch() {
  if (batchRunning) return;
  batchRunning = true;
  void renderBatch();
  try {
    const budget = BUDGETS[(await getSettings()).depth];
    batchPool = new EnginePool(() => new Engine(chrome.runtime.getURL(ENGINE_URL)), batchWorkers());
    await batchPool.init();
    for (;;) {
      const state = await getBatchState();
      if (!state.active || state.paused || !batchPool) break;
      const next = nextToAnalyze();
      if (!next) {
        await setBatchState({ active: false, paused: false });
        toast('All games analyzed');
        break;
      }
      batchCurrent = next;
      batchSignal = { cancelled: false };
      void renderBatch();
      const review = await analyzeRecord(next, batchPool, budget, batchSignal).catch(() => null);
      if (batchSignal.cancelled) break;
      if (!review) {
        failed.add(next.id);
        continue;
      }
      await saveReview(review);
      const entry = await getGame(next.id);
      if (entry) mergeGames([entry]);
      refreshRow(next.id);
    }
  } catch {
    /* engine failed to start; the bar shows the paused state */
  } finally {
    batchCurrent = null;
    batchPool?.terminate();
    batchPool = null;
    batchRunning = false;
    void renderBatch();
  }
}

async function renderBatch() {
  const el = document.getElementById('batch');
  if (!el) return;
  const state = await getBatchState();
  const btn = document.getElementById('analyze-all') as HTMLButtonElement | null;
  if (btn) btn.hidden = state.active;
  if (!state.active) {
    el.innerHTML = '';
    return;
  }
  const analyzed = all.filter((g) => g.analyzed).length;
  const running = state.active && !state.paused;
  const now = batchCurrent ? `vs ${escapeHtml(opponentName(batchCurrent))} · ${escapeHtml(formatDate(batchCurrent.endedAt))}` : running ? 'Starting…' : 'Paused';
  el.innerHTML = `<div class="card batch">
    <div class="batch-main">
      <div class="batch-top"><b>${running ? 'Analyzing in the background' : 'Analysis paused'}</b><span class="num">${analyzed.toLocaleString()} / ${all.length.toLocaleString()} analyzed</span></div>
      <div class="bar"><i style="transform:scaleX(${all.length ? analyzed / all.length : 0})"></i></div>
      <div class="muted small">${now} · ${batchWorkers()} of ${navigator.hardwareConcurrency || '?'} cores</div>
    </div>
    <button class="btn" id="batch-toggle">${running ? `${ICON.pause} Pause` : 'Resume'}</button>
    <button class="btn icon ghost" id="batch-stop" title="Stop">${ICON.close}</button>
  </div>`;
  el.querySelector('#batch-toggle')!.addEventListener('click', async () => {
    if (running) {
      await setBatchState({ active: true, paused: true });
      stopBatch(false);
    } else {
      await setBatchState({ active: true, paused: false });
      void runBatch();
    }
    void renderBatch();
  });
  el.querySelector('#batch-stop')!.addEventListener('click', () => stopBatch(true));
}
