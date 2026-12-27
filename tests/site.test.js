import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("the static entry point identifies the game and loads the module app", async () => {
  const html = await readFile(new URL("../site/index.html", import.meta.url), "utf8");
  assert.match(html, /<title>Othello<\/title>/);
  assert.match(html, /type="module" src="js\/app\.js\?v=\d+"/);
  assert.match(html, /styles\.css\?v=\d+/);
  assert.match(html, /meta name="viewport"/);
});

test("rules and module imports share the same asset version", async () => {
  const index = await readFile(new URL("../site/index.html", import.meta.url), "utf8");
  const rules = await readFile(new URL("../site/rules.html", import.meta.url), "utf8");
  const version = index.match(/styles\.css\?v=(\d+)/)?.[1];
  assert.ok(version);
  assert.match(rules, new RegExp(`styles\\.css\\?v=${version}`));
  assert.match(rules, new RegExp(`js/note-theme\\.js\\?v=${version}`));
  const modules = [
    "app.js", "ai.worker.js", "calibration.js", "engine.js", "note-theme.js",
    "openings.js", "play.js", "storage.js", "tree.js",
  ];
  for (const file of modules) {
    const source = await readFile(new URL(`../site/js/${file}`, import.meta.url), "utf8");
    const imports = [...source.matchAll(/from ["'](\.[^"']+)["']/g)].map((match) => match[1]);
    assert.ok(imports.length, `${file} should import local modules`);
    for (const specifier of imports) {
      assert.match(specifier, new RegExp(`\\?v=${version}$`), `${file} import ${specifier}`);
    }
  }
});

test("the play surface includes its aligned frame and forced-pass control", async () => {
  const app = await readFile(new URL("../site/js/app.js", import.meta.url), "utf8");
  assert.match(app, /class="play-header"/);
  assert.match(app, /class="play-footer"/);
  assert.match(app, /data-action="pass"/);
  assert.match(app, /last-move-marker/);
  assert.match(app, /class="occupancy" role="img"/);
  assert.match(app, /© 2026 SB · <a/);
  assert.match(app, /<button type="button" data-action="analyze-finished">Analyze game<\/button>/);
});

test("the rules page credits the engine source and trademark owner", async () => {
  const html = await readFile(new URL("../site/rules.html", import.meta.url), "utf8");
  assert.match(html, /Roemer B\. Lievaart/);
  assert.match(html, /Othello is a trademark/);
  assert.match(html, /Berg–Moreno opening list/);
});
