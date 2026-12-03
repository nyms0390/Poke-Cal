import test from "node:test";
import assert from "node:assert/strict";

import {
  calculateDamage,
  formatDamageResult,
  survivalChance,
  unsupportedMoveReason,
} from "../src/engine/damage.js";
import { createField, normalizeField, normalizeTerrain, normalizeWeather } from "../src/engine/field.js";
import { finalSpeed } from "../src/engine/speed.js";
import { effectivePriority } from "../src/engine/battle-order.js";
import { impliedField, impliedStageDefaults } from "../src/engine/modifiers.js";

const pikachu = {
  id: "pikachu",
  name: "Pikachu",
  types: ["Electric"],
  baseStats: { hp: 35, atk: 55, def: 40, spa: 50, spd: 50, spe: 90 },
};

const squirtle = {
  id: "squirtle",
  name: "Squirtle",
  types: ["Water"],
  baseStats: { hp: 44, atk: 48, def: 65, spa: 50, spd: 64, spe: 43 },
};

const neutralState = {
  nature: "Hardy",
  sp: { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 },
  stages: { atk: 0, def: 0, spa: 0, spd: 0 },
  ability: null,
  item: null,
};

test("calculates STAB, type effectiveness, immunity, burn, crit, and roll ranges", () => {
  const thunderbolt = { id: "thunderbolt", name: "Thunderbolt", type: "Electric", category: "Special", basePower: 90 };
  const result = calculateDamage({
    attacker: pikachu,
    defender: squirtle,
    move: thunderbolt,
    attackerState: neutralState,
    defenderState: neutralState,
  });

  assert.equal(result.supported, true);
  assert.equal(result.typeMultiplier, 2);
  assert.deepEqual([result.minDamage, result.maxDamage], [86, 104]);
  assert.deepEqual([result.minPercent, result.maxPercent], [72.2, 87.3]);
  assert.equal(result.rolls.length, 16);

  const immune = calculateDamage({
    attacker: pikachu,
    defender: { ...squirtle, types: ["Ground"] },
    move: thunderbolt,
    attackerState: neutralState,
    defenderState: neutralState,
  });
  assert.deepEqual([immune.minDamage, immune.maxDamage, immune.minPercent], [0, 0, 0]);

  const physical = { id: "quickattack", name: "Quick Attack", type: "Normal", category: "Physical", basePower: 40 };
  const normal = calculateDamage({
    attacker: pikachu,
    defender: squirtle,
    move: physical,
    attackerState: neutralState,
    defenderState: neutralState,
  });
  const burned = calculateDamage({
    attacker: pikachu,
    defender: squirtle,
    move: physical,
    attackerState: { ...neutralState, status: "burn" },
    defenderState: neutralState,
  });
  const critical = calculateDamage({
    attacker: pikachu,
    defender: squirtle,
    move: physical,
    attackerState: neutralState,
    defenderState: neutralState,
    critical: true,
  });
  assert.equal(burned.maxDamage < normal.maxDamage, true);
  assert.equal(critical.maxDamage > normal.maxDamage, true);
});

test("Soaked uses pure Water typing for defender effectiveness and attacker STAB", () => {
  const waterMove = { id: "waterpulse", name: "Water Pulse", type: "Water", category: "Special", basePower: 60 };
  const fireGroundDefender = { ...squirtle, types: ["Fire", "Ground"] };
  const electricMove = { id: "thunderbolt", name: "Thunderbolt", type: "Electric", category: "Special", basePower: 90 };
  const soakedDefender = calculateDamage({
    attacker: pikachu,
    defender: fireGroundDefender,
    move: electricMove,
    attackerState: neutralState,
    defenderState: { ...neutralState, soaked: true },
  });
  assert.equal(soakedDefender.typeMultiplier, 2);

  const fireAttacker = { ...pikachu, types: ["Fire"] };
  const soakedAttacker = calculateDamage({
    attacker: fireAttacker,
    defender: squirtle,
    move: waterMove,
    attackerState: { ...neutralState, soaked: true },
    defenderState: neutralState,
  });
  const explicitWaterAttacker = calculateDamage({
    attacker: { ...fireAttacker, types: ["Water"] },
    defender: squirtle,
    move: waterMove,
    attackerState: neutralState,
    defenderState: neutralState,
  });
  assert.deepEqual([soakedAttacker.minDamage, soakedAttacker.maxDamage], [explicitWaterAttacker.minDamage, explicitWaterAttacker.maxDamage]);
});

test("Soaked does not count as a major status and Tera typing stays authoritative", () => {
  const hex = { id: "hex", name: "Hex", type: "Ghost", category: "Special", basePower: 65 };
  const healthy = calculateDamage({
    attacker: pikachu,
    defender: squirtle,
    move: hex,
    attackerState: neutralState,
    defenderState: neutralState,
  });
  const soaked = calculateDamage({
    attacker: pikachu,
    defender: squirtle,
    move: hex,
    attackerState: neutralState,
    defenderState: { ...neutralState, soaked: true },
  });
  assert.deepEqual([soaked.minDamage, soaked.maxDamage], [healthy.minDamage, healthy.maxDamage]);

  const teraGround = calculateDamage({
    attacker: pikachu,
    defender: fireGroundDefenderForSoakTest(),
    move: { id: "thunderbolt", name: "Thunderbolt", type: "Electric", category: "Special", basePower: 90 },
    attackerState: neutralState,
    defenderState: { ...neutralState, soaked: true, teraType: "Ground" },
  });
  assert.equal(teraGround.typeMultiplier, 0);
});

test("Soaked effective typing feeds type-aware ability immunity and Sandstorm Rock SpD", () => {
  const groundMove = { id: "earthquake", name: "Earthquake", type: "Ground", category: "Physical", basePower: 100 };
  const levitatingFlying = {
    ...squirtle,
    types: ["Flying", "Fire"],
  };
  const levitateSoaked = calculateDamage({
    attacker: pikachu,
    defender: levitatingFlying,
    move: groundMove,
    attackerState: neutralState,
    defenderState: { ...neutralState, soaked: true, ability: { id: "levitate", name: "Levitate" } },
  });
  assert.equal(levitateSoaked.typeMultiplier, 0);
  assert.ok(levitateSoaked.notes.includes("Immune (ability)"));

  const iceMove = { id: "icebeam", name: "Ice Beam", type: "Ice", category: "Special", basePower: 90 };
  const rockWater = { ...squirtle, types: ["Rock", "Water"] };
  const soakedRock = calculateDamage({
    attacker: pikachu,
    defender: rockWater,
    move: iceMove,
    attackerState: neutralState,
    defenderState: { ...neutralState, soaked: true },
    field: createField({ weather: "Sandstorm" }),
  });
  const pureWater = calculateDamage({
    attacker: pikachu,
    defender: { ...rockWater, types: ["Water"] },
    move: iceMove,
    attackerState: neutralState,
    defenderState: neutralState,
    field: createField({ weather: "Sandstorm" }),
  });
  assert.deepEqual([soakedRock.minDamage, soakedRock.maxDamage], [pureWater.minDamage, pureWater.maxDamage]);
});

test("Libero and Protean auto-activate on each independent damage calculation", () => {
  const fightingMove = { id: "brickbreak", name: "Brick Break", type: "Fighting", category: "Physical", basePower: 75 };
  const normalAttacker = { ...pikachu, types: ["Normal"] };
  const defender = { ...squirtle, types: ["Normal"] };
  const baseline = calculateDamage({ attacker: normalAttacker, defender, move: fightingMove, attackerState: neutralState, defenderState: neutralState });
  for (const ability of ["libero", "protean"]) {
    const result = calculateDamage({
      attacker: normalAttacker,
      defender,
      move: fightingMove,
      attackerState: { ...neutralState, ability: { id: ability, name: ability === "libero" ? "Libero" : "Protean" } },
      defenderState: neutralState,
    });
    assert.ok(result.maxDamage > baseline.maxDamage, `${ability} should grant Fighting STAB`);
    assert.ok(result.notes.includes(`${ability === "libero" ? "Libero" : "Protean"} changed type to Fighting`));
  }
});

test("Libero does not report a no-op for an already single-typed attacker, and dual types still become pure", () => {
  const fightingMove = { id: "brickbreak", name: "Brick Break", type: "Fighting", category: "Physical", basePower: 75 };
  const exact = calculateDamage({
    attacker: { ...pikachu, types: ["Fighting"] },
    defender: { ...squirtle, types: ["Normal"] },
    move: fightingMove,
    attackerState: { ...neutralState, ability: { id: "libero", name: "Libero" } },
    defenderState: neutralState,
  });
  const dual = calculateDamage({
    attacker: { ...pikachu, types: ["Normal", "Fire"] },
    defender: { ...squirtle, types: ["Normal"] },
    move: fightingMove,
    attackerState: { ...neutralState, ability: { id: "libero", name: "Libero" } },
    defenderState: neutralState,
  });
  assert.ok(!exact.notes.includes("Libero changed type to Fighting"));
  assert.ok(dual.notes.includes("Libero changed type to Fighting"));
});

test("Neutralizing Gas blocks a new Libero/Protean activation but not an established type", () => {
  const fightingMove = { id: "brickbreak", name: "Brick Break", type: "Fighting", category: "Physical", basePower: 75 };
  const attacker = { ...pikachu, types: ["Normal"] };
  const defender = { ...squirtle, types: ["Normal"] };
  const gas = { ...neutralState, ability: { id: "neutralizinggas", name: "Neutralizing Gas" } };
  const blocked = calculateDamage({
    attacker,
    defender,
    move: fightingMove,
    attackerState: { ...neutralState, ability: { id: "protean", name: "Protean" } },
    defenderState: gas,
  });
  const established = calculateDamage({
    attacker,
    defender,
    move: fightingMove,
    attackerState: { ...neutralState, ability: { id: "protean", name: "Protean" }, typeChangeUsed: true, typeChangeType: "Fighting" },
    defenderState: gas,
  });
  assert.ok(!blocked.notes.includes("Protean changed type to Fighting"));
  assert.ok(established.maxDamage > blocked.maxDamage);
});

test("Libero resolves converted move types before changing to the final type", () => {
  const weatherBall = { id: "weatherball", name: "Weather Ball", type: "Normal", category: "Special", basePower: 50 };
  const attacker = { ...pikachu, types: ["Normal"] };
  const defender = { ...squirtle, types: ["Fire"] };
  const result = calculateDamage({
    attacker,
    defender,
    move: weatherBall,
    attackerState: { ...neutralState, ability: { id: "libero", name: "Libero" } },
    defenderState: neutralState,
    field: createField({ weather: "RainDance" }),
  });
  assert.equal(result.typeMultiplier, 2);
  assert.ok(result.notes.includes("Libero changed type to Water"));
});

test("Established type uses pure typing on offense and defense, and survives suppression", () => {
  const fightingMove = { id: "brickbreak", name: "Brick Break", type: "Fighting", category: "Physical", basePower: 75 };
  const currentType = { typeChangeUsed: true, typeChangeType: "Fighting", ability: { id: "libero", name: "Libero" } };
  const fireMove = { id: "flamethrower", name: "Flamethrower", type: "Fire", category: "Special", basePower: 90 };
  const attacker = { ...pikachu, types: ["Normal"] };
  const defender = { ...squirtle, types: ["Normal"] };
  const outgoing = calculateDamage({ attacker, defender, move: fightingMove, attackerState: { ...neutralState, ...currentType }, defenderState: neutralState });
  const incoming = calculateDamage({
    attacker: { ...pikachu, types: ["Fire"] },
    defender,
    move: fireMove,
    attackerState: { ...neutralState, ability: null },
    defenderState: { ...neutralState, ...currentType },
  });
  const psychicMove = { id: "psychic", name: "Psychic", type: "Psychic", category: "Special", basePower: 90 };
  const establishedDefense = calculateDamage({
    attacker: { ...pikachu, types: ["Psychic"] },
    defender,
    move: psychicMove,
    attackerState: neutralState,
    defenderState: { ...neutralState, ...currentType },
  });
  const suppressed = calculateDamage({
    attacker,
    defender,
    move: fightingMove,
    attackerState: { ...neutralState, ...currentType },
    defenderState: { ...neutralState, ability: { id: "neutralizinggas", name: "Neutralizing Gas" } },
  });
  assert.ok(outgoing.notes.every((note) => !note.includes("changed type")));
  assert.ok(outgoing.maxDamage > calculateDamage({ attacker, defender, move: fightingMove, attackerState: neutralState, defenderState: neutralState }).maxDamage);
  assert.equal(incoming.typeMultiplier, 1);
  assert.equal(establishedDefense.typeMultiplier, 2);
  assert.equal(suppressed.maxDamage, outgoing.maxDamage);
});

test("Tera and Soaked remain authoritative over Libero/Protean typing", () => {
  const waterMove = { id: "waterpulse", name: "Water Pulse", type: "Water", category: "Special", basePower: 60 };
  const attacker = { ...pikachu, types: ["Fire"] };
  const defender = { ...squirtle, types: ["Fire", "Ground"] };
  const tera = calculateDamage({
    attacker,
    defender,
    move: waterMove,
    attackerState: { ...neutralState, ability: { id: "protean", name: "Protean" }, teraType: "Fire" },
    defenderState: neutralState,
  });
  const soaked = calculateDamage({
    attacker,
    defender,
    move: waterMove,
    attackerState: { ...neutralState, ability: { id: "protean", name: "Protean" }, soaked: true, typeChangeUsed: true, typeChangeType: "Fighting" },
    defenderState: neutralState,
  });
  assert.ok(!tera.notes.includes("Protean changed type to Water"));
  assert.ok(soaked.maxDamage > calculateDamage({ attacker: { ...attacker, types: ["Fire"] }, defender, move: waterMove, attackerState: neutralState, defenderState: neutralState }).maxDamage);
});

function fireGroundDefenderForSoakTest() {
  return { ...squirtle, types: ["Fire", "Ground"] };
}

test("doubles target-status move power only for the required status", () => {
  const attacker = {
    id: "statususer",
    name: "Statususer",
    types: ["Normal"],
    baseStats: { hp: 80, atk: 100, def: 80, spa: 100, spd: 80, spe: 50 },
  };
  const defender = {
    id: "statustarget",
    name: "Statustarget",
    types: ["Normal"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 80, spd: 80, spe: 50 },
  };
  const cases = [
    ["Hex", "hex", "Ghost", "Special", 65, "paralysis", "freeze"],
    ["Venoshock", "venoshock", "Poison", "Special", 65, "poison", "burn"],
    ["Barb Barrage", "barbbarrage", "Poison", "Physical", 60, "toxic", "burn"],
    ["Infernal Parade", "infernalparade", "Ghost", "Special", 60, "sleep", "freeze"],
    ["Smelling Salts", "smellingsalts", "Normal", "Physical", 70, "paralysis", "sleep"],
    ["Wake-Up Slap", "wakeupslap", "Fighting", "Physical", 70, "sleep", "paralysis"],
  ];

  for (const [name, id, type, category, basePower, matchingStatus, otherStatus] of cases) {
    const move = { id, name, type, category, basePower };
    const baseline = calculateDamage({
      attacker,
      defender,
      move,
      attackerState: neutralState,
      defenderState: neutralState,
    });
    const doubledPower = calculateDamage({
      attacker,
      defender,
      move: { ...move, id: `${id}double`, name: `${name} doubled`, basePower: basePower * 2 },
      attackerState: neutralState,
      defenderState: neutralState,
    });
    const matching = calculateDamage({
      attacker,
      defender,
      move,
      attackerState: neutralState,
      defenderState: { ...neutralState, status: matchingStatus },
    });
    const other = calculateDamage({
      attacker,
      defender,
      move,
      attackerState: neutralState,
      defenderState: { ...neutralState, status: otherStatus },
    });

    assert.deepEqual([matching.minDamage, matching.maxDamage], [doubledPower.minDamage, doubledPower.maxDamage], name);
    assert.deepEqual([other.minDamage, other.maxDamage], [baseline.minDamage, baseline.maxDamage], `${name} non-match`);
  }
});

test("condition overrides take precedence over derived move state", () => {
  const attacker = {
    id: "overrideuser",
    name: "Overrideuser",
    types: ["Normal"],
    baseStats: { hp: 80, atk: 100, def: 80, spa: 100, spd: 80, spe: 50 },
  };
  const defender = {
    id: "overridetarget",
    name: "Overridetarget",
    types: ["Fairy"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 80, spd: 80, spe: 50 },
  };
  const hex = { id: "hex", name: "Hex", type: "Ghost", category: "Special", basePower: 65 };
  const healthy = calculateDamage({ attacker, defender, move: hex, attackerState: neutralState, defenderState: neutralState });
  const forced = calculateDamage({
    attacker,
    defender,
    move: hex,
    attackerState: neutralState,
    defenderState: neutralState,
    moveOptions: { conditionOverride: true },
  });
  assert.equal(forced.maxDamage > healthy.maxDamage, true);
});

test("boosts Knock Off when the target is holding an item", () => {
  const knockOff = { id: "knockoff", name: "Knock Off", type: "Dark", category: "Physical", basePower: 65 };
  const boostedReference = { ...knockOff, id: "boostedknockoff", basePower: 97 };
  const itemless = calculateDamage({
    attacker: pikachu,
    defender: squirtle,
    move: knockOff,
    attackerState: neutralState,
    defenderState: neutralState,
  });
  const holdingItem = calculateDamage({
    attacker: pikachu,
    defender: squirtle,
    move: knockOff,
    attackerState: neutralState,
    defenderState: { ...neutralState, item: { id: "leftovers", name: "Leftovers" } },
  });
  const expected = calculateDamage({
    attacker: pikachu,
    defender: squirtle,
    move: boostedReference,
    attackerState: neutralState,
    defenderState: neutralState,
  });

  assert.equal(holdingItem.maxDamage > itemless.maxDamage, true);
  assert.deepEqual([holdingItem.minDamage, holdingItem.maxDamage], [expected.minDamage, expected.maxDamage]);
});

test("does not boost Knock Off against a target's matching Mega Stone", () => {
  const knockOff = { id: "knockoff", name: "Knock Off", type: "Dark", category: "Physical", basePower: 65 };
  const raichu = {
    id: "raichu",
    name: "Raichu",
    baseSpecies: "Raichu",
    types: ["Electric"],
    baseStats: { hp: 60, atk: 90, def: 55, spa: 90, spd: 80, spe: 110 },
  };
  const itemless = calculateDamage({
    attacker: pikachu,
    defender: raichu,
    move: knockOff,
    attackerState: neutralState,
    defenderState: neutralState,
  });
  const matchingMegaStone = calculateDamage({
    attacker: pikachu,
    defender: raichu,
    move: knockOff,
    attackerState: neutralState,
    defenderState: {
      ...neutralState,
      item: {
        id: "raichunitey",
        name: "Raichunite Y",
        megaStone: { Raichu: "Raichu-Mega-Y" },
        itemUser: ["Raichu"],
      },
    },
  });

  assert.deepEqual(
    [matchingMegaStone.minDamage, matchingMegaStone.maxDamage],
    [itemless.minDamage, itemless.maxDamage],
  );
});

test("Facade doubles for user status and ignores the physical burn penalty", () => {
  const attacker = {
    id: "facadeuser",
    name: "Facadeuser",
    types: ["Normal"],
    baseStats: { hp: 80, atk: 120, def: 80, spa: 80, spd: 80, spe: 50 },
  };
  const defender = {
    id: "facadetarget",
    name: "Facadetarget",
    types: ["Normal"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 80, spd: 80, spe: 50 },
  };
  const facade = { id: "facade", name: "Facade", type: "Normal", category: "Physical", basePower: 70 };
  const doubledFacade = { ...facade, id: "facadedouble", name: "Facade doubled", basePower: 140 };
  const burned = calculateDamage({
    attacker,
    defender,
    move: facade,
    attackerState: { ...neutralState, status: "burn" },
    defenderState: neutralState,
  });
  const expected = calculateDamage({
    attacker,
    defender,
    move: doubledFacade,
    attackerState: neutralState,
    defenderState: neutralState,
  });
  const healthy = calculateDamage({ attacker, defender, move: facade, attackerState: neutralState, defenderState: neutralState });

  assert.deepEqual([burned.minDamage, burned.maxDamage], [expected.minDamage, expected.maxDamage], "burned Facade golden");
  for (const status of ["poison", "toxic", "paralysis"]) {
    const statusResult = calculateDamage({
      attacker,
      defender,
      move: facade,
      attackerState: { ...neutralState, status },
      defenderState: neutralState,
    });
    assert.deepEqual([statusResult.minDamage, statusResult.maxDamage], [expected.minDamage, expected.maxDamage], status);
  }
  assert.deepEqual([healthy.minDamage, healthy.maxDamage], [57, 67]);
});

test("calculates Gyro Ball from the user's and target's final Speed", () => {
  const slowPokemon = {
    id: "slowuser",
    name: "Slowuser",
    types: ["Steel"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 80, spd: 80, spe: 20 },
  };
  const fastPokemon = {
    id: "fasttarget",
    name: "Fasttarget",
    types: ["Normal"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 80, spd: 80, spe: 100 },
  };
  const attackerState = { ...neutralState, pokemon: slowPokemon };
  const defenderState = { ...neutralState, pokemon: fastPokemon };
  const gyroBall = { id: "gyroball", name: "Gyro Ball", type: "Steel", category: "Physical", basePower: 0 };
  const expectedPower = Math.min(150, Math.floor((25 * 120) / 40) + 1);
  const actual = calculateDamage({
    attacker: slowPokemon,
    defender: fastPokemon,
    move: gyroBall,
    attackerState,
    defenderState,
  });
  const expected = calculateDamage({
    attacker: slowPokemon,
    defender: fastPokemon,
    move: { ...gyroBall, id: "gyroballreference", name: "Gyro Ball reference", basePower: expectedPower },
    attackerState,
    defenderState,
  });

  assert.deepEqual([actual.minDamage, actual.maxDamage], [expected.minDamage, expected.maxDamage]);
  assert.equal(actual.notes.includes(`Gyro Ball power ${expectedPower}`), true);
});

test("uses all Electro Ball speed-ratio thresholds", () => {
  const target = {
    id: "electroballtarget",
    name: "Electroballtarget",
    types: ["Normal"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 80, spd: 80, spe: 20 },
  };
  const targetState = { ...neutralState, pokemon: target };
  const electroBall = { id: "electroball", name: "Electro Ball", type: "Electric", category: "Special", basePower: 0 };
  const cases = [[180, 150], [100, 120], [60, 80], [40, 60], [20, 60], [15, 40]];

  for (const [userBaseSpeed, expectedPower] of cases) {
    const user = {
      id: `electroballuser${userBaseSpeed}`,
      name: `Electroballuser${userBaseSpeed}`,
      types: ["Electric"],
      baseStats: { hp: 80, atk: 80, def: 80, spa: 80, spd: 80, spe: userBaseSpeed },
    };
    const attackerState = { ...neutralState, pokemon: user };
    const actual = calculateDamage({ attacker: user, defender: target, move: electroBall, attackerState, defenderState: targetState });
    const expected = calculateDamage({
      attacker: user,
      defender: target,
      move: { ...electroBall, id: `electroballreference${userBaseSpeed}`, basePower: expectedPower },
      attackerState,
      defenderState: targetState,
    });

    assert.deepEqual([actual.minDamage, actual.maxDamage], [expected.minDamage, expected.maxDamage], `${userBaseSpeed} Speed`);
  }
});

test("doubles Bolt Beak and Fishious Rend before the target, and Payback after it", () => {
  const fast = {
    id: "orderfast",
    name: "Orderfast",
    types: ["Electric", "Water", "Dark"],
    baseStats: { hp: 80, atk: 120, def: 80, spa: 80, spd: 80, spe: 120 },
  };
  const slow = {
    id: "orderslow",
    name: "Orderslow",
    types: ["Normal"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 80, spd: 80, spe: 20 },
  };
  const fastState = { ...neutralState, pokemon: fast };
  const slowState = { ...neutralState, pokemon: slow };
  const opponentMove = { id: "orderopponent", name: "Order Opponent", type: "Normal", category: "Physical", basePower: 40 };
  const cases = [
    ["Bolt Beak", "boltbeak", "Electric", fast, fastState, slow, slowState, 170, "Assumes target has not moved"],
    ["Bolt Beak", "boltbeak", "Electric", slow, slowState, fast, fastState, 85, "Assumes target already moved"],
    ["Fishious Rend", "fishiousrend", "Water", fast, fastState, slow, slowState, 170, "Assumes target has not moved"],
    ["Payback", "payback", "Dark", slow, slowState, fast, fastState, 100, "Assumes target already moved"],
  ];

  for (const [name, id, type, user, userState, target, targetState, expectedPower, note] of cases) {
    const move = { id, name, type, category: "Physical", basePower: id === "payback" ? 50 : 85 };
    const actual = calculateDamage({
      attacker: user,
      defender: target,
      move,
      attackerState: userState,
      defenderState: targetState,
      moveOptions: { opponentMove },
    });
    const expected = calculateDamage({
      attacker: user,
      defender: target,
      move: { ...move, id: `${id}reference`, basePower: expectedPower },
      attackerState: userState,
      defenderState: targetState,
    });

    assert.deepEqual([actual.minDamage, actual.maxDamage], [expected.minDamage, expected.maxDamage], name);
    assert.equal(actual.notes.includes(note), true, `${name} assumption`);
  }
});

test("defaults history-assumed moves to normal power and doubles with the override", () => {
  const attacker = {
    id: "historyuser",
    name: "Historyuser",
    types: ["Ice", "Dark", "Fighting"],
    baseStats: { hp: 80, atk: 120, def: 80, spa: 80, spd: 80, spe: 50 },
  };
  const defender = {
    id: "historytarget",
    name: "Historytarget",
    types: ["Normal"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 80, spd: 80, spe: 50 },
  };
  const attackerState = { ...neutralState, pokemon: attacker };
  const defenderState = { ...neutralState, pokemon: defender };
  const cases = [
    ["Avalanche", "avalanche", "Ice", 60],
    ["Assurance", "assurance", "Dark", 60],
    ["Revenge", "revenge", "Fighting", 60],
  ];

  for (const [name, id, type, basePower] of cases) {
    const move = { id, name, type, category: "Physical", basePower };
    const normal = calculateDamage({ attacker, defender, move, attackerState, defenderState });
    const doubled = calculateDamage({
      attacker,
      defender,
      move,
      attackerState,
      defenderState,
      moveOptions: { conditionOverride: true },
    });
    const baselineReference = calculateDamage({
      attacker,
      defender,
      move: { ...move, id: `${id}reference`, basePower: basePower * 2 },
      attackerState,
      defenderState,
    });

    assert.equal(normal.notes.includes("Assumes target has not moved"), false, name);
    const baseReference = calculateDamage({
      attacker,
      defender,
      move: { ...move, id: `${id}basereference` },
      attackerState,
      defenderState,
    });
    assert.deepEqual([normal.minDamage, normal.maxDamage], [baseReference.minDamage, baseReference.maxDamage], `${name} default`);
    assert.deepEqual([doubled.minDamage, doubled.maxDamage], [baselineReference.minDamage, baselineReference.maxDamage], `${name} override`);
  }
});

test("truncates damage percentages like Pikalytics Champions calculator", () => {
  const incineroar = {
    id: "incineroar",
    name: "Incineroar",
    types: ["Fire", "Dark"],
    baseStats: { hp: 95, atk: 115, def: 90, spa: 80, spd: 90, spe: 60 },
  };
  const spread = {
    nature: "Careful",
    sp: { hp: 32, atk: 0, def: 14, spa: 0, spd: 20, spe: 0 },
    stages: { atk: 0, def: 0, spa: 0, spd: 0 },
    ability: null,
    item: null,
  };
  const result = calculateDamage({
    attacker: incineroar,
    defender: incineroar,
    move: { id: "flareblitz", name: "Flare Blitz", type: "Fire", category: "Physical", basePower: 120 },
    attackerState: { ...spread, stages: { ...spread.stages, atk: -1 } },
    defenderState: spread,
  });

  assert.deepEqual([result.minDamage, result.maxDamage], [25, 30]);
  assert.deepEqual([result.minPercent, result.maxPercent], [12.3, 14.8]);
});

test("defaults to doubles spread-move damage", () => {
  const spreadThunderbolt = {
    id: "spreadthunderbolt",
    name: "Spread Thunderbolt",
    type: "Electric",
    category: "Special",
    basePower: 90,
    target: "allAdjacentFoes",
  };
  const doubles = calculateDamage({
    attacker: pikachu,
    defender: squirtle,
    move: spreadThunderbolt,
    attackerState: neutralState,
    defenderState: neutralState,
  });
  const singles = calculateDamage({
    attacker: pikachu,
    defender: squirtle,
    move: spreadThunderbolt,
    attackerState: neutralState,
    defenderState: neutralState,
    field: createField({ format: "singles" }),
  });

  // The ×0.75 spread modifier applies to base damage before the random roll (Showdown order).
  assert.deepEqual([doubles.minDamage, doubles.maxDamage], [66, 78]);
  assert.deepEqual([singles.minDamage, singles.maxDamage], [86, 104]);
  assert.equal(doubles.notes.includes("Doubles spread move"), true);
});

test("allows a doubles spread move to target one Pokémon", () => {
  const heatWave = {
    id: "heatwave",
    name: "Heat Wave",
    type: "Fire",
    category: "Special",
    basePower: 95,
    target: "allAdjacentFoes",
  };
  const doubles = calculateDamage({
    attacker: pikachu,
    defender: squirtle,
    move: heatWave,
    attackerState: neutralState,
    defenderState: neutralState,
  });
  const oneTarget = calculateDamage({
    attacker: pikachu,
    defender: squirtle,
    move: heatWave,
    attackerState: neutralState,
    defenderState: neutralState,
    moveOptions: { singleTarget: true },
  });
  const singles = calculateDamage({
    attacker: pikachu,
    defender: squirtle,
    move: heatWave,
    attackerState: neutralState,
    defenderState: neutralState,
    field: createField({ format: "singles" }),
  });

  assert.deepEqual([doubles.minDamage, doubles.maxDamage], [11, 13]);
  assert.deepEqual([oneTarget.minDamage, oneTarget.maxDamage], [15, 18]);
  assert.deepEqual([oneTarget.minDamage, oneTarget.maxDamage], [singles.minDamage, singles.maxDamage]);
  assert.equal(doubles.notes.includes("Doubles spread move"), true);
  assert.equal(oneTarget.notes.includes("Doubles spread move"), false);
});

