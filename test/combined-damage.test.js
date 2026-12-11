import assert from "node:assert/strict";
import test from "node:test";

import { turnDamage } from "../src/engine/combined-damage.js";
import { calculateDamage } from "../src/engine/damage.js";
import { createField } from "../src/engine/field.js";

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

// Real calculateDamage results, so the first-hit bookkeeping is checked against the engine's
// own output (the synthetic results above can't catch a wrong field from damage.js).
const garchomp = { id: "garchomp", name: "Garchomp", types: ["Dragon", "Ground"], baseStats: { hp: 108, atk: 130, def: 95, spa: 80, spd: 85, spe: 102 } };
const gengar = { id: "gengar", name: "Gengar", types: ["Ghost", "Poison"], baseStats: { hp: 60, atk: 65, def: 60, spa: 130, spd: 75, spe: 110 } };
const kingambit = { id: "kingambit", name: "Kingambit", types: ["Dark", "Steel"], baseStats: { hp: 100, atk: 135, def: 120, spa: 60, spd: 85, spe: 50 } };
const dragonite = { id: "dragonite", name: "Dragonite", types: ["Dragon", "Flying"], baseStats: { hp: 91, atk: 134, def: 95, spa: 100, spd: 100, spe: 80 } };
const earthquake = { id: "earthquake", name: "Earthquake", type: "Ground", category: "Physical", basePower: 100, target: "allAdjacent", flags: {} };
const dragonClaw = { id: "dragonclaw", name: "Dragon Claw", type: "Dragon", category: "Physical", basePower: 80, target: "normal", flags: { contact: 1 } };
const fireFang = { id: "firefang", name: "Fire Fang", type: "Fire", category: "Physical", basePower: 65, target: "normal", flags: { bite: 1, contact: 1 } };
const iceFang = { id: "icefang", name: "Ice Fang", type: "Ice", category: "Physical", basePower: 65, target: "normal", flags: { bite: 1, contact: 1 } };
const nightShade = { id: "nightshade", name: "Night Shade", type: "Ghost", category: "Special", basePower: 0, damage: "level", target: "normal", flags: {} };
const jolly = { nature: "Jolly", sp: { atk: 32, spe: 32 }, stages: {}, ability: null, item: null };
const holding = (id, name, extra = {}) => ({ nature: "Hardy", sp: { hp: 32 }, stages: {}, ability: null, item: { id, name }, ...extra });
const field = createField({ format: "doubles" });
const hit = (attacker, defender, move, defenderState, attackerState = jolly) =>
  calculateDamage({ attacker, defender, move, attackerState, defenderState, field });
const span = (list) => [Math.min(...list.map(({ damage }) => damage)), Math.max(...list.map(({ damage }) => damage))];

test("a resist berry a resisted hit didn't trigger still halves the next super-effective hit", () => {
  const occa = holding("occaberry", "Occa Berry");
  const claw = hit(garchomp, kingambit, dragonClaw, occa);
  const fang = hit(garchomp, kingambit, fireFang, occa);
  assert.deepEqual(claw.firstHitEffects, []);
  assert.deepEqual(fang.firstHitEffects, ["item"]);
  const total = turnDamage([claw, fang]);
  assert.deepEqual([total.hits[1].minDamage, total.hits[1].maxDamage], span(fang.distribution));
  assert.notDeepEqual(span(fang.distribution), span(fang.repeatDistribution));
  // Fire Fang first eats the berry, so a second Fire Fang hits at full power.
  const twice = turnDamage([fang, fang]);
  assert.deepEqual([twice.hits[1].minDamage, twice.hits[1].maxDamage], span(fang.repeatDistribution));
});

test("a Sitrus Berry still heals when one of the hits is fixed damage", () => {
  const sitrus = holding("sitrusberry", "Sitrus Berry");
  const quake = hit(garchomp, kingambit, earthquake, sitrus, { ...jolly, stages: { atk: 1 } });
  const shade = hit(gengar, kingambit, nightShade, sitrus, { nature: "Timid", sp: { spa: 32 }, stages: {}, ability: null, item: null });
  assert.equal(shade.maxDamage, 50);
  assert.ok(shade.pinchHeal > 0);
  assert.equal(shade.pinchHeal, quake.pinchHeal);
  const total = turnDamage([quake, shade]);
  // Without the berry this always KOs; with it, never.
  assert.equal(turnDamage([quake, shade], { pinchHeal: 0 }).koChance, 1);
  assert.equal(total.koChance, 0);
  assert.equal(total.healChance, 1);
});

test("Multiscale ends with the first hit, but a resist berry waits for its own type", () => {
  const yache = holding("yacheberry", "Yache Berry", { ability: { id: "multiscale", name: "Multiscale" } });
  const quake = hit(garchomp, dragonite, earthquake, yache); // Dragonite is immune: no damage
  const claw = hit(garchomp, dragonite, dragonClaw, yache);
  const fang = hit(garchomp, dragonite, iceFang, yache);
  assert.deepEqual(fang.firstHitEffects, ["fullHp", "item"]);
  assert.ok(fang.firstHitDistributions.item);
  // Dragon Claw breaks Multiscale (not the berry), so Ice Fang gets only the berry.
  const afterClaw = turnDamage([claw, fang]);
  assert.deepEqual([afterClaw.hits[1].minDamage, afterClaw.hits[1].maxDamage], span(fang.firstHitDistributions.item));
  // An immune hit spends nothing.
  const afterQuake = turnDamage([quake, fang]);
  assert.deepEqual([afterQuake.hits[1].minDamage, afterQuake.hits[1].maxDamage], span(fang.distribution));
});
