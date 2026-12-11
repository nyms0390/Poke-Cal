import { normalizeId } from "../identifiers.js";
import { TYPE_EFFECTIVENESS } from "./type-chart.js";
import { calculateStat, normalizeSp, normalizeStage } from "./stats.js";
import { LEVEL, STAT_KEYS } from "./constants.js";
import { createField, hasAbility, isGrounded, LEVITATE_ABILITIES, normalizeField } from "./field.js";
import {
  moveEffect,
  abilityTypeConversion,
  isPledgeMove,
  currentHp,
  USER_HP_POWER_MOVE_IDS,
  TARGET_WEIGHT_POWER_MOVE_IDS,
  USER_TARGET_WEIGHT_POWER_MOVE_IDS,
} from "./move-effects.js";
import { applyHitCountOverride, applyModifier, chainModifiers, chainValue, collectModifiers } from "./modifiers.js";
import { convolveDistributions, koChance, koText } from "./ko-chance.js";
import { isGuaranteedCritical } from "./critical.js";
import { effectivePriority } from "./battle-order.js";

const SP_TOTAL_LIMIT = 66;
const STAT_LABELS = { atk: "Atk", def: "Def", spa: "SpA", spd: "SpD", spe: "Spe" };
const DAMAGE_ROLLS = [85, 86, 87, 88, 89, 90, 91, 92, 93, 94, 95, 96, 97, 98, 99, 100];
const SPREAD_MOVE_TARGETS = new Set(["allAdjacent", "allAdjacentFoes"]);
const SPREAD_MODIFIER = 3072;
// Final ("damage") modifiers without an explicit order sit between Friend Guard and Expert Belt.
const DEFAULT_FINAL_MODIFIER_ORDER = 45;
const ABILITY_SUPPRESSING_ATTACKER_ABILITIES = new Set(["moldbreaker", "teravolt", "turboblaze"]);
const HISTORY_BASE_POWER_MOVE_IDS = new Set([
  "echoedvoice",
  "furycutter",
  "iceball",
  "retaliate",
  "rollout",
]);
const UNAVAILABLE_CONTEXT_BASE_POWER_MOVE_IDS = new Set([
  "fusionbolt",
  "fusionflare",
  "gust",
  "twister",
]);
const TYPE_CHANGE_ABILITIES = new Set(["libero", "protean"]);

const UNSUPPORTED_MOVE_IDS = new Set([
  "counter",
  "mirrorcoat",
  "metalburst",
  "comeuppance",
  "bide",
]);
const UNSUPPORTED_MOVE_REASONS = {
  counter: "Requires the last damage received this turn.",
  mirrorcoat: "Requires the last damage received this turn.",
  metalburst: "Requires the last damage received this turn.",
  comeuppance: "Requires the last damage received this turn.",
  bide: "Requires stored damage taken over prior turns.",
};

export function typeEffectiveness(moveType, defenderTypes = [], move = null, defenderState = {}, attackerState = {}, options = {}) {
  const multiplier = singleTypeEffectiveness(moveType, defenderTypes, move, defenderState, attackerState, options);
  // Immunity comes from the move's own type only (Showdown runImmunity), so a 0 stays 0.
  const extraType = moveEffect(normalizeId(move?.id ?? move?.name)).additionalEffectivenessType;
  if (!extraType || multiplier === 0) return multiplier;
  return defenderTypes.reduce(
    (total, defenderType) => total * (TYPE_EFFECTIVENESS[extraType]?.[defenderType] ?? 1),
    multiplier,
  );
}

function singleTypeEffectiveness(moveType, defenderTypes, move, defenderState, attackerState, options) {
  const moveId = normalizeId(move?.id ?? move?.name);
  if (!options.suppressAttackerAbility && hasScrappyBypass(moveType, defenderTypes, attackerState)) {
    return defenderTypes.reduce((multiplier, defenderType) => {
      if (defenderType === "Ghost") return multiplier;
      return multiplier * (TYPE_EFFECTIVENESS[moveType]?.[defenderType] ?? 1);
    }, 1);
  }
  if (moveType === "Ground" && options.groundedTarget && defenderTypes.includes("Flying")) {
    return defenderTypes.reduce((multiplier, defenderType) => {
      if (defenderType === "Flying") return multiplier;
      return multiplier * (TYPE_EFFECTIVENESS[moveType]?.[defenderType] ?? 1);
    }, 1);
  }
  // Thousand Arrows hits an airborne Flying type neutrally (Showdown onEffectiveness returns 0
  // for every type); once the target is grounded only the Flying immunity is dropped. Smack
  // Down is a plain Rock move and keeps its usual effectiveness.
  if (moveId === "thousandarrows" && defenderTypes.includes("Flying")) {
    if (defenderState.grounded !== true && !options.groundedTarget) return 1;
    return defenderTypes.reduce((multiplier, defenderType) => {
      if (defenderType === "Flying") return multiplier;
      return multiplier * (TYPE_EFFECTIVENESS[moveType]?.[defenderType] ?? 1);
    }, 1);
  }
  return defenderTypes.reduce((multiplier, defenderType) => {
    if (moveId === "freezedry" && defenderType === "Water") return multiplier * 2;
    return multiplier * (TYPE_EFFECTIVENESS[moveType]?.[defenderType] ?? 1);
  }, 1);
}

export function unsupportedMoveReason(move) {
  if (!move) return "Missing move data.";
  const moveId = normalizeId(move.id ?? move.name);
  if (move.category === "Status") return "Status moves do not deal direct damage.";
  if (moveId === "beatup" || moveId === "naturalgift") return "";
  if (TARGET_WEIGHT_POWER_MOVE_IDS.has(normalizeId(move.id ?? move.name))) return "";
  if (USER_TARGET_WEIGHT_POWER_MOVE_IDS.has(normalizeId(move.id ?? move.name))) return "";
  if (fixedDamageKind(move)) return "";
  if (UNSUPPORTED_MOVE_IDS.has(moveId)) return UNSUPPORTED_MOVE_REASONS[moveId] ?? "Custom damage behavior is not supported.";
  // Showdown move text can use `damage` for a battle message on powered moves.
  if ((move.damage && typeof move.damage !== "number" && !move.basePower) || move.damageCallback || move.ohko) {
    return "Fixed-damage moves are not supported.";
  }
  if (!move.basePower && !moveEffect(moveId).basePower) return "Variable or zero base power is not supported.";
  if (!["Physical", "Special"].includes(move.category)) return "Only Physical and Special moves are supported.";
  return "";
}

/**
 * Whether a move can hit more than one target in doubles (and so takes the spread modifier
 * unless `moveOptions.singleTarget` says only one target was hit). Moves whose targeting
 * depends on the field, such as Expanding Force, count.
 */
export function isSpreadMove(move) {
  if (!move) return false;
  return SPREAD_MOVE_TARGETS.has(move.target) || Boolean(moveEffect(normalizeId(move.id ?? move.name)).target);
}

/**
 * @param {object} input
 * @param {{singleTarget?: boolean}} [input.moveOptions] Override spread targeting for this move.
 * Supported results carry `warnings` (machine-readable, e.g. an SP total above 66) whose
 * messages are also appended to `notes`; the damage is still calculated.
 */
export function calculateDamage(input = {}) {
  const result = calculateDamageUnchecked(input ?? {});
  if (!result.supported) return result;
  const warnings = spTotalWarnings(input ?? {});
  return {
    ...result,
    notes: [...result.notes, ...warnings.map(({ message }) => message)],
    warnings,
  };
}

/** Champions caps a Pokémon's SP at 66 in total; over-limit spreads are calculated with a warning. */
export function spTotalWarnings({ attackerState, defenderState } = {}) {
  return [["attacker", "Attacker", attackerState], ["defender", "Defender", defenderState]]
    .map(([side, label, state]) => ({ side, label, total: spTotal(state?.sp) }))
    .filter(({ total }) => total > SP_TOTAL_LIMIT)
    .map(({ side, label, total }) => ({
      code: "sp-total-exceeded",
      side,
      total,
      limit: SP_TOTAL_LIMIT,
      message: `${label} SP total ${total} exceeds ${SP_TOTAL_LIMIT}`,
    }));
}