test("supports numeric fixed-damage moves and type immunities", () => {
  const dragonRage = {
    id: "dragonrage",
    name: "Dragon Rage",
    type: "Dragon",
    category: "Special",
    basePower: 0,
    damage: 40,
  };
  const sonicBoom = {
    id: "sonicboom",
    name: "Sonic Boom",
    type: "Normal",
    category: "Special",
    basePower: 0,
    damage: 20,
  };
  const superFang = {
    id: "superfang",
    name: "Super Fang",
    type: "Normal",
    category: "Physical",
    basePower: 0,
  };
  const ruination = {
    id: "ruination",
    name: "Ruination",
    type: "Dark",
    category: "Special",
    basePower: 0,
  };
  const naturesMadness = {
    id: "naturesmadness",
    name: "Nature's Madness",
    type: "Fairy",
    category: "Special",
    basePower: 0,
  };
  const nightShade = {
    id: "nightshade",
    name: "Night Shade",
    type: "Ghost",
    category: "Special",
    basePower: 0,
    damage: "level",
  };
  const seismicToss = {
    id: "seismictoss",
    name: "Seismic Toss",
    type: "Fighting",
    category: "Physical",
    basePower: 0,
    damage: "level",
  };

  const dragonRageResult = calculateDamage({
    attacker: pikachu,
    defender: squirtle,
    move: dragonRage,
    attackerState: neutralState,
    defenderState: neutralState,
  });
  assert.equal(dragonRageResult.supported, true);
  assert.deepEqual([dragonRageResult.minDamage, dragonRageResult.maxDamage], [40, 40]);
  assert.deepEqual([dragonRageResult.minPercent, dragonRageResult.maxPercent], [33.6, 33.6]);
  assert.equal(dragonRageResult.notes.includes("Fixed damage"), true);

  const sonicBoomResult = calculateDamage({
    attacker: pikachu,
    defender: squirtle,
    move: sonicBoom,
    attackerState: neutralState,
    defenderState: neutralState,
  });
  assert.deepEqual([sonicBoomResult.minDamage, sonicBoomResult.maxDamage], [20, 20]);

  const superFangResult = calculateDamage({
    attacker: pikachu,
    defender: squirtle,
    move: superFang,
    attackerState: neutralState,
    defenderState: neutralState,
  });
  assert.deepEqual([superFangResult.minDamage, superFangResult.maxDamage], [59, 59]);
  assert.deepEqual([superFangResult.minPercent, superFangResult.maxPercent], [49.5, 49.5]);

  const ruinationResult = calculateDamage({
    attacker: pikachu,
    defender: squirtle,
    move: ruination,
    attackerState: neutralState,
    defenderState: neutralState,
  });
  assert.deepEqual([ruinationResult.minDamage, ruinationResult.maxDamage], [59, 59]);

  const naturesMadnessResult = calculateDamage({
    attacker: pikachu,
    defender: squirtle,
    move: naturesMadness,
    attackerState: neutralState,
    defenderState: neutralState,
  });
  assert.deepEqual([naturesMadnessResult.minDamage, naturesMadnessResult.maxDamage], [59, 59]);
  assert.deepEqual([naturesMadnessResult.minPercent, naturesMadnessResult.maxPercent], [49.5, 49.5]);

  const nightShadeResult = calculateDamage({
    attacker: pikachu,
    defender: squirtle,
    move: nightShade,
    attackerState: neutralState,
    defenderState: neutralState,
  });
  assert.deepEqual([nightShadeResult.minDamage, nightShadeResult.maxDamage], [50, 50]);
  assert.deepEqual([nightShadeResult.minPercent, nightShadeResult.maxPercent], [42, 42]);

  const seismicTossResult = calculateDamage({
    attacker: pikachu,
    defender: squirtle,
    move: seismicToss,
    attackerState: neutralState,
    defenderState: neutralState,
  });
  assert.deepEqual([seismicTossResult.minDamage, seismicTossResult.maxDamage], [50, 50]);

  const immune = calculateDamage({
    attacker: pikachu,
    defender: { ...squirtle, types: ["Ghost"] },
    move: sonicBoom,
    attackerState: neutralState,
    defenderState: neutralState,
  });
  assert.deepEqual([immune.minDamage, immune.maxDamage, immune.minPercent], [0, 0, 0]);

  const normalImmuneToNightShade = calculateDamage({
    attacker: pikachu,
    defender: { ...squirtle, types: ["Normal"] },
    move: nightShade,
    attackerState: neutralState,
    defenderState: neutralState,
  });
  assert.deepEqual([normalImmuneToNightShade.minDamage, normalImmuneToNightShade.maxDamage], [0, 0]);
});

test("uses the attacker's current HP as Final Gambit damage", () => {
  const finalGambit = {
    id: "finalgambit",
    name: "Final Gambit",
    type: "Fighting",
    category: "Special",
    basePower: 0,
  };

  const fullHp = calculateDamage({
    attacker: pikachu,
    defender: squirtle,
    move: finalGambit,
    attackerState: neutralState,
    defenderState: neutralState,
  });
  const reducedHp = calculateDamage({
    attacker: pikachu,
    defender: squirtle,
    move: finalGambit,
    attackerState: { ...neutralState, currentHpFraction: 83 / 110 },
    defenderState: neutralState,
  });
  const immune = calculateDamage({
    attacker: pikachu,
    defender: { ...squirtle, types: ["Ghost"] },
    move: finalGambit,
    attackerState: { ...neutralState, currentHpFraction: 83 / 110 },
    defenderState: neutralState,
  });

  assert.deepEqual([fullHp.minDamage, fullHp.maxDamage], [110, 110]);
  assert.deepEqual([fullHp.minPercent, fullHp.maxPercent], [92.4, 92.4]);
  assert.equal(fullHp.notes.includes("Fixed damage"), true);
  assert.deepEqual([reducedHp.minDamage, reducedHp.maxDamage], [83, 83]);
  assert.deepEqual([reducedHp.minPercent, reducedHp.maxPercent], [69.7, 69.7]);
  assert.deepEqual([immune.minDamage, immune.maxDamage, immune.minPercent], [0, 0, 0]);
});

test("scales Beat Up damage by eligible party member count", () => {
  const beatUp = {
    id: "beatup",
    name: "Beat Up",
    type: "Dark",
    category: "Physical",
    basePower: 0,
  };
  const darkUser = {
    id: "darkuser",
    name: "Darkuser",
    types: ["Dark"],
    baseStats: { hp: 80, atk: 120, def: 80, spa: 40, spd: 80, spe: 50 },
  };
  const psychicTarget = {
    id: "psychictarget",
    name: "Psychictarget",
    types: ["Psychic"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 80, spd: 80, spe: 50 },
  };

  const fullParty = calculateDamage({
    attacker: darkUser,
    defender: psychicTarget,
    move: beatUp,
    attackerState: neutralState,
    defenderState: neutralState,
    field: createField({ format: "singles" }),
  });
  const threeMembers = calculateDamage({
    attacker: darkUser,
    defender: psychicTarget,
    move: beatUp,
    attackerState: { ...neutralState, beatUpPartyCount: 3 },
    defenderState: neutralState,
    field: createField({ format: "singles" }),
  });
  const resisted = calculateDamage({
    attacker: darkUser,
    defender: { ...psychicTarget, types: ["Fairy"] },
    move: beatUp,
    attackerState: { ...neutralState, beatUpPartyCount: 3 },
    defenderState: neutralState,
    field: createField({ format: "singles" }),
  });

  assert.equal(fullParty.notes.includes("Beat Up power 17"), true);
  assert.equal(fullParty.notes.includes("Beat Up hits 6 times"), true);
  assert.deepEqual([fullParty.minDamage, fullParty.maxDamage], [180, 216]);
  assert.equal(threeMembers.notes.includes("Beat Up hits 3 times"), true);
  assert.deepEqual([threeMembers.minDamage, threeMembers.maxDamage], [90, 108]);
  assert.deepEqual([resisted.minDamage, resisted.maxDamage, resisted.minPercent], [21, 27, 13.5]);
});

test("applies curated item and ability modifiers", () => {
  const physical = { id: "quickattack", name: "Quick Attack", type: "Normal", category: "Physical", basePower: 40 };
  const special = { id: "thunderbolt", name: "Thunderbolt", type: "Electric", category: "Special", basePower: 90 };
  const cases = [
    ["Choice Band", { item: { id: "choiceband", name: "Choice Band" } }, physical],
    ["Choice Specs", { item: { id: "choicespecs", name: "Choice Specs" } }, special],
    ["Life Orb", { item: { id: "lifeorb", name: "Life Orb" } }, special],
    ["Light Ball", { item: { id: "lightball", name: "Light Ball" } }, special],
    ["Expert Belt", { item: { id: "expertbelt", name: "Expert Belt" } }, special],
    ["Muscle Band", { item: { id: "muscleband", name: "Muscle Band" } }, physical],
    ["Wise Glasses", { item: { id: "wiseglasses", name: "Wise Glasses" } }, special],
    ["Adaptability", { ability: { id: "adaptability", name: "Adaptability" } }, special],
    ["Huge Power", { ability: { id: "hugepower", name: "Huge Power" } }, physical],
    ["Pure Power", { ability: { id: "purepower", name: "Pure Power" } }, physical],
    ["Guts", { ability: { id: "guts", name: "Guts" }, status: "burn" }, physical],
    ["Technician", { ability: { id: "technician", name: "Technician" } }, physical],
  ];

  for (const [label, statePatch, move] of cases) {
    const result = calculateDamage({
      attacker: pikachu,
      defender: squirtle,
      move,
      attackerState: { ...neutralState, ...statePatch },
      defenderState: neutralState,
    });
    assert.equal(result.notes.includes(label), true, label);
  }
});

test("Aura Guard halves contact damage but not non-contact or ignored-ability moves", () => {
  const contact = {
    id: "tackle",
    name: "Tackle",
    type: "Normal",
    category: "Physical",
    basePower: 40,
    flags: { contact: true },
  };
  const nonContact = { ...contact, id: "swift", name: "Swift", flags: {} };
  const guardedState = { ...neutralState, ability: { id: "auraguard", name: "Aura Guard" } };
  const baseline = calculateDamage({
    attacker: pikachu,
    defender: squirtle,
    move: contact,
    attackerState: neutralState,
    defenderState: neutralState,
  });
  const guarded = calculateDamage({
    attacker: pikachu,
    defender: squirtle,
    move: contact,
    attackerState: neutralState,
    defenderState: guardedState,
  });
  const guardedNonContact = calculateDamage({
    attacker: pikachu,
    defender: squirtle,
    move: nonContact,
    attackerState: neutralState,
    defenderState: guardedState,
  });
  const ignored = calculateDamage({
    attacker: pikachu,
    defender: squirtle,
    move: { ...contact, ignoreAbility: true },
    attackerState: neutralState,
    defenderState: guardedState,
  });

  assert.deepEqual([guarded.minDamage, guarded.maxDamage], [Math.floor(baseline.minDamage / 2), Math.floor(baseline.maxDamage / 2)]);
  assert.deepEqual([guardedNonContact.minDamage, guardedNonContact.maxDamage], [baseline.minDamage, baseline.maxDamage]);
  assert.deepEqual([ignored.minDamage, ignored.maxDamage], [baseline.minDamage, baseline.maxDamage]);
});

test("applies type-boosting held items only to matching move types", () => {
  const ironTail = {
    id: "irontail",
    name: "Iron Tail",
    type: "Steel",
    category: "Physical",
    basePower: 100,
  };
  const quickAttack = {
    id: "quickattack",
    name: "Quick Attack",
    type: "Normal",
    category: "Physical",
    basePower: 40,
  };

  const noItem = calculateDamage({
    attacker: pikachu,
    defender: squirtle,
    move: ironTail,
    attackerState: neutralState,
    defenderState: neutralState,
  });
  const metalCoat = calculateDamage({
    attacker: pikachu,
    defender: squirtle,
    move: ironTail,
    attackerState: { ...neutralState, item: { id: "metalcoat", name: "Metal Coat" } },
    defenderState: neutralState,
  });
  const nonMatching = calculateDamage({
    attacker: pikachu,
    defender: squirtle,
    move: quickAttack,
    attackerState: { ...neutralState, item: { id: "metalcoat", name: "Metal Coat" } },
    defenderState: neutralState,
  });
  const normalNoItem = calculateDamage({
    attacker: pikachu,
    defender: squirtle,
    move: quickAttack,
    attackerState: neutralState,
    defenderState: neutralState,
  });

  assert.equal(metalCoat.notes.includes("Metal Coat"), true);
  assert.equal(metalCoat.maxDamage > noItem.maxDamage, true);
  assert.equal(nonMatching.notes.includes("Metal Coat"), false);
  assert.deepEqual([nonMatching.minDamage, nonMatching.maxDamage], [normalNoItem.minDamage, normalNoItem.maxDamage]);
});

test("uses held Plate, Memory, and Drive metadata for move type changes", () => {
  const dragonUser = {
    id: "dragonuser",
    name: "Dragonuser",
    types: ["Dragon"],
    baseStats: { hp: 80, atk: 100, def: 80, spa: 120, spd: 80, spe: 50 },
  };
  const fairyUser = {
    id: "fairyuser",
    name: "Fairyuser",
    types: ["Fairy"],
    baseStats: { hp: 80, atk: 120, def: 80, spa: 80, spd: 80, spe: 50 },
  };
  const waterUser = {
    id: "wateruser",
    name: "Wateruser",
    types: ["Water"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 120, spd: 80, spe: 50 },
  };
  const dragonTarget = {
    id: "dragontarget",
    name: "Dragontarget",
    types: ["Dragon"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 80, spd: 80, spe: 50 },
  };
  const darkTarget = {
    id: "darktarget",
    name: "Darktarget",
    types: ["Dark"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 80, spd: 80, spe: 50 },
  };
  const fireTarget = {
    id: "firetarget",
    name: "Firetarget",
    types: ["Fire"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 80, spd: 80, spe: 50 },
  };
  const judgment = {
    id: "judgment",
    name: "Judgment",
    type: "Normal",
    category: "Special",
    basePower: 100,
  };
  const multiAttack = {
    id: "multiattack",
    name: "Multi-Attack",
    type: "Normal",
    category: "Physical",
    basePower: 120,
  };
  const technoBlast = {
    id: "technoblast",
    name: "Techno Blast",
    type: "Normal",
    category: "Special",
    basePower: 120,
  };

  const normalJudgment = calculateDamage({
    attacker: dragonUser,
    defender: dragonTarget,
    move: judgment,
    attackerState: neutralState,
    defenderState: neutralState,
  });
  const dracoPlateJudgment = calculateDamage({
    attacker: dragonUser,
    defender: dragonTarget,
    move: judgment,
    attackerState: { ...neutralState, item: { id: "dracoplate", name: "Draco Plate", onPlate: "Dragon" } },
    defenderState: neutralState,
  });
  const fairyMemoryMultiAttack = calculateDamage({
    attacker: fairyUser,
    defender: darkTarget,
    move: multiAttack,
    attackerState: { ...neutralState, item: { id: "fairymemory", name: "Fairy Memory", onMemory: "Fairy" } },
    defenderState: neutralState,
  });
  const douseDriveTechnoBlast = calculateDamage({
    attacker: waterUser,
    defender: fireTarget,
    move: technoBlast,
    attackerState: { ...neutralState, item: { id: "dousedrive", name: "Douse Drive", onDrive: "Water" } },
    defenderState: neutralState,
  });

  assert.equal(normalJudgment.typeMultiplier, 1);
  assert.equal(dracoPlateJudgment.typeMultiplier, 2);
  assert.equal(dracoPlateJudgment.notes.includes("Judgment is Dragon type"), true);
  assert.equal(dracoPlateJudgment.notes.includes("Draco Plate"), true);
  assert.equal(dracoPlateJudgment.maxDamage > normalJudgment.maxDamage, true);
  assert.equal(fairyMemoryMultiAttack.typeMultiplier, 2);
  assert.equal(fairyMemoryMultiAttack.notes.includes("Multi-Attack is Fairy type"), true);
  assert.equal(douseDriveTechnoBlast.typeMultiplier, 2);
  assert.equal(douseDriveTechnoBlast.notes.includes("Techno Blast is Water type"), true);
});

test("uses user form, primary type, and Berry metadata for dynamic move type and power", () => {
  const fireDancer = {
    id: "firedancer",
    name: "Firedancer",
    types: ["Fire", "Flying"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 120, spd: 80, spe: 50 },
  };
  const taurosAqua = {
    id: "taurospaldeaaqua",
    name: "Tauros-Paldea-Aqua",
    types: ["Fighting", "Water"],
    baseStats: { hp: 80, atk: 120, def: 80, spa: 40, spd: 80, spe: 50 },
  };
  const berryUser = {
    id: "berryuser",
    name: "Berryuser",
    types: ["Dragon"],
    baseStats: { hp: 80, atk: 120, def: 80, spa: 40, spd: 80, spe: 50 },
  };
  const grassTarget = {
    id: "grasstarget",
    name: "Grasstarget",
    types: ["Grass"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 80, spd: 80, spe: 50 },
  };
  const fireTarget = {
    id: "firetarget",
    name: "Firetarget",
    types: ["Fire"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 80, spd: 80, spe: 50 },
  };
  const revelationDance = {
    id: "revelationdance",
    name: "Revelation Dance",
    type: "Normal",
    category: "Special",
    basePower: 90,
  };
  const ragingBull = {
    id: "ragingbull",
    name: "Raging Bull",
    type: "Normal",
    category: "Physical",
    basePower: 90,
  };
  const naturalGift = {
    id: "naturalgift",
    name: "Natural Gift",
    type: "Normal",
    category: "Physical",
    basePower: 0,
  };

  const dance = calculateDamage({
    attacker: fireDancer,
    defender: grassTarget,
    move: revelationDance,
    attackerState: neutralState,
    defenderState: neutralState,
  });
  const bull = calculateDamage({
    attacker: taurosAqua,
    defender: fireTarget,
    move: ragingBull,
    attackerState: neutralState,
    defenderState: neutralState,
  });
  const gift = calculateDamage({
    attacker: berryUser,
    defender: grassTarget,
    move: naturalGift,
    attackerState: {
      ...neutralState,
      item: { id: "aguavberry", name: "Aguav Berry", isBerry: true, naturalGift: { basePower: 80, type: "Dragon" } },
    },
    defenderState: neutralState,
  });

  assert.equal(dance.typeMultiplier, 2);
  assert.equal(dance.notes.includes("Revelation Dance is Fire type"), true);
  assert.equal(bull.typeMultiplier, 2);
  assert.equal(bull.notes.includes("Raging Bull is Water type"), true);
  assert.equal(gift.supported, true);
  assert.equal(gift.typeMultiplier, 1);
  assert.equal(gift.notes.includes("Natural Gift is Dragon type"), true);
  assert.equal(gift.notes.includes("Natural Gift power 80"), true);
});

test("converts move type from offensive abilities before damage modifiers", () => {
  const fairyUser = {
    id: "fairyvoice",
    name: "Fairyvoice",
    types: ["Fairy"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 120, spd: 80, spe: 50 },
  };
  const darkTarget = {
    id: "darktarget",
    name: "Darktarget",
    types: ["Dark"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 80, spd: 80, spe: 50 },
  };
  const hyperVoice = {
    id: "hypervoice",
    name: "Hyper Voice",
    type: "Normal",
    category: "Special",
    basePower: 90,
    target: "allAdjacentFoes",
    flags: { sound: 1 },
  };
  // Bulbapedia documents Pixilate-style abilities as Normal-type conversion plus a 1.2x power boost.
  const pixilate = calculateDamage({
    attacker: fairyUser,
    defender: darkTarget,
    move: hyperVoice,
    attackerState: { ...neutralState, ability: { id: "pixilate", name: "Pixilate" } },
    defenderState: neutralState,
  });
  const reference = calculateDamage({
    attacker: fairyUser,
    defender: darkTarget,
    move: { ...hyperVoice, id: "pixilatereference", name: "Pixilate reference", type: "Fairy", basePower: 108 },
    attackerState: neutralState,
    defenderState: neutralState,
  });
  const liquidVoice = calculateDamage({
    attacker: { ...fairyUser, types: ["Water"] },
    defender: darkTarget,
    move: hyperVoice,
    attackerState: { ...neutralState, ability: { id: "liquidvoice", name: "Liquid Voice" } },
    defenderState: neutralState,
  });
  const normalize = calculateDamage({
    attacker: { ...fairyUser, types: ["Normal"] },
    defender: darkTarget,
    move: { ...hyperVoice, type: "Fairy" },
    attackerState: { ...neutralState, ability: { id: "normalize", name: "Normalize" } },
    defenderState: neutralState,
  });

  assert.deepEqual([pixilate.minDamage, pixilate.maxDamage], [reference.minDamage, reference.maxDamage]);
  assert.equal(pixilate.typeMultiplier, 2);
  assert.equal(pixilate.notes.includes("Hyper Voice is Fairy type"), true);
  assert.equal(pixilate.notes.includes("Pixilate"), true);
  assert.equal(pixilate.notes.includes("Doubles spread move"), true);
  assert.equal(liquidVoice.notes.includes("Hyper Voice is Water type"), true);
  assert.equal(liquidVoice.notes.includes("Liquid Voice"), false);
  assert.equal(normalize.notes.includes("Hyper Voice is Normal type"), true);
  assert.equal(normalize.notes.includes("Normalize"), true);
});

test("applies P2-06 offensive ability multipliers from local Showdown data", () => {
  const attacker = {
    id: "offenseuser",
    name: "Offenseuser",
    types: ["Fire", "Water", "Electric", "Normal", "Dark", "Fairy", "Steel"],
    baseStats: { hp: 80, atk: 120, def: 80, spa: 120, spd: 80, spe: 40 },
  };
  const defender = {
    id: "offensetarget",
    name: "Offensetarget",
    types: ["Normal"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 80, spd: 80, spe: 80 },
  };
  const physical = { id: "tackle", name: "Tackle", type: "Normal", category: "Physical", basePower: 40 };
  const special = { id: "swift", name: "Swift", type: "Normal", category: "Special", basePower: 60 };
  const fire = { id: "flamethrower", name: "Flamethrower", type: "Fire", category: "Special", basePower: 90 };
  const water = { id: "surf", name: "Surf", type: "Water", category: "Special", basePower: 90, target: "allAdjacentFoes" };
  const dark = { id: "darkpulse", name: "Dark Pulse", type: "Dark", category: "Special", basePower: 80 };
  const fairy = { id: "moonblast", name: "Moonblast", type: "Fairy", category: "Special", basePower: 95, secondary: { chance: 30 } };
  const steel = { id: "flashcannon", name: "Flash Cannon", type: "Steel", category: "Special", basePower: 80, secondary: { chance: 10 } };
  const sound = { id: "snarl", name: "Snarl", type: "Dark", category: "Special", basePower: 55, flags: { sound: 1 }, target: "allAdjacentFoes" };

  const cases = [
    // Bulbapedia and Pokemon Showdown list Blaze/Torrent/Overgrow/Swarm as 1.5x matching-type boosts at 1/3 HP.
    ["Blaze", fire, { ability: { id: "blaze", name: "Blaze" }, currentHpFraction: 0.3 }, {}, createField()],
    ["Torrent", water, { ability: { id: "torrent", name: "Torrent" }, currentHpFraction: 0.3 }, {}, createField()],
    ["Solar Power", special, { ability: { id: "solarpower", name: "Solar Power" } }, {}, createField({ weather: "SunnyDay" })],
    ["Plus", special, { ability: { id: "plus", name: "Plus" }, allyPlusMinus: true }, {}, createField()],
    ["Minus", special, { ability: { id: "minus", name: "Minus" }, allyPlusMinus: true }, {}, createField()],
    ["Hustle (accuracy x0.8)", physical, { ability: { id: "hustle", name: "Hustle" } }, {}, createField()],
    ["Gorilla Tactics (locked move)", physical, { ability: { id: "gorillatactics", name: "Gorilla Tactics" } }, {}, createField()],
    ["Flare Boost", special, { ability: { id: "flareboost", name: "Flare Boost" }, status: "burn" }, {}, createField()],
    ["Toxic Boost", physical, { ability: { id: "toxicboost", name: "Toxic Boost" }, status: "poison" }, {}, createField()],
    ["Analytic", special, { ability: { id: "analytic", name: "Analytic" } }, { targetMoved: true }, createField()],
    ["Rivalry same gender", physical, { ability: { id: "rivalry", name: "Rivalry" }, rivalry: "same" }, {}, createField()],
    ["Stakeout", special, { ability: { id: "stakeout", name: "Stakeout" } }, {}, createField(), { switchedIn: true }],
    ["Sand Force", steel, { ability: { id: "sandforce", name: "Sand Force" } }, {}, createField({ weather: "Sandstorm" })],
    ["Fire Mane", fire, { ability: { id: "firemane", name: "Fire Mane" } }, {}, createField()],
    ["Fairy Aura", fairy, { ability: { id: "fairyaura", name: "Fairy Aura" } }, {}, createField()],
    ["Dark Aura", dark, { ability: { id: "darkaura", name: "Dark Aura" } }, {}, createField()],
    ["Water Bubble", water, { ability: { id: "waterbubble", name: "Water Bubble" } }, {}, createField()],
    ["Sheer Force", fairy, { ability: { id: "sheerforce", name: "Sheer Force" } }, {}, createField()],
    ["Punk Rock", sound, { ability: { id: "punkrock", name: "Punk Rock" } }, {}, createField()],
  ];

  for (const [label, move, statePatch, moveOptions, field, defenderPatch = {}] of cases) {
    const boosted = calculateDamage({
      attacker,
      defender,
      move,
      attackerState: { ...neutralState, ...statePatch },
      defenderState: { ...neutralState, ...defenderPatch },
      field,
      moveOptions,
    });
    const baseline = calculateDamage({
      attacker,
      defender,
      move,
      attackerState: neutralState,
      defenderState: { ...neutralState, ...defenderPatch },
      field,
      moveOptions,
    });

    assert.equal(boosted.notes.includes(label), true, label);
    assert.equal(boosted.maxDamage > baseline.maxDamage, true, `${label} increases damage`);
  }

  // Champions mod (Reg M-D): Toxic Boost doubles physical base power, and leaves special moves alone.
  const toxicState = { ...neutralState, ability: { id: "toxicboost", name: "Toxic Boost" }, status: "poison" };
  const toxicBoost = calculateDamage({ attacker, defender, move: physical, attackerState: toxicState, defenderState: neutralState });
  const doubledPower = calculateDamage({
    attacker, defender, move: { ...physical, basePower: 80 }, attackerState: { ...neutralState, status: "poison" }, defenderState: neutralState,
  });
  assert.deepEqual(toxicBoost.rolls, doubledPower.rolls);
  const toxicSpecial = calculateDamage({ attacker, defender, move: special, attackerState: toxicState, defenderState: neutralState });
  const plainSpecial = calculateDamage({ attacker, defender, move: special, attackerState: { ...neutralState, status: "poison" }, defenderState: neutralState });
  assert.deepEqual(toxicSpecial.rolls, plainSpecial.rolls);

  const supremeOverlord = calculateDamage({
    attacker,
    defender,
    move: physical,
    attackerState: { ...neutralState, ability: { id: "supremeoverlord", name: "Supreme Overlord" }, faintedAllyCount: 2 },
    defenderState: neutralState,
  });
  const supremeReference = calculateDamage({
    attacker,
    defender,
    move: { ...physical, id: "supremeoverlordreference", name: "Supreme Overlord reference", basePower: 48 },
    attackerState: neutralState,
    defenderState: neutralState,
  });
  assert.deepEqual([supremeOverlord.minDamage, supremeOverlord.maxDamage], [supremeReference.minDamage, supremeReference.maxDamage]);
  assert.equal(supremeOverlord.notes.includes("Supreme Overlord +2"), true);
});

test("applies Scrappy and Mind's Eye immunity bypass plus incoming Punk Rock reduction", () => {
  const normalUser = {
    id: "normaluser",
    name: "Normaluser",
    types: ["Normal"],
    baseStats: { hp: 80, atk: 120, def: 80, spa: 80, spd: 80, spe: 50 },
  };
  const ghostTarget = {
    id: "ghosttarget",
    name: "Ghosttarget",
    types: ["Ghost"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 80, spd: 80, spe: 50 },
  };
  const fakeOut = { id: "fakeout", name: "Fake Out", type: "Normal", category: "Physical", basePower: 40 };
  const closeCombat = { id: "closecombat", name: "Close Combat", type: "Fighting", category: "Physical", basePower: 120 };
  const snarl = {
    id: "snarl",
    name: "Snarl",
    type: "Dark",
    category: "Special",
    basePower: 55,
    flags: { sound: 1 },
    target: "allAdjacentFoes",
  };

  const immune = calculateDamage({
    attacker: normalUser,
    defender: ghostTarget,
    move: fakeOut,
    attackerState: neutralState,
    defenderState: neutralState,
  });
  const scrappy = calculateDamage({
    attacker: normalUser,
    defender: ghostTarget,
    move: fakeOut,
    attackerState: { ...neutralState, ability: { id: "scrappy", name: "Scrappy" } },
    defenderState: neutralState,
  });
  const mindsEye = calculateDamage({
    attacker: normalUser,
    defender: ghostTarget,
    move: closeCombat,
    attackerState: { ...neutralState, ability: { id: "mindseye", name: "Mind's Eye" } },
    defenderState: neutralState,
  });
  const soundNormal = calculateDamage({
    attacker: normalUser,
    defender: ghostTarget,
    move: snarl,
    attackerState: neutralState,
    defenderState: neutralState,
  });
  const soundReduced = calculateDamage({
    attacker: normalUser,
    defender: ghostTarget,
    move: snarl,
    attackerState: neutralState,
    defenderState: { ...neutralState, ability: { id: "punkrock", name: "Punk Rock" } },
  });

  assert.deepEqual([immune.minDamage, immune.maxDamage], [0, 0]);
  assert.equal(scrappy.typeMultiplier, 1);
  assert.equal(scrappy.minDamage > 0, true);
  assert.equal(mindsEye.typeMultiplier, 1);
  assert.equal(mindsEye.minDamage > 0, true);
  assert.equal(soundReduced.notes.includes("Punk Rock"), true);
  assert.equal(soundReduced.maxDamage < soundNormal.maxDamage, true);
});

