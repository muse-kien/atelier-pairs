# Atelier Pairs

Tactile offline memory-card matching game with geometric vector glyphs,
difficulty tiers, and move-efficiency scoring. No build step, no network
calls — open `index.html` in a browser and play.

## How to play

- Pick a board size: **4×3 (6 pairs)**, **4×4 (8 pairs)**, or **6×4 (12 pairs)**.
- Click (or tap) a card to flip it. Flip a second card to try for a match.
- Matching cards stay face-up with an iridescent foil frame; a mismatch
  flips both cards back after a 650 ms reveal (input is locked meanwhile
  so no race conditions).
- **Keyboard:** Arrow keys move between cards, `Enter` / `Space` flips.
- The HUD tracks elapsed time, total moves, combo streak multiplier, and
  match progress (`matched / total`).
- Finish the board to see a victory summary with a 1–3 star efficiency
  score. Best moves and fastest time per board size are saved in
  `localStorage`.

## How to run

```sh
# Option 1: open the file directly
open index.html        # macOS
xdg-open index.html    # Linux

# Option 2: serve locally (any static server works)
python3 -m http.server 8000
# then visit http://localhost:8000/
```

## How to test

```sh
node test.mjs   # 16 pure-logic tests, no browser needed
```

The tests cover the rules in `logic.js`: deterministic seeded shuffles
(`createDeck(8, 42)`), match/mismatch flipping (`flipCard`,
`resolveMismatch`), completion (`isGameComplete`), efficiency scoring
(`calculateScore`), best-record comparison (`betterRecord`), and time
formatting.

## Project layout

| File | Purpose |
| --- | --- |
| `logic.js` | Pure game rules: deck creation, flip reducer, mismatch resolution, scoring, best-record comparison. No DOM. |
| `app.js` | Browser UI: rendering, keyboard + pointer input, 650 ms mismatch lock, timer, `localStorage` leaderboard, victory modal. |
| `index.html` | Page structure: PageHeader, difficulty tabs, HUD, board, victory modal. |
| `styles.css` | Astryx stationery tokens: `#F7F7F5` canvas, `1px` crisp borders, `180ms` 3D flip, iridescent foil reserved for matched cards and the victory banner. |
| `test.mjs` | Node tests for `logic.js`. |

## Seeded boards

Passing a seed to `createDeck(pairCount, seed)` produces the exact same
board every time, so a board can be replayed or unit-tested reliably:

```js
import { createDeck } from './logic.js';
createDeck(8, 42).deck.map((c) => c.glyphId);
```

## License

MIT — see `LICENSE`.
