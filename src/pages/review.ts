import '@fontsource-variable/inter';
import 'chessground/assets/chessground.base.css';
import './styles/base.css';
import './review.css';
import { Chessground } from 'chessground';
import type { Api } from 'chessground/api';
import type { Key } from 'chessground/types';
import type { DrawShape } from 'chessground/draw';
import { Chess } from 'chess.js';
import { GameAnalysis } from '../engine/analyzer';
import { BUDGETS, ENGINE_URL, Engine } from '../engine/engine';
import { QuickEval } from '../engine/quick-eval';
import { EnginePool, defaultWorkerCount } from '../engine/pool';
import { CLASS_LABEL, CLASSIFICATIONS, formatEval } from '../shared/analysis';
import { classifyMove, type ClassifyResult } from '../shared/classify';
import { terminalEval, toPositionEval } from '../shared/evaluate';
import { VariationTree, isMain, isPromotion, legalDests, type Cursor, type VarNode } from '../shared/variations';
import { enrichFromApi } from '../shared/chesscom';
import { ensureOwners, getGame, getReview, putGame, saveReview } from '../shared/db';
import { withOwner } from '../shared/owner';
import { entryFromRecord } from '../shared/game-meta';
import { assembleReview, movesFromResults, parseGame, ratingsOf, totals, type ParsedGame } from '../engine/review-builder';
import { escapeHtml, formatDate, formatTimeControl, outcomeFor } from '../shared/format';
import { CLASS_COLOR, ICON, classIcon } from '../shared/icons';
import { clockData, formatClock, isTimeTrouble, keyMoments } from '../shared/moments';
import { getPendingGame, getSettings, knownUsername, putPendingGame, watchGameInProgress } from '../shared/storage';
import { withTrickySetting } from '../shared/tricky';
import type { Classification, Color, GameRecord, MoveReview, PositionEval, Settings, TrickyInfo } from '../shared/types';
import { blockedHtml, renderTopbar } from './lib/chrome-ui';
import { initBoardLook } from './lib/board-look';
import { Sounds, soundForSan } from './lib/sound';
import { wrongLabelUrl } from '../shared/report-link';
import { isBookPosition } from '../shared/openings';

/* ============================== State ============================== */

interface Ply {
  san: string;
  uci: string;
  from: Key;
  to: Key;
  color: Color;
  fenBefore: string;
  fenAfter: string;
  book: boolean;
  captured: boolean;
}

type Tab = 'overview' | 'moves';

const app = document.getElementById('app')!;
const gameId = new URLSearchParams(location.search).get('id');

let settings: Settings;
let game: GameRecord;
let plies: Ply[] = [];
let fens: string[] = [];
let evals: (PositionEval | undefined)[] = [];
/** Moves as analyzed (saved as is) and as shown (Tricky folded into its base class when the setting is off). */
let rawMoves: (MoveReview | undefined)[] = [];
let moves: (MoveReview | undefined)[] = [];
let clocks: ReturnType<typeof clockData>;
let parsed: ParsedGame;
let opening: string | undefined;
let current = 0;
let orientation: Color = 'white';
let tab: Tab = 'overview';
let cg: Api | undefined;
let pool: EnginePool | null = null;
let analysis: GameAnalysis | null = null;
let runToken = 0;
let done = false;
let quickDone = false;
let started = false;
let blocked = false;
let analysisError: string | null = null;
let reviewLabel = 'Normal';
/* Exploring: moves the user plays on the board. */
let tree: VariationTree;
let cursor: Cursor = { main: 0 };
/** Quick-check evals of explored positions, by FEN. */
const fenEvals = new Map<string, PositionEval>();
const varResults = new Map<number, ClassifyResult>();
let quick: QuickEval | null = null;
let checking = -1;
let sounds: Sounds | null = null;

/* ============================== Boot ============================== */

renderTopbar('review');
initBoardLook((next) => {
  if (!settings) return;
  const trickyChanged = next.showTricky !== undefined && next.showTricky !== settings.showTricky;
  settings = { ...settings, ...next };
  sounds?.setEnabled(settings.sounds);
  sounds?.setVolume(settings.soundVolume);
  if (trickyChanged && plies.length) {
    moves = withTrickySetting(rawMoves, settings.showTricky);
    if (quickDone) renderOverview();
    updateMoveCells();
    renderGraph();
    update();
  }
});

void (async () => {
  settings = await getSettings();
  sounds = new Sounds(settings.sounds, settings.soundVolume);
  // Fair play: never run while a game is being played in any Chess.com tab.
  watchGameInProgress((playing) => {
    if (playing) {
      blocked = true;
      stopEngine();
      quick?.terminate();
      quick = null;
      app.innerHTML = blockedHtml();
    } else if (blocked) {
      location.reload();
    } else if (!started) {
      started = true;
      void start();
    }
  });
})();

function stopEngine() {
  runToken++;
  analysis?.cancel();
  analysis = null;
  pool?.terminate();
  pool = null;
}

function showMessage(title: string, body: string) {
  app.innerHTML = `<div class="blocked"><div class="inner"><h1>${escapeHtml(title)}</h1><p>${body}</p>
    <p style="margin-top:20px"><a class="btn" href="games.html">${ICON.games} My games</a></p></div></div>`;
}

/** Placeholder shaped like the review page while the game is read. */
function loadingHtml(): string {
  const line = (w: string, h = 10) => `<span class="sk" style="width:${w};height:${h}px"></span>`;
  return `<div class="loading" aria-busy="true" aria-label="Loading game">
    <div class="sk-stage"><div class="sk-player">${line('160px', 12)}</div><span class="sk sk-board"></span><div class="sk-player">${line('140px', 12)}</div></div>
    <div class="card sk-side">${line('150px', 30)}${line('100%', 64)}${line('100%', 40)}${line('60%', 12)}${line('100%', 92)}${line('80%', 12)}${line('70%', 12)}</div>
  </div>`;
}

async function start() {
  if (!gameId) return showMessage('No game selected', 'Open a game from My games, or finish a game on Chess.com.');
  app.innerHTML = loadingHtml();
  sizeBoard();

  await ensureOwners();
  const saved = await getReview(gameId);
  if (saved) {
    loadGame(saved);
    evals = saved.positions;
    rawMoves = saved.moves;
    moves = withTrickySetting(rawMoves, settings.showTricky);
    opening = saved.opening ?? opening;
    reviewLabel = saved.budget ?? `depth ${saved.depth}`;
    done = true;
    quickDone = true;
    mount();
    return;
  }

  let rec: GameRecord | undefined = (await getGame(gameId)) ?? (await getPendingGame(gameId));
  if (!rec) return showMessage('Game not found', 'It may have been deleted.');
  // "You" only when the user played in this game.
  rec = withOwner(rec, await knownUsername());
  if (rec.source === 'dom') {
    const rich = await Promise.race([enrichFromApi(rec), new Promise<GameRecord>((r) => setTimeout(() => r(rec!), 8000))]);
    if (rich.source === 'api') {
      rec = { ...rich, id: rec.id };
      await putPendingGame(rec, false);
      await putGame(entryFromRecord(rec));
    }
  }
  if (!loadGame(rec)) return showMessage('Could not read this game', 'The move list could not be parsed.');
  mount();
  void analyze();
}

