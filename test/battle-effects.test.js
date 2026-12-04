import test from "node:test";
import assert from "node:assert/strict";

import { activeEffects, addableEffects, effectStateForCalc, effectiveSideTypes, setEffect } from "../src/ui/battle-effects.js";

const mon = (name, types, extra = {}) => ({ pokemon: { id: name.toLowerCase(), name, types }, ability: null, item: null, ...extra });
const ids = (effects) => effects.map((effect) => effect.id);

test("the Add menu offers ability effects only to their holders", () => {
  const plain = mon("Garchomp", ["Dragon", "Ground"]);
  const flashFire = mon("Ceruledge", ["Fire", "Ghost"], { ability: { id: "flashfire", name: "Flash Fire" } });
  assert.equal(ids(addableEffects(plain)).includes("flashFireActive"), false);
  assert.equal(ids(addableEffects(flashFire)).includes("flashFireActive"), true);
  for (const id of ["charged", "glaiveRush", "electrified", "soak", "switchedIn"]) assert.ok(ids(addableEffects(plain)).includes(id), id);
});

test("type-loss moves and Smack Down appear only when they can change something", () => {
  const garchomp = mon("Garchomp", ["Dragon", "Ground"]);
  const corviknight = mon("Corviknight", ["Flying", "Steel"]);
  const ceruledge = mon("Ceruledge", ["Fire", "Ghost"]);
  assert.equal(ids(addableEffects(garchomp)).some((id) => ["burnup", "roost", "smackedDown"].includes(id)), false);
  assert.ok(ids(addableEffects(corviknight)).includes("roost"));
  assert.ok(ids(addableEffects(corviknight)).includes("smackedDown"));
  assert.ok(ids(addableEffects(ceruledge)).includes("burnup"));
  const balloon = mon("Garchomp", ["Dragon", "Ground"], { item: { id: "airballoon", name: "Air Balloon" } });
  assert.ok(ids(addableEffects(balloon)).includes("smackedDown"));
});

test("an active effect leaves the Add menu and shows in the list", () => {
  const state = setEffect(mon("Garchomp", ["Dragon", "Ground"]), "glaiveRush", true);
  assert.deepEqual(ids(activeEffects(state)), ["glaiveRush"]);
  assert.equal(ids(addableEffects(state)).includes("glaiveRush"), false);
  assert.deepEqual(ids(activeEffects(setEffect(state, "glaiveRush", false))), []);
});

test("type effects apply in order", () => {
  const corviknight = mon("Corviknight", ["Flying", "Steel"]);
  const soakedThenCursed = setEffect(setEffect(corviknight, "soak", true), "forestscurse", true);
  assert.deepEqual(effectiveSideTypes(soakedThenCursed), ["Water", "Grass"]);
  // Soak after Forest's Curse clears the added type.
  assert.deepEqual(effectiveSideTypes(setEffect(setEffect(corviknight, "forestscurse", true), "soak", true)), ["Water"]);
  // Trick-or-Treat replaces Forest's Curse's added type.
  assert.deepEqual(effectiveSideTypes(setEffect(setEffect(corviknight, "forestscurse", true), "trickortreat", true)), ["Flying", "Steel", "Ghost"]);
  assert.deepEqual(effectiveSideTypes(setEffect(corviknight, "roost", true)), ["Steel"]);
  assert.deepEqual(effectiveSideTypes(setEffect(mon("Tornadus", ["Flying"]), "roost", true)), ["Normal"]);
  assert.deepEqual(effectiveSideTypes(setEffect(mon("Arcanine", ["Fire"]), "burnup", true)), ["Typeless"]);
  assert.deepEqual(effectiveSideTypes(setEffect(corviknight, "reflecttype", true), ["Water", "Ground"]), ["Water", "Ground"]);
  assert.equal(effectiveSideTypes(corviknight), null);
});

test("an older soaked side counts as Soak", () => {
  const soaked = { ...mon("Garchomp", ["Dragon", "Ground"]), soaked: true };
  assert.deepEqual(ids(activeEffects(soaked)), ["soak"]);
  assert.deepEqual(effectiveSideTypes(soaked), ["Water"]);
  assert.equal(setEffect(soaked, "soak", false).soaked, false);
});

test("effectStateForCalc hands the engine typesOverride, grounding and plain flags", () => {
  const attacker = setEffect(setEffect(mon("Corviknight", ["Flying", "Steel"]), "smackedDown", true), "reflecttype", true);
  const defender = mon("Swampert", ["Water", "Ground"]);
  const calc = effectStateForCalc(attacker, defender);
  assert.deepEqual(calc.typesOverride, ["Water", "Ground"]);
  assert.equal(calc.grounded, true);
  assert.equal("typeEffects" in calc, false);
  assert.equal("smackedDown" in calc, false);
  const plain = effectStateForCalc(defender, attacker);
  assert.equal("typesOverride" in plain, false);
  assert.equal("grounded" in plain, false);
});

test("Commander is offered to Dondozo and adds an editable +2 to every stat", () => {
  assert.equal(ids(addableEffects(mon("Garchomp", ["Dragon", "Ground"]))).includes("commanded"), false);
  const dondozo = mon("Dondozo", ["Water"], { stages: { atk: -1, def: 0, spa: 0, spd: 0, spe: 5 } });
  assert.ok(ids(addableEffects(dondozo)).includes("commanded"));
  const commanded = setEffect(dondozo, "commanded", true);
  assert.equal(commanded.commanded, true);
  assert.deepEqual(commanded.stages, { atk: 1, def: 2, spa: 2, spd: 2, spe: 6 });
  assert.equal(effectStateForCalc(commanded, mon("Indeedee", ["Psychic"])).commanded, true);
  const removed = setEffect({ ...commanded, stages: { ...commanded.stages, atk: 0 } }, "commanded", false);
  assert.equal(removed.commanded, false);
  assert.deepEqual(removed.stages, { atk: -2, def: 0, spa: 0, spd: 0, spe: 5 });
  assert.equal("commandedStages" in removed, false);
  // At the +6 cap, removing undoes only what adding applied.
  const capped = mon("Dondozo", ["Water"], { stages: { atk: 5, def: 6, spa: 0, spd: 0, spe: 0 } });
  assert.deepEqual(setEffect(setEffect(capped, "commanded", true), "commanded", false).stages, capped.stages);
});
