import type { Classification } from './types';

export const CLASS_COLOR: Record<Classification, string> = {
  brilliant: '#1BACA6',
  great: '#5C8BB0',
  tricky: '#A77BD6',
  book: '#B39A7C',
  best: '#26C281',
  excellent: '#5DBB63',
  good: '#7E97AD',
  inaccuracy: '#E9B53E',
  mistake: '#EE8A3A',
  miss: '#F0646E',
  blunder: '#EB4D4B',
};

/*
 * "!" and "?" drawn as strokes, not text, so they stay crisp at 14 px and don't depend on a font.
 * Drawn centered on x = 0 in the 20-unit icon box, then placed with `mark()`.
 */
const BANG = '<path d="M0 5.4v5.4" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/><circle cx="0" cy="14.3" r="1.45" fill="#fff"/>';
const QUESTION =
  '<path d="M-2.5 7.3a2.5 2.5 0 1 1 3.9 2.05c-.85.55-1.4 1-1.4 2.05" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/><circle cx="0" cy="14.3" r="1.45" fill="#fff"/>';
const mark = (glyph: string, x: number, scale = 1) =>
  `<g transform="translate(${x} 10) scale(${scale}) translate(0 -10)">${glyph}</g>`;

const GLYPH: Record<Classification, string> = {
  best: '<path d="M10 4.2l1.75 3.55 3.92.57-2.84 2.77.67 3.9L10 13.15 6.5 15l.67-3.9-2.84-2.77 3.92-.57z" fill="#fff"/>',
  brilliant: mark(BANG, 7.4, 0.92) + mark(BANG, 12.6, 0.92),
  great: mark(BANG, 10),
  // A fish hook: the move baits a natural reply that loses.
  tricky:
    '<circle cx="12" cy="4.9" r="1.45" fill="none" stroke="#fff" stroke-width="1.6"/><path d="M12 6.4v5.6a3.3 3.3 0 0 1-6.6 0V9.4l2.3 2.2" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
  excellent:
    '<path d="M5.3 9.2h2.1v6H5.3zM8.4 15.2V9.4l2.3-4.1c.9 0 1.6.8 1.4 1.7l-.4 1.8h2.8c.9 0 1.5.8 1.3 1.6l-.9 3.6c-.2.7-.8 1.2-1.5 1.2z" fill="#fff"/>',
  good: '<path d="M6.2 10.4l2.5 2.5 5.1-5.6" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>',
  inaccuracy: mark(QUESTION, 8.1, 0.8) + mark(BANG, 13.6, 0.8),
  mistake: mark(QUESTION, 10.4),
  miss: '<path d="M6.8 6.8l6.4 6.4M13.2 6.8l-6.4 6.4" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/>',
  blunder: mark(QUESTION, 6.9, 0.8) + mark(QUESTION, 13.3, 0.8),
  book: '<path d="M5.6 6.2c1.6-.5 3.1-.3 4.4.6 1.3-.9 2.8-1.1 4.4-.6v7.6c-1.6-.5-3.1-.3-4.4.6-1.3-.9-2.8-1.1-4.4-.6z" fill="#fff"/><path d="M10 6.8v7.6" stroke="' + '#B39A7C' + '" stroke-width="1"/>',
};

/** Round colored badge with a glyph, used in the move list and on the board. */
export function classIcon(c: Classification, size = 16): string {
  return `<svg class="cls-icon" width="${size}" height="${size}" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="10" fill="${CLASS_COLOR[c]}"/>${GLYPH[c]}</svg>`;
}

const ui = (d: string, extra = '') =>
  `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ${extra}>${d}</svg>`;

export const ICON = {
  first: ui('<path d="M4 3.5v9M12 3.5L6.5 8 12 12.5"/>'),
  prev: ui('<path d="M10 3.5L5.5 8 10 12.5"/>'),
  next: ui('<path d="M6 3.5L10.5 8 6 12.5"/>'),
  last: ui('<path d="M12 3.5v9M4 3.5L9.5 8 4 12.5"/>'),
  flip: ui('<path d="M4.5 2.5v11M2.5 4.5l2-2 2 2M11.5 13.5v-11M9.5 11.5l2 2 2-2"/>'),
  close: ui('<path d="M4 4l8 8M12 4l-8 8"/>'),
  games: ui('<rect x="2.5" y="2.5" width="11" height="11" rx="2"/><path d="M2.5 6.2h11M6.2 6.2v7.3"/>'),
  settings: ui('<circle cx="8" cy="8" r="2.2"/><path d="M8 1.8v1.6M8 12.6v1.6M14.2 8h-1.6M3.4 8H1.8M12.4 3.6l-1.1 1.1M4.7 11.3l-1.1 1.1M12.4 12.4l-1.1-1.1M4.7 4.7L3.6 3.6"/>'),
  trash: ui('<path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5"/>'),
  pause: ui('<path d="M5.5 3.5v9M10.5 3.5v9"/>'),
  refresh: ui('<path d="M13 8a5 5 0 1 1-1.5-3.6M13 2.5v3h-3"/>'),
  search: ui('<circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5L14 14"/>'),
  people: ui('<circle cx="6" cy="5.5" r="2.3"/><path d="M2 13c.4-2.3 2-3.6 4-3.6s3.6 1.3 4 3.6"/><path d="M10.4 3.4a2.3 2.3 0 0 1 0 4.3M11.6 9.6c1.3.4 2.2 1.6 2.4 3.4"/>'),
  stats: ui('<path d="M2.5 13.5h11M4.5 11V8M8 11V4.5M11.5 11V6.5"/>'),
  volume: ui('<path d="M2.5 6.2h2.2L8 3.5v9L4.7 9.8H2.5z"/><path d="M10.6 5.8a3 3 0 0 1 0 4.4M12.4 4.2a5.2 5.2 0 0 1 0 7.6"/>'),
  clock: ui('<circle cx="8" cy="8" r="5.8"/><path d="M8 4.8V8l2 1.4"/>'),
};

/** Inline logo mark, matches assets/logo.svg. */
export function logoMark(size = 22): string {
  const id = `bl${Math.random().toString(36).slice(2, 7)}`;
  return `<svg width="${size}" height="${size}" viewBox="0 0 128 128" aria-hidden="true"><defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FF6B66"/><stop offset="1" stop-color="#D7263D"/></linearGradient></defs><rect width="128" height="128" rx="30" fill="url(#${id})"/><g fill="none" stroke="#fff" stroke-width="12" stroke-linecap="round" stroke-linejoin="round"><path d="M30 46 a14 14 0 1 1 20 12.6 c-4 2 -6 5 -6 10"/><path d="M70 46 a14 14 0 1 1 20 12.6 c-4 2 -6 5 -6 10"/></g><circle cx="44" cy="90" r="7.5" fill="#fff"/><circle cx="84" cy="90" r="7.5" fill="#fff"/></svg>`;
}