/* ============================== Game parsing ============================== */

function loadGame(rec: GameRecord): boolean {
  const g = parseGame(rec);
  if (!g) return false;
  parsed = g;
  game = rec;
  orientation = rec.userColor ?? 'white';
  fens = g.fens;
  opening = g.opening;
  plies = g.plies.map((p) => ({ ...p, from: p.from as Key, to: p.to as Key }));
  clocks = g.clocks;
  evals = new Array(fens.length).fill(undefined);
  rawMoves = new Array(plies.length).fill(undefined);
  moves = rawMoves;
  tree = new VariationTree(fens, plies);
  return true;
}

/* ============================== Analysis ============================== */

/** Engines for this machine: cores - 1 workers (fewer on low-memory devices). */
async function createPool(): Promise<{ pool: EnginePool; build: string }> {
  const { analysisWorkers } = await chrome.storage.local.get('analysisWorkers');
  const nav = navigator as Navigator & { deviceMemory?: number };
  const size =
    typeof analysisWorkers === 'number' && analysisWorkers > 0
      ? Math.min(8, Math.floor(analysisWorkers))
      : defaultWorkerCount(nav.hardwareConcurrency, nav.deviceMemory);
  const p = new EnginePool(() => new Engine(chrome.runtime.getURL(ENGINE_URL)), size);
  try {
    await p.init();
  } catch (e) {
    p.terminate();
    throw e;
  }
  return { pool: p, build: 'single-threaded' };
}

async function analyze() {
  stopEngine();
  const token = runToken;
  done = false;
  quickDone = false;
  analysisError = null;
  const budget = BUDGETS[settings.depth];
  reviewLabel = budget.label;
  renderOverview();
  update();
  try {
    const created = await createPool();
    if (token !== runToken) return created.pool.terminate();
    pool = created.pool;
    const a = new GameAnalysis(
      fens,
      plies.map((p) => ({ uci: p.uci, color: p.color, fenBefore: p.fenBefore, fenAfter: p.fenAfter, to: p.to, book: p.book, captured: p.captured })),
      ratingsOf(game),
      pool,
      budget,
      scheduleSync,
    );
    analysis = a;
    await a.run();
    if (token !== runToken) return;
    performance.mark('blundr:done', { detail: { ...a.stats, workers: pool.size, build: created.build } });
  } catch (e) {
    if (token !== runToken) return;
    analysisError = e instanceof Error ? e.message : String(e);
    stopEngine();
    renderOverview();
    update();
    return;
  }
  syncFromAnalysis();
  stopEngine();
  await finish();
}

/** Copies the analyzer's state into the page's arrays. */
function syncFromAnalysis() {
  const a = analysis;
  if (!a) return;
  for (let i = 0; i < fens.length; i++) evals[i] = a.evals[i];
  rawMoves = movesFromResults(parsed, a.results);
  moves = withTrickySetting(rawMoves, settings.showTricky);
}

let syncFrame = 0;
let lastOverview = 0;
function scheduleSync() {
  if (syncFrame) return;
  syncFrame = requestAnimationFrame(() => {
    syncFrame = 0;
    const a = analysis;
    if (!a) return;
    syncFromAnalysis();
    if (a.quickDone && !quickDone) {
      quickDone = true;
      performance.mark('blundr:quick', { detail: { ms: a.stats.quickMs } });
      renderOverview();
      renderPlayers();
      lastOverview = performance.now();
    } else if (!quickDone) {
      renderProgress(a.evals.filter(Boolean).length);
    } else if (performance.now() - lastOverview > 600) {
      renderOverview();
      renderPlayers();
      lastOverview = performance.now();
    }
    renderGraph();
    renderClockChart();
    updateMoveCells();
    update();
  });
}

function computeTotals() {
  return totals(fens, evals, moves, ratingsOf(game));
}

async function finish() {
  const review = assembleReview(game, parsed, evals, rawMoves, reviewLabel);
  done = true;
  try {
    await saveReview(review);
  } catch (e) {
    console.error('Blundr: could not save review', e);
  }
  renderOverview();
  renderPlayers();
  renderMoveList();
  renderClockChart();
  update();
}

/* ============================== Layout ============================== */

