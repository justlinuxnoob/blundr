import '@fontsource-variable/inter';
import './styles/base.css';
import './page.css';
import { listMyGames } from '../shared/db';
import { escapeHtml } from '../shared/format';
import { logoMark } from '../shared/icons';
import { getImportState, getSettings, watchGameInProgress } from '../shared/storage';
import { analyzedStats, dailyRatings, openingsTable, pct, ratingSeries, rollingAverage, userGames, wdl, type Wdl } from '../shared/stats';
import type { GameEntry, Phase, TimeClass } from '../shared/types';
import { blockedHtml, renderTopbar } from './lib/chrome-ui';
import { lineChart } from './lib/charts';

const app = document.getElementById('app')!;
renderTopbar('stats');
app.innerHTML = skeletonHtml();

/** Placeholder layout while the games load. */
function skeletonHtml(): string {
  const t = (w: string, h = 12) => `<span class="sk text" style="width:${w};height:${h}px"></span>`;
  const kpi = `<div class="card panel kpi">${t('72px', 30)}<div style="margin-top:10px">${t('96px')}</div></div>`;
  return `<div class="page wide" aria-busy="true">
    <div class="page-head"><div><h1>Stats</h1><p>${t('160px')}</p></div></div>
    <div class="kpis">${kpi.repeat(3)}</div>
    <div class="card panel" style="margin-top:12px">${t('64px', 14)}<span class="sk sk-chart"></span></div>
  </div>`;
}

const TC_COLOR: Record<TimeClass, string> = { bullet: '#F2A93B', blitz: '#6E9BD1', rapid: '#26C281', daily: '#B39A7C' };
const TC_LABEL: Record<TimeClass, string> = { bullet: 'Bullet', blitz: 'Blitz', rapid: 'Rapid', daily: 'Daily' };
const RANGES = { '30d': ['Last 30 days', 30], '90d': ['Last 3 months', 91], '365d': ['Last 12 months', 365], all: ['All time', 0] } as const;
type RangeKey = keyof typeof RANGES;

let games: GameEntry[] = [];
let tc: TimeClass | 'all' = 'all';
let range: RangeKey = 'all';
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
    void boot();
  }
});

async function boot() {
  games = await listMyGames();
  void render();
}

function emptyPage(title: string, body: string) {
  app.innerHTML = `<div class="page"><div class="page-head"><div><h1>Stats</h1></div></div>
    <div class="card empty"><div class="mark">${logoMark(56)}</div><h2>${title}</h2><p>${body}</p>
    <p style="margin-top:20px"><a class="btn primary" href="games.html">Go to My games</a></p></div></div>`;
}

function wdlRow(label: string, r: Wdl) {
  const seg = (cls: string, n: number) => {
    const p = pct(n, r.games);
    return p ? `<span class="${cls}" style="width:${p}%">${p >= 9 ? `${Math.round(p)}%` : ''}</span>` : '';
  };
  return `<div class="wdl-row"><span class="who">${label}</span>
    <div class="wdl-bar" title="${r.win} wins · ${r.draw} draws · ${r.loss} losses">${seg('w', r.win)}${seg('d', r.draw)}${seg('l', r.loss)}</div>
    <span class="n num">${r.games.toLocaleString()}</span></div>`;
}

const PHASES: [Phase, string][] = [
  ['opening', 'Opening'],
  ['middlegame', 'Middlegame'],
  ['endgame', 'Endgame'],
];

