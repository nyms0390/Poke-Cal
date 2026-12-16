import test from "node:test";
import assert from "node:assert/strict";

import { createStrategyContext } from "../../src/data/strategy-tools.js";
import { callTool, createToolServer } from "../src/tools.js";

const stats = (spe, total = 600) => {
  const rest = Math.round((total - spe) / 5);
  return { hp: rest, atk: rest, def: rest, spa: rest, spd: rest, spe };
};

const server = createToolServer(createStrategyContext({
  pokemon: [
    { id: "blazer", name: "Blazer", aliases: ["火焰"], types: ["Fire", "Flying"], baseStats: stats(110), abilities: ["Intimidate"], moves: ["ember", "fakeout"], champions: { legal: true, usagePercent: 30 } },
    { id: "ember2", name: "Ember Two", types: ["Fire"], baseStats: stats(60, 500), abilities: ["Blaze"], moves: ["ember"], champions: { legal: true, usagePercent: 40 } },
    { id: "splash", name: "Splash", types: ["Water", "Ground"], baseStats: stats(30), abilities: ["Intimidate"], moves: ["earthquake"], champions: { legal: true, usagePercent: 10 } },
    { id: "banned", name: "Banned", types: ["Fire"], baseStats: stats(150, 680), abilities: ["Intimidate"], moves: ["ember", "fakeout"], champions: { legal: false } },
  ],
  abilities: [
    { id: "intimidate", name: "Intimidate", aliases: ["威嚇"], shortDesc: "Lowers foes' Attack.", champions: { legal: true } },
    { id: "blaze", name: "Blaze", aliases: ["猛火"], shortDesc: "Boosts Fire moves.", champions: { legal: true } },
  ],
  items: [
    { id: "sitrusberry", name: "Sitrus Berry", aliases: ["文柚果"], isBerry: true, shortDesc: "Restores 1/4 HP.", champions: { legal: true, usagePercent: 5 } },
    { id: "blazite", name: "Blazite", megaStone: { Blazer: "Blazer-Mega" }, shortDesc: "Mega Evolves Blazer.", champions: { legal: true, usagePercent: 2 } },
    { id: "lifeorb", name: "Life Orb", shortDesc: "Boosts damage.", champions: { legal: true, usagePercent: 9 } },
    { id: "oldorb", name: "Old Orb", shortDesc: "Not here.", champions: { legal: false } },
  ],
  moves: [
    { id: "ember", name: "Ember", aliases: ["火花"], type: "Fire", category: "Special", basePower: 40, priority: 0, target: "normal", shortDesc: "May burn.", champions: { legal: true, usagePercent: 3 } },
    { id: "fakeout", name: "Fake Out", type: "Normal", category: "Physical", basePower: 40, priority: 3, target: "normal", shortDesc: "Flinches.", champions: { legal: true, usagePercent: 8 } },
    { id: "earthquake", name: "Earthquake", type: "Ground", category: "Physical", basePower: 100, priority: 0, target: "allAdjacent", shortDesc: "Hits all adjacent.", champions: { legal: true, usagePercent: 1 } },
    { id: "oldquake", name: "Old Quake", type: "Ground", category: "Physical", basePower: 120, priority: 0, target: "allAdjacent", shortDesc: "Gone.", champions: { legal: false } },
  ],
}));
const ids = (result) => result.results.map(({ id }) => id);

test("lookup_ability and lookup_item return text, zh-TW names and legality", async () => {
  const [ability] = await callTool(server, "lookup_ability", { query: "威嚇" });
  assert.deepEqual(ability, { id: "intimidate", name: "Intimidate", zhTw: "威嚇", tags: ["switch-in", "stat-stage", "stage-lower"], shortDesc: "Lowers foes' Attack.", champions: { legal: true, usagePercent: null } });
  const [berry] = await callTool(server, "lookup_item", { query: "文柚果" });
  assert.equal(berry.id, "sitrusberry");
  assert.deepEqual(berry.tags, ["berry", "recovery"]);
  assert.equal(berry.shortDesc, "Restores 1/4 HP.");
  const [stone] = await callTool(server, "lookup_item", { query: "blazite" });
  assert.deepEqual(stone.tags, ["mega-stone"]);
  assert.equal(stone.megaForm, "Blazer-Mega");
  assert.equal((await callTool(server, "lookup_item", { query: "old orb" }))[0].champions.legal, false);
  await assert.rejects(() => callTool(server, "lookup_item", { query: "nothing like it" }), /Unknown item/);
  await assert.rejects(() => callTool(server, "lookup_ability", { query: "nothing like it" }), /Unknown ability/);
});

