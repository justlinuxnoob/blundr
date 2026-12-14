import { Chess } from 'chess.js';
import type { Color } from './types';

/*
 * Moves the user plays on the review board. The game itself is the main line
 * (plies 0..n); every other move starts a variation that hangs off a main-line
 * position or off another variation move, and can branch again.
 */

/** Where the board is: a main-line position (after `ply` plies) or a variation move. */
export type Cursor = { main: number } | { node: number };

export interface VarNode {
  id: number;
  parent: Cursor;
  san: string;
  uci: string;
  from: string;
  to: string;
  color: Color;
  fenBefore: string;
  fen: string;
  captured: boolean;
  /** Full-move number of this move. */
  moveNo: number;
  children: number[];
}

export interface MainPly {
  uci: string;
}

export const isMain = (c: Cursor): c is { main: number } => 'main' in c;
export const sameCursor = (a: Cursor, b: Cursor) =>
  isMain(a) ? isMain(b) && a.main === b.main : !isMain(b) && a.node === b.node;

const parseUci = (uci: string) => ({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });

/** Legal moves from a position as chessground "dests": from-square → to-squares. */
export function legalDests(fen: string): Map<string, string[]> {
  const dests = new Map<string, string[]>();
  const c = new Chess(fen);
  for (const m of c.moves({ verbose: true })) {
    const list = dests.get(m.from) ?? [];
    if (!list.includes(m.to)) list.push(m.to);
    dests.set(m.from, list);
  }
  return dests;
}

/** Whether moving from → to is a pawn promotion (the user must pick a piece). */
export function isPromotion(fen: string, from: string, to: string): boolean {
  return new Chess(fen).moves({ verbose: true }).some((m) => m.from === from && m.to === to && !!m.promotion);
}

export class VariationTree {
  readonly nodes = new Map<number, VarNode>();
  /** Variations starting from each main-line position. */
  readonly branches = new Map<number, number[]>();
  private nextId = 1;

  constructor(
    private mainFens: string[],
    private mainPlies: MainPly[],
  ) {}

  get mainLength() {
    return this.mainPlies.length;
  }

  fen(c: Cursor): string {
    return isMain(c) ? this.mainFens[c.main] : this.nodes.get(c.node)!.fen;
  }

  node(c: Cursor): VarNode | undefined {
    return isMain(c) ? undefined : this.nodes.get(c.node);
  }

  childrenOf(c: Cursor): number[] {
    return isMain(c) ? this.branches.get(c.main) ?? [] : this.nodes.get(c.node)!.children;
  }

  /**
   * Plays `uci` from cursor `c`. Returns where the board is afterwards: the
   * main line when the move is the game move, an existing variation move when
   * it was played before, or a new variation move. Null if the move is illegal.
   */
  play(c: Cursor, uci: string): Cursor | null {
    if (isMain(c) && this.mainPlies[c.main]?.uci === uci) return { main: c.main + 1 };
    const existing = this.childrenOf(c).find((id) => this.nodes.get(id)!.uci === uci);
    if (existing !== undefined) return { node: existing };

    const fenBefore = this.fen(c);
    const chess = new Chess(fenBefore);
    let m;
    try {
      m = chess.move(parseUci(uci));
    } catch {
      return null;
    }
    const id = this.nextId++;
    this.nodes.set(id, {
      id,
      parent: c,
      san: m.san,
      uci: m.lan,
      from: m.from,
      to: m.to,
      color: m.color === 'w' ? 'white' : 'black',
      fenBefore,
      fen: chess.fen(),
      captured: !!m.captured,
      moveNo: Number(fenBefore.split(' ')[5]),
      children: [],
    });
    if (isMain(c)) this.branches.set(c.main, [...(this.branches.get(c.main) ?? []), id]);
    else this.nodes.get(c.node)!.children.push(id);
    return { node: id };
  }

  /** One move back along the current line. */
  prev(c: Cursor): Cursor {
    return isMain(c) ? { main: Math.max(0, c.main - 1) } : this.nodes.get(c.node)!.parent;
  }

  /** One move forward along the current line (the first continuation in a variation). */
  next(c: Cursor): Cursor {
    if (isMain(c)) return { main: Math.min(this.mainPlies.length, c.main + 1) };
    const first = this.nodes.get(c.node)!.children[0];
    return first !== undefined ? { node: first } : c;
  }

  /** The main-line position a variation starts from. */
  root(c: Cursor): number {
    let cur = c;
    while (!isMain(cur)) cur = this.nodes.get(cur.node)!.parent;
    return cur.main;
  }

  /** The variation moves from the main line to `c`, in order. */
  path(c: Cursor): VarNode[] {
    const out: VarNode[] = [];
    let cur = c;
    while (!isMain(cur)) {
      const n = this.nodes.get(cur.node)!;
      out.unshift(n);
      cur = n.parent;
    }
    return out;
  }
}
