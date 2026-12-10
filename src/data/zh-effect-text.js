// Official Traditional Chinese effect text for moves, abilities and items, from PokeAPI's
// in-game flavor text CSVs (move_flavor_text, ability_flavor_text, item_flavor_text), stored on
// each catalog entry as `zhTwDesc` and shown in zh-TW (docs/DECISIONS.md "Effect text follows
// the Champions mod"). Where the Champions mod makes the official text wrong, the corrected text
// in zh-effect-text-overrides.js replaces it. Pure and browser-safe;
// scripts/sync-pokemon-data.mjs and scripts/sync-zh-effect-text.mjs fetch the CSVs.
import { normalizeId } from "../identifiers.js";
import { ZH_EFFECT_TEXT_OVERRIDES } from "./zh-effect-text-overrides.js";

export const ZH_HANT_LANGUAGE_ID = 4;
// Legends: Z-A text describes its own action-battle rules, so it is used only when no other
// game has a zh-Hant text for the entry.
const LAST_RESORT_VERSION_GROUPS = new Set([30]);

export const POKEAPI_FLAVOR_TEXT_URLS = {
  moves: "https://raw.githubusercontent.com/PokeAPI/pokeapi/master/data/v2/csv/move_flavor_text.csv",
  abilities: "https://raw.githubusercontent.com/PokeAPI/pokeapi/master/data/v2/csv/ability_flavor_text.csv",
  items: "https://raw.githubusercontent.com/PokeAPI/pokeapi/master/data/v2/csv/item_flavor_text.csv",
};

// RFC 4180 rows: quoted fields may hold commas, doubled quotes and line breaks (flavor text does).
export function parseCsvRows(text) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (quoted) {
      if (character === '"' && text[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (character === '"') {
        quoted = false;
      } else {
        field += character;
      }
    } else if (character === '"') {
      quoted = true;
    } else if (character === ",") {
      row.push(field);
      field = "";
    } else if (character === "\n" || character === "\r") {
      if (character === "\r" && text[index + 1] === "\n") index += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += character;
    }
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((cells) => cells.some(Boolean));
}

// Game text breaks lines for the text box; Chinese joins them without a space, and a space is
// kept only between two Latin letters or digits.
export function cleanFlavorText(text) {
  return String(text ?? "")
    .replace(/[\s　]+/g, " ")
    .replace(/ (?=[^A-Za-z0-9])|(?<=[^A-Za-z0-9]) /g, "")
    .trim();
}

// Map of PokeAPI id → the newest zh-Hant flavor text (by version group, Legends: Z-A last).
export function zhFlavorTextById(csv) {
  const [header = [], ...rows] = parseCsvRows(csv);
  const idColumn = header.findIndex((name) => /_id$/.test(name) && name !== "version_group_id" && name !== "language_id");
  const versionColumn = header.indexOf("version_group_id");
  const languageColumn = header.indexOf("language_id");
  const textColumn = header.indexOf("flavor_text");
  const best = new Map();
  for (const row of rows) {
    if (Number(row[languageColumn]) !== ZH_HANT_LANGUAGE_ID) continue;
    const id = Number(row[idColumn]);
    const version = Number(row[versionColumn]);
    const text = cleanFlavorText(row[textColumn]);
    if (!Number.isInteger(id) || !text) continue;
    const rank = (LAST_RESORT_VERSION_GROUPS.has(version) ? 0 : 1000) + version;
    if (!best.has(id) || rank > best.get(id).rank) best.set(id, { rank, text });
  }
  return new Map([...best].map(([id, { text }]) => [id, text]));
}

function withZhText(entry, text, overrides = {}) {
  const { zhTwDesc: _old, ...rest } = entry;
  const zhTwDesc = overrides[normalizeId(entry.id)] ?? text;
  return zhTwDesc ? { ...rest, zhTwDesc } : rest;
}

// Returns the catalogs with `zhTwDesc` set (or cleared) on moves and abilities by `num`, and on
// items by their PokeAPI id (`itemIdsByIdentifier`, from items.csv).
// Moves are matched by `num`, which is PokeAPI's move id. Abilities and items are matched by
// identifier (abilities.csv / items.csv): Showdown's ability numbers drift from PokeAPI's after
// Gen 9's 284 (the four Ruin abilities share one Showdown number), and items have no shared
// number. `overrides` (default ZH_EFFECT_TEXT_OVERRIDES) replaces the official text by catalog id.
export function attachZhEffectText(
  catalogs,
  {
    moveTexts,
    abilityTexts,
    itemTexts,
    abilityIdsByIdentifier,
    itemIdsByIdentifier,
    overrides = ZH_EFFECT_TEXT_OVERRIDES,
  },
) {
  const text = (texts, ids, kind) => (entry) =>
    texts.get(pokeApiIdFor(entry, ids, (id) => texts.has(id), kind));
  const abilityText = text(abilityTexts, abilityIdsByIdentifier, "abilities");
  const itemText = text(itemTexts, itemIdsByIdentifier, "items");
  return {
    ...catalogs,
    moves: catalogs.moves.map((entry) => withZhText(entry, moveTexts.get(entry.num), overrides.moves)),
    abilities: catalogs.abilities.map((entry) => withZhText(entry, abilityText(entry), overrides.abilities)),
    items: catalogs.items.map((entry) => withZhText(entry, itemText(entry), overrides.items)),
  };
}

// Catalog ids PokeAPI still lists under an older name.
export const POKEAPI_IDENTIFIER_RENAMES = {
  // PokeAPI has one Embody Aspect (面影輝映), with the Cornerstone Mask text.
  abilities: {
    embodyaspectcornerstone: "embodyaspect",
    embodyaspecthearthflame: "embodyaspect",
    embodyaspectteal: "embodyaspect",
    embodyaspectwellspring: "embodyaspect",
  },
  items: { leek: "stick" },
};

// PokeAPI identifier ("choice-scarf") → its ids in file order, keyed by the normalized id. Some
// identifiers appear twice (Roseli Berry: 723 and a later 2279 with no text), so every id is kept.
export function pokeApiIds(csv) {
  const [header = [], ...rows] = parseCsvRows(csv);
  const idColumn = header.indexOf("id");
  const identifierColumn = header.indexOf("identifier");
  const ids = new Map();
  for (const row of rows) {
    const id = Number(row[idColumn]);
    if (!Number.isInteger(id) || !row[identifierColumn]) continue;
    const key = normalizeId(row[identifierColumn]);
    ids.set(key, [...(ids.get(key) ?? []), id]);
  }
  return ids;
}

// The PokeAPI id for a catalog entry: the first id of its identifier (or its PokeAPI rename)
// that `hasData` accepts, else the first id.
export function pokeApiIdFor(entry, idsByIdentifier, hasData = () => true, kind = "items") {
  const id = normalizeId(entry.id);
  const candidates = [
    ...(idsByIdentifier.get(id) ?? []),
    ...(idsByIdentifier.get(POKEAPI_IDENTIFIER_RENAMES[kind]?.[id]) ?? []),
  ];
  return candidates.find(hasData) ?? candidates[0];
}
