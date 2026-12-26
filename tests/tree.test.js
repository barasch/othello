import test from "node:test";
import assert from "node:assert/strict";
import { BLACK, WHITE } from "../site/js/rules.js";
import {
  addVariation,
  createAnalysisTree,
  navigateTree,
  normalizeTree,
  pathToNode,
  positionAtNode,
  selectNode,
} from "../site/js/tree.js";

const playedGame = {
  id: "fixture",
  moves: [
    { side: BLACK, move: 19 },
    { side: WHITE, move: 18 },
  ],
};

test("a recorded game becomes an immutable preferred main line", () => {
  const tree = createAnalysisTree(playedGame);
  const path = pathToNode(tree);
  assert.equal(path.length, 2);
  assert.equal(path[0].source, "played");
  assert.equal(tree.nodes.root.preferredChildId, path[0].id);
  assert.equal(positionAtNode(tree).side, BLACK);
});

test("an alternative move creates a branch without replacing the played line", () => {
  const tree = createAnalysisTree(playedGame);
  const playedFirst = tree.nodes.root.preferredChildId;
  selectNode(tree, "root");
  const variation = addVariation(tree, 26);
  assert.equal(variation.source, "analysis");
  assert.equal(tree.nodes.root.children.length, 2);
  assert.ok(tree.nodes.root.children.includes(playedFirst));
  assert.equal(tree.nodes.root.preferredChildId, variation.id);
  navigateTree(tree, "previous");
  navigateTree(tree, "next");
  assert.equal(tree.currentNodeId, variation.id);
});

test("navigation follows parents and preferred children", () => {
  const tree = createAnalysisTree(playedGame);
  navigateTree(tree, "first");
  assert.equal(tree.currentNodeId, "root");
  navigateTree(tree, "next");
  assert.equal(tree.currentNodeId, tree.nodes.root.preferredChildId);
  navigateTree(tree, "last");
  assert.equal(pathToNode(tree).length, 2);
  navigateTree(tree, "previous");
  assert.equal(pathToNode(tree).length, 1);
});

test("normalizeTree drops illegal saved moves instead of throwing during replay", () => {
  const tree = createAnalysisTree(playedGame);
  const first = tree.nodes.root.preferredChildId;
  tree.nodes[first].children.push("corrupt");
  tree.nodes.corrupt = {
    id: "corrupt",
    parentId: first,
    move: 0,
    side: WHITE,
    children: [],
    preferredChildId: null,
    source: "analysis",
  };
  tree.currentNodeId = "corrupt";
  const normalized = normalizeTree(tree);
  assert.ok(normalized);
  assert.equal(normalized.nodes.corrupt, undefined);
  assert.ok(normalized.nodes[normalized.currentNodeId]);
  assert.doesNotThrow(() => positionAtNode(normalized));
  assert.equal(pathToNode(normalized).length, 2);
});

test("createAnalysisTree keeps the legal prefix of a damaged game record", () => {
  const tree = createAnalysisTree({
    id: "damaged",
    moves: [
      { side: BLACK, move: 19 },
      { side: WHITE, move: 0 },
    ],
  });
  assert.equal(pathToNode(tree).length, 1);
  assert.doesNotThrow(() => positionAtNode(tree));
});