test("uses form, weather, and terrain context for dynamic move type and power", () => {
  const ogerponHearthflame = {
    id: "ogerponhearthflame",
    name: "Ogerpon-Hearthflame",
    types: ["Grass", "Fire"],
    baseStats: { hp: 80, atk: 120, def: 80, spa: 40, spd: 80, spe: 50 },
  };
  const weatherUser = {
    id: "weatheruser",
    name: "Weatheruser",
    types: ["Normal"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 120, spd: 80, spe: 50 },
  };
  const pulseUser = {
    id: "pulseuser",
    name: "Pulseuser",
    types: ["Normal"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 120, spd: 80, spe: 50 },
  };
  const steelTarget = {
    id: "steeltarget",
    name: "Steeltarget",
    types: ["Steel"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 80, spd: 80, spe: 50 },
  };
  const fireTarget = {
    id: "firetarget",
    name: "Firetarget",
    types: ["Fire"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 80, spd: 80, spe: 50 },
  };
  const waterTarget = {
    id: "watertarget",
    name: "Watertarget",
    types: ["Water"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 80, spd: 80, spe: 50 },
  };
  const ivyCudgel = {
    id: "ivycudgel",
    name: "Ivy Cudgel",
    type: "Grass",
    category: "Physical",
    basePower: 100,
  };
  const weatherBall = {
    id: "weatherball",
    name: "Weather Ball",
    type: "Normal",
    category: "Special",
    basePower: 50,
  };
  const terrainPulse = {
    id: "terrainpulse",
    name: "Terrain Pulse",
    type: "Normal",
    category: "Special",
    basePower: 50,
  };

  const grassCudgel = calculateDamage({
    attacker: { ...ogerponHearthflame, id: "ogerpon" },
    defender: steelTarget,
    move: ivyCudgel,
    attackerState: neutralState,
    defenderState: neutralState,
  });
  const fireCudgel = calculateDamage({
    attacker: ogerponHearthflame,
    defender: steelTarget,
    move: ivyCudgel,
    attackerState: neutralState,
    defenderState: neutralState,
  });
  const normalWeatherBall = calculateDamage({
    attacker: weatherUser,
    defender: fireTarget,
    move: weatherBall,
    attackerState: neutralState,
    defenderState: neutralState,
  });
  const rainWeatherBall = calculateDamage({
    attacker: weatherUser,
    defender: fireTarget,
    move: weatherBall,
    attackerState: neutralState,
    defenderState: neutralState,
    field: createField({ weather: "RainDance" }),
  });
  const normalTerrainPulse = calculateDamage({
    attacker: pulseUser,
    defender: waterTarget,
    move: terrainPulse,
    attackerState: neutralState,
    defenderState: neutralState,
  });
  const electricTerrainPulse = calculateDamage({
    attacker: pulseUser,
    defender: waterTarget,
    move: terrainPulse,
    attackerState: neutralState,
    defenderState: neutralState,
    field: createField({ terrain: "Electric Terrain" }),
  });

  assert.equal(fireCudgel.typeMultiplier, 2);
  assert.equal(fireCudgel.notes.includes("Ivy Cudgel is Fire type"), true);
  assert.equal(fireCudgel.maxDamage > grassCudgel.maxDamage, true);
  assert.equal(rainWeatherBall.typeMultiplier, 2);
  assert.equal(rainWeatherBall.notes.includes("Weather Ball is Water type"), true);
  assert.equal(rainWeatherBall.notes.includes("Weather Ball power 100"), true);
  assert.equal(rainWeatherBall.maxDamage > normalWeatherBall.maxDamage, true);
  assert.equal(electricTerrainPulse.typeMultiplier, 2);
  assert.equal(electricTerrainPulse.notes.includes("Terrain Pulse is Electric type"), true);
  assert.equal(electricTerrainPulse.notes.includes("Terrain Pulse power 100"), true);
  assert.equal(electricTerrainPulse.maxDamage > normalTerrainPulse.maxDamage, true);
});

test("uses weather, terrain, and field context for conditional move power", () => {
  const psychicUser = {
    id: "psychicuser",
    name: "Psychicuser",
    types: ["Psychic"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 120, spd: 80, spe: 50 },
  };
  const electricUser = {
    id: "electricuser",
    name: "Electricuser",
    types: ["Electric"],
    baseStats: { hp: 80, atk: 120, def: 80, spa: 120, spd: 80, spe: 50 },
  };
  const waterUser = {
    id: "wateruser",
    name: "Wateruser",
    types: ["Water"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 120, spd: 80, spe: 50 },
  };
  const grassUser = {
    id: "grassuser",
    name: "Grassuser",
    types: ["Grass"],
    baseStats: { hp: 80, atk: 120, def: 80, spa: 120, spd: 80, spe: 50 },
  };
  const neutralTarget = {
    id: "neutraltarget",
    name: "Neutraltarget",
    types: ["Normal"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 80, spd: 80, spe: 50 },
  };
  const expandingForce = {
    id: "expandingforce",
    name: "Expanding Force",
    type: "Psychic",
    category: "Special",
    basePower: 80,
  };
  const risingVoltage = {
    id: "risingvoltage",
    name: "Rising Voltage",
    type: "Electric",
    category: "Special",
    basePower: 70,
  };
  const psyblade = {
    id: "psyblade",
    name: "Psyblade",
    type: "Psychic",
    category: "Physical",
    basePower: 80,
  };
  const hydroSteam = {
    id: "hydrosteam",
    name: "Hydro Steam",
    type: "Water",
    category: "Special",
    basePower: 80,
  };
  const solarBeam = {
    id: "solarbeam",
    name: "Solar Beam",
    type: "Grass",
    category: "Special",
    basePower: 120,
  };
  const solarBlade = {
    id: "solarblade",
    name: "Solar Blade",
    type: "Grass",
    category: "Physical",
    basePower: 125,
  };
  const gravApple = {
    id: "gravapple",
    name: "Grav Apple",
    type: "Grass",
    category: "Physical",
    basePower: 90,
  };

  const normalExpandingForce = calculateDamage({
    attacker: psychicUser,
    defender: neutralTarget,
    move: expandingForce,
    attackerState: neutralState,
    defenderState: neutralState,
  });
  const boostedExpandingForce = calculateDamage({
    attacker: psychicUser,
    defender: neutralTarget,
    move: expandingForce,
    attackerState: neutralState,
    defenderState: neutralState,
    field: createField({ terrain: "Psychic Terrain" }),
  });
  const normalRisingVoltage = calculateDamage({
    attacker: electricUser,
    defender: neutralTarget,
    move: risingVoltage,
    attackerState: neutralState,
    defenderState: neutralState,
  });
  const boostedRisingVoltage = calculateDamage({
    attacker: electricUser,
    defender: neutralTarget,
    move: risingVoltage,
    attackerState: neutralState,
    defenderState: { ...neutralState, grounded: true },
    field: createField({ terrain: "Electric Terrain" }),
  });
  const normalPsyblade = calculateDamage({
    attacker: electricUser,
    defender: neutralTarget,
    move: psyblade,
    attackerState: neutralState,
    defenderState: neutralState,
  });
  const boostedPsyblade = calculateDamage({
    attacker: electricUser,
    defender: neutralTarget,
    move: psyblade,
    attackerState: neutralState,
    defenderState: neutralState,
    field: createField({ terrain: "Electric Terrain" }),
  });
  const normalHydroSteam = calculateDamage({
    attacker: waterUser,
    defender: neutralTarget,
    move: hydroSteam,
    attackerState: neutralState,
    defenderState: neutralState,
  });
  const sunnyHydroSteam = calculateDamage({
    attacker: waterUser,
    defender: neutralTarget,
    move: hydroSteam,
    attackerState: neutralState,
    defenderState: neutralState,
    field: createField({ weather: "SunnyDay" }),
  });
  const normalSolarBeam = calculateDamage({
    attacker: grassUser,
    defender: neutralTarget,
    move: solarBeam,
    attackerState: neutralState,
    defenderState: neutralState,
  });
  const rainSolarBeam = calculateDamage({
    attacker: grassUser,
    defender: neutralTarget,
    move: solarBeam,
    attackerState: neutralState,
    defenderState: neutralState,
    field: createField({ weather: "RainDance" }),
  });
  const sunSolarBeam = calculateDamage({
    attacker: grassUser,
    defender: neutralTarget,
    move: solarBeam,
    attackerState: neutralState,
    defenderState: neutralState,
    field: createField({ weather: "SunnyDay" }),
  });
  const normalSolarBlade = calculateDamage({
    attacker: grassUser,
    defender: neutralTarget,
    move: solarBlade,
    attackerState: neutralState,
    defenderState: neutralState,
  });
  const sandSolarBlade = calculateDamage({
    attacker: grassUser,
    defender: neutralTarget,
    move: solarBlade,
    attackerState: neutralState,
    defenderState: neutralState,
    field: createField({ weather: "Sandstorm" }),
  });
  const normalGravApple = calculateDamage({
    attacker: grassUser,
    defender: neutralTarget,
    move: gravApple,
    attackerState: neutralState,
    defenderState: neutralState,
  });
  const gravityGravApple = calculateDamage({
    attacker: grassUser,
    defender: neutralTarget,
    move: gravApple,
    attackerState: neutralState,
    defenderState: neutralState,
    field: createField({ gravity: true }),
  });

  assert.equal(boostedExpandingForce.notes.includes("Expanding Force power 120"), true);
  assert.equal(boostedExpandingForce.maxDamage > normalExpandingForce.maxDamage, true);
  assert.equal(boostedRisingVoltage.notes.includes("Rising Voltage power 140"), true);
  assert.equal(boostedRisingVoltage.maxDamage > normalRisingVoltage.maxDamage, true);
  assert.equal(boostedPsyblade.notes.includes("Psyblade power 120"), true);
  assert.equal(boostedPsyblade.maxDamage > normalPsyblade.maxDamage, true);
  assert.equal(sunnyHydroSteam.notes.includes("Hydro Steam in harsh sunlight"), true);
  assert.equal(sunnyHydroSteam.maxDamage > normalHydroSteam.maxDamage, true);
  assert.equal(rainSolarBeam.notes.includes("Solar Beam power 60"), true);
  assert.equal(rainSolarBeam.maxDamage < normalSolarBeam.maxDamage, true);
  assert.equal(sunSolarBeam.notes.includes("Solar Beam power 60"), false);
  assert.deepEqual(sunSolarBeam.rolls, normalSolarBeam.rolls);
  assert.equal(sandSolarBlade.notes.includes("Solar Blade power 62"), true);
  assert.equal(sandSolarBlade.maxDamage < normalSolarBlade.maxDamage, true);
  assert.equal(gravityGravApple.notes.includes("Grav Apple power 135"), true);
  assert.equal(gravityGravApple.maxDamage > normalGravApple.maxDamage, true);
});

test("maps field-implying abilities to the UI field values", () => {
  assert.deepEqual(impliedField("Drought"), { weather: "SunnyDay" });
  assert.deepEqual(impliedField({ id: "primordialsea", name: "Primordial Sea" }), {
    weather: "RainDance",
    note: "Primordial Sea treated as Rain",
  });
  assert.deepEqual(impliedField("Snow Warning"), { weather: "Snowscape" });
  assert.deepEqual(impliedField("Sand Spit"), { weather: "Sandstorm" });
  assert.deepEqual(impliedField("Hadron Engine"), { terrain: "Electric Terrain" });
  assert.deepEqual(impliedField("Mega Sol"), {});
  assert.deepEqual(impliedField("Levitate"), {});
});

test("maps switch-in abilities to user-overridable stage defaults", () => {
  const neutralStages = { atk: 0, def: 0, spa: 0, spd: 0, spe: 0 };

  assert.deepEqual(impliedStageDefaults({
    ownAbility: "Intrepid Sword",
    opposingAbility: null,
    stages: neutralStages,
  }), { atk: 1 });
  assert.deepEqual(impliedStageDefaults({
    ownAbility: null,
    opposingAbility: "Intimidate",
    stages: neutralStages,
  }), { atk: -1 });
  assert.deepEqual(impliedStageDefaults({
    ownAbility: "Intrepid Sword",
    opposingAbility: "Intimidate",
    stages: neutralStages,
  }), {});
  assert.deepEqual(impliedStageDefaults({
    ownAbility: "Intrepid Sword",
    opposingAbility: "Intimidate",
    stages: { ...neutralStages, atk: 2 },
  }), {});
  assert.deepEqual(impliedStageDefaults({ ownAbility: "Special Order", stages: neutralStages }), { spa: 1 });
  assert.deepEqual(impliedStageDefaults({ ownAbility: "Special Order", stages: { ...neutralStages, spa: -1 } }), {});
  assert.deepEqual(impliedStageDefaults({
    ownAbility: "Download", stages: neutralStages, opposingDefenses: { def: 90, spd: 130 },
  }), { atk: 1 });
  assert.deepEqual(impliedStageDefaults({
    ownAbility: "Download", opposingAbility: "Intimidate", stages: neutralStages, opposingDefenses: { def: 130, spd: 90 },
  }), { atk: -1, spa: 1 });
  assert.deepEqual(impliedStageDefaults({ ownAbility: "Download", stages: neutralStages }), {});
});

test("applies weather and terrain ability boosts only in their active fields", () => {
  const physicalUser = {
    id: "physicaluser",
    name: "Physicaluser",
    types: ["Dragon"],
    baseStats: { hp: 80, atk: 120, def: 80, spa: 80, spd: 80, spe: 50 },
  };
  const specialUser = {
    id: "specialuser",
    name: "Specialuser",
    types: ["Electric"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 120, spd: 80, spe: 50 },
  };
  const target = {
    id: "fieldboosttarget",
    name: "Fieldboosttarget",
    types: ["Normal"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 80, spd: 80, spe: 50 },
  };
  const dragonClaw = { id: "dragonclaw", name: "Dragon Claw", type: "Dragon", category: "Physical", basePower: 80 };
  const thunderbolt = { id: "thunderbolt", name: "Thunderbolt", type: "Electric", category: "Special", basePower: 90 };
  const orichalcumPulse = { id: "orichalcumpulse", name: "Orichalcum Pulse" };
  const hadronEngine = { id: "hadronengine", name: "Hadron Engine" };

  const orichalcumNoSun = calculateDamage({
    attacker: physicalUser,
    defender: target,
    move: dragonClaw,
    attackerState: { ...neutralState, ability: orichalcumPulse },
    defenderState: neutralState,
  });
  const orichalcumSun = calculateDamage({
    attacker: physicalUser,
    defender: target,
    move: dragonClaw,
    attackerState: { ...neutralState, ability: orichalcumPulse },
    defenderState: neutralState,
    field: createField({ weather: "SunnyDay" }),
  });
  const hadronNoTerrain = calculateDamage({
    attacker: specialUser,
    defender: target,
    move: thunderbolt,
    attackerState: { ...neutralState, ability: hadronEngine },
    defenderState: neutralState,
  });
  const hadronTerrain = calculateDamage({
    attacker: specialUser,
    defender: target,
    move: thunderbolt,
    attackerState: { ...neutralState, ability: hadronEngine },
    defenderState: neutralState,
    field: createField({ terrain: "Electric Terrain" }),
  });

  assert.equal(orichalcumSun.notes.includes("Orichalcum Pulse"), true);
  assert.equal(orichalcumSun.maxDamage > orichalcumNoSun.maxDamage, true);
  assert.equal(hadronTerrain.notes.includes("Hadron Engine"), true);
  assert.equal(hadronTerrain.maxDamage > hadronNoTerrain.maxDamage, true);
});

test("Hadron Engine and Orichalcum Pulse use Showdown's 5461/4096 boost (matches @smogon/calc)", () => {
  // Rolls from @smogon/calc 0.12.0: Mew overridden to Normal type with 100 base stats, 0 SP,
  // Hardy, singles; Swift (60 BP Special) in Electric Terrain and Body Slam (85 BP) in Sun.
  const species = { id: "fieldboostmew", name: "Fieldboostmew", types: ["Normal"],
    baseStats: { hp: 100, atk: 100, def: 100, spa: 100, spd: 100, spe: 50 } };
  const run = (ability, move, field) => calculateDamage({ attacker: species, defender: species, move,
    attackerState: { ...neutralState, ability }, defenderState: neutralState,
    field: createField({ format: "singles", ...field }) });
  const hadron = run({ id: "hadronengine", name: "Hadron Engine" },
    { id: "swift", name: "Swift", type: "Normal", category: "Special", basePower: 60, target: "normal" },
    { terrain: "Electric Terrain" });
  const orichalcum = run({ id: "orichalcumpulse", name: "Orichalcum Pulse" },
    { id: "bodyslam", name: "Body Slam", type: "Normal", category: "Physical", basePower: 85, target: "normal" },
    { weather: "SunnyDay" });
  assert.deepEqual(hadron.rolls, [46, 46, 48, 48, 48, 49, 49, 51, 51, 51, 52, 52, 52, 54, 54, 55]);
  assert.deepEqual(orichalcum.rolls, [64, 64, 66, 66, 67, 67, 69, 69, 70, 70, 72, 72, 73, 73, 75, 76]);
});

test("suppresses weather effects when Cloud Nine or Air Lock is active", () => {
  const waterUser = {
    id: "wateruser",
    name: "Wateruser",
    types: ["Water"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 120, spd: 80, spe: 50 },
  };
  const weatherUser = {
    id: "weatheruser",
    name: "Weatheruser",
    types: ["Normal"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 120, spd: 80, spe: 50 },
  };
  const rockTarget = {
    id: "rocktarget",
    name: "Rocktarget",
    types: ["Rock"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 80, spd: 80, spe: 50 },
  };
  const fireTarget = {
    id: "firetarget",
    name: "Firetarget",
    types: ["Fire"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 80, spd: 80, spe: 50 },
  };
  const surf = { id: "surf", name: "Surf", type: "Water", category: "Special", basePower: 90, target: "allAdjacent" };
  const weatherBall = { id: "weatherball", name: "Weather Ball", type: "Normal", category: "Special", basePower: 50 };

  const noWeatherSurf = calculateDamage({
    attacker: waterUser,
    defender: rockTarget,
    move: surf,
    attackerState: neutralState,
    defenderState: neutralState,
  });
  const rainSurf = calculateDamage({
    attacker: waterUser,
    defender: rockTarget,
    move: surf,
    attackerState: neutralState,
    defenderState: neutralState,
    field: createField({ weather: "RainDance" }),
  });
  const sandSurf = calculateDamage({
    attacker: waterUser,
    defender: rockTarget,
    move: surf,
    attackerState: neutralState,
    defenderState: neutralState,
    field: createField({ weather: "Sandstorm" }),
  });
  const cloudNineSurf = calculateDamage({
    attacker: waterUser,
    defender: rockTarget,
    move: surf,
    attackerState: neutralState,
    defenderState: { ...neutralState, ability: { id: "cloudnine", name: "Cloud Nine" } },
    field: createField({ weather: "RainDance" }),
  });
  const cloudNineSandSurf = calculateDamage({
    attacker: waterUser,
    defender: rockTarget,
    move: surf,
    attackerState: neutralState,
    defenderState: { ...neutralState, ability: { id: "cloudnine", name: "Cloud Nine" } },
    field: createField({ weather: "Sandstorm" }),
  });
  const noWeatherBall = calculateDamage({
    attacker: weatherUser,
    defender: fireTarget,
    move: weatherBall,
    attackerState: neutralState,
    defenderState: neutralState,
  });
  const suppressedWeatherBall = calculateDamage({
    attacker: weatherUser,
    defender: fireTarget,
    move: weatherBall,
    attackerState: { ...neutralState, ability: { id: "airlock", name: "Air Lock" } },
    defenderState: neutralState,
    field: createField({ weather: "RainDance" }),
  });

  assert.equal(rainSurf.maxDamage > noWeatherSurf.maxDamage, true);
  assert.deepEqual(cloudNineSurf.rolls, noWeatherSurf.rolls);
  assert.equal(sandSurf.maxDamage < noWeatherSurf.maxDamage, true);
  assert.equal(sandSurf.notes.includes("Sandstorm Rock SpD boost"), true);
  assert.deepEqual(cloudNineSandSurf.rolls, noWeatherSurf.rolls);
  assert.equal(cloudNineSurf.notes.includes("Rain"), false);
  assert.equal(cloudNineSurf.notes.includes("Cloud Nine/Air Lock suppresses weather"), true);
  assert.deepEqual(suppressedWeatherBall.rolls, noWeatherBall.rolls);
  assert.equal(suppressedWeatherBall.notes.includes("Weather Ball is Water type"), false);
});

test("scales high-user-HP move power from the attacker's current HP", () => {
  const fireUser = {
    id: "fireuser",
    name: "Fireuser",
    types: ["Fire"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 120, spd: 80, spe: 50 },
  };
  const waterUser = {
    id: "wateruser",
    name: "Wateruser",
    types: ["Water"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 120, spd: 80, spe: 50 },
  };
  const dragonUser = {
    id: "dragonuser",
    name: "Dragonuser",
    types: ["Dragon"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 120, spd: 80, spe: 50 },
  };
  const neutralTarget = {
    id: "neutraltarget",
    name: "Neutraltarget",
    types: ["Normal"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 80, spd: 80, spe: 50 },
  };
  const eruption = {
    id: "eruption",
    name: "Eruption",
    type: "Fire",
    category: "Special",
    basePower: 150,
    target: "allAdjacentFoes",
  };
  const waterSpout = {
    id: "waterspout",
    name: "Water Spout",
    type: "Water",
    category: "Special",
    basePower: 150,
    target: "allAdjacentFoes",
  };
  const dragonEnergy = {
    id: "dragonenergy",
    name: "Dragon Energy",
    type: "Dragon",
    category: "Special",
    basePower: 150,
    target: "allAdjacentFoes",
  };

  const fullHp = calculateDamage({
    attacker: fireUser,
    defender: neutralTarget,
    move: eruption,
    attackerState: neutralState,
    defenderState: neutralState,
    field: createField({ format: "singles" }),
  });
  const halfHp = calculateDamage({
    attacker: fireUser,
    defender: neutralTarget,
    move: eruption,
    attackerState: { ...neutralState, currentHpFraction: 0.5 },
    defenderState: neutralState,
    field: createField({ format: "singles" }),
  });
  const oneHp = calculateDamage({
    attacker: fireUser,
    defender: neutralTarget,
    move: eruption,
    attackerState: { ...neutralState, currentHpFraction: 1 / 155 },
    defenderState: neutralState,
    field: createField({ format: "singles" }),
  });
  const waterSpoutHalfHp = calculateDamage({
    attacker: waterUser,
    defender: neutralTarget,
    move: waterSpout,
    attackerState: { ...neutralState, currentHpFraction: 0.5 },
    defenderState: neutralState,
    field: createField({ format: "singles" }),
  });
  const dragonEnergyHalfHp = calculateDamage({
    attacker: dragonUser,
    defender: neutralTarget,
    move: dragonEnergy,
    attackerState: { ...neutralState, currentHpFraction: 0.5 },
    defenderState: neutralState,
    field: createField({ format: "singles" }),
  });

  assert.equal(fullHp.notes.includes("Eruption power 150"), true);
  assert.deepEqual([fullHp.minDamage, fullHp.maxDamage], [118, 141]);
  assert.equal(halfHp.notes.includes("Eruption power 75"), true);
  assert.deepEqual([halfHp.minDamage, halfHp.maxDamage], [60, 72]);
  assert.equal(oneHp.notes.includes("Eruption power 1"), true);
  assert.deepEqual([oneHp.minDamage, oneHp.maxDamage], [1, 3]);
  assert.equal(waterSpoutHalfHp.notes.includes("Water Spout power 75"), true);
  assert.deepEqual([waterSpoutHalfHp.minDamage, waterSpoutHalfHp.maxDamage], [60, 72]);
  assert.equal(dragonEnergyHalfHp.notes.includes("Dragon Energy power 75"), true);
  assert.deepEqual([dragonEnergyHalfHp.minDamage, dragonEnergyHalfHp.maxDamage], [60, 72]);
});

test("uses current defender HP for KO calculations while keeping damage percent at max HP", () => {
  const thunderbolt = { id: "thunderbolt", name: "Thunderbolt", type: "Electric", category: "Special", basePower: 90 };
  const result = calculateDamage({
    attacker: pikachu,
    defender: squirtle,
    move: thunderbolt,
    attackerState: neutralState,
    defenderState: { ...neutralState, currentHpFraction: 0.5 },
  });

  assert.deepEqual([result.minPercent, result.maxPercent], [72.2, 87.3]);
  assert.equal(result.defenderHp, 119);
  assert.equal(result.defenderCurrentHp, 60);
  assert.equal(result.ko.text, "guaranteed OHKO");
});

test("applies Tera STAB and defender typing", () => {
  const firePunch = { id: "firepunch", name: "Fire Punch", type: "Fire", category: "Physical", basePower: 75 };
  const attacker = { id: "grassattacker", name: "Grassattacker", types: ["Grass"], baseStats: { hp: 80, atk: 120, def: 80, spa: 80, spd: 80, spe: 50 } };
  const target = { id: "fireflyingtarget", name: "Fireflyingtarget", types: ["Fire", "Flying"], baseStats: { hp: 80, atk: 80, def: 80, spa: 80, spd: 80, spe: 50 } };
  const noTera = calculateDamage({ attacker, defender: target, move: firePunch, attackerState: neutralState, defenderState: neutralState });
  const teraAttacker = calculateDamage({ attacker, defender: target, move: firePunch, attackerState: { ...neutralState, teraType: "Fire" }, defenderState: neutralState });
  const adaptableTeraAttacker = calculateDamage({ attacker, defender: target, move: firePunch, attackerState: { ...neutralState, teraType: "Fire", ability: { id: "adaptability", name: "Adaptability" } }, defenderState: neutralState });
  const teraDefender = calculateDamage({ attacker: { ...attacker, types: ["Ground"] }, defender: target, move: { ...firePunch, type: "Ground", id: "earthquake", name: "Earthquake", basePower: 100 }, attackerState: neutralState, defenderState: { ...neutralState, teraType: "Fire" } });

  assert.equal(teraAttacker.notes.includes("Tera (Fire)"), true);
  assert.equal(teraAttacker.maxDamage > noTera.maxDamage, true);
  assert.equal(adaptableTeraAttacker.maxDamage > teraAttacker.maxDamage, true);
  assert.equal(teraDefender.typeMultiplier, 2);
  assert.equal(teraDefender.notes.includes("Tera (Fire)"), true);
});

test("preserves Adaptability across all Tera STAB cases", () => {
  const attacker = {
    id: "adaptabilityuser",
    name: "Adaptabilityuser",
    types: ["Fire"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 100, spd: 80, spe: 50 },
  };
  const defender = {
    id: "adaptabilitytarget",
    name: "Adaptabilitytarget",
    types: ["Normal"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 80, spd: 100, spe: 50 },
  };
  const flamethrower = {
    id: "flamethrower",
    name: "Flamethrower",
    type: "Fire",
    category: "Special",
    basePower: 90,
  };
  const adaptability = { id: "adaptability", name: "Adaptability" };
  const originalType = calculateDamage({
    attacker,
    defender,
    move: flamethrower,
    attackerState: { ...neutralState, ability: adaptability },
    defenderState: neutralState,
  });
  const sameTypeTera = calculateDamage({
    attacker,
    defender,
    move: flamethrower,
    attackerState: { ...neutralState, ability: adaptability, teraType: "Fire" },
    defenderState: neutralState,
  });
  const differentTypeTera = calculateDamage({
    attacker,
    defender,
    move: flamethrower,
    attackerState: { ...neutralState, ability: adaptability, teraType: "Water" },
    defenderState: neutralState,
  });

  assert.equal(sameTypeTera.maxDamage > originalType.maxDamage, true);
  assert.deepEqual(differentTypeTera.rolls, originalType.rolls);
});

test("supports Tera Blast with Tera typing and the stronger offensive stat", () => {
  const attacker = { id: "terablastuser", name: "Terablastuser", types: ["Normal"], baseStats: { hp: 80, atk: 120, def: 80, spa: 80, spd: 80, spe: 50 } };
  const defender = { ...squirtle, types: ["Normal"] };
  const teraBlast = { id: "terablast", name: "Tera Blast", type: "Normal", category: "Special", basePower: 80 };
  const normal = calculateDamage({ attacker, defender, move: teraBlast, attackerState: neutralState, defenderState: neutralState });
  const tera = calculateDamage({ attacker, defender, move: teraBlast, attackerState: { ...neutralState, teraType: "Fighting" }, defenderState: neutralState });

  assert.equal(normal.supported, true);
  assert.equal(tera.supported, true);
  assert.equal(tera.notes.includes("Tera (Fighting)"), true);
  assert.equal(tera.notes.includes("Tera Blast is Fighting type"), true);
  assert.equal(tera.maxDamage > normal.maxDamage, true);
});

test("applies combined Pledge base power and forced STAB", () => {
  const neutralUser = {
    id: "neutraluser",
    name: "Neutraluser",
    types: ["Normal"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 120, spd: 80, spe: 50 },
  };
  const fireUser = {
    id: "fireuser",
    name: "Fireuser",
    types: ["Fire"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 120, spd: 80, spe: 50 },
  };
  const neutralTarget = {
    id: "neutraltarget",
    name: "Neutraltarget",
    types: ["Normal"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 80, spd: 80, spe: 50 },
  };
  const firePledge = {
    id: "firepledge",
    name: "Fire Pledge",
    type: "Fire",
    category: "Special",
    basePower: 80,
  };
  const waterPledge = {
    id: "waterpledge",
    name: "Water Pledge",
    type: "Water",
    category: "Special",
    basePower: 80,
  };

  const normalFirePledge = calculateDamage({
    attacker: neutralUser,
    defender: neutralTarget,
    move: firePledge,
    attackerState: neutralState,
    defenderState: neutralState,
  });
  const combinedFirePledge = calculateDamage({
    attacker: neutralUser,
    defender: neutralTarget,
    move: firePledge,
    attackerState: neutralState,
    defenderState: neutralState,
    field: createField({ pledgeCombo: true }),
  });
  const normalWaterPledge = calculateDamage({
    attacker: fireUser,
    defender: neutralTarget,
    move: waterPledge,
    attackerState: neutralState,
    defenderState: neutralState,
  });
  const combinedWaterPledge = calculateDamage({
    attacker: fireUser,
    defender: neutralTarget,
    move: waterPledge,
    attackerState: neutralState,
    defenderState: neutralState,
    field: createField({ pledgeCombo: true }),
  });

  assert.equal(combinedFirePledge.notes.includes("Fire Pledge power 150"), true);
  assert.equal(combinedFirePledge.notes.includes("Pledge combo STAB"), true);
  assert.equal(combinedFirePledge.maxDamage > normalFirePledge.maxDamage, true);
  assert.equal(combinedWaterPledge.notes.includes("Water Pledge power 150"), true);
  assert.equal(combinedWaterPledge.notes.includes("Pledge combo STAB"), true);
  assert.equal(combinedWaterPledge.maxDamage > normalWaterPledge.maxDamage, true);
});

test("applies resist berries to matching super-effective damage", () => {
  const thunderbolt = {
    id: "thunderbolt",
    name: "Thunderbolt",
    type: "Electric",
    category: "Special",
    basePower: 90,
  };
  const waterGun = {
    id: "watergun",
    name: "Water Gun",
    type: "Water",
    category: "Special",
    basePower: 40,
  };
  const quickAttack = {
    id: "quickattack",
    name: "Quick Attack",
    type: "Normal",
    category: "Physical",
    basePower: 40,
  };

  const noBerry = calculateDamage({
    attacker: pikachu,
    defender: squirtle,
    move: thunderbolt,
    attackerState: neutralState,
    defenderState: neutralState,
  });
  const wacanBerry = calculateDamage({
    attacker: pikachu,
    defender: squirtle,
    move: thunderbolt,
    attackerState: neutralState,
    defenderState: { ...neutralState, item: { id: "wacanberry", name: "Wacan Berry" } },
  });
  const neutralPasshoBerry = calculateDamage({
    attacker: pikachu,
    defender: squirtle,
    move: waterGun,
    attackerState: neutralState,
    defenderState: { ...neutralState, item: { id: "passhoberry", name: "Passho Berry" } },
  });
  const neutralWaterGun = calculateDamage({
    attacker: pikachu,
    defender: squirtle,
    move: waterGun,
    attackerState: neutralState,
    defenderState: neutralState,
  });
  const chilanBerry = calculateDamage({
    attacker: pikachu,
    defender: squirtle,
    move: quickAttack,
    attackerState: neutralState,
    defenderState: { ...neutralState, item: { id: "chilanberry", name: "Chilan Berry" } },
  });
  const noChilan = calculateDamage({
    attacker: pikachu,
    defender: squirtle,
    move: quickAttack,
    attackerState: neutralState,
    defenderState: neutralState,
  });

  assert.equal(wacanBerry.notes.includes("Wacan Berry"), true);
  assert.deepEqual([wacanBerry.minDamage, wacanBerry.maxDamage], [43, 52]);
  assert.equal(wacanBerry.maxDamage < noBerry.maxDamage, true);
  assert.equal(neutralPasshoBerry.notes.includes("Passho Berry"), false);
  assert.deepEqual(
    [neutralPasshoBerry.minDamage, neutralPasshoBerry.maxDamage],
    [neutralWaterGun.minDamage, neutralWaterGun.maxDamage],
  );
  assert.equal(chilanBerry.notes.includes("Chilan Berry"), true);
  assert.equal(chilanBerry.maxDamage < noChilan.maxDamage, true);
});