function mount() {
  const tc = formatTimeControl(game.timeControl);
  document.title = `${game.white.name} vs ${game.black.name} · Blundr`;
  app.innerHTML = `
  <div class="review">
    <section class="stage">
      <div class="player" id="p-top"></div>
      <div class="board-row">
        <div class="evalbar" id="evalbar"><div class="fill"></div><span class="label"></span></div>
        <div class="board-wrap" id="board-wrap"><div id="board" class="board"></div><div class="badge" id="badge"></div><div class="promo cg-wrap" id="promo" hidden></div>
          <div class="board-loading" id="board-loading" hidden><i class="bl-bar" id="board-loading-bar"></i><span class="bl-pill"><span class="spinner"></span><span id="board-loading-text">Analyzing</span></span></div></div>
      </div>
      <div class="player" id="p-bottom"></div>
    </section>
    <aside class="side card">
      <div class="side-head">
        <div class="tabs" role="tablist">
          <button role="tab" data-tab="overview">Overview</button>
          <button role="tab" data-tab="moves">Moves</button>
        </div>
        <span class="refining" id="refining" hidden><span class="dot"></span>Refining…</span>
        <span class="muted small head-meta">${escapeHtml([tc, formatDate(game.endedAt)].filter(Boolean).join(' · '))}</span>
      </div>
      <div class="charts">
        <div class="chart-head"><span>Evaluation</span></div>
        <div class="chart graph" id="graph"></div>
        ${
          clocks
            ? `<div class="chart-head"><span>Time per move</span><span class="legend-mini"><i class="lw"></i>White<i class="lb"></i>Black<i class="lt"></i>Under 30 s</span></div>
        <div class="chart clockchart" id="clockchart"></div>`
            : ''
        }
      </div>
      <div class="tab-body" id="tab-overview">
        <div class="section" id="summary"></div>
        <div class="section" id="moments"></div>
        <div class="section" id="counts"></div>
      </div>
      <div class="tab-body" id="tab-moves">
        <div class="section insight" id="insight"></div>
        <div class="moves" id="moves"></div>
      </div>
      <div class="controls">
        <button class="btn icon ghost" data-go="first" title="First move (Home)">${ICON.first}</button>
        <button class="btn icon ghost" data-go="prev" title="Previous (←)">${ICON.prev}</button>
        <button class="btn icon ghost" data-go="next" title="Next (→)">${ICON.next}</button>
        <button class="btn icon ghost" data-go="last" title="Last move (End)">${ICON.last}</button>
        <span class="sep"></span>
        <button class="btn ghost small-btn back-game" id="back-game" title="Back to the game (Esc)" hidden>Back to game</button>
        <button class="btn icon ghost" id="flip" title="Flip board (F)">${ICON.flip}</button>
      </div>
    </aside>
  </div>`;

  cg = Chessground(document.getElementById('board')!, {
    fen: fens[0],
    orientation,
    coordinates: true,
    animation: { enabled: true, duration: 220 },
    movable: { free: false, showDests: true, events: { after: (orig, dest) => onBoardMove(orig, dest) } },
    // No ghost piece: the origin square is highlighted instead (a ghost could stay behind after a drop).
    draggable: { enabled: true, showGhost: false },
    premovable: { enabled: false },
    selectable: { enabled: true },
    highlight: { lastMove: true, check: true },
    drawable: {
      enabled: false,
      visible: true,
      brushes: { best: { key: 'bb', color: '#26C281', opacity: 0.85, lineWidth: 11 } } as never,
    },
  });

  app.querySelectorAll<HTMLButtonElement>('[data-go]').forEach((b) =>
    b.addEventListener('click', () => {
      const g = b.dataset.go;
      if (g === 'first') go(0);
      else if (g === 'last') go(plies.length);
      else setCursor(g === 'next' ? tree.next(cursor) : tree.prev(cursor));
    }),
  );
  app.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((b) =>
    b.addEventListener('click', () => setTab(b.dataset.tab as Tab)),
  );
  document.getElementById('flip')!.addEventListener('click', flip);
  document.getElementById('back-game')!.addEventListener('click', backToGame);
  document.getElementById('moves')!.addEventListener('click', (e) => {
    const v = (e.target as HTMLElement).closest<HTMLElement>('[data-node]');
    if (v) return setCursor({ node: Number(v.dataset.node) });
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-ply]');
    if (b) go(Number(b.dataset.ply));
  });
  document.getElementById('moments')!.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-ply]');
    if (b) go(Number(b.dataset.ply));
  });
  setupChart('graph');
  if (clocks) setupChart('clockchart');
  // While moves are locked, a press on the board says why nothing moves.
  let nudgeTimer = 0;
  document.getElementById('board-wrap')!.addEventListener('pointerdown', () => {
    if (!boardLocked()) return;
    const el = document.getElementById('board-loading')!;
    el.classList.add('nudge');
    clearTimeout(nudgeTimer);
    nudgeTimer = window.setTimeout(() => el.classList.remove('nudge'), 2200);
  });

  addEventListener('resize', layout);
  addEventListener('keydown', onKey);
  setTab('overview');
  layout();
  renderPlayers();
  renderOverview();
  renderMoveList();
  renderClockChart();
  go(0, false);
}

function setTab(t: Tab) {
  tab = t;
  app.querySelectorAll<HTMLElement>('[data-tab]').forEach((b) => {
    b.classList.toggle('on', b.dataset.tab === t);
    b.setAttribute('aria-selected', String(b.dataset.tab === t));
  });
  document.getElementById('tab-overview')!.hidden = t !== 'overview';
  document.getElementById('tab-moves')!.hidden = t !== 'moves';
  if (t === 'moves') scrollActiveMove();
}

function onKey(e: KeyboardEvent) {
  if (e.target instanceof HTMLInputElement || e.metaKey || e.ctrlKey || e.altKey) return;
  const map: Record<string, () => void> = {
    ArrowLeft: () => setCursor(tree.prev(cursor)),
    ArrowRight: () => setCursor(tree.next(cursor)),
    Escape: () => {
      if (!hidePromo() && !isMain(cursor)) backToGame();
    },
    ArrowUp: () => go(0),
    ArrowDown: () => go(plies.length),
    Home: () => go(0),
    End: () => go(plies.length),
    f: flip,
    F: flip,
  };
  const fn = map[e.key];
  if (fn) {
    e.preventDefault();
    fn();
  }
}

function flip() {
  orientation = orientation === 'white' ? 'black' : 'white';
  cg?.set({ orientation });
  renderPlayers();
  update();
}

const GRAPH_H = 64;
const CLOCK_H = 40;
/** Stacked layout (side panel under the board) below this width. */
const STACK_W = 960;

/** Sizes the board to fill the window next to the side panel (or above it on narrow windows). */
function layout() {
  if (!app.querySelector('.review')) return;
  sizeBoard();
  cg?.redrawAll();
  update();
  renderGraph();
  renderClockChart();
}

/** Sets --board, --side and --pad for the window size. */
function sizeBoard() {
  const W = innerWidth;
  const pad = W < 1200 ? 16 : 24;
  const evalW = 36; // eval bar + gap
  const playersH = 2 * 40;
  let size: number;
  if (W < STACK_W) {
    size = Math.min(W - 2 * pad - evalW, 720);
  } else {
    const side = W >= 1700 ? 420 : W >= 1280 ? 380 : 340;
    document.documentElement.style.setProperty('--side', `${side}px`);
    const availW = W - 2 * pad - 20 - side - evalW;
    const availH = innerHeight - 57 - 2 * pad + 8 - playersH;
    size = Math.min(availW, availH, 1040);
  }
  size = Math.max(288, Math.floor(size / 8) * 8);
  document.documentElement.style.setProperty('--board', `${size}px`);
  document.documentElement.style.setProperty('--pad', `${pad}px`);
}

/* ============================== Rendering ============================== */

function moveLabel(k: number): string {
  const fullmove = Number(plies[k].fenBefore.split(' ')[5]);
  return `${fullmove}${plies[k].color === 'white' ? '.' : '…'} ${plies[k].san}`;
}

function resultText(): string {
  return game.result === '1/2-1/2' ? '½–½' : game.result.replace('-', '–');
}

function renderPlayers() {
  const totals = done ? computeTotals() : null;
  const top: Color = orientation === 'white' ? 'black' : 'white';
  for (const [id, color] of [
    ['p-top', top],
    ['p-bottom', orientation],
  ] as const) {
    const p = game[color];
    const acc = totals ? totals.accuracy[color].toFixed(1) : '';
    document.getElementById(id)!.innerHTML = `
      <span class="piece-chip ${color}"></span>
      <span class="pname">${escapeHtml(p.name)}</span>
      ${p.rating ? `<span class="prating num">${p.rating}</span>` : ''}
      ${game.userColor === color ? '<span class="you">You</span>' : ''}
      <span class="pacc num">${acc ? `<span>Accuracy</span> ${acc}` : ''}</span>`;
  }
}

