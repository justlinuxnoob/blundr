// README and Chrome Web Store screenshots, from sample data in a fresh headless Chrome.
//
//   npm run build
//   npm i --no-save puppeteer      (or PUPPETEER=/path/to/puppeteer/lib/puppeteer/puppeteer.js)
//   node scripts/screenshots.mjs
//
// No real players' data: the Opera Game (Morphy, 1858, a game between other
// players, so it lives in Other games) and ~170 generated games of a fictional
// "Sample Player" against fictional opponents (names with spaces, which aren't
// valid Chess.com usernames). Nothing is fetched from Chess.com.
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Chess } from 'chess.js';

const { default: puppeteer } = await import(process.env.PUPPETEER ?? 'puppeteer');
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const EXT = join(root, 'dist');
const SHOTS = join(root, 'docs/screenshots');
const STORE = join(root, 'docs/store');
const W = 1280;
const H = 800;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let seed = 7;
const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32;

/* ---------- Opera Game, with sample 10-minute clocks for the time chart ---------- */
const OPERA = 'e4 e5 Nf3 d6 d4 Bg4 dxe5 Bxf3 Qxf3 dxe5 Bc4 Nf6 Qb3 Qe7 Nc3 c6 Bg5 b5 Nxb5 cxb5 Bxb5+ Nbd7 O-O-O Rd8 Rxd7 Rxd7 Rd1 Qe6 Bxd7+ Nxd7 Qb8+ Nxb8 Rd8#';
const clk = { w: 600, b: 600 };
const c = new Chess();
let body = '';
OPERA.split(' ').forEach((san, i) => {
  const side = i % 2 ? 'b' : 'w';
  const spent = i < 6 ? 1 + rnd() * 3 : 4 + rnd() * (side === 'b' && i > 20 ? 45 : 25);
  clk[side] = Math.max(1, clk[side] - spent);
  c.move(san);
  const t = clk[side];
  const s = `0:${String(Math.floor(t / 60)).padStart(2, '0')}:${(t % 60).toFixed(1).padStart(4, '0')}`;
  body += `${side === 'w' ? `${i / 2 + 1}. ` : `${(i + 1) / 2}... `}${san} {[%clk ${s}]} `;
});
const END = Date.now() - 86400e3;
const opera = {
  id: '900000001',
  pgn: `[Event "Paris"]\n[Site "Paris FRA"]\n[White "Paul Morphy"]\n[Black "Duke Karl / Count Isouard"]\n[Result "1-0"]\n[TimeControl "600"]\n[ECOUrl "https://www.chess.com/openings/Philidor-Defense"]\n\n${body}1-0`,
  white: { name: 'Paul Morphy' },
  black: { name: 'Duke Karl / Count Isouard' },
  owner: 'other',
  result: '1-0',
  termination: 'Paul Morphy won by checkmate',
  timeControl: '600',
  timeClass: 'rapid',
  endedAt: END,
  source: 'api',
  openingName: 'Philidor Defense',
  openingFamily: 'Philidor Defense',
};

