import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { EN_MESSAGES } from "../src/locales/en.js";
import { STATIC_ZH_TW, ZH_TW_MESSAGES } from "../src/locales/zh-tw.js";
import {
  applyDocumentTranslations,
  formatNumber,
  getLocale,
  localizedName,
  localizedSpreadName,
  localizedNatureDropdownLabel,
  localizedNatureEffect,
  localizedTerm,
  navScrollFor,
  resolveLocale,
  revealCurrentNavLink,
  setLocale,
  tFor,
  translateSubtree,
  toTraditionalChinese,
} from "../src/i18n.js";
import {
  formatChampionsUsage,
  formatDamageNote,
  formatDamageReason,
  formatKoResult,
  formatKoText,
  formatMoveOrderResult,
  formatSetWarning,
} from "../src/i18n-formatters.js";

test("resolves a saved or browser Traditional Chinese locale before English", () => {
  assert.equal(resolveLocale({ storedLocale: "zh-TW", languages: ["en-US"] }), "zh-TW");
  assert.equal(resolveLocale({ languages: ["zh-Hant-TW", "en-US"] }), "zh-TW");
  assert.equal(resolveLocale({ storedLocale: "fr", languages: ["zh-CN"] }), "en");
});

test("keeps English and Traditional Chinese message catalogs in parity", () => {
  assert.deepEqual(Object.keys(ZH_TW_MESSAGES).sort(), Object.keys(EN_MESSAGES).sort());
  assert.equal(tFor("zh-TW", "nav.lookup"), "查詢");
  assert.equal(tFor("en", "nav.moves"), "Moves");
  assert.equal(tFor("zh-TW", "nav.moves"), "招式");
  assert.equal(tFor("en", "moves.title"), "Move catalog");
  assert.equal(tFor("zh-TW", "moves.title"), "招式圖鑑");
  assert.equal(tFor("en", "moves.ariaLabel"), "Move catalog");
  assert.equal(tFor("zh-TW", "moves.ariaLabel"), "招式圖鑑");
  assert.equal(tFor("en", "moves.footer"), "Champions catalog · Level 50 · 31 IV · 1 SP = 8 EV");
  assert.equal(tFor("zh-TW", "moves.footer"), "Champions 圖鑑 · 等級 50 · 31 IV · 1 SP = 8 EV");
  assert.equal(tFor("zh-TW", "count.moves", { count: 4 }), "4 個招式");
});

test("localizes catalog names without changing their stable identifiers", () => {
  assert.equal(localizedName({ id: "pikachu", name: "Pikachu", aliases: ["皮卡丘"] }, "zh-TW"), "皮卡丘");
  assert.equal(localizedName({ id: "missing", name: "Missing", aliases: [] }, "zh-TW"), "Missing");
  assert.equal(
    localizedName({
      id: "charizardmegax",
      name: "Charizard-Mega-X",
      baseSpecies: "Charizard",
      aliases: ["噴火龍"],
    }, "zh-TW"),
    "噴火龍（超級X）",
  );
});

test("localizes domain terms and locale-sensitive numbers", () => {
  assert.equal(localizedTerm("type", "Electric", "zh-TW"), "電");
  assert.equal(localizedTerm("category", "Special", "zh-TW"), "特殊");
  assert.equal(localizedTerm("status", "Soaked", "zh-TW"), "浸水");
  assert.equal(STATIC_ZH_TW["Threat status"], "對手狀態");
  assert.equal(localizedTerm("nature", "Adamant", "zh-TW"), "固執");
  assert.equal(localizedNatureDropdownLabel("Adamant", "en"), "Adamant (+Atk, -SpA)");
  assert.equal(localizedNatureDropdownLabel("Adamant", "zh-TW"), "固執（+攻擊，-特攻）");
  assert.equal(localizedNatureDropdownLabel("Timid", "zh-TW"), "膽小（+速度，-攻擊）");
  assert.equal(localizedNatureDropdownLabel("Hardy", "zh-TW"), "勤奮");
  assert.equal(localizedNatureEffect("Adamant", "en"), "+Atk −SpA");
  assert.equal(localizedNatureEffect("Timid", "zh-TW"), "+速度 −攻擊");
  assert.equal(localizedNatureEffect("Hardy", "en"), "");
  assert.equal(formatNumber(12345, "en"), "12,345");
  assert.equal(formatNumber(12345, "zh-TW"), "12,345");
  assert.equal(toTraditionalChinese("波动冲 · 特性护具"), "波動衝 · 特性護具");
  assert.equal(localizedName({ id: "terashell", name: "Tera Shell", aliases: ["太晶甲殼"] }, "zh-TW"), "太晶甲殼");
  assert.equal(localizedSpreadName("Jolly:2/32/0/0/0/32", "zh-TW"), "爽朗:2/32/0/0/0/32");
});

