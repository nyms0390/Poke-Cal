// Pure derivation of the MCP Worker catalogs in public/mcp-catalogs/*.json from the full
// generated catalogs in public/*.json. Unlike the browser catalogs (public/web/), these keep
// every entry, including entries that are not Champions-legal, because the MCP tools look them
// up and report `legal: false`. They only drop fields that nothing the Worker runs reads:
// mcp/src/*.js, src/data/strategy-tools.js, and everything it imports (catalog.js,
// usage-defaults.js, src/engine/*). mcp/test/mcp-catalogs.test.js checks that tool outputs
// match the full catalogs and that the committed files equal this derivation.
import { speedProfilesInUse } from "../../src/data/speed-line.js";
import { USAGE_LIST_KEYS, topUsageList } from "../../src/data/strategy-analysis.js";
import { stripGenerationHistory } from "../../src/data/web-catalogs.js";

export const MCP_CATALOG_NAMES = Object.freeze(["pokemon", "moves", "abilities", "items"]);
export const MCP_CATALOG_DIRECTORY = "mcp-catalogs";

// Catalog metadata no Worker code reads (Showdown numbering, contest/Z/Max data, sprites).
const UNUSED_METADATA_KEYS = ["num", "contestType", "isNonstandard", "zMove", "maxMove", "spritenum", "rating", "zhTwDesc"];
// The Worker reads Champions legality, tier, and aggregate usage (for search ranking and the
// lookup summaries), and get_sets/speed_tiers read per-Pokémon usage and NCP sets; source
// labels/URLs and spread and NCP metadata are browser-only (slimDescribedEntry keeps the
// Champions text the lookup tools show).
const CHAMPIONS_KEYS = ["legal", "tier", "usageCount", "usagePercent"];
// Per-Pokémon usage lists keep the entries get_sets returns (topUsageList); defaults only read
// the top one. Smogon spreads and Speed groups stay whole because speed_tiers matches them by nature, and Speed
// profiles keep only those speed_tiers can show (speedProfilesInUse).
const CAPPED_USAGE_KEYS = USAGE_LIST_KEYS.filter((key) => key !== "spreads");
const USAGE_ENTRY_KEYS = ["id", "name", "usagePercent"];

export function deriveMcpCatalogs({ pokemon, moves, abilities, items }) {
  return {
    pokemon: pokemon.map(slimPokemon),
    moves: moves.map(slimDescribedEntry),
    abilities: abilities.map(slimDescribedEntry),
    items: items.map(slimDescribedEntry),
  };
}

export function serializeMcpCatalog(value) {
  return `${JSON.stringify(value)}\n`;
}

// Learnsets (`moves`) are kept only for Champions-legal Pokémon: search_pokemon's learnsMove
// filter and search_moves' learnedBy filter read them and only ever match legal Pokémon.
// Keeping every learnset would roughly double the cold-start catalog size.
function slimPokemon(entry) {
  const { moves: learnset, champions, ...rest } = entry;
  const result = withoutKeys(rest, UNUSED_METADATA_KEYS);
  if (champions?.legal === true && learnset?.length) result.moves = learnset;
  if (champions !== undefined) result.champions = slimChampions(champions, { usage: true });
  return result;
}

// lookup_move, lookup_ability and lookup_item return `entryShortText` (catalog.js): the
// Champions short text, then the base short text, then the Champions long text, then the base
// long text. Only the field it picks, plus the base `shortDesc`, is kept, with the aliases
// (zh-TW names) the lookups search and return.
function slimDescribedEntry(entry) {
  const { champions, ...rest } = stripGenerationHistory(entry);
  const hasShortText = Boolean(rest.shortDesc || champions?.shortDesc);
  const dropped = hasShortText || champions?.desc
    ? [...UNUSED_METADATA_KEYS, "desc"]
    : UNUSED_METADATA_KEYS;
  const result = withoutKeys(rest, dropped);
  if (champions !== undefined) {
    result.champions = slimChampions(champions);
    if (champions?.shortDesc) result.champions.shortDesc = champions.shortDesc;
    else if (champions?.desc && !hasShortText) result.champions.desc = champions.desc;
  }
  return result;
}

function slimChampions(champions, { usage = false } = {}) {
  if (!champions || typeof champions !== "object") return champions;
  const result = Object.fromEntries(
    CHAMPIONS_KEYS.filter((key) => key in champions).map((key) => [key, champions[key]]),
  );
  if (usage && champions.usage) result.usage = slimUsage(champions);
  if (usage && champions.ncp?.sets?.length) result.ncp = { sets: champions.ncp.sets };
  return result;
}

function slimUsage(champions) {
  const usage = champions.usage;
  const result = {};
  for (const key of CAPPED_USAGE_KEYS) {
    if (!usage[key]?.length) continue;
    result[key] = topUsageList(usage[key]).map((entry) => Object.fromEntries(
      USAGE_ENTRY_KEYS.filter((field) => field in entry).map((field) => [field, entry[field]]),
    ));
  }
  if (usage.spreads?.length) result.spreads = usage.spreads.map(({ name, usagePercent }) => ({ name, usagePercent }));
  // speed_tiers estimates each Speed profile's SP from the Speed groups (speedGroupForNature).
  if (usage.spreadGroups?.spe?.length) result.spreadGroups = { spe: usage.spreadGroups.spe };
  const profiles = speedProfilesInUse({ champions });
  if (profiles.length) result.speedProfiles = profiles;
  return result;
}

function withoutKeys(entry, keys) {
  return Object.fromEntries(Object.entries(entry).filter(([key]) => !keys.includes(key)));
}
