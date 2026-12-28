import { natureEffect, natureOptionLabel } from "./engine/natures.js";
import { EN_MESSAGES } from "./locales/en.js";
import { STATIC_ZH_TW, ZH_TW_MESSAGES } from "./locales/zh-tw.js";
import { ZH_TW_NAME_OVERRIDES } from "./locales/zh-tw-name-overrides.js";

export const SUPPORTED_LOCALES = ["en", "zh-TW"];
export const LOCALE_STORAGE_KEY = "pokecal.locale.v1";

const CATALOGS = { en: EN_MESSAGES, "zh-TW": ZH_TW_MESSAGES };
const listeners = new Set();
const SIMPLIFIED_TO_TRADITIONAL = {
  压: "壓", 针: "針", 热: "熱", 冲: "衝", 叶: "葉", 绿: "綠", 开: "開", 电: "電", 双: "雙", 击: "擊",
  闪: "閃", 场: "場", 变: "變", 万: "萬", 锤: "鎚", 剑: "劍", 飞: "飛", 扑: "撲", 强: "強", 钻: "鑽",
  喷: "噴", 转: "轉", 剧: "劇", 数: "數", 儿: "兒", 虫: "蟲", 闭: "閉", 关: "關", 线: "線", 轮: "輪",
  气: "氣", 发: "發", 动: "動", 铁: "鐵", 护: "護", 刚: "剛", 宝: "寶", 驱: "驅", 劲: "勁", 净: "淨",
  坠: "墜", 饰: "飾", 术: "術", 铠: "鎧",
};

const TERMS = {
  type: {
    Normal: "一般", Fire: "火", Water: "水", Electric: "電", Grass: "草", Ice: "冰",
    Fighting: "格鬥", Poison: "毒", Ground: "地面", Flying: "飛行", Psychic: "超能",
    Bug: "蟲", Rock: "岩石", Ghost: "幽靈", Dragon: "龍", Dark: "惡", Steel: "鋼", Fairy: "妖精",
  },
  category: { Physical: "物理", Special: "特殊", Status: "變化" },
  stat: { HP: "HP", Atk: "攻擊", Def: "防禦", SpA: "特攻", SpD: "特防", Spe: "速度", Attack: "攻擊", Defense: "防禦", "Sp. Atk": "特攻", "Sp. Def": "特防", Speed: "速度" },
  status: { Healthy: "正常", Burned: "灼傷", Poisoned: "中毒", "Badly Poisoned": "劇毒", Paralyzed: "麻痺", Asleep: "睡眠", Frozen: "冰凍", Soaked: "浸水" },
  nature: {
    Hardy: "勤奮", Lonely: "怕寂寞", Brave: "勇敢", Adamant: "固執", Naughty: "頑皮",
    Bold: "大膽", Docile: "坦率", Relaxed: "悠閒", Impish: "淘氣", Lax: "樂天",
    Timid: "膽小", Hasty: "急躁", Serious: "認真", Jolly: "爽朗", Naive: "天真",
    Modest: "內斂", Mild: "慢吞吞", Quiet: "冷靜", Bashful: "害羞", Rash: "馬虎",
    Calm: "溫和", Gentle: "溫順", Sassy: "自大", Careful: "慎重", Quirky: "浮躁",
  },
  form: { Mega: "超級", "Mega-X": "超級X", "Mega-Y": "超級Y", "Mega-Z": "超級Z", Alola: "阿羅拉", Galar: "伽勒爾", Hisui: "洗翠", Paldea: "帕底亞" },
  speedPreset: { Max: "極速", Fast: "滿速", Neutral: "無投資", Slow: "0速", "Your spread": "你的分配", Base: "種族值" },
  speedClass: { "+Spe": "+速度", Neutral: "無修正", "-Spe": "-速度" },
  condition: { "No item": "無道具", "Target statused": "目標有異常狀態", "User statused": "使用者有異常狀態" },
};

let locale = resolveLocale({
  storedLocale: readStoredLocale(),
  languages: globalThis.navigator?.languages ?? [],
});

export function resolveLocale({ storedLocale, languages = [] } = {}) {
  if (SUPPORTED_LOCALES.includes(storedLocale)) return storedLocale;
  return languages.some((language) => /^zh-(TW|Hant)(-|$)/i.test(language)) ? "zh-TW" : "en";
}

export function getLocale() {
  return locale;
}

export function setLocale(nextLocale, { persist = true } = {}) {
  const normalized = SUPPORTED_LOCALES.includes(nextLocale) ? nextLocale : "en";
  if (persist) writeStoredLocale(normalized);
  const changed = normalized !== locale;
  locale = normalized;
  if (changed) for (const listener of listeners) listener(locale);
  applyDocumentTranslations();
  // Link widths change with the language, so place the phone nav row again.
  revealCurrentNavLink();
  return locale;
}

