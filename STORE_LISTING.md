# Chrome Web Store listing

## Name

Blundr – Free Chess Analysis

## Short description (max 132 characters)

Free game review for your Chess.com games: blunders, brilliant moves, accuracy and key moments. Stockfish runs in your browser.

## Category

Productivity (alternative: Entertainment)

## Full description

Blundr gives you a full engine review of every game, for free.

When a game ends on Chess.com, a card slides in from the corner. Click Review game and Blundr opens a review in a new tab, analyzed by Stockfish 19 running right in your browser.

WHAT YOU GET
• Every move classified: Brilliant, Great, Best, Excellent, Good, Book, Inaccuracy, Mistake, Miss, Blunder, judged against the player's rating
• Key moments: the three biggest turning points of the game, explained in one line each
• Accuracy and a game rating for both players, and a count of every move type
• Try your own ideas: play any move on the board and Blundr checks it in about a second, as a variation next to the game
• The best move as an arrow, plus the engine's best line, for every move you could have played better
• Eval bar and eval graph; click the graph to jump to any move
• Time chart showing how long each move took, with blunders in time trouble flagged
• Import your past games and see your stats: rating over time, results by color, best and worst openings, accuracy trend, and when your blunders happen
• My games: every game you played in one fast, filterable list; analyze them all in the background
• Other games: review any finished game between other players, kept apart from your own games and stats
• Fast on any computer: results in seconds, refined in the background
• Board themes and two analysis strengths

NO ACCOUNT, NO SUBSCRIPTION
• Analysis runs on your computer with Stockfish (WebAssembly)
• Reviews are stored only in your browser
• No analytics, no tracking, no ads

FAIR PLAY FIRST
Blundr never analyzes a game in progress. While you are playing, it only shows "Finish your game first". The engine starts after the result is final. Watching someone else's live game doesn't lock Blundr; it just won't review that game until it ends.

OPEN SOURCE
Free software under the GPLv3: https://github.com/justlinuxnoob/blundr

Works with Chess.com. Blundr is not affiliated with or endorsed by Chess.com.

## Permission justifications (for the review form)

- **storage**: Saves settings, the last finished game, and a list of tabs where your own game is in progress, so the extension stays disabled while you play.
- **Host permission api.chess.com**: Downloads the official PGN of a game the user just finished from Chess.com's public read-only API.
- **Content script on www.chess.com**: Detects when a game has ended, reads the move list, and shows the review prompt. It does not analyze positions.
- **wasm-unsafe-eval (CSP)**: Required to run the bundled Stockfish chess engine (WebAssembly). No remote code is loaded.

## Single purpose

Review finished chess games from Chess.com with a chess engine that runs locally.

## Data usage disclosures

Does not collect or use any user data.

## Assets

All in `docs/store/`, 24-bit PNG without alpha, rebuilt with `npm run store`:

- Icon 128×128: `icon-128x128.png` (96 px logo with 16 px padding, on the dark background)
- Screenshots 1280×800, in upload order: `1-review-overview.png`, `2-review-moves.png`, `3-review-dots.png`, `4-stats.png`, `5-settings.png`
- Small promo tile 440×280: `promo-small-440x280.png`
- Marquee promo tile 1400×560: `promo-marquee-1400x560.png`
