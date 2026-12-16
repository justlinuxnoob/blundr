import { Chess } from 'chess.js';
import { gameIdFromUrl } from '../shared/chesscom';
import { hashString } from '../shared/format';
import type { Color, GameRecord, GameResult, PlayerInfo } from '../shared/types';

/*
 * Chess.com's markup changes over time, so every lookup here tries several
 * selectors and degrades gracefully. Nothing in this file evaluates positions:
 * it only reads what is already on the page.
 */

const BOARD_SEL = 'wc-chess-board, chess-board, #board-single, #board-play-computer, .board';
const MOVE_LIST_SEL =
  'wc-simple-move-list, wc-vertical-move-list, vertical-move-list, .vertical-move-list, .move-list, #move-list, .play-controller-moves';
const USERNAME_SEL =
  '[data-test-element="user-tagline-username"], .user-tagline-username, .user-username-component, .cc-user-username-component';
const RATING_SEL =
  '[data-cy="user-tagline-rating"], .user-tagline-rating, .cc-user-rating-white, .cc-user-rating-component, .rating-score-rating, .user-rating';
const PLAYER_SCOPES = ['.player-component', '.board-player-component', '.user-tagline-component', '.player-tagline'];

export const RESULT_RE = /^(1-0|0-1|½-½|1\/2-1\/2)$/;

export function findBoard(): HTMLElement | null {
  const boards = [...document.querySelectorAll<HTMLElement>(BOARD_SEL)].filter((b) => b.getBoundingClientRect().width > 100);
  return boards[0] ?? null;
}

export function findMoveList(): HTMLElement | null {
  return document.querySelector<HTMLElement>(MOVE_LIST_SEL);
}

const FIGURINE_FROM_CLASS: Record<string, string> = { knight: 'N', bishop: 'B', rook: 'R', queen: 'Q', king: 'K' };

