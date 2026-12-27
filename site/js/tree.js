import {
  BLACK,
  WHITE,
  PASS,
  advanceAfterMove,
  applyMove,
  initialBoard,
  legalMoves,
  opponent,
  replayEvents,
} from "./rules.js?v=20261226";

function makeId(prefix = "node") {
  const random = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  return `${prefix}-${random}`;
}

function rootNode() {
  return {
    id: "root",
    parentId: null,
    move: null,
    side: null,
    children: [],
    preferredChildId: null,
    source: "analysis",
  };
}

function legalPrefix(events) {
  if (!Array.isArray(events) || !events.length) return [];
  try {
    replayEvents(events);
    return events;
  } catch {
    for (let length = events.length - 1; length >= 0; length -= 1) {
      try {
        replayEvents(events, length);
        return events.slice(0, length);
      } catch {
        // Keep shrinking until a legal prefix remains.
      }
    }
    return [];
  }
}

export function createAnalysisTree(game = null) {
  const tree = {
    id: game ? `game-${game.id}` : makeId("analysis"),
    gameId: game?.id ?? null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    rootId: "root",
    currentNodeId: "root",
    nodes: { root: rootNode() },
  };

  const moves = legalPrefix(game?.moves);
  if (!moves.length) return tree;

  let parent = tree.nodes.root;
  for (const event of moves) {
    const node = {
      id: makeId("played"),
      parentId: parent.id,
      move: event.move,
      side: event.side,
      children: [],
      preferredChildId: null,
      source: "played",
    };
    tree.nodes[node.id] = node;
    parent.children.push(node.id);
    parent.preferredChildId = node.id;
    parent = node;
  }
  tree.currentNodeId = parent.id;
  return tree;
}

function normalizedMove(value) {
  if (value === PASS) return PASS;
  const move = Number(value);
  return Number.isInteger(move) && move >= 0 && move < 64 ? move : null;
}

function pruneInvalidMoves(tree) {
  const reachable = new Set(["root"]);

  const walk = (nodeId, board, side) => {
    const node = tree.nodes[nodeId];
    if (!node) return;
    const validChildren = [];
    for (const childId of node.children) {
      const child = tree.nodes[childId];
      if (!child || child.parentId !== nodeId || child.side !== side) continue;
      if (child.move === PASS) {
        if (legalMoves(board, side).length) continue;
        validChildren.push(childId);
        reachable.add(childId);
        walk(childId, board, opponent(side));
        continue;
      }
      const next = applyMove(board, child.move, side);
      if (!next) continue;
      validChildren.push(childId);
      reachable.add(childId);
      walk(childId, next, opponent(side));
    }
    node.children = validChildren;
    if (!validChildren.includes(node.preferredChildId)) {
      node.preferredChildId = validChildren[0] ?? null;
    }
  };

  walk("root", initialBoard(), BLACK);

  for (const id of Object.keys(tree.nodes)) {
    if (!reachable.has(id)) delete tree.nodes[id];
  }

  if (!tree.nodes[tree.currentNodeId]) {
    let cursor = tree.nodes.root;
    while (cursor?.preferredChildId && tree.nodes[cursor.preferredChildId]) {
      cursor = tree.nodes[cursor.preferredChildId];
    }
    tree.currentNodeId = cursor?.id ?? "root";
  }
}

