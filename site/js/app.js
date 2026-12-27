import {
  BLACK,
  WHITE,
  PASS,
  applyMove,
  coordinateOf,
  countDiscs,
  flipsForMove,
  initialBoard,
  isTerminal,
  legalMoves,
  opponent,
  replayEvents,
  resultText,
  sideName,
} from "./rules.js?v=20261226";
import { outcomeIndex, formatAdvantage } from "./calibration.js?v=20261226";
import { formatLine } from "./engine.js?v=20261226";
import { parseXotList, prepareXotOpening } from "./openings.js?v=20261226";
import {
  COMPUTER_MOVE_DELAY_MS,
  HINT_LEVEL,
  engineLevel,
  randomLegalMove,
  lastPlacement,
  movesAfterUndo,
  resolveTurnAfterPlacement,
} from "./play.js?v=20261226";
import {
  addVariation,
  createAnalysisTree,
  navigateTree,
  pathToNode,
  positionAtNode,
  selectNode,
} from "./tree.js?v=20261226";
import {
  analysisForGame,
  gameById,
  loadState,
  recentGames,
  removeGame,
  saveState,
  storeActiveGame,
  storeAnalysis,
  storeGame,
} from "./storage.js?v=20261226";

const ASSET_VERSION = "20261226";
const WORKER_RETRY_LIMIT = 2;
const app = document.querySelector("#app");
const liveRegion = document.querySelector("#live-region");
const prefersDark = matchMedia("(prefers-color-scheme: dark)");

