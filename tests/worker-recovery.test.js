import test from "node:test";
import assert from "node:assert/strict";
import { setupUi } from "./ui-setup.js";

test("a failed computer worker is retried instead of only offering restart", async () => {
  const ui = await setupUi({ failWorkers: 1 });
  try {
    await import("../site/js/app.js");
    await ui.start();
    await ui.click(".square.legal");
    await Promise.resolve();
    await Promise.resolve();
    await ui.tick(1000);
    assert.ok(ui.workers() >= 2, "the worker should be recreated after an error");
    assert.equal(ui.discs().length, 6);
    assert.equal(document.querySelector('[data-action="retry-computer"]'), null);
  } finally {
    ui.restore();
  }
});
