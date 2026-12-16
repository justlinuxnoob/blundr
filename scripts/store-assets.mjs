// Chrome Web Store images: promo tiles, the store icon, and the numbered screenshots.
//
//   npm run build && npm run screenshots   (writes docs/screenshots)
//   node scripts/store-assets.mjs           (needs puppeteer, like screenshots.mjs)
//
// Everything is rendered from local files in headless Chrome onto the dark
// background, so every image is an opaque 24-bit PNG (no alpha) at the exact
// size the store asks for. No Chess.com marks, no real player names: the board
// shows the Opera Game (1858) position after 16.Qb8+.
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Chess } from 'chess.js';
import { CLASS_COLOR, classIcon } from '../src/shared/icons.ts';

const { default: puppeteer } = await import(process.env.PUPPETEER ?? 'puppeteer');
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const STORE = join(root, 'docs/store');
const SHOTS = join(root, 'docs/screenshots');
const url = (p) => pathToFileURL(join(root, p)).href;
const LOGO = readFileSync(join(root, 'assets/logo.svg'), 'utf8').replace(/width="128" height="128"/, 'width="100%" height="100%"');

/* ---------- The board: Opera Game after 16.Qb8+ ---------- */
const chess = new Chess();
'e4 e5 Nf3 d6 d4 Bg4 dxe5 Bxf3 Qxf3 dxe5 Bc4 Nf6 Qb3 Qe7 Nc3 c6 Bg5 b5 Nxb5 cxb5 Bxb5+ Nbd7 O-O-O Rd8 Rxd7 Rxd7 Rd1 Qe6 Bxd7+ Nxd7 Qb8+'
  .split(' ')
  .forEach((m) => chess.move(m));
function board(size) {
  const sq = size / 8;
  let cells = '';
  chess.board().forEach((row, r) =>
    row.forEach((p, f) => {
      const dark = (r + f) % 2 === 1;
      const last = (r === 0 && f === 1) || (r === 5 && f === 1); // b3 → b8
      const bg = last ? (dark ? '#a9a77a' : '#dcd9a6') : dark ? '#7D89A0' : '#C9CFDA';
      const check = p?.type === 'k' && p.color === 'b' ? 'box-shadow: inset 0 0 0 0 transparent; background: radial-gradient(circle, rgba(235,77,75,.9) 0%, rgba(235,77,75,.35) 45%, transparent 72%), ' + bg + ';' : `background:${bg};`;
      const img = p ? `<img src="${url(`dist/pieces/cburnett/${p.color}${p.type.toUpperCase()}.svg`)}" style="width:100%;height:100%;display:block">` : '';
      cells += `<div style="width:${sq}px;height:${sq}px;${check}">${img}</div>`;
    }),
  );
  // The "!!" badge sits on the b8 square's top-right corner, outside the board's clip.
  const b = Math.max(16, sq * 0.5);
  const badge = `<span class="badge" style="width:${b}px;height:${b}px;left:${2 * sq - b * 0.42}px;top:${-b * 0.5}px">${classIcon('brilliant', 40)}</span>`;
  return `<div style="position:relative;width:${size}px;height:${size}px"><div class="board" style="width:${size}px;height:${size}px;grid-template-columns:repeat(8,${sq}px)">${cells}</div>${badge}</div>`;
}

const chip = (c, label, size) =>
  `<span class="chip" style="font-size:${size}px"><span class="ci" style="width:${size * 1.3}px;height:${size * 1.3}px">${classIcon(c, 40)}</span><span style="color:${c === 'brilliant' ? '#3fd0c9' : '#d8d8dc'}">${label}</span></span>`;

/** Eval-graph sparkline (White's winning chances), like the review page. */
function graph(w, h) {
  const pts = [50, 52, 51, 49, 53, 56, 55, 58, 57, 62, 64, 63, 68, 72, 71, 78, 84, 90, 93, 97, 99];
  const xy = pts.map((v, i) => `${((i / (pts.length - 1)) * w).toFixed(1)},${(h - (v / 100) * h).toFixed(1)}`);
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" rx="6" fill="#222226"/><path d="M0,${h} L${xy.join(' L')} L${w},${h}Z" fill="#e6e6ea"/><line x1="0" x2="${w}" y1="${h / 2}" y2="${h / 2}" stroke="#8a8a93" stroke-dasharray="3 4" stroke-width="1" opacity=".6"/><circle cx="${(15 / 20) * w}" cy="${h - 0.78 * h}" r="4" fill="${CLASS_COLOR.brilliant}" stroke="#161618" stroke-width="1.5"/></svg>`;
}