test("applies type-specific offensive ability multipliers", () => {
  const thunderbolt = {
    id: "thunderbolt",
    name: "Thunderbolt",
    type: "Electric",
    category: "Special",
    basePower: 90,
  };
  const dragonClaw = {
    id: "dragonclaw",
    name: "Dragon Claw",
    type: "Dragon",
    category: "Physical",
    basePower: 80,
  };
  const ironTail = {
    id: "irontail",
    name: "Iron Tail",
    type: "Steel",
    category: "Physical",
    basePower: 100,
  };
  const rockSlide = {
    id: "rockslide",
    name: "Rock Slide",
    type: "Rock",
    category: "Physical",
    basePower: 75,
  };
  const quickAttack = {
    id: "quickattack",
    name: "Quick Attack",
    type: "Normal",
    category: "Physical",
    basePower: 40,
  };

  const transistor = calculateDamage({
    attacker: pikachu,
    defender: squirtle,
    move: thunderbolt,
    attackerState: { ...neutralState, ability: { id: "transistor", name: "Transistor" } },
    defenderState: neutralState,
  });
  const noTransistor = calculateDamage({
    attacker: pikachu,
    defender: squirtle,
    move: thunderbolt,
    attackerState: neutralState,
    defenderState: neutralState,
  });
  const dragonsMaw = calculateDamage({
    attacker: pikachu,
    defender: squirtle,
    move: dragonClaw,
    attackerState: { ...neutralState, ability: { id: "dragonsmaw", name: "Dragon's Maw" } },
    defenderState: neutralState,
  });
  const steelworker = calculateDamage({
    attacker: pikachu,
    defender: squirtle,
    move: ironTail,
    attackerState: { ...neutralState, ability: { id: "steelworker", name: "Steelworker" } },
    defenderState: neutralState,
  });
  const rockyPayload = calculateDamage({
    attacker: pikachu,
    defender: squirtle,
    move: rockSlide,
    attackerState: { ...neutralState, ability: { id: "rockypayload", name: "Rocky Payload" } },
    defenderState: neutralState,
  });
  const nonMatching = calculateDamage({
    attacker: pikachu,
    defender: squirtle,
    move: quickAttack,
    attackerState: { ...neutralState, ability: { id: "steelworker", name: "Steelworker" } },
    defenderState: neutralState,
  });
  const normalNoAbility = calculateDamage({
    attacker: pikachu,
    defender: squirtle,
    move: quickAttack,
    attackerState: neutralState,
    defenderState: neutralState,
  });

  assert.equal(transistor.notes.includes("Transistor"), true);
  assert.equal(transistor.maxDamage > noTransistor.maxDamage, true);
  assert.equal(dragonsMaw.notes.includes("Dragon's Maw"), true);
  assert.equal(steelworker.notes.includes("Steelworker"), true);
  assert.equal(rockyPayload.notes.includes("Rocky Payload"), true);
  assert.deepEqual([nonMatching.minDamage, nonMatching.maxDamage], [normalNoAbility.minDamage, normalNoAbility.maxDamage]);
});

test("applies move-flag offensive ability multipliers", () => {
  const cases = [
    [
      "Iron Fist",
      { id: "ironfist", name: "Iron Fist" },
      { id: "thunderpunch", name: "Thunder Punch", type: "Electric", category: "Physical", basePower: 75, flags: { punch: 1 } },
    ],
    [
      "Strong Jaw",
      { id: "strongjaw", name: "Strong Jaw" },
      { id: "crunch", name: "Crunch", type: "Dark", category: "Physical", basePower: 80, flags: { bite: 1 } },
    ],
    [
      "Sharpness",
      { id: "sharpness", name: "Sharpness" },
      { id: "razorleaf", name: "Razor Leaf", type: "Grass", category: "Physical", basePower: 55, flags: { slicing: 1 } },
    ],
    [
      "Tough Claws",
      { id: "toughclaws", name: "Tough Claws" },
      { id: "scratch", name: "Scratch", type: "Normal", category: "Physical", basePower: 40, flags: { contact: 1 } },
    ],
    [
      "Mega Launcher",
      { id: "megalauncher", name: "Mega Launcher" },
      { id: "aurasphere", name: "Aura Sphere", type: "Fighting", category: "Special", basePower: 80, flags: { pulse: 1 } },
    ],
    [
      "Reckless",
      { id: "reckless", name: "Reckless" },
      { id: "flareblitz", name: "Flare Blitz", type: "Fire", category: "Physical", basePower: 120, flags: { contact: 1 }, recoil: [33, 100] },
    ],
  ];

  for (const [label, ability, move] of cases) {
    const boosted = calculateDamage({
      attacker: pikachu,
      defender: squirtle,
      move,
      attackerState: { ...neutralState, ability },
      defenderState: neutralState,
    });
    const neutral = calculateDamage({
      attacker: pikachu,
      defender: squirtle,
      move,
      attackerState: neutralState,
      defenderState: neutralState,
    });

    assert.equal(boosted.notes.includes(label), true, label);
    assert.equal(boosted.maxDamage > neutral.maxDamage, true, label);
  }

  const nonMatching = calculateDamage({
    attacker: pikachu,
    defender: squirtle,
    move: { id: "quickattack", name: "Quick Attack", type: "Normal", category: "Physical", basePower: 40, flags: {} },
    attackerState: { ...neutralState, ability: { id: "ironfist", name: "Iron Fist" } },
    defenderState: neutralState,
  });
  assert.equal(nonMatching.notes.includes("Iron Fist"), false);
});

test("applies Sniper and critical-hit blocking abilities", () => {
  const thunderbolt = {
    id: "thunderbolt",
    name: "Thunderbolt",
    type: "Electric",
    category: "Special",
    basePower: 90,
  };

  const normal = calculateDamage({
    attacker: pikachu,
    defender: squirtle,
    move: thunderbolt,
    attackerState: neutralState,
    defenderState: neutralState,
  });
  const critical = calculateDamage({
    attacker: pikachu,
    defender: squirtle,
    move: thunderbolt,
    attackerState: neutralState,
    defenderState: neutralState,
    critical: true,
  });
  const sniper = calculateDamage({
    attacker: pikachu,
    defender: squirtle,
    move: thunderbolt,
    attackerState: { ...neutralState, ability: { id: "sniper", name: "Sniper" } },
    defenderState: neutralState,
    critical: true,
  });
  const battleArmor = calculateDamage({
    attacker: pikachu,
    defender: squirtle,
    move: thunderbolt,
    attackerState: neutralState,
    defenderState: { ...neutralState, ability: { id: "battlearmor", name: "Battle Armor" } },
    critical: true,
  });
  const shellArmor = calculateDamage({
    attacker: pikachu,
    defender: squirtle,
    move: thunderbolt,
    attackerState: neutralState,
    defenderState: { ...neutralState, ability: { id: "shellarmor", name: "Shell Armor" } },
    critical: true,
  });

  assert.equal(critical.maxDamage > normal.maxDamage, true);
  assert.equal(sniper.maxDamage > critical.maxDamage, true);
  assert.deepEqual([battleArmor.minDamage, battleArmor.maxDamage], [normal.minDamage, normal.maxDamage]);
  assert.deepEqual([shellArmor.minDamage, shellArmor.maxDamage], [normal.minDamage, normal.maxDamage]);
});

test("critical hits ignore harmful attacker stages and helpful defender stages", () => {
  const thunderbolt = {
    id: "thunderbolt",
    name: "Thunderbolt",
    type: "Electric",
    category: "Special",
    basePower: 90,
  };
  const neutralCritical = calculateDamage({
    attacker: pikachu,
    defender: squirtle,
    move: thunderbolt,
    attackerState: neutralState,
    defenderState: neutralState,
    critical: true,
  });
  const attackerDropped = calculateDamage({
    attacker: pikachu,
    defender: squirtle,
    move: thunderbolt,
    attackerState: { ...neutralState, stages: { ...neutralState.stages, spa: -6 } },
    defenderState: neutralState,
    critical: true,
  });
  const defenderBoosted = calculateDamage({
    attacker: pikachu,
    defender: squirtle,
    move: thunderbolt,
    attackerState: neutralState,
    defenderState: { ...neutralState, stages: { ...neutralState.stages, spd: 6 } },
    critical: true,
  });
  const attackerBoosted = calculateDamage({
    attacker: pikachu,
    defender: squirtle,
    move: thunderbolt,
    attackerState: { ...neutralState, stages: { ...neutralState.stages, spa: 2 } },
    defenderState: neutralState,
    critical: true,
  });

  assert.deepEqual(
    [attackerDropped.minDamage, attackerDropped.maxDamage],
    [neutralCritical.minDamage, neutralCritical.maxDamage],
  );
  assert.deepEqual(
    [defenderBoosted.minDamage, defenderBoosted.maxDamage],
    [neutralCritical.minDamage, neutralCritical.maxDamage],
  );
  assert.equal(attackerBoosted.maxDamage > neutralCritical.maxDamage, true);
});

test("applies super-effective damage reduction abilities", () => {
  const thunderbolt = {
    id: "thunderbolt",
    name: "Thunderbolt",
    type: "Electric",
    category: "Special",
    basePower: 90,
  };
  const waterGun = {
    id: "watergun",
    name: "Water Gun",
    type: "Water",
    category: "Special",
    basePower: 40,
  };

  const superEffective = calculateDamage({
    attacker: pikachu,
    defender: squirtle,
    move: thunderbolt,
    attackerState: neutralState,
    defenderState: neutralState,
  });
  const prismArmor = calculateDamage({
    attacker: pikachu,
    defender: squirtle,
    move: thunderbolt,
    attackerState: neutralState,
    defenderState: { ...neutralState, ability: { id: "prismarmor", name: "Prism Armor" } },
  });
  const solidRock = calculateDamage({
    attacker: pikachu,
    defender: squirtle,
    move: thunderbolt,
    attackerState: neutralState,
    defenderState: { ...neutralState, ability: { id: "solidrock", name: "Solid Rock" } },
  });
  const neutral = calculateDamage({
    attacker: pikachu,
    defender: squirtle,
    move: waterGun,
    attackerState: neutralState,
    defenderState: neutralState,
  });
  const neutralPrismArmor = calculateDamage({
    attacker: pikachu,
    defender: squirtle,
    move: waterGun,
    attackerState: neutralState,
    defenderState: { ...neutralState, ability: { id: "prismarmor", name: "Prism Armor" } },
  });

  assert.equal(prismArmor.notes.includes("Prism Armor"), true);
  assert.equal(solidRock.notes.includes("Solid Rock"), true);
  assert.equal(prismArmor.maxDamage < superEffective.maxDamage, true);
  assert.equal(solidRock.maxDamage < superEffective.maxDamage, true);
  assert.deepEqual([neutralPrismArmor.minDamage, neutralPrismArmor.maxDamage], [neutral.minDamage, neutral.maxDamage]);
});

test("lets Moongeist Beam and Sunsteel Strike ignore defensive abilities", () => {
  const ghostUser = {
    id: "ghostuser",
    name: "Ghostuser",
    types: ["Ghost"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 120, spd: 80, spe: 50 },
  };
  const steelUser = {
    id: "steeluser",
    name: "Steeluser",
    types: ["Steel"],
    baseStats: { hp: 80, atk: 120, def: 80, spa: 80, spd: 80, spe: 50 },
  };
  const ghostTarget = {
    id: "ghosttarget",
    name: "Ghosttarget",
    types: ["Ghost"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 80, spd: 80, spe: 50 },
  };
  const rockTarget = {
    id: "rocktarget",
    name: "Rocktarget",
    types: ["Rock"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 80, spd: 80, spe: 50 },
  };
  const moongeistBeam = {
    id: "moongeistbeam",
    name: "Moongeist Beam",
    type: "Ghost",
    category: "Special",
    basePower: 100,
    ignoreAbility: true,
  };
  const shadowBall = {
    id: "shadowball",
    name: "Shadow Ball",
    type: "Ghost",
    category: "Special",
    basePower: 100,
  };
  const sunsteelStrike = {
    id: "sunsteelstrike",
    name: "Sunsteel Strike",
    type: "Steel",
    category: "Physical",
    basePower: 100,
    ignoreAbility: true,
  };
  const ironHead = {
    id: "ironhead",
    name: "Iron Head",
    type: "Steel",
    category: "Physical",
    basePower: 100,
  };

  const moongeist = calculateDamage({
    attacker: ghostUser,
    defender: ghostTarget,
    move: moongeistBeam,
    attackerState: neutralState,
    defenderState: { ...neutralState, ability: { id: "prismarmor", name: "Prism Armor" } },
  });
  const shadowBallPrismArmor = calculateDamage({
    attacker: ghostUser,
    defender: ghostTarget,
    move: shadowBall,
    attackerState: neutralState,
    defenderState: { ...neutralState, ability: { id: "prismarmor", name: "Prism Armor" } },
  });
  const shadowBallNoAbility = calculateDamage({
    attacker: ghostUser,
    defender: ghostTarget,
    move: shadowBall,
    attackerState: neutralState,
    defenderState: neutralState,
  });
  const sunsteel = calculateDamage({
    attacker: steelUser,
    defender: rockTarget,
    move: sunsteelStrike,
    attackerState: neutralState,
    defenderState: { ...neutralState, ability: { id: "solidrock", name: "Solid Rock" } },
  });
  const ironHeadSolidRock = calculateDamage({
    attacker: steelUser,
    defender: rockTarget,
    move: ironHead,
    attackerState: neutralState,
    defenderState: { ...neutralState, ability: { id: "solidrock", name: "Solid Rock" } },
  });
  const ironHeadNoAbility = calculateDamage({
    attacker: steelUser,
    defender: rockTarget,
    move: ironHead,
    attackerState: neutralState,
    defenderState: neutralState,
  });

  assert.equal(shadowBallPrismArmor.notes.includes("Prism Armor"), true);
  assert.deepEqual(moongeist.rolls, shadowBallNoAbility.rolls);
  assert.equal(moongeist.notes.includes("Prism Armor"), false);
  assert.equal(ironHeadSolidRock.notes.includes("Solid Rock"), true);
  assert.deepEqual(sunsteel.rolls, ironHeadNoAbility.rolls);
  assert.equal(sunsteel.notes.includes("Solid Rock"), false);
});

test("boosts Collision Course and Electro Drift only when super effective", () => {
  const fighter = {
    id: "fighter",
    name: "Fighter",
    types: ["Fighting"],
    baseStats: { hp: 80, atk: 120, def: 80, spa: 80, spd: 80, spe: 50 },
  };
  const electricUser = {
    id: "electricuser",
    name: "Electricuser",
    types: ["Electric"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 120, spd: 80, spe: 50 },
  };
  const normalTarget = {
    id: "normaltarget",
    name: "Normaltarget",
    types: ["Normal"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 80, spd: 80, spe: 50 },
  };
  const waterTarget = {
    id: "watertarget",
    name: "Watertarget",
    types: ["Water"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 80, spd: 80, spe: 50 },
  };
  const electricTarget = {
    id: "electrictarget",
    name: "Electrictarget",
    types: ["Electric"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 80, spd: 80, spe: 50 },
  };
  const collisionCourse = {
    id: "collisioncourse",
    name: "Collision Course",
    type: "Fighting",
    category: "Physical",
    basePower: 100,
  };
  const fightingMove = {
    id: "fightingmove",
    name: "Fighting Move",
    type: "Fighting",
    category: "Physical",
    basePower: 100,
  };
  const electroDrift = {
    id: "electrodrift",
    name: "Electro Drift",
    type: "Electric",
    category: "Special",
    basePower: 100,
  };
  const electricMove = {
    id: "electricmove",
    name: "Electric Move",
    type: "Electric",
    category: "Special",
    basePower: 100,
  };

  const boostedCollision = calculateDamage({
    attacker: fighter,
    defender: normalTarget,
    move: collisionCourse,
    attackerState: neutralState,
    defenderState: neutralState,
  });
  const regularFighting = calculateDamage({
    attacker: fighter,
    defender: normalTarget,
    move: fightingMove,
    attackerState: neutralState,
    defenderState: neutralState,
  });
  const neutralCollision = calculateDamage({
    attacker: fighter,
    defender: waterTarget,
    move: collisionCourse,
    attackerState: neutralState,
    defenderState: neutralState,
  });
  const neutralFighting = calculateDamage({
    attacker: fighter,
    defender: waterTarget,
    move: fightingMove,
    attackerState: neutralState,
    defenderState: neutralState,
  });
  const boostedElectroDrift = calculateDamage({
    attacker: electricUser,
    defender: waterTarget,
    move: electroDrift,
    attackerState: neutralState,
    defenderState: neutralState,
  });
  const regularElectric = calculateDamage({
    attacker: electricUser,
    defender: waterTarget,
    move: electricMove,
    attackerState: neutralState,
    defenderState: neutralState,
  });
  const neutralElectroDrift = calculateDamage({
    attacker: electricUser,
    defender: electricTarget,
    move: electroDrift,
    attackerState: neutralState,
    defenderState: neutralState,
  });
  const neutralElectric = calculateDamage({
    attacker: electricUser,
    defender: electricTarget,
    move: electricMove,
    attackerState: neutralState,
    defenderState: neutralState,
  });

  assert.equal(boostedCollision.notes.includes("Collision Course super-effective boost"), true);
  assert.equal(boostedCollision.maxDamage > regularFighting.maxDamage, true);
  assert.deepEqual(neutralCollision.rolls, neutralFighting.rolls);
  assert.equal(boostedElectroDrift.notes.includes("Electro Drift super-effective boost"), true);
  assert.equal(boostedElectroDrift.maxDamage > regularElectric.maxDamage, true);
  assert.deepEqual(neutralElectroDrift.rolls, neutralElectric.rolls);
});

test("uses Showdown baseline power for unavailable move-history state moves", () => {
  const historyUser = {
    id: "historyuser",
    name: "Historyuser",
    types: ["Ghost", "Normal", "Fire", "Dark", "Bug", "Ice", "Rock", "Ground"],
    baseStats: { hp: 80, atk: 120, def: 80, spa: 120, spd: 80, spe: 50 },
  };
  const target = {
    id: "historytarget",
    name: "Historytarget",
    types: ["Electric"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 80, spd: 80, spe: 50 },
  };
  const historyMoves = [
    ["Echoed Voice", "echoedvoice", "Normal", "Special", 40],
    ["Fury Cutter", "furycutter", "Bug", "Physical", 40],
    ["Ice Ball", "iceball", "Ice", "Physical", 30],
    ["Retaliate", "retaliate", "Normal", "Physical", 70],
    ["Rollout", "rollout", "Rock", "Physical", 30],
  ];

  for (const [name, id, type, category, basePower] of historyMoves) {
    const move = { id, name, type, category, basePower };
    const baseline = { id: `${id}baseline`, name: `${name} Baseline`, type, category, basePower };
    const result = calculateDamage({
      attacker: historyUser,
      defender: target,
      move,
      attackerState: neutralState,
      defenderState: neutralState,
    });
    const expected = calculateDamage({
      attacker: historyUser,
      defender: target,
      move: baseline,
      attackerState: neutralState,
      defenderState: neutralState,
    });

    assert.deepEqual(result.rolls, expected.rolls, name);
    assert.equal(result.notes.includes(`${name} baseline power ${basePower}`), true, name);
  }
});

test("uses Showdown baseline power for unavailable combo or target-state moves", () => {
  const contextUser = {
    id: "contextuser",
    name: "Contextuser",
    types: ["Normal", "Electric", "Fire", "Flying", "Dragon"],
    baseStats: { hp: 80, atk: 120, def: 80, spa: 120, spd: 80, spe: 50 },
  };
  const target = {
    id: "contexttarget",
    name: "Contexttarget",
    types: ["Normal"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 80, spd: 80, spe: 50 },
  };
  const contextMoves = [
    ["Fusion Bolt", "fusionbolt", "Electric", "Physical", 100],
    ["Fusion Flare", "fusionflare", "Fire", "Special", 100],
    ["Gust", "gust", "Flying", "Special", 40],
    ["Twister", "twister", "Dragon", "Special", 40, "allAdjacentFoes"],
  ];

  for (const [name, id, type, category, basePower, targetKind] of contextMoves) {
    const move = { id, name, type, category, basePower, target: targetKind };
    const baseline = { id: `${id}baseline`, name: `${name} Baseline`, type, category, basePower, target: targetKind };
    const result = calculateDamage({
      attacker: contextUser,
      defender: target,
      move,
      attackerState: neutralState,
      defenderState: neutralState,
    });
    const expected = calculateDamage({
      attacker: contextUser,
      defender: target,
      move: baseline,
      attackerState: neutralState,
      defenderState: neutralState,
    });

    assert.deepEqual(result.rolls, expected.rolls, name);
    assert.equal(result.notes.includes(`${name} baseline power ${basePower}`), true, name);
  }
});

test("scales Low Kick and Grass Knot power from target weight", () => {
  const physicalUser = {
    id: "physicaluser",
    name: "Physicaluser",
    types: ["Fighting"],
    baseStats: { hp: 80, atk: 120, def: 80, spa: 80, spd: 80, spe: 50 },
  };
  const specialUser = {
    id: "specialuser",
    name: "Specialuser",
    types: ["Grass"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 120, spd: 80, spe: 50 },
  };
  const lowKick = {
    id: "lowkick",
    name: "Low Kick",
    type: "Fighting",
    category: "Physical",
    basePower: 0,
  };
  const grassKnot = {
    id: "grassknot",
    name: "Grass Knot",
    type: "Grass",
    category: "Special",
    basePower: 0,
  };
  const weightCases = [
    [9.9, 20],
    [10, 40],
    [24.9, 40],
    [25, 60],
    [49.9, 60],
    [50, 80],
    [99.9, 80],
    [100, 100],
    [199.9, 100],
    [200, 120],
  ];

  for (const [weightkg, expectedPower] of weightCases) {
    const defender = {
      id: `target${weightkg}`,
      name: `Target ${weightkg}`,
      types: ["Normal"],
      weightkg,
      baseStats: { hp: 80, atk: 80, def: 80, spa: 80, spd: 80, spe: 50 },
    };
    const lowKickResult = calculateDamage({
      attacker: physicalUser,
      defender,
      move: lowKick,
      attackerState: neutralState,
      defenderState: neutralState,
    });
    const grassKnotResult = calculateDamage({
      attacker: specialUser,
      defender,
      move: grassKnot,
      attackerState: neutralState,
      defenderState: neutralState,
    });

    assert.equal(lowKickResult.notes.includes(`Low Kick power ${expectedPower}`), true, `Low Kick ${weightkg}`);
    assert.equal(grassKnotResult.notes.includes(`Grass Knot power ${expectedPower}`), true, `Grass Knot ${weightkg}`);
  }
});

test("scales Heavy Slam and Heat Crash power from user-versus-target weight", () => {
  const attacker = {
    id: "weightuser",
    name: "Weightuser",
    types: ["Steel", "Fire"],
    weightkg: 100,
    baseStats: { hp: 80, atk: 120, def: 80, spa: 80, spd: 80, spe: 50 },
  };
  const heavySlam = {
    id: "heavyslam",
    name: "Heavy Slam",
    type: "Steel",
    category: "Physical",
    basePower: 0,
  };
  const heatCrash = {
    id: "heatcrash",
    name: "Heat Crash",
    type: "Fire",
    category: "Physical",
    basePower: 0,
  };
  const weightCases = [
    [20, 120],
    [25, 100],
    [33.3, 80],
    [50, 60],
    [50.1, 40],
  ];

  for (const [weightkg, expectedPower] of weightCases) {
    const defender = {
      id: `ratio${weightkg}`,
      name: `Ratio ${weightkg}`,
      types: ["Normal"],
      weightkg,
      baseStats: { hp: 80, atk: 80, def: 80, spa: 80, spd: 80, spe: 50 },
    };
    const heavySlamResult = calculateDamage({
      attacker,
      defender,
      move: heavySlam,
      attackerState: neutralState,
      defenderState: neutralState,
    });
    const heatCrashResult = calculateDamage({
      attacker,
      defender,
      move: heatCrash,
      attackerState: neutralState,
      defenderState: neutralState,
    });

    assert.equal(heavySlamResult.notes.includes(`Heavy Slam power ${expectedPower}`), true, `Heavy Slam ${weightkg}`);
    assert.equal(heatCrashResult.notes.includes(`Heat Crash power ${expectedPower}`), true, `Heat Crash ${weightkg}`);
  }
});

test("doubles displayed damage for fixed two-hit moves", () => {
  const twoHitUser = {
    id: "twohituser",
    name: "Twohituser",
    types: ["Flying", "Psychic", "Dragon", "Ground", "Normal", "Steel", "Fighting", "Bug"],
    baseStats: { hp: 80, atk: 120, def: 80, spa: 120, spd: 80, spe: 50 },
  };
  const target = {
    id: "twohittarget",
    name: "Twohittarget",
    types: ["Normal"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 80, spd: 80, spe: 50 },
  };
  const twoHitMoves = [
    ["Dual Wingbeat", "dualwingbeat", "Flying", "Physical", 40],
    ["Twin Beam", "twinbeam", "Psychic", "Special", 40],
    ["Dragon Darts", "dragondarts", "Dragon", "Physical", 50],
    ["Bonemerang", "bonemerang", "Ground", "Physical", 50],
    ["Double Hit", "doublehit", "Normal", "Physical", 35],
    ["Double Iron Bash", "doubleironbash", "Steel", "Physical", 60],
    ["Double Kick", "doublekick", "Fighting", "Physical", 30],
    ["Dual Chop", "dualchop", "Dragon", "Physical", 40],
    ["Gear Grind", "geargrind", "Steel", "Physical", 50],
    ["Tachyon Cutter", "tachyoncutter", "Steel", "Special", 50],
    ["Twineedle", "twineedle", "Bug", "Physical", 25],
  ];

  for (const [name, id, type, category, basePower] of twoHitMoves) {
    const move = { id, name, type, category, basePower, multihit: 2 };
    const singleHit = { id: `${id}single`, name: `${name} Single`, type, category, basePower };
    const result = calculateDamage({
      attacker: twoHitUser,
      defender: target,
      move,
      attackerState: neutralState,
      defenderState: neutralState,
    });
    const expectedSingleHit = calculateDamage({
      attacker: twoHitUser,
      defender: target,
      move: singleHit,
      attackerState: neutralState,
      defenderState: neutralState,
    });

    assert.deepEqual([result.minDamage, result.maxDamage], [expectedSingleHit.minDamage * 2, expectedSingleHit.maxDamage * 2], name);
    assert.equal(result.notes.includes(`${name} hits 2 times`), true, name);
  }
});

test("uses independent damage rolls for fixed multi-hit KO chances", () => {
  const attacker = {
    id: "twohituser",
    name: "Twohituser",
    types: ["Normal"],
    baseStats: { hp: 80, atk: 120, def: 80, spa: 80, spd: 80, spe: 50 },
  };
  const defender = {
    id: "twohittarget",
    name: "Twohittarget",
    types: ["Normal"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 80, spd: 80, spe: 50 },
  };
  const singleHitMove = {
    id: "doublehitsingle",
    name: "Double Hit Single",
    type: "Normal",
    category: "Physical",
    basePower: 35,
  };
  const twoHitMove = { ...singleHitMove, id: "doublehit", name: "Double Hit", multihit: 2 };
  const singleHit = calculateDamage({
    attacker,
    defender,
    move: singleHitMove,
    attackerState: neutralState,
    defenderState: neutralState,
  });
  const targetHp = singleHit.minDamage + singleHit.maxDamage;
  const expectedChance = singleHit.rolls
    .flatMap((first) => singleHit.rolls.map((second) => first + second))
    .filter((damage) => damage >= targetHp).length / (16 * 16);
  const twoHit = calculateDamage({
    attacker,
    defender,
    move: twoHitMove,
    attackerState: neutralState,
    defenderState: { ...neutralState, currentHpFraction: targetHp / 155 },
  });

  assert.equal(twoHit.defenderCurrentHp, targetHp);
  assert.equal(twoHit.ko.chance, expectedChance);
});

test("sums successive-hit base-power damage", () => {
  const tripleHitUser = {
    id: "triplehituser",
    name: "Triplehituser",
    types: ["Ice", "Fighting"],
    baseStats: { hp: 80, atk: 120, def: 80, spa: 80, spd: 80, spe: 50 },
  };
  const target = {
    id: "triplehittarget",
    name: "Triplehittarget",
    types: ["Normal"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 80, spd: 80, spe: 50 },
  };
  const cases = [
    ["Triple Axel", "tripleaxel", "Ice", 20, [20, 40, 60]],
    ["Triple Kick", "triplekick", "Fighting", 10, [10, 20, 30]],
  ];

  for (const [name, id, type, basePower, hitPowers] of cases) {
    const move = { id, name, type, category: "Physical", basePower, multihit: 3, multiaccuracy: true };
    const result = calculateDamage({
      attacker: tripleHitUser,
      defender: target,
      move,
      attackerState: neutralState,
      defenderState: neutralState,
    });
    const singleResults = hitPowers.map((power) => calculateDamage({
      attacker: tripleHitUser,
      defender: target,
      move: { id: `${id}${power}`, name: `${name} ${power}`, type, category: "Physical", basePower: power },
      attackerState: neutralState,
      defenderState: neutralState,
    }));
    assert.deepEqual(
      [result.minDamage, result.maxDamage],
      [singleResults.reduce((total, entry) => total + entry.minDamage, 0), singleResults.reduce((total, entry) => total + entry.maxDamage, 0)],
      name,
    );
    assert.equal(result.notes.includes(`${name} hits 3 times at ${hitPowers.join("/")}`), true, name);
  }
});

test("partial Triple Axel and Triple Kick use only landed hit powers", () => {
  for (const [id, type, power] of [["tripleaxel", "Ice", 20], ["triplekick", "Fighting", 10]]) {
    const move = { id, name: id, type, category: "Physical", basePower: power, multihit: 3 };
    const hit = (count) => calculateDamage({ attacker: pikachu, defender: squirtle, move,
      attackerState: neutralState, defenderState: neutralState, moveOptions: { hitCount: count } });
    const first = hit(1);
    const second = hit(2);
    const third = hit(3);
    assert.equal(first.maxDamage < second.maxDamage, true, id);
    assert.equal(second.maxDamage < third.maxDamage, true, id);
    assert.match(first.notes.join(" "), /hits 1 time/);
  }
});

