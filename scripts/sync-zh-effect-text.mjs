// Refreshes the PokeAPI zh-TW data on the committed public/moves.json, abilities.json and
// items.json without a full sync (`npm run sync-data` applies the same steps and would drop the
// usage overlays until sync-all reruns): the official zh-Hant effect text (src/data/zh-effect-text.js)
// and the ability and item names in `aliases` (matched by identifier, then
// src/locales/zh-tw-name-overrides.js on top). Rebuilds public/web and public/mcp-catalogs.
// Needs raw.githubusercontent.com.
import {
  POKEAPI_FLAVOR_TEXT_URLS,
  attachZhEffectText,
  pokeApiIds,
  zhFlavorTextById,
} from "../src/data/zh-effect-text.js";
import { applyZhTwNameOverrides } from "../src/locales/zh-tw-name-overrides.js";
import { buildMcpCatalogs, buildWebCatalogs } from "./build-web-catalogs.mjs";
import { fetchText, isMainModule, readJson, writeJsonEntries } from "./lib/sync-utils.mjs";
import { attachIdentifierAliases, parseLocalizedNamesByNumber } from "./sync-pokemon-data.mjs";

const directory = new URL("../public/", import.meta.url);
const CSV_BASE = "https://raw.githubusercontent.com/PokeAPI/pokeapi/master/data/v2/csv/";

export async function syncZhEffectText({ fetcher = fetchText, source = directory } = {}) {
  const [
    moves, abilities, items,
    moveCsv, abilityCsv, itemCsv, abilitiesCsv, itemsCsv, abilityNamesCsv, itemNamesCsv,
  ] = await Promise.all([
    readJson(source, "moves"),
    readJson(source, "abilities"),
    readJson(source, "items"),
    fetcher(POKEAPI_FLAVOR_TEXT_URLS.moves),
    fetcher(POKEAPI_FLAVOR_TEXT_URLS.abilities),
    fetcher(POKEAPI_FLAVOR_TEXT_URLS.items),
    fetcher(`${CSV_BASE}abilities.csv`),
    fetcher(`${CSV_BASE}items.csv`),
    fetcher(`${CSV_BASE}ability_names.csv`),
    fetcher(`${CSV_BASE}item_names.csv`),
  ]);
  const abilityIdsByIdentifier = pokeApiIds(abilitiesCsv);
  const itemIdsByIdentifier = pokeApiIds(itemsCsv);
  const renamed = (entries, ids, namesCsv, kind) =>
    attachIdentifierAliases(entries.map(withoutAliases), ids, parseLocalizedNamesByNumber(namesCsv), kind)
      .map((entry, index) => inOriginalKeyOrder(entry, entries[index]));
  const named = applyZhTwNameOverrides({
    moves,
    abilities: renamed(abilities, abilityIdsByIdentifier, abilityNamesCsv, "abilities"),
    items: renamed(items, itemIdsByIdentifier, itemNamesCsv, "items"),
  });
  const updated = attachZhEffectText(named, {
    moveTexts: zhFlavorTextById(moveCsv),
    abilityTexts: zhFlavorTextById(abilityCsv),
    itemTexts: zhFlavorTextById(itemCsv),
    abilityIdsByIdentifier,
    itemIdsByIdentifier,
  });
  await writeJsonEntries(source, updated);
  return Object.fromEntries(Object.entries(updated).map(([kind, entries]) =>
    [kind, entries.filter((entry) => entry.zhTwDesc).length]));
}

function withoutAliases({ aliases: _aliases, ...entry }) {
  return entry;
}

// Keeps the committed key order so the diff shows only changed values.
function inOriginalKeyOrder(entry, original) {
  const keys = [...new Set([...Object.keys(original), ...Object.keys(entry)])];
  return Object.fromEntries(keys.filter((key) => key in entry).map((key) => [key, entry[key]]));
}

if (isMainModule(import.meta.url)) {
  try {
    const counts = await syncZhEffectText();
    await buildWebCatalogs();
    await buildMcpCatalogs();
    console.log(`zh-TW names and effect text: ${counts.moves} moves, ${counts.abilities} abilities, ${counts.items} items with effect text; rebuilt web/MCP catalogs`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
