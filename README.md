<p align="center">
  <img src="assets/logo.svg" width="72" height="72" alt="Afterboard logo">
</p>

<h1 align="center">Afterboard</h1>

<p align="center">
  Free, private, open-source game review for your Chess.com games.<br>
  Stockfish runs entirely in your browser, and only after the game is over.
</p>

---

Afterboard is a Chrome extension (Manifest V3). When a game on Chess.com finishes, a small card slides in from the top-right corner offering a review. One click opens a full review in a new tab: board, eval bar, eval graph, move-by-move classifications, accuracy for both players, and the engine's best line for every move you could have played better.

No account, no server, no API keys, no subscription. Your games never leave your computer.

## Screenshots

| Review | My games |
| --- | --- |
| ![Review page](docs/screenshots/review.png) | ![My games](docs/screenshots/games.png) |

| Toolbar popup | Settings |
| --- | --- |
| ![Toolbar popup](docs/screenshots/popup.png) | ![Settings](docs/screenshots/settings.png) |

<!-- Placeholder: add a screenshot or GIF of the game-end card on Chess.com here (docs/screenshots/popup-in-page.png). -->

## Features

- **Game-end card.** A branded card appears top-right when a live or daily game ends, with the result and a *Review game* button. It lives in a Shadow DOM so Chess.com styles can't touch it, and hides itself after 20 seconds.
- **Toolbar popup.** *Review this game* on a finished game page, otherwise *Review last game*. During a game it only says *Finish your game first*.
- **Full local analysis.** Stockfish 19 (WebAssembly, lite NNUE, single-threaded) runs in a Web Worker. Every position is analyzed with a live progress bar.
- **Move classifications.** Best, Excellent, Good, Inaccuracy, Mistake, Blunder, and Book, based on the drop in winning chances (Lichess win% model). Icons appear in the move list and on the board.
- **Accuracy.** Per-player accuracy using the Lichess accuracy formula, plus a per-player count of each classification.
- **Best move and line.** For every non-best move, a green arrow shows what the engine preferred, with the best line in notation.
- **Eval bar and eval graph.** Click anywhere on the graph to jump to that move.
- **Keyboard.** `←` `→` step through moves, `Home` / `End` jump to start or end, `F` flips the board.
- **My games.** Every review is saved in IndexedDB. Reopening is instant, with no re-analysis.
- **Settings.** Toggle the game-end card, choose analysis depth (Fast / Normal / Deep) and a board theme (Slate, Walnut, Sage), or delete all saved games.

## Fair play

Chess.com does not allow assistance while a game is in progress, and Afterboard is built around that rule:

- The content script on Chess.com **never** runs an engine and never shows evaluations. It only reads the page to tell whether a game is in progress or over.
- A game counts as finished only on positive evidence: the game-over dialog, a result in the move list, or post-game buttons like *Game Review* / *Rematch*. Anything that looks like a game without that evidence is treated as **in progress**.
- While any Chess.com tab has a game in progress, the toolbar popup, review page, and My games page show only **"Finish your game first"**. An analysis that is already running is stopped immediately.

## Install (unpacked)

1. Build it (see below), or download a release zip and unzip it.
2. Open `chrome://extensions` in Chrome.
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and select the `dist/` folder.
5. Pin Afterboard from the puzzle-piece menu so the icon is always visible.

## Build

Requires Node.js 20+.

```bash
npm install
npm run build      # builds the extension into dist/
npm run zip        # builds and zips dist/ into release/afterboard-<version>.zip (needs the `zip` CLI)
npm run icons      # re-renders public/icons/*.png from assets/logo.svg
```

Project layout:

```
src/
  manifest.json
  background.ts          service worker: tracks games in progress, stores finished games, opens reviews
  content/               Chess.com content script: game-state detection, page scraping, game-end card
  engine/engine.ts       Stockfish Web Worker wrapper (UCI)
  pages/                 popup, review, My games, settings (Vite multi-page)
  shared/                types, storage, IndexedDB, Chess.com API, analysis math, opening book
scripts/                 build, zip and icon scripts
```

## How a game gets into Afterboard

1. When a game ends, the content script reads the moves, players, and result from the page.
2. The extension then looks the game up in the public Chess.com API (`https://api.chess.com/pub/player/{username}/games/{YYYY}/{MM}`) and, if found, uses the official PGN, ratings, and time control. Games vs. computer aren't in the public archives, so those use the page's move list.
3. The review page analyzes each position with Stockfish and saves the result to IndexedDB.

## Permissions

| Permission | Why |
| --- | --- |
| `storage` | Saves your settings, the last finished game, and which tabs have a game in progress (for the fair-play lock). |
| Host access to `https://api.chess.com/*` | Downloads the official PGN of a finished game from Chess.com's public API. Read-only, no account or login. |
| Content script on `https://www.chess.com/*` | Detects when a game ends, reads the move list, and shows the game-end card. It does not analyze anything. |

Afterboard also sets `'wasm-unsafe-eval'` in its extension-page CSP, which Chrome requires to run Stockfish's WebAssembly. There is no remote code, analytics, or tracking.

## Privacy

Everything is stored locally in your browser. See [PRIVACY.md](PRIVACY.md).

## Credits

- [Stockfish](https://stockfishchess.org/) (GPLv3) and [stockfish.js](https://github.com/nmrugg/stockfish.js) by Nathan Rugg, the WebAssembly build
- [chessground](https://github.com/lichess-org/chessground) (GPLv3) by Lichess, the board
- [chess.js](https://github.com/jhlywa/chess.js) (BSD-2-Clause), move generation and PGN parsing
- Piece set *cburnett* by Colin M.L. Burnett (CC BY-SA 3.0), shipped with chessground
- [Inter](https://rsms.me/inter/) typeface by Rasmus Andersson (SIL Open Font License)
- Win% and accuracy formulas from [Lichess](https://lichess.org/page/accuracy)

Afterboard is not affiliated with or endorsed by Chess.com.

## License

[GPL-3.0-or-later](LICENSE). Stockfish is licensed under the GPLv3, so Afterboard is too.