function spTotal(sp) {
  return STAT_KEYS.reduce((total, stat) => total + normalizeSp(sp?.[stat]), 0);
}

function calculateDamageUnchecked({
  attacker,
  defender,
  move,
  attackerState,
  defenderState,
  field,
  critical = false,
  moveOptions,
} = {}) {
  // Validate before anything reads move/state fields, so bad input returns a reason instead of throwing.
  const unsupported = unsupportedMoveReason(move);
  if (unsupported) return { supported: false, reason: unsupported };
  if (!attacker?.baseStats || !defender?.baseStats) {
    return { supported: false, reason: "Missing attacker or defender data." };
  }
  attackerState = attackerState ?? {};
  defenderState = defenderState ?? {};
  const stanceChange = stanceChangeAttacker(attacker, attackerState);
  attacker = stanceChange.attacker;
  // Type-changing moves (Soak, Magic Powder, Forest's Curse, Trick-or-Treat, Reflect Type,
  // Burn Up, Double Shock, Roost) leave a side with `typesOverride`, its full current types.
  attacker = withTypesOverride(attacker, attackerState);
  defender = withTypesOverride(defender, defenderState);
  field = createField(field ?? {});
  moveOptions = moveOptions ?? {};
  // `field.bystanderAbilities`: ability ids of the other Pokémon on the field in doubles (the
  // attacker's ally and the target's ally), for field-wide abilities (2v2 calculator).
  const bystanders = Array.isArray(field.bystanderAbilities) ? field.bystanderAbilities.map((id) => normalizeId(id)) : [];
  const neutralizingGasActive = hasAnyAbility(attackerState, ["neutralizinggas"]) ||
    hasAnyAbility(defenderState, ["neutralizinggas"]) || bystanders.includes("neutralizinggas");
  const suppressAttackerAbility = neutralizingGasActive;
  // Mold Breaker-style abilities and ability-ignoring moves only bypass "breakable" abilities.
  const moldBreakerActive = Boolean(move.ignoreAbility) ||
    attackerAbilitySuppressesDefenderAbility(attackerState, suppressAttackerAbility);
  const abilityBroken = moldBreakerActive && isBreakableAbility(defenderState.ability);
  const suppressDefenderAbility = neutralizingGasActive || abilityBroken;
  attackerState = normalizeStatusForAbility(attackerState, suppressAttackerAbility);
  defenderState = normalizeStatusForAbility(defenderState, suppressDefenderAbility);
  const chargeBoost = applyChargeBoosts(move, attackerState, suppressAttackerAbility);
  attackerState = chargeBoost.state;
  const weatherSuppressed = !neutralizingGasActive && (
    hasAnyAbility(attackerState, ["cloudnine", "airlock"]) ||
    hasAnyAbility(defenderState, ["cloudnine", "airlock"]) ||
    bystanders.some((id) => id === "cloudnine" || id === "airlock")
  );
  const effectiveField = {
    ...field,
    // Neutralizing Gas also silences the bystanders' own abilities.
    bystanderAbilities: neutralizingGasActive ? [] : bystanders,
    weather: weatherSuppressed ? "" : field.weather,
    weatherSuppressed,
  };
  const megaSolActive = !suppressAttackerAbility && !weatherSuppressed && hasAbility(attackerState, "megasol");
  const moveField = megaSolActive
    ? { ...effectiveField, weather: "SunnyDay", megaSolActive: true }
    : effectiveField;
  const { format: battleFormat, pledgeCombo = false } = effectiveField;

  const ctx = {
    move,
    attacker,
    defender,
    attackerState,
    defenderState,
    field: moveField,
    ambientField: effectiveField,
    moveOptions,
    suppressAttackerAbility,
    suppressDefenderAbility,
  };
  const moveType = effectiveMoveType(ctx);
  const attackerTypeChange = typeChangeForMove({
    pokemon: attacker,
    state: attackerState,
    moveType,
    suppressAbility: suppressAttackerAbility,
  });
  const attackerTypes = effectivePokemonTypes(attacker, attackerState, effectiveField, suppressAttackerAbility, {
    moveType,
    activateTypeChange: true,
  });
  const defenderTypes = defenderState.teraType
    ? [defenderState.teraType]
    : effectivePokemonTypes(defender, defenderState, effectiveField, suppressDefenderAbility);
  const groundedTarget = Boolean(effectiveField.gravity) || defenderState.grounded === true;
  const rawTypeMultiplier = typeEffectiveness(moveType, defenderTypes, move, defenderState, attackerState, {
    suppressAttackerAbility,
    groundedTarget,
  });
  const defenderMaxHp = calculatePokemonStat(defender, defenderState, "hp");
  const defenderCurrentHp = currentHp(defenderState, defenderMaxHp);
  const attackerMaxHp = calculatePokemonStat(attacker, attackerState, "hp");
  const attackerCurrentHp = currentHp(attackerState, attackerMaxHp);
  ctx.defenderHp = defenderCurrentHp;
  ctx.defenderMaxHp = defenderMaxHp;
  ctx.attackerHp = attackerCurrentHp;
  ctx.attackerMaxHp = attackerMaxHp;
  const moveId = normalizeId(move.id ?? move.name);
  const alwaysCritical = isGuaranteedCritical({ move, attacker, attackerState, defenderState, suppressAttackerAbility });
  const abilityImmunity = abilityImmunityResult({ moveType, typeMultiplier: rawTypeMultiplier, move, defender, defenderTypes, defenderState, suppressDefenderAbility, groundedTarget });
  const itemImmunity = abilityImmunity ? null : itemImmunityResult({ moveType, move, defenderState, groundedTarget });
  const teraShell = teraShellTypeMultiplier(rawTypeMultiplier, defenderState, suppressDefenderAbility);
  const typeMultiplier = abilityImmunity || itemImmunity ? 0 : teraShell ?? rawTypeMultiplier;
  ctx.typeMultiplier = typeMultiplier;
  const effectiveCritical = (critical || alwaysCritical) &&
    (suppressDefenderAbility || !hasAnyAbility(defenderState, ["battlearmor", "shellarmor"]));
  const priorityBlock = abilityImmunity || itemImmunity ? null : priorityBlockResult({
    move,
    attacker,
    attackerState,
    defender,
    defenderState,
    field: effectiveField,
    suppressAttackerAbility,
    suppressDefenderAbility,
  });
  if (priorityBlock) {
    const rolls = DAMAGE_ROLLS.map(() => 0);
    return {
      supported: true,
      rolls,
      minDamage: 0,
      maxDamage: 0,
      minPercent: 0,
      maxPercent: 0,
      defenderHp: defenderMaxHp,
      defenderCurrentHp,
      distribution: [{ damage: 0, chance: 1 }],
      typeMultiplier,
      critical: effectiveCritical,
      priorityBlock,
      ko: koSummaryForRolls(rolls, defenderCurrentHp),
      notes: [
        `Priority move blocked by ${priorityBlock.label}`,
        ...fieldNotes(effectiveField, attackerState, defenderState),
        ...teraNotes(attackerState, defenderState),
      ].filter(Boolean),
    };
  }
  if (typeMultiplier === 0) {
    const rolls = DAMAGE_ROLLS.map(() => 0);
    return {
      supported: true,
      rolls,
      minDamage: 0,
      maxDamage: 0,
      minPercent: 0,
      maxPercent: 0,
      defenderHp: defenderMaxHp,
      defenderCurrentHp,
      distribution: [{ damage: 0, chance: 1 }],
      typeMultiplier,
      critical: effectiveCritical,
      ko: koSummaryForRolls(rolls, defenderCurrentHp),
      notes: [
        abilityImmunity ? "Immune (ability)" : itemImmunity ? "Immune (item)" : "Immune",
        abilityImmunity?.label,
        itemImmunity?.label,
        ...fieldNotes(effectiveField, attackerState, defenderState),
        ...teraNotes(attackerState, defenderState),
        attackerTypeChange.note,
      ].filter(Boolean),
    };
  }

  const iceFaceActive = !suppressDefenderAbility && move.category === "Physical" &&
    hasAbility(defenderState, "iceface") && defenderState.iceFaceIntact !== false;
  const disguiseActive = !iceFaceActive && isDisguiseActive(defender, defenderState, abilityBroken);
  // Ice Face takes no damage from the first hit; Disguise takes 1/8 of its max HP instead.
  const firstHitOverride = iceFaceActive ? 0 : disguiseActive ? Math.max(1, Math.floor(defenderMaxHp / 8)) : null;
  const firstHitNote = iceFaceActive
    ? "Ice Face intact (first hit negated)"
    : disguiseActive ? "Disguise intact (first hit deals 1/8 max HP)" : null;
  // Sturdy and Focus Sash leave 1 HP from full; the first hit of a use is capped, later hits are not.
  const endureSource = firstHitEndureSource(defenderCurrentHp, defenderMaxHp, defenderState, suppressDefenderAbility);
  const endureActive = endureSource !== null;

  const fixedDamage = fixedDamageValue(ctx);
  if (fixedDamage !== null) {
    const rawDamage = Math.max(0, fixedDamage);
    const damage = firstHitOverride ?? rawDamage;
    const rolls = DAMAGE_ROLLS.map(() => damage);
    const baseDistribution = [{ damage: rawDamage, chance: 1 }];
    const firstDistribution = [{
      damage: firstHitOverride ?? (endureActive ? Math.min(rawDamage, defenderMaxHp - 1) : rawDamage),
      chance: 1,
    }];
    const endureText = endureActive && firstHitOverride === null && rawDamage >= defenderMaxHp
      ? endureSurvivalKo(endureSource)
      : null;
    const recalculatedKo = moveEffect(moveId).recalculatesFixedDamage
      ? koSummaryForRecalculatedFixedDamage(ctx, firstDistribution[0].damage)
      : null;
    const fixedRecovery = endureText
      ? null
      : defenderRecovery({ defender, defenderState, defenderTypes, defenderMaxHp, defenderCurrentHp, field: effectiveField, suppressDefenderAbility, attackerState, suppressAttackerAbility });
    let fixedKo = endureText ?? recalculatedKo ??
      koSummaryForRolls(rolls, defenderCurrentHp, baseDistribution, firstDistribution, fixedRecovery);
    if (fixedRecovery && !endureText && !recalculatedKo && fixedKo.hits !== 1) {
      fixedKo = { ...fixedKo, text: `${fixedKo.text} after ${fixedRecovery.labels.join(" and ")} recovery` };
    }
    return {
      supported: true,
      rolls,
      minDamage: damage,
      maxDamage: damage,
      minPercent: percent(damage, defenderMaxHp),
      maxPercent: percent(damage, defenderMaxHp),
      distribution: firstDistribution,
      defenderHp: defenderMaxHp,
      defenderCurrentHp,
      typeMultiplier,
      critical: effectiveCritical,
      ko: fixedKo,
      notes: [
        "Fixed damage",
        firstHitNote,
        stanceChange.note,
        megaSolActive ? "Mega Sol treats this move as Sunny Day" : null,
        ...fieldNotes(effectiveField, attackerState, defenderState),
        moveEffect(moveId).note?.(ctx),
        ...teraNotes(attackerState, defenderState),
        attackerTypeChange.note,
      ].filter(Boolean),
      repeatDistribution: baseDistribution,
      // Sturdy/Focus Sash cap ("fullHp") or Disguise/Ice Face ("form"); see the main return.
      firstHitEffects: firstHitOverride !== null ? ["form"] : endureActive ? ["fullHp"] : [],
      recovers: Boolean(fixedRecovery),
      pinchHeal: fixedRecovery?.pinchHeal ?? 0,
    };
  }

  const dynamicPower = effectiveMovePower(ctx);
  if (dynamicPower === null) {
    let reason = "Natural Gift requires a held Berry.";
    if (moveId === "fling") reason = "Fling requires a held item with fling power data.";
    if (moveId === "spitup") reason = "Spit Up fails without Stockpile.";
    if (USER_TARGET_WEIGHT_POWER_MOVE_IDS.has(moveId)) {
      reason = `${move.name} requires attacker and defender weights.`;
    } else if (TARGET_WEIGHT_POWER_MOVE_IDS.has(moveId)) {
      reason = `${move.name} requires defender weight.`;
    }
    return { supported: false, reason };
  }
  let isPhysical = move.category === "Physical";
  let attackStat = move.overrideOffensiveStat ?? (isPhysical ? "atk" : "spa");
  let defenseStat = move.overrideDefensiveStat ?? (isPhysical ? "def" : "spd");
  const attackerHasUnaware = !suppressAttackerAbility && hasAbility(attackerState, "unaware");
  const defenderHasUnaware = !suppressDefenderAbility && hasAbility(defenderState, "unaware");
  const offensiveStatHandler = moveEffect(moveId).offensiveStat;
  if (offensiveStatHandler) {
    ctx.physicalAttack = calculatePokemonStat(attacker, attackerState, "atk", {
      ignoreStage: defenderHasUnaware,
      stagePolicy: criticalStagePolicy("attack", effectiveCritical),
    });
    ctx.specialAttack = calculatePokemonStat(attacker, attackerState, "spa", {
      ignoreStage: defenderHasUnaware,
      stagePolicy: criticalStagePolicy("attack", effectiveCritical),
    });
    attackStat = offensiveStatHandler(ctx);
    isPhysical = attackStat === "atk";
    defenseStat = isPhysical ? "def" : "spd";
  }
  const attackSource = move.overrideOffensivePokemon === "target"
    ? { pokemon: defender, state: defenderState }
    : { pokemon: attacker, state: attackerState };
  // Showdown reads attack boosts through the move user's ModifyBoost event, so only the target's
  // Unaware ignores them — including Foul Play, where the boosts are the target's own.
  const attackIgnoresStage = defenderHasUnaware;
  const attack = calculatePokemonStat(attackSource.pokemon, attackSource.state, attackStat, {
    ignoreStage: attackIgnoresStage,
    stagePolicy: criticalStagePolicy("attack", effectiveCritical),
  });
  const baseDefense = calculatePokemonStat(defender, defenderState, defenseStat, {
    ignoreStage: move.ignoreDefensive || attackerHasUnaware,
    stagePolicy: criticalStagePolicy("defense", effectiveCritical),
  });
  const sandstormSpDefenseBoost = hasSandstormSpDefenseBoost(defender, defenderState, defenseStat, effectiveField, defenderTypes);
  const snowDefenseBoost = hasSnowDefenseBoost(defender, defenderState, defenseStat, effectiveField, defenderTypes);
  const defense = sandstormSpDefenseBoost || snowDefenseBoost ? Math.floor(baseDefense * 1.5) : baseDefense;
  const notes = [
    ...fieldNotes(effectiveField, attackerState, defenderState),
    ...forecastNotes(attacker, attackerState, attackerTypes, suppressAttackerAbility),
    ...forecastNotes(defender, defenderState, defenderTypes, suppressDefenderAbility),
    ...teraNotes(attackerState, defenderState),
    attackerTypeChange.note,
  ];
  if (chargeBoost.note) notes.push(chargeBoost.note);
  if (firstHitNote) notes.push(firstHitNote);
  if (stanceChange.note) notes.push(stanceChange.note);
  if (megaSolActive) notes.push("Mega Sol treats this move as Sunny Day");
  if (teraShell !== null) notes.push("Tera Shell");
  if (abilityBroken && attackerAbilitySuppressesDefenderAbility(attackerState, suppressAttackerAbility)) notes.push(attackerState.ability.name);
  if (attackerHasUnaware || defenderHasUnaware) notes.push("Unaware");
  if (sandstormSpDefenseBoost) notes.push("Sandstorm Rock SpD boost");
  if (snowDefenseBoost) notes.push("Snow Ice Def boost");
  if (moveType !== move.type) notes.push(`${move.name} is ${moveType} type`);
  const moveNote = moveEffect(moveId).note?.(ctx);
  if (moveNote) notes.push(moveNote);
  let power = dynamicPower ?? move.basePower;
  if (teraPowerFloorApplies({ move, moveType, attackerState, power, hasPowerCallback: dynamicPower !== undefined })) {
    power = 60;
    notes.push(`Tera ${moveType} raises ${move.name} to 60 power`);
  }
  ctx.power = power;
  if (dynamicPower !== undefined) {
    notes.push(`${move.name} power ${dynamicPower}`);
  } else if (HISTORY_BASE_POWER_MOVE_IDS.has(moveId) || UNAVAILABLE_CONTEXT_BASE_POWER_MOVE_IDS.has(moveId)) {
    notes.push(`${move.name} baseline power ${move.basePower}`);
  } else if (TARGET_WEIGHT_POWER_MOVE_IDS.has(moveId)) {
    notes.push(`${move.name} power ${power}`);
  }
  const attackModifiers = [];
  const defenseModifiers = [];
  const powerModifiers = [];
  const weatherModifiers = [];
  const finalModifiers = [];
  let hitDamageModifiers = null;
  let stab = stabMultiplier(attackerTypes, attackerState, moveType);
  if (pledgeCombo && isPledgeMove(move)) {
    stab = Math.max(stab, 1.5);
    notes.push("Pledge combo STAB");
  }

  let hitCounts = hitCountRange(ctx);
  ctx.hitCountRange = hitCounts;
  const moveTarget = moveEffect(moveId).target?.(ctx) ?? move.target;
  const spreadHit =
    battleFormat === "doubles" && SPREAD_MOVE_TARGETS.has(moveTarget) && !moveOptions.singleTarget
    // A Dondozo with a commanding Tatsugiri inside is the only target a spread move can hit.
    && !defenderState?.commanded;
  const hasExplicitHitCount = moveOptions.hitCount !== null && moveOptions.hitCount !== undefined;
  const selectedHitCount = Number(moveOptions.hitCount);
  const modifiers = collectModifiers({
    ...ctx,
    typeMultiplier,
    moveType,
    attackStat,
    defenseStat,
    isPhysical,
    critical: effectiveCritical,
    spreadHit,
  });
  for (const modifier of modifiers) {
    if (modifier.kind === "hits" && hasExplicitHitCount && Number.isFinite(selectedHitCount)) continue;
    notes.push(modifier.label);
    if (modifier.kind === "attack") attackModifiers.push(chainValue(modifier));
    if (modifier.kind === "defense") defenseModifiers.push(chainValue(modifier));
    if (modifier.kind === "power") powerModifiers.push(chainValue(modifier));
    if (modifier.kind === "weather") weatherModifiers.push(chainValue(modifier));
    if (modifier.kind === "damage") finalModifiers.push(modifier);
    if (modifier.kind === "stab") stab = modifier.value;
    if (modifier.kind === "hits") hitCounts = applyHitCountOverride(hitCounts, modifier.value);
    if (modifier.kind === "hitDamageModifiers") hitDamageModifiers = modifier.value;
  }

  if (hasExplicitHitCount && Number.isFinite(selectedHitCount)) {
    const count = Math.max(hitCounts.min, Math.min(hitCounts.max, Math.trunc(selectedHitCount)));
    hitCounts = { min: count, max: count };
  }

  const baseHitPowers = successiveHitBasePowers(ctx);
  const successiveHits = baseHitPowers.length > 1;
  const defaultHits = moveEffect(moveId).defaultHits;
  if (!hasExplicitHitCount && Number.isInteger(defaultHits)) hitCounts = { min: defaultHits, max: defaultHits };
  // Parental Bond: the child hit repeats the move at full power and quarters its base damage.
  const perHitDamageModifiers = hitDamageModifiers && baseHitPowers.length === 1 && hitCounts.min === 1 && hitCounts.max === 1
    ? hitDamageModifiers
    : null;
  const powerChain = chainModifiers(powerModifiers);
  const scaledHitPowers = perHitDamageModifiers ? perHitDamageModifiers.map(() => baseHitPowers[0]) : baseHitPowers;
  const hitPowers = (successiveHits ? scaledHitPowers.slice(0, hitCounts.max) : scaledHitPowers)
    .map((hitPower) => applyPowerModifiers(hitPower, powerChain));
  if (perHitDamageModifiers) {
    notes.push(`${move.name} hits ${hitPowers.length} times (child hit ×${perHitDamageModifiers[1] / 4096})`);
  } else if (hitPowers.length > 1) notes.push(`${move.name} hits ${hitPowers.length} times at ${hitPowers.join("/")}`);
  else if (baseHitPowers.length > 1) notes.push(`${move.name} hits 1 time at ${hitPowers[0]}`);
  power = hitPowers[0];
  const modifiedAttack = Math.max(1, applyModifier(attack, chainModifiers(attackModifiers)));
  const modifiedDefense = Math.max(1, applyModifier(defense, chainModifiers(defenseModifiers)));
  if (effectiveCritical && !suppressAttackerAbility && hasAbility(attackerState, "sniper")) {
    finalModifiers.push({ kind: "damage", value: 1.5, order: 15, label: "Sniper" });
    notes.push("Sniper");
  }
  const burned =
    attackerState.status === "burn" && isPhysical &&
      (suppressAttackerAbility || !hasAbility(attackerState, "guts")) && !moveEffect(moveId).ignoreBurn;
  const sourceDamageMultiplier = moveEffect(moveId).sourceDamageMultiplier?.(ctx) ?? 1;
  if (sourceDamageMultiplier !== 1) {
    notes.push(`${move.name} target-state damage ×${sourceDamageMultiplier}`);
    finalModifiers.push({ kind: "damage", value: sourceDamageMultiplier, order: 5 });
  }
  if (spreadHit) notes.push("Doubles spread move");
  else if (battleFormat === "doubles" && SPREAD_MOVE_TARGETS.has(moveTarget) && defenderState?.commanded) {
    notes.push("Commander: only target");
  }
  if (!successiveHits && hitPowers.length === 1 &&
    (hitCounts.min > 1 || hitCounts.max > 1 || (hasExplicitHitCount && ctx.hitCountRange.max > 1))) {
    notes.push(hitCounts.min === hitCounts.max
      ? `${move.name} hits ${hitCounts.max} ${hitCounts.max === 1 ? "time" : "times"}`
      : `${move.name} hits ${hitCounts.min}-${hitCounts.max} times`);
  }

  // Showdown's modifyDamage order: base → spread → Parental Bond child → weather → crit →
  // random roll → STAB → type → burn → chained final modifiers, each step rounded.
  const weatherChain = chainModifiers(weatherModifiers);
  const stabModifier = Math.round(stab * 4096);
  const orderedFinalModifiers = [...finalModifiers]
    .sort((a, b) => (a.order ?? DEFAULT_FINAL_MODIFIER_ORDER) - (b.order ?? DEFAULT_FINAL_MODIFIER_ORDER));
  // The first hit's final chain with only the first-hit effects in `groups` ("fullHp" for
  // Multiscale/Shadow Shield, "item" for a resist berry) still active.
  const finalChainWith = (groups) => chainModifiers(orderedFinalModifiers
    .filter((modifier) => !modifier.firstHitOnly || groups.includes(modifier.firstHitEffect))
    .map(chainValue));
  const firstHitFinalChain = chainModifiers(orderedFinalModifiers.map(chainValue));
  const laterHitFinalChain = finalChainWith([]);
  const firstHitDiffers = firstHitFinalChain !== laterHitFinalChain;

  const damageForHit = (hitPower, roll, hitIndex = 0, firstChain = firstHitFinalChain) => {
    let hitDamage = baseDamageForPower(hitPower, modifiedAttack, modifiedDefense);
    if (spreadHit) hitDamage = applyModifier(hitDamage, SPREAD_MODIFIER);
    if (perHitDamageModifiers) hitDamage = applyModifier(hitDamage, perHitDamageModifiers[hitIndex] ?? 4096);
    hitDamage = applyModifier(hitDamage, weatherChain);
    if (effectiveCritical) hitDamage = Math.floor(hitDamage * 1.5);
    hitDamage = Math.floor(hitDamage * roll / 100);
    hitDamage = applyModifier(hitDamage, stabModifier);
    hitDamage = Math.floor(hitDamage * typeMultiplier);
    if (burned) hitDamage = Math.floor(hitDamage / 2);
    hitDamage = applyModifier(hitDamage, hitIndex === 0 ? firstChain : laterHitFinalChain);
    return Math.max(1, hitDamage);
  };
  const damageForRollCount = (roll, hitCount, firstHitDamage = null) => {
    const powers = successiveHits
      ? hitPowers.slice(0, hitCount)
      : hitPowers.length > 1 ? hitPowers : Array.from({ length: hitCount }, () => hitPowers[0]);
    return powers.reduce((total, hitPower, index) =>
      total + (firstHitDamage !== null && index === 0 ? firstHitDamage : damageForHit(hitPower, roll, index)), 0);
  };
  const minHitRolls = DAMAGE_ROLLS.map((roll) => damageForRollCount(roll, hitCounts.min, firstHitOverride));
  const maxHitRolls = DAMAGE_ROLLS.map((roll) => damageForRollCount(roll, hitCounts.max, firstHitOverride));
  // One use of the move: a weighted mixture over hit counts, each hit an independent roll.
  const hitWeights = hitCountWeights(move, ctx.hitCountRange, hitCounts);
  const accuracyChained = hitWeights.length > 1 && hitCountsAreAccuracyChained(move, hitCounts);
  if (accuracyChained) {
    notes.push(`${move.name} hit count assumes ${multiAccuracyPercent(move)}% accuracy for each hit after the first`);
  }
  const moveDistribution = (options) => mixHitCountDistributions(hitWeights.map(({ hits, chance }) => ({
    chance,
    distribution: fullMoveDistribution(successiveHits ? hitPowers.slice(0, hits) : hitPowers, hits, damageForHit, options),
  })));
  const baseRollDistribution = moveDistribution({ firstChain: laterHitFinalChain });
  // Which first-hit effects this use triggers, so callers adding hits from several moves
  // (src/engine/combined-damage.js) know what an earlier hit spent: "fullHp" needs the target
  // at full HP (Multiscale, Shadow Shield, Sturdy, Focus Sash), "item" is a resist berry and
  // "form" is Disguise or Ice Face.
  const hasFirstHitModifier = (group) =>
    orderedFinalModifiers.some((modifier) => modifier.firstHitOnly && modifier.firstHitEffect === group);
  const firstHitEffects = [
    ...(endureActive || hasFirstHitModifier("fullHp") ? ["fullHp"] : []),
    ...(hasFirstHitModifier("item") ? ["item"] : []),
    ...(firstHitOverride !== null ? ["form"] : []),
  ];
  const distributionWith = (groups) => moveDistribution({
    firstHitDamage: groups.includes("form") ? firstHitOverride : null,
    firstHitCap: endureActive && groups.includes("fullHp") ? defenderMaxHp - 1 : null,
    firstChain: finalChainWith(groups),
  });
  const firstRollDistribution = firstHitOverride !== null || endureActive || firstHitDiffers
    ? distributionWith(firstHitEffects)
    : baseRollDistribution;
  // With two or more effects, the first hit's damage for each partial set still active
  // (keys are the groups joined by "+", in firstHitEffects order).
  const firstHitDistributions = firstHitEffects.length > 1
    ? Object.fromEntries(effectSubsets(firstHitEffects)
      .map((groups) => [groups.join("+"), sortedDistribution(distributionWith(groups))]))
    : null;
  const rolls = hitCounts.min === hitCounts.max && hitCounts.min > 1
    ? firstRollDistribution.map(({ damage }) => damage)
    : hitCounts.min === hitCounts.max
      ? minHitRolls
      : [minHitRolls[0], ...maxHitRolls.slice(1)];
  const maxActualHitCount = successiveHits ? hitCounts.max : hitPowers.length > 1 ? hitPowers.length : hitCounts.max;
  const endureAffectsKo = endureActive && maxActualHitCount === 1 && Math.max(...minHitRolls) >= defenderMaxHp;
  const endureText = endureAffectsKo && Math.min(...minHitRolls) >= defenderMaxHp
    ? endureSurvivalKo(endureSource)
    : null;
  const recovery = endureText
    ? null
    : defenderRecovery({ defender, defenderState, defenderTypes, defenderMaxHp, defenderCurrentHp, field: effectiveField, suppressDefenderAbility, attackerState, suppressAttackerAbility });
  let ko = endureText ??
    koSummaryForRolls(rolls, defenderCurrentHp, baseRollDistribution, firstRollDistribution, recovery);
  if (endureAffectsKo && !endureText) {
    ko = { ...ko, text: `${ko.text} (${endureSource})` };
  }
  if (recovery && ko.hits !== 1) {
    ko = { ...ko, text: `${ko.text} after ${recovery.labels.join(" and ")} recovery` };
  }

  return {
    supported: true,
    rolls,
    minDamage: Math.min(...rolls),
    maxDamage: Math.max(...rolls),
    minPercent: percent(Math.min(...rolls), defenderMaxHp),
    maxPercent: percent(Math.max(...rolls), defenderMaxHp),
    // Weighted damage of this use of the move (all hits, first-hit effects such as Multiscale,
    // Sturdy and Ice Face included; variable hit counts weighted as Showdown samples them).
    // `rolls` stays the per-roll display list; for multi-hit moves it is not a set of equally
    // likely outcomes, and for variable hit counts it spans the fewest to the most hits.
    distribution: sortedDistribution(firstRollDistribution),
    defenderHp: defenderMaxHp,
    defenderCurrentHp,
    typeMultiplier,
    attackStat,
    defenseStat,
    critical: effectiveCritical,
    ko,
    notes,
    // Weighted damage of a later use at the same stages, without first-hit effects such as
    // resist berries, Multiscale, Sturdy or Ice Face (equal to `distribution` when none apply).
    repeatDistribution: sortedDistribution(baseRollDistribution),
    firstHitEffects,
    ...(firstHitDistributions ? { firstHitDistributions } : {}),
    // Whether the KO chances include healing between uses (Leftovers, Black Sludge, Grassy
    // Terrain, Sitrus Berry), so later uses do not simply add up.
    recovers: Boolean(recovery),
    // Sitrus Berry heal once a hit leaves the target at half HP or less (0 when it can't apply),
    // for callers that add hits from several attackers (src/engine/combined-damage.js).
    pinchHeal: recovery?.pinchHeal ?? 0,
    // For moves that raise the user's stats first (Electro Shot): the stages this hit used.
    ...(chargeBoost.applies ? { attackerStages: attackerState.stages } : {}),
  };
}

