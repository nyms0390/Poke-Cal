import {
  buildAbilityLookup,
  buildItemLookup,
  buildMoveLookup,
} from "./catalog.js";
import { championsDefaultsForPokemon, parseUsageSpread } from "./usage-defaults.js";
import { calculateDamage, survivalChance as damageSurvivalChance } from "../engine/damage.js";
import { createField } from "../engine/field.js";
import { finalSpeed } from "../engine/speed.js";
import { TYPE_EFFECTIVENESS } from "../engine/type-chart.js";
import { normalizeId } from "../identifiers.js";
import { parseSetPaste } from "./set-paste.js";

const NEUTRAL_STAGES = { atk: 0, def: 0, spa: 0, spd: 0, spe: 0 };
const TRUE_WORDS = new Set(["true", "1", "yes", "on"]);
const FALSE_WORDS = new Set(["false", "0", "no", "off"]);

// Parses a boolean option that may arrive as a CLI string. Missing values are false; "false",
// "0", "no" and "off" are false (Boolean("false") would be true); anything else is rejected.
export function parseBooleanOption(value, name = "option") {
  if (value === undefined || value === null || value === false || value === 0) return false;
  if (value === true || value === 1) return true;
  const word = String(value).trim().toLowerCase();
  if (TRUE_WORDS.has(word)) return true;
  if (FALSE_WORDS.has(word)) return false;
  throw new TypeError(`${name} must be true or false (got ${String(value).slice(0, 40)}).`);
}

export function createStrategyContext({ pokemon = [], abilities = [], moves = [], items = [] } = {}) {
  const pokemonLookup = new Map();
  for (const entry of pokemon) {
    pokemonLookup.set(normalizeId(entry.id), entry);
    pokemonLookup.set(normalizeId(entry.name), entry);
  }

  return {
    pokemon,
    abilities,
    moves,
    items,
    pokemonLookup,
    abilityLookup: buildAbilityLookup(abilities),
    itemLookup: buildItemLookup(items),
    moveLookup: buildMoveLookup(moves),
  };
}

export function resolvePokemon(context, value) {
  return resolveEntry(context.pokemonLookup, value, "Pokémon");
}

export function resolveMove(context, value) {
  return resolveEntry(context.moveLookup, value, "move");
}

export function resolveEntry(lookup, value, label) {
  const entry = lookup.get(normalizeId(value));
  if (!entry) throw new Error(`Unknown ${label}: ${value}`);
  return entry;
}

export function compareSpeed(context, options = {}) {
  const left = sideState(context, options.left, {
    set: options.leftSet,
    spread: options.leftSpread,
    ability: options.leftAbility,
    item: options.leftItem,
    status: options.leftStatus,
    tailwind: parseBooleanOption(options.leftTailwind, "leftTailwind"),
    stages: { spe: options.leftSpeedStage },
  });
  const right = sideState(context, options.right, {
    set: options.rightSet,
    spread: options.rightSpread,
    ability: options.rightAbility,
    item: options.rightItem,
    status: options.rightStatus,
    tailwind: parseBooleanOption(options.rightTailwind, "rightTailwind"),
    stages: { spe: options.rightSpeedStage },
  });
  const field = createField({
    weather: options.weather ?? "",
    terrain: options.terrain ?? "",
    trickRoom: parseBooleanOption(options.trickRoom, "trickRoom"),
  });
  const leftSpeed = finalSpeed(left, field);
  const rightSpeed = finalSpeed(right, field);
  const pasteWarnings = [...left.pasteWarnings, ...right.pasteWarnings];
  const extra = pasteWarnings.length ? { pasteWarnings } : {};

  if (leftSpeed === rightSpeed) {
    return {
      verdict: "TIE",
      left: speedResult(left, leftSpeed),
      right: speedResult(right, rightSpeed),
      summary: `Speed tie — ${leftSpeed} each.`,
      ...extra,
    };
  }

  const faster = leftSpeed > rightSpeed ? left : right;
  const first = field.trickRoom
    ? leftSpeed < rightSpeed ? left : right
    : faster;
  const verdict = first === left ? "LEFT" : "RIGHT";
  const summary = field.trickRoom
    ? `${first.pokemon.name} moves first in Trick Room — ${leftSpeed} vs ${rightSpeed}.`
    : `${faster.pokemon.name} is faster — ${Math.max(leftSpeed, rightSpeed)} vs ${Math.min(leftSpeed, rightSpeed)}.`;

  return {
    verdict,
    left: speedResult(left, leftSpeed),
    right: speedResult(right, rightSpeed),
    summary,
    ...extra,
  };
}