function nodeToSan(node: Element): string {
  const clone = node.cloneNode(true) as Element;
  clone.querySelectorAll('[data-figurine], .icon-font-chess').forEach((el) => {
    let fig = el.getAttribute('data-figurine') ?? '';
    if (!fig) {
      const cls = [...el.classList].find((c) => /^(knight|bishop|rook|queen|king)-/.test(c));
      fig = cls ? FIGURINE_FROM_CLASS[cls.split('-')[0]] : '';
    }
    el.replaceWith(document.createTextNode(fig));
  });
  // Drop clock times that some layouts render inside the node. (Don't match on
  // "annotation": the SAN span itself has an "offset-for-annotation-icon" class.)
  clone.querySelectorAll('.time-white, .time-black, .move-time, [class*="clock"]').forEach((el) => el.remove());
  const text = (clone.textContent ?? '').replace(/\s+/g, '');
  const m = text.match(/O-O-O|O-O|[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](?:=?[QRBN])?/);
  if (!m) return '';
  const check = text.slice(text.indexOf(m[0]) + m[0].length).match(/^[+#]/)?.[0] ?? '';
  return m[0] + check;
}

/** Reads the main-line moves currently shown in the move list (SAN). */
export function scrapeMoves(): string[] {
  const list = findMoveList() ?? document.body;
  const nodes = [
    ...list.querySelectorAll(
      '.node.white-move, .node.black-move, .move .white.node, .move .black.node, [data-ply], .move-text-component',
    ),
  ].filter((n) => !n.closest('.subline, .variation, [class*="variation"]'));
  // Elements can match more than one selector form; keep outermost, document order.
  const unique = nodes.filter((n) => !nodes.some((o) => o !== n && o.contains(n)));
  return unique.map(nodeToSan).filter(Boolean);
}

/** Number of moves in the list; used to notice a game in motion. */
export function countMoves(): number {
  const list = findMoveList();
  if (!list) return 0;
  return list.querySelectorAll('.node.white-move, .node.black-move, .move .white.node, .move .black.node, [data-ply]').length;
}

function parseRating(el: Element | null): number | undefined {
  const m = el?.textContent?.match(/\d{2,4}/);
  return m ? Number(m[0]) : undefined;
}

/** Players nearest the top and bottom edge of the board. */
export function scrapePlayers(): { top?: PlayerInfo; bottom?: PlayerInfo } {
  const board = findBoard();
  const names = [...document.querySelectorAll<HTMLElement>(USERNAME_SEL)].filter((el) => el.textContent?.trim());
  if (!names.length) return {};
  let candidates = names;
  if (board) {
    const r = board.getBoundingClientRect();
    const near = names.filter((el) => {
      const e = el.getBoundingClientRect();
      return e.left < r.right + 80 && e.right > r.left - 80 && e.top > r.top - 160 && e.bottom < r.bottom + 160;
    });
    if (near.length >= 2) candidates = near;
  }
  const sorted = candidates.sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);
  const info = (el: HTMLElement): PlayerInfo => {
    let scope: Element | null = null;
    for (const sel of PLAYER_SCOPES) if ((scope = el.closest(sel))) break;
    scope ??= el.parentElement;
    return { name: el.textContent!.trim(), rating: parseRating(scope?.querySelector(RATING_SEL) ?? null) };
  };
  return { top: info(sorted[0]), bottom: sorted.length > 1 ? info(sorted[sorted.length - 1]) : undefined };
}

const NAME_RE = /^[A-Za-z0-9_-]{3,25}$/;

/** Parts of the page that show players (the game's own panels), never the logged-in user. */
const GAME_AREA =
  '[class*="board-layout"], [class*="player"], [class*="tagline"], [class*="game"], [class*="analysis"], [class*="review"], [class*="move-list"], [class*="chat"], [class*="leaderboard"], [class*="friends"], wc-chess-board';
/** The site's own navigation, where a logged-in user's profile link lives. */
const SITE_NAV = '#sb, nav, header, [class*="nav-"], [class*="sidebar"]';

function uniqueName(names: string[]): string | undefined {
  const set = [...new Set(names.filter((n) => NAME_RE.test(n)).map((n) => n.toLowerCase()))];
  return set.length === 1 ? names.find((n) => n.toLowerCase() === set[0]) : undefined;
}

/**
 * The Chess.com username of whoever is logged in, from the site navigation's
 * profile link or the page's own context data. Undefined for guests and
 * whenever the page is ambiguous (two different names). Links inside the
 * game's panels (player cards, the game list, chat) never count, so a
 * player's profile link can't be mistaken for the user's.
 */
export function loggedInUser(): string | undefined {
  const nav = [...document.querySelectorAll<HTMLAnchorElement>('a[href*="/member/"]')]
    .filter((a) => {
      const nav = a.closest(SITE_NAV);
      const area = a.closest(GAME_AREA);
      // A game panel at or inside the navigation element disqualifies the link;
      // a page-wide wrapper above it (say <main class="game-page">) doesn't.
      return !!nav && !(area && (area === nav || nav.contains(area)));
    })
    .map((a) => a.getAttribute('href')?.match(/\/member\/([A-Za-z0-9_-]+)/)?.[1] ?? '');
  const fromNav = uniqueName(nav);
  if (fromNav) return fromNav;

  const fromScripts: string[] = [];
  for (const sc of document.querySelectorAll('script:not([src])')) {
    const text = sc.textContent ?? '';
    if (!text.includes('"username"')) continue;
    for (const m of text.matchAll(/"user"\s*:\s*\{[^{}]*?"username"\s*:\s*"([A-Za-z0-9_-]{3,25})"/g)) fromScripts.push(m[1]);
  }
  return uniqueName(fromScripts);
}

/** The page offers Log In / Sign Up: nobody is logged in. */
export function isLoggedOut(): boolean {
  return !!document.querySelector('a[href*="/login_and_go"], a[href$="/login"], a[href*="/login?"]');
}

/**
 * The logged-in user, but only when they are one of this game's players, so
 * someone else's game is never labelled as "you". Guests get undefined.
 */
export function detectAccount(players: string[], knownUser?: string): string | undefined {
  const user = loggedInUser() ?? knownUser;
  if (!user) return undefined;
  return players.find((p) => p && p.toLowerCase() === user.toLowerCase());
}

export function boardFlipped(): boolean {
  const board = findBoard();
  return !!board && (board.classList.contains('flipped') || board.getAttribute('flipped') === 'true');
}

/** Result shown in the move list or the game-over dialog, if any. */
export function scrapeResult(players: { white: PlayerInfo; black: PlayerInfo }, userColor?: Color): GameResult {
  const list = findMoveList();
  if (list) {
    for (const el of list.querySelectorAll('*')) {
      if (el.children.length) continue;
      const t = el.textContent?.trim() ?? '';
      if (RESULT_RE.test(t)) return t === '½-½' ? '1/2-1/2' : (t as GameResult);
    }
  }
  const header = document.querySelector('[class*="game-over-modal-header-component"]');
  if (header && !isAbortedText()) {
    const cls = header.className;
    if (/whiteWon/i.test(cls)) return '1-0';
    if (/blackWon/i.test(cls)) return '0-1';
    if (/draw/i.test(cls)) return '1/2-1/2';
  }
  const modal = document.querySelector('[class*="game-over"], .board-modal-container');
  const text = (modal?.textContent ?? '').replace(/\s+/g, ' ').toLowerCase();
  if (!text) return '*';
  if (userColor && /you won/.test(text)) return userColor === 'white' ? '1-0' : '0-1';
  if (userColor && /you lost/.test(text)) return userColor === 'white' ? '0-1' : '1-0';
  if (/white won|white wins/.test(text)) return '1-0';
  if (/black won|black wins/.test(text)) return '0-1';
  if (/draw|stalemate|repetition|insufficient|agreement|50-move|50 move/.test(text)) return '1/2-1/2';
  const w = players.white.name.toLowerCase();
  const b = players.black.name.toLowerCase();
  if (w && text.includes(`${w} won`)) return '1-0';
  if (b && text.includes(`${b} won`)) return '0-1';
  return '*';
}

export function isAbortedText(): boolean {
  const modal = document.querySelector('[class*="game-over"], .board-modal-container');
  return /aborted/i.test(modal?.textContent ?? '');
}

/** Builds a GameRecord from what the page shows. Returns null without legal moves. */
export function scrapeGame(knownUser?: string): GameRecord | null {
  const sans = scrapeMoves();
  const chess = new Chess();
  for (const san of sans) {
    try {
      chess.move(san);
    } catch {
      break;
    }
  }
  if (chess.history().length === 0) return null;

  const flipped = boardFlipped();
  const { top, bottom } = scrapePlayers();
  const white = (flipped ? top : bottom) ?? { name: 'White' };
  const black = (flipped ? bottom : top) ?? { name: 'Black' };
  const account = detectAccount([white.name, black.name], knownUser);
  const userColor: Color | undefined = account
    ? account.toLowerCase() === white.name.toLowerCase()
      ? 'white'
      : 'black'
    : undefined;

  let result = scrapeResult({ white, black }, userColor);
  if (result === '*') {
    if (chess.isCheckmate()) result = chess.turn() === 'w' ? '0-1' : '1-0';
    else if (chess.isDraw()) result = '1/2-1/2';
  }

  const url = location.href;
  const gameId = gameIdFromUrl(url);
  const date = new Date();
  chess.setHeader('Event', 'Chess.com game');
  chess.setHeader('Site', 'Chess.com');
  chess.setHeader('Date', `${date.getFullYear()}.${String(date.getMonth() + 1).padStart(2, '0')}.${String(date.getDate()).padStart(2, '0')}`);
  chess.setHeader('White', white.name);
  chess.setHeader('Black', black.name);
  chess.setHeader('Result', result);
  if (white.rating) chess.setHeader('WhiteElo', String(white.rating));
  if (black.rating) chess.setHeader('BlackElo', String(black.rating));

  const movesKey = chess.history().join(' ');
  return {
    id: gameId ?? `local-${hashString(`${white.name}|${black.name}|${movesKey}`)}`,
    url: gameId ? url : undefined,
    pgn: chess.pgn(),
    white,
    black,
    userColor,
    account,
    owner: account ? 'mine' : 'other',
    result,
    endedAt: Date.now(),
    source: 'dom',
  };
}
