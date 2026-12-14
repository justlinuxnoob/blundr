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
- **Fast on any PC.** Stockfish 19 (WebAssembly, Lite NNUE) runs in several Web Workers in parallel. The eval graph, accuracy and mistakes appear within a few seconds, then the analysis refines in the background.
- **Move classifications** using chess.com's published expected-points cutoffs: Brilliant, Great, Best, Excellent, Good, Book, Inaccuracy, Mistake, Blunder. Icons appear in the move list and on the board.
- **Key moments**: the three biggest swings of the game in plain words, for example *"Move 23 Nxe5: Blunder, hangs the knight. Best was Nf5"*. Click one to jump there.
- **Accuracy** per player (Lichess formula) and a count of each classification.
- **Best move arrow and best line** for every move that wasn't the best.
- **Eval bar and eval graph**. Click the graph to jump to a move.
- **Time chart**: time spent on every move from the PGN clock data, with blunders made under 30 seconds left flagged as *Time trouble*.
- **Import your history**: bring in past games from Chess.com's public archive (last month, 3 months, 12 months or all time). New games sync automatically when you open My games (at most once an hour), or with *Sync new games*.
- **My games**: every game in one list, with filters for time control, result and analyzed/not analyzed, plus opponent search. Stays fast with thousands of games. Opening a game analyzes it on the spot; reviews reopen instantly.
- **Analyze all**: analyzes imported games in the background, newest first, on at most half your CPU cores. Pause and resume any time. It continues where it left off the next time you open My games.
- **Stats**: rating over time per time control, win/draw/loss overall and by color, and your openings with win rates (best and worst highlighted). From analyzed games: accuracy over time, blunders per game and by game phase, and how many blunders happen in time trouble. Filter by time control and period.
- **Settings**: game-end card on/off, analysis strength (Normal or Deep), board theme, delete all saved games.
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

## How the analysis works

Code: [`src/engine/analyzer.ts`](src/engine/analyzer.ts), [`src/engine/pool.ts`](src/engine/pool.ts).

- **Parallel workers.** One single-threaded Stockfish per worker, each analyzing a different position. Workers = CPU cores − 1 (min 1, max 8), capped at 2–3 on devices with ≤4 GB of memory. Each engine uses a 16 MB hash. The page itself never runs the engine, so it stays responsive.
- **Fixed node budgets** instead of depth, so timing is predictable and the result is the same on every machine. Every search starts from a cleared hash, so the result is also the same for any number of workers.
- **Book moves are skipped.** Leading moves found in the built-in opening book are marked Book without being searched.
- **Passes:**
  1. *Quick*: every position, 2 lines, 30k nodes. Eval graph, accuracy, mistakes and Key moments show up after this.
  2. *Full*: 200k nodes, 1 line. Positions where the move played could be Great or Brilliant (best move with a clear gap to the 2nd-best, or a material sacrifice) get 2 lines and 350k nodes instead.
  3. *Checks*: the position after any move that looks like a Mistake or Blunder is re-searched with 1M nodes, since a shallow search that misses a refutation makes a good move look bad. Moves that become Great/Brilliant candidates get a 2-line search.
