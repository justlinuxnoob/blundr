import '@fontsource-variable/inter';
import 'chessground/assets/chessground.base.css';
import 'chessground/assets/chessground.cburnett.css';
import './styles/base.css';
import './review.css';
import { Chessground } from 'chessground';
import type { Api } from 'chessground/api';
import type { Key } from 'chessground/types';
import type { DrawShape } from 'chessground/draw';
import { Chess } from 'chess.js';
import { Engine, DEPTHS } from '../engine/engine';
import {
  CLASS_LABEL,
  CLASSIFICATIONS,
  classify,
  emptyCounts,
  formatEval,
  gameAccuracy,
  moveAccuracy,
  winFromScore,
} from '../shared/analysis';
import { enrichFromApi } from '../shared/chesscom';
import { getReview, putReview } from '../shared/db';
import { escapeHtml, formatDate, formatTimeControl, outcomeFor } from '../shared/format';
import { CLASS_COLOR, ICON, classIcon } from '../shared/icons';
import { lookupBook } from '../shared/openings';
import { getPendingGame, getSettings, putPendingGame, watchGameInProgress } from '../shared/storage';
import type {
  Classification,
  Color,
  GameRecord,
  MoveReview,
  PositionEval,
  SavedReview,
  Settings,
} from '../shared/types';
import { blockedHtml, renderTopbar } from './lib/chrome-ui';
import { applyBoardTheme } from './lib/themes';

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
  forced: boolean;
}

const app = document.getElementById('app')!;
const gameId = new URLSearchParams(location.search).get('id');

let settings: Settings;
let game: GameRecord;
let plies: Ply[] = [];
let fens: string[] = [];
let evals: (PositionEval | undefined)[] = [];
let moves: (MoveReview | undefined)[] = [];
let opening: string | undefined;
let current = 0;
let orientation: Color = 'white';
let cg: Api | undefined;
let engine: Engine | null = null;
let runToken = 0;
let done = false;
let started = false;
let blocked = false;
let analysisError: string | null = null;
let analyzeStart = 0;

/* ============================== Boot ============================== */

renderTopbar('review');

