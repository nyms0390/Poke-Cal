import assert from "node:assert/strict";
import test from "node:test";

import { turnDamage } from "../src/engine/combined-damage.js";

const combinedDamage = (...results) => turnDamage(results);

function result(damages, { hp = 100, current = hp, repeat = null, pinchHeal = 0 } = {}) {
  const chance = 1 / damages.length;
  return {
    supported: true,
    rolls: damages,
    distribution: damages.map((damage) => ({ damage, chance })),
    repeatDistribution: (repeat ?? damages).map((damage) => ({ damage, chance: 1 / (repeat ?? damages).length })),
    defenderHp: hp,
    defenderCurrentHp: current,
    pinchHeal,
  };
}

test("two hits add up to a range and a one-turn KO chance", () => {
  const total = combinedDamage(result([40, 50]), result([50, 60]));
  assert.equal(total.minDamage, 90);
  assert.equal(total.maxDamage, 110);
  assert.equal(total.minPercent, 90);
  assert.equal(total.maxPercent, 110);
  // KO when the sum reaches 100: (40,60) (50,50) (50,60) of four equally likely pairs.
  assert.equal(total.koChance, 0.75);
});

test("the second hit uses the repeat distribution, so a first-hit effect is spent", () => {
  // Multiscale-style: the first hit is halved, a later hit is not.
  const first = result([30], { repeat: [60] });
  const second = result([35], { repeat: [70] });
  assert.equal(combinedDamage(first, second).maxDamage, 100);
  assert.equal(combinedDamage(first, second).koChance, 1);
  assert.equal(combinedDamage(second, first).maxDamage, 95);
  assert.equal(combinedDamage(second, first).koChance, 0);
});

test("current HP counts, and a guaranteed KO is exactly 1", () => {
  assert.equal(combinedDamage(result([20], { current: 30 }), result([10], { current: 30 })).koChance, 1);
  assert.equal(combinedDamage(result([20], { current: 31 }), result([10], { current: 31 })).koChance, 0);
});

test("a Sitrus Berry heals between the hits once the first leaves half HP or less", () => {
  const first = result([60], { pinchHeal: 25 });
  const second = result([50], { pinchHeal: 25 });
  const total = combinedDamage(first, second);
  assert.equal(total.koChance, 0);
  assert.equal(total.healChance, 1);
  assert.equal(total.healPercent, 25);
  // 110 raw damage, 25 healed: 85 HP lost by the end of the turn.
  assert.equal(total.maxPercent, 110);
  assert.equal(total.netMaxPercent, 85);
  // Unnerve on either attacker (pinchHeal 0 on its result) blocks the berry.
  assert.equal(combinedDamage(first, result([50])).koChance, 1);
  // A first hit that leaves more than half HP doesn't trigger it.
  assert.equal(combinedDamage(result([40], { pinchHeal: 25 }), result([60], { pinchHeal: 25 })).koChance, 1);
});

test("unsupported results give null", () => {
  assert.equal(combinedDamage({ supported: false }, result([10])), null);
  assert.equal(combinedDamage(result([10]), null), null);
  assert.equal(turnDamage([]), null);
});

test("one hit gives its own range and KO chance, with Sitrus after it", () => {
  const single = turnDamage([result([90, 100])]);
  assert.equal(single.koChance, 0.5);
  assert.deepEqual(single.hits, [{ minDamage: 90, maxDamage: 100, minPercent: 90, maxPercent: 100 }]);
  // A hit that leaves half HP or less eats the berry even with no hit after it.
  const healed = turnDamage([result([60], { pinchHeal: 25 })]);
  assert.equal(healed.healChance, 1);
  assert.equal(healed.netMaxPercent, 35);
  assert.equal(turnDamage([result([40], { pinchHeal: 25 })]).healChance, 0);
});

test("the berry heals once across three hits", () => {
  const hit = (damage) => result([damage], { pinchHeal: 25 });
  // 100 → 45 (heal to 70) → 40 (no second heal) → KO.
  assert.equal(turnDamage([hit(55), hit(30), hit(40)]).koChance, 1);
  assert.equal(turnDamage([hit(55), hit(30), hit(39)]).koChance, 0);
});
