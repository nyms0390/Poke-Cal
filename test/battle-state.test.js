import test from "node:test";
import assert from "node:assert/strict";

import {
  activateTeamSlot,
  applyControl,
  buildCalcInput,
  clearTeamSlot,
  createSideState,
  createTeamsState,
  incomingSetUpdatesMember,
  normalizeTypeChangeState,
  reconcileDownloadBoost,
  planIncomingTeamSlot,
  resetTeamsConditions,
  setTeamSlot,
  spreadMatchesState,
  spreadSelectionForState,
  swapTeamsState,
  updateActiveTeamSlot,
  urlWithoutConsumedParams,
} from "../src/ui/battle-state.js";
import { calculateDamage } from "../src/engine/damage.js";
import { compareMoveOrder } from "../src/engine/battle-order.js";

const pikachu = {
  id: "pikachu",
  name: "Pikachu",
  types: ["Electric"],
  baseStats: { hp: 35, atk: 55, def: 40, spa: 50, spd: 50, spe: 90 },
};

const usageDefaults = {
  nature: "Timid",
  sp: { hp: 0, atk: 0, def: 4, spa: 32, spd: 0, spe: 32 },
  ability: { id: "static", name: "Static" },
  item: { id: "lightball", name: "Light Ball" },
  moves: [
    { id: "thunderbolt", name: "Thunderbolt" },
    { id: "voltswitch", name: "Volt Switch" },
    { id: "protect", name: "Protect" },
    { id: "nastyplot", name: "Nasty Plot" },
  ],
};

test("team slots activate, clear, and edit only the active slot", () => {
  const secondPokemon = { ...pikachu, id: "squirtle", name: "Squirtle" };
  const firstState = createSideState(pikachu, usageDefaults);
  const secondState = createSideState(secondPokemon, usageDefaults);
  let teams = createTeamsState();

  assert.equal(teams.attacker.slots.length, 6);
  teams = setTeamSlot(teams, "attacker", 0, firstState);
  teams = setTeamSlot(teams, "attacker", 1, secondState);
  teams = activateTeamSlot(teams, "attacker", 1);
  assert.equal(teams.attacker.activeIndex, 1);

  const editedSecond = updateActiveTeamSlot(teams, "attacker", { ...secondState, nature: "Adamant" });
  assert.equal(editedSecond.attacker.slots[1].nature, "Adamant");
  assert.equal(editedSecond.attacker.slots[0], firstState);

  const cleared = clearTeamSlot(editedSecond, "attacker", 1);
  assert.equal(cleared.attacker.activeIndex, 0);
  assert.equal(cleared.attacker.slots[1], null);
  assert.equal(cleared.attacker.slots[0], firstState);
});

test("swapTeamsState exchanges complete attacker and defender teams", () => {
  const attacker = { slots: ["attacker"], activeIndex: 0 };
  const defender = { slots: ["defender"], activeIndex: 1 };
  const teams = { attacker, defender };

  assert.deepEqual(swapTeamsState(teams), { attacker: defender, defender: attacker });
  assert.deepEqual(teams, { attacker, defender });
});

