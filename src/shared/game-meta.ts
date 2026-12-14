import { pgnHeaders } from './chesscom';
import type { GameEntry, GameRecord, TimeClass } from './types';

/** Words chess.com's URL slugs lose their apostrophe or hyphen in. */
const NAME_FIXES: [RegExp, string][] = [
  [/\b(King|Queen|Bishop|Alekhine|Petrov|Owen|Bird|Damiano|Grob|Larsen|Lasker|Morphy|Steinitz|Philidor|Anderssen)s\b/g, "$1's"],
  [/\bVan t\b/g, "Van't"],
  [/\bReti\b/g, 'Réti'],
  [/\bCaro Kann\b/g, 'Caro-Kann'],
  [/\bNimzo (Indian|Larsen)\b/g, 'Nimzo-$1'],
  [/\bNimzowitsch Larsen\b/g, 'Nimzowitsch-Larsen'],
  [/\bBogo Indian\b/g, 'Bogo-Indian'],
  [/\bSemi (Slav|Tarrasch)\b/g, 'Semi-$1'],
  [/\bSmith Morra\b/g, 'Smith-Morra'],
  [/\bBlackmar Diemer\b/g, 'Blackmar-Diemer'],
  [/\bRapport Jobava\b/g, 'Rapport-Jobava'],
  [/\bSt George\b/g, 'St. George'],
];

/** "Queens Pawn Opening" → "Queen's Pawn Opening", "Caro Kann Defense" → "Caro-Kann Defense". */
export function cleanOpeningName(name?: string): string | undefined {
  const n = name?.replace(/\s+/g, ' ').trim();
  if (!n || /^(undefined|unknown|\?)$/i.test(n)) return undefined;
  return NAME_FIXES.reduce((out, [re, to]) => out.replace(re, to), n);
}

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
  return cleanOpeningName(words.join(' '));
}

/** "Sicilian Defense Old Sicilian" → "Sicilian Defense"; "King's Pawn Opening" → "King's Pawn Opening". */
export function openingFamily(name?: string): string | undefined {
  name = cleanOpeningName(name);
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
  const openingName = openingNameFromUrl(h.ECOUrl) ?? cleanOpeningName(h.Opening);
  return {
    ...rec,
    timeClass: timeClassOf(rec.timeControl ?? h.TimeControl, rec.timeClass),
    eco: h.ECO && h.ECO !== '?' ? h.ECO : undefined,
    openingName,
    openingFamily: openingFamily(openingName),
    ...extra,
  };
}