test("formats usage, KO, order, damage reasons, and paste warnings in zh-TW", () => {
  assert.equal(
    formatChampionsUsage({ champions: { usageCount: 12, usagePercent: 34.56 } }, "zh-TW"),
    "34.6% · 12 次使用",
  );
  assert.equal(formatKoResult({ hits: 1, chance: 1, text: "guaranteed OHKO" }, "zh-TW"), "必定一擊倒下");
  assert.equal(formatKoResult({ hits: 2, chance: 0.5, text: "50.0% chance to 2HKO" }, "zh-TW"), "50.0% 機率兩擊倒下");
  assert.equal(formatKoText("guaranteed 2HKO (Sturdy)", "zh-TW"), "必定兩擊倒下（結實）");
  assert.equal(formatKoText("guaranteed 2HKO (Focus Sash)", "zh-TW"), "必定兩擊倒下（氣勢披帶）");
  assert.equal(formatKoText("survives with Focus Sash at full HP", "zh-TW"), "滿 HP 時靠氣勢披帶存活");
  assert.equal(formatKoText("survives with Sturdy at full HP", "zh-TW"), "滿 HP 時靠結實存活");
  assert.equal(formatKoResult({ hits: null, chance: 0, text: "survives with Focus Sash at full HP" }, "zh-TW"), "滿 HP 時靠氣勢披帶存活");
  assert.equal(formatKoText("guaranteed 2HKO after Leftovers recovery", "zh-TW"), "必定兩擊倒下（計入吃剩的東西回復）");
  assert.equal(
    formatKoResult({ hits: 4, chance: 1, text: "guaranteed 4HKO after Sitrus Berry and Grassy Terrain recovery" }, "zh-TW"),
    "必定四擊倒下（計入文柚果、青草場地回復）",
  );
  assert.equal(
    formatKoResult({ hits: 3, chance: 0.002, text: "0.2% chance to 3HKO after Leftovers recovery" }, "en"),
    "0.2% chance to 3HKO after Leftovers recovery",
  );
  assert.equal(
    formatMoveOrderResult({
      firstSide: "attacker",
      attackerPriority: 1,
      defenderPriority: 0,
      attackerSpeed: 100,
      defenderSpeed: 200,
    }, { trickRoom: false }, "zh-TW"),
    "我方依優先度先行（+1 對 0）。",
  );
  assert.equal(formatDamageReason("Status moves do not deal direct damage.", "zh-TW"), "變化招式不會造成直接傷害。");
  assert.equal(formatDamageReason("Natural Gift requires a held Berry.", "zh-TW"), "自然之恩需要攜帶樹果。");
  assert.equal(formatDamageNote("Tera (Electric)", "zh-TW"), "太晶（電）");
  assert.equal(formatDamageNote("Assumes target already moved", "zh-TW"), "假設目標已行動");
  assert.equal(formatDamageNote("+1 SpA from the charge turn", "zh-TW"), "蓄力回合特攻 +1");
  assert.equal(formatDamageNote("Protean changed type to Fighting", "zh-TW"), "Protean將屬性變為格鬥");
  assert.equal(formatDamageNote("Priority move blocked by Psychic Terrain", "zh-TW"), "優先度提高的招式被精神場地擋下");
  assert.equal(formatDamageNote("Priority move blocked by Armor Tail", "zh-TW", { entities: [{ name: "Armor Tail", aliases: ["尾甲"] }] }), "優先度提高的招式被尾甲擋下");
  assert.equal(formatDamageNote("Priority move blocked by Armor Tail", "en"), "Priority move blocked by Armor Tail");
  assert.equal(formatSetWarning("Unknown move: Missing Move", "zh-TW"), "未知招式：Missing Move");
  assert.equal(formatSetWarning("Unknown nature: Modset", "en"), "Unknown nature: Modset");
  assert.equal(formatSetWarning("Unknown nature: Modset", "zh-TW"), "未知性格：Modset");
});