test("createSideState builds the canonical side-state shape with neutral battle-condition defaults", () => {
  const state = createSideState(pikachu, usageDefaults);

  assert.equal(state.pokemon, pikachu);
  assert.equal(state.nature, "Timid");
  assert.deepEqual(state.sp, usageDefaults.sp);
  assert.deepEqual(state.stages, { atk: 0, def: 0, spa: 0, spd: 0, spe: 0 });
  assert.deepEqual(state.ability, usageDefaults.ability);
  assert.deepEqual(state.item, usageDefaults.item);
  assert.equal(state.status, "");
  assert.equal(state.soaked, false);
  assert.equal(state.currentHpFraction, 1);
  assert.deepEqual(state.selectedMoveIds, ["thunderbolt", "voltswitch", "protect", "nastyplot"]);
  assert.deepEqual(state.selectedHitCounts, [null, null, null, null]);
  assert.deepEqual(state.targetMovedOverrides, [null, null, null, null]);
  assert.deepEqual(state.critMoves, [false, false, false, false]);
  assert.deepEqual(state.conditionOverrides, [null, null, null, null]);
  assert.deepEqual(state.singleTargetMoves, [false, false, false, false]);
  assert.equal(state.allyPlusMinus, false);
  assert.equal(state.rivalry, "off");
  assert.equal(state.switchedIn, false);
  assert.equal(state.faintedAllyCount, 0);
  assert.equal(state.boosterEnergy, false);
  assert.equal(state.iceFaceIntact, true);
  assert.equal(state.charged, false);
  assert.equal(state.flashFireActive, false);
  assert.equal(state.speedMultiplier, 1);
  assert.equal(state.typeChangeUsed, false);
  assert.equal(state.typeChangeType, "");
  assert.equal("teraType" in state, false);
  assert.equal("tailwind" in state, false);
});

test("applyControl normalizes the one-time Libero/Protean type-change controls", () => {
  const state = createSideState(pikachu, usageDefaults);
  const activated = applyControl(state, { kind: "effect", key: "typeChangeUsed", value: true });
  const selected = applyControl(activated, { kind: "typeChangeType", value: "Fighting" });
  assert.equal(selected.typeChangeUsed, true);
  assert.equal(selected.typeChangeType, "Fighting");
  const reset = applyControl(selected, { kind: "ability", value: { id: "static", name: "Static" } });
  assert.equal(reset.typeChangeUsed, false);
  assert.equal(reset.typeChangeType, "");
  const libero = applyControl(selected, { kind: "ability", value: { id: "libero", name: "Libero" } });
  assert.equal(libero.typeChangeUsed, true);
  assert.equal(libero.typeChangeType, "Fighting");
});

test("normalizeTypeChangeState chooses a selected move type when activation has no current type", () => {
  const state = createSideState(pikachu, usageDefaults);
  const selected = applyControl(state, { kind: "effect", key: "typeChangeUsed", value: true });
  const normalized = normalizeTypeChangeState(selected, ["Electric", "Water"]);
  assert.equal(normalized.typeChangeUsed, true);
  assert.equal(normalized.typeChangeType, "Electric");
  const unusable = normalizeTypeChangeState(selected, []);
  assert.equal(unusable.typeChangeUsed, false);
  assert.equal(unusable.typeChangeType, "");
});

test("applyControl resets a current type when it is no longer represented", () => {
  const state = createSideState(pikachu, usageDefaults);
  const selected = normalizeTypeChangeState({ ...state, typeChangeUsed: true, typeChangeType: "Fighting" }, ["Electric", "Water"]);
  assert.equal(selected.typeChangeUsed, false);
  assert.equal(selected.typeChangeType, "");
});

test("createSideState normalizes fewer than four usage moves without throwing", () => {
  const state = createSideState(pikachu, { ...usageDefaults, moves: [{ id: "Thunderbolt" }] });
  assert.deepEqual(state.selectedMoveIds, ["thunderbolt", "", "", ""]);
});

test("createSideState does not mutate the sp object it was given", () => {
  const sp = { hp: 0, atk: 0, def: 4, spa: 32, spd: 0, spe: 32 };
  const state = createSideState(pikachu, { ...usageDefaults, sp });
  state.sp.spe = 0;
  assert.equal(sp.spe, 32);
});

test("applyControl clamps SP into 0-32 without mutating the input state", () => {
  const state = createSideState(pikachu, usageDefaults);
  const updated = applyControl(state, { kind: "sp", stat: "spe", value: "999" });
  assert.equal(updated.sp.spe, 32);
  assert.equal(state.sp.spe, 32, "input state left alone");
  assert.notEqual(updated, state);

  const negative = applyControl(state, { kind: "sp", stat: "hp", value: "-5" });
  assert.equal(negative.sp.hp, 0);
});