function sortedDistribution(distribution) {
  return [...distribution].sort((a, b) => a.damage - b.damage);
}

/**
 * Probability that the target is left with HP after one use of the move. Uses the weighted
 * `distribution` when available and falls back to treating `rolls` as equally likely.
 */
export function survivalChance(result, targetHp = result?.defenderCurrentHp) {
  if (!result?.supported) return null;
  const distribution = Array.isArray(result.distribution) && result.distribution.length > 0
    ? result.distribution
    : (result.rolls ?? []).map((damage) => ({ damage, chance: 1 / result.rolls.length }));
  const chance = distribution
    .filter(({ damage }) => damage < targetHp)
    .reduce((sum, { chance: weight }) => sum + weight, 0);
  return chance >= 1 - Number.EPSILON ? 1 : chance;
}

// Stance Change puts Aegislash in Blade Forme before every attack, and the ability cannot be
// suppressed. Blade Forme mirrors Shield Forme's stats (Atk/SpA and Def/SpD swap), so the
// attacker's offensive stats come from Blade Forme even when the set names Shield Forme.
function stanceChangeAttacker(attacker, attackerState) {
  if (!hasAbility(attackerState, "stancechange") || normalizeId(attacker.id ?? attacker.name) !== "aegislash") {
    return { attacker, note: null };
  }
  const { hp, atk, def, spa, spd, spe } = attacker.baseStats;
  return {
    attacker: {
      ...attacker,
      id: "aegislashblade",
      name: "Aegislash-Blade",
      baseStats: { hp, atk: def, def: atk, spa: spd, spd: spa, spe },
    },
    note: "Stance Change: attacks in Blade Forme",
  };
}