// Minimal attribute-only DOM stand-in: enough for applyDocumentTranslations' selectors.
function fakeElement(attributes, dataset = {}) {
  return {
    attributes: { ...attributes },
    dataset: { ...dataset },
    hasAttribute(name) { return name in this.attributes; },
    getAttribute(name) { return this.attributes[name] ?? null; },
    setAttribute(name, value) { this.attributes[name] = String(value); },
  };
}

function fakeRoot(elements) {
  const matches = (element, selector) => selector.split(",").some((part) => {
    const attribute = part.trim().match(/^\[([a-z0-9-]+)\]$/)?.[1];
    if (!attribute) return false;
    if (!attribute.startsWith("data-")) return element.hasAttribute(attribute);
    const key = attribute.slice(5).replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
    return element.dataset[key] !== undefined;
  });
  return { querySelectorAll: (selector) => elements.filter((element) => matches(element, selector)) };
}

test("keyed aria-labels follow every language switch instead of the load-time value", () => {
  const previous = getLocale();
  const keyed = fakeElement({ "aria-label": "Move catalog" }, { i18nAriaLabel: "moves.ariaLabel" });
  const unmarked = fakeElement({ "aria-label": "Move catalog" });
  const root = fakeRoot([keyed, unmarked]);
  try {
    setLocale("zh-TW", { persist: false });
    applyDocumentTranslations(root);
    assert.equal(keyed.getAttribute("aria-label"), "招式圖鑑");
    assert.equal(unmarked.getAttribute("aria-label"), STATIC_ZH_TW["Move catalog"] ?? "Move catalog");
    setLocale("en", { persist: false });
    applyDocumentTranslations(root);
    assert.equal(keyed.getAttribute("aria-label"), "Move catalog");
    assert.equal(unmarked.getAttribute("aria-label"), "Move catalog");
    setLocale("zh-TW", { persist: false });
    applyDocumentTranslations(root);
    assert.equal(keyed.getAttribute("aria-label"), "招式圖鑑");
  } finally {
    setLocale(previous, { persist: false });
  }
});

test("a name or tooltip a script sets again is not put back to the value cached at load", () => {
  const previous = getLocale();
  // A control whose script writes its own aria-label and title in the page language, such as
  // the pencil on Battle's set cards.
  const button = fakeElement({ "aria-label": "Edit set: Your side Pikachu", title: "Edit set" });
  const root = fakeRoot([button]);
  try {
    setLocale("en", { persist: false });
    applyDocumentTranslations(root);
    setLocale("zh-TW", { persist: false });
    button.setAttribute("aria-label", "編輯配置: 我方 皮卡丘");
    button.setAttribute("title", "編輯配置");
    applyDocumentTranslations(root);
    assert.equal(button.getAttribute("aria-label"), "編輯配置: 我方 皮卡丘");
    assert.equal(button.getAttribute("title"), "編輯配置");
    setLocale("en", { persist: false });
    button.setAttribute("aria-label", "Edit set: Your side Pikachu");
    button.setAttribute("title", "Edit set");
    applyDocumentTranslations(root);
    assert.equal(button.getAttribute("aria-label"), "Edit set: Your side Pikachu");
    assert.equal(button.getAttribute("title"), "Edit set");
  } finally {
    setLocale(previous, { persist: false });
  }
});

test("translateSubtree touches only the given subtree and never third-party containers", () => {
  const previous = getLocale();
  const inside = fakeElement({ "aria-label": "Speed" });
  const outside = fakeElement({ "aria-label": "Speed" });
  const thirdParty = Object.assign(fakeElement({ "aria-label": "Speed" }), { closest: () => ({}) });
  const subtree = { ...fakeRoot([inside, thirdParty]), matches: () => false };
  try {
    setLocale("zh-TW", { persist: false });
    translateSubtree(subtree, null);
    assert.equal(inside.getAttribute("aria-label"), STATIC_ZH_TW.Speed);
    assert.equal(outside.getAttribute("aria-label"), "Speed");
    assert.equal(thirdParty.getAttribute("aria-label"), "Speed");
  } finally {
    setLocale(previous, { persist: false });
  }
});

test("a key missing from every catalog keeps the page's own copy instead of showing the key", () => {
  const previous = getLocale();
  const known = fakeElement({ "aria-label": "Move catalog" }, { i18nAriaLabel: "moves.ariaLabel" });
  const unknown = fakeElement({ "aria-label": "2v2 Calculator" }, { i18nAriaLabel: "no.such.key" });
  try {
    setLocale("en", { persist: false });
    applyDocumentTranslations(fakeRoot([known, unknown]));
    assert.equal(unknown.getAttribute("aria-label"), "2v2 Calculator");
    assert.equal(known.getAttribute("aria-label"), "Move catalog");
  } finally {
    setLocale(previous, { persist: false });
  }
});