async function render() {
  const { username } = await getImportState();
  if (!games.length) return emptyPage('No games yet', 'Import your past games from Chess.com in My games, and your stats show up here.');
  const since = RANGES[range][1] ? Date.now() - RANGES[range][1] * 86400e3 : undefined;
  const base = userGames(games);
  if (!base.length) {
    return emptyPage(
      'Not sure which side you played',
      'Stats need to know your username. Import your games in My games, and Blundr will know which side you played.',
    );
  }
  const list = userGames(games, { timeClass: tc, since });
  const tcs = (['bullet', 'blitz', 'rapid', 'daily'] as TimeClass[]).filter((c) => base.some((g) => g.timeClass === c));
  const r = wdl(list);
  const ratings = ratingSeries(list);
  const openings = openingsTable(list).slice(0, 12);
  const a = analyzedStats(list);
  const showTricky = (await getSettings()).showTricky;
  /** Time controls with rated games, in a fixed order for the legend, chart and current ratings. */
  const ratedTcs = (['rapid', 'blitz', 'bullet', 'daily'] as TimeClass[]).filter((c) => ratings[c]?.length);
  const latest = ratedTcs.map((c) => [c, ratings[c]![ratings[c]!.length - 1].rating] as const);

  app.innerHTML = `<div class="page wide">
    <div class="page-head">
      <div><h1>Stats</h1><p>${username ? `${escapeHtml(username)} · ` : ''}${list.length.toLocaleString()} game${list.length === 1 ? '' : 's'}</p></div>
      <div class="head-actions">
        <select class="select" id="f-tc"><option value="all">All time controls</option>${tcs
          .map((c) => `<option value="${c}" ${c === tc ? 'selected' : ''}>${TC_LABEL[c]}</option>`)
          .join('')}</select>
        <select class="select" id="f-range">${(Object.keys(RANGES) as RangeKey[])
          .map((k) => `<option value="${k}" ${k === range ? 'selected' : ''}>${RANGES[k][0]}</option>`)
          .join('')}</select>
      </div>
    </div>
    ${
      !list.length
        ? '<div class="card empty slim"><p>No games in this period or time control.</p></div>'
        : `
    <div class="kpis">
      <div class="card panel kpi"><div class="big-num num">${list.length.toLocaleString()}</div><div class="label">Games</div></div>
      <div class="card panel kpi"><div class="big-num num">${pct(r.overall.win, r.overall.games).toFixed(0)}%</div><div class="label">Win rate · ${pct(r.overall.draw, r.overall.games).toFixed(0)}% draws</div></div>
      <div class="card panel kpi"><div class="label kpi-top">Current rating</div>${
        latest.length
          ? `<div class="ratings-now">${latest
              .map(([c, v]) => `<div><span class="rn-label"><i style="background:${TC_COLOR[c]}"></i>${TC_LABEL[c]}</span><b class="num">${v}</b></div>`)
              .join('')}</div>`
          : '<div class="big-num">—</div>'
      }</div>
    </div>

    <div class="stats-grid" style="margin-top:12px">
      <div class="card panel span2">
        <div class="section-title" style="margin:0 0 12px"><h3>Rating</h3><div class="legend">${ratedTcs
          .map((c) => `<span><i style="background:${TC_COLOR[c]}"></i>${TC_LABEL[c]}</span>`)
          .join('')}</div></div>
        ${ratedTcs.length ? '<div class="chart-box" id="c-rating"></div>' : '<p class="empty-note">No rated games in this selection.</p>'}
      </div>

      <div class="card panel">
        <h3>Results</h3><p class="sub">Win · draw · loss</p>
        ${wdlRow('Overall', r.overall)}${wdlRow('As White', r.white)}${wdlRow('As Black', r.black)}
        <div class="legend" style="margin-top:12px"><span><i style="background:#26c281"></i>Win</span><span><i style="background:#6e6e77"></i>Draw</span><span><i style="background:#c9403e"></i>Loss</span></div>
      </div>

      <div class="card panel">
        <h3>Openings</h3><p class="sub">Most played first. Best and worst need at least 3 games.</p>
        ${
          openings.length
            ? `<table class="otable"><thead><tr><th>Opening</th><th class="num-col">Games</th><th class="num-col">Win %</th></tr></thead><tbody>${openings
                .map(
                  (o) => `<tr><td>${escapeHtml(o.name)}${o.best ? '<span class="tag best">Best</span>' : ''}${o.worst ? '<span class="tag worst">Worst</span>' : ''}</td>
                  <td class="num-col">${o.games}</td>
                  <td class="num-col">${o.winPct.toFixed(0)}%<span class="mini-bar"><i style="width:${o.winPct}%"></i></span></td></tr>`,
                )
                .join('')}</tbody></table>`
            : '<p class="empty-note">Opening names come from Chess.com game data. Import games to fill this in.</p>'
        }
      </div>
    </div>

    <div class="section-title"><h2>From analyzed games</h2><span class="muted small num">${
      a.games ? `Based on ${a.games.toLocaleString()} analyzed game${a.games === 1 ? '' : 's'}` : ''
    }</span></div>
    ${
      !a.games
        ? `<div class="card empty slim"><p>Analyze games to see accuracy and blunder stats. Open any game, or use <b>Analyze all</b> in My games.</p></div>`
        : `
    <div class="kpis">
      <div class="card panel kpi"><div class="big-num num">${a.avgAccuracy.toFixed(1)}</div><div class="label">Average accuracy</div></div>
      <div class="card panel kpi"><div class="big-num num">${a.blundersPerGame.toFixed(2)}</div><div class="label">Blunders per game · ${a.mistakesPerGame.toFixed(2)} mistakes · ${a.missesPerGame.toFixed(2)} misses</div></div>
      ${showTricky ? `<div class="card panel kpi"><div class="big-num num">${a.trickyPerGame.toFixed(2)}</div><div class="label">Tricky moves per game · opponents fell for ${a.trickyFell}</div></div>` : ''}
      <div class="card panel kpi"><div class="big-num num">${a.timeTrouble.withClock ? `${a.timeTrouble.pct.toFixed(0)}%` : '—'}</div><div class="label">${
          a.timeTrouble.withClock
            ? `of blunders made with under 30 s left (${a.timeTrouble.blunders} of ${a.timeTrouble.withClock})`
            : 'Time trouble: no clock data in these games'
        }</div></div>
    </div>
    <div class="stats-grid" style="margin-top:12px">
      <div class="card panel span2">
        <div class="section-title" style="margin:0 0 12px"><h3>Accuracy</h3><div class="legend"><span><i style="background:#6e6e77"></i>Each game</span><span><i style="background:#ededef"></i>10-game average</span></div></div>
        <div class="chart-box" id="c-acc"></div>
      </div>
      <div class="card panel">
        <h3>Blunders by phase</h3><p class="sub">${a.blunders.toLocaleString()} blunder${a.blunders === 1 ? '' : 's'} in total</p>
        ${PHASES.map(([p, label]) => {
          const n = a.blundersByPhase[p];
          return `<div class="phase-row"><span>${label}</span><span class="track"><i style="width:${pct(n, a.blunders)}%"></i></span><span class="n num">${n}</span></div>`;
        }).join('')}
        <p class="sub" style="margin:12px 0 0">Opening: first 10 moves. Endgame: 6 or fewer pieces besides kings and pawns.</p>
      </div>
      <div class="card panel">
        <h3>Time trouble</h3><p class="sub">Blunders made with under 30 seconds on the clock</p>
        ${
          a.timeTrouble.withClock
            ? `<div class="big-num num">${a.timeTrouble.blunders} <span class="muted" style="font-size:16px;font-weight:500">of ${a.timeTrouble.withClock}</span></div>
               <div class="phase-row" style="grid-template-columns:1fr 48px"><span class="track"><i style="width:${a.timeTrouble.pct}%"></i></span><span class="n num">${a.timeTrouble.pct.toFixed(0)}%</span></div>`
            : '<p class="empty-note">Clock data comes with imported Chess.com games. Bot games have none.</p>'
        }
      </div>
    </div>`
    }`
    }
  </div>`;

  document.getElementById('f-tc')!.addEventListener('change', (e) => {
    tc = (e.target as HTMLSelectElement).value as TimeClass | 'all';
    void render();
  });
  document.getElementById('f-range')!.addEventListener('change', (e) => {
    range = (e.target as HTMLSelectElement).value as RangeKey;
    void render();
  });

  const cr = document.getElementById('c-rating');
  if (cr) {
    const daily = ratedTcs.map((c) => [c, dailyRatings(ratings[c]!)] as const);
    const times = daily.flatMap(([, s]) => s.map((p) => p.t));
    const span = Math.max(...times) - Math.min(...times);
    lineChart(
      cr,
      daily.map(([c, s]) => ({
        label: TC_LABEL[c],
        color: TC_COLOR[c],
        points: s.map((p) => ({ t: p.t, v: p.rating })),
      })),
      // A break of more than a week (or 8% of the range) starts a new line instead of a long bridge.
      { height: 220, maxGap: Math.max(7 * 86400e3, span * 0.08) },
    );
  }
  const ca = document.getElementById('c-acc');
  if (ca) {
    lineChart(
      ca,
      [
        { label: 'Game', color: '#6e6e77', points: a.accuracy.map((p) => ({ t: p.t, v: p.value })), dots: true },
        { label: 'Average', color: '#ededef', points: rollingAverage(a.accuracy).map((p) => ({ t: p.t, v: p.value })), width: 2 },
      ],
      { height: 200, yMin: 0, yMax: 100, yFormat: (v) => v.toFixed(0) },
    );
  }
}
