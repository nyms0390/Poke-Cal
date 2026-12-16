import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  ABILITY_TAGS,
  ABILITY_TAG_DESCRIPTIONS,
  ITEM_TAGS,
  ITEM_TAG_DESCRIPTIONS,
  abilityTags,
  itemTags,
} from "../src/data/effect-tags.js";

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
