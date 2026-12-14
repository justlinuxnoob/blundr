import { pgnHeaders } from './chesscom';
import type { GameEntry, GameRecord, TimeClass } from './types';

const FAMILY_END = /^(opening|defense|defence|game|gambit|attack|system|counterattack|countergambit)$/i;

/** "Sicilian-Defense-Old-Sicilian-3.Nc3" → "Sicilian Defense Old Sicilian". */
export function openingNameFromUrl(url?: string): string | undefined {
  const slug = url?.split('/openings/')[1]?.split(/[?#]/)[0];
  if (!slug) return undefined;
  const words = decodeURIComponent(slug)
    .split('-')
    .filter(Boolean)
    .filter((w) => !/^\d/.test(w) && !/\.\.\./.test(w));
  // Drop trailing move lists like "...Nf6" or "Nc3" fragments that follow a number.
  return words.join(' ').replace(/\s+/g, ' ').trim() || undefined;
}

/** "Sicilian Defense Old Sicilian" → "Sicilian Defense"; "Kings Pawn Opening" → "Kings Pawn Opening". */
export function openingFamily(name?: string): string | undefined {
  if (!name) return undefined;
  const words = name.split(' ');
  const end = words.findIndex((w) => FAMILY_END.test(w));
  if (end >= 0) return words.slice(0, end + 1).join(' ');
  return words.slice(0, 2).join(' ');
}

/** chess.com's split: base + 40 × increment under 3 min = bullet, under 10 = blitz, else rapid. */
export function timeClassOf(timeControl?: string, given?: string): TimeClass | undefined {
  if (given === 'bullet' || given === 'blitz' || given === 'rapid' || given === 'daily') return given;
  if (!timeControl || timeControl === '-') return undefined;
  if (timeControl.includes('/')) return 'daily';
  const [base, inc = 0] = timeControl.split('+').map(Number);
  if (!Number.isFinite(base)) return undefined;
  const est = base + 40 * inc;
  return est < 180 ? 'bullet' : est < 600 ? 'blitz' : 'rapid';
}

/** Adds what My games and Stats need (time class, opening) to a game record. */
export function entryFromRecord(rec: GameRecord, extra: Partial<GameEntry> = {}): GameEntry {
  const h = pgnHeaders(rec.pgn);
  const openingName = openingNameFromUrl(h.ECOUrl) ?? (h.Opening && h.Opening !== '?' ? h.Opening : undefined);
  return {
    ...rec,
    timeClass: timeClassOf(rec.timeControl ?? h.TimeControl, rec.timeClass),
    eco: h.ECO && h.ECO !== '?' ? h.ECO : undefined,
    openingName,
    openingFamily: openingFamily(openingName),
    ...extra,
  };
}