export function normalizeTree(value) {
  if (!value || typeof value !== "object" || !value.nodes?.root) return null;
  const nodes = {};
  for (const [id, candidate] of Object.entries(value.nodes)) {
    if (!candidate || candidate.id !== id || !Array.isArray(candidate.children)) continue;
    const isRoot = id === "root";
    const move = isRoot ? null : normalizedMove(candidate.move);
    const side = candidate.side === BLACK || candidate.side === WHITE ? candidate.side : null;
    if (!isRoot && (move === null || side === null)) continue;
    nodes[id] = {
      id,
      parentId: isRoot ? null : (candidate.parentId ?? null),
      move,
      side: isRoot ? null : side,
      children: candidate.children.filter((childId) => typeof childId === "string"),
      preferredChildId: candidate.preferredChildId ?? null,
      source: candidate.source === "played" ? "played" : "analysis",
    };
  }
  if (!nodes.root) return null;
  const tree = {
    id: String(value.id || makeId("analysis")),
    gameId: value.gameId ? String(value.gameId) : null,
    createdAt: String(value.createdAt || new Date().toISOString()),
    updatedAt: String(value.updatedAt || new Date().toISOString()),
    rootId: "root",
    currentNodeId: nodes[value.currentNodeId] ? value.currentNodeId : "root",
    nodes,
  };
  pruneInvalidMoves(tree);
  return tree;
}

export function pathToNode(tree, nodeId = tree.currentNodeId) {
  const path = [];
  let cursor = tree.nodes[nodeId];
  const seen = new Set();
  while (cursor && cursor.id !== tree.rootId && !seen.has(cursor.id)) {
    seen.add(cursor.id);
    path.push(cursor);
    cursor = tree.nodes[cursor.parentId];
  }
  return path.reverse();
}

export function positionAtNode(tree, nodeId = tree.currentNodeId) {
  const events = pathToNode(tree, nodeId).map(({ side, move }) => ({ side, move }));
  return replayEvents(events);
}

function addChild(tree, parent, move, side, source) {
  const existing = parent.children
    .map((id) => tree.nodes[id])
    .find((node) => node && node.move === move && node.side === side);
  if (existing) return existing;

  const node = {
    id: makeId(source),
    parentId: parent.id,
    move,
    side,
    children: [],
    preferredChildId: null,
    source,
  };
  tree.nodes[node.id] = node;
  parent.children.push(node.id);
  if (!parent.preferredChildId) parent.preferredChildId = node.id;
  return node;
}

export function addVariation(tree, move) {
  const parent = tree.nodes[tree.currentNodeId];
  if (!parent) throw new Error("Selected analysis node is missing");
  const { board, side } = positionAtNode(tree, parent.id);
  const nextBoard = applyMove(board, move, side);
  if (!nextBoard) throw new Error("That move is not legal in this position");

  let node = addChild(tree, parent, move, side, "analysis");
  const advance = advanceAfterMove(nextBoard, side);
  if (advance.passedSide !== null) {
    node = addChild(tree, node, PASS, advance.passedSide, "analysis");
  }
  selectNode(tree, node.id);
  tree.updatedAt = new Date().toISOString();
  return node;
}

export function selectNode(tree, nodeId) {
  if (!tree.nodes[nodeId]) return false;
  tree.currentNodeId = nodeId;
  for (const node of pathToNode(tree, nodeId)) {
    if (tree.nodes[node.parentId]) tree.nodes[node.parentId].preferredChildId = node.id;
  }
  tree.updatedAt = new Date().toISOString();
  return true;
}

export function navigateTree(tree, direction) {
  let node = tree.nodes[tree.currentNodeId];
  if (!node) return tree.rootId;

  if (direction === "first") node = tree.nodes[tree.rootId];
  if (direction === "previous" && node.parentId) node = tree.nodes[node.parentId];
  if (direction === "next") {
    const childId = node.preferredChildId || node.children[0];
    if (childId && tree.nodes[childId]) node = tree.nodes[childId];
  }
  if (direction === "last") {
    while (node.preferredChildId || node.children[0]) {
      const childId = node.preferredChildId || node.children[0];
      if (!tree.nodes[childId]) break;
      node = tree.nodes[childId];
    }
  }

  tree.currentNodeId = node.id;
  return node.id;
}

export function nextLegalMoves(tree) {
  const { board, side } = positionAtNode(tree);
  return legalMoves(board, side);
}

export function treeFromEvents(events) {
  return createAnalysisTree({ id: makeId("imported"), moves: events });
}

export function initialPosition() {
  return { board: initialBoard(), side: BLACK };
}
