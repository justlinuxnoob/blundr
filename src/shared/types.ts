export type Color = 'white' | 'black';
export type GameResult = '1-0' | '0-1' | '1/2-1/2' | '*';

export interface PlayerInfo {
  name: string;
  rating?: number;
}

/** A finished game, as captured from Chess.com (page or public API). */
export interface GameRecord {
  id: string;
  url?: string;
  pgn: string;
  white: PlayerInfo;
  black: PlayerInfo;
  /** Which side the extension user played. Only set when the page shows who is logged in. */
  userColor?: Color;
  /** Chess.com username of the logged-in user who captured this game, if any. */
  account?: string;
  /** "mine" when the user played in it, "other" for another player's game (1.9+; absent = older record). */
  owner?: 'mine' | 'other';
  result: GameResult;
  termination?: string;
  timeControl?: string;
  timeClass?: string;
  endedAt: number;
  source: 'api' | 'dom';
}

export type Classification =
  | 'book'
  | 'brilliant'
  | 'great'
  | 'tricky'
  | 'best'
  | 'excellent'
  | 'good'
  | 'inaccuracy'
  | 'mistake'
  | 'miss'
  | 'blunder';

/** Engine evaluation of a position, always from White's point of view. */
export interface PositionEval {
  /** White's winning chances, 0..100. */
  win: number;
  cp?: number;
  mate?: number;
  /** Best move in UCI notation. */
  best?: string;
  /** Principal variation in UCI notation. */
  pv: string[];
  /** Second-best engine line (MultiPV 2), White POV like everything here. */
  second?: { move: string; win: number; cp?: number; mate?: number };
  depth: number;
  terminal?: 'checkmate' | 'stalemate' | 'draw';
}

export interface MoveReview {
  ply: number;
  color: Color;
  san: string;
  uci: string;
  fenBefore: string;
  fenAfter: string;
  classification: Classification;
  /** Drop in the mover's winning chances, 0..100 (rating-aware expected points). */
  winDrop: number;
  /** Mover's winning chances before the move, 0..100 (rating-aware; 1.4+). */
  winBefore?: number;
  accuracy: number;
  /** Mover's clock: seconds left before the move, after it, and spent on it. */
  clockBefore?: number;
  clockLeft?: number;
  timeSpent?: number;
  /** Set when classification is "tricky" (2.0+). */
  tricky?: TrickyInfo;
}

/** A Tricky move: Good or better, and the opponent has only one good answer. */
export interface TrickyInfo {
  /** What the move is without the Tricky label: best, excellent or good. */
  base: Classification;
  /** The one reply that holds (UCI). */
  reply: string;
  /** A natural-looking reply that loses (a capture or a check), SAN: the trap. */
  trap?: string;
  /** The opponent played a losing reply. */
  fell: boolean;
}

/** One of the opponent's candidate replies, White POV like every eval here. */
export interface ReplyLine {
  move: string;
  win: number;
  cp?: number;
  mate?: number;
}

export type ClassCounts = Record<Classification, number>;

export interface SavedReview extends GameRecord {
  reviewedAt: number;
  /** Search depth (reviews before 1.2); 0 when a node budget was used. */
  depth: number;
  /** "Normal" or "Deep" node budget (1.2+). */
  budget?: string;
  startFen: string;
  positions: PositionEval[];
  moves: MoveReview[];
  accuracy: { white: number; black: number };
  counts: { white: ClassCounts; black: ClassCounts };
  /** Estimated performance rating for this game (1.4+). */
  gameRating?: { white?: number; black?: number };
  opening?: string;
}

export type DepthSetting = 'normal' | 'deep';
export type BoardTheme = 'slate' | 'walnut' | 'sage';
export type PieceSet = 'cburnett' | 'merida' | 'mpchess';

export interface Settings {
  autoPopup: boolean;
  /** Run a quick engine check on moves played on the review board. */
  exploreEval: boolean;
  depth: DepthSetting;
  boardTheme: BoardTheme;
  pieceSet: PieceSet;
  /** Move sounds on the review board. */
  sounds: boolean;
  /** Volume of the board sounds, 0 to 1. */
  soundVolume: number;
  /** Show the Tricky label (otherwise those moves show as Best, Excellent or Good). */
  showTricky: boolean;
}

/** What the content script knows about the current Chess.com tab. */
export interface PageGame {
  /** Chess.com game id from the URL, when there is one. */
  gameId?: string;
  /** The players' names as the page shows them. */
  players?: string[];
  /** The logged-in user, only when they are one of the players. */
  account?: string;
}

export type PageState =
  | { kind: 'none' }
  | ({ kind: 'playing' | 'spectating' | 'unknown' } & PageGame)
  | ({ kind: 'finished'; game: GameRecord | null } & PageGame);

export type Message =
  | { type: 'page-state'; playing: boolean }
  | { type: 'game-finished'; game: GameRecord }
  | { type: 'open-review'; game?: GameRecord; id?: string }
  | { type: 'get-page-state' }
  /** Looks a game up in the public archive (only finished games are there). */
  | { type: 'resolve-game'; gameId: string; players: string[]; account?: string };

export type TimeClass = 'bullet' | 'blitz' | 'rapid' | 'daily';
export type Phase = 'opening' | 'middlegame' | 'endgame';

/** What one player did in an analyzed game, kept small for the Stats page. */
export interface ColorSummary {
  accuracy: number;
  inaccuracies: number;
  mistakes: number;
  /** Misses (1.4+; absent in older summaries). */
  misses?: number;
  /** Tricky moves, and how many of them the opponent fell for (2.0+). */
  tricky?: number;
  trickyFell?: number;
  blunders: number;
  blundersByPhase: Record<Phase, number>;
  /** Blunders made with under 30 s on the clock. */
  timeTroubleBlunders: number;
  /** Blunders where the clock time is known (the base for the time-trouble %). */
  blundersWithClock: number;
}

/**
 * A game in My games: imported from the archive, captured after a game, or
 * reviewed. The full analysis lives separately (SavedReview, same id).
 */
export interface GameEntry extends GameRecord {
  timeClass?: TimeClass;
  eco?: string;
  /** Opening name from the PGN (chess.com ECOUrl), e.g. "Sicilian Defense Alapin Variation". */
  openingName?: string;
  /** Opening family used for grouping, e.g. "Sicilian Defense". */
  openingFamily?: string;
  imported?: boolean;
  analyzed?: boolean;
  reviewedAt?: number;
  accuracy?: { white: number; black: number };
  /** Book opening name from the analysis. */
  opening?: string;
  summary?: Record<Color, ColorSummary>;
}
