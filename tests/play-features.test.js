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

test("flip animation runs only after a placement, not after menu, theme, or pass redraws", async () => {
  const ui = await setupUi();
  try {
    await import("../site/js/app.js");
    await ui.start();
    assert.equal(ui.changedCount(), 0);
    await ui.click(".square.legal");
    assert.ok(ui.changedCount() > 0, "placement should animate flipped discs");
    await ui.click('[data-action="toggle-menu"]');
    assert.equal(ui.changedCount(), 0, "opening the menu should not replay flips");
    await ui.click('[data-action="appearance"]');
    await ui.click('[data-action="theme"][data-theme="dark"]');
    assert.equal(ui.changedCount(), 0, "theme changes should not replay flips");
  } finally {
    ui.restore();
  }
});

test("forced human pass redraws do not replay the previous flip animation", async () => {
  const ui = await setupUi({
    state: {
      activeGame: {
        humanColor: BLACK,
        difficulty: 2,
        opening: "standard",
        openingLength: 0,
        moves: FORCED_PASS_MOVES,
        startedAt: "2026-12-26T00:00:00.000Z",
      },
    },
  });
  try {
    await import("../site/js/app.js?pass");
    assert.ok(document.querySelector('[data-action="pass"]'));
    assert.equal(ui.changedCount(), 0);
    await ui.key("h");
    assert.equal(document.querySelector("#live-region").textContent, "Pass");
    await ui.click('[data-action="toggle-menu"]');
    assert.equal(ui.changedCount(), 0);
    await ui.click('[data-action="toggle-menu"]');
    await ui.click('[data-action="pass"]');
    assert.equal(ui.changedCount(), 0, "acknowledging a forced pass should not animate discs");
  } finally {
    ui.restore();
  }
});

test("hint, undo, last-move, coordinates, and keyboard play stay in the menu by default", async () => {
  const ui = await setupUi({ autoAnalyze: true });
  try {
    await import("../site/js/app.js?features");
    await ui.start();
    assert.equal(document.querySelector(".last-move-marker"), null);
    assert.equal(document.querySelector(".board-coords"), null);
    assert.equal(document.querySelector(".best-marker"), null);

    await ui.click('[data-action="toggle-menu"]');
    assert.equal(document.querySelector('[data-action="hint"]').disabled, false);
    assert.equal(document.querySelector('[data-action="undo"]').disabled, true);
    assert.equal(document.querySelector('[data-action="toggle-last-move"]').getAttribute("aria-pressed"), "false");
    assert.equal(document.querySelector('[data-action="toggle-coordinates"]').getAttribute("aria-pressed"), "false");
    await ui.click('[data-action="hint"]');
    await Promise.resolve();
    await Promise.resolve();
    assert.ok(document.querySelector(".best-marker"));
    assert.equal(document.querySelector(".analysis-value"), null);
    assert.doesNotMatch(document.querySelector(".game-screen").textContent, /Black \+|White \+|Even · 0/);

    if (!document.querySelector('[data-action="toggle-last-move"]')) {
      await ui.click('[data-action="toggle-menu"]');
    }
    await ui.click('[data-action="toggle-last-move"]');
    if (!document.querySelector('[data-action="toggle-coordinates"]')) {
      await ui.click('[data-action="toggle-menu"]');
    }
    await ui.click('[data-action="toggle-coordinates"]');
    await ui.key("Escape");
    await ui.click(".square.legal");
    assert.equal(document.querySelector(".best-marker"), null, "hint clears on the next move");
    assert.ok(document.querySelector(".last-move-marker"));
    assert.ok(document.querySelector(".board-coords"));
    await ui.tick(1000);
    assert.ok(ui.discs().length > 4);

    await ui.key("u");
    assert.equal(ui.discs().length, 4);
    await ui.click(".square.legal");
    await ui.tick(1000);
    await ui.key("z", { ctrlKey: true });
    assert.equal(ui.discs().length, 4);

    const start = document.querySelector('.square[tabindex="0"]');
    start.focus();
    await ui.key("ArrowRight");
    const focused = document.querySelector('.square[tabindex="0"]');
    assert.notEqual(focused.dataset.move, start.dataset.move);
    assert.equal(document.activeElement, focused);
    const legal = [...document.querySelectorAll(".square.legal")].find((square) => square.dataset.move === focused.dataset.move)
      ?? document.querySelector(".square.legal");
    if (legal.dataset.move !== focused.dataset.move) {
      const target = Number(legal.dataset.move);
      const from = Number(focused.dataset.move);
      const steps = [
        ...Array(Math.abs((target % 8) - (from % 8))).fill((target % 8) > (from % 8) ? "ArrowRight" : "ArrowLeft"),
        ...Array(Math.abs(Math.floor(target / 8) - Math.floor(from / 8))).fill(Math.floor(target / 8) > Math.floor(from / 8) ? "ArrowDown" : "ArrowUp"),
      ];
      for (const step of steps) await ui.key(step);
    }
    await ui.key("Enter");
    assert.ok(ui.discs().length > 4);
  } finally {
    ui.restore();
  }
});

test("the result dialog traps focus, closes on Escape, and undo removes the finished score", async () => {
  const ui = await setupUi();
  try {
    await import("../site/js/app.js?dialog");
    await ui.start();
    for (let turn = 0; turn < 150 && !document.querySelector(".result-dialog"); turn += 1) {
      if (document.querySelector(".computer-pass")) await ui.tick(1000);
      else if (document.querySelector('[data-action="pass"]')) await ui.click('[data-action="pass"]');
      else if (document.querySelector(".square.legal")) await ui.click(".square.legal");
      else await ui.tick(1000);
    }
    const dialog = document.querySelector(".result-dialog");
    assert.ok(dialog);
    const buttons = [...dialog.querySelectorAll("button")];
    buttons.at(-1).focus();
    await ui.key("Tab");
    assert.equal(document.activeElement, buttons[0]);
    await ui.key("Escape");
    assert.equal(document.querySelector(".result-dialog"), null);
    assert.ok(document.querySelector(".game-screen"));

    await ui.key("u");
    assert.equal(document.querySelector(".result-dialog"), null);
    await ui.click('[data-action="start-screen"]');
    assert.equal(document.querySelector(".recent-game"), null);
  } finally {
    ui.restore();
  }
});