test("historical and outcome options alter only their own move power", () => {
  const damage = (id, type, basePower, moveOptions = {}, attackerState = neutralState) =>
    calculateDamage({ attacker: pikachu, defender: squirtle,
      move: { id, name: id, type, category: "Physical", basePower },
      attackerState, defenderState: neutralState, moveOptions });
  const cases = [
    ["lastrespects", "Ghost", 50, { faintedAllyCount: 2 }],
    ["ragefist", "Ghost", 50, { hitsReceived: 3 }],
    ["lashout", "Dark", 75, { conditionOverride: true }],
    ["stompingtantrum", "Ground", 75, { conditionOverride: true }],
    ["temperflare", "Fire", 75, { conditionOverride: true }],
    ["assurance", "Dark", 60, { conditionOverride: true }],
    ["avalanche", "Ice", 60, { conditionOverride: true }],
    ["round", "Normal", 60, { conditionOverride: true }],
    ["ficklebeam", "Dragon", 80, { allOut: true }],
  ];
  for (const [id, type, power, options] of cases) {
    assert.equal(damage(id, type, power, options).maxDamage > damage(id, type, power).maxDamage, true, id);
  }
  assert.equal(damage("spitup", "Normal", 0, { stockpileCount: 1 }).maxDamage <
    damage("spitup", "Normal", 0, { stockpileCount: 3 }).maxDamage, true);
  assert.match(damage("spitup", "Normal", 0, { stockpileCount: 0 }).reason, /fails without Stockpile/);
  assert.equal(damage("lastrespects", "Ghost", 50, {}, { ...neutralState, faintedAllyCount: 2 }).maxDamage,
    damage("lastrespects", "Ghost", 50, { faintedAllyCount: 2 }).maxDamage);
  assert.equal(damage("assurance", "Dark", 60, { targetMoved: true }).maxDamage,
    damage("assurance", "Dark", 60).maxDamage);
});

test("Beat Up uses the selected eligible hit count and identifies its estimate", () => {
  const move = { id: "beatup", name: "Beat Up", type: "Dark", category: "Physical", basePower: 0 };
  const hit = (beatUpPartyCount) => calculateDamage({ attacker: pikachu, defender: squirtle, move,
    attackerState: neutralState, defenderState: neutralState, moveOptions: { beatUpPartyCount } });
  assert.equal(hit(6).maxDamage > hit(1).maxDamage, true);
  assert.match(hit(1).notes.join(" "), /estimate.*base Attack/i);
});

test("Dig, Dive, and Minimize double final damage rolls rather than base power", () => {
  const species = { id: "neutral", name: "Neutral", types: ["Normal"], weightkg: 100,
    baseStats: { hp: 100, atk: 100, def: 100, spa: 100, spd: 100, spe: 100 } };
  const target = { ...species, id: "target", weightkg: 25 };
  for (const [id, power, category] of [
    ["earthquake", 100, "Physical"], ["surf", 90, "Special"],
    ["whirlpool", 35, "Special"], ["bodyslam", 85, "Physical"],
    ["dragonrush", 100, "Physical"], ["flyingpress", 100, "Physical"],
    ["supercellslam", 100, "Physical"], ["heatcrash", 1, "Physical"],
    ["heavyslam", 1, "Physical"],
  ]) {
    const move = { id, name: id, type: "Normal", category, basePower: power };
    const input = { attacker: species, defender: target, move,
      attackerState: neutralState, defenderState: neutralState };
    const normal = calculateDamage(input);
    const boosted = calculateDamage({ ...input, moveOptions: { conditionOverride: true } });
    assert.deepEqual(boosted.rolls, normal.rolls.map((roll) => roll * 2), id);
  }
  const surf = { id: "surf", name: "Surf", type: "Water", category: "Special", basePower: 90 };
  const normal = calculateDamage({ attacker: species, defender: species, move: surf,
    attackerState: neutralState, defenderState: neutralState });
  const diving = calculateDamage({ attacker: species, defender: species, move: surf,
    attackerState: neutralState, defenderState: neutralState,
    moveOptions: { conditionOverride: true } });
  assert.deepEqual([normal.minDamage, normal.maxDamage], [34, 41]);
  assert.deepEqual([diving.minDamage, diving.maxDamage], [68, 82]);
});

test("Dive damage and singles Light Screen cancel in one final rounding step", () => {
  const species = { id: "neutral", name: "Neutral", types: ["Normal"],
    baseStats: { hp: 100, atk: 100, def: 100, spa: 100, spd: 100, spe: 100 } };
  const move = { id: "surf", name: "Surf", type: "Water", category: "Special", basePower: 90 };
  for (const item of [null, { id: "lifeorb", name: "Life Orb" }]) {
    const input = { attacker: species, defender: species, move,
      attackerState: { ...neutralState, item }, defenderState: neutralState,
      field: createField({ format: "singles" }) };
    const baseline = calculateDamage(input);
    const screenedDive = calculateDamage({ ...input,
      field: createField({ format: "singles", defenderSide: { lightScreen: true } }),
      moveOptions: { conditionOverride: true } });
    assert.deepEqual(screenedDive.rolls, baseline.rolls, item?.id ?? "no item");
  }
});

test("Minimize damage follows weight power and actual Technician eligibility", () => {
  const user = { id: "heavy", name: "Heavy", types: ["Normal"], weightkg: 100,
    baseStats: { hp: 100, atk: 100, def: 100, spa: 100, spd: 100, spe: 100 } };
  const move = { id: "heatcrash", name: "Heat Crash", type: "Normal", category: "Physical", basePower: 1 };
  const hit = (weightkg, ability = null) => calculateDamage({ attacker: user,
    defender: { ...user, id: "target", weightkg }, move,
    attackerState: { ...neutralState, ability }, defenderState: neutralState,
    moveOptions: { conditionOverride: true } });
  assert.equal(hit(15).notes.includes("Technician"), false); // 120 BP from the weight ratio
  assert.equal(hit(40, { id: "technician", name: "Technician" }).notes.includes("Technician"), true); // 60 BP
  assert.equal(hit(15, { id: "technician", name: "Technician" }).notes.includes("Technician"), false);
});

test("Dragon Darts target split ignores Loaded Dice hit forcing", () => {
  const move = { id: "dragondarts", name: "Dragon Darts", type: "Dragon",
    category: "Physical", basePower: 50, multihit: 2 };
  const input = { attacker: pikachu, defender: squirtle, move,
    attackerState: { ...neutralState, item: { id: "loadeddice", name: "Loaded Dice" } },
    defenderState: neutralState };
  const one = calculateDamage({ ...input, moveOptions: { hitCount: 1 } });
  const two = calculateDamage({ ...input, moveOptions: { hitCount: 2 } });
  assert.equal(one.supported, true);
  assert.equal(one.maxDamage < two.minDamage, true);
  assert.equal(one.notes.some((note) => note.includes("hits 1 time")), true);
  assert.equal(one.notes.includes("Loaded Dice"), false);
});

test("displays Population Bomb's accuracy-chained hit damage range", () => {
  const maushold = {
    id: "maushold",
    name: "Maushold",
    types: ["Normal"],
    baseStats: { hp: 74, atk: 75, def: 70, spa: 65, spd: 75, spe: 111 },
  };
  const target = {
    id: "populationbombtarget",
    name: "Populationbombtarget",
    types: ["Normal"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 80, spd: 80, spe: 50 },
  };
  const populationBomb = {
    id: "populationbomb",
    name: "Population Bomb",
    type: "Normal",
    category: "Physical",
    basePower: 20,
    accuracy: 90,
    multihit: 10,
    multiaccuracy: true,
  };
  const singleHit = { ...populationBomb, id: "populationbombsingle", name: "Population Bomb Single" };
  delete singleHit.multihit;
  delete singleHit.multiaccuracy;
  const singleHitResult = calculateDamage({
    attacker: maushold,
    defender: target,
    move: singleHit,
    attackerState: neutralState,
    defenderState: neutralState,
  });

  const standard = calculateDamage({
    attacker: maushold,
    defender: target,
    move: populationBomb,
    attackerState: neutralState,
    defenderState: neutralState,
  });
  const loadedDice = calculateDamage({
    attacker: maushold,
    defender: target,
    move: populationBomb,
    attackerState: { ...neutralState, item: { id: "loadeddice", name: "Loaded Dice" } },
    defenderState: neutralState,
  });
  const skillLink = calculateDamage({
    attacker: maushold,
    defender: target,
    move: populationBomb,
    attackerState: { ...neutralState, ability: { id: "skilllink", name: "Skill Link" } },
    defenderState: neutralState,
  });

  assert.deepEqual(
    [standard.minDamage, standard.maxDamage],
    [singleHitResult.minDamage, singleHitResult.maxDamage * 10],
  );
  assert.equal(standard.notes.includes("Population Bomb hits 1-10 times"), true);
  assert.equal(standard.notes.includes("Population Bomb hit count assumes 90% accuracy for each hit after the first"), true);
  assert.equal(Number.isFinite(standard.ko.chance), true);
  assert.doesNotMatch(standard.ko.text, /unavailable/);
  assert.deepEqual(
    [loadedDice.minDamage, loadedDice.maxDamage],
    [singleHitResult.minDamage * 4, singleHitResult.maxDamage * 10],
  );
  assert.equal(loadedDice.notes.includes("Population Bomb hits 4-10 times"), true);
  assert.deepEqual(
    [skillLink.minDamage, skillLink.maxDamage],
    [singleHitResult.minDamage * 10, singleHitResult.maxDamage * 10],
  );
  assert.equal(skillLink.notes.includes("Population Bomb hits 10 times"), true);
});

// Independent brute force for variable hit counts: enumerate every roll combination for every
// hit count (no convolution) and weight each hit count as Showdown samples it.
function bruteForceMoveUse(weights, firstHitRolls, laterHitRolls, firstHitCap = Infinity) {
  const group = (rolls) => [...rolls.reduce((map, damage) => map.set(damage, (map.get(damage) ?? 0) + 1), new Map())]
    .map(([damage, count]) => ({ damage, chance: count / rolls.length }));
  const first = group(firstHitRolls.map((damage) => Math.min(damage, firstHitCap)));
  const later = group(laterHitRolls);
  const totals = new Map();
  for (const { hits, chance } of weights) {
    const visit = (index, sum, probability) => {
      if (index === hits) {
        totals.set(sum, (totals.get(sum) ?? 0) + chance * probability);
        return;
      }
      for (const outcome of index === 0 ? first : later) visit(index + 1, sum + outcome.damage, probability * outcome.chance);
    };
    visit(0, 0, 1);
  }
  return totals;
}

function assertDistributionMatches(distribution, expected, label) {
  assert.deepEqual(distribution.map(({ damage }) => damage), [...expected.keys()].sort((a, b) => a - b), label);
  for (const { damage, chance } of distribution) {
    assert.ok(Math.abs(chance - expected.get(damage)) < 1e-12, `${label}: P(${damage})`);
  }
  assert.ok(Math.abs(distribution.reduce((sum, { chance }) => sum + chance, 0) - 1) < 1e-12, `${label}: total`);
}

function bruteForceKoChance(firstUse, laterUse, hp, uses) {
  let states = new Map([[0, 1]]);
  for (let use = 0; use < uses; use += 1) {
    const next = new Map();
    for (const [sum, probability] of states) {
      for (const [damage, chance] of use === 0 ? firstUse : laterUse) {
        next.set(sum + damage, (next.get(sum + damage) ?? 0) + probability * chance);
      }
    }
    states = next;
  }
  return [...states].filter(([sum]) => sum >= hp).reduce((total, [, chance]) => total + chance, 0);
}

const SHOWDOWN_2_TO_5_WEIGHTS = [
  { hits: 2, chance: 0.35 }, { hits: 3, chance: 0.35 }, { hits: 4, chance: 0.15 }, { hits: 5, chance: 0.15 },
];

test("2-5 hit moves weight 35/35/15/15 hit counts with independent rolls and first-hit effects", () => {
  const attacker = { id: "seeder", name: "Seeder", types: ["Grass"],
    baseStats: { hp: 80, atk: 130, def: 80, spa: 80, spd: 80, spe: 80 } };
  const bulletSeed = { id: "bulletseed", name: "Bullet Seed", type: "Grass", category: "Physical", basePower: 25,
    multihit: [2, 5] };
  const singleHit = { id: "bulletseedsinglehit", name: "Single Seed", type: "Grass", category: "Physical", basePower: 25 };
  const multiscale = { id: "multiscale", name: "Multiscale" };
  for (const [baseHp, ability] of [[50, null], [70, multiscale]]) {
    const defender = { id: "seedtarget", name: "Seedtarget", types: ["Water"],
      baseStats: { hp: baseHp, atk: 80, def: 60, spa: 80, spd: 80, spe: 80 } };
    const run = (move, defenderAbility = ability) => calculateDamage({ attacker, defender, move,
      attackerState: neutralState, defenderState: { ...neutralState, ability: defenderAbility } });
    const result = run(bulletSeed);
    const firstHitRolls = run(singleHit).rolls;
    const laterHitRolls = run(singleHit, null).rolls;
    const firstUse = bruteForceMoveUse(SHOWDOWN_2_TO_5_WEIGHTS, firstHitRolls, laterHitRolls);
    const laterUse = bruteForceMoveUse(SHOWDOWN_2_TO_5_WEIGHTS, laterHitRolls, laterHitRolls);
    const label = ability?.name ?? "no ability";
    assertDistributionMatches(result.distribution, firstUse, label);
    const ohko = bruteForceKoChance(firstUse, laterUse, result.defenderCurrentHp, 1);
    assert.ok(ohko > 0 && ohko < 1, label);
    assert.equal(result.ko.hits, 1, label);
    assert.ok(Math.abs(result.ko.chance - ohko) < 1e-12, label);
    assert.equal(result.ko.text, `${(ohko * 100).toFixed(1)}% chance to OHKO`, label);
    assert.ok(Math.abs(survivalChance(result) - (1 - ohko)) < 1e-12, label);
    // Display semantics are unchanged: fewest-hit minimum to most-hit maximum.
    assert.equal(result.minDamage, Math.min(...firstHitRolls) + Math.min(...laterHitRolls));
    assert.equal(result.maxDamage, Math.max(...firstHitRolls) + 4 * Math.max(...laterHitRolls));
  }
});

test("Loaded Dice and Skill Link reweight 2-5 hit counts like Showdown", () => {
  const attacker = { id: "seeder", name: "Seeder", types: ["Grass"],
    baseStats: { hp: 80, atk: 100, def: 80, spa: 80, spd: 80, spe: 80 } };
  const defender = { id: "seedtank", name: "Seedtank", types: ["Water"],
    baseStats: { hp: 110, atk: 80, def: 90, spa: 80, spd: 80, spe: 80 } };
  const bulletSeed = { id: "bulletseed", name: "Bullet Seed", type: "Grass", category: "Physical", basePower: 25,
    multihit: [2, 5] };
  const singleHit = { id: "bulletseedsinglehit", name: "Single Seed", type: "Grass", category: "Physical", basePower: 25 };
  const perHit = calculateDamage({ attacker, defender, move: singleHit,
    attackerState: neutralState, defenderState: neutralState }).rolls;
  for (const [attackerState, weights, label] of [
    [{ ...neutralState, item: { id: "loadeddice", name: "Loaded Dice" } },
      [{ hits: 4, chance: 0.5 }, { hits: 5, chance: 0.5 }], "Loaded Dice"],
    [{ ...neutralState, ability: { id: "skilllink", name: "Skill Link" } }, [{ hits: 5, chance: 1 }], "Skill Link"],
  ]) {
    const result = calculateDamage({ attacker, defender, move: bulletSeed, attackerState, defenderState: neutralState });
    const use = bruteForceMoveUse(weights, perHit, perHit);
    assertDistributionMatches(result.distribution, use, label);
    const hits = [1, 2, 3, 4, 5].find((uses) => bruteForceKoChance(use, use, result.defenderCurrentHp, uses) > 0);
    assert.equal(result.ko.hits, hits, label);
    assert.ok(Math.abs(result.ko.chance - bruteForceKoChance(use, use, result.defenderCurrentHp, hits)) < 1e-12, label);
  }
});

test("Sturdy caps only the first hit of a variable multi-hit move", () => {
  const attacker = { id: "seeder", name: "Seeder", types: ["Grass"],
    baseStats: { hp: 80, atk: 150, def: 80, spa: 80, spd: 80, spe: 80 } };
  const defender = { id: "sturdyrock", name: "Sturdyrock", types: ["Water", "Ground"],
    baseStats: { hp: 20, atk: 80, def: 30, spa: 80, spd: 80, spe: 80 } };
  const sturdy = { id: "sturdy", name: "Sturdy" };
  const bulletSeed = { id: "bulletseed", name: "Bullet Seed", type: "Grass", category: "Physical", basePower: 25,
    multihit: [2, 5] };
  const singleHit = { id: "bulletseedsinglehit", name: "Single Seed", type: "Grass", category: "Physical", basePower: 25 };
  const perHit = calculateDamage({ attacker, defender, move: singleHit,
    attackerState: neutralState, defenderState: neutralState }).rolls;
  const result = calculateDamage({ attacker, defender, move: bulletSeed,
    attackerState: neutralState, defenderState: { ...neutralState, ability: sturdy } });
  assert.ok(Math.max(...perHit) >= result.defenderHp, "a single hit can exceed max HP");
  const use = bruteForceMoveUse(SHOWDOWN_2_TO_5_WEIGHTS, perHit, perHit, result.defenderHp - 1);
  assertDistributionMatches(result.distribution, use, "Sturdy");
  assert.equal(result.ko.text, "guaranteed OHKO");
});

test("Population Bomb weights accuracy-chained hits, Loaded Dice 4-10 and Skill Link 10", () => {
  const maushold = { id: "maushold", name: "Maushold", types: ["Normal"],
    baseStats: { hp: 74, atk: 75, def: 70, spa: 65, spd: 75, spe: 111 } };
  const target = { id: "bombtarget", name: "Bombtarget", types: ["Normal"],
    baseStats: { hp: 100, atk: 80, def: 110, spa: 80, spd: 80, spe: 50 } };
  const populationBomb = { id: "populationbomb", name: "Population Bomb", type: "Normal", category: "Physical",
    basePower: 20, accuracy: 90, multihit: 10, multiaccuracy: true };
  const singleHit = { id: "populationbombsinglehit", name: "Single Bomb", type: "Normal", category: "Physical",
    basePower: 20 };
  const perHit = calculateDamage({ attacker: maushold, defender: target, move: singleHit,
    attackerState: neutralState, defenderState: neutralState }).rolls;
  const chained = Array.from({ length: 10 }, (_, index) => ({
    hits: index + 1,
    chance: index === 9 ? 0.9 ** 9 : 0.9 ** index * 0.1,
  }));
  const uniform = Array.from({ length: 7 }, (_, index) => ({ hits: index + 4, chance: 1 / 7 }));
  for (const [attackerState, weights, label] of [
    [neutralState, chained, "accuracy chain"],
    [{ ...neutralState, item: { id: "loadeddice", name: "Loaded Dice" } }, uniform, "Loaded Dice"],
    [{ ...neutralState, ability: { id: "skilllink", name: "Skill Link" } }, [{ hits: 10, chance: 1 }], "Skill Link"],
  ]) {
    const result = calculateDamage({ attacker: maushold, defender: target, move: populationBomb,
      attackerState, defenderState: neutralState });
    const use = bruteForceMoveUse(weights, perHit, perHit);
    assertDistributionMatches(result.distribution, use, label);
    const ko = result.ko;
    assert.ok(Math.abs(ko.chance - bruteForceKoChance(use, use, result.defenderCurrentHp, ko.hits)) < 1e-12, label);
    assert.ok(ko.hits === 1 || bruteForceKoChance(use, use, result.defenderCurrentHp, ko.hits - 1) === 0, label);
  }
});

test("supports standard ranged multi-hit moves with a selected hit count", () => {
  const attacker = {
    id: "multiuser",
    name: "Multiuser",
    types: ["Grass"],
    baseStats: { hp: 80, atk: 120, def: 80, spa: 80, spd: 80, spe: 50 },
  };
  const defender = {
    id: "multitarget",
    name: "Multitarget",
    types: ["Water"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 80, spd: 80, spe: 50 },
  };
  const bulletSeed = {
    id: "bulletseed",
    name: "Bullet Seed",
    type: "Grass",
    category: "Physical",
    basePower: 25,
  };
  const singleHit = calculateDamage({
    attacker,
    defender,
    move: { ...bulletSeed, id: "bulletseedsingle", name: "Bullet Seed single" },
    attackerState: neutralState,
    defenderState: neutralState,
  });
  const threeHit = calculateDamage({
    attacker,
    defender,
    move: bulletSeed,
    attackerState: neutralState,
    defenderState: neutralState,
    moveOptions: { hitCount: 3 },
  });
  const fiveHit = calculateDamage({
    attacker,
    defender,
    move: bulletSeed,
    attackerState: neutralState,
    defenderState: neutralState,
    moveOptions: { hitCount: 5 },
  });

  assert.deepEqual([threeHit.minDamage, threeHit.maxDamage], [singleHit.minDamage * 3, singleHit.maxDamage * 3]);
  assert.deepEqual([fiveHit.minDamage, fiveHit.maxDamage], [singleHit.minDamage * 5, singleHit.maxDamage * 5]);
  assert.equal(threeHit.notes.includes("Bullet Seed hits 3 times"), true);
  assert.equal(fiveHit.notes.includes("Bullet Seed hits 5 times"), true);
  const scaleShot = calculateDamage({
    attacker,
    defender,
    move: { id: "scaleshot", name: "Scale Shot", type: "Dragon", category: "Physical", basePower: 25 },
    attackerState: neutralState,
    defenderState: neutralState,
    moveOptions: { hitCount: 3 },
  });
  assert.equal(scaleShot.notes.includes("-1 Def / +1 Spe after use"), true);
});

test("Skill Link and Loaded Dice set automatic hits but allow an exact hit count", () => {
  const attacker = {
    id: "multiuser",
    name: "Multiuser",
    types: ["Normal"],
    baseStats: { hp: 80, atk: 120, def: 80, spa: 80, spd: 80, spe: 50 },
  };
  const defender = {
    id: "multitarget",
    name: "Multitarget",
    types: ["Normal"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 80, spd: 80, spe: 50 },
  };
  const rockBlast = {
    id: "rockblast",
    name: "Rock Blast",
    type: "Rock",
    category: "Physical",
    basePower: 25,
  };
  const singleHit = calculateDamage({
    attacker,
    defender,
    move: { ...rockBlast, id: "rockblastsingle", name: "Rock Blast single" },
    attackerState: neutralState,
    defenderState: neutralState,
  });
  const loadedDiceAuto = calculateDamage({
    attacker,
    defender,
    move: rockBlast,
    attackerState: { ...neutralState, item: { id: "loadeddice", name: "Loaded Dice" } },
    defenderState: neutralState,
  });
  const skillLinkAuto = calculateDamage({
    attacker,
    defender,
    move: rockBlast,
    attackerState: { ...neutralState, ability: { id: "skilllink", name: "Skill Link" } },
    defenderState: neutralState,
  });
  const loadedDice = calculateDamage({
    attacker,
    defender,
    move: rockBlast,
    attackerState: { ...neutralState, item: { id: "loadeddice", name: "Loaded Dice" } },
    defenderState: neutralState,
    moveOptions: { hitCount: 3 },
  });
  const skillLink = calculateDamage({
    attacker,
    defender,
    move: rockBlast,
    attackerState: { ...neutralState, ability: { id: "skilllink", name: "Skill Link" } },
    defenderState: neutralState,
    moveOptions: { hitCount: 3 },
  });

  assert.deepEqual([loadedDiceAuto.minDamage, loadedDiceAuto.maxDamage], [singleHit.minDamage * 4, singleHit.maxDamage * 5]);
  assert.deepEqual([skillLinkAuto.minDamage, skillLinkAuto.maxDamage], [singleHit.minDamage * 5, singleHit.maxDamage * 5]);
  assert.deepEqual([loadedDice.minDamage, loadedDice.maxDamage], [singleHit.minDamage * 3, singleHit.maxDamage * 3]);
  assert.deepEqual([skillLink.minDamage, skillLink.maxDamage], [singleHit.minDamage * 3, singleHit.maxDamage * 3]);
  assert.equal(loadedDiceAuto.notes.includes("Loaded Dice"), true);
  assert.equal(skillLinkAuto.notes.includes("Skill Link"), true);
});

test("Surging Strikes is always critical and bypasses screens", () => {
  const attacker = {
    id: "urshifurapidstrike",
    name: "Urshifu-Rapid-Strike",
    types: ["Water", "Fighting"],
    baseStats: { hp: 100, atk: 130, def: 100, spa: 63, spd: 60, spe: 97 },
  };
  const defender = {
    id: "screenuser",
    name: "Screenuser",
    types: ["Normal"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 80, spd: 80, spe: 50 },
  };
  const move = {
    id: "surgingstrikes",
    name: "Surging Strikes",
    type: "Water",
    category: "Physical",
    basePower: 25,
  };
  const screened = calculateDamage({
    attacker,
    defender,
    move: { ...move, id: "surgingstrikessingle", name: "Surging Strikes single" },
    attackerState: neutralState,
    defenderState: neutralState,
    field: createField({ format: "singles", defenderSide: { reflect: true } }),
  });
  const criticalSingle = calculateDamage({
    attacker,
    defender,
    move: { ...move, id: "surgingstrikessingle", name: "Surging Strikes single" },
    attackerState: neutralState,
    defenderState: neutralState,
    critical: true,
  });
  const surging = calculateDamage({
    attacker,
    defender,
    move,
    attackerState: neutralState,
    defenderState: neutralState,
    field: createField({ format: "singles", defenderSide: { reflect: true } }),
  });

  assert.deepEqual([surging.minDamage, surging.maxDamage], [criticalSingle.minDamage * 3, criticalSingle.maxDamage * 3]);
  assert.equal(surging.minDamage > screened.minDamage, true);
  assert.equal(surging.notes.includes("Surging Strikes hits 3 times"), true);
});

test("applies move-specific type effectiveness overrides", () => {
  const iceUser = {
    id: "iceuser",
    name: "Iceuser",
    types: ["Ice"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 120, spd: 80, spe: 50 },
  };
  const groundUser = {
    id: "grounduser",
    name: "Grounduser",
    types: ["Ground"],
    baseStats: { hp: 80, atk: 120, def: 80, spa: 80, spd: 80, spe: 50 },
  };
  const waterTarget = {
    id: "watertarget",
    name: "Watertarget",
    types: ["Water"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 80, spd: 80, spe: 50 },
  };
  const flyingTarget = {
    id: "flyingtarget",
    name: "Flyingtarget",
    types: ["Flying"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 80, spd: 80, spe: 50 },
  };
  const fireFlyingTarget = {
    id: "fireflyingtarget",
    name: "Fireflyingtarget",
    types: ["Fire", "Flying"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 80, spd: 80, spe: 50 },
  };
  const freezeDry = {
    id: "freezedry",
    name: "Freeze-Dry",
    type: "Ice",
    category: "Special",
    basePower: 70,
  };
  const iceBeam = {
    id: "icebeam",
    name: "Ice Beam",
    type: "Ice",
    category: "Special",
    basePower: 70,
  };
  const thousandArrows = {
    id: "thousandarrows",
    name: "Thousand Arrows",
    type: "Ground",
    category: "Physical",
    basePower: 90,
  };
  const earthquake = {
    id: "earthquake",
    name: "Earthquake",
    type: "Ground",
    category: "Physical",
    basePower: 90,
  };

  const freezeDryResult = calculateDamage({
    attacker: iceUser,
    defender: waterTarget,
    move: freezeDry,
    attackerState: neutralState,
    defenderState: neutralState,
  });
  const iceBeamResult = calculateDamage({
    attacker: iceUser,
    defender: waterTarget,
    move: iceBeam,
    attackerState: neutralState,
    defenderState: neutralState,
  });
  const arrowsFlying = calculateDamage({
    attacker: groundUser,
    defender: flyingTarget,
    move: thousandArrows,
    attackerState: neutralState,
    defenderState: neutralState,
  });
  const earthquakeFlying = calculateDamage({
    attacker: groundUser,
    defender: flyingTarget,
    move: earthquake,
    attackerState: neutralState,
    defenderState: neutralState,
  });
  const arrowsFireFlying = calculateDamage({
    attacker: groundUser,
    defender: fireFlyingTarget,
    move: thousandArrows,
    attackerState: neutralState,
    defenderState: neutralState,
  });

  assert.equal(freezeDryResult.typeMultiplier, 2);
  assert.equal(freezeDryResult.maxDamage > iceBeamResult.maxDamage, true);
  assert.equal(arrowsFlying.typeMultiplier, 1);
  assert.equal(arrowsFlying.minDamage > 0, true);
  assert.deepEqual([earthquakeFlying.minDamage, earthquakeFlying.maxDamage], [0, 0]);
  // An airborne Flying type takes neutral damage from Thousand Arrows whatever its other type.
  assert.equal(arrowsFireFlying.typeMultiplier, 1);
});

test("applies Tinted Lens only to not-very-effective attacks", () => {
  const waterGun = {
    id: "watergun",
    name: "Water Gun",
    type: "Water",
    category: "Special",
    basePower: 40,
  };
  const quickAttack = {
    id: "quickattack",
    name: "Quick Attack",
    type: "Normal",
    category: "Physical",
    basePower: 40,
  };

  const resisted = calculateDamage({
    attacker: pikachu,
    defender: squirtle,
    move: waterGun,
    attackerState: neutralState,
    defenderState: neutralState,
  });
  const tintedLens = calculateDamage({
    attacker: pikachu,
    defender: squirtle,
    move: waterGun,
    attackerState: { ...neutralState, ability: { id: "tintedlens", name: "Tinted Lens" } },
    defenderState: neutralState,
  });
  const neutral = calculateDamage({
    attacker: pikachu,
    defender: squirtle,
    move: quickAttack,
    attackerState: neutralState,
    defenderState: neutralState,
  });
  const neutralTintedLens = calculateDamage({
    attacker: pikachu,
    defender: squirtle,
    move: quickAttack,
    attackerState: { ...neutralState, ability: { id: "tintedlens", name: "Tinted Lens" } },
    defenderState: neutralState,
  });

  assert.equal(tintedLens.notes.includes("Tinted Lens"), true);
  assert.equal(tintedLens.maxDamage > resisted.maxDamage, true);
  assert.equal(neutralTintedLens.notes.includes("Tinted Lens"), false);
  assert.deepEqual([neutralTintedLens.minDamage, neutralTintedLens.maxDamage], [neutral.minDamage, neutral.maxDamage]);
});

test("uses Defense and Defense stages for Body Press damage", () => {
  const pressmon = {
    id: "pressmon",
    name: "Pressmon",
    types: ["Fighting"],
    baseStats: { hp: 80, atk: 20, def: 120, spa: 20, spd: 80, spe: 50 },
  };
  const normalmon = {
    id: "normalmon",
    name: "Normalmon",
    types: ["Normal"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 80, spd: 80, spe: 50 },
  };
  const bodyPress = {
    id: "bodypress",
    name: "Body Press",
    type: "Fighting",
    category: "Physical",
    basePower: 80,
    overrideOffensiveStat: "def",
  };

  const neutral = calculateDamage({
    attacker: pressmon,
    defender: normalmon,
    move: bodyPress,
    attackerState: neutralState,
    defenderState: neutralState,
  });
  const defenseBoosted = calculateDamage({
    attacker: pressmon,
    defender: normalmon,
    move: bodyPress,
    attackerState: { ...neutralState, stages: { ...neutralState.stages, def: 2 } },
    defenderState: neutralState,
  });
  const attackBoosted = calculateDamage({
    attacker: pressmon,
    defender: normalmon,
    move: bodyPress,
    attackerState: { ...neutralState, stages: { ...neutralState.stages, atk: 6 } },
    defenderState: neutralState,
  });

  assert.deepEqual([neutral.minDamage, neutral.maxDamage], [128, 152]);
  assert.deepEqual([defenseBoosted.minDamage, defenseBoosted.maxDamage], [254, 300]);
  assert.deepEqual([attackBoosted.minDamage, attackBoosted.maxDamage], [128, 152]);
});

