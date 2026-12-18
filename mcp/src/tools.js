import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

import {
  calculateDamageMatchup,
  compareSpeed,
  resolveMove,
  resolvePokemon,
  survivalEndureSource,
} from "../../src/data/strategy-tools.js";
import {
  DEFAULT_SPEED_OPPONENT_COUNT,
  SPEED_OPPONENT_COUNTS,
  SP_BUDGET,
  breakPointAnalysis,
  bulkPointAnalysis,
  pokemonSets,
  speedTierTable,
} from "../../src/data/strategy-analysis.js";

import { entryShortText } from "../../src/data/catalog.js";
import { ABILITY_TAG_DESCRIPTIONS, ITEM_TAG_DESCRIPTIONS, MOVE_TAG_DESCRIPTIONS, abilityTags, itemTags, moveTags } from "../../src/data/effect-tags.js";
import { TYPE_EFFECTIVENESS, defensiveMatchups } from "../../src/engine/type-chart.js";
import { normalizeId } from "../../src/identifiers.js";
import { survivalChance } from "../../src/engine/damage.js";

// Free-text inputs are bounded so a caller cannot make the Worker parse, search, or echo
// arbitrarily large strings. Error messages quote at most ECHO_LIMIT characters of input.
export const TEXT_MAX = 100;
// A Showdown set paste: six lines plus four moves comfortably fit.
export const PASTE_MAX = 1000;
const ECHO_LIMIT = 40;

// Canonical values are exactly what the engine compares against (see src/ui/field-controls.js
// and src/engine/*): weather/terrain go through normalizeId(), statuses are compared verbatim.
// Alias keys are lowercase with spaces, hyphens, and underscores removed; every canonical
// value is also its own alias so parsing an already-normalized input is idempotent.
const WEATHER_ALIASES = {
  RainDance: ["rain", "raindance"],
  SunnyDay: ["sun", "sunny", "sunnyday", "harshsunlight"],
  Sandstorm: ["sand", "sandstorm"],
  Snowscape: ["snow", "snowscape", "hail"],
};
const TERRAIN_ALIASES = {
  "Electric Terrain": ["electric", "electricterrain"],
  "Grassy Terrain": ["grassy", "grass", "grassyterrain"],
  "Misty Terrain": ["misty", "mistyterrain"],
  "Psychic Terrain": ["psychic", "psychicterrain"],
};
const STATUS_ALIASES = {
  paralysis: ["par", "paralysis", "paralyzed", "paralysed"],
  burn: ["brn", "burn", "burned", "burnt"],
  poison: ["psn", "poison", "poisoned"],
  toxic: ["tox", "toxic", "badlypoisoned"],
  sleep: ["slp", "sleep", "asleep"],
  freeze: ["frz", "freeze", "frozen"],
};
export const POKEMON_TYPES = Object.keys(TYPE_EFFECTIVENESS);
const TYPE_ALIASES = Object.fromEntries(POKEMON_TYPES.map((type) => [type, [type.toLowerCase()]]));

