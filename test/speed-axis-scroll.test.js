import assert from "node:assert/strict";
import test from "node:test";

import { centeredScrollTop } from "../src/ui/speed-axis-scroll.js";

test("centers the player's tier in the space under the sticky header", () => {
  // A 680px box with a 36px header shows 644px; a 60px row is centered with 292px above it.
  assert.equal(
    centeredScrollTop({ rowTop: 2000, rowHeight: 60, viewHeight: 680, headerHeight: 36, scrollHeight: 4500 }),
    2000 - 36 - 292,
  );
});

test("stays inside the box's scroll range at both ends", () => {
  assert.equal(
    centeredScrollTop({ rowTop: 40, rowHeight: 60, viewHeight: 680, headerHeight: 36, scrollHeight: 4500 }),
    0,
    "the fastest tier leaves the box at the top",
  );
  assert.equal(
    centeredScrollTop({ rowTop: 4440, rowHeight: 60, viewHeight: 680, headerHeight: 36, scrollHeight: 4500 }),
    4500 - 680,
    "the slowest tier stops at the end",
  );
});

test("does not scroll a list that already fits its box", () => {
  assert.equal(
    centeredScrollTop({ rowTop: 300, rowHeight: 60, viewHeight: 680, headerHeight: 36, scrollHeight: 500 }),
    0,
  );
});
