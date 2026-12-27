import test from "node:test";
import assert from "node:assert/strict";
import { BLACK } from "../site/js/rules.js";
import { setupUi } from "./ui-setup.js";

test("reloading restores a legal in-progress game", async () => {
  const ui = await setupUi({
    state: {
      activeGame: {
        humanColor: BLACK,
        difficulty: 2,
        opening: "standard",
        openingLength: 0,
        moves: [{ side: BLACK, move: 19 }],
        startedAt: "2026-12-26T00:00:00.000Z",
      },
    },
  });
  try {
    await import("../site/js/app.js");
    assert.ok(document.querySelector(".game-screen"));
    assert.equal(document.querySelectorAll(".board .disc").length, 5);
    await ui.tick(1000);
    assert.equal(document.querySelectorAll(".board .disc").length, 6);
  } finally {
    ui.restore();
  }
});
