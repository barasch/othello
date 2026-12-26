# Othello

A small browser Othello game and analysis surface. It uses an 8×8 lattice rather than a rendered board, a device-local game record, and a computer player adapted from Roemer B. Lievaart’s 1987 IOCCC entry.

The Play screen supports five computer difficulties (random, then engine levels 1, 4, 7, and 10) and lets the player choose Black, White, or a random color. A game can use the standard position or begin from a randomly selected XOT eight-move opening. The play menu can request a hint, undo a turn, and optionally show the last move or board coordinates. Analysis can step through recorded and hypothetical lines, branch from earlier positions, show up to three principal variations, and calculate progressively through level 6 in this first build.

## Run locally

No runtime packages or build framework are required. Use any static server:

```bash
python3 -m http.server 8000 --directory site
```

Then open `http://localhost:8000`.

## Check and build

Node.js 22 or later is used only for checks and the deployment copy step.

```bash
npm ci
npm test
npm run check
npm run build
```

The production copy is written to `dist/`. A GitHub Actions workflow publishes it to GitHub Pages when `main` changes.

## Engine

`site/js/engine.js` is a readable JavaScript adaptation of Roemer B. Lievaart’s [1987 IOCCC Othello entry](https://www.ioccc.org/1987/lievaart/index.html), principally the complete `lievaart2.c` version. It retains the 10×10 sentinel representation, alpha–beta negamax search, corner and near-corner weights, and terminal disc differential. It corrects the corner-neighbor condition, uses symmetric mobility at the leaf, resolves terminal positions before the depth limit, and does not count forced passes as placements. Engine level n searches at most n + 1 placements. This is a modernized adaptation, not strict behavioral parity with the contest program.

The adaptation adds principal-variation output, a bounded transposition table, mobility-based move ordering, shared root bounds when only one line is requested, full root scoring for multiple lines, progressive worker-based analysis, reliable draw scoring, and ordinary browser game records. Calculations run in a Web Worker so the interface remains responsive.

## Storage and privacy

Settings, completed games, an in-progress game, and analysis branches are stored only in the browser’s local storage. The site has no backend, account, analytics, cookies, advertising, or third-party requests. The bundled XOT list is loaded from the same site only when an XOT game starts.

## License and notices

The project is licensed under [CC BY-SA 4.0](LICENSE). See [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) for engine and font attribution.

Othello is a trademark of Othello Co. and MegaHouse. This independent project is not affiliated with or endorsed by them.

## Analysis and calibration

Analysis displays one net outcome advantage index throughout the game: `100 × (P(Black wins) − P(White wins))`. It is not a tile margin or a literal win percentage. The probabilities are calibrated offline against Edax reference continuations, independently for each analysis depth and smoothly by game phase. The source data, fitting process, limitations, and validation measurements are in [calibration/README.md](calibration/README.md). Proven outcomes use ±100 or zero; heuristic displays are capped at ±99.

## Interface

Restart replays the same opening and assigned side at the same difficulty. Forced computer passes display for one second; human passes wait for the centered Pass control. Hint, undo, last-move highlighting, and coordinates are available from the play menu and stay off the bare board until requested. Arrow keys move a board cursor, and Enter or Space plays the focused square. The Appearance submenu offers system, light, and dark themes. Tiles remain Black and White in every theme.