export function calculateDamageMatchup(context, options = {}) {
  const attackerState = {
    ...sideState(context, options.attacker, {
      set: options.attackerSet,
      spread: options.attackerSpread,
      ability: options.attackerAbility,
      item: options.attackerItem,
      teraType: options.attackerTeraType,
      currentHpFraction: options.attackerHpFraction,
      status: options.attackerStatus,
      stages: {
        atk: options.attackerAtkStage,
        spa: options.attackerSpaStage,
      },
    }),
    flashFireActive: parseBooleanOption(options.attackerFlashFire, "attackerFlashFire"),
    charged: parseBooleanOption(options.attackerCharged, "attackerCharged"),
  };
  const defenderState = {
    ...sideState(context, options.defender, {
      set: options.defenderSet,
      spread: options.defenderSpread,
      ability: options.defenderAbility,
      item: options.defenderItem,
      teraType: options.defenderTeraType,
      currentHpFraction: options.defenderHpFraction,
      status: options.defenderStatus,
      stages: {
        def: options.defenderDefStage,
        spd: options.defenderSpdStage,
      },
    }),
    glaiveRush: parseBooleanOption(options.defenderGlaiveRush, "defenderGlaiveRush"),
  };
  const move = resolveMove(context, options.move);
  const defender = options.targetType
    ? { ...defenderState.pokemon, types: [options.targetType] }
    : defenderState.pokemon;
  const field = damageField(options);
  const result = calculateDamage({
    attacker: attackerState.pokemon,
    defender,
    move,
    attackerState,
    defenderState,
    field,
    critical: parseBooleanOption(options.critical, "critical"),
    moveOptions: normalizedMoveOptions(options.moveOptions),
  });
  return {
    ...result,
    attacker: attackerState.pokemon,
    defender,
    move,
    attackerState,
    defenderState,
    field,
  };
}

// The damage field from flat tool options; every flag is optional and defaults to off, and the
// format defaults to doubles.
export function damageField(options = {}) {
  return createField({
    format: options.format ?? "doubles",
    weather: options.weather ?? "",
    terrain: options.terrain ?? "",
    gravity: parseBooleanOption(options.gravity, "gravity"),
    attackerSide: {
      helpingHand: parseBooleanOption(options.helpingHand, "helpingHand"),
      powerSpot: parseBooleanOption(options.powerSpot, "powerSpot"),
      battery: parseBooleanOption(options.battery, "battery"),
      steelySpirit: parseBooleanOption(options.steelySpirit, "steelySpirit"),
      flowerGift: parseBooleanOption(options.attackerFlowerGift, "attackerFlowerGift"),
      tailwind: parseBooleanOption(options.attackerTailwind, "attackerTailwind"),
    },
    defenderSide: {
      reflect: parseBooleanOption(options.reflect, "reflect"),
      lightScreen: parseBooleanOption(options.lightScreen, "lightScreen"),
      auroraVeil: parseBooleanOption(options.auroraVeil, "auroraVeil"),
      friendGuard: parseBooleanOption(options.friendGuard, "friendGuard"),
      flowerGift: parseBooleanOption(options.defenderFlowerGift, "defenderFlowerGift"),
      tailwind: parseBooleanOption(options.defenderTailwind, "defenderTailwind"),
    },
  });
}

/**
 * "Focus Sash" or "Sturdy" when the engine let the defender live at 1 HP through a hit that
 * would KO it. Only a single-hit move can be saved outright: a sash or Sturdy caps the first
 * hit, so later hits of a multi-hit move or Parental Bond still land (the engine's KO text
 * then carries no endure note and the damage distribution decides).
 */
export function survivalEndureSource(result) {
  const match = /survives with (Sturdy|Focus Sash) at full HP|\((Sturdy|Focus Sash)\)/.exec(result?.ko?.text ?? "");
  return match ? match[1] ?? match[2] : "";
}

export function checkSurvival(context, options = {}) {
  const result = calculateDamageMatchup(context, options);
  if (!result.supported) throw new Error(result.reason ?? "Damage calculation is unsupported.");

  const fullHp = result.defenderState.currentHpFraction === 1;
  const endure = survivalEndureSource(result);
  const immune = result.maxDamage === 0;
  const guaranteed = immune || result.maxDamage < result.defenderCurrentHp || damageSurvivalChance(result) === 1;
  const possible = guaranteed || result.minDamage < result.defenderCurrentHp;
  const survivalChance = guaranteed
    ? 1
    : damageSurvivalChance(result);
  const verdict = guaranteed ? "YES" : possible ? "ROLL" : "NO";
  const blockedBy = result.priorityBlock?.label ?? "";
  const reason = endure && guaranteed ? endure : blockedBy ? blockedBy : immune ? "Immune" : "";
  const name = result.defenderState.pokemon.name;
  const range = `${result.minPercent}–${result.maxPercent}%`;
  let summary;
  if (reason === "Focus Sash" || reason === "Sturdy") {
    summary = `YES — ${name} survives with ${reason} (${range}).`;
  } else if (blockedBy) {
    summary = `YES — ${blockedBy} blocks the priority move.`;
  } else if (immune) {
    summary = `YES — ${name} is immune.`;
  } else if (guaranteed) {
    const hp = fullHp ? "full HP" : `${formatPercent(result.defenderState.currentHpFraction * 100)}% HP`;
    summary = `YES — ${name} survives ${result.minDamage}–${result.maxDamage} damage (${range}) at ${hp}.`;
  } else if (possible) {
    summary = `ROLL — ${name} has a ${formatPercent(survivalChance * 100)}% survival chance (${range}).`;
  } else {
    summary = `NO — ${name} is always KO'd (${range}).`;
  }

  return {
    verdict,
    reason,
    survivalChance,
    minDamage: result.minDamage,
    maxDamage: result.maxDamage,
    minPercent: result.minPercent,
    maxPercent: result.maxPercent,
    koText: result.ko?.text ?? "",
    summary,
  };
}

