import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { SUMMARY_PATH, buildAccuracySummary } from "../scripts/build-accuracy-summary.mjs";
import { ACCURACY_SUMMARY } from "../src/data/accuracy-summary.js";

test("the Accuracy page's summary matches the reference fixtures", async () => {
  assert.equal(
    await readFile(SUMMARY_PATH, "utf8"),
    await buildAccuracySummary(),
    "Run `npm run build-accuracy-summary` after regenerating a reference fixture.",
  );
});

test("the summary counts every damage roll and Speed check", () => {
  const { damage, speed } = ACCURACY_SUMMARY;
  assert.ok(damage.scenarios >= 200);
  assert.equal(damage.groups.reduce((sum, group) => sum + group.scenarios, 0), damage.scenarios);
  assert.equal(damage.groups.reduce((sum, group) => sum + group.rolls, 0), damage.rolls);
  assert.ok(damage.rolls >= damage.scenarios * 16);
  assert.ok(speed.checks > 0 && speed.groups > 0);
});