test("lookup_pokemon and lookup_move return the zh-TW name", async () => {
  assert.equal((await callTool(server, "lookup_pokemon", { query: "火焰" }))[0].zhTw, "火焰");
  assert.equal((await callTool(server, "lookup_move", { query: "Ember" }))[0].zhTw, "火花");
  assert.equal((await callTool(server, "lookup_move", { query: "Fake Out" }))[0].zhTw, null);
});

test("search_pokemon filters the legal roster and pages with a total", async () => {
  const all = await callTool(server, "search_pokemon", {});
  assert.deepEqual(ids(all), ["ember2", "blazer", "splash"]);
  assert.equal(all.total, 3);
  assert.deepEqual(ids(await callTool(server, "search_pokemon", { legalOnly: false, sortBy: "spe" })), ["banned", "blazer", "ember2", "splash"]);
  assert.deepEqual(ids(await callTool(server, "search_pokemon", { types: ["fire"], minBaseStats: { spe: 100 } })), ["blazer"]);
  assert.deepEqual(ids(await callTool(server, "search_pokemon", { maxBaseStats: { spe: 60, total: 550 } })), ["ember2"]);
  assert.deepEqual(ids(await callTool(server, "search_pokemon", { ability: "威嚇", sortBy: "name" })), ["blazer", "splash"]);
  assert.deepEqual(ids(await callTool(server, "search_pokemon", { learnsMove: ["Fake Out", "火花"], legalOnly: false })), ["blazer"]);
  const second = await callTool(server, "search_pokemon", { limit: 1, offset: 1 });
  assert.deepEqual([second.total, second.offset, ids(second)], [3, 1, ["blazer"]]);
  assert.equal(all.results[1].baseStats.total, 600);
  await assert.rejects(() => callTool(server, "search_pokemon", { ability: "Nope" }), /Unknown ability/);
  await assert.rejects(() => callTool(server, "search_pokemon", { learnsMove: ["Nope"] }), /Unknown move/);
  await assert.rejects(() => callTool(server, "search_pokemon", { limit: 51 }), /limit/);
  await assert.rejects(() => callTool(server, "search_pokemon", { types: ["Shadow"] }), /Unknown types/);
});

test("search_moves filters by type, category, power, priority, spread and learnset", async () => {
  assert.deepEqual(ids(await callTool(server, "search_moves", {})), ["fakeout", "ember", "earthquake"]);
  assert.deepEqual(ids(await callTool(server, "search_moves", { minPriority: 1 })), ["fakeout"]);
  assert.deepEqual(ids(await callTool(server, "search_moves", { category: "physical", sortBy: "power", legalOnly: false })), ["oldquake", "earthquake", "fakeout"]);
  assert.deepEqual(ids(await callTool(server, "search_moves", { spread: true })), ["earthquake"]);
  assert.deepEqual(ids(await callTool(server, "search_moves", { type: "Fire", minPower: 40 })), ["ember"]);
  assert.deepEqual(ids(await callTool(server, "search_moves", { learnedBy: "Blazer" })), ["fakeout", "ember"]);
  assert.deepEqual(ids(await callTool(server, "search_moves", { query: "adjacent" })), ["earthquake"]);
  assert.deepEqual(ids(await callTool(server, "search_moves", { tag: "priority" })), ["fakeout"]);
  assert.deepEqual(ids(await callTool(server, "search_moves", { tag: "spread", legalOnly: false })), ["earthquake", "oldquake"]);
  assert.deepEqual((await callTool(server, "lookup_move", { query: "Fake Out" }))[0].tags, ["priority"]);
  await assert.rejects(() => callTool(server, "search_moves", { tag: "sparkly" }), /tag/);
  await assert.rejects(() => callTool(server, "search_moves", { learnedBy: "Banned" }), /not legal/);
  await assert.rejects(() => callTool(server, "search_moves", { category: "magic" }), /Unknown category/);
});