test("formats newer engine notes in zh-TW", () => {
  const move = { id: "snarl", name: "Snarl", aliases: ["大聲咆哮"] };
  assert.equal(formatDamageNote("Immune (item)", "zh-TW"), "因道具免疫");
  assert.equal(formatDamageNote("Snow Ice Def boost", "zh-TW"), "下雪提升冰屬性防禦");
  assert.equal(formatDamageNote("Attacker SP total 80 exceeds 66", "zh-TW"), "攻擊方 SP 總和 80 超過 66");
  assert.match(formatDamageNote("Tera Dark raises Snarl to 60 power", "zh-TW", { move }), /^太晶.+使.+威力提升至 60$/);
  assert.match(formatDamageNote("Snarl hits 2 times (child hit ×0.25)", "zh-TW", { move }), /攻擊 2 次（第二擊 ×0.25）$/);
  assert.match(formatDamageNote("Snarl hit count assumes 90% accuracy for each hit after the first", "zh-TW", { move }), /每擊命中率為 90%$/);
});

test("zh-TW polish: official terrain names, Mega-Z forms, presets, and classifier agreement", async () => {
  const { formatResultDescription } = await import("../src/i18n-formatters.js");
  const pokemon = { id: "pikachu", name: "Pikachu", aliases: ["皮卡丘"] };
  const move = { id: "thunderbolt", name: "Thunderbolt", category: "Special", aliases: ["十萬伏特"] };
  const result = { supported: true, minDamage: 10, maxDamage: 12, minPercent: 10, maxPercent: 12, ko: null, notes: [] };
  for (const [terrain, label] of [["Electric", "電氣場地"], ["Grassy", "青草場地"], ["Misty", "薄霧場地"], ["Psychic", "精神場地"]]) {
    const text = formatResultDescription({
      attackerState: { pokemon, sp: {} }, defenderState: { pokemon, sp: {} }, move,
      field: { terrain: `${terrain} Terrain` }, result,
    }, "zh-TW");
    assert.match(text, new RegExp(`（${label}）`));
  }
  assert.equal(
    localizedName({ id: "garchompmegaz", name: "Garchomp-Mega-Z", baseSpecies: "Garchomp", aliases: ["烈咬陸鯊"] }, "zh-TW"),
    "烈咬陸鯊（超級Z）",
  );
  assert.equal(localizedTerm("speedPreset", "Fast", "zh-TW"), "滿速");
  assert.equal(localizedTerm("speedPreset", "Max", "zh-TW"), "極速");
  assert.equal(localizedTerm("speedPreset", "Slow", "zh-TW"), "0速");
  // Rotom forms carry their own official names, so no "（Wash）" suffix is appended.
  assert.equal(localizedName({ id: "rotomwash", name: "Rotom-Wash", baseSpecies: "Rotom", aliases: ["清洗洛托姆"] }, "zh-TW"), "清洗洛托姆");
  assert.equal(localizedName({ id: "rotomheat", name: "Rotom-Heat", baseSpecies: "Rotom", aliases: ["加熱洛托姆"] }, "zh-TW"), "加熱洛托姆");
  // A form still named only after its species keeps the suffix.
  assert.equal(localizedName({ id: "rotomwash", name: "Rotom-Wash", baseSpecies: "Rotom", aliases: ["洛托姆"] }, "zh-TW"), "洛托姆（Wash）");
  assert.equal(tFor("zh-TW", "matchups.showing", { count: 3, total: 12, filter: "all" }), "顯示 12 隻寶可夢中的 3 隻");
  assert.equal(tFor("zh-TW", "matchups.showing", { count: 2, total: 5, filter: "threats" }), "顯示 5 個威脅中的 2 個");
  assert.equal(STATIC_ZH_TW["PokéCal — Move catalog"], "PokéCal — 招式圖鑑");
});

test("every fixed damage note with a zh-TW line is still emitted word for word by the engine", async () => {
  const { readdirSync, readFileSync } = await import("node:fs");
  const { DAMAGE_NOTE_ZH } = await import("../src/i18n-formatters.js");
  const engineDir = new URL("../src/engine/", import.meta.url);
  const source = readdirSync(engineDir)
    .filter((name) => name.endsWith(".js"))
    .map((name) => readFileSync(new URL(name, engineDir), "utf8"))
    .join("\n");
  const missing = Object.keys(DAMAGE_NOTE_ZH).filter((note) => {
    const quoted = [`"${note}"`, `'${note}'`, `\`${note}\``];
    return !quoted.some((literal) => source.includes(literal));
  });
  assert.deepEqual(missing, [], "reword the zh-TW key in DAMAGE_NOTE_ZH together with the engine note");
});