const CSS = `
@font-face { font-family: Inter; src: url(${url('dist/fonts/inter.woff2')}) format('woff2'); font-weight: 100 900; }
* { box-sizing: border-box; margin: 0; }
html, body { background: #0f0f11; }
body { font-family: Inter, system-ui, sans-serif; color: #ededef; overflow: hidden; -webkit-font-smoothing: antialiased; }
.stage { position: relative; overflow: hidden; background:
  radial-gradient(ellipse at 78% 30%, rgba(229,72,77,.16), transparent 58%),
  radial-gradient(ellipse at 10% 110%, rgba(255,255,255,.035), transparent 50%), #0f0f11; }
.logo { display: block; filter: drop-shadow(0 10px 24px rgba(215,38,61,.35)); }
.word { font-weight: 720; letter-spacing: -0.035em; line-height: 1; }
.tag { color: #a1a1aa; font-weight: 500; letter-spacing: -0.01em; }
.board { display: grid; border-radius: 8px; overflow: hidden; box-shadow: 0 0 0 1px rgba(255,255,255,.08), 0 30px 60px -24px rgba(0,0,0,.85); }
.badge { position: absolute; z-index: 2; filter: drop-shadow(0 2px 4px rgba(0,0,0,.4)); }
.badge svg, .ci svg { width: 100%; height: 100%; display: block; }
.card { background: #161618; border: 1px solid rgba(255,255,255,.08); border-radius: 14px; box-shadow: 0 1px 0 rgba(255,255,255,.03) inset, 0 24px 48px -18px rgba(0,0,0,.85); }
.muted { color: #8a8a93; font-weight: 500; }
.num { font-variant-numeric: tabular-nums; font-weight: 650; letter-spacing: -0.03em; }
.chip { display: inline-flex; align-items: center; gap: .45em; padding: .42em .75em .42em .5em; border-radius: 999px; background: #1d1d20; border: 1px solid rgba(255,255,255,.07); font-weight: 560; }
.ci { display: inline-block; }
`;

const page = (w, h, inner) => `<!doctype html><html><head><meta charset="utf-8"><style>${CSS}</style></head><body><div class="stage" style="width:${w}px;height:${h}px">${inner}</div></body></html>`;

/* ---------- Small promo tile 440×280 ---------- */
const small = page(
  440,
  280,
  `<div style="position:absolute;left:30px;top:52px;width:200px">
     <div class="logo" style="width:52px;height:52px">${LOGO}</div>
     <div class="word" style="font-size:42px;margin-top:20px">Blundr</div>
     <div class="tag" style="font-size:15px;margin-top:10px;line-height:1.3">Free chess game review</div>
     <div style="margin-top:18px">${chip('brilliant', 'Brilliant', 13)}</div>
   </div>
   <div style="position:absolute;left:268px;top:44px">${board(144)}</div>
   <div class="card" style="position:absolute;left:246px;top:172px;padding:10px 14px 11px">
     <div class="muted" style="font-size:11px">Accuracy</div>
     <div class="num" style="font-size:26px;margin-top:1px">98.2</div>
   </div>`,
);

