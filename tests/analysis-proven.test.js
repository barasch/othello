import test from "node:test";
import assert from "node:assert/strict";
import { legalMoves } from "../site/js/rules.js";
import { setupUi } from "./ui-setup.js";

test("proven analysis results replace the estimate label", async () => {
  const ui = await setupUi({
    autoAnalyze: false,
    state: { activeTab: "analysis", analysisSettings: { level: 2, lines: 1 } },
  });
  const previousWorker = globalThis.Worker;
  globalThis.Worker = class {
    constructor() { this.handlers = {}; this.stopped = false; }
    addEventListener(name, fn) { this.handlers[name] = fn; }
    terminate() { this.stopped = true; }
    postMessage(data) {
      if (data.type !== "analyze") return;
      const move = legalMoves(data.board, data.side)[0]?.move ?? "pass";
      queueMicrotask(() => {
        if (this.stopped) return;
        this.handlers.message?.({
          data: {
            type: "analysis",
            requestId: data.requestId,
            complete: true,
            result: {
              level: data.maxLevel,
              nodes: 4,
              elapsedMs: 3,
              lines: [{ score: 8008, moves: [move], solved: true }],
            },
          },
        });
      });
    }
  };
  try {
    await import("../site/js/app.js");
    await ui.click('[data-action="tab"][data-tab="analysis"]');
    await ui.click('[data-action="new-analysis"]');
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(
      document.querySelector(".analysis-value small").textContent,
      "Search level 2 of 2 · proven win for Black",
    );
    assert.equal(document.querySelector(".analysis-value strong").textContent, "Black +100");
  } finally {
    globalThis.Worker = previousWorker;
    ui.restore();
  }
});