- Brilliant and Great are only awarded once the 2nd-best line is known. Until then a small *Refining…* indicator shows.
- **Deep** uses 1M / 1.5M / 3M nodes for the same passes. It is about 3× slower and catches very deep combinations that Normal can miss (for example Kasparov's 24.Rxd4!! / 25.Re7+ against Topalov).

The multi-threaded Stockfish build was tested too (cross-origin isolated extension pages). It was slower for this workload: resetting it between positions costs about 66 ms instead of 6 ms, and short searches run slower. So Blundr parallelizes across workers instead.

### Benchmark

Chrome 159, 8-core desktop, Normal strength. Times are from opening the review tab (page load and engine start included). "First results" is when the eval graph, accuracy and mistakes appear. 1 worker approximates a cheap laptop.

| Game | Plies | v1.1 (old) | 1 worker | 2 workers | 4 workers | 7 workers (max) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Opera Game (Morphy, 1858) | 33 | 27.6 s | 3.0 s / 27.7 s | 2.0 s / 14.9 s | 1.8 s / 9.2 s | 2.1 s / 8.4 s |
| Kasparov–Topalov, 1999 | 87 | 86.5 s | 7.4 s / 59.5 s | 4.6 s / 31.0 s | 3.7 s / 18.0 s | 3.4 s / 15.2 s |
| 3-minute blitz game | 95 | 78.6 s | 7.7 s / 59.6 s | 5.0 s / 32.3 s | 3.9 s / 18.8 s | 3.6 s / 16.2 s |

Cells show *first results / done*. v1.1 showed nothing until it was done. Run `npm run bench` to reproduce in Node (child processes as workers).

## Fair play

Chess.com does not allow assistance during a game. Blundr is built around that:

- The content script on Chess.com never runs an engine and never shows evaluations. It only reads the page to tell whether a game is in progress or over.
- A game counts as finished only on positive evidence (the game-over dialog, a result in the move list, or post-game buttons). Anything else on a game page is treated as in progress.
- While any Chess.com tab has a game in progress, the popup, review page and My games show only *Finish your game first*, and a running analysis is stopped.
- Aborted games are ignored.

## Install (unpacked)

1. Download the latest `blundr-x.y.z.zip` from [Releases](https://github.com/justlinuxnoob/blundr/releases/latest) and unzip it (or build it yourself, below).
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and select the unzipped folder (or `dist/` if you built it).
4. Pin Blundr from the puzzle-piece menu.

## Build and test

Requires Node.js 20+.

```bash
npm install
npm run build      # builds the extension into dist/
npm test           # unit tests + Opera Game through the full pipeline with real Stockfish
npm run bench      # optional: time the analysis with 1, 2, 4 and max workers
LIVE_USER=<public username> npm run test:live   # optional: real import of the last month, nothing is saved
npm run zip        # builds and zips dist/ into release/blundr-<version>.zip (needs the `zip` CLI)
npm run icons      # re-renders public/icons/*.png from assets/logo.svg
```

```
src/
  manifest.json
  background.ts          service worker: tracks games in progress, stores finished games, opens reviews
  content/               Chess.com content script: game-state detection, page reading, game-end card
  engine/                Stockfish wrapper (UCI), worker pool, progressive analyzer
  pages/                 popup, review, My games, Stats, settings
  shared/                storage, IndexedDB, Chess.com API, importer, stats, classification, key moments, clocks, opening book
tests/                   Vitest tests
```

## Importing games

My games → **Import games**. The username is filled in automatically when Blundr has seen you logged in on Chess.com. Blundr reads the public archive index (`/pub/player/{username}/games/archives`), then each monthly archive, one request at a time with a short pause between requests. Games already in My games are skipped (by game ID), and variants like Chess960 are left out. Imported games show as *Not analyzed* until you open them or run *Analyze all*.

Stats only count games where Blundr knows which side you played, which is every imported game. Blunder phases: *opening* is the first 10 moves; *endgame* starts when 6 or fewer knights, bishops, rooks and queens are left.

## How a game gets into Blundr

1. When a game ends, the content script reads the moves, players and result from the page. "You" is only set when the page shows the logged-in Chess.com username. Otherwise Blundr uses neutral wording like "White won".
2. Blundr looks the game up in the public Chess.com API (`https://api.chess.com/pub/player/{username}/games/{YYYY}/{MM}`) for the official PGN, ratings, time control and clock times. Games against bots aren't in the public archive, so those use the moves read from the page (no clock chart).
3. The review page analyzes the game (see *How the analysis works*) and saves the result to IndexedDB.

## Permissions

| Permission | Why |
| --- | --- |
| `storage` | Settings, the last finished game, and which tabs have a game in progress (for the fair-play lock). |
| Host access to `https://api.chess.com/*` | Downloads the official PGN of a finished game, and your public game archive when you import or sync, from Chess.com's read-only public API. |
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
