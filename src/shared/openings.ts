import { Chess } from 'chess.js';

/**
 * A compact opening book of mainstream theory. Any position reached along one of
 * these lines counts as "Book". Small on purpose: it covers the openings people
 * actually play without shipping a large database.
 */
const LINES: [string, string][] = [
  ["King's Pawn Opening", 'e4'],
  ["Open Game", 'e4 e5'],
  ["King's Knight Opening", 'e4 e5 Nf3'],
  ['Italian Game', 'e4 e5 Nf3 Nc6 Bc4'],
  ['Giuoco Piano', 'e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d4 exd4 cxd4'],
  ['Giuoco Pianissimo', 'e4 e5 Nf3 Nc6 Bc4 Bc5 d3 Nf6 c3 d6 O-O O-O'],
  ['Italian Game: Two Knights', 'e4 e5 Nf3 Nc6 Bc4 Nf6 d3 Be7 O-O O-O'],
  ['Two Knights Defense', 'e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5 Na5 Bb5+ c6 dxc6 bxc6'],
  ['Evans Gambit', 'e4 e5 Nf3 Nc6 Bc4 Bc5 b4 Bxb4 c3 Ba5 d4'],
  ['Ruy Lopez', 'e4 e5 Nf3 Nc6 Bb5'],
  ['Ruy Lopez: Morphy Defense', 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 d6 c3 O-O h3'],
  ['Ruy Lopez: Exchange', 'e4 e5 Nf3 Nc6 Bb5 a6 Bxc6 dxc6 O-O f6'],
  ['Ruy Lopez: Berlin Defense', 'e4 e5 Nf3 Nc6 Bb5 Nf6 O-O Nxe4 d4 Nd6 Bxc6 dxc6 dxe5 Nf5 Qxd8+ Kxd8'],
  ['Scotch Game', 'e4 e5 Nf3 Nc6 d4 exd4 Nxd4 Nf6 Nxc6 bxc6 e5 Qe7 Qe2 Nd5 c4'],
  ['Scotch Game: Classical', 'e4 e5 Nf3 Nc6 d4 exd4 Nxd4 Bc5 Be3 Qf6 c3 Nge7'],
  ['Four Knights Game', 'e4 e5 Nf3 Nc6 Nc3 Nf6 Bb5 Bb4 O-O O-O d3 d6'],
  ['Four Knights: Scotch', 'e4 e5 Nf3 Nc6 Nc3 Nf6 d4 exd4 Nxd4 Bb4 Nxc6 bxc6 Bd3 d5'],
  ['Petrov Defense', 'e4 e5 Nf3 Nf6 Nxe5 d6 Nf3 Nxe4 d4 d5 Bd3'],
  ['Philidor Defense', 'e4 e5 Nf3 d6 d4 Nf6 Nc3 Nbd7'],
  ["King's Gambit", 'e4 e5 f4 exf4 Nf3 g5'],
  ['Vienna Game', 'e4 e5 Nc3 Nf6 f4 d5 fxe5 Nxe4'],
  ['Vienna Game', 'e4 e5 Nc3 Nc6 Bc4 Nf6 d3'],
  ['Center Game', 'e4 e5 d4 exd4 Qxd4 Nc6 Qe3'],
  ['Bishop\'s Opening', 'e4 e5 Bc4 Nf6 d3 c6 Nf3 d5'],
  ['Sicilian Defense', 'e4 c5'],
  ['Sicilian: Open', 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3'],
  ['Sicilian: Najdorf', 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Be3 e5 Nb3 Be6 f3'],
  ['Sicilian: Najdorf', 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Bg5 e6 f4'],
  ['Sicilian: Dragon', 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 g6 Be3 Bg7 f3 O-O Qd2 Nc6'],
  ['Sicilian: Classical', 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 Nc6 Bg5 e6 Qd2'],
  ['Sicilian: Scheveningen', 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 e6 Be2 a6 O-O'],
  ['Sicilian: Sveshnikov', 'e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 Nf6 Nc3 e5 Ndb5 d6 Bg5 a6 Na3 b5'],
  ['Sicilian: Taimanov', 'e4 c5 Nf3 e6 d4 cxd4 Nxd4 Nc6 Nc3 Qc7 Be3 a6'],
  ['Sicilian: Kan', 'e4 c5 Nf3 e6 d4 cxd4 Nxd4 a6 Bd3 Nf6 O-O'],
  ['Sicilian: Accelerated Dragon', 'e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 g6 c4 Bg7 Be3 Nf6 Nc3'],
  ['Sicilian: Alapin', 'e4 c5 c3 Nf6 e5 Nd5 d4 cxd4 Nf3 Nc6'],
  ['Sicilian: Alapin', 'e4 c5 c3 d5 exd5 Qxd5 d4 Nf6 Nf3'],
  ['Sicilian: Closed', 'e4 c5 Nc3 Nc6 g3 g6 Bg2 Bg7 d3 d6'],
  ['Sicilian: Rossolimo', 'e4 c5 Nf3 Nc6 Bb5 g6 O-O Bg7 Re1'],
  ['Sicilian: Moscow', 'e4 c5 Nf3 d6 Bb5+ Bd7 Bxd7+ Qxd7'],
  ['Sicilian: Smith-Morra Gambit', 'e4 c5 d4 cxd4 c3 dxc3 Nxc3 Nc6 Nf3 d6 Bc4'],
  ['Sicilian: Grand Prix', 'e4 c5 Nc3 Nc6 f4 g6 Nf3 Bg7'],
  ['French Defense', 'e4 e6 d4 d5'],
  ['French: Advance', 'e4 e6 d4 d5 e5 c5 c3 Nc6 Nf3 Qb6'],
  ['French: Exchange', 'e4 e6 d4 d5 exd5 exd5 Nf3 Nf6 Bd3'],
  ['French: Tarrasch', 'e4 e6 d4 d5 Nd2 Nf6 e5 Nfd7 Bd3 c5 c3 Nc6'],
  ['French: Winawer', 'e4 e6 d4 d5 Nc3 Bb4 e5 c5 a3 Bxc3+ bxc3 Ne7'],
  ['French: Classical', 'e4 e6 d4 d5 Nc3 Nf6 Bg5 Be7 e5 Nfd7 Bxe7 Qxe7'],
  ['Caro-Kann Defense', 'e4 c6 d4 d5'],
  ['Caro-Kann: Advance', 'e4 c6 d4 d5 e5 Bf5 Nf3 e6 Be2 c5'],
  ['Caro-Kann: Classical', 'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5 Ng3 Bg6 h4 h6 Nf3 Nd7'],
  ['Caro-Kann: Exchange', 'e4 c6 d4 d5 exd5 cxd5 Bd3 Nc6 c3 Nf6'],
  ['Caro-Kann: Two Knights', 'e4 c6 Nc3 d5 Nf3 Bg4 h3 Bxf3 Qxf3'],
  ['Scandinavian Defense', 'e4 d5 exd5 Qxd5 Nc3 Qa5 d4 Nf6 Nf3 c6'],
  ['Scandinavian: Modern', 'e4 d5 exd5 Nf6 d4 Nxd5 Nf3 g6'],
  ['Pirc Defense', 'e4 d6 d4 Nf6 Nc3 g6 Nf3 Bg7 Be2 O-O O-O'],
  ['Modern Defense', 'e4 g6 d4 Bg7 Nc3 d6'],
  ['Alekhine Defense', 'e4 Nf6 e5 Nd5 d4 d6 Nf3 Bg4'],
  ["Queen's Pawn Opening", 'd4'],
  ["Queen's Pawn Game", 'd4 d5'],
  ["Queen's Gambit", 'd4 d5 c4'],
  ["Queen's Gambit Declined", 'd4 d5 c4 e6 Nc3 Nf6 Bg5 Be7 e3 O-O Nf3'],
  ["Queen's Gambit Declined: Exchange", 'd4 d5 c4 e6 Nc3 Nf6 cxd5 exd5 Bg5 Be7 e3'],
  ["Queen's Gambit Accepted", 'd4 d5 c4 dxc4 Nf3 Nf6 e3 e6 Bxc4 c5 O-O a6'],
  ['Slav Defense', 'd4 d5 c4 c6 Nf3 Nf6 Nc3 dxc4 a4 Bf5 e3 e6 Bxc4'],
  ['Semi-Slav Defense', 'd4 d5 c4 c6 Nf3 Nf6 Nc3 e6 e3 Nbd7 Bd3 dxc4 Bxc4 b5'],
  ['Albin Countergambit', 'd4 d5 c4 e5 dxe5 d4 Nf3 Nc6'],
  ['London System', 'd4 d5 Bf4 Nf6 e3 e6 Nf3 c5 c3 Nc6 Nbd2 Bd6 Bg3'],
  ['London System', 'd4 Nf6 Bf4 g6 e3 Bg7 Nf3 O-O Be2 d6 h3'],
  ['London System', 'd4 d5 Nf3 Nf6 Bf4 c5 e3 Nc6 c3'],
  ['Colle System', 'd4 d5 Nf3 Nf6 e3 e6 Bd3 c5 c3 Nc6 Nbd2 Bd6 O-O O-O'],
  ['Jobava London', 'd4 d5 Nc3 Nf6 Bf4 e6 e3'],
  ['Indian Defense', 'd4 Nf6'],
  ["King's Indian Defense", 'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Nf3 O-O Be2 e5 O-O Nc6 d5 Ne7'],
  ["King's Indian: Sämisch", 'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6 f3 O-O Be3'],
  ['Grünfeld Defense', 'd4 Nf6 c4 g6 Nc3 d5 cxd5 Nxd5 e4 Nxc3 bxc3 Bg7 Nf3 c5'],
  ['Nimzo-Indian Defense', 'd4 Nf6 c4 e6 Nc3 Bb4 e3 O-O Bd3 d5 Nf3 c5 O-O'],
  ['Nimzo-Indian: Classical', 'd4 Nf6 c4 e6 Nc3 Bb4 Qc2 O-O a3 Bxc3+ Qxc3'],
  ["Queen's Indian Defense", 'd4 Nf6 c4 e6 Nf3 b6 g3 Ba6 b3 Bb4+ Bd2 Be7'],
  ['Bogo-Indian Defense', 'd4 Nf6 c4 e6 Nf3 Bb4+ Bd2 Qe7'],
  ['Catalan Opening', 'd4 Nf6 c4 e6 g3 d5 Bg2 Be7 Nf3 O-O O-O dxc4 Qc2 a6'],
  ['Benoni Defense', 'd4 Nf6 c4 c5 d5 e6 Nc3 exd5 cxd5 d6 e4 g6 Nf3 Bg7'],
  ['Benko Gambit', 'd4 Nf6 c4 c5 d5 b5 cxb5 a6 bxa6 g6 Nc3 Bxa6'],
  ['Dutch Defense', 'd4 f5 g3 Nf6 Bg2 e6 Nf3 Be7 O-O O-O c4 d6'],
  ['Dutch: Leningrad', 'd4 f5 c4 Nf6 g3 g6 Bg2 Bg7 Nf3 O-O O-O d6'],
  ['Trompowsky Attack', 'd4 Nf6 Bg5 Ne4 Bf4 c5 f3 Qa5+ c3 Nf6'],
  ['English Opening', 'c4'],
  ['English: Symmetrical', 'c4 c5 Nc3 Nc6 g3 g6 Bg2 Bg7 Nf3'],
  ['English: Reversed Sicilian', 'c4 e5 Nc3 Nf6 g3 d5 cxd5 Nxd5 Bg2 Nb6'],
  ['English: Anglo-Indian', 'c4 Nf6 Nc3 e6 Nf3 d5 d4'],
  ['Réti Opening', 'Nf3 d5 c4 e6 g3 Nf6 Bg2 Be7 O-O O-O'],
  ['Réti Opening', 'Nf3 Nf6 g3 g6 Bg2 Bg7 O-O O-O d3 d6'],
  ["King's Indian Attack", 'Nf3 d5 g3 Nf6 Bg2 c6 O-O Bg4 d3 Nbd7'],
  ["Bird's Opening", 'f4 d5 Nf3 Nf6 e3 g6 Be2 Bg7 O-O O-O'],
  ['Larsen Opening', 'b3 e5 Bb2 Nc6 e3 d5'],
];

let book: Map<string, string> | undefined;

/** Position key ignoring move counters and en passant (stable across move orders). */
export function positionKey(fen: string): string {
  return fen.split(' ').slice(0, 3).join(' ');
}

function buildBook(): Map<string, string> {
  const map = new Map<string, string>();
  for (const [name, line] of LINES) {
    const chess = new Chess();
    for (const san of line.split(' ')) {
      try {
        chess.move(san);
      } catch {
        break;
      }
      const key = positionKey(chess.fen());
      // Keep the most specific name: later, longer lines override shorter prefixes only if new.
      if (!map.has(key)) map.set(key, name);
    }
  }
  return map;
}

/** Returns the opening name if this position is in the book. */
export function lookupBook(fen: string): string | undefined {
  book ??= buildBook();
  return book.get(positionKey(fen));
}