function renderOverview() {
  const el = document.getElementById('summary');
  if (!el) return;
  const outcome = outcomeFor(game.result, game.userColor);
  const pill =
    outcome === 'unknown' || outcome === 'draw'
      ? `<span class="pill ${outcome}">${resultText()}</span>`
      : `<span class="pill ${outcome}">${outcome === 'win' ? 'Win' : 'Loss'} · ${resultText()}</span>`;
  const head = `<div class="sum-head"><div class="opening">${escapeHtml(opening ?? 'Unknown opening')}</div>${pill}</div>`;
  const moments = document.getElementById('moments')!;
  const countsEl = document.getElementById('counts')!;

  if (analysisError) {
    el.innerHTML = `${head}<div class="error"><p>Analysis stopped: ${escapeHtml(analysisError)}</p><button class="btn" id="retry">${ICON.refresh} Try again</button></div>`;
    el.querySelector('#retry')!.addEventListener('click', () => void analyze());
    moments.innerHTML = '';
    countsEl.innerHTML = '';
    return;
  }
  const refining = document.getElementById('refining');
  if (refining) refining.hidden = done || !quickDone;
  if (!quickDone) {
    el.innerHTML = `${head}
      <div class="progress">
        <div class="progress-top"><span>Analyzing <span class="num" id="prog-count"></span></span></div>
        <div class="bar"><i id="prog-bar"></i></div>
      </div>
      <div class="acc-row sk-acc">${'<div class="acc"><span class="sk text" style="width:70%"></span><span class="sk" style="width:55%;height:28px"></span></div>'.repeat(2)}</div>`;
    moments.innerHTML = `<div class="sec-title">Key moments</div>${'<div class="moment" aria-hidden="true"><span class="sk" style="width:18px;height:18px;border-radius:50%"></span><span class="sk text" style="flex:1;margin-top:3px"></span></div>'.repeat(3)}`;
    countsEl.innerHTML = '';
    return;
  }

  const { accuracy, counts, gameRating } = computeTotals();
  const acc = (c: Color) => `
    <div class="acc ${c}">
      <div class="acc-who"><span class="piece-chip ${c}"></span><span>${escapeHtml(game[c].name)}</span></div>
      <div class="acc-val num">${accuracy[c].toFixed(1)}</div>
      ${gameRating[c] !== undefined ? `<div class="acc-sub" title="Estimated performance rating for this game, from accuracy and rating">Game rating <b class="num">${gameRating[c]}</b></div>` : ''}
    </div>`;
  const rows = CLASSIFICATIONS.map(
    (c) => `<div class="crow ${counts.white[c] + counts.black[c] === 0 ? 'zero' : ''}">
      <span class="num w">${counts.white[c]}</span>
      <span class="cname">${classIcon(c, 16)}<span style="color:${CLASS_COLOR[c]}">${CLASS_LABEL[c]}</span></span>
      <span class="num b">${counts.black[c]}</span></div>`,
  ).join('');
  el.innerHTML = `${head}
    <div class="acc-row">${acc('white')}${acc('black')}</div>`;
  countsEl.innerHTML = `<div class="counts"><div class="counts-head"><span>White</span><span></span><span>Black</span></div>${rows}</div>
    <div class="sum-foot"><span class="muted small">Stockfish 19 · ${escapeHtml(reviewLabel)}</span>
      ${done ? `<button class="btn ghost small-btn" id="rerun" title="Analyze again with your depth setting">${ICON.refresh} Re-analyze</button>` : ''}</div>`;
  countsEl.querySelector('#rerun')?.addEventListener('click', () => {
    // Clear the flags first: the renders below must not total up the evals being cleared.
    done = false;
    quickDone = false;
    evals = evals.map(() => undefined);
    rawMoves = rawMoves.map(() => undefined);
    moves = rawMoves;
    renderMoveList();
    renderPlayers();
    renderGraph();
    renderClockChart();
    update();
    void analyze();
  });

  const km = keyMoments(plies, evals as PositionEval[], moves as MoveReview[]);
  moments.innerHTML = `<div class="sec-title">Key moments</div>${
    km.length
      ? km
          .map((m) => {
            const c = moves[m.k]!.classification;
            return `<button class="moment" data-ply="${m.k + 1}">${classIcon(c, 18)}<span class="mtext">${escapeHtml(m.text)}${
              m.timeTrouble ? ' <span class="tt">Time trouble</span>' : ''
            }</span></button>`;
          })
          .join('')
      : '<p class="muted small">No big swings in this game.</p>'
  }`;
}

/** Moves can't be played on the board until the first pass has evaluated every position. */
function boardLocked(): boolean {
  return !quickDone && !analysisError;
}

function renderProgress(evaluated: number) {
  const n = fens.length;
  const frac = Math.min(1, evaluated / n);
  const text = document.getElementById('board-loading-text');
  if (text) text.textContent = `Moves unlock after the first pass · ${Math.round(frac * 100)}%`;
  const bar = document.getElementById('board-loading-bar');
  if (bar) bar.style.transform = `scaleX(${frac})`;
  const count = document.getElementById('prog-count');
  if (!count) return;
  count.textContent = `${Math.min(evaluated, n)} / ${n}`;
  (document.getElementById('prog-bar') as HTMLElement).style.transform = `scaleX(${Math.min(1, evaluated / n)})`;
}

function renderMoveList() {
  const el = document.getElementById('moves');
  if (!el) return;
  // Variations go under the row of the move they branch from.
  const branchesAfter = (a: number, b: number) => {
    let out = '';
    for (let pos = a + 1; pos <= b + 1; pos++) out += variationsHtml(pos);
    return out;
  };
  let html = variationsHtml(0);
  let rowStart = 0;
  for (let k = 0; k < plies.length; k++) {
    const p = plies[k];
    if (p.color === 'white' || k === 0) {
      if (k > 0) html += '</div>' + branchesAfter(rowStart, k - 1);
      rowStart = k;
      html += `<div class="row"><span class="no num">${p.fenBefore.split(' ')[5]}.</span>`;
      if (p.color === 'black') html += '<span class="mv empty">…</span>';
    }
    html += `<button class="mv" data-ply="${k + 1}"><span class="ic"></span><span class="san">${escapeHtml(p.san)}</span></button>`;
  }
  if (plies.length) html += '</div>' + branchesAfter(rowStart, plies.length - 1);
  if (game.result !== '*')
    html += `<div class="result-row">${resultText()}${game.termination ? `<span>${escapeHtml(game.termination)}</span>` : ''}</div>`;
  el.innerHTML = html || '<div class="muted small" style="padding:12px">No moves</div>';
  updateMoveCells();
}

