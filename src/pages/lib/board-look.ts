import type { BoardTheme, PieceSet, Settings } from '../../shared/types';

export const BOARD_THEMES: Record<BoardTheme, { label: string; light: string; dark: string }> = {
  slate: { label: 'Slate', light: '#C9CFDA', dark: '#7D89A0' },
  walnut: { label: 'Walnut', light: '#ECD6B4', dark: '#B4875F' },
  sage: { label: 'Sage', light: '#E3E8D7', dark: '#86A27A' },
};

/** Piece sets shipped in public/pieces (credits in the README). */
export const PIECE_SETS: Record<PieceSet, { label: string }> = {
  cburnett: { label: 'Classic' },
  merida: { label: 'Merida' },
  mpchess: { label: 'Modern' },
};

const ROLES = { pawn: 'P', knight: 'N', bishop: 'B', rook: 'R', queen: 'Q', king: 'K' } as const;

export function pieceUrl(set: PieceSet, color: 'white' | 'black', role: keyof typeof ROLES): string {
  return `pieces/${set}/${color[0]}${ROLES[role]}.svg`;
}

export function boardSvg(light: string, dark: string): string {
  let rects = '';
  for (let r = 0; r < 8; r++)
    for (let f = 0; f < 8; f++) if ((r + f) % 2 === 1) rects += `<rect x="${f}" y="${r}" width="1" height="1"/>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8" shape-rendering="crispEdges"><rect width="8" height="8" fill="${light}"/><g fill="${dark}">${rects}</g></svg>`;
  return `url("data:image/svg+xml;utf8,${encodeURIComponent(svg)}")`;
}

type Look = Pick<Settings, 'boardTheme' | 'pieceSet'>;

const CACHE_KEY = 'blundr:look';
const preloaded = new Set<PieceSet>();

/** Applies the board theme and piece set to every chessground board on the page. */
export function applyBoardLook(look: Partial<Look>) {
  const t = BOARD_THEMES[look.boardTheme as BoardTheme] ?? BOARD_THEMES.slate;
  const set: PieceSet = look.pieceSet && look.pieceSet in PIECE_SETS ? look.pieceSet : 'cburnett';
  let style = document.getElementById('board-look') as HTMLStyleElement | null;
  if (!style) {
    style = document.createElement('style');
    style.id = 'board-look';
    document.head.append(style);
  }
  const pieces = (['white', 'black'] as const)
    .flatMap((c) => (Object.keys(ROLES) as (keyof typeof ROLES)[]).map((r) => `.cg-wrap piece.${r}.${c}{background-image:url(${pieceUrl(set, c, r)})}`))
    .join('\n');
  style.textContent = `
    cg-board { background-color: ${t.light}; background-image: ${boardSvg(t.light, t.dark)}; }
    :root { --sq-light: ${t.light}; --sq-dark: ${t.dark}; }
    ${pieces}`;
  if (!preloaded.has(set)) {
    preloaded.add(set);
    for (const c of ['white', 'black'] as const)
      for (const r of Object.keys(ROLES) as (keyof typeof ROLES)[]) new Image().src = pieceUrl(set, c, r);
  }
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify({ boardTheme: look.boardTheme, pieceSet: set }));
  } catch {
    /* storage full or disabled: the look still applies */
  }
}

/**
 * Applies the last known look right away (no flash of the default theme), then the
 * saved settings, and follows every later change, including ones made in another tab.
 */
export function initBoardLook(onChange?: (s: Partial<Settings>) => void) {
  try {
    const cached = JSON.parse(localStorage.getItem(CACHE_KEY) ?? 'null');
    if (cached) applyBoardLook(cached);
  } catch {
    /* ignore a broken cache */
  }
  void chrome.storage.local.get('settings').then(({ settings }) => applyBoardLook((settings ?? {}) as Partial<Settings>));
  chrome.storage.local.onChanged.addListener((changes) => {
    const next = changes.settings?.newValue as Partial<Settings> | undefined;
    if (!next) return;
    applyBoardLook(next);
    onChange?.(next);
  });
}
