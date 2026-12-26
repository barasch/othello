import test from "node:test";
import assert from "node:assert/strict";
import { BLACK } from "../site/js/rules.js";
import { setupUi } from "./ui-setup.js";

const FORCED_PASS_MOVES = [
  { side: 1, move: 19 }, { side: 2, move: 18 }, { side: 1, move: 44 }, { side: 2, move: 29 },
  { side: 1, move: 9 }, { side: 2, move: 10 }, { side: 1, move: 22 }, { side: 2, move: 43 },
  { side: 1, move: 34 }, { side: 2, move: 45 }, { side: 1, move: 52 }, { side: 2, move: 51 },
  { side: 1, move: 2 }, { side: 2, move: 59 }, { side: 1, move: 20 }, { side: 2, move: 26 },
  { side: 1, move: 25 }, { side: 2, move: 17 }, { side: 1, move: 61 }, { side: 2, move: 3 },
  { side: 1, move: 46 }, { side: 2, move: 54 }, { side: 1, move: 8 }, { side: 2, move: 50 },
  { side: 1, move: 49 }, { side: 2, move: 60 }, { side: 1, move: 4 }, { side: 2, move: 37 },
  { side: 1, move: 21 }, { side: 2, move: 48 }, { side: 1, move: 12 }, { side: 2, move: 24 },
  { side: 1, move: 53 }, { side: 2, move: 42 }, { side: 1, move: 57 }, { side: 2, move: 58 },
  { side: 1, move: 41 }, { side: 2, move: 13 }, { side: 1, move: 55 }, { side: 2, move: 47 },
  { side: 1, move: 11 }, { side: 2, move: 33 }, { side: 1, move: 40 }, { side: 2, move: 0 },
  { side: 1, move: 14 }, { side: 2, move: 5 }, { side: 1, move: 39 }, { side: 2, move: 56 },
  { side: 1, move: 38 }, { side: 2, move: 16 }, { side: 1, move: 6 }, { side: 2, move: 7 },
  { side: 1, move: 1 }, { side: 2, move: 32 }, { side: 1, move: 23 }, { side: 2, move: 62 },
  { side: 1, move: 30 }, { side: 2, move: 63 },
];

test("analysis header notes a forced pass", async () => {
  const ui = await setupUi({
    autoAnalyze: true,
    state: {
      activeTab: "analysis",
      games: [{
        id: "pass-game",
        playedAt: "2026-12-26T00:00:00.000Z",
        difficulty: 2,
        playerColor: BLACK,
        opening: "standard",
        result: "draw",
        counts: { black: 20, white: 20 },
        moves: FORCED_PASS_MOVES,
      }],
    },
  });
  try {
    await import("../site/js/app.js");
    await ui.click('[data-action="tab"][data-tab="analysis"]');
    await ui.click('[data-action="open-game-analysis"]');
    await Promise.resolve();
    await Promise.resolve();
    assert.match(
      document.querySelector(".analysis-panel .eyebrow").textContent,
      /Black to move · no legal move, Black passes/,
    );
  } finally {
    ui.restore();
  }
});
