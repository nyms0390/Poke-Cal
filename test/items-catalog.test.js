import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  filterItems,
  formatItemUsage,
  ITEM_TAG_ORDER,
  itemUsagePercent,
  sortItems,
  sortItemsByUsage,
} from "../src/data/catalog.js";

const items = [
  { id: "sitrusberry", name: "Sitrus Berry", isBerry: true, aliases: ["文柚果"], shortDesc: "Restores 1/4 max HP when at 1/2 max HP or less.", champions: { legal: true, usagePercent: 12.5 } },
  { id: "charizarditex", name: "Charizardite X", megaStone: { Charizard: "Charizard-Mega-X" }, shortDesc: "Mega Evolves Charizard.", champions: { legal: true, usagePercent: 3 } },
  { id: "focussash", name: "Focus Sash", shortDesc: "Survives one hit from full HP.", zhTwDesc: "攜帶後，在HP全滿時受到招式攻擊也能留下1HP。", champions: { legal: true, usagePercent: 20 } },
  { id: "ironball", name: "Iron Ball", shortDesc: "Halves Speed.", champions: { legal: true } },
  { id: "airballoon", name: "Air Balloon", shortDesc: "Ground immunity until hit.", champions: { legal: true, usagePercent: 0 } },
];
const ids = (list) => list.map(({ id }) => id);

test("the Items page groups items by the MCP's item effect tags, in their table order", () => {
  assert.deepEqual(ITEM_TAG_ORDER.slice(0, 3), ["mega-stone", "berry", "resist-berry"]);
  assert.equal(ITEM_TAG_ORDER.at(-1), "other");
});

test("item search matches English, zh-TW names and effect text, and combines with the category", () => {
  assert.deepEqual(ids(filterItems(items, { query: "sitrus" })), ["sitrusberry"]);
  assert.deepEqual(ids(filterItems(items, { query: "文柚" })), ["sitrusberry"]);
  assert.deepEqual(ids(filterItems(items, { query: "1HP" })), ["focussash"]);
  assert.deepEqual(ids(filterItems(items, { query: "full hp" })), ["focussash"]);
  assert.deepEqual(ids(filterItems(items, { tag: "mega-stone" })), ["charizarditex"]);
  assert.deepEqual(ids(filterItems(items, { tag: "berry", query: "sash" })), []);
  // An item is in every group it is tagged with: Focus Sash and Air Balloon are defensive and activate when hit.
  assert.deepEqual(ids(filterItems(items, { tag: "defensive" })), ["focussash", "airballoon"]);
  assert.deepEqual(ids(filterItems(items, { tag: "on-hit" })), ["focussash", "airballoon"]);
  assert.deepEqual(ids(filterItems(items, { tag: "speed" })), ["ironball"]);
});

test("items without tournament usage have no usage share", () => {
  assert.equal(itemUsagePercent(items[0]), 12.5);
  assert.equal(itemUsagePercent(items[3]), null);
  assert.equal(itemUsagePercent(items[4]), null);
});

test("a rarely held item reads <0.1%, not 0.0%", () => {
  assert.equal(formatItemUsage({ champions: { usagePercent: 0.012 } }), "<0.1%");
  assert.equal(formatItemUsage({ champions: { usagePercent: 0.05 } }), "0.1%");
  assert.equal(formatItemUsage(items[0]), "12.5%");
  assert.equal(formatItemUsage(items[3]), "—");
});

test("the Items page opens most used first, with unused items last by name", () => {
  assert.deepEqual(ids(sortItemsByUsage(items)), ["focussash", "sitrusberry", "charizarditex", "airballoon", "ironball"]);
});

test("item columns sort both ways, and unused items stay last for usage", () => {
  const resting = sortItemsByUsage(items);
  assert.deepEqual(ids(sortItems(resting, { key: "usage", direction: "ascending" })), ["charizarditex", "sitrusberry", "focussash", "airballoon", "ironball"]);
  assert.deepEqual(ids(sortItems(resting, { key: "usage", direction: "descending" })), ["focussash", "sitrusberry", "charizarditex", "airballoon", "ironball"]);
  assert.deepEqual(ids(sortItems(resting, { key: "name", direction: "descending" })), ["sitrusberry", "ironball", "focussash", "charizarditex", "airballoon"]);
  // By first tag in table order: Mega Stone, Berry, then defensive (Sash, Balloon), then Speed (Iron Ball).
  assert.deepEqual(ids(sortItems(resting, { key: "tags", direction: "ascending" })), ["charizarditex", "sitrusberry", "focussash", "airballoon", "ironball"]);
  assert.deepEqual(
    ids(sortItems(resting, { key: "name", direction: "ascending", nameOf: (item) => (item.id === "ironball" ? "A" : item.name) })),
    ["ironball", "airballoon", "charizarditex", "focussash", "sitrusberry"],
  );
  assert.deepEqual(ids(sortItems(resting, { key: "unknown" })), ids(resting));
  // zh-TW sorts Effect by the text it shows, not the English text behind it.
  const shown = { focussash: "b", sitrusberry: "c", charizarditex: "a", airballoon: "e", ironball: "d" };
  assert.deepEqual(
    ids(sortItems(resting, { key: "effect", direction: "ascending", effectOf: (item) => shown[item.id] })),
    ["charizarditex", "focussash", "sitrusberry", "ironball", "airballoon"],
  );
});

test("the Items page lists the Champions catalog with search, category filter and four sortable columns", () => {
  const html = readFileSync(new URL("../items.html", import.meta.url), "utf8");
  const source = readFileSync(new URL("../src/ui/items-page.js", import.meta.url), "utf8");
  for (const id of ["item-search", "item-tag", "item-count", "item-list", "items-source"]) {
    assert.match(html, new RegExp(`id="${id}"`));
  }
  const table = html.match(/<table class="move-table sortable-move-table item-table">([\s\S]*?)<\/table>/)?.[1] ?? "";
  const keys = [...table.matchAll(/<th scope="col" data-sort-key="([a-z]+)" aria-sort="none">/g)].map(([, key]) => key);
  assert.deepEqual(keys, ["name", "tags", "usage", "effect"]);
  assert.match(source, /cell\.colSpan = COLUMN_COUNT;/);
  assert.match(source, /const COLUMN_COUNT = 4;/);
  assert.match(source, /effectOf: \(item\) => localizedEffectText\(item, getLocale\(\)\)\.text/);
  assert.match(html, /<script type="module" src="\.\/src\/ui\/items-page\.js"><\/script>/);
});

test("every Items page string has an en and a zh-TW message", async () => {
  const { EN_MESSAGES: en } = await import("../src/locales/en.js");
  const { ZH_TW_MESSAGES: zh } = await import("../src/locales/zh-tw.js");
  const html = readFileSync(new URL("../items.html", import.meta.url), "utf8");
  const source = readFileSync(new URL("../src/ui/items-page.js", import.meta.url), "utf8");
  const keys = new Set([
    ...[...html.matchAll(/data-i18n(?:-aria-label)?="([^"]+)"/g)].map(([, key]) => key),
    ...[...source.matchAll(/\bt\("([^"]+)"/g)].map(([, key]) => key),
    ...ITEM_TAG_ORDER.map((tag) => `itemTag.${tag}`),
  ]);
  for (const key of keys) {
    assert.ok(key in en, `en ${key}`);
    assert.ok(key in zh, `zh-TW ${key}`);
  }
});