/** The variations starting from main-line position `pos`, as indented lines (nested ones indented further). */
function variationsHtml(pos: number): string {
  const out: string[] = [];
  const blocks = (ids: number[], depth: number) => {
    for (const id of ids) {
      let line: VarNode[] = [];
      const flush = () => {
        if (line.length) out.push(`<div class="var" style="--d:${depth}">${line.map((n, i) => varMoveHtml(n, i === 0)).join('')}</div>`);
        line = [];
      };
      let n = tree.nodes.get(id);
      while (n) {
        line.push(n);
        const [main, ...alts] = n.children;
        if (alts.length) {
          flush();
          blocks(alts, depth + 1);
        }
        n = main !== undefined ? tree.nodes.get(main) : undefined;
      }
      flush();
    }
  };
  blocks(tree.branches.get(pos) ?? [], 0);
  return out.join('');
}

function varMoveHtml(n: VarNode, first: boolean): string {
  const no = n.color === 'white' ? `${n.moveNo}.` : first ? `${n.moveNo}…` : '';
  return `<button class="mv vmv" data-node="${n.id}"><span class="ic"></span><span class="san">${no ? `<i class="vno num">${no}</i>` : ''}${escapeHtml(n.san)}</span></button>`;
}

function updateMoveCells() {
  document.querySelectorAll<HTMLElement>('#moves .mv[data-node]').forEach((b) => {
    const id = Number(b.dataset.node);
    const cls = varResults.get(id)?.classification;
    const state = cls ?? (checking === id ? 'pending' : '');
    const ic = b.querySelector('.ic')!;
    if (ic.getAttribute('data-c') === state) return;
    ic.setAttribute('data-c', state);
    ic.innerHTML = cls ? classIcon(cls, 14) : state === 'pending' ? '<span class="ic-pending"></span>' : '';
    b.dataset.c = cls ?? '';
  });
  document.querySelectorAll<HTMLElement>('#moves .mv[data-ply]').forEach((b) => {
    const m = moves[Number(b.dataset.ply) - 1];
    const ic = b.querySelector('.ic')!;
    const cls = m?.classification ?? '';
    if (ic.getAttribute('data-c') !== cls) {
      ic.setAttribute('data-c', cls);
      ic.innerHTML = m ? classIcon(m.classification, 14) : '';
      b.dataset.c = cls;
    }
  });
}

function sanLine(fen: string, uciMoves: string[], max = 6): { no: string; san: string }[] {
  const c = new Chess(fen);
  const out: { no: string; san: string }[] = [];
  for (const u of uciMoves.slice(0, max)) {
    const color = c.turn();
    const no = c.moveNumber();
    try {
      const m = c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
      out.push({ no: color === 'w' ? `${no}.` : out.length === 0 ? `${no}…` : '', san: m.san });
    } catch {
      break;
    }
  }
  return out;
}

const PHRASE: Record<Classification, string> = {
  brilliant: 'is brilliant',
  great: 'is a great move',
  tricky: 'is tricky',
  book: 'is a book move',
  best: 'is the best move',
  excellent: 'is excellent',
  good: 'is a good move',
  inaccuracy: 'is an inaccuracy',
  mistake: 'is a mistake',
  miss: 'is a miss',
  blunder: 'is a blunder',
};

const NO_ARROW: Classification[] = ['best', 'book', 'brilliant', 'great'];

function renderInsight() {
  const el = document.getElementById('insight');
  if (!el) return;
  if (!isMain(cursor)) return renderVariationInsight(el, tree.nodes.get(cursor.node)!);
  const ev = evals[current];
  const evalChip = ev ? `<span class="eval-chip num ${ev.win >= 50 ? 'w' : 'b'}">${formatEval(ev)}</span>` : '';
  if (current === 0) {
    el.innerHTML = `<div class="ins-title"><span class="ins-text">Starting position</span>${evalChip}</div>
      <p class="muted small">Use <kbd>←</kbd> <kbd>→</kbd> to step through the game.</p>`;
    return;
  }
  const k = current - 1;
  const p = plies[k];
  const m = moves[k];
  if (!m) {
    el.innerHTML = `<div class="ins-title"><span class="ins-text"><b>${escapeHtml(moveLabel(k))}</b></span>${evalChip}</div>
      <p class="muted small shimmer">Analyzing…</p>`;
    return;
  }
  const pre = evals[k]!;
  const before = m.winBefore ?? (p.color === 'white' ? pre.win : 100 - pre.win);
  const after = before - m.winDrop;
  const meta: string[] = [];
  if (m.classification === 'book') meta.push(escapeHtml(opening ?? 'Opening theory'));
  else if (['good', 'inaccuracy', 'mistake', 'miss', 'blunder'].includes(m.classification))
    meta.push(`Win chance ${Math.round(before)}% → ${Math.round(after)}%`);
  else meta.push(`Win chance ${Math.round(Math.max(before, after))}%`);
  if (m.clockBefore !== undefined) meta.push(`${formatClock(m.timeSpent ?? 0)} spent · ${formatClock(m.clockLeft ?? 0)} left`);

  let body = '';
  if (m.classification === 'tricky' && m.tricky) body = trickyNote(k, m.tricky);
  if (!NO_ARROW.includes(m.classification) && pre.best && pre.best !== p.uci) {
    const line = sanLine(p.fenBefore, pre.pv.length ? pre.pv : [pre.best]);
    if (line.length) {
      body = `<div class="best-line">
        <div class="bl-head">Best was <b>${escapeHtml(line[0].san)}</b><span class="muted num">${formatEval(pre)}</span></div>
        <div class="chips">${line.map((x, i) => `<span class="chip ${i === 0 ? 'first' : ''}">${x.no ? `<i>${x.no}</i>` : ''}${escapeHtml(x.san)}</span>`).join('')}</div>
      </div>`;
    }
  }
  el.innerHTML = `<div class="ins-title" style="--c:${CLASS_COLOR[m.classification]}">
      ${classIcon(m.classification, 22)}
      <span class="ins-text"><b>${escapeHtml(moveLabel(k))}</b> <span class="ccol">${PHRASE[m.classification]}</span></span>${evalChip}
    </div>
    <p class="muted small num ins-meta"><span>${meta.join(' · ')}${isTimeTrouble(m) ? ' <span class="tt">Time trouble</span>' : ''}</span>${
      done ? `<a class="wrong-label" href="${escapeHtml(reportUrl(k, pre))}" target="_blank" rel="noopener noreferrer" title="Report this label on GitHub (opens a pre-filled issue with the position only)">Wrong label?</a>` : ''
    }</p>${body}`;
}