test("applyControl clamps stat stages into -6..6", () => {
  const state = createSideState(pikachu, usageDefaults);
  assert.equal(applyControl(state, { kind: "stage", stat: "atk", value: "9" }).stages.atk, 6);
  assert.equal(applyControl(state, { kind: "stage", stat: "atk", value: "-9" }).stages.atk, -6);
  assert.equal(applyControl(state, { kind: "stage", stat: "atk", value: "-2" }).stages.atk, -2);
});

test("applyControl replaces ability/item with the already-resolved entry", () => {
  const state = createSideState(pikachu, usageDefaults);
  const newAbility = { id: "lightningrod", name: "Lightning Rod" };
  const newItem = { id: "choicespecs", name: "Choice Specs" };

  assert.deepEqual(applyControl(state, { kind: "ability", value: newAbility }).ability, newAbility);
  assert.deepEqual(applyControl(state, { kind: "item", value: newItem }).item, newItem);
  assert.equal(applyControl(state, { kind: "item", value: null }).item, null);
});

test("applyControl normalizes and replaces one selected move by index", () => {
  const state = createSideState(pikachu, usageDefaults);
  const updated = applyControl(state, { kind: "move", index: 1, value: "Iron Tail" });
  assert.deepEqual(updated.selectedMoveIds, ["thunderbolt", "irontail", "protect", "nastyplot"]);
  assert.deepEqual(state.selectedMoveIds, ["thunderbolt", "voltswitch", "protect", "nastyplot"]);
});

test("applyControl stores one selected multi-hit count by move slot", () => {
  const state = createSideState(pikachu, usageDefaults);
  const updated = applyControl(state, { kind: "hitCount", index: 1, value: "5" });

  assert.deepEqual(updated.selectedHitCounts, [null, 5, null, null]);
  assert.deepEqual(state.selectedHitCounts, [null, null, null, null]);
});

test("applyControl stores and resets a target-moved override by move slot", () => {
  const state = createSideState(pikachu, usageDefaults);
  const overridden = applyControl(state, { kind: "targetMoved", index: 1, value: true });

  assert.deepEqual(overridden.targetMovedOverrides, [null, true, null, null]);
  assert.deepEqual(
    applyControl(overridden, { kind: "move", index: 1, value: "Iron Tail" }).targetMovedOverrides,
    [null, null, null, null],
  );
});

test("applyControl stores per-move crit and condition overrides and resets them on move change", () => {
  const state = createSideState(pikachu, usageDefaults);
  const crit = applyControl(state, { kind: "crit", index: 1, value: true });
  const condition = applyControl(crit, { kind: "moveCondition", index: 1, value: "yes" });

  assert.deepEqual(condition.critMoves, [false, true, false, false]);
  assert.deepEqual(condition.conditionOverrides, [null, true, null, null]);
  const replaced = applyControl(condition, { kind: "move", index: 1, value: "Iron Tail" });
  assert.deepEqual(replaced.critMoves, [false, false, false, false]);
  assert.deepEqual(replaced.conditionOverrides, [null, null, null, null]);
});

test("applyControl toggles one-target mode by move slot and resets it when the move changes", () => {
  const state = createSideState(pikachu, usageDefaults);
  const toggled = applyControl(state, { kind: "singleTarget", index: 1, value: true });
  assert.deepEqual(toggled.singleTargetMoves, [false, true, false, false]);
  assert.deepEqual(state.singleTargetMoves, [false, false, false, false]);

  const replaced = applyControl(toggled, { kind: "move", index: 1, value: "Iron Tail" });
  assert.deepEqual(replaced.singleTargetMoves, [false, false, false, false]);
});