/* ---------- ~170 sample games of "Sample Player" over six months ---------- */
const ME = 'Sample Player';
const NAMES = ['Knight Owl', 'Pawn Storm', 'Bishop Pair', 'Rook Lift', 'Back Rank', 'Quiet Move', 'Open File', 'Fork Hunter', 'Castle Early', 'Tempo Gain', 'Outpost Fan', 'Endgame Study', 'Double Check', 'Hanging Pawn', 'Light Squares', 'Dark Squares', 'Silent Rook', 'Clock Watcher'];
const OPENINGS = [
  ["Queen's Pawn Opening", 'Queens-Pawn-Opening-Accelerated-London-System', 0.5, 9],
  ['Italian Game', 'Italian-Game-Two-Knights-Defense', 0.62, 8],
  ['Sicilian Defense', 'Sicilian-Defense-Alapin-Variation', 0.44, 7],
  ['Caro-Kann Defense', 'Caro-Kann-Defense-Advance-Variation', 0.56, 5],
  ["King's Pawn Opening", 'Kings-Pawn-Opening', 0.47, 4],
  ['French Defense', 'French-Defense-Advance-Variation', 0.36, 4],
  ['Scandinavian Defense', 'Scandinavian-Defense', 0.58, 3],
  ['Vienna Game', 'Vienna-Game', 0.66, 2],
  ["Bishop's Opening", 'Bishops-Opening', 0.5, 2],
  ['Englund Gambit', 'Englund-Gambit', 0.7, 1],
];
const pickOpening = () => {
  let x = rnd() * OPENINGS.reduce((a, o) => a + o[3], 0);
  for (const o of OPENINGS) if ((x -= o[3]) < 0) return o;
  return OPENINGS[0];
};
const rating = { rapid: 760, blitz: 640, bullet: 590 };
const games = [];
const START = END - 180 * 86400e3;
for (let i = 0; i < 170; i++) {
  const t = START + ((END - 3 * 86400e3 - START) * i) / 170 + rnd() * 20 * 3600e3;
  const phaseOfYear = i / 170;
  let tc = rnd() < 0.62 ? 'rapid' : 'blitz';
  if (phaseOfYear > 0.3 && phaseOfYear < 0.55 && rnd() < 0.3) tc = 'bullet';
  if (tc === 'blitz' && phaseOfYear > 0.45 && phaseOfYear < 0.6) tc = 'rapid'; // a break from blitz
  const [opening, slug, p] = pickOpening();
  const color = rnd() < 0.5 ? 'white' : 'black';
  const r = rnd();
  const score = r < 0.08 ? 'draw' : r < 0.08 + p * 0.92 + (tc === 'rapid' ? 0.04 : 0) ? 'win' : 'loss';
  rating[tc] += score === 'win' ? 7 + Math.round(rnd() * 3) : score === 'loss' ? -(6 + Math.round(rnd() * 3)) : 0;
  const me = rating[tc];
  const opp = NAMES[Math.floor(rnd() * NAMES.length)];
  const result = score === 'draw' ? '1/2-1/2' : (score === 'win') === (color === 'white') ? '1-0' : '0-1';
  const oppRating = me + Math.round((rnd() - 0.5) * 120);
  const g = {
    id: String(910000000 + i),
    pgn: `[White "${color === 'white' ? ME : opp}"]\n[Black "${color === 'black' ? ME : opp}"]\n[Result "${result}"]\n[ECOUrl "https://www.chess.com/openings/${slug}"]\n\n1. e4 e5 ${result}`,
    white: { name: color === 'white' ? ME : opp, rating: color === 'white' ? me : oppRating },
    black: { name: color === 'black' ? ME : opp, rating: color === 'black' ? me : oppRating },
    userColor: color,
    account: ME,
    owner: 'mine',
    result,
    timeControl: { rapid: '600', blitz: '180', bullet: '60' }[tc],
    timeClass: tc,
    endedAt: Math.round(t),
    source: 'api',
    openingName: opening,
    openingFamily: opening,
    imported: true,
  };
  if (i >= 120) {
    const k = (i - 120) / 50;
    const acc = Math.min(94, 66 + k * 10 + (rnd() - 0.5) * 16);
    const oacc = Math.min(94, 64 + (rnd() - 0.5) * 18);
    const bl = rnd() < 0.35 ? 0 : rnd() < 0.7 ? 1 : 2;
    const phase = { opening: 0, middlegame: 0, endgame: 0 };
    for (let b = 0; b < bl; b++) phase[rnd() < 0.15 ? 'opening' : rnd() < 0.65 ? 'middlegame' : 'endgame']++;
    const tt = bl && rnd() < 0.3 ? 1 : 0;
    const mine = { accuracy: acc, inaccuracies: Math.round(rnd() * 4), mistakes: Math.round(rnd() * 2), misses: Math.round(rnd() * 1.4), blunders: bl, blundersByPhase: phase, timeTroubleBlunders: tt, blundersWithClock: bl };
    const theirs = { accuracy: oacc, inaccuracies: 2, mistakes: 1, misses: 1, blunders: 1, blundersByPhase: { opening: 0, middlegame: 1, endgame: 0 }, timeTroubleBlunders: 0, blundersWithClock: 1 };
    const other = color === 'white' ? 'black' : 'white';
    Object.assign(g, { analyzed: true, reviewedAt: g.endedAt, accuracy: { [color]: acc, [other]: oacc }, summary: { [color]: mine, [other]: theirs } });
  }
  games.push(g);
}

/* ---------- Browser ---------- */
const profile = mkdtempSync(join(tmpdir(), 'blundr-shots-'));
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || undefined,
  headless: true,
  userDataDir: profile,
  args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--hide-scrollbars'],
  defaultViewport: null,
});
const sw = await browser.waitForTarget((t) => t.type() === 'service_worker');
const base = sw.url().split('/').slice(0, 3).join('/');
const errors = [];
async function open(path, w = W, h = H) {
  const page = await browser.newPage();
  await page.setViewport({ width: w, height: h });
  page.on('pageerror', (e) => errors.push(`${path}: ${e.message}`));
  await page.goto(`${base}/${path}`);
  return page;
}
const snap = async (page, name) => {
  await page.evaluate(() => document.activeElement?.blur());
  await page.screenshot({ path: join(SHOTS, `${name}.png`) });
};

mkdirSync(SHOTS, { recursive: true });
mkdirSync(STORE, { recursive: true });

