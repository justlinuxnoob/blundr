import { Chess } from 'chess.js';
import { lookupBook } from '../src/shared/openings';

/** Morphy vs Duke Karl / Count Isouard, Paris 1858 (the "Opera Game"). */
export const OPERA =
  'e4 e5 Nf3 d6 d4 Bg4 dxe5 Bxf3 Qxf3 dxe5 Bc4 Nf6 Qb3 Qe7 Nc3 c6 Bg5 b5 Nxb5 cxb5 Bxb5+ Nbd7 O-O-O Rd8 Rxd7 Rxd7 Rd1 Qe6 Bxd7+ Nxd7 Qb8+ Nxb8 Rd8#';

/** The move with this SAN at this full-move number, with the positions around it. */
export function operaMove(moveNo: number, san: string, color?: 'w' | 'b') {
  const chess = new Chess();
  for (const m of OPERA.split(' ')) {
    const before = chess.fen();
    const mv = chess.move(m);
    if (mv.san === san && Number(before.split(' ')[5]) === moveNo && (!color || mv.color === color)) {
      return { fenBefore: before, fenAfter: chess.fen(), uci: mv.lan, mover: mv.color === 'w' ? ('white' as const) : ('black' as const) };
    }
  }
  throw new Error(`${moveNo}. ${san} not found`);
}

/** Plies with book flags, as the review page builds them. */
export function plyList(sans: string) {
  const c = new Chess();
  const fens = [c.fen()];
  let inBook = true;
  const plies = sans.split(' ').map((san) => {
    const m = c.move(san);
    fens.push(c.fen());
    inBook = inBook && !!lookupBook(m.after);
    return { san: m.san, uci: m.lan, color: m.color === 'w' ? ('white' as const) : ('black' as const), fenBefore: m.before, fenAfter: m.after, to: m.to, book: inBook, captured: !!m.captured };
  });
  return { fens, plies };
}
