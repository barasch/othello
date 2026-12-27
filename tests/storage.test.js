import test from "node:test";
import assert from "node:assert/strict";
import { BLACK, WHITE } from "../site/js/rules.js";
import { normalizeState } from "../site/js/storage.js";

test("stored settings are clamped to supported first-build ranges", () => {
  const state = normalizeState({
    theme: "violet",
    playSettings: { difficulty: 99, color: "red", opening: "roulette" },
    analysisSettings: { level: 10, lines: 8 },
  });
  assert.equal(state.theme, "system");
  assert.deepEqual(state.playSettings, {
    difficulty: 3,
    color: "random",
    opening: "standard",
    showLastMove: false,
    showCoordinates: false,
  });
  assert.deepEqual(state.analysisSettings, { level: 4, lines: 1 });
});

test("an XOT game keeps its opening metadata", () => {
  const state = normalizeState({
    playSettings: { opening: "xot" },
    games: [{
      id: "xot-game",
      moves: [],
      opening: "xot",
      openingSequence: "F5D6C4D3C2B3B4B5",
      counts: { black: 32, white: 32 },
    }],
  });
  assert.equal(state.playSettings.opening, "xot");
  assert.equal(state.games[0].opening, "xot");
  assert.equal(state.games[0].openingSequence, "f5d6c4d3c2b3b4b5");
});

test("an in-progress game is restored only when its moves replay legally", () => {
  const valid = normalizeState({
    activeGame: {
      humanColor: BLACK,
      difficulty: 2,
      opening: "standard",
      openingLength: 0,
      moves: [{ side: BLACK, move: 19 }],
    },
  });
  assert.equal(valid.activeGame.moves.length, 1);
  assert.equal(valid.activeGame.side, WHITE);

  const invalid = normalizeState({
    activeGame: {
      humanColor: BLACK,
      difficulty: 2,
      opening: "standard",
      moves: [{ side: BLACK, move: 0 }],
    },
  });
  assert.equal(invalid.activeGame, null);
});
