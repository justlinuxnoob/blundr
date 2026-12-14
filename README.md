<p align="center">
  <img src="assets/logo.svg" width="72" height="72" alt="Blundr logo">
</p>

<h1 align="center">Blundr</h1>

<p align="center">
  Free chess game review for Chess.com games, powered by Stockfish running in your browser.<br>
  No account, no server, no subscription. It only runs after your game is over.
</p>

---

Blundr is a Chrome extension (Manifest V3). When a game on Chess.com ends, a card slides in from the top-right corner. Click **Review game** and you get a full review in a new tab: every move classified, accuracy for both players, the key moments of the game, the best line for every mistake, an eval graph, and a time-usage chart.

## Screenshots

| Overview | Moves |
| --- | --- |
| ![Review overview](docs/screenshots/review-overview.png) | ![Move by move](docs/screenshots/review-moves.png) |

| My games | Toolbar popup | Settings |
| --- | --- | --- |
| ![My games](docs/screenshots/games.png) | ![Toolbar popup](docs/screenshots/popup.png) | ![Settings](docs/screenshots/settings.png) |

<!-- Placeholder: add a screenshot or GIF of the game-end card on Chess.com (docs/screenshots/game-end-card.png). -->

## Features

- **Game-end card** in the top-right corner of Chess.com with the result and a *Review game* button. Rendered in a Shadow DOM so Chess.com's styles can't break it. Hides itself after 20 seconds.
- **Toolbar popup**: *Review this game* on a finished game page, otherwise *Review last game*. During a game it only says *Finish your game first*.
- **Stockfish 19** (WebAssembly, lite NNUE, single-threaded) in a Web Worker, with MultiPV 2 so every position has a best and second-best line.
- **Move classifications** using chess.com's published expected-points cutoffs: Brilliant, Great, Best, Excellent, Good, Book, Inaccuracy, Mistake, Blunder. Icons appear in the move list and on the board.
- **Key moments**: the three biggest swings of the game in plain words, for example *"Move 23 Nxe5: Blunder, hangs the knight. Best was Nf5"*. Click one to jump there.
- **Accuracy** per player (Lichess formula) and a count of each classification.
- **Best move arrow and best line** for every move that wasn't the best.
- **Eval bar and eval graph**. Click the graph to jump to a move.
- **Time chart**: time spent on every move from the PGN clock data, with blunders made under 30 seconds left flagged as *Time trouble*.
- **My games**: every review is saved in IndexedDB and reopens instantly.
- **Settings**: game-end card on/off, analysis depth (Normal, depth 16, or Deep, depth 20), board theme, delete all saved games.
- **Keyboard**: `←` `→` step through moves, `Home` / `End` jump, `F` flips the board.

## How moves are classified

All thresholds live in [`src/shared/classify-config.ts`](src/shared/classify-config.ts). Win chance is the Lichess win% model, expressed as expected points (0 to 1) for the player who moved. *Loss* is how much the played move gives up compared to the engine's best move.

| Class | Rule |
| --- | --- |
| Best | The engine's top move |
| Excellent | Loss ≤ 0.02 |
| Good | 0.02 to 0.05 |
| Inaccuracy | 0.05 to 0.10 |
| Mistake | 0.10 to 0.20 |
| Blunder | More than 0.20 |
| Great | The best move, and the second-best move is at least 0.10 worse (the only good move). Not awarded when the position was already lost, for checkmating moves, or for plain recaptures. |
| Brilliant | A sound sacrifice. Best or near-best (loss ≤ 0.02); after the opponent's best captures are resolved by static exchange the player is down 2+ pawns (1+ below 1200 rating); win chance after the move ≥ 0.50; and the second-best move did not also leave the player completely winning. A sacrifice followed by forced mate within 6 moves always counts. |
| Book | Early moves that follow a small built-in opening book |

## Fair play

Chess.com does not allow assistance during a game. Blundr is built around that:

- The content script on Chess.com never runs an engine and never shows evaluations. It only reads the page to tell whether a game is in progress or over.
- A game counts as finished only on positive evidence (the game-over dialog, a result in the move list, or post-game buttons). Anything else on a game page is treated as in progress.
- While any Chess.com tab has a game in progress, the popup, review page and My games show only *Finish your game first*, and a running analysis is stopped.
- Aborted games are ignored.

## Install (unpacked)

1. Build it (below).
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and select the `dist/` folder.
4. Pin Blundr from the puzzle-piece menu.

## Build and test

Requires Node.js 20+.

```bash
npm install
npm run build      # builds the extension into dist/
npm test           # unit tests + Opera Game test with real Stockfish
npm run zip        # builds and zips dist/ into release/blundr-<version>.zip (needs the `zip` CLI)
npm run icons      # re-renders public/icons/*.png from assets/logo.svg
```

```
src/
  manifest.json
  background.ts          service worker: tracks games in progress, stores finished games, opens reviews
  content/               Chess.com content script: game-state detection, page reading, game-end card
  engine/engine.ts       Stockfish wrapper (UCI, MultiPV 2)
  pages/                 popup, review, My games, settings
  shared/                storage, IndexedDB, Chess.com API, classification, key moments, clocks, opening book
tests/                   Vitest tests
```

## How a game gets into Blundr

1. When a game ends, the content script reads the moves, players and result from the page. "You" is only set when the page shows the logged-in Chess.com username. Otherwise Blundr uses neutral wording like "White won".
2. Blundr looks the game up in the public Chess.com API (`https://api.chess.com/pub/player/{username}/games/{YYYY}/{MM}`) for the official PGN, ratings, time control and clock times. Games against bots aren't in the public archive, so those use the moves read from the page (no clock chart).
3. The review page analyzes every position and saves the result to IndexedDB.

## Permissions

| Permission | Why |
| --- | --- |
| `storage` | Settings, the last finished game, and which tabs have a game in progress (for the fair-play lock). |
| Host access to `https://api.chess.com/*` | Downloads the official PGN of a finished game from Chess.com's public, read-only API. |
| Content script on `https://www.chess.com/*` | Detects when a game ends, reads the move list, and shows the game-end card. It does not analyze anything. |

The extension pages also set `'wasm-unsafe-eval'` in their CSP, which Chrome requires to run Stockfish's WebAssembly. There is no remote code, analytics or tracking. See [PRIVACY.md](PRIVACY.md).

## Credits

- [Stockfish](https://stockfishchess.org/) (GPLv3) and [stockfish.js](https://github.com/nmrugg/stockfish.js) by Nathan Rugg
- [chessground](https://github.com/lichess-org/chessground) (GPLv3) by Lichess
- [chess.js](https://github.com/jhlywa/chess.js) (BSD-2-Clause)
- Piece set *cburnett* by Colin M.L. Burnett (CC BY-SA 3.0), shipped with chessground
- [Inter](https://rsms.me/inter/) by Rasmus Andersson (SIL Open Font License)
- Win% and accuracy formulas from [Lichess](https://lichess.org/page/accuracy); classification cutoffs from chess.com's published expected-points model

Blundr is not affiliated with or endorsed by Chess.com.

## License

[GPL-3.0-or-later](LICENSE). Stockfish is GPLv3, so Blundr is too.
