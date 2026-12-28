import { normalizeId } from "../identifiers.js";
import { ITEM_TAG_DESCRIPTIONS, itemTags } from "./effect-tags.js";

export { normalizeId };

function normalizeSearchValue(value) {
  return String(value ?? "")
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9\u3400-\u9fff]/g, "");
}

export function buildAbilityLookup(abilities) {
  const lookup = new Map();
  for (const ability of abilities) {
    addLookupKeys(lookup, ability, [ability.id, ability.name]);
  }
  return lookup;
}

export function buildMoveLookup(moves) {
  const lookup = new Map();
  for (const move of moves) {
    addLookupKeys(lookup, move, [move.id]);
  }
  return lookup;
}

export function buildItemLookup(items) {
  const lookup = new Map();
  for (const item of items) {
    addLookupKeys(lookup, item, [item.id, item.name]);
  }
  return lookup;
}

function addLookupKeys(lookup, entry, values) {
  for (const value of values) {
    const key = normalizeId(value);
    if (key) lookup.set(key, entry);
  }
}

export function resolvePokemonAbilities(entry, lookup) {
  return (entry?.abilities ?? []).map((name) => {
    const ability = lookup.get(normalizeId(name));
    return ability ?? { id: normalizeId(name), name };
  });
}

export function resolvePokemonMoves(entry, lookup) {
  return (entry?.moves ?? []).map((id) => {
    const move = lookup.get(normalizeId(id));
    return move ?? { id: normalizeId(id), name: id };
  });
}

export function resolveChampionsPokemonMoves(entry, lookup) {
  const moves = resolvePokemonMoves(entry, lookup);
  const championsMoves = moves.filter((move) => move.champions?.legal === true);
  return championsMoves.length > 0 ? championsMoves : moves;
}

export function resolvePokemonItems(usage, lookup) {
  return (usage?.items ?? []).map((usageItem) => {
    const item = lookup.get(normalizeId(usageItem.id)) ?? lookup.get(normalizeId(usageItem.name));
    return {
      ...(item ?? { id: normalizeId(usageItem.id), name: usageItem.name }),
      usagePercent: usageItem.usagePercent,
    };
  });
}

export function championsUsageCount(entry) {
  const count = entry?.champions?.usageCount;
  return Number.isFinite(count) ? count : -1;
}

export function sortByChampionsUsage(entries) {
  return [...entries].sort((a, b) => {
    const usageDifference = championsUsageCount(b) - championsUsageCount(a);
    return usageDifference || a.name.localeCompare(b.name);
  });
}

export function applyScopedUsage(entries, usageEntries = []) {
  if (!usageEntries.length) return entries;
  const usageById = new Map();
  for (const usage of usageEntries) {
    usageById.set(normalizeId(usage.id), usage);
    usageById.set(normalizeId(usage.name), usage);
  }

  return entries.map((entry) => {
    const usage = usageById.get(normalizeId(entry.id)) ?? usageById.get(normalizeId(entry.name));
    if (usage) {
      return {
        ...entry,
        champions: {
          ...(entry.champions ?? {}),
          source: "Limitless",
          usageCount: usage.usageCount,
          usagePercent: usage.usagePercent,
        },
      };
    }

    return clearEntryUsage(entry);
  });
}

function clearEntryUsage(entry) {
  if (!entry.champions) return entry;
  const champions = { ...entry.champions };
  delete champions.usageCount;
  delete champions.usagePercent;
  return { ...entry, champions };
}

export function usageForPokemon(usageStats, entry) {
  if (!usageStats?.pokemon || !entry) return null;
  return (
    usageStats.pokemon[normalizeId(entry.id)] ??
    usageStats.pokemon[normalizeId(entry.baseSpecies)] ??
    null
  );
}

export function filterMoves(moves, { query = "", type = "", category = "", flag = "" } = {}) {
  const normalizedQuery = normalizeSearchValue(query);
  return moves.filter((move) => {
    if (type && move.type !== type) return false;
    if (category && move.category !== category) return false;
    if (flag && !move.flags?.[flag]) return false;
    if (!normalizedQuery) return true;

    return [
      move.id,
      move.name,
      ...(move.aliases ?? []),
      move.type,
      move.category,
      entryShortText(move),
      entryLongText(move),
      move.zhTwDesc,
    ]
      .map(normalizeSearchValue)
      .some((candidate) => candidate.includes(normalizedQuery));
  });
}

// The move list order Pokémon Champions appears to use (docs/DECISIONS.md "UI and
// design"): by type in this order, then Physical, Special, Status, then higher power
// first (variable power after fixed power), then the newer move (higher number) first.
export const GAME_TYPE_ORDER = Object.freeze([
  "Normal", "Grass", "Fire", "Water", "Electric", "Bug", "Flying", "Rock", "Poison",
  "Ground", "Ice", "Fighting", "Psychic", "Ghost", "Dragon", "Dark", "Steel", "Fairy",
]);
const GAME_CATEGORY_ORDER = Object.freeze(["Physical", "Special", "Status"]);

