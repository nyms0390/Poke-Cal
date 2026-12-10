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
// `overrides` (default ZH_EFFECT_TEXT_OVERRIDES) replaces the official text by catalog id.
export function attachZhEffectText(
  catalogs,
  { moveTexts, abilityTexts, itemTexts, itemIdsByIdentifier, overrides = ZH_EFFECT_TEXT_OVERRIDES },
) {
  return {
    ...catalogs,
    moves: catalogs.moves.map((entry) => withZhText(entry, moveTexts.get(entry.num), overrides.moves)),
    abilities: catalogs.abilities.map((entry) =>
      withZhText(entry, abilityTexts.get(entry.num), overrides.abilities)),
    items: catalogs.items.map((entry) =>
      withZhText(entry, itemTexts.get(itemIdsByIdentifier.get(normalizeId(entry.id))), overrides.items)),
  };
}

// PokeAPI item identifier ("choice-scarf") → id, keyed by the catalog's normalized id.
export function pokeApiItemIds(csv) {
  const [header = [], ...rows] = parseCsvRows(csv);
  const idColumn = header.indexOf("id");
  const identifierColumn = header.indexOf("identifier");
  const ids = new Map();
  for (const row of rows) {
    const id = Number(row[idColumn]);
    if (Number.isInteger(id) && row[identifierColumn]) ids.set(normalizeId(row[identifierColumn]), id);
  }
  return ids;
}
