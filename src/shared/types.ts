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
  | 'best'
  | 'excellent'
  | 'good'
  | 'inaccuracy'
  | 'mistake'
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
  /** Drop in the mover's winning chances, 0..100. */
  winDrop: number;
  accuracy: number;
  /** Mover's clock: seconds left before the move, after it, and spent on it. */
  clockBefore?: number;
  clockLeft?: number;
  timeSpent?: number;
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
  opening?: string;
}

export type DepthSetting = 'normal' | 'deep';
export type BoardTheme = 'slate' | 'walnut' | 'sage';

export interface Settings {
  autoPopup: boolean;
  depth: DepthSetting;
  boardTheme: BoardTheme;
}

/** What the content script knows about the current Chess.com tab. */
export type PageState =
  | { kind: 'none' }
  | { kind: 'playing' }
  | { kind: 'unknown' }
  | { kind: 'finished'; game: GameRecord | null };

export type Message =
  | { type: 'page-state'; playing: boolean }
  | { type: 'game-finished'; game: GameRecord }
  | { type: 'open-review'; game?: GameRecord; id?: string }
  | { type: 'get-page-state' };