function orderIndex(order, value) {
  const index = order.indexOf(value);
  return index === -1 ? order.length : index;
}

export function compareGameTypeOrder(a, b) {
  return orderIndex(GAME_TYPE_ORDER, a) - orderIndex(GAME_TYPE_ORDER, b);
}

export function compareGameMoveOrder(a, b) {
  const aPower = Number(a.basePower) > 0 ? Number(a.basePower) : 0;
  const bPower = Number(b.basePower) > 0 ? Number(b.basePower) : 0;
  return compareGameTypeOrder(a.type, b.type)
    || orderIndex(GAME_CATEGORY_ORDER, a.category) - orderIndex(GAME_CATEGORY_ORDER, b.category)
    || bPower - aPower
    || (Number(b.num) || 0) - (Number(a.num) || 0)
    || String(a.name ?? "").localeCompare(String(b.name ?? ""));
}

export function sortByGameMoveOrder(moves) {
  return [...moves].sort(compareGameMoveOrder);
}

// The most used moves sortMovesByUsage put at the front of `moves`.
export function pickerTopMoves(moves, { top = PICKER_TOP_USAGE_MOVES } = {}) {
  const leading = [];
  for (const move of moves) {
    if (leading.length >= top || championsUsageCount(move) <= 0) break;
    leading.push(move);
  }
  return leading;
}

// How many of a Pokémon's most used moves a move picker lists first.
export const PICKER_TOP_USAGE_MOVES = 6;

// Moves for a picker: the `top` most used moves first (most used first), then every other
// move in the game's order, so a move is easy to find by type without its name.
export function sortMovesByUsage(moves, { top = PICKER_TOP_USAGE_MOVES } = {}) {
  const used = moves
    .filter((move) => championsUsageCount(move) > 0)
    .sort((a, b) => championsUsageCount(b) - championsUsageCount(a) || compareGameMoveOrder(a, b))
    .slice(0, top);
  const usedSet = new Set(used);
  return [...used, ...sortByGameMoveOrder(moves.filter((move) => !usedSet.has(move)))];
}

const MOVE_SORT_KEYS = new Set(["name", "type", "category", "power", "accuracy", "pp", "effect"]);

export function sortMoves(moves, { key = "", direction = "ascending" } = {}) {
  if (!MOVE_SORT_KEYS.has(key)) return [...moves];

  const directionMultiplier = direction === "descending" ? -1 : 1;
  const numericKey = {
    power: (move) => move.basePower,
    accuracy: (move) => (move.accuracy === true ? undefined : move.accuracy),
    pp: (move) => move.pp,
  }[key];
  const stringKey = {
    name: (move) => move.name,
    type: (move) => move.type,
    category: (move) => move.category,
    effect: moveEffect,
  }[key];

  return moves
    .map((move, index) => ({ move, index }))
    .sort((a, b) => {
      const aValue = numericKey ? numericKey(a.move) : stringKey(a.move);
      const bValue = numericKey ? numericKey(b.move) : stringKey(b.move);
      const aMissing = numericKey
        ? aValue === null || aValue === undefined || !Number.isFinite(Number(aValue))
          || (key === "power" && Number(aValue) === 0)
        : false;
      const bMissing = numericKey
        ? bValue === null || bValue === undefined || !Number.isFinite(Number(bValue))
          || (key === "power" && Number(bValue) === 0)
        : false;
      if (aMissing || bMissing) {
        if (aMissing !== bMissing) return aMissing ? 1 : -1;
        return a.index - b.index;
      }

      const comparison = numericKey
        ? Number(aValue) - Number(bValue)
        : key === "type"
          ? compareGameTypeOrder(aValue, bValue)
          : String(aValue ?? "").localeCompare(String(bValue ?? ""));
      return comparison * directionMultiplier || a.index - b.index;
    })
    .map(({ move }) => move);
}

// The Items page groups items by the effect tags the MCP tools use (src/data/effect-tags.js), in
// that table's order. An item can carry several tags.
export const ITEM_TAG_ORDER = Object.freeze(Object.keys(ITEM_TAG_DESCRIPTIONS));

export function filterItems(items, { query = "", tag = "" } = {}) {
  const normalizedQuery = normalizeSearchValue(query);
  return items.filter((item) => {
    if (tag && !itemTags(item).includes(tag)) return false;
    if (!normalizedQuery) return true;
    return [
      item.id,
      item.name,
      ...(item.aliases ?? []),
      entryShortText(item),
      entryLongText(item),
      item.zhTwDesc,
    ]
      .map(normalizeSearchValue)
      .some((candidate) => candidate.includes(normalizedQuery));
  });
}