test("Fickle Beam, Spit Up and Beat Up notes have zh-TW lines", async () => {
  const { formatDamageNote } = await import("../src/i18n-formatters.js");
  const { moveEffect } = await import("../src/engine/move-effects.js");
  const notes = [
    moveEffect("ficklebeam").note({ moveOptions: {} }),
    moveEffect("ficklebeam").note({ moveOptions: { allOut: true } }),
    moveEffect("spitup").note({ moveOptions: { stockpileCount: 2 } }),
    moveEffect("beatup").note({}),
  ];
  for (const note of notes) {
    assert.notEqual(formatDamageNote(note, "zh-TW"), note, note);
    assert.doesNotMatch(formatDamageNote(note, "zh-TW"), /[A-Za-z]{3,}/, note);
  }
  assert.equal(formatDamageNote(notes[2], "zh-TW"), "假設已使用蓄力 2 次");
});

test("Builder bulk tab summary counts threat cards per coverage section, not exact spreads", () => {
  const counts = { possible: 2, covered: 7, unreachable: 0 };
  assert.equal(EN_MESSAGES["builder.bulkCount"](counts), "2 possible · 7 covered");
  assert.equal(ZH_TW_MESSAGES["builder.bulkCount"](counts), "2 可達成 · 7 已涵蓋");
  assert.equal(EN_MESSAGES["builder.bulkCount"]({ possible: 0, covered: 0, unreachable: 0 }), "0 moves");
});

// The phone header's page links are one sideways-scrolling row (docs/DECISIONS.md "The phone
// header is two rows").
test("the phone nav row scrolls only as far as it takes to show the current page's link", () => {
  // Already in view: the row stays where it is.
  assert.equal(navScrollFor({ linkStart: 150, linkWidth: 114, viewWidth: 374, scrollWidth: 640 }), 0);
  // Off the right edge: the link ends 48px before the edge, leaving a peek of the next link.
  assert.equal(navScrollFor({ linkStart: 420, linkWidth: 64, viewWidth: 374, scrollWidth: 640 }), 420 + 64 + 48 - 374);
  // The last link cannot scroll past the end of the row.
  assert.equal(navScrollFor({ linkStart: 590, linkWidth: 44, viewWidth: 374, scrollWidth: 640 }), 640 - 374);
  // A link wider than the row keeps its start in view.
  assert.equal(navScrollFor({ linkStart: 100, linkWidth: 400, viewWidth: 300, scrollWidth: 900 }), 100);
});

test("revealing the current page scrolls the nav row itself, and leaves a row that fits alone", () => {
  const navRow = (scrollWidth) => {
    const nav = { offsetLeft: 8, clientWidth: 374, scrollWidth, scrollLeft: 0 };
    const link = { offsetLeft: 428, offsetWidth: 64, closest: () => nav };
    return { nav, root: { querySelector: (selector) => (selector.includes('aria-current="page"') ? link : null) } };
  };
  const scrolling = navRow(640);
  revealCurrentNavLink(scrolling.root);
  assert.equal(scrolling.nav.scrollLeft, 420 + 64 + 48 - 374);

  const fitting = navRow(374);
  revealCurrentNavLink(fitting.root);
  assert.equal(fitting.nav.scrollLeft, 0);

  // A page without a current link (or no document at all) is left alone.
  revealCurrentNavLink({ querySelector: () => null });
  revealCurrentNavLink(undefined);
});

test("the nav row is placed on load, after a language switch and when the window turns phone-sized", () => {
  const source = readFileSync(new URL("../src/i18n.js", import.meta.url), "utf8");
  const setLocaleBody = source.match(/export function setLocale[\s\S]*?\n\}/)?.[0] ?? "";
  const initBody = source.match(/export function initI18n[\s\S]*?\n\}/)?.[0] ?? "";
  assert.match(setLocaleBody, /applyDocumentTranslations\(\);[\s\S]*revealCurrentNavLink\(\);/);
  assert.match(initBody, /revealCurrentNavLink\(\);/);
  assert.match(initBody, /matchMedia\?\.\("\(max-width: 700px\)"\)/);
});
