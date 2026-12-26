import test from "node:test";
import assert from "node:assert/strict";
import { BLACK, PASS, WHITE, legalMoves } from "../site/js/rules.js";
import {
  COMPUTER_MOVE_DELAY_MS,
  lastPlacement,
  movesAfterUndo,
  resolveTurnAfterPlacement,
} from "../site/js/play.js";

const FORCED_BLACK_PASS = [
  WHITE, WHITE, WHITE, WHITE, WHITE, WHITE, WHITE, 0,
  WHITE, WHITE, WHITE, WHITE, BLACK, 0, 0, 0,
  WHITE, BLACK, BLACK, BLACK, 0, 0, 0, 0,
  0, 0, BLACK, BLACK, BLACK, 0, 0, 0,
  0, 0, 0, BLACK, BLACK, BLACK, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0,
];

test("a forced human pass waits for acknowledgment", () => {
  assert.equal(legalMoves(FORCED_BLACK_PASS, BLACK).length, 0);
  assert.ok(legalMoves(FORCED_BLACK_PASS, WHITE).length > 0);
  assert.deepEqual(resolveTurnAfterPlacement(FORCED_BLACK_PASS, WHITE, BLACK), {
    nextSide: BLACK,
    gameOver: false,
    humanMustPass: true,
    automaticPass: null,
  });
});

test("a forced computer pass is recorded automatically", () => {
  assert.deepEqual(resolveTurnAfterPlacement(FORCED_BLACK_PASS, WHITE, WHITE), {
    nextSide: WHITE,
    gameOver: false,
    humanMustPass: false,
    automaticPass: { side: BLACK, move: PASS },
  });
});

test("the move marker ignores passes and computer pacing is one second", () => {
  assert.equal(lastPlacement([{ side: BLACK, move: 19 }, { side: WHITE, move: PASS }]), 19);
  assert.equal(COMPUTER_MOVE_DELAY_MS, 1_000);
});

test("undo rewinds a full human turn and keeps a White player's computer opening", () => {
  const blackGame = [
    { side: BLACK, move: 19 },
    { side: WHITE, move: 18 },
  ];
  assert.deepEqual(movesAfterUndo(blackGame, BLACK, 0), []);
  const whiteGame = [
    { side: BLACK, move: 19 },
    { side: WHITE, move: 18 },
    { side: BLACK, move: 17 },
  ];
  assert.deepEqual(movesAfterUndo(whiteGame, WHITE, 0), [{ side: BLACK, move: 19 }]);
  assert.equal(movesAfterUndo([{ side: BLACK, move: 19 }], WHITE, 0), null);
});

test("undo skips recorded passes and does not rewind into an XOT opening", () => {
  const withPass = [
    { side: BLACK, move: 19 },
    { side: WHITE, move: 18 },
    { side: BLACK, move: 17 },
    { side: WHITE, move: PASS },
  ];
  assert.deepEqual(movesAfterUndo(withPass, BLACK, 0), [
    { side: BLACK, move: 19 },
    { side: WHITE, move: 18 },
  ]);
  const opening = [
    { side: BLACK, move: 37 },
    { side: WHITE, move: 26 },
  ];
  assert.equal(movesAfterUndo(opening, BLACK, 2), null);
  assert.deepEqual(movesAfterUndo([...opening, { side: BLACK, move: 19 }, { side: WHITE, move: 44 }], BLACK, 2), opening);
});