test("list_items and list_abilities list legal entries by effect tag, most used first", async () => {
  const all = await callTool(server, "list_items", {});
  assert.deepEqual(ids(all), ["lifeorb", "sitrusberry", "blazite"]);
  assert.deepEqual(all.results[0].tags, ["damage-boost"]);
  assert.equal(all.results[0].shortDesc, "Boosts damage.");
  assert.deepEqual(ids(await callTool(server, "list_items", { tag: "berry" })), ["sitrusberry"]);
  assert.deepEqual(ids(await callTool(server, "list_items", { tag: "damage-boost", legalOnly: false })), ["lifeorb"]);
  assert.deepEqual(ids(await callTool(server, "list_items", { tag: "other", legalOnly: false })), ["oldorb"]);
  assert.deepEqual(ids(await callTool(server, "list_abilities", { tag: "switch-in" })), ["intimidate"]);
  assert.deepEqual(ids(await callTool(server, "list_abilities", { tag: "damage-boost" })), ["blaze"]);
  assert.deepEqual(ids(await callTool(server, "list_abilities", { tag: "on-hit" })), []);
  await assert.rejects(() => callTool(server, "list_abilities", { tag: "sparkly" }), /tag/);
});

test("type_matchup reports offensive and defensive multiplier buckets", async () => {
  const ice = await callTool(server, "type_matchup", { attackingType: "ice" });
  assert.deepEqual(ice.againstSingleType.x2, ["Grass", "Ground", "Flying", "Dragon"]);
  assert.deepEqual(ice.againstSingleType.x0, []);
  // Only pairs a Champions-legal Pokémon has by default: Fire/Flying (Blazer) and Water/Ground (Splash).
  assert.equal(ice.dualTypePairs, "champions-legal");
  assert.deepEqual(ice.againstDualType.x1, ["Fire/Flying", "Water/Ground"]);
  assert.deepEqual(ice.againstDualType.x2, []);
  const grass = await callTool(server, "type_matchup", { attackingType: "Grass" });
  assert.deepEqual(grass.againstDualType.x4, ["Water/Ground"]);
  assert.deepEqual(grass.againstDualType.x025, ["Fire/Flying"]);
  const allIce = await callTool(server, "type_matchup", { attackingType: "Ice", allDualTypes: true });
  assert.equal(allIce.dualTypePairs, "all");
  assert.equal(Object.values(allIce.againstDualType).flat().length, 153);
  assert.ok(allIce.againstDualType.x4.includes("Ground/Flying"));
  assert.ok(allIce.againstDualType.x025.includes("Fire/Water"));
  const ground = await callTool(server, "type_matchup", { attackingType: "Ground", allDualTypes: true });
  assert.ok(ground.againstDualType.x0.includes("Fire/Flying"));
  await assert.rejects(() => callTool(server, "type_matchup", { pokemon: "Blazer", allDualTypes: true }), /allDualTypes/);
  const dual = await callTool(server, "type_matchup", { defendingTypes: ["Water", "Ground"] });
  assert.deepEqual(dual.attackingTypes.x4, ["Grass"]);
  assert.deepEqual(dual.attackingTypes.x0, ["Electric"]);
  const blazer = await callTool(server, "type_matchup", { pokemon: "Blazer" });
  assert.deepEqual(blazer.defendingTypes, ["Fire", "Flying"]);
  assert.deepEqual(blazer.attackingTypes.x4, ["Rock"]);
  assert.deepEqual(blazer.attackingTypes.x025, ["Grass", "Bug"]);
  assert.deepEqual(blazer.attackingTypes.x0, ["Ground"]);
  await assert.rejects(() => callTool(server, "type_matchup", {}), /exactly one/);
  await assert.rejects(() => callTool(server, "type_matchup", { attackingType: "Fire", pokemon: "Blazer" }), /exactly one/);
});