// Seed: the import username, the latest win as the popup's last game, My games and the Opera Game.
const lastWin = games.filter((g) => (g.result === '1-0') === (g.userColor === 'white') && g.result !== '1/2-1/2').at(-1);
const seedPage = await open('options.html');
await sleep(800);
await seedPage.evaluate(
  async (all, opera, last, me) => {
    await chrome.storage.local.set({ importState: { username: me, lastSyncAt: Date.now() }, pending: { [opera.id]: opera, [last.id]: last }, lastGameId: last.id, ownersMigrated: 1 });
    const db = await new Promise((r) => {
      const q = indexedDB.open('blundr', 2);
      q.onupgradeneeded = () => {
        q.result.createObjectStore('reviews', { keyPath: 'id' }).createIndex('endedAt', 'endedAt');
        q.result.createObjectStore('games', { keyPath: 'id' }).createIndex('endedAt', 'endedAt');
      };
      q.onsuccess = () => r(q.result);
    });
    await new Promise((r) => {
      const tx = db.transaction('games', 'readwrite');
      for (const g of all) tx.objectStore('games').put(g);
      tx.oncomplete = r;
    });
    db.close();
  },
  [...games, opera],
  opera,
  lastWin,
  ME,
);
await seedPage.close();

// Analyze the Opera Game once (it's saved), then reopen it for the shots.
const first = await open(`review.html?id=${opera.id}`);
await first.waitForFunction(() => performance.getEntriesByName('blundr:done').length, { timeout: 240000 });
await sleep(1000);
await first.close();

const page = await open(`review.html?id=${opera.id}`);
await sleep(1500);
const sq = (key) =>
  page.evaluate((key) => {
    const b = document.querySelector('cg-board').getBoundingClientRect();
    const f = key.charCodeAt(0) - 97;
    const k = Number(key[1]) - 1;
    return [b.left + ((f + 0.5) * b.width) / 8, b.top + ((7.5 - k) * b.height) / 8];
  }, key);
const click = async (k) => {
  const [x, y] = await sq(k);
  await page.mouse.click(x, y);
};
const drag = async (a, b) => {
  const [x1, y1] = await sq(a);
  const [x2, y2] = await sq(b);
  await page.mouse.move(x1, y1);
  await page.mouse.down();
  await page.mouse.move(x2, y2, { steps: 8 });
  await page.mouse.up();
  await sleep(2600);
};
const goPly = async (n) => {
  await page.keyboard.press('Home');
  for (let i = 0; i < n; i++) await page.keyboard.press('ArrowRight');
  await sleep(700);
};
const park = () => page.mouse.move(2, H - 2);

// 1. Overview at 16.Qb8+ (the queen sacrifice)
await goPly(31);
await page.click('[data-tab="overview"]');
await sleep(500);
await park();
await snap(page, 'review-overview');

// 2. Moves with a variation: 7.Nc3 Be7 8.Bg5 instead of 7.Qb3
await page.click('[data-tab="moves"]');
await sleep(300);
await goPly(12);
await drag('b1', 'c3');
await drag('f8', 'e7');
await drag('c1', 'g5');
await park();
await sleep(800);
await snap(page, 'review-moves');
await page.keyboard.press('Escape');
await sleep(300);

// 3. The queen on f3 selected, with legal-move dots
await goPly(12);
await click('f3');
await sleep(400);
await park();
await snap(page, 'review-dots');
await page.close();

// 4. Stats, Settings, My games, Other games
for (const [name, path, prep] of [
  ['stats', 'stats.html'],
  [
    'settings',
    'options.html',
    (p) =>
      p.evaluate(() => {
        const h = [...document.querySelectorAll('h3')].find((x) => x.textContent === 'Analysis depth');
        scrollTo(0, h.closest('.section').getBoundingClientRect().top + scrollY - 80);
      }),
  ],
  ['games', 'games.html'],
  ['other-games', 'games.html?view=other'],
]) {
  const p = await open(path);
  await sleep(1500);
  if (prep) await prep(p);
  await sleep(300);
  await p.mouse.move(2, H - 2);
  await snap(p, name);
  await p.close();
}

// 5. Toolbar popup (Chrome shows it at the page's width, 320 px)
const pop = await open('popup.html', 320, 300);
await sleep(1000);
const ph = await pop.evaluate(() => document.querySelector('.wrap').getBoundingClientRect().height);
await pop.setViewport({ width: 320, height: Math.ceil(ph) });
await sleep(300);
await snap(pop, 'popup');

await browser.close();
rmSync(profile, { recursive: true, force: true });

// The Chrome Web Store set: five 1280×800 screenshots and the 128×128 icon.
for (const name of ['review-overview', 'review-moves', 'review-dots', 'stats', 'settings']) {
  copyFileSync(join(SHOTS, `${name}.png`), join(STORE, `${name}-1280x800.png`));
}
copyFileSync(join(root, 'public/icons/icon128.png'), join(STORE, 'icon-128x128.png'));
console.log(errors.length ? `Page errors:\n${errors.join('\n')}` : 'Screenshots written to docs/screenshots and docs/store');