// Disguise (Mimikyu only, not Busted Form) blocks the first hit and costs 1/8 max HP instead.
// It cannot be suppressed by Neutralizing Gas, but Mold Breaker-style effects bypass it.
function isDisguiseActive(defender, defenderState, abilityBroken) {
  return !abilityBroken && hasAbility(defenderState, "disguise") &&
    normalizeId(defender.id ?? defender.name) === "mimikyu" && defenderState.disguiseIntact !== false;
}

function abilityImmunityResult({ moveType, typeMultiplier, move, defender, defenderTypes, defenderState, suppressDefenderAbility, groundedTarget = false }) {
  if (suppressDefenderAbility) return null;
  const abilityId = normalizeId(defenderState.ability?.id ?? defenderState.ability?.name);
  const abilityName = defenderState.ability?.name ?? defenderState.ability?.id;
  const moveId = normalizeId(move?.id ?? move?.name);
  const types = defenderTypes ?? (defenderState.teraType ? [defenderState.teraType] : defender?.types ?? []);
  if (LEVITATE_ABILITIES.has(abilityId) && moveType === "Ground" && !groundedTarget && !types.includes("Flying") && !["smackdown", "thousandarrows"].includes(moveId)) {
    return { label: abilityName };
  }
  if (abilityId === "flashfire" && moveType === "Fire") return { label: abilityName };
  if (abilityId === "eartheater" && moveType === "Ground") return { label: abilityName };
  if (abilityId === "bulletproof" && move?.flags?.bullet) return { label: abilityName };
  if (abilityId === "soundproof" && move?.flags?.sound) return { label: abilityName };
  if (["voltabsorb", "motordrive", "lightningrod"].includes(abilityId) && moveType === "Electric") {
    return { label: abilityName };
  }
  if (["waterabsorb", "stormdrain"].includes(abilityId) && moveType === "Water") {
    return { label: abilityName };
  }
  if (abilityId === "dryskin" && moveType === "Water") return { label: abilityName };
  if (abilityId === "sapsipper" && moveType === "Grass") return { label: abilityName };
  if (abilityId === "wellbakedbody" && moveType === "Fire") return { label: abilityName };
  if (abilityId === "wonderguard" && typeMultiplier <= 1) return { label: abilityName };
  return null;
}

