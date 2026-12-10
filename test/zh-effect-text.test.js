import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { localizedEffectText } from "../src/data/catalog.js";
import {
  attachZhEffectText,
  cleanFlavorText,
  parseCsvRows,
  pokeApiIdFor,
  pokeApiIds,
  zhFlavorTextById,
} from "../src/data/zh-effect-text.js";

test("parses quoted CSV fields with commas, quotes and line breaks", () => {
  assert.deepEqual(parseCsvRows('a,b\n1,"x, ""y""\nz"\r\n2,w\n'), [["a", "b"], ["1", 'x, "y"\nz'], ["2", "w"]]);
});

test("joins game line breaks without spaces except between Latin letters or digits", () => {
  assert.equal(cleanFlavorText("利用先制攻擊使對手畏縮。\n要在上場後　立即使用。"), "利用先制攻擊使對手畏縮。要在上場後立即使用。");
  assert.equal(cleanFlavorText("提高 HP\n的 Z 招式"), "提高HP的Z招式");
  assert.equal(cleanFlavorText("Power Up\nPunch"), "Power Up Punch");
});

test("takes the newest zh-Hant text, with Legends: Z-A only as a last resort", () => {
  const csv = [
    "move_id,version_group_id,language_id,flavor_text",
    "1,20,4,舊說明",
    "1,25,4,朱紫說明",
    "1,30,4,ZA說明",
    "1,25,9,English",
    "2,30,4,只有ZA",
  ].join("\n");
  assert.deepEqual([...zhFlavorTextById(csv)], [[1, "朱紫說明"], [2, "只有ZA"]]);
});

test("attaches the official text, and a corrected one where Champions makes it wrong", () => {
  const catalogs = {
    moves: [
      { id: "tackle", num: 33, shortDesc: "No additional effect." },
      { id: "fakeout", num: 252, shortDesc: "Hits first.", champions: { desc: "Champions text." }, zhTwDesc: "舊" },
      { id: "freezedry", num: 573, champions: { shortDesc: "Super effective on Water." } },
      { id: "nonofficial", num: 9999, zhTwDesc: "舊" },
    ],
    abilities: [{ id: "static", num: 9 }],
    items: [{ id: "lightball", num: 236 }],
  };
  const result = attachZhEffectText(catalogs, {
    moveTexts: new Map([[33, "撞擊"], [252, "擊掌"], [573, "有時會讓對手陷入冰凍狀態。"]]),
    abilityTexts: new Map([[9, "靜電"]]),
    itemTexts: new Map([[236, "電氣球"]]),
    abilityIdsByIdentifier: pokeApiIds("id,identifier\n9,static\n"),
    itemIdsByIdentifier: pokeApiIds("id,identifier\n236,light-ball\n"),
    overrides: { moves: { freezedry: "對水屬性寶可夢也是效果絕佳。" }, abilities: {}, items: {} },
  });
  assert.equal(result.moves[0].zhTwDesc, "撞擊");
  assert.equal(result.moves[1].zhTwDesc, "擊掌");
  assert.equal(result.moves[2].zhTwDesc, "對水屬性寶可夢也是效果絕佳。");
  assert.equal("zhTwDesc" in result.moves[3], false);
  assert.equal(result.abilities[0].zhTwDesc, "靜電");
  assert.equal(result.items[0].zhTwDesc, "電氣球");
});

test("abilities and items match PokeAPI by identifier, with renames and duplicate identifiers", () => {
  const abilityIds = pokeApiIds("id,identifier\n299,hospitality\n300,minds-eye\n");
  const itemIds = pokeApiIds("id,identifier\n236,stick\n723,roseli-berry\n2279,roseli-berry\n");
  const result = attachZhEffectText(
    {
      moves: [],
      // Showdown numbers Hospitality 299 but Mind's Eye 300; the identifier wins either way.
      abilities: [{ id: "hospitality", num: 300 }],
      items: [{ id: "leek" }, { id: "roseliberry" }],
    },
    {
      moveTexts: new Map(),
      abilityTexts: new Map([[299, "款待"], [300, "心眼"]]),
      itemTexts: new Map([[236, "大蔥說明"], [723, "洛玫果說明"]]),
      abilityIdsByIdentifier: abilityIds,
      itemIdsByIdentifier: itemIds,
      overrides: { moves: {}, abilities: {}, items: {} },
    },
  );
  assert.deepEqual(result.abilities.map((entry) => entry.zhTwDesc), ["款待"]);
  assert.deepEqual(result.items.map((entry) => entry.zhTwDesc), ["大蔥說明", "洛玫果說明"]);
  assert.equal(pokeApiIdFor({ id: "roseliberry" }, itemIds), 723);
  assert.equal(pokeApiIdFor({ id: "roseliberry" }, itemIds, (id) => id === 2279), 2279);
});

test("every corrected zh-TW text names a catalog entry and is in the committed catalog", async () => {
  const { ZH_EFFECT_TEXT_OVERRIDES } = await import("../src/data/zh-effect-text-overrides.js");
  for (const kind of ["moves", "abilities", "items"]) {
    const catalog = JSON.parse(readFileSync(new URL(`../public/${kind}.json`, import.meta.url), "utf8"));
    for (const [id, text] of Object.entries(ZH_EFFECT_TEXT_OVERRIDES[kind])) {
      const entry = catalog.find((candidate) => candidate.id === id);
      assert.ok(entry, `${kind}.${id} is not in public/${kind}.json`);
      assert.equal(entry.zhTwDesc, text, `${kind}.${id} in public/${kind}.json`);
    }
  }
});

test("zh-TW shows the official text and falls back to English with its language", () => {
  const move = { shortDesc: "No additional effect.", desc: "Long text.", zhTwDesc: "撞擊對手。" };
  assert.deepEqual(localizedEffectText(move, "zh-TW"), { text: "撞擊對手。", lang: "zh-TW" });
  assert.deepEqual(localizedEffectText(move, "en"), { text: "No additional effect.", lang: "en" });
  assert.deepEqual(localizedEffectText(move, "en", { long: true }), { text: "Long text.", lang: "en" });
  assert.deepEqual(localizedEffectText({ shortDesc: "Hits first." }, "zh-TW"), { text: "Hits first.", lang: "en" });
});