test("uses Defense and Defense stages for Psyshock-style special damage", () => {
  const mindmon = {
    id: "mindmon",
    name: "Mindmon",
    types: ["Psychic"],
    baseStats: { hp: 80, atk: 20, def: 60, spa: 120, spd: 60, spe: 50 },
  };
  const shieldmon = {
    id: "shieldmon",
    name: "Shieldmon",
    types: ["Normal"],
    baseStats: { hp: 80, atk: 80, def: 40, spa: 80, spd: 140, spe: 50 },
  };
  const psyshock = {
    id: "psyshock",
    name: "Psyshock",
    type: "Psychic",
    category: "Special",
    basePower: 80,
    overrideDefensiveStat: "def",
  };
  const psystrike = {
    id: "psystrike",
    name: "Psystrike",
    type: "Psychic",
    category: "Special",
    basePower: 100,
    overrideDefensiveStat: "def",
  };
  const secretSword = {
    id: "secretsword",
    name: "Secret Sword",
    type: "Fighting",
    category: "Special",
    basePower: 85,
    overrideDefensiveStat: "def",
  };
  const psychic = {
    id: "psychic",
    name: "Psychic",
    type: "Psychic",
    category: "Special",
    basePower: 90,
  };

  const normalSpecial = calculateDamage({
    attacker: mindmon,
    defender: shieldmon,
    move: psychic,
    attackerState: neutralState,
    defenderState: neutralState,
  });
  const psyshockResult = calculateDamage({
    attacker: mindmon,
    defender: shieldmon,
    move: psyshock,
    attackerState: neutralState,
    defenderState: neutralState,
  });
  const psystrikeResult = calculateDamage({
    attacker: mindmon,
    defender: shieldmon,
    move: psystrike,
    attackerState: neutralState,
    defenderState: neutralState,
  });
  const secretSwordResult = calculateDamage({
    attacker: mindmon,
    defender: shieldmon,
    move: secretSword,
    attackerState: neutralState,
    defenderState: neutralState,
  });
  const defenseBoosted = calculateDamage({
    attacker: mindmon,
    defender: shieldmon,
    move: psyshock,
    attackerState: neutralState,
    defenderState: { ...neutralState, stages: { ...neutralState.stages, def: 2 } },
  });
  const spDefenseBoosted = calculateDamage({
    attacker: mindmon,
    defender: shieldmon,
    move: psyshock,
    attackerState: neutralState,
    defenderState: { ...neutralState, stages: { ...neutralState.stages, spd: 6 } },
  });

  assert.deepEqual([normalSpecial.minDamage, normalSpecial.maxDamage], [45, 54]);
  assert.deepEqual([psyshockResult.minDamage, psyshockResult.maxDamage], [106, 126]);
  assert.deepEqual([psystrikeResult.minDamage, psystrikeResult.maxDamage], [132, 156]);
  assert.deepEqual([secretSwordResult.minDamage, secretSwordResult.maxDamage], [150, 178]);
  assert.deepEqual([defenseBoosted.minDamage, defenseBoosted.maxDamage], [54, 64]);
  assert.deepEqual([spDefenseBoosted.minDamage, spDefenseBoosted.maxDamage], [106, 126]);
});

test("uses the target Attack stat and stages for Foul Play damage", () => {
  const trickmon = {
    id: "trickmon",
    name: "Trickmon",
    types: ["Dark"],
    baseStats: { hp: 80, atk: 20, def: 70, spa: 90, spd: 70, spe: 50 },
  };
  const targetmon = {
    id: "targetmon",
    name: "Targetmon",
    types: ["Normal"],
    baseStats: { hp: 80, atk: 130, def: 80, spa: 40, spd: 80, spe: 50 },
  };
  const foulPlay = {
    id: "foulplay",
    name: "Foul Play",
    type: "Dark",
    category: "Physical",
    basePower: 95,
    overrideOffensivePokemon: "target",
  };

  const neutral = calculateDamage({
    attacker: trickmon,
    defender: targetmon,
    move: foulPlay,
    attackerState: neutralState,
    defenderState: neutralState,
  });
  const defenderAttackBoosted = calculateDamage({
    attacker: trickmon,
    defender: targetmon,
    move: foulPlay,
    attackerState: neutralState,
    defenderState: { ...neutralState, stages: { ...neutralState.stages, atk: 2 } },
  });
  const attackerAttackBoosted = calculateDamage({
    attacker: trickmon,
    defender: targetmon,
    move: foulPlay,
    attackerState: { ...neutralState, stages: { ...neutralState.stages, atk: 6 } },
    defenderState: neutralState,
  });

  assert.equal(neutral.supported, true);
  assert.deepEqual([neutral.minDamage, neutral.maxDamage], [81, 96]);
  assert.deepEqual([defenderAttackBoosted.minDamage, defenderAttackBoosted.maxDamage], [160, 190]);
  assert.deepEqual([attackerAttackBoosted.minDamage, attackerAttackBoosted.maxDamage], [81, 96]);
});

test("uses the stronger offensive side for Photon Geyser damage", () => {
  const physicalAttacker = {
    id: "physicalattacker",
    name: "Physicalattacker",
    types: ["Psychic"],
    baseStats: { hp: 80, atk: 140, def: 80, spa: 40, spd: 80, spe: 50 },
  };
  const specialAttacker = {
    id: "specialattacker",
    name: "Specialattacker",
    types: ["Psychic"],
    baseStats: { hp: 80, atk: 40, def: 80, spa: 140, spd: 80, spe: 50 },
  };
  const mixedWall = {
    id: "mixedwall",
    name: "Mixedwall",
    types: ["Fighting"],
    baseStats: { hp: 80, atk: 80, def: 40, spa: 80, spd: 200, spe: 50 },
  };
  const photonGeyser = {
    id: "photongeyser",
    name: "Photon Geyser",
    type: "Psychic",
    category: "Special",
    basePower: 100,
  };

  const physicalResult = calculateDamage({
    attacker: physicalAttacker,
    defender: mixedWall,
    move: photonGeyser,
    attackerState: neutralState,
    defenderState: neutralState,
  });
  const specialResult = calculateDamage({
    attacker: specialAttacker,
    defender: mixedWall,
    move: photonGeyser,
    attackerState: neutralState,
    defenderState: neutralState,
  });

  assert.deepEqual([physicalResult.minDamage, physicalResult.maxDamage], [302, 356]);
  assert.deepEqual([specialResult.minDamage, specialResult.maxDamage], [84, 102]);
});

test("ignores defender Defense stages for ignoreDefensive physical moves", () => {
  const swordmon = {
    id: "swordmon",
    name: "Swordmon",
    types: ["Fighting", "Dark"],
    baseStats: { hp: 80, atk: 120, def: 80, spa: 20, spd: 80, spe: 50 },
  };
  const wallmon = {
    id: "wallmon",
    name: "Wallmon",
    types: ["Normal"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 80, spd: 80, spe: 50 },
  };
  const slash = {
    id: "slash",
    name: "Slash",
    type: "Normal",
    category: "Physical",
    basePower: 70,
  };
  const ignoreDefenseMoves = [
    {
      id: "chipaway",
      name: "Chip Away",
      type: "Normal",
      category: "Physical",
      basePower: 70,
      ignoreDefensive: true,
    },
    {
      id: "darkestlariat",
      name: "Darkest Lariat",
      type: "Dark",
      category: "Physical",
      basePower: 85,
      ignoreDefensive: true,
    },
    {
      id: "sacredsword",
      name: "Sacred Sword",
      type: "Fighting",
      category: "Physical",
      basePower: 90,
      ignoreDefensive: true,
    },
  ];
  const boostedDefenseState = {
    ...neutralState,
    stages: { ...neutralState.stages, def: 4 },
  };

  const normal = calculateDamage({
    attacker: swordmon,
    defender: wallmon,
    move: slash,
    attackerState: neutralState,
    defenderState: neutralState,
  });
  const normalIntoBoost = calculateDamage({
    attacker: swordmon,
    defender: wallmon,
    move: slash,
    attackerState: neutralState,
    defenderState: boostedDefenseState,
  });
  assert.equal(normalIntoBoost.maxDamage < normal.maxDamage, true);

  for (const move of ignoreDefenseMoves) {
    const neutral = calculateDamage({
      attacker: swordmon,
      defender: wallmon,
      move,
      attackerState: neutralState,
      defenderState: neutralState,
    });
    const intoBoost = calculateDamage({
      attacker: swordmon,
      defender: wallmon,
      move,
      attackerState: neutralState,
      defenderState: boostedDefenseState,
    });

    assert.deepEqual([intoBoost.minDamage, intoBoost.maxDamage], [neutral.minDamage, neutral.maxDamage], move.name);
  }
});

test("classifies unsupported moves", () => {
  assert.match(unsupportedMoveReason({ category: "Status", basePower: 0 }), /Status/);
  assert.equal(unsupportedMoveReason({ id: "grassknot", category: "Special", basePower: 0 }), "");
  assert.equal(unsupportedMoveReason({ id: "lowkick", category: "Physical", basePower: 0 }), "");
  assert.equal(unsupportedMoveReason({ id: "bodypress", category: "Physical", basePower: 80 }), "");
  assert.equal(unsupportedMoveReason({ id: "psyshock", category: "Special", basePower: 80 }), "");
  assert.equal(unsupportedMoveReason({ id: "dragonrage", category: "Special", basePower: 0, damage: 40 }), "");
  assert.equal(unsupportedMoveReason({ id: "nightshade", category: "Special", basePower: 0, damage: "level" }), "");
});

test("calculates powered moves with textual damage messages", () => {
  const moves = [
    { id: "steelbeam", name: "Steel Beam", type: "Steel", category: "Special", basePower: 140, damage: "#mindblown", mindBlownRecoil: true },
    { id: "mindblown", name: "Mind Blown", type: "Fire", category: "Special", basePower: 150, damage: "  ({POKEMON} cut its own HP to power up its move)", mindBlownRecoil: true, target: "allAdjacent" },
    { id: "highjumpkick", name: "High Jump Kick", type: "Fighting", category: "Physical", basePower: 130, damage: "#crash", hasCrashDamage: true },
    { id: "saltcure", name: "Salt Cure", type: "Rock", category: "Physical", basePower: 40, damage: "  {POKEMON} is hurt by Salt Cure!" },
  ];

  for (const move of moves) {
    const result = calculateDamage({
      attacker: pikachu,
      defender: squirtle,
      move,
      attackerState: neutralState,
      defenderState: neutralState,
    });
    assert.equal(result.supported, true, move.name);
    assert.ok(result.minDamage > 0, move.name);
    const withoutMessage = calculateDamage({
      attacker: pikachu,
      defender: squirtle,
      move: { ...move, damage: undefined },
      attackerState: neutralState,
      defenderState: neutralState,
    });
    assert.deepEqual(result.rolls, withoutMessage.rolls, move.name);
  }

  assert.match(unsupportedMoveReason({ id: "unknown", category: "Special", basePower: 0, damage: "#custom" }), /Fixed-damage/);
  assert.match(unsupportedMoveReason({ id: "unknown", category: "Special", basePower: 80, damageCallback: true }), /Fixed-damage/);
});

test("supports P2-04 target-HP, itemless, and stat-boost-scaled powers", () => {
  const attacker = {
    id: "p204attacker",
    name: "P204attacker",
    types: ["Normal"],
    baseStats: { hp: 100, atk: 100, def: 80, spa: 100, spd: 80, spe: 50 },
  };
  const defender = {
    id: "p204defender",
    name: "P204defender",
    types: ["Normal"],
    baseStats: { hp: 100, atk: 80, def: 100, spa: 80, spd: 100, spe: 50 },
  };
  const hardPress = { id: "hardpress", name: "Hard Press", type: "Steel", category: "Physical", basePower: 0 };
  const acrobatics = { id: "acrobatics", name: "Acrobatics", type: "Flying", category: "Physical", basePower: 55 };
  const storedPower = { id: "storedpower", name: "Stored Power", type: "Psychic", category: "Special", basePower: 20 };

  const fullHardPress = calculateDamage({
    attacker,
    defender,
    move: hardPress,
    attackerState: neutralState,
    defenderState: neutralState,
    field: createField({ format: "singles" }),
  });
  const halfTargetHardPress = calculateDamage({
    attacker,
    defender,
    move: hardPress,
    attackerState: neutralState,
    defenderState: { ...neutralState, currentHpFraction: 0.5 },
    field: createField({ format: "singles" }),
  });
  const oneHpHardPress = calculateDamage({
    attacker,
    defender,
    move: hardPress,
    attackerState: neutralState,
    defenderState: { ...neutralState, currentHpFraction: 1 / 175 },
    field: createField({ format: "singles" }),
  });
  const itemlessAcrobatics = calculateDamage({
    attacker,
    defender,
    move: acrobatics,
    attackerState: neutralState,
    defenderState: neutralState,
    field: createField({ format: "singles" }),
  });
  const acrobaticsReference = calculateDamage({
    attacker,
    defender,
    move: { ...acrobatics, id: "acrobaticsreference", basePower: 110 },
    attackerState: neutralState,
    defenderState: neutralState,
    field: createField({ format: "singles" }),
  });
  const boostedStoredPower = calculateDamage({
    attacker,
    defender,
    move: storedPower,
    attackerState: { ...neutralState, stages: { atk: 2, def: 2, spa: 0, spd: 0, spe: 0 } },
    defenderState: neutralState,
    field: createField({ format: "singles" }),
  });
  const storedPowerReference = calculateDamage({
    attacker,
    defender,
    move: { ...storedPower, id: "storedpowerreference", basePower: 100 },
    attackerState: { ...neutralState, stages: { atk: 2, def: 2, spa: 0, spd: 0, spe: 0 } },
    defenderState: neutralState,
    field: createField({ format: "singles" }),
  });

  assert.equal(fullHardPress.supported, true);
  assert.equal(fullHardPress.notes.includes("Hard Press power 100"), true);
  assert.deepEqual([fullHardPress.minDamage, fullHardPress.maxDamage], [39, 46]);
  assert.equal(halfTargetHardPress.notes.includes("Hard Press power 50"), true);
  assert.deepEqual([halfTargetHardPress.minDamage, halfTargetHardPress.maxDamage], [20, 24]);
  assert.deepEqual([oneHpHardPress.minDamage, oneHpHardPress.maxDamage], [1, 2]);
  assert.deepEqual([itemlessAcrobatics.minDamage, itemlessAcrobatics.maxDamage], [acrobaticsReference.minDamage, acrobaticsReference.maxDamage]);
  assert.deepEqual([itemlessAcrobatics.minDamage, itemlessAcrobatics.maxDamage], [42, 50]);
  assert.deepEqual([boostedStoredPower.minDamage, boostedStoredPower.maxDamage], [storedPowerReference.minDamage, storedPowerReference.maxDamage]);
  assert.deepEqual([boostedStoredPower.minDamage, boostedStoredPower.maxDamage], [39, 46]);
});

test("reports precise reasons for P2-04 moves that require stored battle history", () => {
  for (const [id, text] of [
    ["counter", "last damage received"],
    ["mirrorcoat", "last damage received"],
    ["metalburst", "last damage received"],
    ["comeuppance", "last damage received"],
    ["bide", "stored damage"],
  ]) {
    assert.match(unsupportedMoveReason({ id, name: id, type: "Normal", category: "Physical", basePower: 0 }), new RegExp(text, "i"), id);
  }
});

test("covers the remaining P2-04 registry assumptions and HP thresholds", () => {
  const attacker = {
    id: "p204attacker2",
    name: "P204attacker2",
    types: ["Normal"],
    baseStats: { hp: 100, atk: 100, def: 80, spa: 100, spd: 80, spe: 50 },
  };
  const defender = {
    id: "p204defender2",
    name: "P204defender2",
    types: ["Normal"],
    baseStats: { hp: 100, atk: 80, def: 100, spa: 80, spd: 100, spe: 50 },
  };
  const singles = createField({ format: "singles" });
  const move = (id, name, type, category, basePower = 0) => ({ id, name, type, category, basePower });
  const result = (moveData, attackerState = neutralState, defenderState = neutralState) => calculateDamage({
    attacker,
    defender,
    move: moveData,
    attackerState,
    defenderState,
    field: singles,
  });

  assert.equal(result(move("crushgrip", "Crush Grip", "Normal", "Physical"), neutralState, { ...neutralState, currentHpFraction: 0.5 }).notes.includes("Crush Grip power 60"), true);
  assert.equal(result(move("wringout", "Wring Out", "Normal", "Special"), neutralState, { ...neutralState, currentHpFraction: 0.5 }).notes.includes("Wring Out power 60"), true);
  assert.equal(result(move("hardpress", "Hard Press", "Steel", "Physical"), neutralState, { ...neutralState, currentHpFraction: 1 / 175 }).notes.includes("Hard Press power 1"), true);

  const brine = move("brine", "Brine", "Water", "Special", 65);
  assert.equal(result(brine).notes.includes("Brine power 65"), false);
  assert.equal(result(brine, neutralState, { ...neutralState, currentHpFraction: 0.5 }).notes.includes("Brine power 130"), true);

  for (const id of ["flail", "reversal"]) {
    assert.equal(result(move(id, id, id === "flail" ? "Normal" : "Fighting", "Physical"), { ...neutralState, currentHpFraction: 0.1 }).notes.includes(`${id} power 150`), true);
  }

  const endeavor = result(move("endeavor", "Endeavor", "Normal", "Physical"), { ...neutralState, currentHpFraction: 0.25 }, { ...neutralState, currentHpFraction: 0.75 });
  assert.deepEqual([endeavor.minDamage, endeavor.maxDamage], [87, 87]);

  const fling = result(move("fling", "Fling", "Dark", "Physical"), { ...neutralState, item: { id: "ironball", name: "Iron Ball", fling: { basePower: 130 } } });
  assert.equal(fling.notes.includes("Fling power 130"), true);
  assert.match(formatDamageResult(result(move("fling", "Fling", "Dark", "Physical"))), /held item/);

  const punishment = result(move("punishment", "Punishment", "Dark", "Physical"), neutralState, { ...neutralState, stages: { atk: 2, def: 2, spa: 2, spd: 2, spe: 2 } });
  assert.equal(punishment.notes.includes("Punishment power 200"), true);
  assert.equal(result(move("powertrip", "Power Trip", "Dark", "Physical"), { ...neutralState, stages: { atk: 6, def: 6, spa: 6, spd: 6, spe: 6 } }).notes.includes("Power Trip power 620"), true);

  const flyingDefender = { ...defender, types: ["Flying"] };
  const smackDown = calculateDamage({
    attacker,
    defender: flyingDefender,
    move: move("smackdown", "Smack Down", "Rock", "Physical", 50),
    attackerState: neutralState,
    defenderState: neutralState,
    field: singles,
  });
  // Smack Down is an ordinary Rock move: super effective on Flying types before it grounds them.
  assert.equal(smackDown.typeMultiplier, 2);

  const hiddenPower = result(move("hiddenpower", "Hidden Power", "Normal", "Special", 60));
  const hiddenPowerFire = result({ ...move("hiddenpower", "Hidden Power", "Normal", "Special", 60), hiddenPowerType: "Fire" });
  assert.equal(hiddenPower.notes.includes("Hidden Power is Dark type"), true);
  assert.equal(hiddenPowerFire.notes.includes("Hidden Power is Fire type"), true);
  assert.match(result(move("saltcure", "Salt Cure", "Rock", "Physical", 40)).notes.join(" "), /Salt Cure residual/);
  const psywave = result(move("psywave", "Psywave", "Psychic", "Special"));
  assert.deepEqual([psywave.minDamage, psywave.maxDamage], [50, 50]);
  assert.match(psywave.notes.join(" "), /level-50 average/);

  for (const [id, text] of [
    ["return", "maximum friendship"],
    ["frustration", "minimum friendship"],
    ["pikapapow", "maximum friendship"],
    ["veeveevolley", "maximum friendship"],
    ["spitup", "3 Stockpile"],
    ["trumpcard", "5+ PP"],
    ["pursuit", "switch not modeled"],
    ["ficklebeam", "30% chance"],
    ["magnitude", "Magnitude 7"],
    ["present", "80 BP outcome"],
    ["psywave", "level-50 average"],
  ]) {
    assert.equal(result(move(id, id, "Normal", "Physical", id === "pursuit" ? 40 : 0)).notes.some((note) => note.includes(text)), true, id);
  }
});

test("formats unsupported damage results with their specific reason", () => {
  const result = calculateDamage({
    attacker: pikachu,
    defender: squirtle,
    move: { id: "grassknot", name: "Grass Knot", type: "Grass", category: "Special", basePower: 0 },
    attackerState: neutralState,
    defenderState: neutralState,
  });

  assert.equal(formatDamageResult(result), "Grass Knot requires defender weight.");
});

// -- P1-01 field UI golden checks --------------------------------------------------------------
// Hand-computed against the pipeline documented in docs/ROADMAP.md ("Damage pipeline order"), not the
// NCP calculator, since these fixtures use round base stats chosen to keep the arithmetic exact.

test("golden: Charizard Weather Ball gets the Fire type, the power double, and the sun damage boost", () => {
  const charizard = {
    id: "charizard",
    name: "Charizard",
    types: ["Fire", "Flying"],
    baseStats: { hp: 78, atk: 84, def: 78, spa: 109, spd: 85, spe: 100 },
  };
  const neutralTarget = {
    id: "neutraltarget",
    name: "Neutraltarget",
    types: ["Normal"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 80, spd: 80, spe: 50 },
  };
  const weatherBall = { id: "weatherball", name: "Weather Ball", type: "Normal", category: "Special", basePower: 50 };

  const noWeather = calculateDamage({
    attacker: charizard,
    defender: neutralTarget,
    move: weatherBall,
    attackerState: neutralState,
    defenderState: neutralState,
  });
  const inSun = calculateDamage({
    attacker: charizard,
    defender: neutralTarget,
    move: weatherBall,
    attackerState: neutralState,
    defenderState: neutralState,
    field: createField({ weather: "SunnyDay" }),
  });

  // No weather: Normal-type, basePower 50, no STAB. atk unused (Special); spa 129 vs spd 100.
  // base = floor(22*50*129/100/50)+2 = 30. roll 85-100% -> 25-30.
  assert.deepEqual([noWeather.minDamage, noWeather.maxDamage], [25, 30]);
  // Sun: Fire type, power doubled to 100 (STAB x1.5), plus the sun Fire damage boost (x1.5).
  // base = floor(22*100*129/100/50)+2 = 58. x1.5 STAB, then x1.5 sun -> roll 85-100% -> 109-130.
  assert.deepEqual([inSun.minDamage, inSun.maxDamage], [109, 130]);
  assert.equal(inSun.notes.includes("Weather Ball is Fire type"), true);
  assert.equal(inSun.notes.includes("Weather Ball power 100"), true);
  assert.equal(inSun.notes.includes("Harsh sunlight"), true);
});

test("golden: Electric Terrain gives grounded Electric moves a x1.3 boost, not ungrounded ones", () => {
  const attacker = {
    id: "electricattacker",
    name: "Electricattacker",
    types: ["Electric"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 100, spd: 80, spe: 50 },
  };
  const defender = {
    id: "neutraltarget",
    name: "Neutraltarget",
    types: ["Normal"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 80, spd: 100, spe: 50 },
  };
  const discharge = { id: "discharge", name: "Discharge", type: "Electric", category: "Special", basePower: 100 };

  const noTerrain = calculateDamage({
    attacker,
    defender,
    move: discharge,
    attackerState: neutralState,
    defenderState: neutralState,
  });
  const groundedInTerrain = calculateDamage({
    attacker,
    defender,
    move: discharge,
    attackerState: neutralState,
    defenderState: neutralState,
    field: createField({ terrain: "Electric Terrain" }),
  });
  const ungroundedInTerrain = calculateDamage({
    attacker,
    defender,
    move: discharge,
    attackerState: { ...neutralState, grounded: false },
    defenderState: neutralState,
    field: createField({ terrain: "Electric Terrain" }),
  });

  // No terrain: spa 120 vs spd 120, power 100, STAB x1.5. base = floor(22*100*120/120/50)+2 = 46.
  // roll 85-100% -> 58-69 after STAB.
  assert.deepEqual([noTerrain.minDamage, noTerrain.maxDamage], [58, 69]);
  // Electric Terrain boosts power to floor(100*1.3)=130 for the grounded attacker.
  // base = floor(22*130*120/120/50)+2 = 59. roll 85-100% -> 75-88 after STAB.
  assert.deepEqual([groundedInTerrain.minDamage, groundedInTerrain.maxDamage], [75, 88]);
  assert.equal(groundedInTerrain.notes.includes("Electric Terrain boost"), true);
  // An ungrounded attacker (Levitate, Flying, etc.) does not get the terrain boost.
  assert.deepEqual([ungroundedInTerrain.minDamage, ungroundedInTerrain.maxDamage], [58, 69]);
});

test("infers airborne terrain immunity and lets Gravity ground the user", () => {
  const attacker = {
    id: "flyingattacker",
    name: "Flyingattacker",
    types: ["Electric", "Flying"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 100, spd: 80, spe: 50 },
  };
  const defender = {
    id: "terrain-target",
    name: "Terrain target",
    types: ["Normal"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 80, spd: 100, spe: 50 },
  };
  const thunderbolt = {
    id: "thunderbolt",
    name: "Thunderbolt",
    type: "Electric",
    category: "Special",
    basePower: 90,
  };
  const noTerrain = calculateDamage({
    attacker,
    defender,
    move: thunderbolt,
    attackerState: neutralState,
    defenderState: neutralState,
  });
  const electricTerrain = calculateDamage({
    attacker,
    defender,
    move: thunderbolt,
    attackerState: neutralState,
    defenderState: neutralState,
    field: createField({ terrain: "Electric Terrain" }),
  });
  const gravityTerrain = calculateDamage({
    attacker,
    defender,
    move: thunderbolt,
    attackerState: neutralState,
    defenderState: neutralState,
    field: createField({ terrain: "Electric Terrain", gravity: true }),
  });
  const levitateTerrain = calculateDamage({
    attacker: { ...attacker, types: ["Electric"] },
    defender,
    move: thunderbolt,
    attackerState: { ...neutralState, ability: { id: "levitate", name: "Levitate" } },
    defenderState: neutralState,
    field: createField({ terrain: "Electric Terrain" }),
  });
  const airBalloonTerrain = calculateDamage({
    attacker: { ...attacker, types: ["Electric"] },
    defender,
    move: thunderbolt,
    attackerState: { ...neutralState, item: { id: "airballoon", name: "Air Balloon" } },
    defenderState: neutralState,
    field: createField({ terrain: "Electric Terrain" }),
  });

  assert.deepEqual(electricTerrain.rolls, noTerrain.rolls);
  assert.equal(gravityTerrain.maxDamage > noTerrain.maxDamage, true);
  assert.deepEqual(levitateTerrain.rolls, noTerrain.rolls);
  assert.deepEqual(airBalloonTerrain.rolls, noTerrain.rolls);
});

test("golden: Misty Terrain halves Dragon damage into grounded targets only", () => {
  const attacker = {
    id: "dragonattacker",
    name: "Dragonattacker",
    types: ["Dragon"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 100, spd: 80, spe: 50 },
  };
  const defender = {
    id: "neutraltarget",
    name: "Neutraltarget",
    types: ["Normal"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 80, spd: 100, spe: 50 },
  };
  const dragonPulse = { id: "dragonpulse", name: "Dragon Pulse", type: "Dragon", category: "Special", basePower: 100 };

  const noTerrain = calculateDamage({
    attacker,
    defender,
    move: dragonPulse,
    attackerState: neutralState,
    defenderState: neutralState,
  });
  const groundedInMisty = calculateDamage({
    attacker,
    defender,
    move: dragonPulse,
    attackerState: neutralState,
    defenderState: neutralState,
    field: createField({ terrain: "Misty Terrain" }),
  });
  const ungroundedInMisty = calculateDamage({
    attacker,
    defender,
    move: dragonPulse,
    attackerState: neutralState,
    defenderState: { ...neutralState, grounded: false },
    field: createField({ terrain: "Misty Terrain" }),
  });

  // Same stats as the Electric Terrain case above: no terrain -> 58-69.
  assert.deepEqual([noTerrain.minDamage, noTerrain.maxDamage], [58, 69]);
  // Misty Terrain halves the move's base power into a grounded target: 50 BP -> base 24 -> 30-36.
  assert.deepEqual([groundedInMisty.minDamage, groundedInMisty.maxDamage], [30, 36]);
  assert.equal(groundedInMisty.notes.includes("Misty Terrain weakens Dragon moves"), true);
  // A Flying-type or otherwise ungrounded target is unaffected.
  assert.deepEqual([ungroundedInMisty.minDamage, ungroundedInMisty.maxDamage], [58, 69]);
});

test("golden: Grassy Terrain halves Earthquake and Bulldoze into grounded targets only", () => {
  const attacker = {
    id: "groundattacker",
    name: "Groundattacker",
    types: ["Ground"],
    baseStats: { hp: 80, atk: 100, def: 80, spa: 80, spd: 80, spe: 50 },
  };
  const defender = {
    id: "neutraltarget",
    name: "Neutraltarget",
    types: ["Normal"],
    baseStats: { hp: 80, atk: 80, def: 100, spa: 80, spd: 80, spe: 50 },
  };
  const earthquake = { id: "earthquake", name: "Earthquake", type: "Ground", category: "Physical", basePower: 100 };
  const bulldoze = { id: "bulldoze", name: "Bulldoze", type: "Ground", category: "Physical", basePower: 60 };

  const noTerrain = calculateDamage({
    attacker,
    defender,
    move: earthquake,
    attackerState: neutralState,
    defenderState: neutralState,
  });
  const groundedInGrassy = calculateDamage({
    attacker,
    defender,
    move: earthquake,
    attackerState: neutralState,
    defenderState: neutralState,
    field: createField({ terrain: "Grassy Terrain" }),
  });
  const ungroundedInGrassy = calculateDamage({
    attacker,
    defender,
    move: earthquake,
    attackerState: neutralState,
    defenderState: { ...neutralState, grounded: false },
    field: createField({ terrain: "Grassy Terrain" }),
  });
  const bulldozeInGrassy = calculateDamage({
    attacker,
    defender,
    move: bulldoze,
    attackerState: neutralState,
    defenderState: neutralState,
    field: createField({ terrain: "Grassy Terrain" }),
  });

  // atk 120 vs def 120, power 100, STAB x1.5 (Ground). base = floor(22*100*120/120/50)+2 = 46.
  // roll 85-100% -> 58-69 after STAB, same shape as the terrain cases above.
  assert.deepEqual([noTerrain.minDamage, noTerrain.maxDamage], [58, 69]);
  // Grassy Terrain halves Earthquake's base power into a grounded target: 50 BP -> 30-36.
  assert.deepEqual([groundedInGrassy.minDamage, groundedInGrassy.maxDamage], [30, 36]);
  assert.equal(groundedInGrassy.notes.includes("Grassy Terrain weakens ground-shaking moves"), true);
  // Not halved against an ungrounded (e.g. Flying) target.
  assert.deepEqual([ungroundedInGrassy.minDamage, ungroundedInGrassy.maxDamage], [58, 69]);
  // Bulldoze is halved by the same rule.
  assert.equal(bulldozeInGrassy.notes.includes("Grassy Terrain weakens ground-shaking moves"), true);
});

