import test from "node:test";
import assert from "node:assert/strict";
import { setupUi } from "./ui-setup.js";

test("analysis panel uses the rewritten status, method, and line labels", async () => {
  const ui = await setupUi({
    autoAnalyze: true,
    state: { activeTab: "analysis", analysisSettings: { level: 4, lines: 2 } },
  });
  try {
    await import("../site/js/app.js");
    await ui.click('[data-action="tab"][data-tab="analysis"]');
    await ui.click('[data-action="new-analysis"]');
    await Promise.resolve();
    await Promise.resolve();

    const panel = document.querySelector(".analysis-panel");
    assert.match(panel.querySelector(".eyebrow").textContent, /Black to move/);
    assert.match(panel.querySelector(".analysis-value strong").textContent, /^(Black \+\d+|White \+\d+|Even · 0)$/);
    assert.match(panel.textContent, /Net outcome advantage · How this is measured/);
    assert.equal(panel.querySelector('a[href="rules.html#evaluation"]').textContent, "How this is measured");
    assert.match(panel.querySelector(".analysis-value small").textContent, /^Search level 4 of 4 · estimate$/);
    assert.doesNotMatch(panel.textContent, /nodes| ms/);
    assert.equal(panel.querySelector("#line-title").textContent, "Best lines");
    assert.match(panel.textContent, /The ring on the board marks the first move of the best line\./);
    assert.equal(panel.querySelector("#tree-title").textContent, "Moves");
    assert.doesNotMatch(panel.textContent, /one-line|This index/);

    await ui.click('[data-action="navigate"][data-direction="first"]');
    await ui.click(".square.legal");
    await Promise.resolve();
  } finally {
    ui.restore();
  }
});

test("analysis panel reports the calculating state before a result arrives", async () => {
  const calculating = await setupUi({
    autoAnalyze: false,
    state: { activeTab: "analysis", analysisSettings: { level: 3, lines: 1 } },
  });
  try {
    await import("../site/js/app.js?calculating");
    await calculating.click('[data-action="tab"][data-tab="analysis"]');
    await calculating.click('[data-action="new-analysis"]');
    const panel = document.querySelector(".analysis-panel");
    assert.match(panel.querySelector(".eyebrow").textContent, /Black to move/);
    assert.equal(panel.querySelector(".analysis-value small").textContent, "Calculating · through search level 3");
    assert.equal(panel.querySelector("#line-title").textContent, "Best line");
  } finally {
    calculating.restore();
  }
});

test("completed analysis positions report a final result without node timings", async () => {
  const ui = await setupUi({ autoAnalyze: true });
  try {
    await import("../site/js/app.js?final");
    await ui.start();
    for (let turn = 0; turn < 150 && !document.querySelector(".result-dialog"); turn += 1) {
      if (document.querySelector(".computer-pass")) await ui.tick(1000);
      else if (document.querySelector('[data-action="pass"]')) await ui.click('[data-action="pass"]');
      else if (document.querySelector(".square.legal")) await ui.click(".square.legal");
      else await ui.tick(1000);
    }
    await ui.click('[data-action="analyze-finished"]');
    const panel = document.querySelector(".analysis-panel");
    assert.equal(panel.querySelector(".analysis-value small").textContent, "Final result");
    assert.match(panel.querySelector(".analysis-value strong").textContent, /^(Black \+100|White \+100|Even · 0)$/);
    assert.doesNotMatch(panel.textContent, /nodes| ms|Completed position/);
  } finally {
    ui.restore();
  }
});