void (async () => {
  settings = await getSettings();
  applyBoardTheme(settings.boardTheme);
  // Fair play: never run while a game is being played in any Chess.com tab.
  watchGameInProgress((playing) => {
    if (playing) {
      blocked = true;
      stopEngine();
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
  engine?.terminate();
  engine = null;
}

function showMessage(title: string, body: string) {
  app.innerHTML = `<div class="blocked"><div class="inner"><h1>${escapeHtml(title)}</h1><p>${body}</p>
    <p style="margin-top:20px"><a class="btn" href="games.html">${ICON.games} My games</a></p></div></div>`;
}

async function start() {
  if (!gameId) return showMessage('No game selected', 'Open a game from My games, or finish a game on Chess.com.');
  app.innerHTML = `<div class="loading"><div class="spinner"></div>Loading game</div>`;

  const saved = await getReview(gameId);
  if (saved) {
    loadGame(saved);
    applySaved(saved);
    mount();
    return;
  }

  let rec = await getPendingGame(gameId);
  if (!rec) return showMessage('Game not found', 'It may have been deleted. Your saved reviews are in My games.');
  if (rec.source === 'dom') {
    const rich = await Promise.race([enrichFromApi(rec), new Promise<GameRecord>((r) => setTimeout(() => r(rec!), 8000))]);
    if (rich.source === 'api') {
      rec = { ...rich, id: rec.id };
      await putPendingGame(rec, false);
    }
  }
  if (!loadGame(rec)) return showMessage('Could not read this game', 'The move list could not be parsed.');
  mount();
  void analyze();
}

/* ============================== Game parsing ============================== */

function loadGame(rec: GameRecord): boolean {
  const chess = new Chess();
  try {
    chess.loadPgn(rec.pgn);
  } catch {
    return false;
  }
  const hist = chess.history({ verbose: true });
  game = rec;
  orientation = rec.userColor ?? 'white';
  fens = [hist[0]?.before ?? chess.fen(), ...hist.map((m) => m.after)];
  let inBook = true;
  plies = hist.map((m) => {
    const bookName = inBook ? lookupBook(m.after) : undefined;
    inBook = !!bookName;
    if (bookName) opening = bookName;
    return {
      san: m.san,
      uci: m.lan,
      from: m.from as Key,
      to: m.to as Key,
      color: m.color === 'w' ? 'white' : 'black',
      fenBefore: m.before,
      fenAfter: m.after,
      book: !!bookName,
      forced: new Chess(m.before).moves().length === 1,
    };
  });
  evals = new Array(fens.length).fill(undefined);
  moves = new Array(plies.length).fill(undefined);
  return true;
}

function applySaved(r: SavedReview) {
  evals = r.positions;
  moves = r.moves;
  opening = r.opening ?? opening;
  done = true;
}

/* ============================== Analysis ============================== */

function terminalEval(fen: string): PositionEval | null {
  const c = new Chess(fen);
  if (c.isCheckmate()) return { win: c.turn() === 'w' ? 0 : 100, mate: 0, pv: [], depth: 0, terminal: 'checkmate' };
  if (c.isStalemate()) return { win: 50, cp: 0, pv: [], depth: 0, terminal: 'stalemate' };
  if (c.isInsufficientMaterial()) return { win: 50, cp: 0, pv: [], depth: 0, terminal: 'draw' };
  return null;
}

async function analyze() {
  const token = ++runToken;
  done = false;
  analysisError = null;
  analyzeStart = performance.now();
  renderSummary();
  const { depth, ms } = DEPTHS[settings.depth];
  try {
    engine = new Engine(chrome.runtime.getURL('engine/stockfish-19-lite-single.js'));
    await engine.init();
    await engine.newGame();
    for (let i = 0; i < fens.length; i++) {
      if (token !== runToken) return;
      let ev = terminalEval(fens[i]);
      if (!ev) {
        const r = await engine.analyze(fens[i], depth, ms);
        if (token !== runToken) return;
        const sign = fens[i].split(' ')[1] === 'w' ? 1 : -1;
        const cp = r.cp !== undefined ? r.cp * sign : undefined;
        const mate = r.mate !== undefined ? r.mate * sign : undefined;
        ev = { win: winFromScore(cp, mate), cp, mate, best: r.best, pv: r.pv.slice(0, 10), depth: r.depth };
      }
      evals[i] = ev;
      if (i > 0) classifyMove(i - 1);
      onProgress(i);
    }
  } catch (e) {
    if (token !== runToken) return;
    analysisError = e instanceof Error ? e.message : String(e);
    stopEngine();
    renderSummary();
    return;
  }
  stopEngine();
  await finish();
}

function classifyMove(k: number) {
  const pre = evals[k]!;
  const post = evals[k + 1]!;
  const p = plies[k];
  const before = p.color === 'white' ? pre.win : 100 - pre.win;
  const after = p.color === 'white' ? post.win : 100 - post.win;
  const winDrop = Math.max(0, before - after);
  moves[k] = {
    ply: k + 1,
    color: p.color,
    san: p.san,
    uci: p.uci,
    fenBefore: p.fenBefore,
    fenAfter: p.fenAfter,
    winDrop,
    accuracy: moveAccuracy(before, after),
    classification: classify({ winDrop, isBest: pre.best === p.uci, isBook: p.book, forced: p.forced }),
  };
}

function computeTotals() {
  const firstMover: Color = fens[0].split(' ')[1] === 'w' ? 'white' : 'black';
  const accuracy = gameAccuracy(
    evals.map((e) => e!.win),
    firstMover,
  );
  const counts = { white: emptyCounts(), black: emptyCounts() };
  for (const m of moves) if (m) counts[m.color][m.classification]++;
  return { accuracy, counts };
}

async function finish() {
  const { accuracy, counts } = computeTotals();
  const review: SavedReview = {
    ...game,
    reviewedAt: Date.now(),
    depth: DEPTHS[settings.depth].depth,
    startFen: fens[0],
    positions: evals as PositionEval[],
    moves: moves as MoveReview[],
    accuracy,
    counts,
    opening,
  };
  done = true;
  try {
    await putReview(review);
  } catch (e) {
    console.error('Afterboard: could not save review', e);
  }
  renderSummary();
  renderPlayers();
  renderMoveList();
  update();
}

let progressFrame = 0;
function onProgress(i: number) {
  if (progressFrame) return;
  progressFrame = requestAnimationFrame(() => {
    progressFrame = 0;
    renderProgress(i);
    renderGraph();
    updateMoveCells();
    if (Math.abs(i - current) <= 1) update();
  });
}

/* ============================== Layout ============================== */

function mount() {
  const tc = formatTimeControl(game.timeControl);
  document.title = `${game.white.name} vs ${game.black.name} · Afterboard`;
  app.innerHTML = `
  <div class="review">
    <section class="stage">
      <div class="player" id="p-top"></div>
      <div class="board-row">
        <div class="evalbar" id="evalbar"><div class="fill"></div><span class="label"></span></div>
        <div class="board-wrap" id="board-wrap"><div id="board" class="board"></div><div class="badge" id="badge"></div></div>
      </div>
      <div class="player" id="p-bottom"></div>
      <div class="graph" id="graph" title="Click to jump to a move"></div>
      <div class="controls">
        <button class="btn icon ghost" data-go="first" title="First move (Home)">${ICON.first}</button>
        <button class="btn icon ghost" data-go="prev" title="Previous (←)">${ICON.prev}</button>
        <button class="btn icon ghost" data-go="next" title="Next (→)">${ICON.next}</button>
        <button class="btn icon ghost" data-go="last" title="Last move (End)">${ICON.last}</button>
        <span class="sep"></span>
        <button class="btn ghost" id="flip" title="Flip board (F)">${ICON.flip}<span>Flip</span></button>
      </div>
    </section>
    <aside class="side">
      <div class="card summary" id="summary"></div>
      <div class="card insight" id="insight"></div>
      <div class="card moves-card">
        <div class="moves-head"><span>Moves</span><span class="muted">${escapeHtml(
          [tc, formatDate(game.endedAt)].filter(Boolean).join(' · '),
        )}</span></div>
        <div class="moves" id="moves"></div>
      </div>
    </aside>
  </div>`;

  cg = Chessground(document.getElementById('board')!, {
    fen: fens[0],
    orientation,
    viewOnly: true,
    coordinates: true,
    animation: { enabled: true, duration: 180 },
    highlight: { lastMove: true, check: true },
    drawable: {
      enabled: false,
      visible: true,
      brushes: {
        best: { key: 'ab', color: '#26C281', opacity: 0.85, lineWidth: 11 },
      } as never,
    },
  });

  app.querySelectorAll<HTMLButtonElement>('[data-go]').forEach((b) =>
    b.addEventListener('click', () => {
      const g = b.dataset.go;
      go(g === 'first' ? 0 : g === 'last' ? plies.length : current + (g === 'next' ? 1 : -1));
    }),
  );
  document.getElementById('flip')!.addEventListener('click', flip);
  document.getElementById('moves')!.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-ply]');
    if (b) go(Number(b.dataset.ply));
  });
  setupGraph();

  addEventListener('resize', layout);
  addEventListener('keydown', onKey);
  layout();
  renderPlayers();
  renderSummary();
  renderMoveList();
  go(0);
}

function onKey(e: KeyboardEvent) {
  if (e.target instanceof HTMLInputElement || e.metaKey || e.ctrlKey || e.altKey) return;
  const map: Record<string, () => void> = {
    ArrowLeft: () => go(current - 1),
    ArrowRight: () => go(current + 1),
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

function layout() {
  const stage = app.querySelector<HTMLElement>('.stage');
  if (!stage) return;
  const reservedH = 56 + 48 + 2 * 44 + 96 + 52 + 16;
  const availH = innerHeight - reservedH;
  const availW = stage.clientWidth - 34;
  const size = Math.max(288, Math.floor(Math.min(availH, availW, 860) / 8) * 8);
  document.documentElement.style.setProperty('--board', `${size}px`);
  cg?.redrawAll();
  update();
  renderGraph();
}

/* ============================== Rendering ============================== */

function moveNumber(k: number): string {
  // k = ply index (0-based) of the move.
  const fullmove = Number(plies[k].fenBefore.split(' ')[5]);
  return plies[k].color === 'white' ? `${fullmove}.` : `${fullmove}…`;
}

function renderPlayers() {
  const totals = done ? computeTotals() : null;
  const top: Color = orientation === 'white' ? 'black' : 'white';
  const bottom: Color = orientation;
  for (const [id, color] of [
    ['p-top', top],
    ['p-bottom', bottom],
  ] as const) {
    const p = game[color];
    const acc = totals ? totals.accuracy[color].toFixed(1) : '';
    const isYou = game.userColor === color;
    document.getElementById(id)!.innerHTML = `
      <span class="piece-chip ${color}"></span>
      <span class="pname">${escapeHtml(p.name)}</span>
      ${p.rating ? `<span class="prating num">${p.rating}</span>` : ''}
      ${isYou ? '<span class="you">You</span>' : ''}
      <span class="pacc num">${acc ? `<span>Accuracy</span> ${acc}` : ''}</span>`;
  }
}

function renderSummary() {
  const el = document.getElementById('summary');
  if (!el) return;
  const outcome = outcomeFor(game.result, game.userColor);
  const resultText = game.result === '1/2-1/2' ? '½–½' : game.result.replace('-', '–');
  const head = `
    <div class="sum-head">
      <div class="sum-title">
        <div class="eyebrow">Game review</div>
        <div class="opening">${escapeHtml(opening ?? 'Opening')}</div>
      </div>
      <span class="pill ${outcome}">${outcome === 'unknown' ? resultText : `${outcome[0].toUpperCase()}${outcome.slice(1)} · ${resultText}`}</span>
    </div>`;

  if (analysisError) {
    el.innerHTML = `${head}<div class="error"><p>Analysis stopped: ${escapeHtml(analysisError)}</p><button class="btn" id="retry">${ICON.refresh} Try again</button></div>`;
    el.querySelector('#retry')!.addEventListener('click', () => void analyze());
    return;
  }
  if (!done) {
    el.innerHTML = `${head}
      <div class="progress">
        <div class="progress-top"><span>Analyzing <span class="num" id="prog-count">0 / ${fens.length}</span></span><span class="muted num" id="prog-eta"></span></div>
        <div class="bar"><i id="prog-bar"></i></div>
        <div class="muted small">Stockfish 19 · ${DEPTHS[settings.depth].label} (depth ${DEPTHS[settings.depth].depth}) · on this device</div>
      </div>`;
    return;
  }

  const { accuracy, counts } = computeTotals();
  const acc = (c: Color) => `
    <div class="acc ${c}">
      <div class="acc-who"><span class="piece-chip ${c}"></span><span>${escapeHtml(game[c].name)}</span></div>
      <div class="acc-val num">${accuracy[c].toFixed(1)}</div>
      <div class="acc-label">Accuracy</div>
    </div>`;
  const rows = CLASSIFICATIONS.map(
    (c) => `<div class="crow ${counts.white[c] + counts.black[c] === 0 ? 'zero' : ''}">
      <span class="num w">${counts.white[c]}</span>
      <span class="cname">${classIcon(c, 16)}<span style="color:${CLASS_COLOR[c]}">${CLASS_LABEL[c]}</span></span>
      <span class="num b">${counts.black[c]}</span></div>`,
  ).join('');
  el.innerHTML = `${head}
    <div class="acc-row">${acc('white')}${acc('black')}</div>
    <div class="counts">${rows}</div>
    <div class="sum-foot"><span class="muted small">Stockfish 19 · depth ${(game as SavedReview).depth ?? DEPTHS[settings.depth].depth}</span>
      <button class="btn ghost small-btn" id="rerun" title="Analyze again with your current depth setting">${ICON.refresh} Re-analyze</button></div>`;
  el.querySelector('#rerun')!.addEventListener('click', () => {
    evals = evals.map(() => undefined);
    moves = moves.map(() => undefined);
    renderMoveList();
    renderPlayers();
    renderGraph();
    update();
    void analyze();
  });
}

function renderProgress(i: number) {
  const n = fens.length;
  const count = document.getElementById('prog-count');
  if (!count) return;
  count.textContent = `${i + 1} / ${n}`;
  (document.getElementById('prog-bar') as HTMLElement).style.transform = `scaleX(${(i + 1) / n})`;
  const elapsed = performance.now() - analyzeStart;
  const remaining = (elapsed / (i + 1)) * (n - i - 1);
  document.getElementById('prog-eta')!.textContent = i > 2 && remaining > 1500 ? `~${Math.ceil(remaining / 1000)}s left` : '';
}

function renderMoveList() {
  const el = document.getElementById('moves');
  if (!el) return;
  let html = '';
  for (let k = 0; k < plies.length; k++) {
    const p = plies[k];
    if (p.color === 'white' || k === 0) {
      if (k > 0) html += '</div>';
      html += `<div class="row"><span class="no num">${p.fenBefore.split(' ')[5]}.</span>`;
      if (p.color === 'black') html += '<span class="mv empty">…</span>';
    }
    html += `<button class="mv" data-ply="${k + 1}"><span class="ic"></span><span class="san">${escapeHtml(p.san)}</span></button>`;
  }
  if (plies.length) html += '</div>';
  if (game.result !== '*') html += `<div class="result-row">${game.result === '1/2-1/2' ? '½–½' : game.result.replace('-', '–')}${game.termination ? `<span>${escapeHtml(game.termination)}</span>` : ''}</div>`;
  el.innerHTML = html || '<div class="muted small" style="padding:12px">No moves</div>';
  updateMoveCells();
}

function updateMoveCells() {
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
  book: 'is a book move',
  best: 'is the best move',
  excellent: 'is excellent',
  good: 'is a good move',
  inaccuracy: 'is an inaccuracy',
  mistake: 'is a mistake',
  blunder: 'is a blunder',
};

function renderInsight() {
  const el = document.getElementById('insight');
  if (!el) return;
  const ev = evals[current];
  const evalChip = ev ? `<span class="eval-chip num ${ev.win >= 50 ? 'w' : 'b'}">${formatEval(ev)}</span>` : '';
  if (current === 0) {
    el.innerHTML = `<div class="ins-title"><span class="ins-text">Starting position</span>${evalChip}</div>
      <p class="muted small">Step through the game with <kbd>←</kbd> <kbd>→</kbd>, or click any move or point on the graph.</p>`;
    return;
  }
  const k = current - 1;
  const p = plies[k];
  const m = moves[k];
  if (!m) {
    el.innerHTML = `<div class="ins-title"><span class="ins-text"><b>${moveNumber(k)} ${escapeHtml(p.san)}</b></span>${evalChip}</div>
      <p class="muted small shimmer">Analyzing this move…</p>`;
    return;
  }
  const before = p.color === 'white' ? evals[k]!.win : 100 - evals[k]!.win;
  const after = before - m.winDrop;
  let body = '';
  const pre = evals[k]!;
  if (m.classification !== 'best' && m.classification !== 'book' && pre.best && pre.best !== p.uci) {
    const line = sanLine(p.fenBefore, pre.pv.length ? pre.pv : [pre.best]);
    if (line.length) {
      body += `<div class="best-line">
        <div class="bl-head">Best was <b>${escapeHtml(line[0].san)}</b><span class="muted num">${formatEval(evals[k])}</span></div>
        <div class="chips">${line.map((x, i) => `<span class="chip ${i === 0 ? 'first' : ''}">${x.no ? `<i>${x.no}</i>` : ''}${escapeHtml(x.san)}</span>`).join('')}</div>
      </div>`;
    }
  }
  const showDrop = ['good', 'inaccuracy', 'mistake', 'blunder'].includes(m.classification);
  const chance =
    m.classification === 'book'
      ? `<p class="muted small">Opening theory${opening ? ` · ${escapeHtml(opening)}` : ''}</p>`
      : showDrop
        ? `<p class="muted small num">Winning chances ${Math.round(before)}% → ${Math.round(after)}%</p>`
        : `<p class="muted small num">Winning chances ${Math.round(Math.max(before, after))}%</p>`;
  el.innerHTML = `<div class="ins-title" style="--c:${CLASS_COLOR[m.classification]}">
      ${classIcon(m.classification, 22)}
      <span class="ins-text"><b>${moveNumber(k)} ${escapeHtml(p.san)}</b> <span class="ccol">${PHRASE[m.classification]}</span></span>${evalChip}
    </div>${chance}${body}`;
}

function update() {
  if (!cg) return;
  const fen = fens[current];
  const k = current - 1;
  const p = k >= 0 ? plies[k] : undefined;
  const m = k >= 0 ? moves[k] : undefined;
  const chess = new Chess(fen);
  const turn: Color = chess.turn() === 'w' ? 'white' : 'black';

  const custom = new Map<Key, string>();
  if (p && m) {
    custom.set(p.from, `cls-${m.classification} from`);
    custom.set(p.to, `cls-${m.classification}`);
  }
  cg.set({
    fen,
    turnColor: turn,
    check: chess.inCheck() ? turn : false,
    lastMove: p ? [p.from, p.to] : undefined,
    highlight: { lastMove: !m, check: true, custom },
  });

  const shapes: DrawShape[] = [];
  const pre = k >= 0 ? evals[k] : undefined;
  if (p && m && pre?.best && m.classification !== 'best' && m.classification !== 'book' && pre.best !== p.uci) {
    shapes.push({ orig: pre.best.slice(0, 2) as Key, dest: pre.best.slice(2, 4) as Key, brush: 'best' });
  }
  cg.setAutoShapes(shapes);

  renderBadge(p, m);
  renderEvalBar();
  renderInsight();

  document.querySelectorAll('#moves .mv.active').forEach((b) => b.classList.remove('active'));
  const active = document.querySelector<HTMLElement>(`#moves .mv[data-ply="${current}"]`);
  if (active) {
    active.classList.add('active');
    const list = document.getElementById('moves')!;
    const r = active.getBoundingClientRect();
    const lr = list.getBoundingClientRect();
    if (r.top < lr.top + 4 || r.bottom > lr.bottom - 4) list.scrollTop += r.top - lr.top - lr.height / 2 + r.height / 2;
  } else if (current === 0) {
    const list = document.getElementById('moves');
    if (list) list.scrollTop = 0;
  }
  updateGraphCursor();
}

function renderBadge(p?: Ply, m?: MoveReview) {
  const badge = document.getElementById('badge')!;
  if (!p || !m) {
    badge.innerHTML = '';
    return;
  }
  const size = parseInt(getComputedStyle(document.documentElement).getPropertyValue('--board')) || 560;
  const s = size / 8;
  const file = p.to.charCodeAt(0) - 97;
  const rank = Number(p.to[1]) - 1;
  const x = orientation === 'white' ? file * s : (7 - file) * s;
  const y = orientation === 'white' ? (7 - rank) * s : rank * s;
  const d = Math.round(s * 0.42);
  const left = Math.min(x + s - d * 0.62, size - d * 0.85);
  const top = Math.max(y - d * 0.38, -d * 0.2);
  badge.innerHTML = `<div class="badge-icon" style="left:${left}px;top:${top}px;width:${d}px;height:${d}px">${classIcon(m.classification, d)}</div>`;
}

function renderEvalBar() {
  const bar = document.getElementById('evalbar');
  if (!bar) return;
  const ev = evals[current];
  const win = ev?.win ?? 50;
  bar.classList.toggle('flipped', orientation === 'black');
  bar.classList.toggle('pending', !ev);
  (bar.querySelector('.fill') as HTMLElement).style.height = `${win}%`;
  const label = bar.querySelector('.label') as HTMLElement;
  label.textContent = ev ? formatEval(ev).replace('+', '') : '';
  label.className = `label ${win >= 50 ? 'on-white' : 'on-black'}`;
}

/* ============================== Eval graph ============================== */

const GRAPH_H = 88;
let graphHover = -1;

function setupGraph() {
  const g = document.getElementById('graph')!;
  const plyAt = (e: MouseEvent) => {
    const r = g.getBoundingClientRect();
    const n = Math.max(1, fens.length - 1);
    return Math.max(0, Math.min(n, Math.round(((e.clientX - r.left) / r.width) * n)));
  };
  g.addEventListener('mousemove', (e) => {
    graphHover = plyAt(e);
    updateGraphCursor();
  });
  g.addEventListener('mouseleave', () => {
    graphHover = -1;
    updateGraphCursor();
  });
  g.addEventListener('click', (e) => go(plyAt(e)));
}

function renderGraph() {
  const g = document.getElementById('graph');
  if (!g) return;
  const W = g.clientWidth || 600;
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
      if (!m || !['inaccuracy', 'mistake', 'blunder'].includes(m.classification)) return '';
      const e = evals[k + 1]!;
      return `<circle cx="${x(k + 1)}" cy="${y(e.win)}" r="3.5" fill="${CLASS_COLOR[m.classification]}" stroke="#15151c" stroke-width="1.5"/>`;
    })
    .join('');
  g.innerHTML = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
    <rect width="${W}" height="${H}" fill="#24242e"/>
    ${area ? `<path d="${area}" fill="#e4e4ec"/>` : ''}
    <line x1="0" x2="${W}" y1="${H / 2}" y2="${H / 2}" stroke="#8b8b99" stroke-opacity="0.35" stroke-dasharray="3 4"/>
    ${line ? `<path d="${line}" fill="none" stroke="#b9b9c6" stroke-width="1.25"/>` : ''}
    ${dots}
    <line class="cursor" y1="0" y2="${H}" stroke="var(--accent-2)" stroke-width="2"/>
    <line class="hover" y1="0" y2="${H}" stroke="#fff" stroke-opacity="0.35" stroke-width="1"/>
  </svg><div class="graph-tip"></div>`;
  updateGraphCursor();
}

function updateGraphCursor() {
  const g = document.getElementById('graph');
  const svg = g?.querySelector('svg');
  if (!g || !svg) return;
  const W = g.clientWidth || 600;
  const n = Math.max(1, fens.length - 1);
  const cx = (current / n) * W;
  const cur = svg.querySelector('.cursor')!;
  cur.setAttribute('x1', String(cx));
  cur.setAttribute('x2', String(cx));
  const hov = svg.querySelector('.hover')!;
  const tip = g.querySelector<HTMLElement>('.graph-tip')!;
  if (graphHover < 0) {
    hov.setAttribute('visibility', 'hidden');
    tip.style.opacity = '0';
    return;
  }
  const hx = (graphHover / n) * W;
  hov.setAttribute('visibility', 'visible');
  hov.setAttribute('x1', String(hx));
  hov.setAttribute('x2', String(hx));
  const label = graphHover === 0 ? 'Start' : `${moveNumber(graphHover - 1)} ${plies[graphHover - 1].san}`;
  const ev = evals[graphHover];
  tip.innerHTML = `${escapeHtml(label)}${ev ? ` <span class="num">${formatEval(ev)}</span>` : ''}`;
  tip.style.opacity = '1';
  tip.style.left = `${Math.max(40, Math.min(W - 40, hx))}px`;
}

/* ============================== Navigation ============================== */

function go(ply: number) {
  current = Math.max(0, Math.min(plies.length, ply));
  update();
}
