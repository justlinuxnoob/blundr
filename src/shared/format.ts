import type { Color, GameRecord, GameResult } from './types';

export function formatTimeControl(tc?: string): string | undefined {
  if (!tc || tc === '-') return undefined;
  if (tc.includes('/')) return 'Daily';
  const [base, inc] = tc.split('+').map(Number);
  if (!Number.isFinite(base)) return undefined;
  const baseStr = base >= 60 ? `${+(base / 60).toFixed(1)}` : `${base}s`;
  if (inc) return `${baseStr} | ${inc}`;
  return base >= 60 ? `${baseStr} min` : `${base} sec`;
}

export type Outcome = 'win' | 'loss' | 'draw' | 'unknown';

export function outcomeFor(result: GameResult, color?: Color): Outcome {
  if (result === '1/2-1/2') return 'draw';
  if (result === '*' || !color) return 'unknown';
  const whiteWon = result === '1-0';
  return (color === 'white') === whiteWon ? 'win' : 'loss';
}

export function opponentOf(game: GameRecord): string {
  if (game.userColor) return game.userColor === 'white' ? game.black.name : game.white.name;
  return `${game.white.name} vs ${game.black.name}`;
}

/** "You won", "You lost", "Draw", or "White won" when we don't know your side. */
export function resultHeadline(game: GameRecord): string {
  const o = outcomeFor(game.result, game.userColor);
  if (o === 'win') return 'You won';
  if (o === 'loss') return 'You lost';
  if (o === 'draw') return 'Draw';
  if (game.result === '1-0') return 'White won';
  if (game.result === '0-1') return 'Black won';
  return 'Game over';
}

/** "You won vs Magnus · 10 min" */
export function gameSummaryLine(game: GameRecord): string {
  const parts = [game.userColor ? `${resultHeadline(game)} vs ${opponentOf(game)}` : `${game.white.name} vs ${game.black.name}`];
  const tc = formatTimeControl(game.timeControl);
  if (tc) parts.push(tc);
  return parts.join(' · ');
}

export function formatDate(ms: number): string {
  const d = new Date(ms);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  if (sameDay) return `Today, ${d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`;
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return d.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric',
  });
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

/** Small, stable hash for building IDs of games that have no Chess.com ID. */
export function hashString(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}