test("applyControl applies a valid usage spread and ignores an invalid one", () => {
  const state = createSideState(pikachu, usageDefaults);
  const applied = applyControl(state, { kind: "spread", value: "Jolly:2/32/0/0/0/32" });
  assert.equal(applied.nature, "Jolly");
  assert.deepEqual(applied.sp, { hp: 2, atk: 32, def: 0, spa: 0, spd: 0, spe: 32 });

  const untouched = applyControl(state, { kind: "spread", value: "not a spread" });
  assert.equal(untouched, state);
});

test("applyControl updates nature, speed multiplier, and status", () => {
  const state = createSideState(pikachu, usageDefaults);
  assert.equal(applyControl(state, { kind: "nature", value: "Adamant" }).nature, "Adamant");
  assert.equal(applyControl(state, { kind: "speedMultiplier", value: "1.5" }).speedMultiplier, 1.5);
  assert.equal(applyControl(state, { kind: "status", value: "paralysis" }).status, "paralysis");
  assert.equal(applyControl(state, { kind: "status", value: "burn" }).status, "burn");
});

test("Soak is a battle state effect, separate from major status", () => {
  const state = createSideState(pikachu, usageDefaults);
  const soaked = applyControl(state, { kind: "effect", key: "soak", value: true });
  assert.deepEqual(soaked.typeEffects, ["soak"]);
  const major = applyControl(soaked, { kind: "status", value: "burn" });
  assert.equal(major.status, "burn");
  assert.deepEqual(major.typeEffects, ["soak"]);
  // The old Status menu value no longer soaks.
  assert.equal(applyControl(state, { kind: "status", value: "soak" }).soaked, false);
});

test("applyControl clamps current HP as a fraction of the supplied maximum", () => {
  const state = createSideState(pikachu, usageDefaults);
  assert.equal(applyControl(state, { kind: "currentHpFraction", value: 0.5, maxHp: 110 }).currentHpFraction, 0.5);
  assert.equal(applyControl(state, { kind: "currentHpFraction", value: 2, maxHp: 110 }).currentHpFraction, 1);
  assert.equal(applyControl(state, { kind: "currentHpFraction", value: 0, maxHp: 110 }).currentHpFraction, 1 / 110);
});

test("applyControl stores offensive ability assumptions", () => {
  const state = createSideState(pikachu, usageDefaults);
  assert.equal(applyControl(state, { kind: "effect", key: "allyPlusMinus", value: true }).allyPlusMinus, true);
  assert.equal(applyControl(state, { kind: "rivalry", value: "same" }).rivalry, "same");
  assert.equal(applyControl(state, { kind: "rivalry", value: "unknown" }).rivalry, "off");
  assert.equal(applyControl(state, { kind: "effect", key: "switchedIn", value: true }).switchedIn, true);
  assert.equal(applyControl(state, { kind: "faintedAllyCount", value: "9" }).faintedAllyCount, 5);
  assert.equal(applyControl(state, { kind: "effect", key: "boosterEnergy", value: true }).boosterEnergy, true);
  assert.equal(applyControl(state, { kind: "effect", key: "iceFaceBroken", value: true }).iceFaceIntact, false);
  assert.equal(applyControl(state, { kind: "effect", key: "charged", value: true }).charged, true);
});

test("applyControl keeps an ability effect only while the side has that ability", () => {
  const flashFire = { id: "flashfire", name: "Flash Fire" };
  const state = createSideState(pikachu, usageDefaults);
  const holder = applyControl(state, { kind: "ability", value: flashFire });
  const active = applyControl(holder, { kind: "effect", key: "flashFireActive", value: true });
  assert.equal(active.flashFireActive, true);
  assert.equal(applyControl(active, { kind: "ability", value: flashFire }).flashFireActive, true);
  assert.equal(applyControl(active, { kind: "ability", value: { id: "static", name: "Static" } }).flashFireActive, false);
});

test("applyControl returns the same state for an unknown kind", () => {
  const state = createSideState(pikachu, usageDefaults);
  assert.equal(applyControl(state, { kind: "unknown", value: "x" }), state);
});

