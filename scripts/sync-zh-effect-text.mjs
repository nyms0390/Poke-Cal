// Adds the official zh-Hant effect text (PokeAPI flavor text, src/data/zh-effect-text.js) to the
// committed public/moves.json, abilities.json and items.json and rebuilds public/web and
// public/mcp-catalogs, without a full sync (`npm run sync-data` applies the same step and would
// drop the usage overlays until sync-all reruns). Needs raw.githubusercontent.com.
import {
  POKEAPI_FLAVOR_TEXT_URLS,
  attachZhEffectText,
  pokeApiItemIds,
  zhFlavorTextById,
} from "../src/data/zh-effect-text.js";
import { buildMcpCatalogs, buildWebCatalogs } from "./build-web-catalogs.mjs";
import { fetchText, isMainModule, readJson, writeJsonEntries } from "./lib/sync-utils.mjs";

const directory = new URL("../public/", import.meta.url);
const ITEMS_URL = "https://raw.githubusercontent.com/PokeAPI/pokeapi/master/data/v2/csv/items.csv";

export async function syncZhEffectText({ fetcher = fetchText, source = directory } = {}) {
  const [moves, abilities, items, moveCsv, abilityCsv, itemCsv, itemsCsv] = await Promise.all([
    readJson(source, "moves"),
    readJson(source, "abilities"),
    readJson(source, "items"),
    fetcher(POKEAPI_FLAVOR_TEXT_URLS.moves),
    fetcher(POKEAPI_FLAVOR_TEXT_URLS.abilities),
    fetcher(POKEAPI_FLAVOR_TEXT_URLS.items),
    fetcher(ITEMS_URL),
  ]);
  const updated = attachZhEffectText({ moves, abilities, items }, {
    moveTexts: zhFlavorTextById(moveCsv),
    abilityTexts: zhFlavorTextById(abilityCsv),
    itemTexts: zhFlavorTextById(itemCsv),
    itemIdsByIdentifier: pokeApiItemIds(itemsCsv),
  });
  await writeJsonEntries(source, updated);
  return Object.fromEntries(Object.entries(updated).map(([kind, entries]) =>
    [kind, entries.filter((entry) => entry.zhTwDesc).length]));
}

if (isMainModule(import.meta.url)) {
  try {
    const counts = await syncZhEffectText();
    await buildWebCatalogs();
    await buildMcpCatalogs();
    console.log(`zh-TW effect text: ${counts.moves} moves, ${counts.abilities} abilities, ${counts.items} items; rebuilt web/MCP catalogs`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