// -- P1-02 side conditions ---------------------------------------------------------------------
// Hand-computed against the pipeline documented in docs/ROADMAP.md steps 1 (power modifiers) and 12
// (final modifiers). Shared fixtures: a 100/100/100/100/100/50 Normal-type attacker/defender pair
// (both physical and special variants) so STAB always applies and the base damage is a round 46
// with no field conditions, matching the terrain golden tests above.

const physicalAttacker = {
  id: "physicalattacker",
  name: "Physicalattacker",
  types: ["Normal"],
  baseStats: { hp: 80, atk: 100, def: 80, spa: 80, spd: 80, spe: 50 },
};
const specialAttacker = {
  id: "specialattacker",
  name: "Specialattacker",
  types: ["Normal"],
  baseStats: { hp: 80, atk: 80, def: 80, spa: 100, spd: 80, spe: 50 },
};
const sideConditionDefender = {
  id: "neutraltarget",
  name: "Neutraltarget",
  types: ["Water"],
  baseStats: { hp: 80, atk: 80, def: 100, spa: 80, spd: 100, spe: 50 },
};
const physicalNormalMove = { id: "tackle", name: "Tackle", type: "Normal", category: "Physical", basePower: 100 };
const specialNormalMove = { id: "hypervoice", name: "Hyper Voice", type: "Normal", category: "Special", basePower: 100 };

test("golden: Helping Hand boosts move power and stacks with Life Orb (power step, then final-damage step)", () => {
  const noBoost = calculateDamage({
    attacker: physicalAttacker,
    defender: sideConditionDefender,
    move: physicalNormalMove,
    attackerState: neutralState,
    defenderState: neutralState,
  });
  const helpingHand = calculateDamage({
    attacker: physicalAttacker,
    defender: sideConditionDefender,
    move: physicalNormalMove,
    attackerState: neutralState,
    defenderState: neutralState,
    field: createField({ attackerSide: { helpingHand: true } }),
  });
  const helpingHandAndLifeOrb = calculateDamage({
    attacker: physicalAttacker,
    defender: sideConditionDefender,
    move: physicalNormalMove,
    attackerState: { ...neutralState, item: { id: "lifeorb", name: "Life Orb" } },
    defenderState: neutralState,
    field: createField({ attackerSide: { helpingHand: true } }),
  });

  // No boost: atk 100 vs def 100, power 100, STAB x1.5. base = floor(22*100*100/100/50)+2 = 46.
  assert.deepEqual([noBoost.minDamage, noBoost.maxDamage], [58, 69]);
  // Helping Hand raises power to 150 before the base-damage step: base = floor(22*150*100/100/50)+2 = 68.
  assert.deepEqual([helpingHand.minDamage, helpingHand.maxDamage], [85, 102]);
  assert.equal(helpingHand.notes.includes("Helping Hand"), true);
  // Life Orb (5324/4096) applies after STAB/type in the final-damage step, on top of Helping
  // Hand's power-step boost, with half-down rounding: 85 -> 110, 102 -> 133 (132.58 rounds up).
  assert.deepEqual([helpingHandAndLifeOrb.minDamage, helpingHandAndLifeOrb.maxDamage], [110, 133]);
});

test("golden: Battery boosts only special moves; Power Spot boosts either category", () => {
  const batterySpecial = calculateDamage({
    attacker: specialAttacker,
    defender: sideConditionDefender,
    move: specialNormalMove,
    attackerState: neutralState,
    defenderState: neutralState,
    field: createField({ attackerSide: { battery: true } }),
  });
  const batteryPhysical = calculateDamage({
    attacker: physicalAttacker,
    defender: sideConditionDefender,
    move: physicalNormalMove,
    attackerState: neutralState,
    defenderState: neutralState,
    field: createField({ attackerSide: { battery: true } }),
  });
  const powerSpot = calculateDamage({
    attacker: physicalAttacker,
    defender: sideConditionDefender,
    move: physicalNormalMove,
    attackerState: neutralState,
    defenderState: neutralState,
    field: createField({ attackerSide: { powerSpot: true } }),
  });

  // Battery raises the special move's power to 130: base = floor(22*130*100/100/50)+2 = 59.
  assert.deepEqual([batterySpecial.minDamage, batterySpecial.maxDamage], [75, 88]);
  assert.equal(batterySpecial.notes.includes("Battery"), true);
  // Battery does not touch a physical move.
  assert.deepEqual([batteryPhysical.minDamage, batteryPhysical.maxDamage], [58, 69]);
  assert.equal(batteryPhysical.notes.includes("Battery"), false);
  // Power Spot raises any category's power to 130, same 75-88 shape as Battery above.
  assert.deepEqual([powerSpot.minDamage, powerSpot.maxDamage], [75, 88]);
  assert.equal(powerSpot.notes.includes("Power Spot"), true);
});

test("golden: Steely Spirit boosts only Steel-type moves", () => {
  const steelMove = { id: "ironhead", name: "Iron Head", type: "Steel", category: "Physical", basePower: 100 };
  const boosted = calculateDamage({
    attacker: physicalAttacker,
    defender: sideConditionDefender,
    move: steelMove,
    attackerState: neutralState,
    defenderState: neutralState,
    field: createField({ attackerSide: { steelySpirit: true } }),
  });
  const notBoosted = calculateDamage({
    attacker: physicalAttacker,
    defender: sideConditionDefender,
    move: physicalNormalMove,
    attackerState: neutralState,
    defenderState: neutralState,
    field: createField({ attackerSide: { steelySpirit: true } }),
  });

  // Steely Spirit raises Iron Head's power to 150 (no STAB — the attacker isn't Steel-type),
  // base = floor(22*150*100/100/50)+2 = 68. Steel is not very effective into Water (x0.5):
  // floor(68*0.85)=57, floor(68*1)=68, halved to 28/34.
  assert.deepEqual([boosted.minDamage, boosted.maxDamage], [28, 34]);
  assert.equal(boosted.notes.includes("Steely Spirit"), true);
  // A non-Steel move on the same side is untouched.
  assert.deepEqual([notBoosted.minDamage, notBoosted.maxDamage], [58, 69]);
  assert.equal(notBoosted.notes.includes("Steely Spirit"), false);
});

test("golden: Reflect halves physical damage (x2/3 in doubles, x1/2 in singles), never special", () => {
  const doublesReflect = calculateDamage({
    attacker: physicalAttacker,
    defender: sideConditionDefender,
    move: physicalNormalMove,
    attackerState: neutralState,
    defenderState: neutralState,
    field: createField({ defenderSide: { reflect: true } }),
  });
  const singlesReflect = calculateDamage({
    attacker: physicalAttacker,
    defender: sideConditionDefender,
    move: physicalNormalMove,
    attackerState: neutralState,
    defenderState: neutralState,
    field: createField({ format: "singles", defenderSide: { reflect: true } }),
  });
  const reflectVsSpecial = calculateDamage({
    attacker: specialAttacker,
    defender: sideConditionDefender,
    move: specialNormalMove,
    attackerState: neutralState,
    defenderState: neutralState,
    field: createField({ defenderSide: { reflect: true } }),
  });

  // No-field base is 58-69 (see the Helping Hand test above); doubles Reflect applies 2732/4096
  // with half-down rounding: 58 -> 38.69 -> 39, 69 -> 46.02 -> 46.
  assert.deepEqual([doublesReflect.minDamage, doublesReflect.maxDamage], [39, 46]);
  assert.equal(doublesReflect.notes.includes("Reflect"), true);
  // Singles Reflect applies x1/2: floor(58*0.5)=29, floor(69*0.5)=34.
  assert.deepEqual([singlesReflect.minDamage, singlesReflect.maxDamage], [29, 34]);
  // Reflect never reduces a special move.
  assert.deepEqual([reflectVsSpecial.minDamage, reflectVsSpecial.maxDamage], [58, 69]);
  assert.equal(reflectVsSpecial.notes.includes("Reflect"), false);
});

test("golden: Light Screen halves special damage only; Aurora Veil covers both and never stacks with the others", () => {
  const lightScreen = calculateDamage({
    attacker: specialAttacker,
    defender: sideConditionDefender,
    move: specialNormalMove,
    attackerState: neutralState,
    defenderState: neutralState,
    field: createField({ defenderSide: { lightScreen: true } }),
  });
  const auroraVeilPhysical = calculateDamage({
    attacker: physicalAttacker,
    defender: sideConditionDefender,
    move: physicalNormalMove,
    attackerState: neutralState,
    defenderState: neutralState,
    field: createField({ defenderSide: { auroraVeil: true } }),
  });
  const auroraVeilAndReflect = calculateDamage({
    attacker: physicalAttacker,
    defender: sideConditionDefender,
    move: physicalNormalMove,
    attackerState: neutralState,
    defenderState: neutralState,
    field: createField({ defenderSide: { reflect: true, auroraVeil: true } }),
  });

  // Same 2732/4096 doubles shape as Reflect: 39-46.
  assert.deepEqual([lightScreen.minDamage, lightScreen.maxDamage], [39, 46]);
  assert.equal(lightScreen.notes.includes("Light Screen"), true);
  assert.deepEqual([auroraVeilPhysical.minDamage, auroraVeilPhysical.maxDamage], [39, 46]);
  assert.equal(auroraVeilPhysical.notes.includes("Aurora Veil"), true);
  // Reflect + Aurora Veil active together only ever apply one screen multiplier.
  assert.deepEqual([auroraVeilAndReflect.minDamage, auroraVeilAndReflect.maxDamage], [39, 46]);
  assert.deepEqual(auroraVeilAndReflect.notes.filter((note) => note === "Reflect" || note === "Aurora Veil"), [
    "Aurora Veil",
  ]);
});

test("golden: a critical hit ignores all three screens but not Friend Guard, which always applies", () => {
  const critIgnoresReflect = calculateDamage({
    attacker: physicalAttacker,
    defender: sideConditionDefender,
    move: physicalNormalMove,
    attackerState: neutralState,
    defenderState: neutralState,
    field: createField({ defenderSide: { reflect: true } }),
    critical: true,
  });
  const friendGuard = calculateDamage({
    attacker: physicalAttacker,
    defender: sideConditionDefender,
    move: physicalNormalMove,
    attackerState: neutralState,
    defenderState: neutralState,
    field: createField({ defenderSide: { friendGuard: true } }),
  });
  const friendGuardOnCrit = calculateDamage({
    attacker: physicalAttacker,
    defender: sideConditionDefender,
    move: physicalNormalMove,
    attackerState: neutralState,
    defenderState: neutralState,
    field: createField({ defenderSide: { friendGuard: true } }),
    critical: true,
  });
  const friendGuardAndReflect = calculateDamage({
    attacker: physicalAttacker,
    defender: sideConditionDefender,
    move: physicalNormalMove,
    attackerState: neutralState,
    defenderState: neutralState,
    field: createField({ defenderSide: { reflect: true, friendGuard: true } }),
  });

  // Crit base (x1.5 crit multiplier ahead of the roll): floor(46*1.5)=69, roll 85-100% -> 87-103,
  // with no Reflect discount at all.
  assert.deepEqual([critIgnoresReflect.minDamage, critIgnoresReflect.maxDamage], [87, 103]);
  assert.equal(critIgnoresReflect.notes.includes("Reflect"), false);
  // Friend Guard x0.75 on the no-field 58-69 base, rounded half down: 43.5 -> 43, 51.75 -> 52.
  assert.deepEqual([friendGuard.minDamage, friendGuard.maxDamage], [43, 52]);
  // Friend Guard still applies on a crit (only the screens are crit-skipped): 87*0.75 -> 65, 103*0.75 -> 77.
  assert.deepEqual([friendGuardOnCrit.minDamage, friendGuardOnCrit.maxDamage], [65, 77]);
  assert.equal(friendGuardOnCrit.notes.includes("Friend Guard"), true);
  // Friend Guard stacks multiplicatively with a screen (different modifier kinds): the doubles
  // Reflect (2732) chained with Friend Guard (3072) is 2049/4096: 58 -> 29.01 -> 29, 69 -> 34.52 -> 35.
  assert.deepEqual([friendGuardAndReflect.minDamage, friendGuardAndReflect.maxDamage], [29, 35]);
});

test("P2-07 applies full-HP defensive ability damage reductions", () => {
  const attacker = {
    id: "defenseabilityuser",
    name: "Defenseabilityuser",
    types: ["Dragon", "Fire", "Ghost"],
    baseStats: { hp: 80, atk: 120, def: 80, spa: 120, spd: 80, spe: 50 },
  };
  const defender = {
    id: "defenseabilitytarget",
    name: "Defenseabilitytarget",
    types: ["Dragon"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 80, spd: 80, spe: 50 },
  };
  const dragonClaw = { id: "dragonclaw", name: "Dragon Claw", type: "Dragon", category: "Physical", basePower: 80 };
  const dragonPulse = { id: "dragonpulse", name: "Dragon Pulse", type: "Dragon", category: "Special", basePower: 85 };

  const normal = calculateDamage({ attacker, defender, move: dragonClaw, attackerState: neutralState, defenderState: neutralState });
  const multiscale = calculateDamage({
    attacker,
    defender,
    move: dragonClaw,
    attackerState: neutralState,
    defenderState: { ...neutralState, ability: { id: "multiscale", name: "Multiscale" } },
  });
  const chippedMultiscale = calculateDamage({
    attacker,
    defender,
    move: dragonClaw,
    attackerState: neutralState,
    defenderState: { ...neutralState, ability: { id: "multiscale", name: "Multiscale" }, currentHpFraction: 0.99 },
  });
  const shadowShield = calculateDamage({
    attacker,
    defender,
    move: dragonPulse,
    attackerState: neutralState,
    defenderState: { ...neutralState, ability: { id: "shadowshield", name: "Shadow Shield" } },
  });
  const teraShell = calculateDamage({
    attacker,
    defender,
    move: dragonClaw,
    attackerState: neutralState,
    defenderState: { ...neutralState, ability: { id: "terashell", name: "Tera Shell" } },
  });
  const chippedTeraShell = calculateDamage({
    attacker,
    defender,
    move: dragonClaw,
    attackerState: neutralState,
    defenderState: { ...neutralState, ability: { id: "terashell", name: "Tera Shell" }, currentHpFraction: 0.99 },
  });

  assert.equal(multiscale.notes.includes("Multiscale"), true);
  assert.equal(shadowShield.notes.includes("Shadow Shield"), true);
  assert.equal(multiscale.maxDamage < normal.maxDamage, true);
  assert.deepEqual([chippedMultiscale.minDamage, chippedMultiscale.maxDamage], [normal.minDamage, normal.maxDamage]);
  assert.equal(teraShell.typeMultiplier, 0.5);
  assert.equal(teraShell.notes.includes("Tera Shell"), true);
  assert.equal(teraShell.maxDamage < normal.maxDamage, true);
  assert.deepEqual([chippedTeraShell.minDamage, chippedTeraShell.maxDamage], [normal.minDamage, normal.maxDamage]);
});

test("P2-07 applies defensive stat and incoming-type ability modifiers", () => {
  const attacker = {
    id: "defensivemodifieruser",
    name: "Defensivemodifieruser",
    types: ["Fire", "Ghost", "Normal"],
    baseStats: { hp: 80, atk: 120, def: 80, spa: 120, spd: 80, spe: 50 },
  };
  const defender = {
    id: "defensivemodifiertarget",
    name: "Defensivemodifiertarget",
    types: ["Normal"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 80, spd: 80, spe: 50 },
  };
  const flamethrower = { id: "flamethrower", name: "Flamethrower", type: "Fire", category: "Special", basePower: 90 };
  const shadowBall = { id: "shadowball", name: "Shadow Ball", type: "Ghost", category: "Special", basePower: 80 };
  const quickAttack = { id: "quickattack", name: "Quick Attack", type: "Normal", category: "Physical", basePower: 40 };

  const fire = calculateDamage({ attacker, defender, move: flamethrower, attackerState: neutralState, defenderState: neutralState });
  const thickFat = calculateDamage({
    attacker,
    defender,
    move: flamethrower,
    attackerState: neutralState,
    defenderState: { ...neutralState, ability: { id: "thickfat", name: "Thick Fat" } },
  });
  const heatproof = calculateDamage({
    attacker,
    defender,
    move: flamethrower,
    attackerState: neutralState,
    defenderState: { ...neutralState, ability: { id: "heatproof", name: "Heatproof" } },
  });
  const waterBubble = calculateDamage({
    attacker,
    defender,
    move: flamethrower,
    attackerState: neutralState,
    defenderState: { ...neutralState, ability: { id: "waterbubble", name: "Water Bubble" } },
  });
  const ghostTarget = { ...defender, types: ["Psychic"] };
  const ghost = calculateDamage({ attacker, defender: ghostTarget, move: shadowBall, attackerState: neutralState, defenderState: neutralState });
  const purifyingSalt = calculateDamage({
    attacker,
    defender: ghostTarget,
    move: shadowBall,
    attackerState: neutralState,
    defenderState: { ...neutralState, ability: { id: "purifyingsalt", name: "Purifying Salt" } },
  });
  const physical = calculateDamage({ attacker, defender, move: quickAttack, attackerState: neutralState, defenderState: neutralState });
  const furCoat = calculateDamage({
    attacker,
    defender,
    move: quickAttack,
    attackerState: neutralState,
    defenderState: { ...neutralState, ability: { id: "furcoat", name: "Fur Coat" } },
  });
  const marvelScale = calculateDamage({
    attacker,
    defender,
    move: quickAttack,
    attackerState: neutralState,
    defenderState: { ...neutralState, ability: { id: "marvelscale", name: "Marvel Scale" }, status: "burn" },
  });
  const grassPelt = calculateDamage({
    attacker,
    defender,
    move: quickAttack,
    attackerState: neutralState,
    defenderState: { ...neutralState, ability: { id: "grasspelt", name: "Grass Pelt" } },
    field: createField({ terrain: "Grassy Terrain" }),
  });

  for (const [result, label, baseline] of [
    [thickFat, "Thick Fat", fire],
    [heatproof, "Heatproof", fire],
    [waterBubble, "Water Bubble", fire],
    [purifyingSalt, "Purifying Salt", ghost],
    [furCoat, "Fur Coat", physical],
    [marvelScale, "Marvel Scale", physical],
    [grassPelt, "Grass Pelt", physical],
  ]) {
    assert.equal(result.notes.includes(label), true, label);
    assert.equal(result.maxDamage < baseline.maxDamage, true, label);
  }
});

test("applies Water Bubble at the effective-stat stage and suppresses burn state", () => {
  const attacker = {
    id: "waterbubbleuser",
    name: "Waterbubbleuser",
    types: ["Normal"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 51, spd: 80, spe: 50 },
  };
  const effectiveStatReference = {
    ...attacker,
    baseStats: { ...attacker.baseStats, spa: 193 },
  };
  const defender = {
    id: "waterbubbletarget",
    name: "Waterbubbletarget",
    types: ["Normal"],
    baseStats: { hp: 80, atk: 80, def: 50, spa: 80, spd: 50, spe: 50 },
  };
  const waterMove = { id: "watermove", name: "Water Move", type: "Water", category: "Special", basePower: 90 };
  const fireMove = { id: "firemove", name: "Fire Move", type: "Fire", category: "Special", basePower: 90 };
  const physicalMove = { id: "physicalmove", name: "Physical Move", type: "Normal", category: "Physical", basePower: 90 };
  const hex = { id: "hex", name: "Hex", type: "Ghost", category: "Special", basePower: 65 };
  const waterBubble = { ...neutralState, ability: { id: "waterbubble", name: "Water Bubble" } };
  const choiceSpecsWaterBubble = {
    ...waterBubble,
    item: { id: "choicespecs", name: "Choice Specs" },
  };

  const boostedWater = calculateDamage({
    attacker,
    defender,
    move: waterMove,
    attackerState: choiceSpecsWaterBubble,
    defenderState: neutralState,
  });
  const waterReference = calculateDamage({
    attacker: effectiveStatReference,
    defender,
    move: waterMove,
    attackerState: neutralState,
    defenderState: neutralState,
  });
  assert.deepEqual([boostedWater.minDamage, boostedWater.maxDamage], [waterReference.minDamage, waterReference.maxDamage]);

  const fireAttacker = {
    ...attacker,
    baseStats: { ...attacker.baseStats, spa: 81 },
  };
  const halvedStatReference = {
    ...fireAttacker,
    baseStats: { ...fireAttacker.baseStats, spa: 30 },
  };
  const incomingFire = calculateDamage({
    attacker: fireAttacker,
    defender,
    move: fireMove,
    attackerState: neutralState,
    defenderState: waterBubble,
  });
  const fireReference = calculateDamage({
    attacker: halvedStatReference,
    defender,
    move: fireMove,
    attackerState: neutralState,
    defenderState: neutralState,
  });
  assert.deepEqual([incomingFire.minDamage, incomingFire.maxDamage], [fireReference.minDamage, fireReference.maxDamage]);

  const burnedWaterBubble = calculateDamage({
    attacker,
    defender,
    move: physicalMove,
    attackerState: { ...waterBubble, status: "burn" },
    defenderState: neutralState,
  });
  const healthy = calculateDamage({
    attacker,
    defender,
    move: physicalMove,
    attackerState: neutralState,
    defenderState: neutralState,
  });
  assert.deepEqual([burnedWaterBubble.minDamage, burnedWaterBubble.maxDamage], [healthy.minDamage, healthy.maxDamage]);

  const burnedTargetHex = calculateDamage({
    attacker,
    defender,
    move: hex,
    attackerState: neutralState,
    defenderState: { ...waterBubble, status: "burn" },
  });
  const healthyTargetHex = calculateDamage({
    attacker,
    defender,
    move: hex,
    attackerState: neutralState,
    defenderState: neutralState,
  });
  assert.deepEqual([burnedTargetHex.minDamage, burnedTargetHex.maxDamage], [healthyTargetHex.minDamage, healthyTargetHex.maxDamage]);
});

test("P2-07 applies Unaware in the correct damage directions", () => {
  const attacker = {
    id: "unawareuser",
    name: "Unawareuser",
    types: ["Normal"],
    baseStats: { hp: 80, atk: 120, def: 80, spa: 80, spd: 80, spe: 50 },
  };
  const defender = {
    id: "unawaretarget",
    name: "Unawaretarget",
    types: ["Normal"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 80, spd: 80, spe: 50 },
  };
  const slash = { id: "slash", name: "Slash", type: "Normal", category: "Physical", basePower: 70 };
  const neutral = calculateDamage({ attacker, defender, move: slash, attackerState: neutralState, defenderState: neutralState });
  const boostedAttacker = calculateDamage({
    attacker,
    defender,
    move: slash,
    attackerState: { ...neutralState, stages: { ...neutralState.stages, atk: 4 } },
    defenderState: neutralState,
  });
  const defenderUnaware = calculateDamage({
    attacker,
    defender,
    move: slash,
    attackerState: { ...neutralState, stages: { ...neutralState.stages, atk: 4 } },
    defenderState: { ...neutralState, ability: { id: "unaware", name: "Unaware" } },
  });
  const boostedDefender = calculateDamage({
    attacker,
    defender,
    move: slash,
    attackerState: neutralState,
    defenderState: { ...neutralState, stages: { ...neutralState.stages, def: 4 } },
  });
  const attackerUnaware = calculateDamage({
    attacker,
    defender,
    move: slash,
    attackerState: { ...neutralState, ability: { id: "unaware", name: "Unaware" } },
    defenderState: { ...neutralState, stages: { ...neutralState.stages, def: 4 } },
  });

  assert.equal(boostedAttacker.maxDamage > neutral.maxDamage, true);
  assert.deepEqual([defenderUnaware.minDamage, defenderUnaware.maxDamage], [neutral.minDamage, neutral.maxDamage]);
  assert.equal(boostedDefender.maxDamage < neutral.maxDamage, true);
  assert.deepEqual([attackerUnaware.minDamage, attackerUnaware.maxDamage], [neutral.minDamage, neutral.maxDamage]);
  assert.equal(defenderUnaware.notes.includes("Unaware"), true);
  assert.equal(attackerUnaware.notes.includes("Unaware"), true);
});

test("P2-07 applies defensive ability immunities and ability suppression", () => {
  const attacker = {
    id: "abilityimmunityuser",
    name: "Abilityimmunityuser",
    types: ["Electric", "Ground", "Fire", "Grass", "Water"],
    baseStats: { hp: 80, atk: 120, def: 80, spa: 120, spd: 80, spe: 50 },
  };
  const defender = {
    id: "abilityimmunitytarget",
    name: "Abilityimmunitytarget",
    types: ["Water"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 80, spd: 80, spe: 50 },
  };
  const thunderbolt = { id: "thunderbolt", name: "Thunderbolt", type: "Electric", category: "Special", basePower: 90 };
  const earthquake = { id: "earthquake", name: "Earthquake", type: "Ground", category: "Physical", basePower: 100 };
  const flamethrower = { id: "flamethrower", name: "Flamethrower", type: "Fire", category: "Special", basePower: 90 };
  const leafBlade = { id: "leafblade", name: "Leaf Blade", type: "Grass", category: "Physical", basePower: 90 };
  const waterPulse = { id: "waterpulse", name: "Water Pulse", type: "Water", category: "Special", basePower: 60 };
  const immunityCases = [
    [thunderbolt, "voltabsorb", "Volt Absorb"],
    [thunderbolt, "motordrive", "Motor Drive"],
    [thunderbolt, "lightningrod", "Lightning Rod"],
    [waterPulse, "waterabsorb", "Water Absorb"],
    [waterPulse, "stormdrain", "Storm Drain"],
    [leafBlade, "sapsipper", "Sap Sipper"],
    [flamethrower, "wellbakedbody", "Well-Baked Body"],
  ];

  for (const [move, id, name] of immunityCases) {
    const result = calculateDamage({
      attacker,
      defender,
      move,
      attackerState: neutralState,
      defenderState: { ...neutralState, ability: { id, name } },
    });
    assert.deepEqual([result.minDamage, result.maxDamage], [0, 0], name);
    assert.equal(result.notes.includes("Immune (ability)"), true, name);
    assert.equal(result.notes.includes(name), true, name);
  }

  const shedinja = { ...defender, id: "shedinja", name: "Shedinja", types: ["Bug", "Ghost"] };
  const wonderGuardNeutral = calculateDamage({
    attacker,
    defender: shedinja,
    move: leafBlade,
    attackerState: neutralState,
    defenderState: { ...neutralState, ability: { id: "wonderguard", name: "Wonder Guard" } },
  });
  const wonderGuardSuperEffective = calculateDamage({
    attacker,
    defender: shedinja,
    move: flamethrower,
    attackerState: neutralState,
    defenderState: { ...neutralState, ability: { id: "wonderguard", name: "Wonder Guard" } },
  });
  const levitate = calculateDamage({
    attacker,
    defender,
    move: earthquake,
    attackerState: neutralState,
    defenderState: { ...neutralState, ability: { id: "levitate", name: "Levitate" } },
  });
  const moldBreaker = calculateDamage({
    attacker,
    defender,
    move: earthquake,
    attackerState: { ...neutralState, ability: { id: "moldbreaker", name: "Mold Breaker" } },
    defenderState: { ...neutralState, ability: { id: "levitate", name: "Levitate" } },
  });

  assert.deepEqual([wonderGuardNeutral.minDamage, wonderGuardNeutral.maxDamage], [0, 0]);
  assert.equal(wonderGuardNeutral.notes.includes("Wonder Guard"), true);
  assert.equal(wonderGuardSuperEffective.minDamage > 0, true);
  assert.deepEqual([levitate.minDamage, levitate.maxDamage], [0, 0]);
  assert.equal(moldBreaker.minDamage > 0, true);
  assert.equal(moldBreaker.notes.includes("Mold Breaker"), true);
});

test("P2-07 Neutralizing Gas suppresses attacker and defender ability modifiers", () => {
  const attacker = {
    id: "neutralizinggasuser",
    name: "Neutralizinggasuser",
    types: ["Normal"],
    baseStats: { hp: 80, atk: 120, def: 80, spa: 80, spd: 80, spe: 50 },
  };
  const defender = {
    id: "neutralizinggastarget",
    name: "Neutralizinggastarget",
    types: ["Normal"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 80, spd: 80, spe: 50 },
  };
  const slash = { id: "slash", name: "Slash", type: "Normal", category: "Physical", basePower: 70 };
  const normal = calculateDamage({ attacker, defender, move: slash, attackerState: neutralState, defenderState: neutralState });
  const hugePower = calculateDamage({
    attacker,
    defender,
    move: slash,
    attackerState: { ...neutralState, ability: { id: "hugepower", name: "Huge Power" } },
    defenderState: neutralState,
  });
  const hugePowerSuppressed = calculateDamage({
    attacker,
    defender,
    move: slash,
    attackerState: { ...neutralState, ability: { id: "hugepower", name: "Huge Power" } },
    defenderState: { ...neutralState, ability: { id: "neutralizinggas", name: "Neutralizing Gas" } },
  });
  const multiscale = calculateDamage({
    attacker,
    defender,
    move: slash,
    attackerState: neutralState,
    defenderState: { ...neutralState, ability: { id: "multiscale", name: "Multiscale" } },
  });
  const multiscaleSuppressed = calculateDamage({
    attacker,
    defender,
    move: slash,
    attackerState: { ...neutralState, ability: { id: "neutralizinggas", name: "Neutralizing Gas" } },
    defenderState: { ...neutralState, ability: { id: "multiscale", name: "Multiscale" } },
  });

  assert.equal(hugePower.maxDamage > normal.maxDamage, true);
  assert.deepEqual([hugePowerSuppressed.minDamage, hugePowerSuppressed.maxDamage], [normal.minDamage, normal.maxDamage]);
  assert.equal(hugePowerSuppressed.notes.includes("Huge Power"), false);
  assert.equal(multiscale.maxDamage < normal.maxDamage, true);
  assert.deepEqual([multiscaleSuppressed.minDamage, multiscaleSuppressed.maxDamage], [normal.minDamage, normal.maxDamage]);
  assert.equal(multiscaleSuppressed.notes.includes("Multiscale"), false);
});