// Moves with raised priority (after Prankster, Gale Wings, Triage and Grassy Glide) fail against
// a grounded target in Psychic Terrain and against a Dazzling, Queenly Majesty or Armor Tail
// holder (Mold Breaker bypasses the abilities). Showdown checks the priority the move actually
// has, and a target's Levitate does not keep it airborne while Mold Breaker is active.
const PRIORITY_BLOCKING_ABILITIES = new Set(["dazzling", "queenlymajesty", "armortail"]);

function priorityBlockResult({ move, attacker, attackerState, defender, defenderState, field, suppressAttackerAbility, suppressDefenderAbility }) {
  if (move?.target === "self") return null;
  const priority = effectivePriority(move, { ...attackerState, pokemon: attackerState.pokemon ?? attacker }, field, {
    suppressAbility: suppressAttackerAbility,
  });
  if (!(priority > 0)) return null;
  const abilityId = normalizeId(defenderState.ability?.id ?? defenderState.ability?.name);
  if (!suppressDefenderAbility && PRIORITY_BLOCKING_ABILITIES.has(abilityId)) {
    return { kind: "ability", label: defenderState.ability?.name ?? defenderState.ability?.id };
  }
  const groundState = suppressDefenderAbility ? { ...defenderState, ability: null } : defenderState;
  if (normalizeId(field.terrain) === "psychicterrain" && isGrounded(defender, groundState, field)) {
    return { kind: "terrain", label: "Psychic Terrain" };
  }
  return null;
}