export function onLocaleChange(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function t(key, params = {}) {
  return tFor(locale, key, params);
}

export function tFor(requestedLocale, key, params = {}) {
  const messages = CATALOGS[requestedLocale] ?? EN_MESSAGES;
  const message = messages[key] ?? EN_MESSAGES[key] ?? key;
  return typeof message === "function" ? message(params) : message;
}

export function hasMessage(key) {
  return Object.hasOwn(EN_MESSAGES, key) || Object.hasOwn(CATALOGS[locale] ?? {}, key);
}

export function formatNumber(value, requestedLocale = locale, options) {
  return new Intl.NumberFormat(requestedLocale, options).format(value);
}

export function localizedName(entry, requestedLocale = locale) {
  if (!entry) return "";
  if (requestedLocale !== "zh-TW") return entry.name ?? entry.id ?? "";
  // Hand-fixed names live in src/locales/zh-tw-name-overrides.js and are baked into aliases.
  const translated = entry.localizations?.["zh-TW"]?.name
    ?? entry.aliases?.[0];
  if (!translated) return entry.name ?? entry.id ?? "";
  const baseSpecies = String(entry.baseSpecies ?? "");
  const name = String(entry.name ?? "");
  const traditionalName = toTraditionalChinese(translated);
  if (!baseSpecies || name === baseSpecies || !name.startsWith(`${baseSpecies}-`)) return traditionalName;
  // A form with its own official name (清洗洛托姆) already says which form it is.
  if (translated === ZH_TW_NAME_OVERRIDES.pokemon[entry.id]) return traditionalName;
  const suffix = name.slice(baseSpecies.length + 1);
  return `${traditionalName}（${TERMS.form[suffix] ?? suffix}）`;
}

export function toTraditionalChinese(value) {
  return [...String(value ?? "")].map((character) => SIMPLIFIED_TO_TRADITIONAL[character] ?? character).join("");
}

export function localizedTerm(kind, value, requestedLocale = locale) {
  if (requestedLocale !== "zh-TW") return value;
  return TERMS[kind]?.[value] ?? value;
}

export function localizedNatureDropdownLabel(natureName, requestedLocale = locale) {
  if (requestedLocale !== "zh-TW") return natureOptionLabel(natureName);
  const effect = natureEffect(natureName);
  const nature = localizedTerm("nature", natureName, requestedLocale);
  if (!effect) return nature;
  const up = localizedTerm("stat", effect.up, requestedLocale);
  const down = localizedTerm("stat", effect.down, requestedLocale);
  return `${nature}（+${up}，-${down}）`;
}

// A nature's stat change for the hint beside a names-only nature field: "+Atk −SpA", "+攻擊 −特攻";
// "" for a neutral nature.
export function localizedNatureEffect(natureName, requestedLocale = locale) {
  const effect = natureEffect(natureName);
  if (!effect) return "";
  return `+${localizedTerm("stat", effect.up, requestedLocale)} −${localizedTerm("stat", effect.down, requestedLocale)}`;
}

export function localizedSpreadName(value, requestedLocale = locale) {
  const text = String(value ?? "");
  if (requestedLocale !== "zh-TW") return text;
  const separator = text.indexOf(":");
  if (separator < 0) return text;
  const nature = text.slice(0, separator);
  return `${localizedTerm("nature", nature, requestedLocale)}${text.slice(separator)}`;
}

export function initI18n() {
  applyDocumentTranslations();
  for (const select of document.querySelectorAll("[data-language-switch]")) {
    select.value = locale;
    if (select.dataset.i18nBound === "true") continue;
    select.dataset.i18nBound = "true";
    select.addEventListener("change", () => setLocale(select.value));
  }
  revealCurrentNavLink();
  // The row only scrolls at phone widths; place it again when the window crosses into them.
  globalThis.matchMedia?.("(max-width: 700px)").addEventListener?.("change", () => revealCurrentNavLink());
  return locale;
}

// On phones the page links sit in one row that scrolls sideways; when the current page's link
// would open off screen, scroll the row (never the page) just far enough to show it and a peek
// of the next link.
export function revealCurrentNavLink(root = globalThis.document) {
  const link = root?.querySelector?.('.page-nav a[aria-current="page"]');
  const nav = link?.closest(".page-nav");
  if (!nav || nav.scrollWidth <= nav.clientWidth) return;
  nav.scrollLeft = navScrollFor({
    linkStart: link.offsetLeft - nav.offsetLeft,
    linkWidth: link.offsetWidth,
    viewWidth: nav.clientWidth,
    scrollWidth: nav.scrollWidth,
  });
}

// Pure: where the row should sit so the link is whole, with room beside it for the next link's
// start (and the fading edge). Stays at 0 while the link already fits.
export function navScrollFor({ linkStart, linkWidth, viewWidth, scrollWidth, peek = 48 }) {
  const needed = linkStart + linkWidth + peek - viewWidth;
  return Math.max(0, Math.min(needed, scrollWidth - viewWidth, linkStart));
}

// Translate the whole document: data-i18n keys, the language switch, and unmarked static
// copy. Run on load and after a language switch; after a partial re-render, translate only the
// re-rendered elements with translateSubtree().
export function applyDocumentTranslations(root = globalThis.document) {
  if (!root?.querySelectorAll) return;
  if (root.documentElement) root.documentElement.lang = locale;
  translateTree(root);
  for (const select of root.querySelectorAll("[data-language-switch]")) select.value = locale;
  const title = root.querySelector?.("title");
  if (title) {
    const original = title.dataset.pokecalEnglishTitle ?? title.textContent;
    title.dataset.pokecalEnglishTitle = original;
    title.textContent = localizedStaticValue(original);
  }
}

// Translate only the given elements and their descendants (for example, a results list a page
// has just rebuilt), instead of walking the whole document after every render.
export function translateSubtree(...elements) {
  for (const element of elements) {
    if (element?.querySelectorAll) translateTree(element);
  }
}

const KEYED_ATTRIBUTES = ["placeholder", "aria-label", "title", "content", "alt"].map((attribute) => ({
  attribute,
  selector: `[data-i18n-${attribute}]`,
  dataKey: `i18n${camelCase(attribute)}`,
  cacheKey: `pokecalEnglish${camelCase(attribute)}`,
}));
const STATIC_ATTRIBUTE_SELECTOR = "[placeholder], [aria-label], [title], meta[name='description']";
// Containers of third-party text (player names, tournament names) that must never be matched
// against the static English copy table. Their own copy comes from t() when rendered.
const SKIP_STATIC_SELECTOR = "[data-i18n-skip]";

function camelCase(attribute) {
  return attribute.replace(/(^|-)([a-z])/g, (_, _dash, letter) => letter.toUpperCase());
}

function selfAndDescendants(root, selector) {
  const descendants = [...root.querySelectorAll(selector)];
  return root.matches?.(selector) ? [root, ...descendants] : descendants;
}

function translateTree(root) {
  // A key no catalog has keeps the page's own English copy instead of showing the key.
  for (const element of selfAndDescendants(root, "[data-i18n]")) {
    if (hasMessage(element.dataset.i18n)) element.textContent = t(element.dataset.i18n);
  }
  for (const { attribute, selector, dataKey } of KEYED_ATTRIBUTES) {
    for (const element of selfAndDescendants(root, selector)) {
      if (hasMessage(element.dataset[dataKey])) element.setAttribute(attribute, t(element.dataset[dataKey]));
    }
  }
  translateUnmarkedCopy(root);
}

function insideSkippedContainer(element) {
  return Boolean(element?.closest?.(SKIP_STATIC_SELECTOR));
}

function translateUnmarkedCopy(root) {
  if (insideSkippedContainer(root)) return;
  const document = root.ownerDocument ?? root;
  const nodeFilter = document.defaultView?.NodeFilter ?? globalThis.NodeFilter;
  if (document.createTreeWalker && nodeFilter) {
    const walker = document.createTreeWalker(root.body ?? root, nodeFilter.SHOW_ELEMENT | nodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (node.nodeType !== 1) return nodeFilter.FILTER_ACCEPT;
        if (node.tagName === "SCRIPT" || node.tagName === "STYLE" || node.matches(SKIP_STATIC_SELECTOR)) {
          return nodeFilter.FILTER_REJECT;
        }
        return nodeFilter.FILTER_SKIP;
      },
    });
    let node = walker.nextNode();
    while (node) {
      const original = node.__pokecalEnglishText ?? node.nodeValue;
      node.__pokecalEnglishText = original;
      node.nodeValue = localizedStaticValue(original);
      node = walker.nextNode();
    }
  }
  for (const element of selfAndDescendants(root, STATIC_ATTRIBUTE_SELECTOR)) {
    if (insideSkippedContainer(element)) continue;
    for (const { attribute, dataKey, cacheKey } of KEYED_ATTRIBUTES) {
      if (!element.hasAttribute(attribute)) continue;
      // Attributes with a data-i18n-* key were just set from the message catalog; caching
      // and re-applying their first value here would pin them to the load-time language.
      if (element.dataset[dataKey] !== undefined) continue;
      // A value that differs from the one written here last was set by the page's own script
      // since (for example a name rebuilt in the new language), so it is the new original.
      const current = element.getAttribute(attribute);
      const appliedKey = `${cacheKey}Applied`;
      const cached = element.dataset[cacheKey];
      const original = cached !== undefined && current === element.dataset[appliedKey] ? cached : current;
      const value = localizedStaticValue(original);
      element.dataset[cacheKey] = original;
      element.dataset[appliedKey] = value;
      element.setAttribute(attribute, value);
    }
  }
}

function localizedStaticValue(value) {
  if (locale !== "zh-TW") return value;
  const text = String(value ?? "");
  const trimmed = text.trim();
  const translated = STATIC_ZH_TW[trimmed.replace(/\s+/g, " ")];
  if (!translated) return text;
  const leading = text.match(/^\s*/)?.[0] ?? "";
  const trailing = text.match(/\s*$/)?.[0] ?? "";
  return `${leading}${translated}${trailing}`;
}

function readStoredLocale() {
  try {
    return globalThis.window?.localStorage?.getItem(LOCALE_STORAGE_KEY) ?? "";
  } catch {
    return "";
  }
}

function writeStoredLocale(value) {
  try {
    globalThis.window?.localStorage?.setItem(LOCALE_STORAGE_KEY, value);
  } catch {
    // Storage can be unavailable in privacy modes; the in-memory locale still works.
  }
}
