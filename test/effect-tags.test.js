import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  ABILITY_TAGS,
  ABILITY_TAG_DESCRIPTIONS,
  ITEM_TAGS,
  ITEM_TAG_DESCRIPTIONS,
  MOVE_TAG_DESCRIPTIONS,
  MOVE_TAG_OVERRIDES,
  abilityTags,
  itemTags,
  moveTags,
} from "../src/data/effect-tags.js";
import {
  ABILITY_MODIFIERS,
  ITEM_MODIFIERS,
  MOVE_FLAG_POWER_ABILITIES,
  TYPE_POWER_ABILITIES,
} from "../src/engine/modifiers.js";

const catalog = (name) => JSON.parse(readFileSync(new URL(`../public/${name}.json`, import.meta.url), "utf8"));
const abilities = catalog("abilities");
const items = catalog("items");

test("effect tags name Champions-legal catalog entries with known tags", () => {
  const legal = (entries) => new Set(entries.filter(({ champions }) => champions?.legal === true).map(({ id }) => id));
  const legalAbilities = legal(abilities);
  const legalItems = legal(items);
  for (const [id, tags] of Object.entries(ABILITY_TAGS)) {
    assert.ok(legalAbilities.has(id), `ability ${id}`);
    for (const tag of tags) assert.ok(tag in ABILITY_TAG_DESCRIPTIONS, `${id}: ${tag}`);
  }
  for (const [id, tags] of Object.entries(ITEM_TAGS)) {
    assert.ok(legalItems.has(id), `item ${id}`);
    for (const tag of tags) assert.ok(tag in ITEM_TAG_DESCRIPTIONS, `${id}: ${tag}`);
  }
});

test("Mega Stones and Berries are tagged from the catalog, untagged entries are other", () => {
  const byId = (entries, id) => entries.find((entry) => entry.id === id);
  assert.deepEqual(itemTags(byId(items, "abomasite")), ["mega-stone"]);
  assert.deepEqual(itemTags(byId(items, "occaberry")), ["berry", "resist-berry", "defensive", "on-hit"]);
  assert.deepEqual(itemTags(byId(items, "kingsrock")), ["other"]);
  assert.deepEqual(abilityTags(byId(abilities, "roughskin")), ["on-hit"]);
  assert.deepEqual(abilityTags(byId(abilities, "pressure")), ["other"]);
});

test("damage tags agree with the damage engine's ability and item modifiers", () => {
  const legalIds = (entries) => new Set(entries.filter(({ champions }) => champions?.legal === true).map(({ id }) => id));
  const legalAbilities = legalIds(abilities);
  const legalItems = legalIds(items);
  // Modifiers that only lower this Pokémon's own damage or raise damage it takes.
  const penalties = new Set(["slowstart", "dryskin"]);
  const abilityIds = [ABILITY_MODIFIERS, TYPE_POWER_ABILITIES, MOVE_FLAG_POWER_ABILITIES].flatMap(Object.keys);
  for (const id of abilityIds.filter((id) => legalAbilities.has(id) && !penalties.has(id))) {
    const tags = abilityTags({ id });
    assert.ok(tags.includes("damage-boost") || tags.includes("damage-reduction"), `${id}: ${tags}`);
  }
  for (const id of Object.keys(ITEM_MODIFIERS).filter((id) => legalItems.has(id))) {
    const tags = itemTags(items.find((entry) => entry.id === id));
    assert.ok(tags.includes("damage-boost") || tags.includes("defensive"), `${id}: ${tags}`);
  }
});

test("move tags come from the move data", () => {
  const moves = catalog("moves");
  const tagsOf = (id) => moveTags(moves.find((entry) => entry.id === id));
  assert.deepEqual(tagsOf("icywind"), ["spread", "wind", "stat-stage", "stage-lower", "speed-control"]);
  assert.deepEqual(tagsOf("fakeout"), ["priority", "contact", "flinch"]);
  assert.deepEqual(tagsOf("closecombat"), ["contact", "self-drop"]);
  assert.deepEqual(tagsOf("uturn"), ["contact", "pivot"]);
  assert.deepEqual(tagsOf("followme"), ["priority", "redirection"]);
  assert.deepEqual(tagsOf("tailwind"), ["wind", "speed-control", "field"]);
  assert.deepEqual(tagsOf("protect"), ["priority", "protection"]);
  assert.deepEqual(tagsOf("seismictoss"), ["contact", "fixed-damage"]);
  assert.deepEqual(tagsOf("partingshot"), ["sound", "stat-stage", "stage-lower", "pivot"]);
  const ids = new Set(moves.map(({ id }) => id));
  for (const [id, tags] of Object.entries(MOVE_TAG_OVERRIDES)) {
    assert.ok(ids.has(id), `move ${id}`);
    for (const tag of tags) assert.ok(tag in MOVE_TAG_DESCRIPTIONS, `${id}: ${tag}`);
  }
});
