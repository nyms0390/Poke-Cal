import assert from "node:assert/strict";
import test from "node:test";
import { localizedEffectText } from "../src/data/catalog.js";
import {
  attachZhEffectText,
  cleanFlavorText,
  parseCsvRows,
  pokeApiItemIds,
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

test("leaves entries the Champions mod rewrote without zh-TW text", () => {
  const catalogs = {
    moves: [
      { id: "tackle", num: 33, shortDesc: "No additional effect." },
      { id: "fakeout", num: 252, shortDesc: "Hits first.", champions: { shortDesc: "Champions text." }, zhTwDesc: "舊" },
    ],
    abilities: [{ id: "static", num: 9 }],
    items: [{ id: "lightball", num: 236 }],
  };
  const result = attachZhEffectText(catalogs, {
    moveTexts: new Map([[33, "撞擊"], [252, "擊掌"]]),
    abilityTexts: new Map([[9, "靜電"]]),
    itemTexts: new Map([[236, "電氣球"]]),
    itemIdsByIdentifier: pokeApiItemIds("id,identifier\n236,light-ball\n"),
  });
  assert.equal(result.moves[0].zhTwDesc, "撞擊");
  assert.equal("zhTwDesc" in result.moves[1], false);
  assert.equal(result.abilities[0].zhTwDesc, "靜電");
  assert.equal(result.items[0].zhTwDesc, "電氣球");
});

test("zh-TW shows the official text and falls back to English with its language", () => {
  const move = { shortDesc: "No additional effect.", desc: "Long text.", zhTwDesc: "撞擊對手。" };
  assert.deepEqual(localizedEffectText(move, "zh-TW"), { text: "撞擊對手。", lang: "zh-TW" });
  assert.deepEqual(localizedEffectText(move, "en"), { text: "No additional effect.", lang: "en" });
  assert.deepEqual(localizedEffectText(move, "en", { long: true }), { text: "Long text.", lang: "en" });
  assert.deepEqual(localizedEffectText({ shortDesc: "Hits first." }, "zh-TW"), { text: "Hits first.", lang: "en" });
});