/** "Tricky! Your opponent fell for it." plus the one reply that holds, and the trap. */
function trickyNote(k: number, t: TrickyInfo): string {
  const p = plies[k];
  const opp: Color = p.color === 'white' ? 'black' : 'white';
  const who = game.userColor === p.color ? 'Your opponent' : game.userColor === opp ? 'You' : opp === 'white' ? 'White' : 'Black';
  const reply = sanLine(p.fenAfter, [t.reply], 1)[0]?.san;
  const parts = [reply ? `Only ${escapeHtml(reply)} holds.` : 'Only one reply holds.'];
  if (t.trap && t.trap !== reply) parts.push(`${escapeHtml(t.trap)} looks natural but loses.`);
  const head = t.fell ? `Tricky! ${who} fell for it.` : 'Tricky: hard to answer.';
  return `<p class="tricky-note"><b>${head}</b> ${parts.join(' ')}</p>`;
}

/** Pre-filled GitHub issue for the label of game move k: the position and engine view only, no names. */
function reportUrl(k: number, pre: PositionEval): string {
  const p = plies[k];
  const m = moves[k]!;
  const post = evals[k + 1];
  const best = pre.best ? sanLine(p.fenBefore, [pre.best], 1)[0]?.san : undefined;
  return wrongLabelUrl({
    fen: p.fenBefore,
    move: moveLabel(k),
    uci: p.uci,
    label: CLASS_LABEL[m.classification],
    version: chrome.runtime.getManifest().version,
    depth: reviewLabel,
    engine: [`${formatEval(pre)} → ${post ? formatEval(post) : '?'}`, best ? `best ${best}` : ''].filter(Boolean).join(', '),
    rating: game[p.color].rating,
  });
}

function renderVariationInsight(el: HTMLElement, n: VarNode) {
  const ev = evalAt({ node: n.id });
  const evalChip = ev ? `<span class="eval-chip num ${ev.win >= 50 ? 'w' : 'b'}">${formatEval(ev)}</span>` : '';
  const label = `${n.moveNo}${n.color === 'white' ? '.' : '…'} ${n.san}`;
  const r = varResults.get(n.id);
  const from = tree.root({ node: n.id });
  const origin = from === 0 ? 'the start' : moveLabel(from - 1);
  if (!r) {
    const status = settings.exploreEval ? (checking === n.id ? '<span class="shimmer">Evaluating…</span>' : '') : '';
    el.innerHTML = `<div class="ins-title"><span class="ins-text"><b>${escapeHtml(label)}</b></span>${evalChip}</div>
      <p class="muted small">Variation from ${escapeHtml(origin)}${status ? ` · ${status}` : ''}</p>`;
    return;
  }
  const c = r.classification;
  const meta = ['good', 'inaccuracy', 'mistake', 'miss', 'blunder'].includes(c)
    ? `Win chance ${Math.round(r.winBefore * 100)}% → ${Math.round(r.winAfter * 100)}%`
    : `Win chance ${Math.round(Math.max(r.winBefore, r.winAfter) * 100)}%`;
  const pre = evalAt(n.parent);
  let body = '';
  if (!NO_ARROW.includes(c) && pre?.best && pre.best !== n.uci) {
    const line = sanLine(n.fenBefore, pre.pv.length ? pre.pv : [pre.best], 4);
    if (line.length)
      body = `<div class="best-line"><div class="bl-head">Best was <b>${escapeHtml(line[0].san)}</b><span class="muted num">${formatEval(pre)}</span></div>
        <div class="chips">${line.map((x, i) => `<span class="chip ${i === 0 ? 'first' : ''}">${x.no ? `<i>${x.no}</i>` : ''}${escapeHtml(x.san)}</span>`).join('')}</div></div>`;
  }
  el.innerHTML = `<div class="ins-title" style="--c:${CLASS_COLOR[c]}">${classIcon(c, 22)}
      <span class="ins-text"><b>${escapeHtml(label)}</b> <span class="ccol">${PHRASE[c]}</span></span>${evalChip}</div>
    <p class="muted small num">Variation from ${escapeHtml(origin)} · ${meta}</p>${body}`;
}

function update() {
  if (!cg) return;
  const node = tree.node(cursor);
  const fen = tree.fen(cursor);
  const k = current - 1;
  // The move that led here: a game move or a variation move, with its class and the eval before it.
  let last: { from: Key; to: Key; uci: string } | undefined;
  let cls: Classification | undefined;
  let pre: PositionEval | undefined;
  if (node) {
    last = { from: node.from as Key, to: node.to as Key, uci: node.uci };
    cls = varResults.get(node.id)?.classification;
    pre = evalAt(node.parent);
  } else if (k >= 0) {
    last = { from: plies[k].from, to: plies[k].to, uci: plies[k].uci };
    cls = moves[k]?.classification;
    pre = evals[k];
  }
  const chess = new Chess(fen);
  const turn: Color = chess.turn() === 'w' ? 'white' : 'black';
  const locked = boardLocked();

  const custom = new Map<Key, string>();
  if (last && cls) {
    custom.set(last.from, `cls-${cls} from`);
    custom.set(last.to, `cls-${cls}`);
  }
  cg.set({
    fen,
    turnColor: turn,
    check: chess.inCheck() ? turn : false,
    lastMove: last ? [last.from, last.to] : undefined,
    highlight: { lastMove: !cls, check: true, custom },
    movable: { color: locked ? undefined : turn, dests: locked ? new Map() : (legalDests(fen) as Map<Key, Key[]>) },
  });
  if (locked) cg.selectSquare(null);
  const loading = document.getElementById('board-loading');
  if (loading) loading.hidden = !locked;

  const shapes: DrawShape[] = [];
  if (last && cls && pre?.best && !NO_ARROW.includes(cls) && pre.best !== last.uci) {
    shapes.push({ orig: pre.best.slice(0, 2) as Key, dest: pre.best.slice(2, 4) as Key, brush: 'best' });
  }
  cg.setAutoShapes(shapes);

  renderBadge(last?.to, cls);
  renderEvalBar();
  renderInsight();

  document.querySelectorAll('#moves .mv.active').forEach((b) => b.classList.remove('active'));
  document.querySelector(node ? `#moves .mv[data-node="${node.id}"]` : `#moves .mv[data-ply="${current}"]`)?.classList.add('active');
  const back = document.getElementById('back-game');
  if (back) back.hidden = !node;
  scrollActiveMove();
  updateChartCursors();
}

function scrollActiveMove() {
  const list = document.getElementById('moves');
  if (!list || tab !== 'moves') return;
  const active = list.querySelector<HTMLElement>('.mv.active');
  if (!active) {
    if (current === 0) list.scrollTop = 0;
    return;
  }
  const r = active.getBoundingClientRect();
  const lr = list.getBoundingClientRect();
  if (r.top < lr.top + 4 || r.bottom > lr.bottom - 4) list.scrollTop += r.top - lr.top - lr.height / 2 + r.height / 2;
}