// Item immunities are not ability effects, so Mold Breaker and Neutralizing Gas do not bypass them.
function itemImmunityResult({ moveType, move, defenderState, groundedTarget }) {
  const itemId = normalizeId(defenderState.item?.id ?? defenderState.item?.name);
  const moveId = normalizeId(move?.id ?? move?.name);
  if (itemId === "airballoon" && moveType === "Ground" && !groundedTarget && moveId !== "thousandarrows") {
    return { label: defenderState.item?.name ?? "Air Balloon" };
  }
  return null;
}

// End-of-turn and pinch-berry healing the defender gets between hits (Leftovers, Black Sludge,
// Grassy Terrain, Sitrus Berry). Applied after each full move use in the KO calculation.
function defenderRecovery({ defender, defenderState, defenderTypes, defenderMaxHp, defenderCurrentHp, field, suppressDefenderAbility, attackerState, suppressAttackerAbility }) {
  const itemId = normalizeId(defenderState.item?.id ?? defenderState.item?.name);
  const itemName = defenderState.item?.name ?? defenderState.item?.id;
  const labels = [];
  let perTurn = 0;
  const sixteenth = Math.max(1, Math.floor(defenderMaxHp / 16));
  if (itemId === "leftovers" || (itemId === "blacksludge" && defenderTypes.includes("Poison"))) {
    perTurn += sixteenth;
    labels.push(itemName);
  }
  if (normalizeId(field.terrain) === "grassyterrain" && isGrounded(defender, defenderState, field)) {
    perTurn += sixteenth;
    labels.push("Grassy Terrain");
  }
  let pinchHeal = 0;
  const berriesBlocked = !suppressAttackerAbility && hasAnyAbility(attackerState, ["unnerve", "asoneglastrier", "asonespectrier"]);
  if (itemId === "sitrusberry" && !berriesBlocked && defenderCurrentHp > defenderMaxHp / 2) {
    const ripen = !suppressDefenderAbility && hasAbility(defenderState, "ripen");
    pinchHeal = Math.floor(defenderMaxHp / 4) * (ripen ? 2 : 1);
    labels.push(itemName);
  }
  if (!perTurn && !pinchHeal) return null;
  return { maxHp: defenderMaxHp, perTurn, pinchHeal, labels };
}

function teraShellTypeMultiplier(typeMultiplier, defenderState, suppressDefenderAbility) {
  if (suppressDefenderAbility || !hasAbility(defenderState, "terashell")) return null;
  if (Number(defenderState.currentHpFraction ?? 1) !== 1 || typeMultiplier <= 1) return null;
  return 0.5;
}

// "Sturdy" or "Focus Sash" when the defender is at full HP and one would leave it at 1 HP.
// Mold Breaker skips Sturdy but not Focus Sash; a consumed item is gone.
function firstHitEndureSource(defenderCurrentHp, defenderMaxHp, defenderState, suppressDefenderAbility) {
  if (defenderCurrentHp !== defenderMaxHp) return null;
  if (!suppressDefenderAbility && hasAbility(defenderState, "sturdy")) return "Sturdy";
  const itemId = normalizeId(defenderState.item?.id ?? defenderState.item?.name);
  if (itemId === "focussash" && !defenderState.itemConsumed) return "Focus Sash";
  return null;
}

// Every roll would OHKO, Sturdy or Focus Sash leaves 1 HP, and the next hit KOs.
function endureSurvivalKo(source = "Sturdy") {
  return {
    hits: null,
    chance: 0,
    text: `survives with ${source} at full HP`,
    chances: [{ hits: 1, chance: 0 }, { hits: 2, chance: 1 }],
  };
}

