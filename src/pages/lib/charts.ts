import { escapeHtml } from '../../shared/format';
import { splitAtGaps } from '../../shared/stats';

export interface Series {
  label: string;
  color: string;
  points: { t: number; v: number }[];
  /** Draw each point as a dot instead of a line. */
  dots?: boolean;
  width?: number;
}

function niceTicks(min: number, max: number, count = 4): number[] {
  if (min === max) return [min];
  const raw = (max - min) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
  const out: number[] = [];
  for (let v = Math.ceil(min / step) * step; v <= max + 1e-9; v += step) out.push(Math.round(v * 1000) / 1000);
  return out;
}

const fmtDate = (t: number, span: number) =>
  new Date(t).toLocaleDateString(undefined, span > 300 * 86400e3 ? { month: 'short', year: 'numeric' } : { month: 'short', day: 'numeric' });

/** A responsive time-series chart with gridlines, date axis and a hover tooltip. */
export function lineChart(
  el: HTMLElement,
  series: Series[],
  opts: {
    height?: number;
    yFormat?: (v: number) => string;
    yMin?: number;
    yMax?: number;
    /** Lines break where neighbors are further apart than this (ms), instead of bridging the gap. */
    maxGap?: number;
  } = {},
) {
  const draw = () => {
    const W = el.clientWidth || 600;
    const H = opts.height ?? 200;
    const pad = { l: 40, r: 8, t: 10, b: 24 };
    const all = series.flatMap((s) => s.points);
    if (!all.length) {
      el.innerHTML = '';
      return;
    }
    const tMin = Math.min(...all.map((p) => p.t));
    const tMax = Math.max(...all.map((p) => p.t));
    let vMin = opts.yMin ?? Math.min(...all.map((p) => p.v));
    let vMax = opts.yMax ?? Math.max(...all.map((p) => p.v));
    if (vMin === vMax) {
      vMin -= 10;
      vMax += 10;
    } else if (opts.yMin === undefined) {
      const padV = (vMax - vMin) * 0.08;
      vMin -= padV;
      vMax += padV;
    }
    const x = (t: number) => pad.l + (tMax === tMin ? (W - pad.l - pad.r) / 2 : ((t - tMin) / (tMax - tMin)) * (W - pad.l - pad.r));
    const y = (v: number) => pad.t + (1 - (v - vMin) / (vMax - vMin)) * (H - pad.t - pad.b);
    const fmt = opts.yFormat ?? ((v: number) => String(Math.round(v)));
    const ticks = niceTicks(vMin, vMax);
    const span = tMax - tMin;
    const xLabels = span ? [tMin, tMin + span / 2, tMax] : [tMin];

    const grid = ticks
      .map((v) => `<line x1="${pad.l}" x2="${W - pad.r}" y1="${y(v)}" y2="${y(v)}" stroke="#fff" stroke-opacity="0.06"/>
        <text x="${pad.l - 8}" y="${y(v) + 4}" text-anchor="end" font-size="11" fill="#6c6c7b">${escapeHtml(fmt(v))}</text>`)
      .join('');
    const xl = xLabels
      .map((t, i) => `<text x="${x(t)}" y="${H - 6}" text-anchor="${i === 0 ? 'start' : i === xLabels.length - 1 ? 'end' : 'middle'}" font-size="11" fill="#6c6c7b">${fmtDate(t, span)}</text>`)
      .join('');
    const body = series
      .map((s) => {
        const pts = [...s.points].sort((a, b) => a.t - b.t);
        if (s.dots) return pts.map((p) => `<circle cx="${x(p.t)}" cy="${y(p.v)}" r="2.5" fill="${s.color}" fill-opacity="0.55"/>`).join('');
        // Each run of points is its own line; a lone point (one game, or one day between gaps) is a dot.
        return splitAtGaps(pts, opts.maxGap ?? Infinity)
          .map((seg) => {
            const dots = seg.length === 1 || seg.length <= 24;
            const circles = dots
              ? seg.map((p) => `<circle cx="${x(p.t).toFixed(1)}" cy="${y(p.v).toFixed(1)}" r="${seg.length === 1 ? 3.5 : 2.25}" fill="${s.color}"/>`).join('')
              : '';
            if (seg.length === 1) return circles;
            const d = seg.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join('');
            return `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="${s.width ?? 1.75}" stroke-linejoin="round" stroke-linecap="round"/>${circles}`;
          })
          .join('');
      })
      .join('');
    el.innerHTML = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${grid}${xl}${body}
      <line class="hl" y1="${pad.t}" y2="${H - pad.b}" stroke="#fff" stroke-opacity="0.25" visibility="hidden"/><g class="hd"></g></svg><div class="tip"></div>`;

    const svg = el.querySelector('svg')!;
    const tip = el.querySelector<HTMLElement>('.tip')!;
    const hl = svg.querySelector('.hl')!;
    const hd = svg.querySelector('.hd')!;
    svg.onmousemove = (e) => {
      const r = svg.getBoundingClientRect();
      const mx = e.clientX - r.left;
      let best: { s: Series; p: { t: number; v: number } } | null = null;
      for (const s of series)
        for (const p of s.points) if (!best || Math.abs(x(p.t) - mx) < Math.abs(x(best.p.t) - mx)) best = { s, p };
      if (!best) return;
      const near = series
        .map((s) => ({ s, p: s.points.find((p) => Math.abs(x(p.t) - x(best!.p.t)) < 1) }))
        .filter((n) => n.p && !n.s.dots) as { s: Series; p: { t: number; v: number } }[];
      const shown = near.length ? near : [best];
      hl.setAttribute('x1', String(x(best.p.t)));
      hl.setAttribute('x2', String(x(best.p.t)));
      hl.setAttribute('visibility', 'visible');
      hd.innerHTML = shown.map((n) => `<circle cx="${x(n.p.t)}" cy="${y(n.p.v)}" r="3.5" fill="${n.s.color}" stroke="#15151c" stroke-width="1.5"/>`).join('');
      tip.innerHTML = `${fmtDate(best.p.t, 0)} · ${shown.map((n) => `<span style="color:${n.s.color}">${escapeHtml(n.s.label)} ${escapeHtml(fmt(n.p.v))}</span>`).join(' · ')}`;
      tip.style.left = `${Math.max(90, Math.min(W - 90, x(best.p.t)))}px`;
      tip.style.top = `-6px`;
      tip.style.opacity = '1';
    };
    svg.onmouseleave = () => {
      hl.setAttribute('visibility', 'hidden');
      hd.innerHTML = '';
      tip.style.opacity = '0';
    };
  };
  draw();
  new ResizeObserver(() => draw()).observe(el);
}