function renderBadge(to?: string, cls?: Classification) {
  const badge = document.getElementById('badge')!;
  if (!to || !cls) {
    badge.innerHTML = '';
    return;
  }
  const size = parseInt(getComputedStyle(document.documentElement).getPropertyValue('--board')) || 560;
  const s = size / 8;
  const file = to.charCodeAt(0) - 97;
  const rank = Number(to[1]) - 1;
  const x = orientation === 'white' ? file * s : (7 - file) * s;
  const y = orientation === 'white' ? (7 - rank) * s : rank * s;
  const d = Math.round(s * 0.42);
  const left = Math.min(x + s - d * 0.62, size - d * 0.85);
  const top = Math.max(y - d * 0.38, -d * 0.2);
  badge.innerHTML = `<div class="badge-icon" style="left:${left}px;top:${top}px;width:${d}px;height:${d}px">${classIcon(cls, d)}</div>`;
}

function renderEvalBar() {
  const bar = document.getElementById('evalbar');
  if (!bar) return;
  const ev = evalAt(cursor);
  const win = ev?.win ?? 50;
  bar.classList.toggle('flipped', orientation === 'black');
  bar.classList.toggle('pending', !ev);
  (bar.querySelector('.fill') as HTMLElement).style.height = `${win}%`;
  const label = bar.querySelector('.label') as HTMLElement;
  label.textContent = ev ? formatEval(ev).replace('+', '') : '';
  label.className = `label ${win >= 50 ? 'on-white' : 'on-black'}`;
}

/* ============================== Charts ============================== */

let hoverPly = -1;

function chartWidth(id: string) {
  return document.getElementById(id)?.clientWidth || 600;
}

function setupChart(id: string) {
  const g = document.getElementById(id)!;
  const plyAt = (e: MouseEvent) => {
    const r = g.getBoundingClientRect();
    const n = Math.max(1, fens.length - 1);
    return Math.max(0, Math.min(n, Math.round(((e.clientX - r.left) / r.width) * n)));
  };
  g.addEventListener('mousemove', (e) => {
    hoverPly = plyAt(e);
    updateChartCursors(id);
  });
  g.addEventListener('mouseleave', () => {
    hoverPly = -1;
    updateChartCursors();
  });
  g.addEventListener('click', (e) => go(plyAt(e)));
}

const cursorLines = (H: number) =>
  `<line class="cursor" y1="0" y2="${H}" stroke="#fff" stroke-opacity="0.85" stroke-width="1.5"/><line class="hover" y1="0" y2="${H}" stroke="#fff" stroke-opacity="0.35" stroke-width="1" visibility="hidden"/>`;

function renderGraph() {
  const g = document.getElementById('graph');
  if (!g) return;
  const W = chartWidth('graph');
  const H = GRAPH_H;
  const n = Math.max(1, fens.length - 1);
  const x = (i: number) => (i / n) * W;
  const y = (win: number) => (1 - win / 100) * (H - 4) + 2;
  let line = '';
  let last = -1;
  for (let i = 0; i < fens.length; i++) {
    const e = evals[i];
    if (!e) break;
    line += `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(e.win).toFixed(1)}`;
    last = i;
  }
  const area = last >= 0 ? `${line}L${x(last).toFixed(1)},${H}L0,${H}Z` : '';
  const dots = moves
    .map((m, k) => {
      if (!m || !['inaccuracy', 'mistake', 'miss', 'blunder', 'brilliant', 'great', 'tricky'].includes(m.classification)) return '';
      const e = evals[k + 1]!;
      return `<circle cx="${x(k + 1)}" cy="${y(e.win)}" r="3.5" fill="${CLASS_COLOR[m.classification]}" stroke="#15151c" stroke-width="1.5"/>`;
    })
    .join('');
  g.innerHTML = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
    <rect width="${W}" height="${H}" fill="#2b2b2f"/>
    ${area ? `<path d="${area}" fill="#e6e6e9"/>` : ''}
    <line x1="0" x2="${W}" y1="${H / 2}" y2="${H / 2}" stroke="#8a8a93" stroke-opacity="0.35" stroke-dasharray="3 4"/>
    ${line ? `<path d="${line}" fill="none" stroke="#bdbdc3" stroke-width="1.25"/>` : ''}
    ${dots}${cursorLines(H)}
  </svg><div class="chart-tip"></div>`;
  updateChartCursors();
}

function renderClockChart() {
  const g = document.getElementById('clockchart');
  if (!g || !clocks) return;
  const W = chartWidth('clockchart');
  const H = CLOCK_H;
  const n = Math.max(1, fens.length - 1);
  const spent = clocks.map((c) => c.spent);
  const sorted = [...spent].sort((a, b) => a - b);
  const cap = Math.max(1, sorted[Math.floor(sorted.length * 0.95)] ?? 1);
  const mid = H / 2;
  const bw = Math.max(1.5, Math.min(6, (W / n) * 0.6));
  const bars = clocks
    .map((c, k) => {
      const h = Math.max(1, (Math.min(c.spent, cap) / cap) * (mid - 3));
      const cx = ((k + 1) / n) * W;
      const white = plies[k].color === 'white';
      const m = moves[k];
      const tt = m && isTimeTrouble(m);
      const fill = tt ? CLASS_COLOR.blunder : white ? '#d9d9e3' : '#6d6d80';
      return `<rect x="${(cx - bw / 2).toFixed(1)}" y="${(white ? mid - h : mid).toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" rx="1" fill="${fill}"/>${
        tt ? `<circle cx="${cx.toFixed(1)}" cy="${white ? 4 : H - 4}" r="2.5" fill="${CLASS_COLOR.blunder}"/>` : ''
      }`;
    })
    .join('');
  g.innerHTML = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
    <rect width="${W}" height="${H}" fill="#1b1b1e"/>
    <line x1="0" x2="${W}" y1="${mid}" y2="${mid}" stroke="#fff" stroke-opacity="0.08"/>
    ${bars}${cursorLines(H)}
  </svg><div class="chart-tip"></div>`;
  updateChartCursors();
}

function updateChartCursors(hoverIn?: string) {
  const n = Math.max(1, fens.length - 1);
  for (const id of ['graph', 'clockchart']) {
    const g = document.getElementById(id);
    const svg = g?.querySelector('svg');
    if (!g || !svg) continue;
    const W = g.clientWidth || 600;
    const cx = String((current / n) * W);
    const cur = svg.querySelector('.cursor')!;
    cur.setAttribute('x1', cx);
    cur.setAttribute('x2', cx);
    const hov = svg.querySelector('.hover')!;
    const tip = g.querySelector<HTMLElement>('.chart-tip')!;
    if (hoverPly < 0) {
      hov.setAttribute('visibility', 'hidden');
      tip.style.opacity = '0';
      continue;
    }
    const hx = (hoverPly / n) * W;
    hov.setAttribute('visibility', 'visible');
    hov.setAttribute('x1', String(hx));
    hov.setAttribute('x2', String(hx));
    if (id !== hoverIn) {
      tip.style.opacity = '0';
      continue;
    }
    let text = hoverPly === 0 ? 'Start' : escapeHtml(moveLabel(hoverPly - 1));
    if (id === 'graph') {
      const ev = evals[hoverPly];
      if (ev) text += ` <span class="num">${formatEval(ev)}</span>`;
    } else if (hoverPly > 0 && clocks) {
      const c = clocks[hoverPly - 1];
      text += ` <span class="num">${formatClock(c.spent)} · ${formatClock(c.left)} left</span>`;
    }
    tip.innerHTML = text;
    tip.style.opacity = '1';
    tip.style.left = `${Math.max(60, Math.min(W - 60, hx))}px`;
  }
}