function koSummaryForRolls(rolls, targetHp, rollDistribution, firstRollDistribution, recovery = null) {
  const chances = koChance({ rolls, rollDistribution, firstRollDistribution, targetHp, recovery });
  const firstKo = chances.find(({ chance }) => chance > 0);
  return {
    hits: firstKo?.hits ?? null,
    chance: firstKo?.chance ?? 0,
    text: koText(chances),
    // Cumulative KO chance per hit count (up to 5 hits), for callers that need more than the first KO.
    chances,
  };
}

function koSummaryForRecalculatedFixedDamage(ctx, firstDamage, maxHits = 5) {
  let remainingHp = ctx.defenderHp;
  const chances = [];
  for (let hits = 1; hits <= maxHits; hits += 1) {
    const damage = hits === 1
      ? firstDamage
      : Math.max(0, fixedDamageValue({ ...ctx, defenderHp: remainingHp }));
    remainingHp = Math.max(0, remainingHp - damage);
    chances.push({ hits, chance: remainingHp === 0 ? 1 : 0 });
    if (remainingHp === 0) break;
  }
  const firstKo = chances.find(({ chance }) => chance > 0);
  return {
    hits: firstKo?.hits ?? null,
    chance: firstKo?.chance ?? 0,
    text: koText(chances),
    chances,
  };
}

// Showdown (gen 5+) samples 2-5 hit moves from [2×7, 3×7, 4×3, 5×3] out of 20.
const STANDARD_MULTIHIT_WEIGHTS = [
  { hits: 2, chance: 0.35 },
  { hits: 3, chance: 0.35 },
  { hits: 4, chance: 0.15 },
  { hits: 5, chance: 0.15 },
];

/**
 * Probability of each hit count for one use of the move, given the resolved hit-count range.
 * - Unmodified 2-5 hit moves: 35/35/15/15 (Showdown's sample table).
 * - Loaded Dice on a 2-5 hit move (range 4-5): Showdown rerolls 2-3 to 4 or 5, so 50/50.
 * - Population Bomb (multiaccuracy, range 1-10): every hit after the first checks accuracy
 *   and the move stops at the first miss; the damage calc assumes the first hit lands.
 * - Loaded Dice on Population Bomb (range 4-10): uniform, as Showdown's 10 - random(7).
 * - Skill Link / explicit hit counts collapse the range to one count.
 * Any other range falls back to uniform weights.
 */
export function hitCountWeights(move, baseRange, hitCounts) {
  const { min, max } = hitCounts;
  if (min === max) return [{ hits: min, chance: 1 }];
  if (baseRange?.min === 2 && baseRange?.max === 5 && min === 2 && max === 5) return STANDARD_MULTIHIT_WEIGHTS;
  if (hitCountsAreAccuracyChained(move, hitCounts)) {
    const accuracy = multiAccuracyPercent(move) / 100;
    return Array.from({ length: max - min + 1 }, (_, index) => {
      const hits = min + index;
      return { hits, chance: hits === max ? accuracy ** (hits - 1) : accuracy ** (hits - 1) * (1 - accuracy) };
    }).filter(({ chance }) => chance > 0);
  }
  return Array.from({ length: max - min + 1 }, (_, index) => ({ hits: min + index, chance: 1 / (max - min + 1) }));
}

function hitCountsAreAccuracyChained(move, hitCounts) {
  return Boolean(move?.multiaccuracy) && hitCounts.min === 1 && hitCounts.max > 1;
}

function multiAccuracyPercent(move) {
  const accuracy = Number(move?.accuracy);
  if (move?.accuracy === true || !Number.isFinite(accuracy)) return 100;
  return Math.max(0, Math.min(100, accuracy));
}

function mixHitCountDistributions(weighted) {
  if (weighted.length === 1 && weighted[0].chance === 1) return weighted[0].distribution;
  const totals = new Map();
  for (const { chance: weight, distribution } of weighted) {
    for (const { damage, chance } of distribution) totals.set(damage, (totals.get(damage) ?? 0) + weight * chance);
  }
  return [...totals].map(([damage, chance]) => ({ damage, chance }));
}

// Every non-empty proper subset of `groups`, each in the same order as `groups`.
function effectSubsets(groups) {
  const subsets = [];
  for (let mask = 1; mask < (1 << groups.length) - 1; mask += 1) {
    subsets.push(groups.filter((_, index) => mask & (1 << index)));
  }
  return subsets;
}

function fullMoveDistribution(hitPowers, hitCount, damageForHit, { firstHitDamage = null, firstHitCap = null, firstChain } = {}) {
  const powers = hitPowers.length > 1
    ? hitPowers
    : Array.from({ length: hitCount }, () => hitPowers[0]);
  return convolveDistributions(powers.map((power, index) => DAMAGE_ROLLS.map((roll) => ({
    damage: firstHitDamage !== null && index === 0
      ? firstHitDamage
      : index === 0 && Number.isFinite(firstHitCap)
        ? Math.min(damageForHit(power, roll, index, firstChain), firstHitCap)
        : damageForHit(power, roll, index, firstChain),
    chance: 1 / DAMAGE_ROLLS.length,
  }))));
}

function stabMultiplier(attackerTypes, attackerState, moveType) {
  const teraType = attackerState.teraType;
  const originalType = attackerTypes.includes(moveType);
  if (!teraType) return originalType ? 1.5 : 1;
  if (moveType === teraType) return originalType ? 2 : 1.5;
  return originalType ? 1.5 : 1;
}

function effectivePokemonTypes(pokemon, state, field, suppressAbility, { moveType, activateTypeChange = false } = {}) {
  // The attacker's pre-Tera types are still needed by the special Tera STAB rules;
  // defender Tera typing is selected by calculateDamage before this helper runs.
  if (state?.teraType) return pokemon.types ?? [];
  if (state?.soaked) return ["Water"];
  if (state?.typeChangeUsed && state?.typeChangeType) return [state.typeChangeType];
  if (
    activateTypeChange &&
    moveType &&
    !suppressAbility &&
    !state?.teraType &&
    !state?.typeChangeUsed &&
    TYPE_CHANGE_ABILITIES.has(normalizeId(state?.ability?.id ?? state?.ability?.name))
  ) return [moveType];
  if (!suppressAbility && hasAbility(state, "forecast")) {
    const forecastType = forecastTypeForWeather(field.weather);
    if (forecastType) return [forecastType];
  }
  return pokemon.types ?? [];
}

function forecastTypeForWeather(weather) {
  const weatherId = normalizeId(weather);
  if (weatherId === "sunnyday" || weatherId === "desolateland") return "Fire";
  if (weatherId === "raindance" || weatherId === "primordialsea") return "Water";
  if (weatherId === "snowscape" || weatherId === "hail") return "Ice";
  return "";
}

function forecastNotes(pokemon, state, types, suppressAbility) {
  if (suppressAbility || !hasAbility(state, "forecast")) return [];
  const originalTypes = pokemon.types ?? [];
  return types.length === 1 && originalTypes.join("/") !== types.join("/")
    ? [`Forecast ${types[0]} type`]
    : [];
}

function teraNotes(attackerState, defenderState) {
  return [attackerState.teraType, defenderState.teraType]
    .filter(Boolean)
    .map((type) => `Tera (${type})`);
}

function fieldNotes(field, attackerState, defenderState) {
  const notes = [];
  if (field.weatherSuppressed) notes.push("Cloud Nine/Air Lock suppresses weather");
  if (
    !field.weatherSuppressed &&
    normalizeId(field.weather) === "raindance" &&
    (hasAnyAbility(attackerState, ["primordialsea"]) || hasAnyAbility(defenderState, ["primordialsea"]))
  ) {
    notes.push("Primordial Sea treated as Rain");
  }
  return notes;
}

function hasSnowDefenseBoost(pokemon, state, stat, field, effectiveTypes = null) {
  if (stat !== "def" || normalizeId(field.weather) !== "snowscape") return false;
  const types = effectiveTypes ?? (state.teraType ? [state.teraType] : pokemon.types ?? []);
  return types.includes("Ice");
}

