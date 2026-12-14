# Chrome Web Store listing

## Name

Afterboard

## Short description (max 132 characters)

Free, private game review. Stockfish runs in your browser after your game ends. Works with Chess.com.

## Category

Productivity (alternative: Entertainment)

## Full description

Afterboard gives you a full engine review of your games for free, without sending anything to a server.

When a game ends on Chess.com, a small card slides in from the corner. Click Review game and Afterboard opens a clean review in a new tab, analyzed by Stockfish 19 running right in your browser.

WHAT YOU GET
• Every move classified: Best, Excellent, Good, Inaccuracy, Mistake, Blunder, and Book
• Accuracy for both players, plus a summary of each move type
• The best move drawn as an arrow, and the engine's best line, for every move you could have played better
• Eval bar and an eval graph of the whole game; click the graph to jump to any move
• Keyboard navigation and board flip
• My games: every review is saved on your device and reopens instantly
• Three board themes and three analysis depths

PRIVATE BY DESIGN
• No account, no sign-up, no subscription, no API keys
• Analysis runs locally with Stockfish (WebAssembly)
• Reviews are stored only in your browser
• No analytics, no tracking, no ads

FAIR PLAY FIRST
Afterboard never analyzes a game in progress. While you are playing, it does nothing except show "Finish your game first". The engine only starts after the result is final.

OPEN SOURCE
Afterboard is free software under the GPLv3. Source code: https://github.com/justlinuxnoob/afterboard

Works with Chess.com. Afterboard is not affiliated with or endorsed by Chess.com.

## Permission justifications (for the review form)

- **storage**: Saves user settings, the last finished game, and a list of tabs with a game in progress so the extension can stay disabled during play.
- **Host permission api.chess.com**: Downloads the official PGN of a game the user just finished from Chess.com's public read-only API.
- **Content script on www.chess.com**: Detects when a game has ended, reads the move list, and shows the review prompt. It does not analyze positions.
- **wasm-unsafe-eval (CSP)**: Required to run the Stockfish chess engine, compiled to WebAssembly and bundled with the extension. No remote code is loaded.

## Single purpose

Review finished chess games from Chess.com with a locally running chess engine.

## Data usage disclosures

Does not collect or use any user data.

## Assets checklist

- Icon 128×128: `public/icons/icon128.png`
- Screenshots 1280×800: `docs/store/*.png`
- Small promo tile 440×280: to do
