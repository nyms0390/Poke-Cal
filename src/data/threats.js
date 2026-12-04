import { normalizeId } from "./catalog.js";
import { megaFamily } from "./pokemon.js";
import { topSpreadGroups } from "./spread-groups.js";
import { championsDefaultsForPokemon, topUsageEntry } from "./usage-defaults.js";
import { NATURES } from "../engine/natures.js";
import { calculateStat } from "../engine/stats.js";

/*
 * Limitless publishes observed natures, but not Champions SP spreads. Where Smogon ladder spreads
 * exist, each analysis reads the most used group of spreads for the stats a move uses
 * (`usageSpreads`, from spread-groups.js): break points the target's HP and the defense the move
 * hits, bulk points the attacker's offensive stat, each with that group's own nature. Without
 * ladder spreads a threat assumes 32 SP in both offensive stats, 2 HP SP and no defensive SP.
 * Speed always uses one of four explicit presets. Editing a threat's nature or SP in Builder
 * drops `usageSpreads`, so the edited build is used for every move.
 */

export function threatList(
  pokemonCatalog,
  { count = 20, abilityLookup, items, moveLookup, includeMegas = false } = {},
) {
  const popularThreats = pokemonCatalog
    .filter(({ champions }) => Number.isFinite(champions?.usagePercent))
    .sort(
      (a, b) =>
        b.champions.usagePercent - a.champions.usagePercent || a.name.localeCompare(b.name),
    )
    .slice(0, count)
    .map((pokemon) => threatForPokemon(pokemon, { abilityLookup, items, moveLookup }));

  if (!includeMegas) return popularThreats;
  return popularThreats.flatMap((threat) =>
    megaFamily(pokemonCatalog, threat.pokemon).map((pokemon) => {
      if (pokemon.id === threat.pokemon.id) return threat;
      // A Mega form with its own Limitless usage plays its own set (moves, nature, item);
      // without usage it borrows the base species' set with the form's ability.
      if (pokemon.champions?.usage?.moves?.length) {
        return threatForPokemon(pokemon, { abilityLookup, items, moveLookup });
      }
      return {
        ...threat,
        pokemon,
        ability: formAbility(pokemon, abilityLookup) ?? threat.ability,
      };
    }));
}