function hasSandstormSpDefenseBoost(pokemon, state, stat, field, effectiveTypes = null) {
  if (stat !== "spd" || normalizeId(field.weather) !== "sandstorm") return false;
  const types = effectiveTypes ?? (state.teraType ? [state.teraType] : pokemon.types ?? []);
  return types.includes("Rock");
}

export function formatDamageResult(result) {
  if (!result.supported) return result.reason ?? "No direct damage";
  return `${result.minDamage}–${result.maxDamage} (${result.minPercent}–${result.maxPercent}%)`;
}

function calculatePokemonStat(pokemon, state, stat, { ignoreStage = false, stagePolicy = sameStage } = {}) {
  const stages = state.stages ?? {};
  const stage = stat === "hp" || ignoreStage ? 0 : stagePolicy(normalizeStage(stages[stat]));
  return calculateStat({
    base: pokemon.baseStats[stat],
    stat,
    sp: normalizeSp(state.sp?.[stat]),
    nature: state.nature ?? "Hardy",
    stage,
  });
}

function criticalStagePolicy(role, effectiveCritical) {
  if (!effectiveCritical) return sameStage;
  if (role === "attack") return (stage) => Math.max(0, stage);
  return (stage) => Math.min(0, stage);
}

function sameStage(stage) {
  return stage;
}

// Thin lookup: only the numeric/"level" cases read move data directly; every other
// moveId-specific fixed-damage case is a registry entry (see src/engine/move-effects.js).
function fixedDamageKind(move) {
  if (typeof move?.damage === "number") return "numeric";
  if (move?.damage === "level") return "level";
  if (moveEffect(normalizeId(move?.id ?? move?.name)).fixedDamage) return "registry";
  return "";
}

function fixedDamageValue(ctx) {
  const { move } = ctx;
  const kind = fixedDamageKind(move);
  if (kind === "numeric") return move.damage;
  if (kind === "level") return LEVEL;
  if (kind === "registry") return moveEffect(normalizeId(move.id ?? move.name)).fixedDamage(ctx);
  return null;
}

export function hitCountRange(ctx) {
  const configuredHits = moveEffect(normalizeId(ctx.move.id ?? ctx.move.name)).hits;
  const hits = typeof configuredHits === "function" ? configuredHits(ctx) : configuredHits;
  if (hits !== undefined) {
    return Array.isArray(hits) ? { min: hits[0], max: hits[1] } : { min: hits, max: hits };
  }
  if (ctx.move.multihit === 2) return { min: 2, max: 2 };
  return { min: 1, max: 1 };
}

function successiveHitBasePowers(ctx) {
  const hitPowers = moveEffect(normalizeId(ctx.move.id ?? ctx.move.name)).hitPowers?.(ctx);
  return hitPowers ?? [ctx.power];
}

function applyPowerModifiers(power, powerChain) {
  return Math.max(1, applyModifier(power, powerChain));
}

function baseDamageForPower(power, attack, defense) {
  return Math.floor(
    Math.floor(Math.floor(Math.floor((2 * LEVEL) / 5 + 2) * power * attack) / defense) / 50,
  ) + 2;
}

function effectiveMoveType(ctx) {
  // Electrify makes the target's next move Electric after every other type change (Showdown
  // onModifyType priority -2).
  if (ctx.attackerState?.electrified) return "Electric";
  return abilityTypeConversion(ctx)?.to ??
    moveEffect(normalizeId(ctx.move.id ?? ctx.move.name)).moveType?.(ctx) ??
    ctx.move.type;
}

function withTypesOverride(pokemon, state) {
  const types = Array.isArray(state?.typesOverride) ? state.typesOverride.filter(Boolean) : [];
  return types.length ? { ...pokemon, types: [...new Set(types)] } : pokemon;
}

/** Resolve all ordinary move/item/weather/terrain conversions before Libero/Protean. */
export function resolveMoveType({ attacker, defender, move, attackerState = {}, defenderState = {}, field = createField(), suppressAttackerAbility = false }) {
  return effectiveMoveType({
    attacker,
    defender,
    move,
    attackerState,
    defenderState,
    field: normalizeField(field),
    suppressAttackerAbility,
  });
}

function typeChangeForMove({ pokemon, state, moveType, suppressAbility }) {
  if (!moveType || state?.teraType || state?.soaked || state?.typeChangeUsed || suppressAbility) {
    return { note: "" };
  }
  const ability = normalizeId(state?.ability?.id ?? state?.ability?.name);
  if (!TYPE_CHANGE_ABILITIES.has(ability)) return { note: "" };
  const originalTypes = pokemon?.types ?? [];
  if (originalTypes.length === 1 && originalTypes[0] === moveType) return { note: "" };
  const abilityName = state.ability?.name ?? state.ability?.id ?? ability;
  return { note: `${abilityName} changed type to ${moveType}` };
}

function effectiveMovePower(ctx) {
  return moveEffect(normalizeId(ctx.move.id ?? ctx.move.name)).basePower?.(ctx);
}

function hasAnyAbility(state, abilityIds) {
  const ability = normalizeId(state.ability?.id ?? state.ability?.name);
  return abilityIds.includes(ability);
}

// Electro Shot / Meteor Beam raise the user's stats before the hit, through Simple and Contrary.
function applyChargeBoosts(move, state, suppressed) {
  const boosts = moveEffect(normalizeId(move.id ?? move.name)).chargeBoosts;
  if (!boosts) return { state, applies: false, note: null };
  const multiplier = suppressed ? 1 : hasAbility(state, "contrary") ? -1 : hasAbility(state, "simple") ? 2 : 1;
  const stages = { ...(state.stages ?? {}) };
  const changes = [];
  for (const [stat, amount] of Object.entries(boosts)) {
    const before = normalizeStage(stages[stat]);
    const after = Math.max(-6, Math.min(6, before + amount * multiplier));
    stages[stat] = after;
    if (after !== before) changes.push(`${after > before ? "+" : ""}${after - before} ${STAT_LABELS[stat]}`);
  }
  return {
    state: { ...state, stages },
    applies: true,
    note: changes.length ? `${changes.join(" / ")} from the charge turn` : null,
  };
}

function normalizeStatusForAbility(state, suppressed) {
  if (suppressed || state?.status !== "burn" || !hasAbility(state, "waterbubble")) return state;
  return { ...state, status: "" };
}

// Showdown: a Terastallized user's moves of its Tera type below 60 BP become 60 BP, except
// priority moves, multi-hit moves, and 0/150 BP moves whose power comes from a callback.
function teraPowerFloorApplies({ move, moveType, attackerState, power, hasPowerCallback }) {
  if (!attackerState.teraType || attackerState.teraType === "Stellar" || attackerState.teraType !== moveType) return false;
  if (!(power < 60) || Number(move.priority ?? 0) > 0 || move.multihit) return false;
  if (hasPowerCallback && (move.basePower === 0 || move.basePower === 150)) return false;
  return true;
}

// Catalog abilities carry Showdown's `flags.breakable`; a bare { id, name } without flags is
// treated as breakable so callers that omit catalog metadata keep the old behaviour.
function isBreakableAbility(ability) {
  if (!ability) return false;
  if (!ability.flags) return true;
  return Boolean(ability.flags.breakable);
}

function attackerAbilitySuppressesDefenderAbility(attackerState, suppressAttackerAbility) {
  if (suppressAttackerAbility) return false;
  const ability = normalizeId(attackerState.ability?.id ?? attackerState.ability?.name);
  return ABILITY_SUPPRESSING_ATTACKER_ABILITIES.has(ability);
}

function hasScrappyBypass(moveType, defenderTypes, attackerState) {
  if (!["Normal", "Fighting"].includes(moveType) || !defenderTypes.includes("Ghost")) return false;
  return hasAnyAbility(attackerState, ["scrappy", "mindseye"]);
}

function percent(value, total) {
  return Math.floor((value * 1000) / total) / 10;
}