/* ---------- Marquee promo tile 1400×560 ---------- */
const marquee = page(
  1400,
  560,
  `<div style="position:absolute;left:110px;top:118px;width:560px">
     <div class="logo" style="width:88px;height:88px">${LOGO}</div>
     <div class="word" style="font-size:96px;margin-top:30px">Blundr</div>
     <div class="tag" style="font-size:32px;margin-top:18px;color:#d4d4d8">Free chess game review</div>
     <div class="tag" style="font-size:19px;margin-top:14px;color:#8a8a93;line-height:1.45">Every move classified, accuracy and key moments.<br>Stockfish runs in your browser, after the game.</div>
   </div>
   <div style="position:absolute;left:790px;top:70px">${board(420)}</div>
   <div class="card" style="position:absolute;left:700px;top:330px;width:300px;padding:18px 20px 20px">
     <div style="display:flex;justify-content:space-between;align-items:baseline">
       <div><div class="muted" style="font-size:13px">Accuracy</div><div class="num" style="font-size:44px;margin-top:2px">98.2</div></div>
       <div style="text-align:right"><div class="muted" style="font-size:13px">Game rating</div><div class="num" style="font-size:24px;margin-top:8px;color:#a1a1aa">3050</div></div>
     </div>
     <div style="margin-top:14px">${graph(258, 54)}</div>
   </div>
   <div style="position:absolute;left:1236px;top:118px;display:flex;flex-direction:column;gap:12px;align-items:flex-start">
     ${chip('brilliant', 'Brilliant', 15)}${chip('best', 'Best', 15)}${chip('mistake', 'Mistake', 15)}${chip('blunder', 'Blunder', 15)}
   </div>`,
);

/* ---------- Store icon 128×128: 96 px artwork, 16 px padding, dark background ---------- */
const icon = `<!doctype html><html><head><style>*{margin:0}html,body{background:#0f0f11}</style></head><body>
  <div style="width:128px;height:128px;display:grid;place-items:center;background:#0f0f11"><div style="width:96px;height:96px">${LOGO}</div></div></body></html>`;

/* ---------- Render ---------- */
const tmp = mkdtempSync(join(tmpdir(), 'blundr-store-'));
const browser = await puppeteer.launch({ executablePath: process.env.CHROME || undefined, headless: true, args: ['--allow-file-access-from-files', '--hide-scrollbars'] });
const tab = await browser.newPage();
async function render(html, w, h, out) {
  const file = join(tmp, 'page.html');
  writeFileSync(file, html);
  await tab.setViewport({ width: w, height: h, deviceScaleFactor: 1 });
  await tab.goto(pathToFileURL(file).href, { waitUntil: 'networkidle0' });
  await tab.evaluate(() => document.fonts.ready);
  await tab.screenshot({ path: join(STORE, out), clip: { x: 0, y: 0, width: w, height: h }, omitBackground: false });
}
await render(small, 440, 280, 'promo-small-440x280.png');
await render(marquee, 1400, 560, 'promo-marquee-1400x560.png');
await render(icon, 128, 128, 'icon-128x128.png');

// Screenshots in upload order. Re-encoding through Chrome flattens them onto the dark background.
const ORDER = ['review-overview', 'review-moves', 'review-dots', 'stats', 'settings'];
for (const [i, name] of ORDER.entries()) {
  const src = pathToFileURL(join(SHOTS, `${name}.png`)).href;
  await render(`<!doctype html><html><head><style>*{margin:0}html,body{background:#0f0f11}</style></head><body><img src="${src}" style="display:block;width:1280px;height:800px"></body></html>`, 1280, 800, `${i + 1}-${name}.png`);
  const old = join(STORE, `${name}-1280x800.png`);
  if (existsSync(old)) unlinkSync(old);
}
await browser.close();
rmSync(tmp, { recursive: true, force: true });

/* ---------- Check: exact size, 8-bit RGB (PNG color type 2, no alpha) ---------- */
const expect = {
  '1-review-overview.png': [1280, 800],
  '2-review-moves.png': [1280, 800],
  '3-review-dots.png': [1280, 800],
  '4-stats.png': [1280, 800],
  '5-settings.png': [1280, 800],
  'promo-small-440x280.png': [440, 280],
  'promo-marquee-1400x560.png': [1400, 560],
  'icon-128x128.png': [128, 128],
};
let ok = true;
for (const [f, [w, h]] of Object.entries(expect)) {
  const b = readFileSync(join(STORE, f));
  const [W, H, depth, type] = [b.readUInt32BE(16), b.readUInt32BE(20), b[24], b[25]];
  const good = W === w && H === h && depth === 8 && type === 2;
  ok &&= good;
  console.log(`${good ? 'ok ' : 'BAD'} ${f}  ${W}×${H}  ${type === 2 ? '24-bit RGB' : `color type ${type}`}`);
}
if (!ok) process.exit(1);