export function mergeThreatLists(popularThreats = [], customThreats = []) {
  const seen = new Set();
  return [...popularThreats, ...customThreats].filter((threat) => {
    const id = threatKey(threat);
    if (!id || seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

/**
 * A threat's identity in Builder: the Pokémon id, plus `-commanded` for the Commander variant
 * (same Pokémon, so it needs its own key for overrides, cards and form links).
 */
export function threatKey(threat) {
  const id = normalizeId(threat?.pokemon?.id ?? threat?.pokemon?.name);
  if (!id) return "";
  return threat?.commanded ? `${id}-commanded` : id;
}

// Pokémon a Tatsugiri can command (Commander): each gets a second Builder threat right after it.
const COMMANDER_HOSTS = new Set(["dondozo"]);

/**
 * Adds a "Commanded" variant after every Dondozo threat: a Tatsugiri inside raises all its stats
 * by 2. Spread moves into it keep the doubles reduction (the Tatsugiri still counts as a target).
 */
export function withCommanderVariants(threats = []) {
  const expanded = threats.flatMap((threat) => (
    !threat?.commanded && COMMANDER_HOSTS.has(normalizeId(threat?.pokemon?.id ?? threat?.pokemon?.name))
      ? [threat, { ...threat, commanded: true }]
      : [threat]
  ));
  return mergeThreatLists(expanded);
}

function formAbility(pokemon, abilityLookup) {
  const name = pokemon.abilities?.[0];
  if (!name) return null;
  return abilityLookup?.get(normalizeId(name)) ?? { id: normalizeId(name), name };
}

// The ring marks the preset that equals the most used Smogon Speed group; without one it follows
// the nature (+Spe max, -Spe min, otherwise neutral max). `likely: false` marks none.
export function speedPresets({ baseSpe, nature = "Hardy", speed = null, likely = true }) {
  const presets = [
    ["max (+spe 32)", 32, "Timid"],
    ["max (neutral 32)", 32, "Hardy"],
    ["uninvested", 0, "Hardy"],
    ["min (-spe 0)", 0, "Brave"],
  ];
  const groupLabel = Number.isFinite(speed)
    ? presets.find(([, sp, presetNature]) =>
      calculateStat({ base: baseSpe, stat: "spe", sp, nature: presetNature }) === speed)?.[0]
    : undefined;
  const likelyLabel = !likely ? "" : groupLabel ?? likelySpeedLabel(nature);
  return [
    speedPreset("max (+spe 32)", { baseSpe, sp: 32, nature: "Timid" }, likelyLabel),
    speedPreset("max (neutral 32)", { baseSpe, sp: 32, nature: "Hardy" }, likelyLabel),
    speedPreset("uninvested", { baseSpe, sp: 0, nature: "Hardy" }, likelyLabel),
    speedPreset("min (-spe 0)", { baseSpe, sp: 0, nature: "Brave" }, likelyLabel),
  ];
}

export function speedTierSummary(pokemon, threats) {
  if (!pokemon || threats.length === 0) return [];
  const comparedThreats = [...threats]
    .sort(
      (a, b) =>
        b.usagePercent - a.usagePercent || a.pokemon.name.localeCompare(b.pokemon.name),
    )
    .slice(0, 10)
    .flatMap((threat) => {
      const likely = threat.spPresets.speed.find((preset) => preset.likely);
      return likely ? [{ name: threat.pokemon.name, speed: likely.value }] : [];
    });
  if (comparedThreats.length === 0) return [];

  const baseSpe = pokemon.baseStats?.spe ?? pokemon.baseSpeed;
  const presets = [
    { label: "Max (+Spe, 32 SP)", sp: 32, nature: "Timid" },
    { label: "Fast (neutral, 32 SP)", sp: 32, nature: "Hardy" },
    { label: "Uninvested (neutral, 0 SP)", sp: 0, nature: "Hardy" },
    { label: "Min (−Spe, 0 SP)", sp: 0, nature: "Brave" },
  ];

  return presets.map(({ label, sp, nature }) => {
    const value = calculateStat({ base: baseSpe, stat: "spe", sp, nature });
    const outspeedNames = comparedThreats
      .filter(({ speed }) => value > speed)
      .map(({ name }) => name);
    return {
      label,
      value,
      outspeedCount: outspeedNames.length,
      threatCount: comparedThreats.length,
      outspeedNames,
    };
  });
}

export function threatForPokemon(
  pokemon,
  { abilityLookup, items = [], moveLookup } = {},
) {
  const usage = pokemon?.champions?.usage;
  const natureEntry = topUsageEntry(usage?.natures);
  const defaults = championsDefaultsForPokemon(pokemon, { abilityLookup, items, moveLookup });
  const nature = natureEntry?.name ?? defaults.nature;

  const usageSpreads = topSpreadGroups(pokemon);

  return {
    pokemon,
    usagePercent: pokemon?.champions?.usagePercent ?? 0,
    nature,
    natureShare: natureEntry?.usagePercent ?? 0,
    usageSpreads,
    item: usage ? defaults.item : null,
    ability: defaults.ability,
    teraType: "",
    status: "",
    soaked: false,
    moves: threatMoves(usage?.moves?.length ? usage.moves : defaults.moves, moveLookup),
    spPresets: {
      // The build editor's starting values: each stat from the group the analyses use for it.
      offense: {
        atk: usageSpreads?.atk?.sp.atk ?? 32,
        spa: usageSpreads?.spa?.sp.spa ?? 32,
      },
      bulk: usageSpreads?.def || usageSpreads?.spd
        ? {
          hp: (usageSpreads.def ?? usageSpreads.spd).sp.hp,
          def: usageSpreads.def?.sp.def ?? 0,
          spd: usageSpreads.spd?.sp.spd ?? 0,
        }
        : { hp: 2, def: 0, spd: 0 },
      speed: speedPresets({
        baseSpe: pokemon.baseStats?.spe ?? pokemon.baseSpeed,
        nature,
        speed: usageSpreads?.spe?.stats.spe ?? null,
        // Limitless counts the species but saw no set of this form (every player held the Mega
        // Stone), so its few ladder spreads say nothing about the Speed it is likely to have.
        likely: !(Number.isFinite(pokemon?.champions?.usagePercent) && usage && !usage.natures?.length),
      }),
    },
  };
}

function threatMoves(usageMoves = [], moveLookup) {
  return usageMoves
    .map((usage) => {
      const resolved =
        moveLookup?.get(normalizeId(usage.id)) ?? moveLookup?.get(normalizeId(usage.name));
      return {
        ...(resolved ?? usage),
        usageCount: usage.usageCount,
        usagePercent: usage.usagePercent,
      };
    })
    .filter(({ category }) => category !== "Status")
    .slice(0, 4);
}

function speedPreset(label, { baseSpe, sp, nature }, likelyLabel) {
  return {
    label,
    value: calculateStat({ base: baseSpe, stat: "spe", sp, nature }),
    likely: label === likelyLabel,
  };
}

function likelySpeedLabel(nature) {
  if (NATURES[nature]?.up === "spe") return "max (+spe 32)";
  if (NATURES[nature]?.down === "spe") return "min (-spe 0)";
  return "max (neutral 32)";
}