test("buildCalcInput assembles both sides and a Field from raw control values", () => {
  const attacker = createSideState(pikachu, usageDefaults);
  const defender = createSideState(
    { ...pikachu, id: "squirtle", name: "Squirtle" },
    { ...usageDefaults, nature: "Bold" },
  );
  const damageState = { attacker, defender };

  const input = buildCalcInput(damageState, {
    format: "singles",
    trickRoom: true,
    attackerSide: { tailwind: true },
    defenderSide: { tailwind: false },
  });

  assert.equal(input.attacker, attacker.pokemon);
  assert.equal(input.defender, defender.pokemon);
  assert.equal(input.attackerState.pokemon, attacker.pokemon);
  assert.equal(input.defenderState.pokemon, defender.pokemon);
  assert.equal(input.attackerState.tailwind, true);
  assert.equal(input.defenderState.tailwind, false);
  assert.equal(input.field.format, "singles");
  assert.equal(input.field.trickRoom, true);
  assert.equal(input.field.attackerSide.helpingHand, false);
  assert.equal(input.reverseField.attackerSide.helpingHand, false);
});

test("buildCalcInput defaults format/trickRoom and field-side Tailwind", () => {
  const damageState = {
    attacker: createSideState(pikachu, usageDefaults),
    defender: createSideState(pikachu, usageDefaults),
  };
  const input = buildCalcInput(damageState, {});
  assert.equal(input.attackerState.tailwind, false);
  assert.equal(input.defenderState.tailwind, false);
  assert.equal(input.field.format, "doubles");
  assert.equal(input.field.trickRoom, false);
});

test("buildCalcInput passes weather/terrain/gravity through to the Field object", () => {
  const damageState = {
    attacker: createSideState(pikachu, usageDefaults),
    defender: createSideState(pikachu, usageDefaults),
  };
  const input = buildCalcInput(damageState, {
    weather: "SunnyDay",
    terrain: "Electric Terrain",
    gravity: true,
  });
  assert.equal(input.field.weather, "SunnyDay");
  assert.equal(input.field.terrain, "Electric Terrain");
  assert.equal(input.field.gravity, true);
});

// P1-02: attackerSide/defenderSide are field-card panels keyed by physical side ("Attacker's
// side"/"Defender's side"), not by calculation direction — buildCalcInput must slice them into
// the right role for each direction's Field object.
test("buildCalcInput's field boosts the attacker-as-source row from the attacker panel only", () => {
  const damageState = {
    attacker: createSideState(pikachu, usageDefaults),
    defender: createSideState(pikachu, usageDefaults),
  };
  const input = buildCalcInput(damageState, {
    attackerSide: { helpingHand: true },
    defenderSide: { reflect: false, lightScreen: false, auroraVeil: false, friendGuard: false },
  });

  assert.equal(input.field.attackerSide.helpingHand, true);
  assert.equal(input.field.defenderSide.reflect, false);
});

test("buildCalcInput's reverseField swaps which panel supplies boosts vs. screens", () => {
  const damageState = {
    attacker: createSideState(pikachu, usageDefaults),
    defender: createSideState(pikachu, usageDefaults),
  };
  const input = buildCalcInput(damageState, {
    attackerSide: { helpingHand: true, reflect: true },
    defenderSide: { reflect: false, lightScreen: false, auroraVeil: false, friendGuard: false },
  });

  // Side A's (the "Attacker's side" panel's) Helping Hand must not boost side B's move: in the
  // reverse direction (defender-as-source), the attackerSide comes from the defender panel, so
  // Helping Hand is off.
  assert.equal(input.reverseField.attackerSide.helpingHand, false);
  // Side A's Reflect becomes the incoming screen once side A is the one being hit.
  assert.equal(input.reverseField.defenderSide.reflect, true);
});

