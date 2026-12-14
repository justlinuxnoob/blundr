import type { BoardTheme } from '../../shared/types';

export const BOARD_THEMES: Record<BoardTheme, { label: string; light: string; dark: string }> = {
  slate: { label: 'Slate', light: '#C9CFDA', dark: '#7D89A0' },
  walnut: { label: 'Walnut', light: '#ECD6B4', dark: '#B4875F' },
  sage: { label: 'Sage', light: '#E3E8D7', dark: '#86A27A' },
};

export function boardSvg(light: string, dark: string): string {
  let rects = '';
  for (let r = 0; r < 8; r++)
    for (let f = 0; f < 8; f++) if ((r + f) % 2 === 1) rects += `<rect x="${f}" y="${r}" width="1" height="1"/>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8" shape-rendering="crispEdges"><rect width="8" height="8" fill="${light}"/><g fill="${dark}">${rects}</g></svg>`;
  return `url("data:image/svg+xml;utf8,${encodeURIComponent(svg)}")`;
}

/** Applies the theme to every chessground board on the page. */
export function applyBoardTheme(theme: BoardTheme) {
  const t = BOARD_THEMES[theme] ?? BOARD_THEMES.slate;
  let style = document.getElementById('board-theme') as HTMLStyleElement | null;
  if (!style) {
    style = document.createElement('style');
    style.id = 'board-theme';
    document.head.append(style);
  }
  style.textContent = `
    cg-board { background-color: ${t.light}; background-image: ${boardSvg(t.light, t.dark)}; }
    :root { --sq-light: ${t.light}; --sq-dark: ${t.dark}; }`;
}