// Limitless usage share of an item, or null when it has none (an item no tournament team held).
export function itemUsagePercent(item) {
  const percent = item?.champions?.usagePercent;
  return Number.isFinite(percent) && percent > 0 ? percent : null;
}

// An item's usage share as the Items page shows it: a share that rounds to 0.0% reads "<0.1%",
// so a rarely held item does not look unused; no usage is an em dash.
export function formatItemUsage(item) {
  const percent = itemUsagePercent(item);
  if (percent === null) return "—";
  return percent < 0.05 ? "<0.1%" : formatUsagePercent(percent);
}

// The Items page's resting order: most used first, then items without usage, each by name.
export function sortItemsByUsage(items) {
  return [...items].sort((a, b) => {
    const aUsage = itemUsagePercent(a) ?? -1;
    const bUsage = itemUsagePercent(b) ?? -1;
    return bUsage - aUsage || a.name.localeCompare(b.name);
  });
}

const ITEM_SORT_KEYS = new Set(["name", "tags", "usage", "effect"]);

// Sorts by one column; items without usage stay last in either direction, and ties keep the
// incoming order. `nameOf` and `effectOf` give the text the page shows, so zh-TW sorts by the
// Chinese name and effect text.
export function sortItems(items, {
  key = "",
  direction = "ascending",
  nameOf = (item) => item.name,
  effectOf = entryShortText,
} = {}) {
  if (!ITEM_SORT_KEYS.has(key)) return [...items];
  const sign = direction === "descending" ? -1 : 1;
  const value = {
    name: nameOf,
    // By the item's first tag in table order, so each group sorts together.
    tags: (item) => Math.min(...itemTags(item).map((tag) => ITEM_TAG_ORDER.indexOf(tag))),
    usage: itemUsagePercent,
    effect: effectOf,
  }[key];
  return items
    .map((item, index) => ({ item, index, value: value(item) }))
    .sort((a, b) => {
      if (key === "usage" && (a.value === null || b.value === null)) {
        if ((a.value === null) !== (b.value === null)) return a.value === null ? 1 : -1;
        return a.index - b.index;
      }
      const comparison = typeof a.value === "number"
        ? a.value - b.value
        : String(a.value ?? "").localeCompare(String(b.value ?? ""));
      return comparison * sign || a.index - b.index;
    })
    .map(({ item }) => item);
}

export function formatMovePower(power) {
  return power ? String(power) : "—";
}

export function formatMoveAccuracy(accuracy) {
  return accuracy === true ? "—" : String(accuracy ?? "—");
}

export function formatUsagePercent(usagePercent) {
  return Number.isFinite(usagePercent) ? `${usagePercent.toFixed(1)}%` : "—";
}

// Champions balance changes override Showdown's text field by field (the Champions mod's
// text inherits whatever it does not restate), so `champions.shortDesc`/`champions.desc` win
// over the base-game `shortDesc`/`desc` (Iron Head: 20% flinch, not 30%). See docs/DECISIONS.md
// "Effect text follows the Champions mod".
/** The short effect text a move, ability or item has in Champions, or "". */
export function entryShortText(entry) {
  const champions = entry?.champions ?? {};
  return champions.shortDesc || entry?.shortDesc || champions.desc || entry?.desc || "";
}

/** The long effect text in Champions, or "" when only a short Champions text replaces it. */
export function entryLongText(entry) {
  const champions = entry?.champions ?? {};
  if (champions.desc) return champions.desc;
  // A Champions-only short text means the base-game long text is out of date.
  if (champions.shortDesc) return "";
  return entry?.desc || "";
}

export function moveEffect(move) {
  return entryShortText(move) || "—";
}

// The full effect text of an ability or item, as the hover details show it: the long text when
// it still applies, else the short one, by the same Champions rule as entryLongText/entryShortText
// (docs/DECISIONS.md "Effect text follows the Champions mod"). Empty when the catalog has none.
export function entryDescription(entry) {
  return entryLongText(entry) || entryShortText(entry);
}

// The effect text to show in `locale`, with its language: zh-TW shows the official in-game text
// (`zhTwDesc`, which the sync stores only where the Champions mod kept the base effect; see
// src/data/zh-effect-text.js), else the English text by the rules above. `long` picks
// entryDescription over entryShortText for the English text.
export function localizedEffectText(entry, locale, { long = false } = {}) {
  if (locale === "zh-TW" && entry?.zhTwDesc) return { text: entry.zhTwDesc, lang: "zh-TW" };
  return { text: long ? entryDescription(entry) : entryShortText(entry), lang: "en" };
}