test("buildCalcInput direction handling changes calculated damage: side A's Helping Hand only boosts side A's move", () => {
  const attackerPokemon = {
    id: "attackmon",
    name: "Attackmon",
    types: ["Normal"],
    baseStats: { hp: 80, atk: 100, def: 80, spa: 80, spd: 80, spe: 50 },
  };
  const defenderPokemon = {
    id: "defendmon",
    name: "Defendmon",
    types: ["Normal"],
    baseStats: { hp: 80, atk: 100, def: 80, spa: 80, spd: 80, spe: 50 },
  };
  const move = { id: "tackle", name: "Tackle", type: "Normal", category: "Physical", basePower: 100 };
  const damageState = {
    attacker: createSideState(attackerPokemon, { ...usageDefaults, ability: null, item: null }),
    defender: createSideState(defenderPokemon, { ...usageDefaults, ability: null, item: null }),
  };
  const input = buildCalcInput(damageState, {
    attackerSide: { helpingHand: true },
    defenderSide: { reflect: false, lightScreen: false, auroraVeil: false, friendGuard: false },
  });

  const sideAAttacks = calculateDamage({
    attacker: input.attacker,
    defender: input.defender,
    move,
    attackerState: input.attackerState,
    defenderState: input.defenderState,
    field: input.field,
  });
  const sideBAttacks = calculateDamage({
    attacker: input.defender,
    defender: input.attacker,
    move,
    attackerState: input.defenderState,
    defenderState: input.attackerState,
    field: input.reverseField,
  });

  assert.equal(sideAAttacks.notes.includes("Helping Hand"), true);
  assert.equal(sideBAttacks.notes.includes("Helping Hand"), false);
  assert.equal(sideAAttacks.maxDamage > sideBAttacks.maxDamage, true);
});

function slotState(id, hp = 0) {
  return { pokemon: { id }, nature: "Hardy", sp: { hp, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 } };
}

test("plans incoming Pokémon without overwriting existing team members", () => {
  const team = {
    slots: [slotState("pikachu", 7), slotState("blastoise"), null, null, null, null],
    activeIndex: 0,
  };

  assert.deepEqual(planIncomingTeamSlot(team, "Pikachu"), { outcome: "kept", index: 0 });
  assert.deepEqual(planIncomingTeamSlot(team, "blastoise"), { outcome: "activated", index: 1 });
  assert.deepEqual(planIncomingTeamSlot(team, "garchomp"), { outcome: "placed", index: 2 });
  assert.deepEqual(planIncomingTeamSlot({ ...team, activeIndex: 3 }, "garchomp"), { outcome: "placed", index: 2 });
  assert.deepEqual(planIncomingTeamSlot(team, ""), { outcome: "ignored", index: -1 });

  const full = {
    slots: ["a", "b", "c", "d", "e", "f"].map((id) => slotState(id)),
    activeIndex: 2,
  };
  assert.deepEqual(planIncomingTeamSlot(full, "garchomp"), { outcome: "full", index: -1 });
  assert.deepEqual(planIncomingTeamSlot(full, "e"), { outcome: "activated", index: 4 });
  assert.deepEqual(planIncomingTeamSlot(createTeamsState().attacker, "garchomp"), { outcome: "placed", index: 0 });
});

test("a hand-off updates a team member unless it is only the default set", () => {
  const defaults = {
    pokemonId: "pikachu", nature: "Timid", sp: { hp: 0, atk: 0, def: 4, spa: 32, spd: 0, spe: 32 },
    abilityId: "static", itemId: "", teraType: "", moveIds: ["thunderbolt", "", "", ""],
  };
  assert.equal(incomingSetUpdatesMember({ ...defaults, sp: { ...defaults.sp, spe: 20 } }, defaults), true);
  assert.equal(incomingSetUpdatesMember({ ...defaults }, defaults), false, "fresh pick keeps the member's edits");
  assert.equal(incomingSetUpdatesMember(null, defaults), false);
});