test("P2-07 applies Sturdy, Ice Face, and Heavy Metal defensive mechanics", () => {
  const attacker = {
    id: "defenseutilityuser",
    name: "Defenseutilityuser",
    types: ["Normal", "Fighting", "Steel"],
    weightkg: 100,
    baseStats: { hp: 80, atk: 180, def: 80, spa: 80, spd: 80, spe: 50 },
  };
  const defender = {
    id: "defenseutilitytarget",
    name: "Defenseutilitytarget",
    types: ["Normal"],
    weightkg: 20,
    baseStats: { hp: 1, atk: 80, def: 1, spa: 80, spd: 80, spe: 50 },
  };
  const targetState = { ...neutralState, sp: { ...neutralState.sp, hp: 0, def: 0 } };
  const gigaImpact = { id: "gigaimpact", name: "Giga Impact", type: "Normal", category: "Physical", basePower: 150 };
  const lowKick = { id: "lowkick", name: "Low Kick", type: "Fighting", category: "Physical", basePower: 0 };
  const heavySlam = { id: "heavyslam", name: "Heavy Slam", type: "Steel", category: "Physical", basePower: 0 };

  const sturdy = calculateDamage({
    attacker,
    defender,
    move: gigaImpact,
    attackerState: neutralState,
    defenderState: { ...targetState, ability: { id: "sturdy", name: "Sturdy" } },
  });
  const chippedSturdy = calculateDamage({
    attacker,
    defender,
    move: gigaImpact,
    attackerState: neutralState,
    defenderState: { ...targetState, ability: { id: "sturdy", name: "Sturdy" }, currentHpFraction: 0.99 },
  });
  const iceFace = calculateDamage({
    attacker,
    defender,
    move: gigaImpact,
    attackerState: neutralState,
    defenderState: { ...targetState, ability: { id: "iceface", name: "Ice Face" } },
  });
  const brokenIceFace = calculateDamage({
    attacker,
    defender,
    move: gigaImpact,
    attackerState: neutralState,
    defenderState: { ...targetState, ability: { id: "iceface", name: "Ice Face" }, iceFaceIntact: false },
  });
  const lightTargetLowKick = calculateDamage({
    attacker,
    defender,
    move: lowKick,
    attackerState: neutralState,
    defenderState: targetState,
  });
  const heavyMetalLowKick = calculateDamage({
    attacker,
    defender,
    move: lowKick,
    attackerState: neutralState,
    defenderState: { ...targetState, ability: { id: "heavymetal", name: "Heavy Metal" } },
  });
  const lightTargetHeavySlam = calculateDamage({
    attacker,
    defender,
    move: heavySlam,
    attackerState: neutralState,
    defenderState: targetState,
  });
  const heavyMetalHeavySlam = calculateDamage({
    attacker,
    defender,
    move: heavySlam,
    attackerState: neutralState,
    defenderState: { ...targetState, ability: { id: "heavymetal", name: "Heavy Metal" } },
  });

  assert.equal(sturdy.ko.text, "survives with Sturdy at full HP");
  assert.notEqual(chippedSturdy.ko.text, "survives with Sturdy at full HP");
  assert.deepEqual([iceFace.minDamage, iceFace.maxDamage], [0, 0]);
  assert.equal(iceFace.notes.includes("Ice Face intact (first hit negated)"), true);
  assert.equal(brokenIceFace.minDamage > 0, true);
  assert.equal(lightTargetLowKick.notes.includes("Low Kick power 40"), true);
  assert.equal(heavyMetalLowKick.notes.includes("Low Kick power 60"), true);
  assert.equal(lightTargetHeavySlam.notes.includes("Heavy Slam power 120"), true);
  assert.equal(heavyMetalHeavySlam.notes.includes("Heavy Slam power 60"), true);
});

test("P2-08 applies global ruin stat modifiers without self-debuffing", () => {
  const attacker = {
    id: "ruinuser",
    name: "Ruinuser",
    types: ["Normal", "Psychic"],
    baseStats: { hp: 80, atk: 120, def: 80, spa: 120, spd: 80, spe: 50 },
  };
  const defender = {
    id: "ruintarget",
    name: "Ruintarget",
    types: ["Normal"],
    baseStats: { hp: 80, atk: 80, def: 100, spa: 80, spd: 100, spe: 50 },
  };
  const slash = { id: "slash", name: "Slash", type: "Normal", category: "Physical", basePower: 70 };
  const psychic = { id: "psychic", name: "Psychic", type: "Psychic", category: "Special", basePower: 90 };
  const baselinePhysical = calculateDamage({ attacker, defender, move: slash, attackerState: neutralState, defenderState: neutralState });
  const baselineSpecial = calculateDamage({ attacker, defender, move: psychic, attackerState: neutralState, defenderState: neutralState });

  const tablets = calculateDamage({
    attacker,
    defender,
    move: slash,
    attackerState: neutralState,
    defenderState: { ...neutralState, ability: { id: "tabletsofruin", name: "Tablets of Ruin" } },
  });
  const vessel = calculateDamage({
    attacker,
    defender,
    move: psychic,
    attackerState: neutralState,
    defenderState: { ...neutralState, ability: { id: "vesselofruin", name: "Vessel of Ruin" } },
  });
  const sword = calculateDamage({
    attacker,
    defender,
    move: slash,
    attackerState: { ...neutralState, ability: { id: "swordofruin", name: "Sword of Ruin" } },
    defenderState: neutralState,
  });
  const beads = calculateDamage({
    attacker,
    defender,
    move: psychic,
    attackerState: { ...neutralState, ability: { id: "beadsofruin", name: "Beads of Ruin" } },
    defenderState: neutralState,
  });
  const ownTablets = calculateDamage({
    attacker,
    defender,
    move: slash,
    attackerState: { ...neutralState, ability: { id: "tabletsofruin", name: "Tablets of Ruin" } },
    defenderState: neutralState,
  });

  assert.equal(tablets.maxDamage < baselinePhysical.maxDamage, true);
  assert.equal(vessel.maxDamage < baselineSpecial.maxDamage, true);
  assert.equal(sword.minDamage > baselinePhysical.minDamage, true);
  assert.equal(beads.minDamage > baselineSpecial.minDamage, true);
  assert.deepEqual([ownTablets.minDamage, ownTablets.maxDamage], [baselinePhysical.minDamage, baselinePhysical.maxDamage]);
  for (const [result, label] of [[tablets, "Tablets of Ruin"], [vessel, "Vessel of Ruin"], [sword, "Sword of Ruin"], [beads, "Beads of Ruin"]]) {
    assert.equal(result.notes.includes(label), true, label);
  }
});

test("P2-08 applies paradox boosts from weather terrain or Booster Energy", () => {
  const flutterMane = {
    id: "fluttermane",
    name: "Flutter Mane",
    types: ["Ghost", "Fairy"],
    baseStats: { hp: 55, atk: 55, def: 55, spa: 135, spd: 135, spe: 135 },
  };
  const ironHands = {
    id: "ironhands",
    name: "Iron Hands",
    types: ["Fighting", "Electric"],
    baseStats: { hp: 154, atk: 140, def: 108, spa: 50, spd: 68, spe: 50 },
  };
  const target = {
    id: "paradoxtarget",
    name: "Paradoxtarget",
    types: ["Normal"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 80, spd: 80, spe: 50 },
  };
  const moonblast = { id: "moonblast", name: "Moonblast", type: "Fairy", category: "Special", basePower: 95 };
  const drainPunch = { id: "drainpunch", name: "Drain Punch", type: "Fighting", category: "Physical", basePower: 75 };

  const normalFlutter = calculateDamage({ attacker: flutterMane, defender: target, move: moonblast, attackerState: neutralState, defenderState: neutralState });
  const sunFlutter = calculateDamage({
    attacker: flutterMane,
    defender: target,
    move: moonblast,
    attackerState: { ...neutralState, ability: { id: "protosynthesis", name: "Protosynthesis" } },
    defenderState: neutralState,
    field: createField({ weather: "SunnyDay" }),
  });
  const boosterFlutter = calculateDamage({
    attacker: flutterMane,
    defender: target,
    move: moonblast,
    attackerState: { ...neutralState, ability: { id: "protosynthesis", name: "Protosynthesis" }, boosterEnergy: true },
    defenderState: neutralState,
  });
  const normalHands = calculateDamage({ attacker: ironHands, defender: target, move: drainPunch, attackerState: neutralState, defenderState: neutralState });
  const electricHands = calculateDamage({
    attacker: ironHands,
    defender: target,
    move: drainPunch,
    attackerState: { ...neutralState, ability: { id: "quarkdrive", name: "Quark Drive" } },
    defenderState: neutralState,
    field: createField({ terrain: "Electric Terrain" }),
  });

  assert.equal(sunFlutter.maxDamage > normalFlutter.maxDamage, true);
  assert.equal(boosterFlutter.maxDamage > normalFlutter.maxDamage, true);
  assert.equal(electricHands.maxDamage > normalHands.maxDamage, true);
  assert.equal(sunFlutter.notes.includes("Protosynthesis SpA"), true);
  assert.equal(boosterFlutter.notes.includes("Protosynthesis SpA"), true);
  assert.equal(electricHands.notes.includes("Quark Drive Atk"), true);
});

test("P2-08 applies Defeatist Flower Gift Dry Skin and Ripen damage modifiers", () => {
  const attacker = {
    id: "p2abilityuser",
    name: "P2abilityuser",
    types: ["Fire", "Water", "Grass"],
    baseStats: { hp: 80, atk: 120, def: 80, spa: 120, spd: 80, spe: 50 },
  };
  const defender = {
    id: "p2abilitytarget",
    name: "P2abilitytarget",
    types: ["Water"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 80, spd: 120, spe: 50 },
  };
  const firePunch = { id: "firepunch", name: "Fire Punch", type: "Fire", category: "Physical", basePower: 75 };
  const flamethrower = { id: "flamethrower", name: "Flamethrower", type: "Fire", category: "Special", basePower: 90 };
  const hydroPump = { id: "hydropump", name: "Hydro Pump", type: "Water", category: "Special", basePower: 110 };
  const leafBlade = { id: "leafblade", name: "Leaf Blade", type: "Grass", category: "Physical", basePower: 90 };

  const normalPhysical = calculateDamage({ attacker, defender, move: firePunch, attackerState: neutralState, defenderState: neutralState });
  const defeatist = calculateDamage({
    attacker,
    defender,
    move: firePunch,
    attackerState: { ...neutralState, ability: { id: "defeatist", name: "Defeatist" }, currentHpFraction: 0.5 },
    defenderState: neutralState,
  });
  const flowerGiftAttack = calculateDamage({
    attacker,
    defender,
    move: firePunch,
    attackerState: { ...neutralState, ability: { id: "flowergift", name: "Flower Gift" } },
    defenderState: neutralState,
    field: createField({ weather: "SunnyDay" }),
  });
  const normalSpecial = calculateDamage({ attacker, defender, move: flamethrower, attackerState: neutralState, defenderState: neutralState });
  const sunSpecial = calculateDamage({
    attacker,
    defender,
    move: flamethrower,
    attackerState: neutralState,
    defenderState: neutralState,
    field: createField({ weather: "SunnyDay" }),
  });
  const flowerGiftDefense = calculateDamage({
    attacker,
    defender,
    move: flamethrower,
    attackerState: neutralState,
    defenderState: { ...neutralState, ability: { id: "flowergift", name: "Flower Gift" } },
    field: createField({ weather: "SunnyDay" }),
  });
  const drySkinFire = calculateDamage({
    attacker,
    defender,
    move: flamethrower,
    attackerState: neutralState,
    defenderState: { ...neutralState, ability: { id: "dryskin", name: "Dry Skin" } },
  });
  const drySkinWater = calculateDamage({
    attacker,
    defender,
    move: hydroPump,
    attackerState: neutralState,
    defenderState: { ...neutralState, ability: { id: "dryskin", name: "Dry Skin" } },
  });
  const berry = calculateDamage({
    attacker,
    defender,
    move: leafBlade,
    attackerState: neutralState,
    defenderState: { ...neutralState, item: { id: "rindoberry", name: "Rindo Berry" } },
  });
  const ripenBerry = calculateDamage({
    attacker,
    defender,
    move: leafBlade,
    attackerState: neutralState,
    defenderState: {
      ...neutralState,
      ability: { id: "ripen", name: "Ripen" },
      item: { id: "rindoberry", name: "Rindo Berry" },
    },
  });

  assert.equal(defeatist.maxDamage < normalPhysical.maxDamage, true);
  assert.equal(flowerGiftAttack.maxDamage > normalPhysical.maxDamage, true);
  assert.equal(flowerGiftDefense.maxDamage < sunSpecial.maxDamage, true);
  assert.equal(drySkinFire.minDamage > normalSpecial.minDamage, true);
  assert.deepEqual([drySkinWater.minDamage, drySkinWater.maxDamage], [0, 0]);
  assert.equal(ripenBerry.maxDamage < berry.maxDamage, true);
  for (const [result, label] of [[defeatist, "Defeatist"], [flowerGiftAttack, "Flower Gift"], [flowerGiftDefense, "Flower Gift"], [drySkinFire, "Dry Skin"], [ripenBerry, "Ripen"]]) {
    assert.equal(result.notes.includes(label), true, label);
  }
});

test("P2-08 applies Forecast typing and Parental Bond second-hit damage", () => {
  const castform = {
    id: "castform",
    name: "Castform",
    types: ["Normal"],
    baseStats: { hp: 70, atk: 70, def: 70, spa: 70, spd: 70, spe: 70 },
  };
  const kangaskhan = {
    id: "kangaskhan",
    name: "Kangaskhan",
    types: ["Normal"],
    baseStats: { hp: 105, atk: 95, def: 80, spa: 40, spd: 80, spe: 90 },
  };
  const target = {
    id: "forecasttarget",
    name: "Forecasttarget",
    types: ["Grass"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 80, spd: 80, spe: 50 },
  };
  const waterGun = { id: "watergun", name: "Water Gun", type: "Water", category: "Special", basePower: 40 };
  const flamethrower = { id: "flamethrower", name: "Flamethrower", type: "Fire", category: "Special", basePower: 90 };
  const megaPunch = { id: "megapunch", name: "Mega Punch", type: "Normal", category: "Physical", basePower: 80 };

  const waterNoForecast = calculateDamage({ attacker: castform, defender: target, move: waterGun, attackerState: neutralState, defenderState: neutralState, field: createField({ weather: "RainDance" }) });
  const waterForecast = calculateDamage({
    attacker: castform,
    defender: target,
    move: waterGun,
    attackerState: { ...neutralState, ability: { id: "forecast", name: "Forecast" } },
    defenderState: neutralState,
    field: createField({ weather: "RainDance" }),
  });
  const defenderNoForecast = calculateDamage({
    attacker: target,
    defender: castform,
    move: flamethrower,
    attackerState: neutralState,
    defenderState: neutralState,
    field: createField({ weather: "SunnyDay" }),
  });
  const defenderForecast = calculateDamage({
    attacker: target,
    defender: castform,
    move: flamethrower,
    attackerState: neutralState,
    defenderState: { ...neutralState, ability: { id: "forecast", name: "Forecast" } },
    field: createField({ weather: "SunnyDay" }),
  });
  const singleHit = calculateDamage({ attacker: kangaskhan, defender: target, move: megaPunch, attackerState: neutralState, defenderState: neutralState });
  const parentalBond = calculateDamage({
    attacker: kangaskhan,
    defender: target,
    move: megaPunch,
    attackerState: { ...neutralState, ability: { id: "parentalbond", name: "Parental Bond" } },
    defenderState: neutralState,
  });
  assert.equal(waterForecast.maxDamage > waterNoForecast.maxDamage, true);
  assert.equal(defenderForecast.maxDamage < defenderNoForecast.maxDamage, true);
  // The child hit repeats the move at full power and quarters its base damage (1024/4096)
  // before the roll, so it is not a 20 BP hit: 52-63 + 12-15 = 64-78 (matches @smogon/calc).
  assert.deepEqual([singleHit.minDamage, singleHit.maxDamage], [52, 63]);
  assert.deepEqual([parentalBond.minDamage, parentalBond.maxDamage], [64, 78]);
  assert.equal(waterForecast.notes.includes("Forecast Water type"), true);
  assert.equal(defenderForecast.notes.includes("Forecast Fire type"), true);
  assert.equal(parentalBond.notes.includes("Parental Bond"), true);
  assert.equal(parentalBond.notes.includes("Mega Punch hits 2 times (child hit ×0.25)"), true);
});

test("Sturdy removes partial single-hit OHKO odds without hiding the raw damage range", () => {
  const attacker = {
    name: "Sturdy breaker",
    types: ["Normal"],
    baseStats: { hp: 80, atk: 100, def: 80, spa: 80, spd: 80, spe: 80 },
  };
  const defender = {
    name: "Sturdy target",
    types: ["Normal"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 80, spd: 80, spe: 80 },
  };
  const move = { id: "sturdyedge", name: "Sturdy Edge", type: "Normal", category: "Physical", basePower: 194 };
  const result = calculateDamage({
    attacker,
    defender,
    move,
    attackerState: neutralState,
    defenderState: { ...neutralState, ability: { id: "sturdy", name: "Sturdy" } },
  });

  assert.deepEqual([result.minDamage, result.maxDamage, result.defenderHp], [132, 156, 155]);
  assert.equal(result.ko.text, "guaranteed 2HKO (Sturdy)");
});

test("Ice Face negates only the first physical hit", () => {
  const attacker = {
    name: "Ice Face breaker",
    types: ["Grass"],
    baseStats: { hp: 80, atk: 100, def: 80, spa: 80, spd: 80, spe: 80 },
  };
  const defender = {
    name: "Ice Face target",
    types: ["Normal"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 80, spd: 80, spe: 80 },
  };
  const bulletSeed = { id: "bulletseed", name: "Bullet Seed", type: "Grass", category: "Physical", basePower: 25 };
  const intact = calculateDamage({
    attacker,
    defender,
    move: bulletSeed,
    attackerState: neutralState,
    defenderState: { ...neutralState, ability: { id: "iceface", name: "Ice Face" }, iceFaceIntact: true },
    moveOptions: { hitCount: 3 },
  });
  const broken = calculateDamage({
    attacker,
    defender,
    move: bulletSeed,
    attackerState: neutralState,
    defenderState: { ...neutralState, ability: { id: "iceface", name: "Ice Face" }, iceFaceIntact: false },
    moveOptions: { hitCount: 3 },
  });

  assert.equal(intact.minDamage > 0, true);
  assert.equal(intact.maxDamage < broken.maxDamage, true);
  assert.equal(intact.notes.includes("Ice Face intact (first hit negated)"), true);
});

test("Mega Sol applies Sunny Day behavior only to its holder's move", () => {
  const megaSolUser = {
    name: "Mega Sol user",
    types: ["Fire"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 100, spd: 80, spe: 80 },
  };
  const target = {
    name: "Mega Sol target",
    types: ["Normal"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 100, spd: 80, spe: 80 },
  };
  const fireMove = { id: "flamethrower", name: "Flamethrower", type: "Fire", category: "Special", basePower: 90 };
  const waterMove = { id: "surf", name: "Surf", type: "Water", category: "Special", basePower: 90 };
  const megaSolState = { ...neutralState, ability: { id: "megasol", name: "Mega Sol" } };

  const holderMove = calculateDamage({
    attacker: megaSolUser,
    defender: target,
    move: fireMove,
    attackerState: megaSolState,
    defenderState: neutralState,
  });
  const explicitSun = calculateDamage({
    attacker: megaSolUser,
    defender: target,
    move: fireMove,
    attackerState: neutralState,
    defenderState: neutralState,
    field: createField({ weather: "SunnyDay" }),
  });
  const opponentMove = calculateDamage({
    attacker: target,
    defender: megaSolUser,
    move: waterMove,
    attackerState: neutralState,
    defenderState: megaSolState,
  });
  const neutralOpponentMove = calculateDamage({
    attacker: target,
    defender: megaSolUser,
    move: waterMove,
    attackerState: neutralState,
    defenderState: neutralState,
  });

  assert.deepEqual([holderMove.minDamage, holderMove.maxDamage], [explicitSun.minDamage, explicitSun.maxDamage]);
  assert.deepEqual(
    [opponentMove.minDamage, opponentMove.maxDamage],
    [neutralOpponentMove.minDamage, neutralOpponentMove.maxDamage],
  );
  assert.deepEqual(impliedField("Mega Sol"), {});
});

test("Neutralizing Gas suppresses Paradox Speed in speed-scaled move power", () => {
  const attacker = {
    name: "Paradox attacker",
    types: ["Electric"],
    baseStats: { hp: 80, atk: 50, def: 50, spa: 100, spd: 50, spe: 200 },
  };
  const defender = {
    name: "Gas defender",
    types: ["Normal"],
    baseStats: { hp: 80, atk: 80, def: 80, spa: 80, spd: 80, spe: 90 },
  };
  const electroBall = { id: "electroball", name: "Electro Ball", type: "Electric", category: "Special", basePower: 0 };
  const attackerState = {
    ...neutralState,
    pokemon: attacker,
    ability: { id: "protosynthesis", name: "Protosynthesis" },
  };
  const defenderState = {
    ...neutralState,
    pokemon: defender,
    ability: { id: "neutralizinggas", name: "Neutralizing Gas" },
  };
  const result = calculateDamage({
    attacker,
    defender,
    move: electroBall,
    attackerState,
    defenderState,
    field: createField({ weather: "SunnyDay" }),
  });

  assert.equal(result.notes.includes("Electro Ball power 80"), true);
});

test("Flying Press adds Flying to its effectiveness but keeps Fighting immunity", () => {
  // Reference rolls: @smogon/calc 0.12.0, Gen 9, level 50, Adamant 32 Atk SP Hawlucha vs Hardy 0 SP targets.
  const hawlucha = {
    id: "hawlucha",
    name: "Hawlucha",
    types: ["Fighting", "Flying"],
    baseStats: { hp: 78, atk: 92, def: 75, spa: 74, spd: 63, spe: 118 },
  };
  const flyingPress = { id: "flyingpress", name: "Flying Press", type: "Fighting", category: "Physical", basePower: 100 };
  const attackerState = { ...neutralState, nature: "Adamant", sp: { ...neutralState.sp, atk: 32 } };
  const cases = [
    {
      defender: { id: "breloom", name: "Breloom", types: ["Grass", "Fighting"], baseStats: { hp: 60, atk: 130, def: 80, spa: 60, spd: 60, spe: 70 } },
      typeMultiplier: 4,
      rolls: [360, 364, 364, 372, 376, 376, 384, 388, 396, 396, 400, 408, 408, 412, 420, 424],
    },
    {
      defender: { id: "amoonguss", name: "Amoonguss", types: ["Grass", "Poison"], baseStats: { hp: 114, atk: 85, def: 70, spa: 85, spd: 80, spe: 30 } },
      typeMultiplier: 1,
      rolls: [100, 100, 102, 103, 105, 106, 106, 108, 109, 111, 112, 112, 114, 115, 117, 118],
    },
    {
      defender: { id: "kingambit", name: "Kingambit", types: ["Dark", "Steel"], baseStats: { hp: 100, atk: 135, def: 120, spa: 60, spd: 85, spe: 50 } },
      typeMultiplier: 2,
      rolls: [128, 128, 132, 132, 134, 134, 138, 138, 140, 140, 144, 144, 146, 146, 150, 152],
    },
  ];
  for (const { defender, typeMultiplier, rolls } of cases) {
    const result = calculateDamage({ attacker: hawlucha, defender, move: flyingPress, attackerState, defenderState: neutralState });
    assert.equal(result.typeMultiplier, typeMultiplier, defender.name);
    assert.deepEqual(result.rolls, rolls, defender.name);
  }

  const gengar = { id: "gengar", name: "Gengar", types: ["Ghost", "Poison"], baseStats: { hp: 60, atk: 65, def: 60, spa: 130, spd: 75, spe: 110 } };
  const immune = calculateDamage({ attacker: hawlucha, defender: gengar, move: flyingPress, attackerState, defenderState: neutralState });
  assert.equal(immune.typeMultiplier, 0);
  const scrappy = calculateDamage({
    attacker: hawlucha,
    defender: gengar,
    move: flyingPress,
    attackerState: { ...attackerState, ability: { id: "scrappy", name: "Scrappy" } },
    defenderState: neutralState,
  });
  assert.equal(scrappy.typeMultiplier, 0.5);
  assert.deepEqual(scrappy.rolls, [55, 56, 57, 57, 58, 59, 60, 60, 60, 61, 62, 63, 63, 64, 65, 66]);
});

test("calculateDamage returns a reason instead of throwing on missing input", () => {
  assert.deepEqual(calculateDamage({ attacker: pikachu, defender: squirtle, move: null,
    attackerState: neutralState, defenderState: neutralState }), { supported: false, reason: "Missing move data." });
  assert.deepEqual(calculateDamage({ attacker: pikachu, defender: squirtle }),
    { supported: false, reason: "Missing move data." });
  assert.deepEqual(calculateDamage(), { supported: false, reason: "Missing move data." });
  const tackle = { id: "tackle", name: "Tackle", type: "Normal", category: "Physical", basePower: 40 };
  assert.deepEqual(calculateDamage({ attacker: null, defender: squirtle, move: tackle }),
    { supported: false, reason: "Missing attacker or defender data." });
});

test("calculateDamage defaults missing states, field and move options", () => {
  const tackle = { id: "tackle", name: "Tackle", type: "Normal", category: "Physical", basePower: 40 };
  const expected = calculateDamage({ attacker: pikachu, defender: squirtle, move: tackle,
    attackerState: neutralState, defenderState: neutralState });
  for (const input of [
    { attackerState: undefined, defenderState: undefined },
    { attackerState: null, defenderState: null, field: null, moveOptions: null },
    { attackerState: {}, defenderState: {}, field: { format: "doubles" } },
  ]) {
    const result = calculateDamage({ attacker: pikachu, defender: squirtle, move: tackle, ...input });
    assert.equal(result.supported, true);
    assert.deepEqual(result.rolls, expected.rolls);
  }
});

test("calculateDamage clamps stages and coerces SP at the engine boundary", () => {
  const tackle = { id: "tackle", name: "Tackle", type: "Normal", category: "Physical", basePower: 40 };
  const run = (attackerState, defenderState) => calculateDamage({ attacker: pikachu, defender: squirtle, move: tackle,
    attackerState: { ...neutralState, ...attackerState }, defenderState: { ...neutralState, ...defenderState } });
  const clean = run({ sp: { atk: 32 }, stages: { atk: 6 } }, { sp: { hp: 32, def: 0 }, stages: { def: -6 } });
  const messy = run({ sp: { atk: "32" }, stages: { atk: 8 } }, { sp: { hp: 40, def: "-2" }, stages: { def: -6.5 } });
  assert.equal(messy.supported, true);
  assert.deepEqual(messy.rolls, clean.rolls);
  assert.equal(messy.defenderHp, clean.defenderHp);
  const storedPower = { id: "storedpower", name: "Stored Power", type: "Psychic", category: "Special", basePower: 20 };
  const boosted = (stages) => calculateDamage({ attacker: pikachu, defender: squirtle, move: storedPower,
    attackerState: { ...neutralState, stages }, defenderState: neutralState });
  assert.deepEqual(boosted({ spa: 9, spd: 6 }).rolls.length, 16);
  assert.match(boosted({ spa: 9, spd: 6 }).notes.join(" "), /power 260/);
});

test("an SP total above 66 is still calculated but warned about", () => {
  const tackle = { id: "tackle", name: "Tackle", type: "Normal", category: "Physical", basePower: 40 };
  const run = (attackerSp, defenderSp, move = tackle) => calculateDamage({ attacker: pikachu, defender: squirtle, move,
    attackerState: { ...neutralState, sp: attackerSp }, defenderState: { ...neutralState, sp: defenderSp } });
  const legal = run({ hp: 2, atk: 32, spe: 32 }, { hp: 32, def: 32, spd: 2 });
  assert.deepEqual(legal.warnings, []);
  assert.equal(legal.notes.some((note) => /SP total/.test(note)), false);

  const over = run({ hp: 16, atk: 32, spe: 32 }, { hp: 32, def: 32, spd: 32, spe: "32" });
  assert.equal(over.supported, true);
  assert.deepEqual(over.rolls, run({ hp: 16, atk: 32, spe: 32 }, { hp: 32, def: 32 }).rolls);
  assert.equal(over.notes.includes("Attacker SP total 80 exceeds 66"), true);
  assert.equal(over.notes.includes("Defender SP total 128 exceeds 66"), true);
  assert.deepEqual(over.warnings, [
    { code: "sp-total-exceeded", side: "attacker", total: 80, limit: 66, message: "Attacker SP total 80 exceeds 66" },
    { code: "sp-total-exceeded", side: "defender", total: 128, limit: 66, message: "Defender SP total 128 exceeds 66" },
  ]);

  const immune = calculateDamage({ attacker: pikachu, defender: { ...squirtle, types: ["Ghost"] }, move: tackle,
    attackerState: { ...neutralState, sp: { hp: 16, atk: 32, spe: 32 } }, defenderState: neutralState });
  assert.equal(immune.typeMultiplier, 0);
  assert.deepEqual(immune.warnings.map(({ side }) => side), ["attacker"]);
  assert.equal(calculateDamage({ attacker: pikachu, defender: squirtle, move: null,
    attackerState: { ...neutralState, sp: { hp: 32, atk: 32, spe: 32 } } }).warnings, undefined);
  const fixed = run({ hp: 16, atk: 32, spe: 32 }, {},
    { id: "dragonrage", name: "Dragon Rage", type: "Dragon", category: "Special", basePower: 0, damage: 40 });
  assert.equal(fixed.notes.includes("Attacker SP total 80 exceeds 66"), true);
});

test("field weather and terrain accept documented short aliases case-insensitively", () => {
  assert.deepEqual(["sun", "Sun", "SUNNY", "SunnyDay", "rain", "Rain Dance", "sand", "snow", "hail", "", null, "DesolateLand"]
    .map(normalizeWeather),
  ["SunnyDay", "SunnyDay", "SunnyDay", "SunnyDay", "RainDance", "RainDance", "Sandstorm", "Snowscape", "Snowscape", "", "", "DesolateLand"]);
  assert.deepEqual(["electric", "Grassy", "MISTY", "psychic-terrain", "Electric Terrain", ""].map(normalizeTerrain),
    ["Electric Terrain", "Grassy Terrain", "Misty Terrain", "Psychic Terrain", "Electric Terrain", ""]);
  assert.deepEqual(createField({ weather: "rain", terrain: "electric" }),
    createField({ weather: "RainDance", terrain: "Electric Terrain" }));
  assert.equal(normalizeField({ weather: "snow" }).weather, "Snowscape");

  const ember = { id: "ember", name: "Ember", type: "Fire", category: "Special", basePower: 40 };
  const damage = (field) => calculateDamage({ attacker: pikachu, defender: pikachu, move: ember,
    attackerState: neutralState, defenderState: neutralState, field }).rolls;
  assert.deepEqual(damage({ weather: "SUN" }), damage(createField({ weather: "SunnyDay" })));
  assert.notDeepEqual(damage({ weather: "sun" }), damage(createField()));
  assert.deepEqual(damage({ weather: "rain" }), damage(createField({ weather: "RainDance" })));

  const venusaur = { id: "venusaur", name: "Venusaur", types: ["Grass", "Poison"],
    baseStats: { hp: 80, atk: 82, def: 83, spa: 100, spd: 100, spe: 80 } };
  const chlorophyll = { pokemon: venusaur, sp: { spe: 32 }, ability: { id: "chlorophyll", name: "Chlorophyll" } };
  assert.equal(finalSpeed(chlorophyll, { weather: "sun" }), 2 * finalSpeed(chlorophyll));
  const surger = { ...chlorophyll, ability: { id: "surgesurfer", name: "Surge Surfer" } };
  assert.equal(finalSpeed(surger, { terrain: "Electric" }), 2 * finalSpeed(surger));
  const grassyGlide = { id: "grassyglide", name: "Grassy Glide", type: "Grass", category: "Physical", priority: 0 };
  assert.equal(effectivePriority(grassyGlide, { pokemon: venusaur }, { terrain: "grassy" }), 1);
});