let persisted = loadState();
let screen = "start";
let game = null;
let analysisTree = null;
let analysisResult = null;
let menuOpen = false;
let menuPage = "main";
let passTimer = null;
let worker = null;
let computerMoveTimer = null;
let requestSerial = 0;
let startingGame = false;
let startError = "";
let xotOpeningsPromise = null;
let workerFailures = 0;
let computerFailed = false;
let analysisFailed = false;
let hintPending = false;
let keyboardCursorActive = false;
let animatePlacement = false;

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function makeId(prefix) {
  return `${prefix}-${globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`}`;
}

function announce(message) {
  liveRegion.textContent = "";
  requestAnimationFrame(() => { liveRegion.textContent = message; });
}

function assetUrl(path) {
  const url = new URL(path, import.meta.url);
  url.searchParams.set("v", ASSET_VERSION);
  return url;
}

function applyTheme() {
  if (persisted.theme === "system") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = persisted.theme;
  const dark = persisted.theme === "dark" || (persisted.theme === "system" && prefersDark.matches);
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#123b31" : "#fffff8");
}

function persist() {
  persisted = saveState(persisted);
  applyTheme();
}

function persistActiveGame() {
  if (!game || game.completed) {
    persisted = storeActiveGame(persisted, null);
    return;
  }
  persisted = storeActiveGame(persisted, {
    humanColor: game.humanColor,
    difficulty: game.difficulty,
    opening: game.opening,
    openingSequence: game.openingSequence,
    openingLength: game.openingLength,
    moves: game.moves.slice(),
    startedAt: game.startedAt,
  });
}

function stopWorker() {
  if (passTimer !== null) { clearTimeout(passTimer); passTimer = null; }
  if (computerMoveTimer !== null) {
    clearTimeout(computerMoveTimer);
    computerMoveTimer = null;
  }
  worker?.terminate();
  worker = null;
  requestSerial += 1;
  hintPending = false;
}

function randomIndex(length) {
  if (!Number.isSafeInteger(length) || length < 1) throw new Error("Cannot choose from an empty list");
  if (!globalThis.crypto?.getRandomValues) return Math.floor(Math.random() * length);

  const range = 0x1_0000_0000;
  const limit = range - (range % length);
  const value = new Uint32Array(1);
  do globalThis.crypto.getRandomValues(value);
  while (value[0] >= limit);
  return value[0] % length;
}

function randomColor() {
  return randomIndex(2) === 0 ? BLACK : WHITE;
}

function selectedPlayerColor() {
  if (persisted.playSettings.color === "black") return BLACK;
  if (persisted.playSettings.color === "white") return WHITE;
  return randomColor();
}

function loadXotOpenings() {
  if (!xotOpeningsPromise) {
    const url = assetUrl("../data/openingslarge.txt");
    xotOpeningsPromise = fetch(url)
      .then((response) => {
        if (!response.ok) throw new Error(`Opening list returned ${response.status}`);
        return response.text();
      })
      .then(parseXotList)
      .catch((error) => {
        xotOpeningsPromise = null;
        throw error;
      });
  }
  return xotOpeningsPromise;
}

function formatDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.valueOf())) return "Earlier";
  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" }).format(date);
}

function scoreForGame(record) {
  const { black, white } = record.counts;
  const result = record.result === "win" ? "Won" : record.result === "loss" ? "Lost" : "Draw";
  return `${result} · ${black}–${white}`;
}

function recentGameRows(action) {
  const games = recentGames(persisted);
  if (!games.length) return '<p class="empty-state">Completed games will appear here.</p>';
  return `
    <ol class="recent-list">
      ${games.map((record) => `
        <li>
          <button type="button" class="recent-game" data-action="${action}" data-game-id="${escapeHtml(record.id)}">
            <span class="recent-result">${scoreForGame(record)}</span>
            <span class="recent-meta">${formatDate(record.playedAt)} · Level ${record.difficulty} · played ${sideName(record.playerColor)}${record.opening === "xot" ? " · XOT" : ""}</span>
          </button>
        </li>
      `).join("")}
    </ol>`;
}

function rangeControl({ id, label, value, min, max, setting }) {
  return `
    <label class="range-setting" for="${id}">
      <span>${label}</span>
      <output id="${id}-output" for="${id}">${value}</output>
    </label>
    <div class="range-wrap">
      <span aria-hidden="true">${min}</span>
      <input id="${id}" type="range" min="${min}" max="${max}" step="1" value="${value}" data-setting="${setting}">
      <span aria-hidden="true">${max}</span>
    </div>`;
}

function renderStart() {
  const tab = persisted.activeTab;
  app.innerHTML = `
    <main class="start-screen">
      <section class="start-card" aria-labelledby="site-title">
        <header class="brand">
          <a class="global-home-mark" href="https://barasch.github.io/index/" aria-label="SB home"><img src="assets/sb-mark.png" width="26" height="26" alt=""></a>
          <h1 id="site-title">Othello</h1>
        </header>

        <div class="start-tabs" role="tablist" aria-label="Choose a mode">
          <button type="button" role="tab" aria-selected="${tab === "play"}" aria-controls="play-panel" id="play-tab" data-action="tab" data-tab="play" ${startingGame ? "disabled" : ""}>Play</button>
          <button type="button" role="tab" aria-selected="${tab === "analysis"}" aria-controls="analysis-panel" id="analysis-tab" data-action="tab" data-tab="analysis" ${startingGame ? "disabled" : ""}>Analysis</button>
        </div>

        <div class="tab-paper">
          ${tab === "play" ? `
            <section id="play-panel" role="tabpanel" aria-labelledby="play-tab">
              <div class="settings-block">
                ${rangeControl({ id: "difficulty", label: "Difficulty", value: persisted.playSettings.difficulty, min: 1, max: 5, setting: "difficulty" })}
                <fieldset class="color-setting">
                  <legend>Play as</legend>
                  <div class="segmented three-way">
                    ${["black", "random", "white"].map((color) => `
                      <label>
                        <input type="radio" name="player-color" value="${color}" data-setting="color" ${persisted.playSettings.color === color ? "checked" : ""}>
                        <span>${color[0].toUpperCase()}${color.slice(1)}</span>
                      </label>`).join("")}
                  </div>
                </fieldset>
                <fieldset class="opening-setting">
                  <legend>Opening</legend>
                  <div class="segmented two-way">
                    ${["standard", "xot"].map((opening) => `
                      <label>
                        <input type="radio" name="opening" value="${opening}" data-setting="opening" ${persisted.playSettings.opening === opening ? "checked" : ""}>
                        <span>${opening === "xot" ? "XOT" : "Standard"}</span>
                      </label>`).join("")}
                  </div>
                  <p class="setting-note">XOT chooses a balanced eight-move position at random.</p>
                </fieldset>
              </div>
              <button type="button" class="primary-action" data-action="start-game" ${startingGame ? 'disabled aria-busy="true"' : ""}>${startingGame ? "Starting…" : "Start"}</button>
              ${startError ? `<p class="start-error" role="alert">${escapeHtml(startError)}</p>` : ""}
              <section class="recent-section" aria-labelledby="recent-play-title">
                <h2 id="recent-play-title">Previous scores</h2>
                ${recentGameRows("open-game-analysis")}
              </section>
            </section>
          ` : `
            <section id="analysis-panel" role="tabpanel" aria-labelledby="analysis-tab">
              <div class="settings-block">
                ${rangeControl({ id: "analysis-level", label: "Search level", value: persisted.analysisSettings.level, min: 1, max: 6, setting: "analysis-level" })}
                <fieldset class="line-setting">
                  <legend>Calculated lines</legend>
                  <div class="segmented">
                    ${[1, 2, 3].map((lines) => `
                      <label>
                        <input type="radio" name="analysis-lines" value="${lines}" data-setting="analysis-lines" ${persisted.analysisSettings.lines === lines ? "checked" : ""}>
                        <span>${lines}</span>
                      </label>`).join("")}
                  </div>
                </fieldset>
              </div>
              <button type="button" class="primary-action" data-action="new-analysis">New analysis</button>
              <section class="recent-section" aria-labelledby="recent-analysis-title">
                <h2 id="recent-analysis-title">Saved games</h2>
                ${recentGameRows("open-game-analysis")}
              </section>
            </section>
          `}
        </div>

        <footer class="start-footer">
          <span>© 2026 SB</span>
          <a href="https://github.com/barasch/othello/blob/main/LICENSE">CC BY-SA 4.0</a>
        </footer>
      </section>
    </main>`;
}

function latticeSvg() {
  const lines = Array.from({ length: 7 }, (_, i) => i + 1);
  return `
    <svg class="lattice" viewBox="0 0 8 8" aria-hidden="true" preserveAspectRatio="none">
      ${lines.map((n) => `<path d="M ${n} 0 V 8 M 0 ${n} H 8" vector-effect="non-scaling-stroke"/>`).join("")}
    </svg>`;
}

function coordinatesMarkup() {
  const files = Array.from({ length: 8 }, (_, i) => `<span>${String.fromCharCode(65 + i)}</span>`).join("");
  const ranks = Array.from({ length: 8 }, (_, i) => `<span>${i + 1}</span>`).join("");
  return `
    <div class="board-coords" aria-hidden="true">
      <div class="coord-files">${files}</div>
      <div class="coord-ranks">${ranks}</div>
    </div>`;
}

function boardMarkup({
  board,
  legal = [],
  action,
  bestMove = null,
  changed = [],
  lastMove = null,
  forcedPass = false,
  passing = false,
  previewSide = BLACK,
  keyboard = false,
  cursor = 0,
  coordinates = false,
}) {
  const legalSet = new Set(legal.map((entry) => (typeof entry === "number" ? entry : entry.move)));
  const changedSet = new Set(changed);
  const squares = board.map((square, index) => {
    const isLegal = legalSet.has(index);
    const label = `${coordinateOf(index)}, ${square ? sideName(square) : isLegal ? "legal move" : "empty"}`;
    const tabIndex = keyboard ? (index === cursor ? "0" : "-1") : (isLegal ? "0" : "-1");
    const disabled = keyboard ? "" : (isLegal ? "" : "disabled");
    return `
      <button type="button" class="square${isLegal ? " legal" : ""}${bestMove === index ? " best" : ""}${keyboard && index === cursor ? " cursor" : ""}" aria-label="${label}" data-action="${action}" data-move="${index}" tabindex="${tabIndex}" ${disabled} ${keyboard && !isLegal ? 'aria-disabled="true"' : ""}>
        ${square ? `<span class="disc ${square === BLACK ? "black" : "white"}${changedSet.has(index) ? " changed" : ""}" aria-hidden="true"></span>` : ""}
        ${isLegal ? '<span class="legal-marker" aria-hidden="true"></span><span class="hover-disc" aria-hidden="true"></span>' : ""}
        ${bestMove === index ? '<span class="best-marker" aria-hidden="true"></span>' : ""}
        ${lastMove === index ? '<span class="last-move-marker" aria-hidden="true"></span>' : ""}
      </button>`;
  }).join("");
  return `
    <div class="board-shell${coordinates ? " with-coords" : ""}">
      ${coordinates ? coordinatesMarkup() : ""}
      <div class="board" data-preview-color="${previewSide === BLACK ? "black" : "white"}" role="${keyboard ? "grid" : "group"}" aria-label="Othello position">
        ${latticeSvg()}
        ${squares}
        ${passing ? '<span class="pass-button computer-pass" role="status">Computer passes</span>' : ""}
        ${forcedPass ? '<button type="button" class="pass-button" data-action="pass">Pass</button>' : ""}
      </div>
    </div>`;
}

function occupancyMarkup(board) {
  const counts = countDiscs(board);
  const occupied = counts.black + counts.white;
  const tiles = (side, count) => Array.from(
    { length: count },
    () => `<span class="occupancy-tile occupancy-${side}"></span>`,
  ).join("");
  return `<div class="occupancy" role="img" aria-label="White ${counts.white}, Black ${counts.black}; ${occupied} occupied ${occupied === 1 ? "square" : "squares"}">
    <span class="occupancy-count occupancy-count-white" aria-hidden="true">${counts.white}</span>
    <div class="occupancy-stacks" aria-hidden="true">
      <div class="occupancy-half occupancy-half-white">${tiles("white", counts.white)}</div>
      <div class="occupancy-half occupancy-half-black">${tiles("black", counts.black)}</div>
    </div>
    <span class="occupancy-count occupancy-count-black" aria-hidden="true">${counts.black}</span>
  </div>`;
}

function canHint() {
  return Boolean(
    game
    && screen === "play"
    && !game.completed
    && !game.thinking
    && !game.passing
    && !hintPending
    && game.side === game.humanColor,
  );
}

function canUndo() {
  return Boolean(game && screen === "play" && movesAfterUndo(game.moves, game.humanColor, game.openingLength));
}

function menuMarkup(mode) {
  const hintDisabled = mode === "play" && !canHint();
  const undoDisabled = mode === "play" && !canUndo();
  return `<button type="button" class="menu-button" data-action="toggle-menu" aria-label="Menu" aria-expanded="${menuOpen}" aria-controls="game-menu">
      <span aria-hidden="true"></span><span aria-hidden="true"></span><span aria-hidden="true"></span>
    </button>
    ${menuOpen ? `<div class="menu-popover" id="game-menu">
      ${menuPage === "appearance" ? `
        <button type="button" data-action="menu-back">‹ Menu</button>
        <fieldset><legend>Appearance</legend><div class="menu-themes">
          ${["light", "system", "dark"].map((theme) => `<button type="button" data-action="theme" data-theme="${theme}" aria-pressed="${persisted.theme === theme}">${theme[0].toUpperCase() + theme.slice(1)}</button>`).join("")}
        </div></fieldset>
      ` : `
        ${mode === "play" ? `
          <button type="button" data-action="hint" ${hintDisabled ? "disabled" : ""}>Hint</button>
          <button type="button" data-action="undo" ${undoDisabled ? "disabled" : ""}>Undo</button>
          ${computerFailed ? '<button type="button" data-action="retry-computer">Retry computer move</button>' : ""}
          <button type="button" data-action="toggle-last-move" aria-pressed="${persisted.playSettings.showLastMove}">Last move</button>
          <button type="button" data-action="toggle-coordinates" aria-pressed="${persisted.playSettings.showCoordinates}">Coordinates</button>
        ` : `${analysisFailed ? '<button type="button" data-action="retry-analysis">Retry analysis</button>' : ""}`}
        <button type="button" data-action="rules">Rules, strategy, &amp; engine</button>
        <button type="button" data-action="appearance">Appearance</button>
        ${mode === "play" ? '<button type="button" data-action="restart">Restart game</button>' : '<button type="button" data-action="new-analysis">New analysis</button>'}
        <button type="button" data-action="start-screen">Start screen</button>
      `}
    </div>` : ""}`;
}

function playHeaderMarkup() {
  return `
    <header class="play-header">
      <div class="play-brand"><a class="global-home-mark" href="https://barasch.github.io/index/" aria-label="SB home"><img src="assets/sb-mark.png" width="26" height="26" alt=""></a><button type="button" class="local-home" data-action="start-screen">Othello</button></div>
      <div class="play-menu">${menuMarkup("play")}</div>
    </header>`;
}

function playFooterMarkup() {
  return `
    <footer class="play-footer">
      <span>© 2026 SB · <a href="https://github.com/barasch/othello/blob/main/LICENSE">CC BY-SA 4.0</a></span>
    </footer>`;
}

function resultDialogOpen() {
  return Boolean(game?.completed && game.record && game.resultOpen);
}

function resultDialog() {
  if (!resultDialogOpen()) return "";
  const { black, white } = game.record.counts;
  return `
    <div class="modal-backdrop">
      <section class="result-dialog" role="dialog" aria-modal="true" aria-labelledby="result-title" tabindex="-1">
        <p class="eyebrow">Game over</p>
        <h2 id="result-title">${resultText(game.board, game.humanColor)}</h2>
        <p class="final-score"><span>Black ${black}</span><span>White ${white}</span></p>
        <div class="dialog-actions">
          <button type="button" data-action="analyze-finished">Analyze game</button>
          <button type="button" data-action="restart">Play again</button>
        </div>
      </section>
    </div>`;
}

function defaultCursor(legal) {
  if (Number.isInteger(game?.cursor) && game.cursor >= 0 && game.cursor < 64) return game.cursor;
  return legal[0]?.move ?? 0;
}

function renderPlay() {
  const humanTurn = !game.completed && !game.thinking && !game.passing && game.side === game.humanColor;
  const forcedPass = humanTurn && game.mustPass;
  const legal = humanTurn && !forcedPass ? legalMoves(game.board, game.side) : [];
  const cursor = defaultCursor(legal);
  game.cursor = cursor;
  const changed = animatePlacement ? game.changed : [];
  animatePlacement = false;
  const hintMove = Number.isInteger(game.hintMove) ? game.hintMove : null;
  const restoreKeyboard = keyboardCursorActive;
  app.innerHTML = `
    <main class="game-screen${game.thinking ? " thinking" : ""}">
      <div class="play-frame"${resultDialogOpen() ? " inert" : ""}>
        ${playHeaderMarkup()}
        <div class="play-surface">
          ${occupancyMarkup(game.board)}
          ${boardMarkup({
            board: game.board,
            legal,
            action: "play-move",
            bestMove: hintMove,
            changed,
            lastMove: persisted.playSettings.showLastMove ? game.lastMove : null,
            forcedPass,
            passing: game.passing,
            previewSide: game.humanColor,
            keyboard: true,
            cursor,
            coordinates: persisted.playSettings.showCoordinates,
          })}
        </div>
        ${playFooterMarkup()}
      </div>
      ${resultDialog()}
    </main>`;
  if (resultDialogOpen()) {
    requestAnimationFrame(() => document.querySelector('[data-action="analyze-finished"]')?.focus());
  } else if (restoreKeyboard) {
    document.querySelector(`.square[data-move="${cursor}"]`)?.focus();
  }
}

function hydrateGame(partial) {
  const replayed = replayEvents(partial.moves);
  const completed = Boolean(partial.completed);
  const mustPass = !completed
    && replayed.side === partial.humanColor
    && legalMoves(replayed.board, partial.humanColor).length === 0;
  return {
    board: replayed.board,
    side: replayed.side,
    humanColor: partial.humanColor,
    difficulty: partial.difficulty,
    opening: partial.opening,
    openingSequence: partial.openingSequence,
    openingLength: partial.openingLength ?? 0,
    moves: partial.moves.slice(),
    startedAt: partial.startedAt,
    thinking: false,
    passing: false,
    mustPass,
    completed,
    changed: [],
    lastMove: lastPlacement(partial.moves),
    record: partial.record ?? null,
    resultOpen: Boolean(partial.resultOpen),
    hintMove: null,
    cursor: 0,
  };
}

function resumeTurn() {
  if (!game || game.completed) return;
  if (game.mustPass) {
    announce("You have no legal move. Pass to continue.");
    requestAnimationFrame(() => document.querySelector('[data-action="pass"]')?.focus());
    return;
  }
  if (game.side !== game.humanColor) beginComputerMove();
}

function restoreActiveGame() {
  const saved = persisted.activeGame;
  if (!saved) return false;
  try {
    game = hydrateGame(saved);
  } catch {
    persisted = storeActiveGame(persisted, null);
    return false;
  }
  screen = "play";
  menuOpen = false;
  renderPlay();
  announce(`Restored game. You are ${sideName(game.humanColor)}.`);
  resumeTurn();
  return true;
}

async function beginGame(restart = false) {
  const previous = restart ? game : null;
  if (startingGame) return;
  stopWorker();
  const humanColor = previous?.humanColor ?? selectedPlayerColor();
  const difficulty = previous?.difficulty ?? persisted.playSettings.difficulty;
  const opening = previous?.opening ?? persisted.playSettings.opening;
  startingGame = true;
  startError = "";
  computerFailed = false;
  workerFailures = 0;
  if (!previous) renderStart();

  let position = { board: initialBoard(), side: BLACK, events: [], sequence: null };
  try {
    if (opening === "xot") {
      const openings = await loadXotOpenings();
      position = prepareXotOpening(previous?.openingSequence ?? openings[randomIndex(openings.length)], humanColor);
    }
  } catch {
    startingGame = false;
    startError = "The XOT opening list could not be loaded. Please try again.";
    renderStart();
    announce(startError);
    requestAnimationFrame(() => document.querySelector('[data-action="start-game"]')?.focus());
    return;
  }

  game = hydrateGame({
    humanColor,
    difficulty,
    opening,
    openingSequence: position.sequence,
    openingLength: position.events.length,
    moves: position.events,
    startedAt: new Date().toISOString(),
  });
  startingGame = false;
  screen = "play";
  menuOpen = false;
  persistActiveGame();
  renderPlay();
  announce(`New ${opening === "xot" ? "XOT " : ""}game. You are ${sideName(humanColor)}.`);
  resumeTurn();
}

function finishGame() {
  const counts = countDiscs(game.board);
  const playerCount = game.humanColor === BLACK ? counts.black : counts.white;
  const computerCount = game.humanColor === BLACK ? counts.white : counts.black;
  const result = playerCount === computerCount ? "draw" : playerCount > computerCount ? "win" : "loss";
  const record = {
    id: makeId("game"),
    playedAt: new Date().toISOString(),
    difficulty: game.difficulty,
    playerColor: game.humanColor,
    opening: game.opening,
    openingSequence: game.openingSequence,
    result,
    counts: { black: counts.black, white: counts.white },
    moves: game.moves.slice(),
  };
  game.completed = true;
  game.thinking = false;
  game.mustPass = false;
  game.hintMove = null;
  game.record = record;
  game.resultOpen = true;
  persisted = storeGame(persisted, record);
  stopWorker();
  renderPlay();
  announce(`Game over. ${resultText(game.board, game.humanColor)}. Black ${counts.black}, White ${counts.white}.`);
}

function clearHint() {
  if (game) game.hintMove = null;
  hintPending = false;
}

function performGameMove(move, side) {
  if (game.completed || game.passing || game.side !== side) return;
  const flips = flipsForMove(game.board, move, side);
  const next = applyMove(game.board, move, side);
  if (!next) return;
  stopWorker();
  clearHint();
  computerFailed = false;
  game.board = next;
  game.moves.push({ side, move });
  game.changed = [move, ...flips];
  game.lastMove = move;
  game.cursor = move;
  const turn = resolveTurnAfterPlacement(game.board, side, game.humanColor);
  game.side = turn.nextSide;
  game.mustPass = turn.humanMustPass;
  if (turn.automaticPass) game.moves.push(turn.automaticPass);
  persistActiveGame();
  if (turn.gameOver) {
    animatePlacement = true;
    finishGame();
    return;
  }
  if (turn.humanMustPass) {
    animatePlacement = true;
    renderPlay();
    announce("You have no legal move. Pass to continue.");
    requestAnimationFrame(() => document.querySelector('[data-action="pass"]')?.focus());
    return;
  }
  if (turn.automaticPass) {
    game.passing = true;
    animatePlacement = true;
    renderPlay();
    announce("The computer has no legal move and passes.");
    scheduleComputerPassEnd();
    return;
  }
  if (game.side !== game.humanColor) {
    game.thinking = true;
    animatePlacement = true;
    renderPlay();
    beginComputerMove({ render: false });
    return;
  }
  animatePlacement = true;
  renderPlay();
}

function performHumanPass() {
  if (!game || game.completed || game.thinking || !game.mustPass || game.side !== game.humanColor) return;
  if (legalMoves(game.board, game.humanColor).length) return;
  clearHint();
  game.moves.push({ side: game.humanColor, move: PASS });
  game.mustPass = false;
  game.side = opponent(game.humanColor);
  persistActiveGame();
  renderPlay();
  announce("You pass. The computer is calculating.");
  beginComputerMove();
}

function scheduleComputerPassEnd() {
  const current = game;
  passTimer = setTimeout(() => {
    passTimer = null;
    if (game !== current || screen !== "play") return;
    game.passing = false;
    persistActiveGame();
    renderPlay();
  }, COMPUTER_MOVE_DELAY_MS);
}

function showComputerPass() {
  game.passing = true;
  renderPlay();
  announce("The computer has no legal move and passes.");
  scheduleComputerPassEnd();
}

function retryComputerMove() {
  computerFailed = false;
  workerFailures = 0;
  beginComputerMove();
}

function beginComputerMove({ render = true } = {}) {
  if (!game || game.completed || game.side === game.humanColor) return;
  stopWorker();
  game.thinking = true;
  computerFailed = false;
  if (render) renderPlay();
  announce(`${sideName(game.side)} is calculating.`);
  const requestId = ++requestSerial, side = game.side;
  const earliestMoveAt = performance.now() + COMPUTER_MOVE_DELAY_MS;
  const accept = (move) => {
    if (requestId !== requestSerial || screen !== "play" || !game) return;
    worker?.terminate(); worker = null;
    workerFailures = 0;
    const apply = () => {
      computerMoveTimer = null;
      if (requestId !== requestSerial || screen !== "play" || !game) return;
      game.thinking = false;
      if (move === PASS) {
        game.moves.push({ side, move: PASS });
        game.side = opponent(side); game.mustPass = false;
        persistActiveGame();
        if (isTerminal(game.board)) finishGame(); else showComputerPass();
      } else performGameMove(move, side);
    };
    computerMoveTimer = setTimeout(apply, Math.max(0, earliestMoveAt - performance.now()));
  };
  const level = engineLevel(game.difficulty);
  if (level === null) { accept(randomLegalMove(legalMoves(game.board, side))); return; }
  worker = new Worker(assetUrl("./ai.worker.js"), { type: "module" });
  worker.addEventListener("message", ({ data }) => {
    if (data?.type === "move" && data.requestId === requestId) accept(data.result.move);
  });
  worker.addEventListener("error", () => {
    if (requestId !== requestSerial || !game || screen !== "play") return;
    worker?.terminate();
    worker = null;
    if (workerFailures < WORKER_RETRY_LIMIT) {
      workerFailures += 1;
      announce("The computer calculation was interrupted. Trying again.");
      beginComputerMove();
      return;
    }
    workerFailures = 0;
    game.thinking = false;
    computerFailed = true;
    renderPlay();
    announce("The computer could not finish that calculation. Retry the move from the menu.");
  });
  worker.postMessage({ type: "move", requestId, board: game.board, side, level });
}

function requestHint() {
  if (!canHint()) return;
  if (game.mustPass) {
    game.hintMove = PASS;
    renderPlay();
    announce("Pass");
    return;
  }
  stopWorker();
  hintPending = true;
  const requestId = ++requestSerial;
  announce("Looking for a hint.");
  worker = new Worker(assetUrl("./ai.worker.js"), { type: "module" });
  worker.addEventListener("message", ({ data }) => {
    if (data?.type !== "analysis" || data.requestId !== requestId || screen !== "play" || !game) return;
    if (!data.complete) return;
    hintPending = false;
    workerFailures = 0;
    const move = data.result?.lines?.[0]?.moves?.[0];
    game.hintMove = move === PASS || !Number.isInteger(move) ? PASS : move;
    worker?.terminate();
    worker = null;
    renderPlay();
    announce(game.hintMove === PASS ? "Pass" : `Hint: ${coordinateOf(game.hintMove)}.`);
  });
  worker.addEventListener("error", () => {
    if (requestId !== requestSerial || screen !== "play") return;
    worker?.terminate();
    worker = null;
    if (workerFailures < WORKER_RETRY_LIMIT) {
      workerFailures += 1;
      hintPending = false;
      announce("The hint calculation was interrupted. Trying again.");
      requestHint();
      return;
    }
    workerFailures = 0;
    hintPending = false;
    announce("The hint could not be calculated. Try again.");
  });
  worker.postMessage({
    type: "analyze",
    requestId,
    board: game.board,
    side: game.side,
    maxLevel: HINT_LEVEL,
    multiPv: 1,
  });
}

function undoTurn() {
  if (!game || screen !== "play") return;
  const remaining = movesAfterUndo(game.moves, game.humanColor, game.openingLength);
  if (!remaining) return;
  stopWorker();
  computerFailed = false;
  workerFailures = 0;
  if (game.completed && game.record) {
    persisted = removeGame(persisted, game.record.id);
  }
  const snapshot = {
    humanColor: game.humanColor,
    difficulty: game.difficulty,
    opening: game.opening,
    openingSequence: game.openingSequence,
    openingLength: game.openingLength,
    moves: remaining,
    startedAt: game.startedAt,
  };
  game = hydrateGame(snapshot);
  persistActiveGame();
  renderPlay();
  announce("Undid the last turn.");
  resumeTurn();
}

function showStart(tab = persisted.activeTab) {
  stopWorker();
  screen = "start";
  game = null;
  analysisTree = null;
  analysisResult = null;
  menuOpen = false;
  startingGame = false;
  startError = "";
  computerFailed = false;
  analysisFailed = false;
  persisted.activeTab = tab;
  persist();
  renderStart();
}

function openAnalysis(gameRecord = null) {
  stopWorker();
  const saved = gameRecord ? analysisForGame(persisted, gameRecord.id) : null;
  analysisTree = saved ?? createAnalysisTree(gameRecord);
  analysisResult = null;
  analysisFailed = false;
  screen = "analysis";
  menuOpen = false;
  persisted = storeAnalysis(persisted, analysisTree);
  renderAnalysis();
  requestAnalysis();
}

function lineAdvantage(line, board) {
  return outcomeIndex(line, countDiscs(board).empty, analysisResult?.level ?? 1);
}

function provenLabel(line) {
  if (!line?.solved) return "estimate";
  if (line.score > 0) return "proven win for Black";
  if (line.score < 0) return "proven win for White";
  return "proven draw";
}

function analysisTurnHeader(board, side) {
  if (isTerminal(board)) return "Game over";
  if (!legalMoves(board, side).length) {
    return `${sideName(side)} to move · no legal move, ${sideName(side)} passes`;
  }
  return `${sideName(side)} to move`;
}

function analysisHeader(board) {
  const terminal = isTerminal(board);
  const target = persisted.analysisSettings.level;
  if (terminal) {
    const counts = countDiscs(board);
    const index = Math.sign(counts.black - counts.white) * 100;
    return `<div class="analysis-value terminal">
      <strong>${formatAdvantage(index)}</strong>
      <span>Net outcome advantage · <a href="rules.html#evaluation" target="_blank" rel="noopener">How this is measured</a></span>
      <small>Final result</small>
    </div>`;
  }
  if (!analysisResult) {
    return `<div class="analysis-value pending">
      <strong>Calculating</strong>
      <span>Net outcome advantage · <a href="rules.html#evaluation" target="_blank" rel="noopener">How this is measured</a></span>
      <small>Calculating · through search level ${target}</small>
    </div>`;
  }
  const line = analysisResult.lines[0];
  const index = lineAdvantage(line, board);
  return `<div class="analysis-value">
      <strong>${formatAdvantage(index)}</strong>
      <span>Net outcome advantage · <a href="rules.html#evaluation" target="_blank" rel="noopener">How this is measured</a></span>
      <small>Search level ${analysisResult.level} of ${target} · ${provenLabel(line)}</small>
    </div>`;
}

function calculatedLines() {
  if (!analysisResult?.lines?.length) return '<p class="empty-state compact">No calculated line yet.</p>';
  const { board } = positionAtNode(analysisTree);
  return `<ol class="calculated-lines">${analysisResult.lines.map((line) => `<li><span class="line-score">${formatAdvantage(lineAdvantage(line, board))}</span><span>${escapeHtml(formatLine(line.moves)) || "—"}</span></li>`).join("")}</ol>
    <p class="line-note">The ring on the board marks the first move of the best line.</p>`;
}

function moveScoreMarkup() {
  const path = pathToNode(analysisTree);
  if (!path.length) return '<p class="empty-state compact">Choose a legal move on the lattice to begin a variation.</p>';
  const pairs = [];
  for (const node of path) {
    if (node.side === BLACK || !pairs.length) pairs.push({ number: pairs.length + 1, nodes: [node] });
    else pairs.at(-1).nodes.push(node);
  }
  const moveButton = (node) => {
    const move = node.move === PASS ? "pass" : coordinateOf(node.move);
    const current = node.id === analysisTree.currentNodeId ? ' aria-current="step"' : "";
    return `<button type="button" data-action="select-node" data-node-id="${escapeHtml(node.id)}"${current}>${move}</button>`;
  };
  return `<p class="move-score">${pairs.map(({ number, nodes }) => `<span class="move-pair"><span class="move-number">${number}.</span> ${nodes.map(moveButton).join(" ")}</span>`).join(" ")}</p>`;
}

function analysisNavigationMarkup() {
  return `<nav class="analysis-nav analysis-board-nav" aria-label="Move navigation">
    <button type="button" data-action="navigate" data-direction="first" aria-label="First position">│‹</button>
    <button type="button" data-action="navigate" data-direction="previous" aria-label="Previous move">‹</button>
    <button type="button" data-action="navigate" data-direction="next" aria-label="Next move">›</button>
    <button type="button" data-action="navigate" data-direction="last" aria-label="Last position on selected line">›│</button>
  </nav>`;
}

function renderAnalysis() {
  const { board, side } = positionAtNode(analysisTree);
  const legal = isTerminal(board) ? [] : legalMoves(board, side);
  const bestMove = analysisResult?.lines?.[0]?.moves?.[0];
  const lineCount = persisted.analysisSettings.lines;
  app.innerHTML = `
    <main class="analysis-screen">
      <div class="analysis-identity"><a class="global-home-mark" href="https://barasch.github.io/index/" aria-label="SB home"><img src="assets/sb-mark.png" width="26" height="26" alt=""></a><button type="button" class="local-home" data-action="start-screen">Othello</button></div>
      ${menuMarkup("analysis")}
      <div class="analysis-layout">
        <div class="analysis-board-wrap">
          <div class="play-surface">
            ${occupancyMarkup(board)}
            ${boardMarkup({ board, legal, action: "analysis-move", bestMove: Number.isInteger(bestMove) ? bestMove : null, previewSide: side })}
          </div>
          ${analysisNavigationMarkup()}
        </div>
        <aside class="analysis-panel" aria-label="Position analysis">
          <header>
            <p class="eyebrow">${analysisTurnHeader(board, side)}</p>
            ${analysisHeader(board)}
          </header>
          <section class="panel-section" aria-labelledby="line-title">
            <h2 id="line-title">${lineCount === 1 ? "Best line" : "Best lines"}</h2>
            ${calculatedLines()}
          </section>
          <section class="panel-section tree-section" aria-labelledby="tree-title">
            <h2 id="tree-title">Moves</h2>
            <div class="tree-scroll">${moveScoreMarkup()}</div>
          </section>
        </aside>
      </div>
    </main>`;
}

function saveCurrentAnalysis() {
  persisted = storeAnalysis(persisted, analysisTree);
}

function requestAnalysis() {
  stopWorker();
  const { board, side } = positionAtNode(analysisTree);
  analysisResult = null;
  analysisFailed = false;
  if (isTerminal(board)) {
    renderAnalysis();
    return;
  }
  renderAnalysis();
  const requestId = ++requestSerial;
  worker = new Worker(assetUrl("./ai.worker.js"), { type: "module" });
  worker.addEventListener("message", ({ data }) => {
    if (data?.type !== "analysis" || data.requestId !== requestId || screen !== "analysis") return;
    analysisResult = data.result;
    workerFailures = 0;
    renderAnalysis();
    if (data.complete) stopWorker();
  });
  worker.addEventListener("error", () => {
    if (requestId !== requestSerial || screen !== "analysis") return;
    worker?.terminate();
    worker = null;
    if (workerFailures < WORKER_RETRY_LIMIT) {
      workerFailures += 1;
      announce("The analysis calculation was interrupted. Trying again.");
      requestAnalysis();
      return;
    }
    workerFailures = 0;
    analysisFailed = true;
    renderAnalysis();
    announce("The analysis calculation stopped unexpectedly. Retry from the menu.");
  });
  worker.postMessage({
    type: "analyze",
    requestId,
    board,
    side,
    maxLevel: persisted.analysisSettings.level,
    multiPv: persisted.analysisSettings.lines,
  });
}

function closeResultDialog() {
  if (!resultDialogOpen()) return;
  game.resultOpen = false;
  renderPlay();
  document.querySelector(".menu-button")?.focus();
}

function focusableDialogControls() {
  return [...document.querySelectorAll(".result-dialog button, .result-dialog [href], .result-dialog [tabindex]:not([tabindex='-1'])")];
}

function trapDialogFocus(event) {
  if (!resultDialogOpen() || event.key !== "Tab") return false;
  const controls = focusableDialogControls();
  if (!controls.length) return false;
  const first = controls[0];
  const last = controls.at(-1);
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
    return true;
  }
  if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
    return true;
  }
  if (!controls.includes(document.activeElement)) {
    event.preventDefault();
    first.focus();
    return true;
  }
  return false;
}

function moveCursor(dx, dy) {
  if (!game || screen !== "play") return;
  const column = Math.max(0, Math.min(7, (game.cursor % 8) + dx));
  const row = Math.max(0, Math.min(7, Math.floor(game.cursor / 8) + dy));
  game.cursor = row * 8 + column;
  keyboardCursorActive = true;
  renderPlay();
}

app.addEventListener("input", (event) => {
  const input = event.target.closest("input[data-setting]");
  if (!input) return;
  const setting = input.dataset.setting;
  if (setting === "difficulty") {
    persisted.playSettings.difficulty = Number(input.value);
    document.querySelector("#difficulty-output").value = input.value;
  }
  if (setting === "analysis-level") {
    persisted.analysisSettings.level = Number(input.value);
    document.querySelector("#analysis-level-output").value = input.value;
  }
  if (setting === "color") persisted.playSettings.color = input.value;
  if (setting === "opening") persisted.playSettings.opening = input.value;
  if (setting === "analysis-lines") persisted.analysisSettings.lines = Number(input.value);
  persist();
});

app.addEventListener("click", (event) => {
  const control = event.target.closest("[data-action]");
  if (!control) return;
  const action = control.dataset.action;

  if (action === "tab") {
    persisted.activeTab = control.dataset.tab;
    persist();
    renderStart();
  }
  if (action === "start-game") void beginGame();
  if (action === "new-analysis") openAnalysis();
  if (action === "open-game-analysis") {
    const record = gameById(persisted, control.dataset.gameId);
    if (record) openAnalysis(record);
  }
  if (action === "play-move" && game && !game.thinking && !game.passing && game.side === game.humanColor) {
    game.cursor = Number(control.dataset.move);
    performGameMove(Number(control.dataset.move), game.humanColor);
  }
  if (action === "pass") performHumanPass();
  if (action === "toggle-menu") {
    menuOpen = !menuOpen;
    menuPage = "main";
    screen === "play" ? renderPlay() : renderAnalysis();
  }
  if (action === "theme") {
    persisted.theme = control.dataset.theme;
    persist();
    screen === "play" ? renderPlay() : screen === "analysis" ? renderAnalysis() : renderStart();
  }
  if (action === "rules") window.open("rules.html", "_blank", "noopener");
  if (action === "appearance" || action === "menu-back") {
    menuPage = action === "appearance" ? "appearance" : "main";
    screen === "play" ? renderPlay() : renderAnalysis();
    requestAnimationFrame(() => document.querySelector(".menu-popover button")?.focus());
  }
  if (action === "restart") void beginGame(true);
  if (action === "start-screen") showStart(screen === "analysis" ? "analysis" : "play");
  if (action === "analyze-finished" && game?.record) openAnalysis(game.record);
  if (action === "hint") {
    menuOpen = false;
    requestHint();
  }
  if (action === "undo") {
    menuOpen = false;
    undoTurn();
  }
  if (action === "retry-computer") retryComputerMove();
  if (action === "retry-analysis") requestAnalysis();
  if (action === "toggle-last-move") {
    persisted.playSettings.showLastMove = !persisted.playSettings.showLastMove;
    persist();
    menuOpen = false;
    renderPlay();
  }
  if (action === "toggle-coordinates") {
    persisted.playSettings.showCoordinates = !persisted.playSettings.showCoordinates;
    persist();
    menuOpen = false;
    renderPlay();
  }
  if (action === "analysis-move" && analysisTree) {
    try {
      addVariation(analysisTree, Number(control.dataset.move));
      saveCurrentAnalysis();
      requestAnalysis();
    } catch (error) {
      announce(error.message);
    }
  }
  if (action === "select-node" && analysisTree && selectNode(analysisTree, control.dataset.nodeId)) {
    saveCurrentAnalysis();
    requestAnalysis();
  }
  if (action === "navigate" && analysisTree) {
    navigateTree(analysisTree, control.dataset.direction);
    saveCurrentAnalysis();
    requestAnalysis();
  }
});

document.addEventListener("keydown", (event) => {
  if (resultDialogOpen()) {
    if (event.key === "Escape") {
      event.preventDefault();
      closeResultDialog();
      return;
    }
    if (trapDialogFocus(event)) return;
  }
  if (event.key === "Escape" && menuOpen) {
    menuOpen = false;
    screen === "play" ? renderPlay() : renderAnalysis();
    document.querySelector(".menu-button")?.focus();
    return;
  }
  if (screen === "play" && game && !menuOpen && !resultDialogOpen()) {
    const key = event.key;
    if ((event.metaKey || event.ctrlKey) && key.toLowerCase() === "z" && !event.shiftKey) {
      event.preventDefault();
      undoTurn();
      return;
    }
    if (!event.metaKey && !event.ctrlKey && !event.altKey && key.toLowerCase() === "u") {
      event.preventDefault();
      undoTurn();
      return;
    }
    if (!event.metaKey && !event.ctrlKey && !event.altKey && key.toLowerCase() === "h") {
      event.preventDefault();
      requestHint();
      return;
    }
    if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(key)) {
      event.preventDefault();
      if (key === "ArrowLeft") moveCursor(-1, 0);
      if (key === "ArrowRight") moveCursor(1, 0);
      if (key === "ArrowUp") moveCursor(0, -1);
      if (key === "ArrowDown") moveCursor(0, 1);
      return;
    }
    if (key === "Enter" || key === " ") {
      const square = event.target.closest?.(".square");
      if (!square && !keyboardCursorActive) return;
      event.preventDefault();
      if (game.mustPass) return;
      const move = square ? Number(square.dataset.move) : game.cursor;
      performGameMove(move, game.humanColor);
      return;
    }
  }
  if (screen !== "analysis" || event.target.matches("input, button, a")) return;
  if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) event.preventDefault();
  if (event.key === "ArrowLeft") navigateTree(analysisTree, "previous");
  else if (event.key === "ArrowRight") navigateTree(analysisTree, "next");
  else if (event.key === "Home") navigateTree(analysisTree, "first");
  else if (event.key === "End") navigateTree(analysisTree, "last");
  else return;
  saveCurrentAnalysis();
  requestAnalysis();
});

prefersDark.addEventListener("change", () => {
  if (persisted.theme === "system") applyTheme();
});

applyTheme();
if (!restoreActiveGame()) renderStart();