test("derives the spread dropdown selection from the side's nature and SP", () => {
  const names = ["Jolly:1/32/1/0/0/32", "Timid:31/0/24/0/0/11", "Jolly:1/32/1/0/0/32"];
  const jolly = { nature: "Jolly", sp: { hp: 1, atk: 32, def: 1, spa: 0, spd: 0, spe: 32 } };

  assert.equal(spreadMatchesState(names[0], jolly), true);
  assert.equal(spreadSelectionForState(jolly, names), "Jolly:1/32/1/0/0/32");
  assert.equal(spreadSelectionForState({ ...jolly, nature: "Timid" }, names), "", "nature differs");
  assert.equal(spreadSelectionForState({ ...jolly, sp: { ...jolly.sp, hp: 7 } }, names), "", "SP differs");
  assert.equal(spreadSelectionForState(jolly, []), "");
  assert.equal(spreadMatchesState("not a spread", jolly), false);

  const picked = applyControl({ ...jolly, nature: "Bold" }, { kind: "spread", value: names[1] });
  assert.equal(spreadSelectionForState(picked, names), "Timid:31/0/24/0/0/11");
  const edited = applyControl(picked, { kind: "sp", stat: "spe", value: 12 });
  assert.equal(spreadSelectionForState(edited, names), "");
});

test("strips consumed battle query parameters for history.replaceState", () => {
  assert.equal(urlWithoutConsumedParams("http://127.0.0.1:4173/battle.html?left=garchomp"), "/battle.html");
  assert.equal(
    urlWithoutConsumedParams("http://127.0.0.1:4173/battle.html?left=garchomp&x=1#damage"),
    "/battle.html?x=1#damage",
  );
  assert.equal(urlWithoutConsumedParams("http://127.0.0.1:4173/battle.html?x=1"), null);
  assert.equal(urlWithoutConsumedParams("not a url"), null);
});

test("Unburden's item-used-up control doubles Speed in move order and drops the item from the calc", () => {
  const hawlucha = {
    id: "hawlucha",
    name: "Hawlucha",
    types: ["Fighting", "Flying"],
    baseStats: { hp: 78, atk: 92, def: 75, spa: 74, spd: 63, spe: 118 },
  };
  const garchomp = {
    id: "garchomp",
    name: "Garchomp",
    types: ["Dragon", "Ground"],
    baseStats: { hp: 108, atk: 130, def: 95, spa: 80, spd: 85, spe: 102 },
  };
  const unburden = { id: "unburden", name: "Unburden" };
  const sitrus = { id: "sitrusberry", name: "Sitrus Berry" };
  const defaults = { nature: "Adamant", sp: { hp: 0, atk: 32, def: 0, spa: 0, spd: 0, spe: 0 }, ability: unburden, item: sitrus, moves: [] };
  const attacker = createSideState(hawlucha, defaults);
  assert.equal(attacker.itemConsumed, false);
  const defender = createSideState(garchomp, { ...defaults, nature: "Jolly", sp: { ...defaults.sp, spe: 32 }, ability: null, item: null });
  const move = { id: "tackle", name: "Tackle", priority: 0 };
  const orderFor = (state) => {
    const input = buildCalcInput({ attacker: state, defender }, {});
    return compareMoveOrder({ attacker: input.attackerState, defender: input.defenderState, attackerMove: move, defenderMove: move });
  };

  const before = orderFor(attacker);
  assert.equal(before.firstSide, "defender");
  const consumed = applyControl(attacker, { kind: "effect", key: "itemConsumed", value: true });
  assert.equal(consumed.itemConsumed, true);
  const after = orderFor(consumed);
  assert.equal(after.attackerSpeed, before.attackerSpeed * 2);
  assert.equal(after.firstSide, "attacker");
  assert.equal(buildCalcInput({ attacker: consumed, defender }, {}).attackerState.item, null);
  assert.equal(buildCalcInput({ attacker, defender }, {}).attackerState.item, sitrus);

  const otherAbility = applyControl(consumed, { kind: "ability", value: { id: "limber", name: "Limber" } });
  assert.equal(otherAbility.itemConsumed, false, "leaving Unburden clears the flag");
  // Without Unburden a stray item-used-up flag changes nothing in the calc.
  const strayFlag = applyControl(otherAbility, { kind: "effect", key: "itemConsumed", value: true });
  assert.equal(orderFor(strayFlag).attackerSpeed, before.attackerSpeed);
  assert.equal(applyControl(consumed, { kind: "ability", value: unburden }).itemConsumed, true);
});