/* ============================== Navigation ============================== */

function go(ply: number, showMoves = true) {
  setCursor({ main: Math.max(0, Math.min(plies.length, ply)) }, showMoves);
}

function setCursor(c: Cursor, showMoves = true) {
  hidePromo();
  cg?.selectSquare(null);
  const prev = cursor;
  cursor = c;
  current = isMain(c) ? c.main : tree.root(c);
  if (showMoves && tab !== 'moves') setTab('moves');
  update();
  playMoveSound(prev, c);
}

const sameCursor = (a: Cursor, b: Cursor) => (isMain(a) && isMain(b) ? a.main === b.main : !isMain(a) && !isMain(b) && a.node === b.node);

/** SAN of the move that led to a position, if any. */
function sanAt(c: Cursor): string | undefined {
  if (!isMain(c)) return tree.nodes.get(c.node)?.san;
  return c.main > 0 ? plies[c.main - 1].san : undefined;
}

/** Stepping forward or jumping plays the move arrived at; stepping back plays the move taken back. */
function playMoveSound(prev: Cursor, next: Cursor) {
  if (!sounds?.enabled || sameCursor(prev, next)) return;
  const back = sameCursor(tree.prev(prev), next);
  const san = back ? sanAt(prev) : sanAt(next);
  if (!san) return;
  sounds.play(soundForSan(san));
  if (back) return;
  const gameEnd = isMain(next) ? next.main === plies.length && game.result !== '*' : new Chess(tree.fen(next)).isGameOver();
  if (gameEnd) sounds.play('end', 180);
}

function backToGame() {
  go(tree.root(cursor));
}

/* ============================== Exploring ============================== */

/** The best eval we have for a position: the game analysis, a quick check, or a finished game. */
function evalAt(c: Cursor): PositionEval | undefined {
  const fen = tree.fen(c);
  if (isMain(c) && evals[c.main]) return evals[c.main];
  return fenEvals.get(fen) ?? cachedTerminal(fen);
}

function cachedTerminal(fen: string): PositionEval | undefined {
  const t = terminalEval(fen);
  if (t) fenEvals.set(fen, t);
  return t ?? undefined;
}

function onBoardMove(orig: Key, dest: Key) {
  const fen = tree.fen(cursor);
  if (isPromotion(fen, orig, dest)) return showPromo(orig, dest);
  playMove(orig + dest);
}

function playMove(uci: string) {
  const next = tree.play(cursor, uci);
  if (!next) return update();
  const isNew = !isMain(next) && !document.querySelector(`#moves [data-node="${next.node}"]`);
  if (isNew) renderMoveList();
  setCursor(next);
  if (isMain(next)) quick?.cancel();
  else void checkNode(next.node);
}

/** Quick engine check of a variation move. Never blocks: a newer move cancels it. */
async function checkNode(id: number) {
  if (varResults.has(id)) return;
  if (!settings.exploreEval) return quick?.cancel();
  const n = tree.nodes.get(id)!;
  const need = [n.parent, { node: id } as Cursor].filter((c) => !evalAt(c)).map((c) => tree.fen(c));
  if (!need.length) return classifyExplored();
  quick ??= new QuickEval(() => new Engine(chrome.runtime.getURL(ENGINE_URL)));
  checking = id;
  updateMoveCells();
  if (!isMain(cursor) && cursor.node === id) renderInsight();
  const res = await quick.evaluate(need);
  if (checking === id) checking = -1;
  if (!res || blocked) return updateMoveCells();
  need.forEach((fen, i) => fenEvals.set(fen, toPositionEval(fen, res[i])));
  classifyExplored();
}

/** Classifies every variation move whose positions are evaluated now. */
function classifyExplored() {
  for (const n of tree.nodes.values()) {
    if (varResults.has(n.id)) continue;
    const pre = evalAt(n.parent);
    const post = evalAt({ node: n.id });
    if (!pre || !post) continue;
    const before = isMain(n.parent) ? (n.parent.main > 0 ? ({ main: n.parent.main - 1 } as Cursor) : undefined) : tree.prev(n.parent);
    const last = isMain(n.parent) ? plies[n.parent.main - 1] : tree.nodes.get(n.parent.node);
    varResults.set(
      n.id,
      classifyMove({
        fenBefore: n.fenBefore,
        uci: n.uci,
        mover: n.color,
        pre,
        post,
        prev: before ? evalAt(before) : undefined,
        isBook: isBookPosition(n.fen),
        rating: game[n.color].rating,
        lastMove: last ? { to: last.to, captured: last.captured } : undefined,
      }),
    );
  }
  updateMoveCells();
  update();
}

/* Promotion picker */

let promoMove: { from: string; to: string } | null = null;

function showPromo(from: string, to: string) {
  const el = document.getElementById('promo')!;
  const color = new Chess(tree.fen(cursor)).turn() === 'w' ? 'white' : 'black';
  const file = to.charCodeAt(0) - 97;
  const col = orientation === 'white' ? file : 7 - file;
  const top = (orientation === 'white') === (color === 'white');
  promoMove = { from, to };
  el.innerHTML = `<div class="promo-col" style="left:${col * 12.5}%;${top ? 'top:0' : 'bottom:0;flex-direction:column-reverse'}">
    ${(['q', 'n', 'r', 'b'] as const)
      .map((r) => `<button data-promo="${r}" title="${{ q: 'Queen', n: 'Knight', r: 'Rook', b: 'Bishop' }[r]}"><piece class="${{ q: 'queen', n: 'knight', r: 'rook', b: 'bishop' }[r]} ${color}"></piece></button>`)
      .join('')}</div>`;
  el.hidden = false;
  el.onclick = (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-promo]');
    const m = promoMove;
    hidePromo();
    if (b && m) playMove(m.from + m.to + b.dataset.promo);
    else update();
  };
}

/** Closes the picker; true if it was open. */
function hidePromo(): boolean {
  const el = document.getElementById('promo');
  if (!el || el.hidden) return false;
  el.hidden = true;
  promoMove = null;
  return true;
}
