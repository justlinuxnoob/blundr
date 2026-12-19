<p align="center">
  <img src="assets/logo.svg" width="128" height="128" alt="Blundr logo">
</p>

<h1 align="center">Blundr</h1>

<p align="center">
  Free chess game review for Chess.com games, powered by Stockfish running in your browser.<br>
  No account, no server, no subscription. It only runs after your game is over.
</p>

---

Blundr is a Chrome extension (Manifest V3). When a game on Chess.com ends, a card slides in from the top-right corner. Click **Review game** and you get a full review in a new tab: every move classified, accuracy for both players, the key moments of the game, the best line for every mistake, an eval graph, and a time-usage chart.

## Screenshots

The [Opera Game](https://en.wikipedia.org/wiki/Opera_Game) (Morphy, 1858) with sample 10-minute clocks. It's a game between other players, so it sits in Other games. Stats and My games use generated sample games of a fictional player.

| Overview | Moves and a variation |
| --- | --- |
| ![Review overview](docs/screenshots/review-overview.png) | ![Move list with a variation](docs/screenshots/review-moves.png) |

| Legal moves | Stats |
| --- | --- |
| ![Queen selected with legal-move dots](docs/screenshots/review-dots.png) | ![Stats](docs/screenshots/stats.png) |

| My games | Other games |
| --- | --- |
| ![My games](docs/screenshots/games.png) | ![Other games](docs/screenshots/other-games.png) |

| Settings | Toolbar popup |
| --- | --- |
| ![Settings](docs/screenshots/settings.png) | ![Toolbar popup](docs/screenshots/popup.png) |

The game-end card (shown here on a plain background; on Chess.com it sits in the top-right corner):

<img src="docs/screenshots/game-end-card.png" width="420" alt="Game-end card with a Review game button">

## Features

- **Game-end card** in the top-right corner of Chess.com with the result and a *Review game* button. Rendered in a Shadow DOM so Chess.com's styles can't break it. Hides itself after 20 seconds.
- **Toolbar popup**: *Review this game* on any finished game: yours or other players', on game pages (`/game/live/…`, `/game/daily/…`), analysis pages (`/analysis/game/live/…`, `/analysis/game/daily/…`) and review pages. Otherwise *Review last game*. During your own game it only says *Finish your game first*. On someone else's game that is still running it says *Not over yet*.
- **Fast on any PC.** Stockfish 19 (WebAssembly, Lite NNUE) runs in several Web Workers in parallel. The eval graph, accuracy and mistakes appear within a few seconds, then the analysis refines in the background.
- **Move classifications** using chess.com's published expected-points cutoffs on a rating-aware win-chance curve: Brilliant, Great, Tricky, Best, Excellent, Good, Book, Inaccuracy, Mistake, Miss, Blunder. Icons appear in the move list and on the board. Brilliant, Great and Miss are conservative: when in doubt, a move is just Best. Book moves come from the [Lichess opening database](https://github.com/lichess-org/chess-openings) (about 3,900 named lines).
- **Wrong label?** Under the current move, a small link opens a pre-filled GitHub issue with the position, the move, Blundr's label and the version (no player names). Nothing is sent unless you submit the issue yourself.
- **Key moments**: the three biggest swings of the game in plain words, for example *"Move 23 Nxe5: Blunder, hangs the knight. Best was Nf5"*, plus any Tricky move the opponent fell for (*"Move 7… c6: Tricky, only Bxf6 holds. White fell for it with Ba4."*). Click one to jump there.
- **Accuracy and game rating** per player (Lichess accuracy formula, rating-aware), and a count of each classification.
- **Best move arrow and best line** for every move that wasn't the best.
- **Eval bar and eval graph**. Click the graph to jump to a move.
- **Time chart**: time spent on every move from the PGN clock data, with blunders made under 30 seconds left flagged as *Time trouble*.
- **Import your history**: bring in past games from Chess.com's public archive (last month, 3 months, 12 months or all time). New games sync automatically when you open My games (at most once an hour), or with *Sync new games*.
- **My games**: every game you played in one list, with filters for time control, result and analyzed/not analyzed, plus opponent search. Stays fast with thousands of games. Opening a game analyzes it on the spot; reviews reopen instantly.
- **Other games**: reviewed games between other players, in their own list. They reopen and analyze like your own, but never count in Stats, *Analyze all* or My games, and nobody is marked *You*.
- **Analyze all**: analyzes imported games in the background, newest first, on at most half your CPU cores. Pause and resume any time. It continues where it left off the next time you open My games.
- **Stats**: rating over time per time control (one point per day, with a break in the line where you didn't play for a while), win/draw/loss overall and by color, and your openings with win rates (best and worst highlighted). From analyzed games: accuracy over time, blunders per game and by game phase, and how many blunders happen in time trouble. Filter by time control and period.
- **Review board**: dots show the legal moves of a selected piece (rings on captures), the last move and a king in check are highlighted, and pieces slide when you step through the game. Recorded wooden move, capture and castle sounds, a soft tone on check and promotion, and a short chime at the end of the game, with a volume slider (can be turned off).
- **Explore on the board**: play any legal move on the review board, by dragging or clicking, with a picker for promotions. Moves unlock once the first analysis pass is done (a thin bar on the board shows its progress); stepping through the game works right away. A move that differs from the game starts a variation. It is shown indented under the move it branches from and can branch again. Click any move to jump there. **Back to game** (or `Esc`) returns to the game.
- **Quick check of your moves**: each move you play gets about one second of engine time on one worker. That updates the eval bar and gives the move a classification icon, with the best move if yours wasn't. It never blocks the board: a new move cancels the check in progress. It can be turned off in Settings.
- **Settings**: game-end card on/off, evaluate moves when exploring, show Tricky moves (on by default; off shows them as Best, Excellent or Good), analysis strength (Normal or Deep), sounds and their volume, board theme, piece set (Classic, Merida, Modern), delete all saved games. Board changes apply right away, also on review tabs that are already open.
- **Keyboard**: `←` `→` step through the current line (game or variation), `Home` / `End` jump, `Esc` back to the game, `F` flips the board.

## How moves are classified

All thresholds live in [`src/shared/classify-config.ts`](src/shared/classify-config.ts). *Expected points* (0 to 1) are the mover's winning chances. *Loss* is how many expected points the played move gives up compared with the engine's best move.

**Rating-aware win chance.** Chess.com says its expected points depend on the player's rating as well as the eval. Blundr starts from the Lichess win% curve, then makes it flatter for lower-rated players, using each player's rating from the PGN. The curve is the plain Lichess one at 2000+ (or when the rating is unknown) and drops to 0.7× its slope at 400. A +3 position is worth about 75% at 2000 but about 68% at 400, so the same eval swing costs a 600-rated player fewer expected points. A forced mate counts as ±1000 cp, the same ceiling Lichess uses.

| Class | Rule |
| --- | --- |
| Best | The engine's top move |
| Excellent | Loss ≤ 0.02 |
| Good | 0.02 to 0.05 |
| Inaccuracy | 0.05 to 0.10 |
| Mistake | 0.10 to 0.20 |
| Blunder | More than 0.20 |
| Miss | Replaces Mistake/Blunder when the opponent's previous move handed you ≥ 0.10 expected points and your move gives back at least half of it. Not when you were already completely winning before the gift (about +6), not when your move ends more than 0.10 below where you stood before the gift (that is a mistake of its own), and not when it is the same chance (same best move) you already skipped on your previous turn. |
| Great | The best move, when it matters, in one of two cases. (1) The only good move: the 2nd-best is ≥ 0.10 worse. (2) A turning point: the best move holds a position the 2nd-best would lose, or keeps one winning, with a gap of ≥ 0.06. Never for checkmating moves, plain recaptures, taking a piece that was simply hanging, answering a check, already lost positions, or when the 2nd-best move still wins easily (about +6). |
| Brilliant | A sound sacrifice, scored like the [LiChess Tools](https://github.com/Siderite/lichessTools) detector. See *Brilliant in detail* below. |
| Tricky | A Good-or-better move (not Brilliant or Great) that leaves the opponent only one good answer. See *Tricky in detail* below. |
| Book | A move that reaches a position on a named line of the [Lichess opening database](https://github.com/lichess-org/chess-openings) (CC0, about 8,000 positions), also by transposition. Book moves are never Brilliant, Great or Miss. |

### Brilliant in detail

Code: [`src/shared/brilliant.ts`](src/shared/brilliant.ts). The principle is *conservative by default*: Brilliant only when every signal agrees. A fake Brilliant is worse than a missing one.

**Hard rules first.** These are never Brilliant, whatever the score:

- a move into an opening-book position;
- answering a check;
- a recapture on the square where the opponent just captured;
- in the first 10 moves, anything but a lasting piece sacrifice (a knight or more, not won back within 4 moves);
- castling and promotions (never sacrifices), and material that was already hanging before the move;
- a pawn-only sacrifice: the opponent's best capture must take at least a knight;
- a move the engine doesn't choose: it must be the engine's top move or its 2nd line, or lose at most 2 win% against its best line on the deeper search after the move;
- a sacrifice the engine line wins back within 4 moves without mating and without netting at least a piece more: a tactic, not a sacrifice (Best or Great). A deflection that wins the queen still counts. Only the offered piece counts: a trade elsewhere in the line (19.Nf3 …Rxd1+ 20.Rxd1 with the knight still en prise) is not the sacrifice won back;
- an offering check the line never takes while the mover ends ahead in material: an in-between check that wins something (…Bxh2+ Kh1, then …hxg6);
- an offer the opponent can't take because the move threatens more than it gives (a discovered attack on the queen, say), when the engine's reply indeed doesn't take;
- a sacrifice that wasn't needed: another move is within 2 win% and nothing mates (a rook given away in a dead draw).

Then every move gets a 0-to-1 value for each *principle* (win% is the mover's winning chances, 0 to 100):

| Principle | Full marks | Zero |
| --- | --- | --- |
| Best move | loses ≤ 1 win% vs the engine's best line (≤ 6 below 1200 rating) | ≥ 4 (≥ 15 below 1200) |
| Sacrifice | ≥ 2 pawns of material newly put en prise, a knight or more on the line | ≤ 1 |
| Sound after | win% after the move ≥ 48 | ≤ 44 |
| Not already winning | win% *without* this move ≤ 85: the 2nd-best line, or the position before if lower (plain Lichess curve) | ≥ 95 |
| Independence | not answering a check, not saving a threatened piece, not taking an undefended piece, not an even trade | any of those |
| Mating attack | forced mate for the mover within 6 moves, and the 2nd-best move doesn't mate too | 10+ |
| Regains material | the engine line wins the material back | it doesn't |
| Quiet | no capture, no check | either |

The sacrifice is measured by static exchange: the opponent's best capture after the move, with recaptures, minus what the move itself took. It only counts what the move *creates*: material that could already be taken before the move (a piece caught in a fork, a piece that was attacked anyway) is subtracted, so stepping out of a fork check is not a sacrifice. Castling and promotions are never sacrifices, and a pawn left unguarded elsewhere doesn't count. Material won straight back doesn't count either: when the opponent has to take (the move gives check, or only one piece can take) and the mover's next move in the engine line regains it, nothing was given up. That is the test the Lichess puzzle tagger uses for its *sacrifice* theme.

"Not already winning" follows chess.com's wording, *not completely winning even without finding it*. So it looks at the 2nd-best move: Morphy's 13.Rxd7 comes at +6.7, but the next-best move is only +5.4.

Five types of brilliancy weigh these differently. A type only counts when each of its required principles is at least 0.5, and its weighted average (with small extras for a bigger sacrifice, the only good move, and keeping the eval) maps to a 0–100 score. 70 or more is Brilliant; the best-scoring type is the one reported. Since 2.0 the average needed for 70 is 0.08 lower for every type (0.77–0.80 instead of 0.85–0.88): a sound piece sacrifice that is the engine's 2nd line no longer falls just short.

| Type | Requires |
| --- | --- |
| Sacrifice | best move, sacrifice, sound after, not already winning, independence |
| Mating | forced mate within 6, sacrifice, best move (already winning is fine) |
| Combination | best move, sacrifice, the line wins the material back, sound after, not already winning, independence |
| Positional | best move, sacrifice, the material is *not* won back, sound after, not already winning, independence |
| Quiet | no capture or check, best move, sacrifice, sound after, not already winning |

All thresholds and weights are in [`classify-config.ts`](src/shared/classify-config.ts).

### Tricky in detail

Code: [`src/shared/tricky.ts`](src/shared/tricky.ts), thresholds in `TRICKY` in [`classify-config.ts`](src/shared/classify-config.ts). A Tricky move is good but hard to answer:

- the move loses at most 0.05 expected points (Good or better) and isn't Brilliant or Great;
- the game isn't decided: the mover's winning chances are between 10% and 90%;
- on the position after it, a 3-line search for the opponent shows the best reply holding while the 2nd- and 3rd-best replies each lose at least 0.08 (plain Lichess curve): only one good answer;
- that answer is not obvious: not taking back on the square just captured on, not taking the piece that just moved, not taking free material, not moving away a piece the move newly attacks.

When one of the losing replies is a capture or a check, the move text names it (*"Bxf6 looks natural but loses"*). When the opponent actually played a reply that lost at least 0.08, the text says *"Tricky! Your opponent fell for it."* and the move becomes a key moment. Tricky moves count in the totals, Stats (Tricky moves per game) and the *Wrong label?* report. *Show Tricky moves* in Settings turns the label off: those moves then show as Best, Excellent or Good.

The 3-line search only runs when the quick 2-line pass already shows the opponent's 2nd reply 0.05 or more worse: about 2 positions per game. On 20 of the audit games that kept the extra analysis time to 3.5% and missed none of the Tricky moves.

### Brilliant and Tricky audit (2.0)

Same 300 games (500–1200) as the 1.8 audit. Brilliant was re-classified from the cached engine evals only; Tricky needs 3-line searches, so it was checked with the full pipeline on 20 of the games (7 workers).

| | 1.9.0 | 2.0.0 |
| --- | ---: | ---: |
| Brilliant (300 games) | 2 (1 per 150) | 3 (1 per 100) |
| Brilliant with a 1.8 red flag | 0 | 0 |
| Calibration game 19.Nf3 (chess.com: Brilliant) | Inaccuracy | **Brilliant** |
| Opera Game 13.Rxd7, 16.Qb8+ | Brilliant | Brilliant |
| Great / Miss per game | 0.91 / 2.08 | 0.91 / 2.08 |
| Tricky per game (20 games) | – | 0.40 (8; the opponent fell for 5) |
| Analysis time, 20 games | 301.6 s | 312.1 s (+3.5%) |

What changed for Brilliant: the regain rule follows the offered piece (19.Nf3 was cut because the engine line traded rooks on d1 while the knight stayed en prise), the engine-choice margin went from 1 to 2 win%, the not-needed margin from 3 to 2 win%, the low-rated best-move window from 3–12 to 6–15 win%, and every type needs a 0.08 lower average. Pawn-only sacrifices became a hard rule.

1 per 100 games is still well below the 1 per 10–20 aimed for. The cached games hold only about 30 sound piece sacrifices in positions that weren't already decided, and almost every one left out is a discovered attack, a trade, a doomed piece, a move outside the engine's top lines, or a sacrifice that wasn't needed. Switching the engine-choice, not-needed and regain rules off entirely gives 11 Brilliants (1 per 27 games), 9 of them red-flagged, including a rook given away in a dead draw. So the conservative rules stay.

### Scale check (1.6)

Two CC0 sets from [database.lichess.org](https://database.lichess.org/), streamed and cut off early so nothing is downloaded in full. *Sacrifice puzzles* are 2,000 puzzles with the `sacrifice` theme, judged on the solution's first move. *Plain puzzles* are 2,000 whose first move is a capture, recapture or check without that theme, so a Brilliant there is a false positive. *Games* are 100 rated blitz/rapid games from November 2026, both players 800–1999, reviewed with the full pipeline at Normal.

| | 1.5 | 1.6 |
| --- | --- | --- |
| Sacrifice puzzles: sacrifice detected | 75.5% | 57.7% |
| Sacrifice puzzles: Brilliant | 67.0% | 52.4% |
| Plain puzzles: sacrifice detected | 8.1% | 1.8% |
| Plain puzzles: Brilliant (false positives) | **5.2%** (103) | **1.6%** (31) |
| Plain recaptures: Brilliant | 3.6% | 0.0% |
| Games: Brilliant | 21 (1 per 4.8 games) | 8 (1 per 12.5 games) |
| Games: Great per game | 2.33 | 1.84 |

The lower detection on sacrifice puzzles is mostly on purpose. In 413 of them the first move gives nothing up (the sacrifice comes later in the solution). In 300 it is a desperado: a piece that was already attacked is traded off. Most of the 1.5 Brilliants in the games were moves made while a piece was already hanging, or while already +4 to +11. The remaining plain-puzzle "false positives" are mostly mating sacrifices (Qxh7+ and mate) and only-winning-move offers that the Lichess tagger doesn't mark as sacrifices. 1 Brilliant per 12.5 games is below the 1 per 5–10 that chess.com seems to give at these ratings. None of the thresholds raises it without bringing back those fake Brilliants.

To reproduce (results in `.scale-data/`, git-ignored):

```bash
node scripts/scale-fetch.mjs puzzles
node scripts/scale-fetch.mjs games
SCALE=puzzles npx vitest run tests/scale.test.ts --silent=false
SCALE=games npx vitest run tests/scale.test.ts --silent=false
```

### Red-flag audit (1.8)

300 rated Lichess games (CC0) from November 2026, both players rated 500–1200 like most Blundr users, 42–43 per 100-point band, streamed and cut off early. The engine runs once per game at Normal with every position searched; then the 1.7.0 rules and the 1.8 rules classify the same evals, and every Brilliant, Great and Miss is checked against *red flags*: patterns that should never carry the label. Each flagged category was fixed with a general rule (above), then the audit was run again.

| Red flag | 1.7.0 | 1.8 |
| --- | ---: | ---: |
| **Brilliant** (per game) | 36 (0.12) | 2 (0.007) |
| Opening book position | 3 | 0 |
| Moves 1–10 without a lasting piece sacrifice | 11 | 0 |
| Pawn-only sacrifice | 21 | 0 |
| Material back within 4 moves, no mate, less than a piece more | 14 | 0 |
| Offer declined: the move threatens more than it gives | 7 | 0 |
| Not needed: another move about as good, no mate | 12 | 0 |
| Not one of the engine's top 2 moves | 14 | 0 |
| Any red flag | 34 | **0** |
| **Great** (per game) | 298 (0.99) | 273 (0.91) |
| Answers a check | 27 | **0** |
| **Miss** (per game) | 988 (3.29) | 625 (2.08) |
| 4+ Misses in a row by one player | 35 | **0** |

One label can carry several flags. "Already winning" (+6 or more without the move) was checked too and never fired with either rule set. The two Brilliants left are a rook sacrifice into perpetual check (the only move that doesn't lose) and a rook given up to promote. Brilliant is now rare at these ratings (1 per 150 games, against chess.com's roughly 1 per 5–10); that is the conservative choice, and the *Wrong label?* link is there to report the ones it misses.

To reproduce (results in `.scale-data/audit/`, git-ignored):

```bash
SCALE_DIR=.scale-data/audit SCALE_GAMES=300 SCALE_RATING=500-1200 node scripts/scale-fetch.mjs games
mkdir -p .scale-data/audit/baseline && git archive f662118 src/shared | tar -x -C .scale-data/audit/baseline   # optional: the 1.7.0 rules, to compare
AUDIT=1 AUDIT_BASELINE=.scale-data/audit/baseline/src/shared npx vitest run tests/audit.test.ts --silent=false
```

The engine pass takes about an hour on 8 cores and is cached; after that a re-classification takes a few minutes.

### Accuracy and game rating

**Accuracy** is the Lichess formula: a volatility-weighted mean and a harmonic mean of per-move accuracies. Each move's accuracy uses the mover's rating-aware expected points.

**Game rating** is a rough performance rating for one game. Accuracy maps to a rating along a fixed curve of typical accuracy per level (70% ≈ 950, 80% ≈ 1500, 90% ≈ 2300). The result is then pulled toward the player's real rating, more so in short games.

### Calibration

One 10-minute game at about 600 rating, compared with chess.com's Game Review (Normal strength). The game is not included in the repo.

| | White (632) before → after | chess.com | Black (525) before → after | chess.com |
| --- | --- | --- | --- | --- |
| Accuracy | 69.8 → **73.8** | 72.3 | 57.0 → **63.5** | 64.2 |
| Game rating | – → **1090** | 1050 | – → **670** | 700 |
| Brilliant | 0 → **1** | 1 | 1 (a castling move) → **0** | 0 |
| Great | 0 → **1** | 1 | 0 → 0 | 2 |
| Mistake | 1 → 1 | 1 | 1 → 1 | 1 |
| Miss | – → **1** | 1 | – → **2** | 2 |
| Blunder | 2 → **1** | 1 | 3 → **1** | 1 |

The test games barely move, because their ratings are unknown and so they use the plain Lichess curve:

| Game | Before | After |
| --- | --- | --- |
| Opera Game | 98.2 / 85.7; 13.Rxd7 and 16.Qb8+ Brilliant; Great 4 / 0 | 98.2 / 85.9; same two Brilliants; Great 4 / 1 |
| Kasparov–Topalov | 94.5 / 88.2; Brilliant 3 / 1; Great 5 / 12 | 94.2 / 88.2; Brilliant 2 / 1; Great 3 / 6 |

A check on 20 more games at about 600 rating (not included in the repo) gives 7 Brilliants, about 1.6 Greats per game and about 2 Misses per game.

To reproduce with your own games, run this (prints every classified move; nothing is saved):

```bash
CALIBRATE=1 CALIBRATE_PGN=/path/a.pgn,/path/b.pgn npx vitest run tests/calibrate.test.ts --silent=false
```

## How the analysis works

Code: [`src/engine/analyzer.ts`](src/engine/analyzer.ts), [`src/engine/pool.ts`](src/engine/pool.ts).

- **Parallel workers.** One single-threaded Stockfish per worker, each analyzing a different position. Workers = CPU cores − 1 (min 1, max 8), capped at 2–3 on devices with ≤4 GB of memory. Each engine uses a 16 MB hash. The page itself never runs the engine, so it stays responsive.
- **Fixed node budgets** instead of depth, so timing is predictable and the result is the same on every machine. Every search starts from a cleared hash, so the result is also the same for any number of workers.
- **Book moves are skipped.** Leading moves found in the opening book are marked Book without being searched. A later move into a book position (a transposition) is searched but still marked Book.
- **Passes:**
  1. *Quick*: every position, 2 lines, 30k nodes. Eval graph, accuracy, mistakes and Key moments show up after this.
  2. *Full*: 200k nodes, 1 line. Positions where the move played could be Great or Brilliant (best move with a clear gap to the 2nd-best, or a material sacrifice) get 2 lines and 350k nodes instead.
  3. *Checks*: the position after any move that looks like a Mistake or Blunder is re-searched with 1M nodes, since a shallow search that misses a refutation makes a good move look bad. Moves that become Great/Brilliant candidates get a 2-line search.
- Brilliant and Great are only awarded once the 2nd-best line is known. Until then a small *Refining…* indicator shows.
  4. *Tricky*: for a Good-or-better move whose quick 2-line pass already shows the opponent's 2nd reply clearly worse (about 2 positions per game), the position after it gets a 3-line search with 200k nodes (1M at Deep).
- **Deep** uses 1M / 1.5M / 3M nodes for the same passes. It is about 3× slower and catches very deep combinations that Normal can miss. (Since 1.6, Normal also finds Kasparov's 24.Rxd4!! and 25.Re7+ against Topalov.)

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
- A game counts as finished only on positive evidence (the game-over dialog, a result in the move list, post-game buttons, an analysis page, or the game being in the public archive, which only lists finished games). Anything else on a game page is treated as in progress.
- While **you** are playing (the page shows resign, draw or abort buttons, or the logged-in user is one of the players of a running game), the popup, review page, My games and Stats show only *Finish your game first*, and a running analysis is stopped.
- Watching someone else's live game doesn't lock anything. Blundr just doesn't offer a review of that game until it's over. The logged-in user comes from the profile link in Chess.com's site navigation (or the username you imported). Links inside the game's own panels never count. When Blundr can't tell who is logged in, a running game counts as yours.
- The lock belongs to the tab that set it. It clears when the game ends, the tab closes or loads another page, or the tab stops sending its 5-second heartbeat (after 20 seconds).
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
npm run openings   # rebuilds src/shared/openings-data.ts from the Lichess chess-openings dataset
npm run sounds -- <impact-sounds dir> <interface-sounds dir>   # rebuilds public/sounds/*.ogg from Kenney's packs (needs ffmpeg)
npm run screenshots   # rebuilds docs/screenshots from sample data (after npm run build; needs puppeteer: npm i --no-save puppeteer)
npm run store         # Chrome Web Store set in docs/store: numbered screenshots, promo tiles, icon (24-bit PNG, no alpha)
```

```
src/
  manifest.json
  background.ts          service worker: tracks games in progress, stores finished games, opens reviews
  content/               Chess.com content script: game-state detection, page reading, game-end card
  engine/                Stockfish wrapper (UCI), worker pool, progressive analyzer, quick check for explored moves
  pages/                 popup, review, My games, Stats, settings
  shared/                storage, IndexedDB, Chess.com API, importer, stats, classification, key moments, clocks, opening book, variation tree
tests/                   Vitest tests
```

## Importing games

My games → **Import games**. The username is filled in automatically when Blundr has seen you logged in on Chess.com. Blundr reads the public archive index (`/pub/player/{username}/games/archives`), then each monthly archive, one request at a time with a short pause between requests. Games already in My games are skipped (by game ID), and variants like Chess960 are left out. Imported games show as *Not analyzed* until you open them or run *Analyze all*.

Stats only count your own games: every imported game, and captured games where you are one of the players. Reviewed games of other players are in Other games and never count. Blunder phases: *opening* is the first 10 moves; *endgame* starts when 6 or fewer knights, bishops, rooks and queens are left.

## How a game gets into Blundr

1. When your game ends, the content script reads the moves, players and result from the page. For any other finished game, *Review this game* in the toolbar menu does the same. Each saved game gets an owner: *mine* if your Chess.com username (from the import, or the logged-in user the page shows) is one of the players, otherwise *other*. "You" is only shown on your own games; elsewhere Blundr uses neutral wording like "White won". Games saved by versions before 1.9 were sorted the same way once, on update.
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
- Piece sets, via [Lichess](https://github.com/lichess-org/lila/blob/master/COPYING.md):
  - *Classic*: cburnett by [Colin M.L. Burnett](https://en.wikipedia.org/wiki/User:Cburnett) (GPLv2+)
  - *Merida*: by Armando Hernandez Marroquin (GPLv2+)
  - *Modern*: mpchess by [Maxime Chupin](https://github.com/chupinmaxime) (GPLv3+)
- Board sounds: recordings from [Impact Sounds](https://kenney.nl/assets/impact-sounds) and [Interface Sounds](https://kenney.nl/assets/interface-sounds) by [Kenney](https://kenney.nl) (CC0), trimmed, layered and set to a quiet level by [`scripts/sounds.mjs`](scripts/sounds.mjs). Move, capture and castle use the light wood impacts; check and promotion add a soft glass tone; game end is `confirmation_001`.
- [Inter](https://rsms.me/inter/) by Rasmus Andersson (SIL Open Font License)
- Opening book: [lichess-org/chess-openings](https://github.com/lichess-org/chess-openings) (CC0), compiled by [`scripts/openings.mjs`](scripts/openings.mjs) into position hashes
- Win% and accuracy formulas from [Lichess](https://lichess.org/page/accuracy); classification cutoffs from chess.com's published expected-points model
- Classification ideas from [WintrChess](https://github.com/wintrcat/wintrchess) by wintrcat (GPL-3.0): no Great for taking a hanging piece, no Great or Brilliant when the 2nd-best move still wins easily, and no promotions as sacrifices
- The Brilliant detector follows [LiChess Tools](https://github.com/Siderite/lichessTools) by Siderite (TotalNoob69, MIT): its principles, brilliancy types, weights and score mapping ([BrilliantMoveAnalyzer](https://github.com/Siderite/lichessTools/blob/stable/scripts/lichessTools-chessMetrics-BrilliantMoveAnalyzer.js)), adapted here with required principles per type and a sacrifice that must be newly created

Blundr is not affiliated with or endorsed by Chess.com.

## License

[GPL-3.0-or-later](LICENSE). Stockfish is GPLv3, so Blundr is too.
