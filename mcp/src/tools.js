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
  SP_BUDGET,
  breakPointAnalysis,
  bulkPointAnalysis,
  pokemonSets,
  speedTierTable,
} from "../../src/data/strategy-analysis.js";

import { entryShortText } from "../../src/data/catalog.js";
import { TYPE_EFFECTIVENESS } from "../../src/engine/type-chart.js";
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

const limit = z.number().int().min(1).max(10).default(5);
const query = z.string().trim().min(1).max(TEXT_MAX);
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
  count: z.number().int().min(10).max(50).multipleOf(10).default(DEFAULT_SPEED_OPPONENT_COUNT).describe("How many of the most used Pokémon to compare against: 10, 20, 30, 40 or 50."),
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
    version: "0.2.0",
    instructions: "Calculations target Pokémon Champions. Doubles is the default. Results are deterministic; PokéCal does not require or accept a user model token.",
  });
  const tools = registerTools(server, context);
  server.__pokecalTools = tools;
  return server;
}

export function registerTools(server, context) {
  const tools = {
    lookup_pokemon: {
      schema: z.object({ query, limit }),
      handler: ({ query: value, limit: count = 5 }) => searchPokemon(context, value, count),
      description: "Find Pokémon and concise Pokémon Champions availability and usage summaries.",
    },
    lookup_move: {
      schema: z.object({ query, limit }),
      handler: ({ query: value, limit: count = 5 }) => searchMoves(context, value, count),
      description: "Find moves and concise Pokémon Champions legality summaries.",
    },
    compare_speed: { schema: speedSchema, handler: (input) => speedResult(context, input), description: "Compare final Pokémon Champions Speed and acting order. Results include legal:false and warnings when a Pokémon is not Champions-legal." },
    calculate_damage: { schema: damageSchema, handler: (input) => serializeDamage(assertDamage(calculateDamageMatchup(context, input))), description: "Calculate deterministic Pokémon Champions damage. Results include legal:false and warnings when a Pokémon or move is not Champions-legal." },
    check_survival: { schema: damageSchema, handler: (input) => survivalResult(assertDamage(calculateDamageMatchup(context, input))), description: "Check whether a Pokémon survives deterministic damage. Results include legal:false and warnings when a Pokémon or move is not Champions-legal." },
    get_sets: {
      schema: setsSchema,
      handler: (input) => pokemonSets(context, input.pokemon),
      description: "What a Pokémon runs in Pokémon Champions doubles: its most used abilities, items, moves, natures and teammates on Limitless, its Smogon ladder SP spreads, and NCP curated sets (each with a paste for the set inputs of the other tools).",
    },
    speed_tiers: {
      schema: speedTiersSchema,
      handler: (input) => withLegality(context, speedTierTable(context, input)),
      description: "Final Speed of your set against the 10–50 most used Champions Pokémon and their common Speed sets, with who moves first (Trick Room aware) and the SP you need to outspeed each faster tier.",
    },
    bulk_points: {
      schema: bulkPointsSchema,
      handler: (input) => withLegality(context, bulkPointAnalysis(context, input), input.move),
      description: "Builder's bulk points: the fewest HP + Def/SpD SP that let your Pokémon take one more hit of an attacker's move, from your current spread and from zero bulk SP, within the 66 SP budget.",
    },
    break_points: {
      schema: breakPointsSchema,
      handler: (input) => withLegality(context, breakPointAnalysis(context, input), input.move),
      description: "Builder's break points: the Atk or SpA SP at which your move reaches a better KO tier (e.g. a guaranteed 2HKO) against one target, including points that need a +Atk/+SpA nature.",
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

function searchPokemon(context, value, count) {
  const needle = normalize(value);
  const matches = rankMatches(context.pokemon, needle);
  if (!matches.length) throw new Error(`Unknown Pokémon query: ${truncateForMessage(value)}`);
  return matches.slice(0, count).map((entry) => ({
    id: entry.id, name: entry.name, baseSpecies: entry.baseSpecies ?? null, types: entry.types ?? [], baseStats: entry.baseStats ?? {}, abilities: entry.abilities ?? [],
    champions: { legal: entry.champions?.legal ?? false, tier: entry.champions?.tier ?? null, usageCount: entry.champions?.usageCount ?? null, usagePercent: entry.champions?.usagePercent ?? null },
  }));
}

function searchMoves(context, value, count) {
  const needle = normalize(value);
  const matches = rankMatches(context.moves, needle, { includeDescription: true });
  if (!matches.length) throw new Error(`Unknown move query: ${truncateForMessage(value)}`);
  return matches.slice(0, count).map((entry) => ({
    id: entry.id, name: entry.name, type: entry.type, category: entry.category, basePower: entry.basePower ?? null, accuracy: entry.accuracy ?? null, priority: entry.priority ?? 0, target: entry.target ?? null, shortDesc: entryShortText(entry), champions: { legal: entry.champions?.legal ?? false, tier: entry.champions?.tier ?? null },
  }));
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