test("Download's +1 moves with the foe instead of stacking, and leaves with the ability", () => {
  const download = { id: "download", name: "Download" };
  const base = { ...createSideState(pikachu, usageDefaults), ability: download };
  const bulkyDef = { def: 130, spd: 90 };
  const bulkySpd = { def: 90, spd: 130 };
  const first = reconcileDownloadBoost(base, bulkyDef);
  assert.equal(first.stages.spa, 1);
  assert.equal(first.stages.atk, 0);
  assert.equal(reconcileDownloadBoost(first, bulkyDef), first, "same foe: nothing changes");
  const moved = reconcileDownloadBoost(first, bulkySpd);
  assert.equal(moved.stages.spa, 0);
  assert.equal(moved.stages.atk, 1);
  const lost = reconcileDownloadBoost({ ...moved, ability: { id: "analytic", name: "Analytic" } }, bulkySpd);
  assert.equal(lost.stages.atk, 0);
  assert.equal(lost.downloadBoost, null);
  // At the +6 cap nothing is applied, so moving it takes nothing back.
  const capped = reconcileDownloadBoost({ ...base, stages: { ...base.stages, spa: 6 } }, bulkyDef);
  assert.deepEqual(capped.downloadBoost, { stat: "spa", applied: 0 });
  assert.equal(reconcileDownloadBoost(capped, bulkySpd).stages.spa, 6);
  assert.equal(reconcileDownloadBoost(base, null), base, "no foe yet: no boost");
});

test("resetTeamsConditions clears battle conditions on every member and keeps the sets", () => {
  const entry = { id: "pikachu", types: ["Electric"], baseStats: { hp: 35, atk: 55, def: 40, spa: 50, spd: 50, spe: 90 } };
  const set = { nature: "Jolly", sp: { spe: 32 }, ability: { id: "static" }, item: { id: "focussash" }, moves: [{ id: "fakeout" }] };
  const member = {
    ...createSideState(entry, set),
    stages: { atk: 2, def: 0, spa: 0, spd: -1, spe: 1 },
    status: "par",
    currentHpFraction: 0.4,
    critMoves: [true, false, false, false],
    charged: true,
    typeEffects: ["soak"],
    speedMultiplier: 2,
  };
  const teams = { attacker: { activeIndex: 0, slots: [member, null] }, defender: { activeIndex: 0, slots: [member] } };
  const reset = resetTeamsConditions(teams);
  for (const state of [reset.attacker.slots[0], reset.defender.slots[0]]) {
    assert.deepEqual(state.stages, { atk: 0, def: 0, spa: 0, spd: 0, spe: 0 });
    assert.equal(state.status, "");
    assert.equal(state.currentHpFraction, 1);
    assert.deepEqual(state.critMoves, [false, false, false, false]);
    assert.equal(state.charged, false);
    assert.deepEqual(state.typeEffects, []);
    assert.equal(state.speedMultiplier, 1);
    assert.equal(state.nature, "Jolly");
    assert.deepEqual(state.sp, { spe: 32 });
    assert.equal(state.item.id, "focussash");
    assert.deepEqual(state.selectedMoveIds, member.selectedMoveIds);
  }
  assert.equal(reset.attacker.slots[1], null);
  assert.equal(member.status, "par");
});