export function truncateForMessage(value, max = ECHO_LIMIT) {
  const text = String(value ?? "");
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

function aliasKey(value) {
  return String(value).toLowerCase().replace(/[\s_-]+/g, "");
}

// A bounded string normalised through an alias map and then checked with z.enum. Unknown
// values fail validation with the accepted canonical values instead of being ignored.
function aliasedEnum(label, aliases, { allowNone = false } = {}) {
  const canonical = Object.keys(aliases);
  const lookup = new Map();
  for (const [value, keys] of Object.entries(aliases)) {
    for (const key of [value, ...keys]) lookup.set(aliasKey(key), value);
  }
  const accepted = allowNone ? [...canonical, "none"] : canonical;
  const description = `${label}: one of ${accepted.join(", ")} (case-insensitive; common aliases accepted).`;
  return z
    .string()
    .max(40)
    .transform((value, ctx) => {
      const key = aliasKey(value);
      if (allowNone && (key === "" || key === "none")) return undefined;
      const match = lookup.get(key);
      if (match) return match;
      ctx.addIssue({ code: "custom", message: `Unknown ${label} "${truncateForMessage(value)}". Use one of: ${accepted.join(", ")}.` });
      return z.NEVER;
    })
    .pipe(z.enum(canonical).optional())
    .optional()
    .describe(description);
}

const text = () => z.string().trim().max(TEXT_MAX);
const name = (label) => text().min(1).describe(`${label} name or ID (max ${TEXT_MAX} characters).`);
const optionalText = (label) => text().optional().describe(`${label} (max ${TEXT_MAX} characters).`);
const optionalName = (label) => text().min(1).optional().describe(`${label} name or ID (max ${TEXT_MAX} characters); required unless the matching set paste is given.`);
const setPaste = (label) => z.string().trim().max(PASTE_MAX).optional().describe(
  `${label} as a Showdown set paste (max ${PASTE_MAX} characters): "Name @ Item", "Ability:", "Tera Type:", "SPs:" (or EVs, mapped to SP), and "<Nature> Nature" lines; moves are ignored. Explicit name, spread, ability, item and Tera type fields override it; anything it leaves out falls back to Champions usage defaults, except that a paste without an item holds none.`,
);
const weather = aliasedEnum("weather", WEATHER_ALIASES, { allowNone: true });
const terrain = aliasedEnum("terrain", TERRAIN_ALIASES, { allowNone: true });
const status = aliasedEnum("status", STATUS_ALIASES, { allowNone: true });
const pokemonType = (label) => aliasedEnum(label, TYPE_ALIASES);
const stage = () => z.number().int().min(-6).max(6).optional();

const LOOKUP_LIMIT_MAX = 10;
const LOOKUP_LIMIT_DEFAULT = 5;
const limit = z.number().int().min(1).max(LOOKUP_LIMIT_MAX).default(LOOKUP_LIMIT_DEFAULT).describe(`Results, 1–${LOOKUP_LIMIT_MAX} (default ${LOOKUP_LIMIT_DEFAULT}).`);
const query = z.string().trim().min(1).max(TEXT_MAX);
const lookupSchema = z.object({ query, limit });

// Filtered searches return one page of matches plus the total, so a client can enumerate the
// Champions roster without a full-table dump.
export const SEARCH_LIMIT_MAX = 50;
const SEARCH_LIMIT_DEFAULT = 20;
const searchLimit = z.number().int().min(1).max(SEARCH_LIMIT_MAX).default(SEARCH_LIMIT_DEFAULT).describe(`Results per page, 1–${SEARCH_LIMIT_MAX} (default ${SEARCH_LIMIT_DEFAULT}).`);
const searchOffset = z.number().int().min(0).max(5000).default(0).describe("Matches to skip, for the next page (default 0).");
const legalOnly = z.boolean().default(true).describe("Only Champions-legal entries (default true).");
const searchQuery = query.optional().describe(`Name, ID or zh-TW name substring (max ${TEXT_MAX} characters).`);
const STAT_KEYS = ["hp", "atk", "def", "spa", "spd", "spe"];
const baseStatBounds = (label) => z.object({
  ...Object.fromEntries(STAT_KEYS.map((key) => [key, z.number().int().min(1).max(255).optional()])),
  total: z.number().int().min(1).max(1000).optional(),
}).optional().describe(`${label} base stats (hp, atk, def, spa, spd, spe, total), inclusive.`);
const CATEGORY_ALIASES = { Physical: ["physical", "phys"], Special: ["special", "spec"], Status: ["status", "other"] };
const SPREAD_TARGETS = new Set(["allAdjacentFoes", "allAdjacent"]);
const tagFilter = (descriptions) => z.enum(Object.keys(descriptions)).optional().describe(
  `Only entries with this tag: ${Object.entries(descriptions).map(([tag, meaning]) => `${tag} (${meaning})`).join("; ")}.`,
);
const LIST_LIMIT_MAX = 200;
const LIST_LIMIT_DEFAULT = 50;
const listLimit = z.number().int().min(1).max(LIST_LIMIT_MAX).default(LIST_LIMIT_DEFAULT).describe(`Results per page, 1–${LIST_LIMIT_MAX} (default ${LIST_LIMIT_DEFAULT}).`);
const LEARNS_MOVE_MAX = 4;
const searchPokemonSchema = z.object({
  query: searchQuery,
  types: z.array(pokemonType("types")).min(1).max(2).optional().describe("Pokémon that have every listed type."),
  ability: optionalText("Pokémon that can have this ability: name, ID or zh-TW name"),
  learnsMove: z.array(text().min(1)).min(1).max(LEARNS_MOVE_MAX).optional().describe(`Pokémon that learn every listed move (names, IDs or zh-TW names; max ${LEARNS_MOVE_MAX}). Only Champions-legal Pokémon carry learnsets, so the matches are all legal.`),
  minBaseStats: baseStatBounds("Minimum"),
  maxBaseStats: baseStatBounds("Maximum"),
  legalOnly,
  sortBy: z.enum(["usage", "name", ...STAT_KEYS, "total"]).default("usage").describe("usage (default: legal and most used first), name, or a base stat / total (highest first)."),
  limit: searchLimit, offset: searchOffset,
});
const searchMovesSchema = z.object({
  query: z.string().trim().min(1).max(TEXT_MAX).optional().describe(`Name, ID, zh-TW name or effect text substring (max ${TEXT_MAX} characters).`),
  type: pokemonType("type"),
  category: aliasedEnum("category", CATEGORY_ALIASES),
  minPower: z.number().int().min(1).max(300).optional(),
  minPriority: z.number().int().min(-7).max(5).optional().describe("Lowest move priority, e.g. 1 for priority moves."),
  maxPriority: z.number().int().min(-7).max(5).optional(),
  spread: z.boolean().optional().describe("true: only moves that hit both foes or all adjacent Pokémon; false: only moves that do not."),
  learnedBy: optionalText("Only moves this Champions-legal Pokémon learns: name, ID or zh-TW name"),
  tag: tagFilter(MOVE_TAG_DESCRIPTIONS),
  legalOnly,
  sortBy: z.enum(["usage", "name", "power", "priority"]).default("usage").describe("usage (default: legal and most used first), name, power or priority (highest first)."),
  limit: searchLimit, offset: searchOffset,
});
const listItemsSchema = z.object({ tag: tagFilter(ITEM_TAG_DESCRIPTIONS), legalOnly, limit: listLimit, offset: searchOffset });
const listAbilitiesSchema = z.object({ tag: tagFilter(ABILITY_TAG_DESCRIPTIONS), legalOnly, limit: listLimit, offset: searchOffset });
const typeMatchupSchema = z.object({
  attackingType: pokemonType("attackingType"),
  defendingTypes: z.array(pokemonType("defendingTypes")).min(1).max(2).optional().describe("Defending type or dual-type pair."),
  pokemon: optionalText("Defending Pokémon name, ID or zh-TW name (uses its types)"),
  allDualTypes: z.boolean().default(false).describe("With attackingType: againstDualType lists every dual-type pair, not only the pairs Champions-legal Pokémon have (default false)."),
});
const speedSchema = z.object({
  left: optionalName("Left Pokémon"), right: optionalName("Right Pokémon"),
  leftSet: setPaste("Left set"), rightSet: setPaste("Right set"),
  leftSpread: optionalText("Left spread"), rightSpread: optionalText("Right spread"),
  leftAbility: optionalText("Left ability"), rightAbility: optionalText("Right ability"),
  leftItem: optionalText("Left item"), rightItem: optionalText("Right item"),
  leftStatus: status, rightStatus: status,
  leftTailwind: z.boolean().optional(), rightTailwind: z.boolean().optional(),
  leftSpeedStage: stage(), rightSpeedStage: stage(),
  weather, terrain, trickRoom: z.boolean().optional(),
});
const damageSchema = z.object({
  attacker: optionalName("Attacking Pokémon"), defender: optionalName("Defending Pokémon"), move: name("Move"),
  attackerSet: setPaste("Attacker set"), defenderSet: setPaste("Defender set"),
  attackerSpread: optionalText("Attacker spread"), defenderSpread: optionalText("Defender spread"),
  attackerAbility: optionalText("Attacker ability"), defenderAbility: optionalText("Defender ability"),
  attackerItem: optionalText("Attacker item"), defenderItem: optionalText("Defender item"),
  attackerTeraType: pokemonType("attackerTeraType"), defenderTeraType: pokemonType("defenderTeraType"), targetType: pokemonType("targetType"),
  attackerHpFraction: z.number().gt(0).lte(1).optional(), defenderHpFraction: z.number().gt(0).lte(1).optional(),
  attackerStatus: status, defenderStatus: status,
  attackerAtkStage: stage(), attackerSpaStage: stage(),
  defenderDefStage: stage(), defenderSpdStage: stage(),
  attackerFlashFire: z.boolean().optional().describe("The attacker's Flash Fire is activated: its Fire moves use 1.5x Attack or Sp. Atk."),
  attackerCharged: z.boolean().optional().describe("The attacker is charged (Charge, Electromorphosis, Wind Power): its Electric move has 2x power."),
  defenderGlaiveRush: z.boolean().optional().describe("The defender used Glaive Rush last turn and takes 2x damage."),
  format: z.enum(["singles", "doubles"]).optional(), weather, terrain,
  gravity: z.boolean().optional(), helpingHand: z.boolean().optional(), powerSpot: z.boolean().optional(), battery: z.boolean().optional(),
  steelySpirit: z.boolean().optional(), attackerFlowerGift: z.boolean().optional(), defenderFlowerGift: z.boolean().optional(),
  attackerTailwind: z.boolean().optional(), defenderTailwind: z.boolean().optional(), reflect: z.boolean().optional(),
  lightScreen: z.boolean().optional(), auroraVeil: z.boolean().optional(), friendGuard: z.boolean().optional(), critical: z.boolean().optional(),
  moveOptions: z.object({
    singleTarget: z.boolean().optional(), hitCount: z.number().int().min(1).max(10).optional(),
    metronomeUses: z.number().int().min(1).max(6).optional().describe("With a Metronome held: this use of the move in a row (1 = first)."),
  }).optional(),
});

const fieldFlags = {
  weather, terrain,
  gravity: z.boolean().optional(), helpingHand: z.boolean().optional(), powerSpot: z.boolean().optional(), battery: z.boolean().optional(),
  steelySpirit: z.boolean().optional(), reflect: z.boolean().optional(), lightScreen: z.boolean().optional(),
  auroraVeil: z.boolean().optional(), friendGuard: z.boolean().optional(),
};
const setsSchema = z.object({ pokemon: name("Pokémon") });
const speedTiersSchema = z.object({
  pokemon: optionalName("Your Pokémon"), set: setPaste("Your set"), spread: optionalText("Your spread, e.g. Jolly:2/32/0/0/0/32"),
  ability: optionalText("Your ability"), item: optionalText("Your item (Choice Scarf and Iron Ball change Speed)"),
  speedStage: stage(), tailwind: z.boolean().optional(), paralysis: z.boolean().optional(),
  abilityActive: z.boolean().optional().describe("Your Speed ability (Swift Swim, Chlorophyll, Sand Rush, Slush Rush, Surge Surfer, Unburden) is active."),
  opponentSpeedStage: stage(), opponentTailwind: z.boolean().optional(), opponentParalysis: z.boolean().optional(),
  includeActiveOpponentAbilities: z.boolean().optional().describe("Also list opponents' active Speed ability variants."),
  includeAllSets: z.boolean().optional().describe("List every Speed set of each opponent (presets, NCP sets, Limitless profiles), not just the likely and fastest one."),
  trickRoom: z.boolean().optional(),
  count: z.number().int().min(SPEED_OPPONENT_COUNTS[0]).max(SPEED_OPPONENT_COUNTS.at(-1)).multipleOf(SPEED_OPPONENT_COUNTS[0]).default(DEFAULT_SPEED_OPPONENT_COUNT)
    .describe(`How many of the most used Pokémon to compare against: ${SPEED_OPPONENT_COUNTS.join(", ")} (default ${DEFAULT_SPEED_OPPONENT_COUNT}).`),
});
const bulkPointsSchema = z.object({
  pokemon: optionalName("Your (defending) Pokémon"), set: setPaste("Your set"), spread: optionalText("Your spread"),
  ability: optionalText("Your ability"), item: optionalText("Your item"), teraType: pokemonType("teraType"),
  attacker: optionalName("Attacking Pokémon"), attackerSet: setPaste("Attacker set"), attackerSpread: optionalText("Attacker spread"),
  attackerAbility: optionalText("Attacker ability"), attackerItem: optionalText("Attacker item"),
  attackerTeraType: pokemonType("attackerTeraType"), attackerStatus: status,
  move: name("Attacker's move"),
  budget: z.number().int().min(0).max(SP_BUDGET).optional().describe(`SP available for HP + Def + SpD together; defaults to ${SP_BUDGET} minus your Atk, SpA and Spe SP.`),
  ...fieldFlags,
});
const breakPointsSchema = z.object({
  pokemon: optionalName("Your (attacking) Pokémon"), set: setPaste("Your set"), spread: optionalText("Your spread"),
  ability: optionalText("Your ability"), item: optionalText("Your item"), teraType: pokemonType("teraType"), status,
  target: optionalName("Target Pokémon"), targetSet: setPaste("Target set"), targetSpread: optionalText("Target spread"),
  targetAbility: optionalText("Target ability"), targetItem: optionalText("Target item"), targetTeraType: pokemonType("targetTeraType"),
  move: name("Your move"), critical: z.boolean().optional(),
  moveOptions: z.object({ singleTarget: z.boolean().optional(), hitCount: z.number().int().min(1).max(10).optional() }).optional(),
  ...fieldFlags,
});

export function createToolServer(context) {
  const server = new McpServer({
    name: "PokéCal Champions Strategy",
    version: "0.3.0",
    instructions: "Every calculation is for Pokémon Champions doubles. Results are deterministic: the same input gives the same output.",
  });
  const tools = registerTools(server, context);
  server.__pokecalTools = tools;
  return server;
}

export function registerTools(server, context) {
  const tools = {
    lookup_pokemon: {
      schema: lookupSchema,
      handler: ({ query: value, limit: count = LOOKUP_LIMIT_DEFAULT }) => lookupPokemon(context, value, count),
      description: "Find Pokémon by name, ID or zh-TW name: types, base stats, abilities, Champions legality and usage.",
    },
    lookup_move: {
      schema: lookupSchema,
      handler: ({ query: value, limit: count = LOOKUP_LIMIT_DEFAULT }) => lookupMoves(context, value, count),
      description: "Find moves by name, ID, zh-TW name or effect text: type, category, power, accuracy, priority, targets, effect text, effect tags and Champions legality.",
    },
    lookup_ability: {
      schema: lookupSchema,
      handler: ({ query: value, limit: count = LOOKUP_LIMIT_DEFAULT }) => lookupNamed(context.abilities, value, count, "ability", summarizeAbility),
      description: "Find abilities by name, ID, zh-TW name or effect text: effect text, effect tags and Champions legality.",
    },
    lookup_item: {
      schema: lookupSchema,
      handler: ({ query: value, limit: count = LOOKUP_LIMIT_DEFAULT }) => lookupNamed(context.items, value, count, "item", summarizeItem),
      description: "Find held items by name, ID, zh-TW name or effect text: effect text, effect tags, the Mega form a Mega Stone makes, and Champions legality.",
    },
    search_pokemon: {
      schema: searchPokemonSchema,
      handler: (input) => searchPokemon(context, input),
      description: "Filter Pokémon (Champions-legal only by default) by name, type, ability, moves learned and base-stat bounds, sorted by usage, name or a base stat. Returns one page of compact entries and the total match count; with no filters it pages through the whole roster.",
    },
    search_moves: {
      schema: searchMovesSchema,
      handler: (input) => searchMoves(context, input),
      description: "Filter moves (Champions-legal only by default) by name or effect text, type, category, power, priority, spread targeting, effect tag or a Pokémon's learnset, sorted by usage, name, power or priority. Returns one page of compact entries with their tags, and the total match count.",
    },
    list_items: {
      schema: listItemsSchema,
      handler: (input) => listTagged(context.items, input, itemTags, summarizeItem),
      description: "List held items, optionally by effect tag, Champions-legal only by default, most used first, with effect text and tags. Tags are PokéCal's own categories, not the game's.",
    },
    list_abilities: {
      schema: listAbilitiesSchema,
      handler: (input) => listTagged(context.abilities, input, abilityTags, summarizeAbility),
      description: "List abilities, optionally by effect tag, Champions-legal only by default, most used first, with effect text and tags. Tags are PokéCal's own categories, not the game's.",
    },
    type_matchup: {
      schema: typeMatchupSchema,
      handler: (input) => typeMatchup(context, input),
      description: `Type chart, as attacking types grouped by multiplier (${MULTIPLIER_BUCKETS.map(([multiplier]) => `${multiplier}x`).join(", ")}). Takes exactly one of: attackingType, for its multiplier against each single type and each dual-type pair; defendingTypes, for each attacking type's multiplier against that type or pair; or a defending pokemon, for the same against its types. Types only: move exceptions such as Freeze-Dry, abilities, items and Tera are not applied here; calculate_damage applies them.`,
    },
    compare_speed: { schema: speedSchema, handler: (input) => speedResult(context, input), description: "Final Speed of two Pokémon and which acts first, with Tailwind, Trick Room, weather, terrain, stages, status, items and abilities applied. Results include legal:false and warnings when a Pokémon is not Champions-legal." },
    calculate_damage: { schema: damageSchema, handler: (input) => serializeDamage(assertDamage(calculateDamageMatchup(context, input))), description: "Damage of one move from an attacker to a defender: damage and percent ranges, the roll distribution, type effectiveness, KO chance and the assumptions made. Results include legal:false and warnings when a Pokémon or move is not Champions-legal." },
    check_survival: { schema: damageSchema, handler: (input) => survivalResult(assertDamage(calculateDamageMatchup(context, input))), description: "Whether the defender survives one move: the same damage result as calculate_damage, a yes/no, the remaining HP range and a one-line summary. Focus Sash and Sturdy are applied. Results include legal:false and warnings when a Pokémon or move is not Champions-legal." },
    get_sets: {
      schema: setsSchema,
      handler: (input) => pokemonSets(context, input.pokemon),
      description: "What a Pokémon runs in Champions doubles: its most used abilities, items, moves, natures and teammates on Limitless, its Smogon ladder SP spreads, and NCP curated sets, each set with a Showdown paste that the other tools' set inputs accept.",
    },
    speed_tiers: {
      schema: speedTiersSchema,
      handler: (input) => withLegality(context, speedTierTable(context, input)),
      description: "Final Speed of your set against the most used Champions Pokémon and their common Speed sets, with who moves first (Trick Room applied when set) and the SP your set needs to outspeed each faster tier.",
    },
    bulk_points: {
      schema: bulkPointsSchema,
      handler: (input) => withLegality(context, bulkPointAnalysis(context, input), input.move),
      description: `Bulk points: the fewest HP + Def or SpD SP that let your Pokémon take one more hit of an attacker's move, counted from your current spread and from zero bulk SP, within the ${SP_BUDGET} SP budget. Each point may also carry an HP-first split of the same tier: the fewest attacked-defence SP, then the fewest HP, so the HP also covers the other category.`,
    },
    break_points: {
      schema: breakPointsSchema,
      handler: (input) => withLegality(context, breakPointAnalysis(context, input), input.move),
      description: "Break points: the Atk or SpA SP at which your move reaches a better KO tier against one target, such as a guaranteed 2HKO, including points that need a +Atk or +SpA nature.",
    },
  };
  for (const [name, tool] of Object.entries(tools)) {
    server.registerTool(name, { description: tool.description, inputSchema: tool.schema.shape }, async (input) => {
      try {
        const data = tool.handler(parseInput(tool.schema, input));
        return { content: [{ type: "text", text: JSON.stringify(data) }], structuredContent: data };
      } catch (error) {
        throw new Error(truncateForMessage(error instanceof Error ? error.message : "Tool request failed.", 600));
      }
    });
  }
  return tools;
}

export async function callTool(server, name, input) {
  const tool = server.__pokecalTools?.[name];
  if (!tool) throw new Error(`Unknown tool: ${name}`);
  return tool.handler(parseInput(tool.schema, input));
}

// Validate tool arguments and turn Zod issues into one readable message. Zod issues do not
// include the raw input, and custom alias messages quote a truncated value only.
export function parseInput(schema, input) {
  const parsed = schema.safeParse(input ?? {});
  if (parsed.success) return parsed.data;
  throw new Error(`Invalid arguments: ${parsed.error.issues.map(formatIssue).join("; ")}`);
}

function formatIssue(issue) {
  const path = issue.path?.length ? issue.path.join(".") : "input";
  return `${path}: ${truncateForMessage(issue.message, 200)}`;
}

function speedResult(context, input) {
  const result = compareSpeed(context, input);
  return { ...result, ...legality([resolvePokemon(context, result.left.id), resolvePokemon(context, result.right.id)], []) };
}

// Legality for the analysis tools: every Pokémon the result names (pokemon, attacker, target)
// plus the move.
function withLegality(context, result, move = null) {
  const pokemon = ["pokemon", "user", "attacker", "target"]
    .filter((key) => result[key]?.id)
    .map((key) => resolvePokemon(context, result[key].id));
  return { ...legality(pokemon, move ? [resolveMove(context, move)] : []), ...result };
}

// Champions legality comes from the Showdown Champions mod overlay (champions.legal). An
// entry without champions.legal === true is reported as not legal; the calculation still
// runs so callers can explore hypotheticals, but the result is flagged instead of silently
// presented as a legal Champions matchup.
function legality(pokemon, moves) {
  const warnings = [];
  for (const entry of new Set(pokemon)) {
    if (entry?.champions?.legal !== true) warnings.push(`${entry.name} is not legal in Pokémon Champions; result is a hypothetical calculation.`);
  }
  for (const entry of moves) {
    if (entry?.champions?.legal !== true) warnings.push(`${entry.name} is not legal in Pokémon Champions; result is a hypothetical calculation.`);
  }
  return { legal: warnings.length === 0, warnings };
}

function lookupPokemon(context, value, count) {
  const matches = rankMatches(context.pokemon, normalize(value));
  if (!matches.length) throw new Error(`Unknown Pokémon query: ${truncateForMessage(value)}`);
  return matches.slice(0, count).map((entry) => ({
    id: entry.id, name: entry.name, zhTw: zhTwName(entry), baseSpecies: entry.baseSpecies ?? null, types: entry.types ?? [], baseStats: entry.baseStats ?? {}, abilities: entry.abilities ?? [],
    champions: { legal: entry.champions?.legal ?? false, tier: entry.champions?.tier ?? null, usageCount: entry.champions?.usageCount ?? null, usagePercent: entry.champions?.usagePercent ?? null },
  }));
}

function lookupMoves(context, value, count) {
  const matches = rankMatches(context.moves, normalize(value), { includeDescription: true });
  if (!matches.length) throw new Error(`Unknown move query: ${truncateForMessage(value)}`);
  return matches.slice(0, count).map((entry) => ({
    id: entry.id, name: entry.name, zhTw: zhTwName(entry), type: entry.type, category: entry.category, basePower: entry.basePower ?? null, accuracy: entry.accuracy ?? null, priority: entry.priority ?? 0, target: entry.target ?? null, tags: moveTags(entry), shortDesc: entryShortText(entry), champions: { legal: entry.champions?.legal ?? false, tier: entry.champions?.tier ?? null },
  }));
}

function lookupNamed(entries, value, count, label, summarize) {
  const matches = rankMatches(entries, normalize(value), { includeDescription: true });
  if (!matches.length) throw new Error(`Unknown ${label} query: ${truncateForMessage(value)}`);
  return matches.slice(0, count).map(summarize);
}

function summarizeAbility(entry) {
  return { id: entry.id, name: entry.name, zhTw: zhTwName(entry), tags: abilityTags(entry), shortDesc: entryShortText(entry), champions: championsSummary(entry) };
}

function summarizeItem(entry) {
  const megaForm = entry.megaStone ? Object.values(entry.megaStone)[0] ?? null : null;
  return { id: entry.id, name: entry.name, zhTw: zhTwName(entry), tags: itemTags(entry), ...(megaForm ? { megaForm } : {}), shortDesc: entryShortText(entry), champions: championsSummary(entry) };
}

function championsSummary(entry) {
  return { legal: entry.champions?.legal ?? false, usagePercent: entry.champions?.usagePercent ?? null };
}

// The zh-TW display name the app shows (overrides are baked into aliases[0]; see src/i18n.js).
function zhTwName(entry) {
  return entry.aliases?.[0] ?? null;
}

// Resolve a name, ID or zh-TW name to exactly one catalog entry.
function resolveNamed(entries, value, label) {
  const id = normalizeId(value);
  const needle = normalize(value);
  const entry = (id ? entries.find((candidate) => normalizeId(candidate.id) === id || normalizeId(candidate.name) === id) : undefined)
    ?? (needle ? entries.find((candidate) => (candidate.aliases ?? []).some((alias) => normalize(alias) === needle)) : undefined);
  if (!entry) throw new Error(`Unknown ${label}: ${truncateForMessage(value)}`);
  return entry;
}

function page(matches, { limit: count, offset }, summarize) {
  return { total: matches.length, offset, results: matches.slice(offset, offset + count).map(summarize) };
}

function isLegal(entry) {
  return entry.champions?.legal === true;
}

function nameMatches(entry, needle, includeDescription = false) {
  return relevanceRank(entry, needle, includeDescription) !== null;
}

function statTotal(entry) {
  return STAT_KEYS.reduce((sum, key) => sum + (entry.baseStats?.[key] ?? 0), 0);
}

function baseStatValue(entry, key) {
  return key === "total" ? statTotal(entry) : entry.baseStats?.[key] ?? 0;
}

function withinStatBounds(entry, min = {}, max = {}) {
  for (const key of [...STAT_KEYS, "total"]) {
    const value = baseStatValue(entry, key);
    if (min[key] !== undefined && value < min[key]) return false;
    if (max[key] !== undefined && value > max[key]) return false;
  }
  return true;
}

function byUsageThenName(left, right) {
  return championPriority(right) - championPriority(left) || left.name.localeCompare(right.name);
}

function searchPokemon(context, input) {
  const needle = input.query ? normalize(input.query) : null;
  const types = input.types?.filter(Boolean) ?? [];
  const abilityId = input.ability ? normalizeId(resolveNamed(context.abilities, input.ability, "ability").name) : null;
  const moveIds = (input.learnsMove ?? []).map((move) => resolveNamed(context.moves, move, "move").id);
  const matches = context.pokemon.filter((entry) => {
    if ((input.legalOnly || moveIds.length) && !isLegal(entry)) return false;
    if (needle && !nameMatches(entry, needle)) return false;
    if (types.some((type) => !(entry.types ?? []).includes(type))) return false;
    if (abilityId && !(entry.abilities ?? []).some((ability) => normalizeId(ability) === abilityId)) return false;
    if (moveIds.length) {
      const learnset = new Set(entry.moves ?? []);
      if (moveIds.some((id) => !learnset.has(id))) return false;
    }
    return withinStatBounds(entry, input.minBaseStats, input.maxBaseStats);
  });
  const { sortBy } = input;
  matches.sort(sortBy === "usage" ? byUsageThenName
    : sortBy === "name" ? (left, right) => left.name.localeCompare(right.name)
      : (left, right) => baseStatValue(right, sortBy) - baseStatValue(left, sortBy) || byUsageThenName(left, right));
  return page(matches, input, (entry) => ({
    id: entry.id, name: entry.name, zhTw: zhTwName(entry), types: entry.types ?? [], baseStats: { ...entry.baseStats, total: statTotal(entry) }, abilities: entry.abilities ?? [], champions: championsSummary(entry),
  }));
}

function searchMoves(context, input) {
  const needle = input.query ? normalize(input.query) : null;
  let learnset = null;
  if (input.learnedBy) {
    const pokemon = resolveNamed(context.pokemon, input.learnedBy, "Pokémon");
    if (!isLegal(pokemon)) throw new Error(`${pokemon.name} is not legal in Pokémon Champions, so it has no Champions learnset.`);
    learnset = new Set(pokemon.moves ?? []);
  }
  const matches = context.moves.filter((entry) => {
    if (input.legalOnly && !isLegal(entry)) return false;
    if (learnset && !learnset.has(entry.id)) return false;
    if (needle && !nameMatches(entry, needle, true)) return false;
    if (input.type && entry.type !== input.type) return false;
    if (input.category && entry.category !== input.category) return false;
    if (input.minPower !== undefined && !((entry.basePower ?? 0) >= input.minPower)) return false;
    const priority = entry.priority ?? 0;
    if (input.minPriority !== undefined && priority < input.minPriority) return false;
    if (input.maxPriority !== undefined && priority > input.maxPriority) return false;
    if (input.spread !== undefined && SPREAD_TARGETS.has(entry.target) !== input.spread) return false;
    if (input.tag && !moveTags(entry).includes(input.tag)) return false;
    return true;
  });
  const { sortBy } = input;
  matches.sort(sortBy === "usage" ? byUsageThenName
    : sortBy === "name" ? (left, right) => left.name.localeCompare(right.name)
      : sortBy === "power" ? (left, right) => (right.basePower ?? 0) - (left.basePower ?? 0) || byUsageThenName(left, right)
        : (left, right) => (right.priority ?? 0) - (left.priority ?? 0) || byUsageThenName(left, right));
  return page(matches, input, (entry) => ({
    id: entry.id, name: entry.name, zhTw: zhTwName(entry), type: entry.type, category: entry.category, basePower: entry.basePower ?? null, accuracy: entry.accuracy ?? null, priority: entry.priority ?? 0, target: entry.target ?? null, tags: moveTags(entry), champions: championsSummary(entry),
  }));
}

function listTagged(entries, input, tagsOf, summarize) {
  const matches = entries
    .filter((entry) => (!input.legalOnly || isLegal(entry)) && (!input.tag || tagsOf(entry).includes(input.tag)))
    .sort(byUsageThenName);
  return page(matches, input, summarize);
}

const MULTIPLIER_BUCKETS = [[4, "x4"], [2, "x2"], [1, "x1"], [0.5, "x05"], [0.25, "x025"], [0, "x0"]];

// Pairs are written "Type1/Type2" in type-chart order so the same pair always reads the same way.
function dualTypeKey(types) {
  return [...types].sort((a, b) => POKEMON_TYPES.indexOf(a) - POKEMON_TYPES.indexOf(b)).join("/");
}

function allDualTypePairs() {
  return POKEMON_TYPES.flatMap((first, index) => POKEMON_TYPES.slice(index + 1).map((second) => [first, second]));
}

function legalDualTypePairs(context) {
  const keys = new Set(context.pokemon
    .filter((pokemon) => isLegal(pokemon) && new Set(pokemon.types ?? []).size === 2)
    .map((pokemon) => dualTypeKey(pokemon.types)));
  return allDualTypePairs().filter((pair) => keys.has(pair.join("/")));
}

function dualTypeBuckets(chart, pairs) {
  const buckets = Object.fromEntries(MULTIPLIER_BUCKETS.map(([, key]) => [key, []]));
  for (const pair of pairs) {
    const multiplier = pair.reduce((total, type) => total * (chart[type] ?? 1), 1);
    buckets[MULTIPLIER_BUCKETS.find(([value]) => value === multiplier)[1]].push(pair.join("/"));
  }
  return buckets;
}

function typeMatchup(context, input) {
  const given = [input.attackingType, input.defendingTypes, input.pokemon].filter((value) => value !== undefined);
  if (given.length !== 1) throw new Error("Give exactly one of attackingType, defendingTypes or pokemon.");
  if (input.allDualTypes && !input.attackingType) throw new Error("allDualTypes only applies with attackingType.");
  if (input.attackingType) {
    const chart = TYPE_EFFECTIVENESS[input.attackingType];
    const buckets = Object.fromEntries(MULTIPLIER_BUCKETS.filter(([multiplier]) => multiplier !== 4 && multiplier !== 0.25).map(([, key]) => [key, []]));
    for (const type of POKEMON_TYPES) buckets[MULTIPLIER_BUCKETS.find(([multiplier]) => multiplier === (chart[type] ?? 1))[1]].push(type);
    return {
      attackingType: input.attackingType, againstSingleType: buckets,
      againstDualType: dualTypeBuckets(chart, input.allDualTypes ? allDualTypePairs() : legalDualTypePairs(context)),
      dualTypePairs: input.allDualTypes ? "all" : "champions-legal",
    };
  }
  const pokemon = input.pokemon ? resolveNamed(context.pokemon, input.pokemon, "Pokémon") : null;
  const types = pokemon ? pokemon.types ?? [] : [...new Set(input.defendingTypes.filter(Boolean))];
  return {
    ...(pokemon ? { pokemon: { id: pokemon.id, name: pokemon.name, legal: isLegal(pokemon) } } : {}),
    defendingTypes: types, attackingTypes: defensiveMatchups(types),
  };
}

function assertDamage(result) {
  if (!result.supported) throw new Error(result.reason ?? "Damage calculation is unsupported.");
  return result;
}

function serializeDamage(result) {
  // Weighted per-use damage from the engine; for multi-hit moves the 16 display rolls are not
  // equally likely outcomes. Variable hit counts fall back to the rolls.
  const distribution = Array.isArray(result.distribution) && result.distribution.length > 0
    ? result.distribution.map(({ damage, chance }) => ({ damage, chance }))
    : [...new Set(result.rolls)].map((damage) => ({ damage, chance: result.rolls.filter((roll) => roll === damage).length / result.rolls.length }));
  return {
    supported: true,
    ...legality([result.attackerState.pokemon, result.defenderState.pokemon], [result.move]),
    attacker: pickPokemon(result.attacker), defender: pickPokemon(result.defender), move: pickMove(result.move),
    damage: { min: result.minDamage, max: result.maxDamage, distribution },
    percent: { min: result.minPercent, max: result.maxPercent },
    currentHp: { current: result.defenderCurrentHp, max: result.defenderHp }, typeEffectiveness: result.typeMultiplier,
    koChance: result.ko ?? null, notes: result.notes ?? [], assumptions: assumptions(result),
    defenderCurrentHp: result.defenderCurrentHp, minDamage: result.minDamage, maxDamage: result.maxDamage,
    ...pasteWarnings(result),
  };
}

function pasteWarnings(result) {
  const warnings = [...(result.attackerState.pasteWarnings ?? []), ...(result.defenderState.pasteWarnings ?? [])];
  return warnings.length ? { pasteWarnings: warnings } : {};
}

function survivalResult(result) {
  const damage = serializeDamage(result);
  const survival = checkSurvivalFromResult(result);
  const protectedAtOneHp = survival.reason === "Focus Sash" || survival.reason === "Sturdy";
  const minRemaining = protectedAtOneHp ? 1 : Math.max(0, result.defenderCurrentHp - result.maxDamage);
  const maxRemaining = Math.max(protectedAtOneHp ? 1 : 0, result.defenderCurrentHp - result.minDamage);
  return { legal: damage.legal, warnings: damage.warnings, ...pasteWarnings(result), damage, survives: survival.verdict !== "NO", remainingHp: { min: minRemaining, max: maxRemaining }, summary: survival.summary };
}

function checkSurvivalFromResult(result) {
  const fullHp = result.defenderState.currentHpFraction === 1;
  // Sturdy and Focus Sash are modeled by the engine: they cap only the first hit, so the
  // weighted distribution already shows multi-hit moves and Parental Bond breaking through.
  const endure = survivalEndureSource(result);
  const immune = result.maxDamage === 0;
  const guaranteed = immune || result.maxDamage < result.defenderCurrentHp || survivalChance(result) === 1;
  const possible = guaranteed || result.minDamage < result.defenderCurrentHp;
  const chance = guaranteed ? 1 : survivalChance(result);
  const name = result.defender.name;
  const range = `${result.minPercent}–${result.maxPercent}%`;
  if (endure && guaranteed) return { verdict: "YES", reason: endure, summary: `YES — ${name} survives with ${endure} (${range}).` };
  if (immune) return { verdict: "YES", summary: `YES — ${name} is immune.` };
  if (guaranteed) {
    const hp = fullHp ? "full HP" : `${Number((result.defenderState.currentHpFraction * 100).toFixed(1))}% HP`;
    return { verdict: "YES", summary: `YES — ${name} survives ${result.minDamage}–${result.maxDamage} damage (${range}) at ${hp}.` };
  }
  if (possible) return { verdict: "ROLL", summary: `ROLL — ${name} has a ${(chance * 100).toFixed(1)}% survival chance (${range}).` };
  return { verdict: "NO", summary: `NO — ${name} is always KO'd (${range}).` };
}

function pickPokemon(entry) { return { id: entry.id, name: entry.name, types: entry.types ?? [] }; }
function pickMove(entry) { return { id: entry.id, name: entry.name, type: entry.type, category: entry.category, basePower: entry.basePower ?? null }; }
function assumptions(result) { return [`Format: ${result.field.format ?? "doubles"}`, "Damage rolls use the deterministic engine distribution.", "Data: Pokémon Showdown mechanics/catalog seed with Champions mod, plus Champions usage overlays where present."]; }
function normalize(value) { return String(value ?? "").normalize("NFKD").toLowerCase().replace(/[^a-z0-9\u3400-\u9fff]/g, ""); }

function rankMatches(entries, needle, { includeDescription = false } = {}) {
  return entries
    .map((entry, index) => ({ entry, index, rank: relevanceRank(entry, needle, includeDescription) }))
    .filter(({ rank }) => rank !== null)
    .sort((left, right) => left.rank - right.rank || championPriority(right.entry) - championPriority(left.entry) || left.entry.name.localeCompare(right.entry.name) || left.index - right.index)
    .map(({ entry }) => entry);
}

function relevanceRank(entry, needle, includeDescription) {
  const keys = [entry.id, entry.name, ...(entry.aliases ?? [])].map(normalize);
  if (keys.some((key) => key === needle)) return 0;
  if (keys.some((key) => key.startsWith(needle))) return 1;
  if (keys.some((key) => key.includes(needle))) return 2;
  if (includeDescription && normalize(entryShortText(entry)).includes(needle)) return 3;
  return null;
}

function championPriority(entry) {
  const legality = entry.champions?.legal === true ? 1 : 0;
  const usage = Number.isFinite(entry.champions?.usagePercent)
    ? entry.champions.usagePercent
    : Number.isFinite(entry.champions?.usageCount) ? entry.champions.usageCount / 1_000_000 : -Infinity;
  return legality * 1_000_000_000 + (Number.isFinite(usage) ? usage : -1);
}