// A side's state from a Pokémon name and/or a Showdown set paste. The paste fills the item,
// ability, Tera type, nature and SP; explicit overrides (spread, ability, item, Tera type) win
// over it, and the name wins over the paste's Pokémon. Without a paste, Champions usage
// defaults fill whatever is not given.
export function sideState(context, pokemonName, overrides = {}) {
  const pasted = overrides.set ? parsePastedSet(context, overrides.set) : null;
  const pokemon = pokemonName ? resolvePokemon(context, pokemonName) : pasted?.pokemon;
  if (!pokemon) {
    throw new Error(pasted ? "The set paste does not name a known Pokémon." : "A Pokémon name or set paste is required.");
  }
  const defaults = championsDefaultsForPokemon(pokemon, {
    abilityLookup: context.abilityLookup,
    items: context.items,
    moveLookup: context.moveLookup,
  });
  const spread = overrides.spread ? parseUsageSpread(overrides.spread) : null;
  if (overrides.spread && !spread) throw new Error(`Invalid spread: ${overrides.spread}`);
  const ability = overrides.ability
    ? resolveEntry(context.abilityLookup, overrides.ability, "ability")
    : pasted?.ability ?? defaults.ability ?? resolveFirstAbility(context, pokemon);
  const item = overrides.item
    ? normalizeId(overrides.item) === "none"
      ? null
      : resolveEntry(context.itemLookup, overrides.item, "item")
    : pasted ? pasted.item : defaults.item;

  return {
    pokemon,
    nature: spread?.nature ?? pasted?.nature ?? defaults.nature,
    sp: { ...(spread?.sp ?? pasted?.sp ?? defaults.sp) },
    stages: normalizedStages(overrides.stages),
    ability,
    item,
    status: overrides.status ?? "",
    currentHpFraction: clampFraction(overrides.currentHpFraction),
    teraType: overrides.teraType ?? pasted?.teraType ?? "",
    tailwind: parseBooleanOption(overrides.tailwind, "tailwind"),
    speedMultiplier: 1,
    pasteWarnings: pasted?.warnings ?? [],
  };
}

// A paste without an SPs/EVs line keeps the usage-default SP, and one without a nature line is
// neutral (Showdown's default) when it has SP and the usage default otherwise. A paste without
// "@ Item" holds no item, as in Showdown. Moves are not used and not reported.
function parsePastedSet(context, text) {
  const parsed = parseSetPaste(text, context);
  const warnings = parsed.warnings.filter((warning) => !warning.startsWith("Unknown move"));
  // parseSetPaste already canonicalizes the nature and warns on an unknown one.
  let nature = parsed.nature || null;
  if (!nature && parsed.hasSpread) nature = "Hardy";
  const teraType = parsed.teraType
    ? Object.keys(TYPE_EFFECTIVENESS).find((type) => type.toLowerCase() === parsed.teraType.toLowerCase()) ?? null
    : "";
  if (teraType === null) warnings.push(`Unknown Tera type: ${parsed.teraType}`);
  return {
    pokemon: parsed.pokemon,
    item: parsed.item,
    ability: parsed.ability,
    teraType: teraType || undefined,
    nature: nature ?? undefined,
    sp: parsed.hasSpread ? parsed.sp : undefined,
    warnings,
  };
}

function resolveFirstAbility(context, pokemon) {
  const name = pokemon.abilities?.[0];
  if (!name) return null;
  return context.abilityLookup.get(normalizeId(name)) ?? { id: normalizeId(name), name };
}

function speedResult(state, speed) {
  return { id: state.pokemon.id, name: state.pokemon.name, speed };
}

function clampFraction(value) {
  if (value === undefined) return 1;
  const fraction = Number(value);
  if (!Number.isFinite(fraction) || fraction <= 0 || fraction > 1) {
    throw new RangeError("HP fraction must be greater than 0 and at most 1.");
  }
  return fraction;
}

function normalizedStages(stages = {}) {
  const normalized = { ...NEUTRAL_STAGES };
  for (const [stat, value] of Object.entries(stages)) {
    if (value === undefined) continue;
    const stage = Number(value);
    if (!Number.isInteger(stage) || stage < -6 || stage > 6) {
      throw new RangeError(`${stat} stage must be an integer from -6 to 6.`);
    }
    normalized[stat] = stage;
  }
  return normalized;
}

function normalizedMoveOptions(moveOptions = {}) {
  if (moveOptions?.singleTarget === undefined) return moveOptions ?? {};
  return {
    ...moveOptions,
    singleTarget: parseBooleanOption(moveOptions.singleTarget, "singleTarget"),
  };
}

function formatPercent(value) {
  return Number(value.toFixed(1));
}
