// Ability/item damage-modifier registries. Replaces damage.js's activeModifiers().
//
// Producers receive
//   ctx = { move, attacker, defender, attackerState, defenderState, field,
//           typeMultiplier, moveType, attackStat, isPhysical, attackerPerspective }
// and return a modifier ({ kind, value, label }), an array of modifiers, or null/undefined.
// kind ∈ "power" | "attack" | "defense" | "weather" | "damage" | "stab" | "hits" | "hitDamageModifiers"
//
// Values are applied the way Pokémon Showdown does: every modifier of one kind is chained
// as a 4096-based integer (`chainValue`) and the chain is applied once with half-down
// rounding. `value4096` overrides the rounded `value × 4096` where the game uses a
// specific integer (Life Orb 5324, doubles screens 2732, Muscle Band 4505, ...).
// "damage" modifiers are the final modifiers; their optional `order` follows Showdown's
// ModifyDamage order and `firstHitOnly` marks effects that end after the first hit
// (Multiscale, Shadow Shield, resist berries), with `firstHitEffect` saying what spends them:
// "fullHp" (gone once the target is hurt) or "item" (a resist berry, eaten when it triggers).
//
// `collectModifiers(ctx)` runs each registry once for the attacker's own ability/item
// (attackerPerspective: true) and once for the defender's (attackerPerspective: false) —
// mirroring the pre-registry code, which only ever read attackerState for offense-boosting
// effects and only ever read defenderState for defense-boosting effects (resist berries,
// Solid Rock / Prism Armor). Every producer below explicitly gates on `attackerPerspective`
// so a coincidentally-shared item/ability id on the other side can never double-fire.

import { normalizeId } from "../identifiers.js";
import { abilityTypeConversion, weatherBlockedByUmbrella } from "./move-effects.js";
import { hasAbility, isGrounded, isSun } from "./field.js";
import { paradoxBoost } from "./speed.js";

export function applyHitCountOverride(range, value) {
  if (value === "max") return { min: range.max, max: range.max };
  if (Array.isArray(value)) {
    return {
      min: Math.max(range.min, Math.min(range.max, value[0])),
      max: Math.max(range.min, Math.min(range.max, value[1])),
    };
  }
  if (Number.isFinite(value)) {
    const count = Math.max(range.min, Math.min(range.max, value));
    return { min: count, max: count };
  }
  return range;
}

export const TYPE_BOOSTING_ITEMS = {
  blackbelt: "Fighting",
  blackglasses: "Dark",
  charcoal: "Fire",
  dragonfang: "Dragon",
  fairyfeather: "Fairy",
  hardstone: "Rock",
  magnet: "Electric",
  metalcoat: "Steel",
  miracleseed: "Grass",
  mysticwater: "Water",
  nevermeltice: "Ice",
  poisonbarb: "Poison",
  sharpbeak: "Flying",
  silkscarf: "Normal",
  silverpowder: "Bug",
  softsand: "Ground",
  spelltag: "Ghost",
  twistedspoon: "Psychic",
};
export const RESIST_BERRIES = {
  babiriberry: "Steel",
  chartiberry: "Rock",
  chilanberry: "Normal",
  chopleberry: "Fighting",
  cobaberry: "Flying",
  colburberry: "Dark",
  habanberry: "Dragon",
  kasibberry: "Ghost",
  kebiaberry: "Poison",
  occaberry: "Fire",
  passhoberry: "Water",
  payapaberry: "Psychic",
  rindoberry: "Grass",
  roseliberry: "Fairy",
  shucaberry: "Ground",
  tangaberry: "Bug",
  wacanberry: "Electric",
  yacheberry: "Ice",
};
export const TYPE_POWER_ABILITIES = {
  dragonsmaw: { type: "Dragon", value: 1.5 },
  firemane: { type: "Fire", value: 1.5 },
  rockypayload: { type: "Rock", value: 1.5 },
  steelworker: { type: "Steel", value: 1.5 },
  steelyspirit: { type: "Steel", value: 1.5 },
  transistor: { type: "Electric", value: 1.3 },
};
export const MOVE_FLAG_POWER_ABILITIES = {
  ironfist: { flag: "punch", value: 1.2 },
  megalauncher: { flag: "pulse", value: 1.5 },
  sharpness: { flag: "slicing", value: 1.5 },
  strongjaw: { flag: "bite", value: 1.5 },
  toughclaws: { flag: "contact", value: 1.3 },
};
// Showdown: Orichalcum Pulse (Atk in Sun) and Hadron Engine (SpA in Electric Terrain) are 5461/4096.
const FIELD_ABILITY_BOOST = 5461 / 4096;
const IMPLIED_FIELDS = {
  drizzle: { weather: "RainDance" },
  drought: { weather: "SunnyDay" },
  snowwarning: { weather: "Snowscape" },
  sandstream: { weather: "Sandstorm" },
  sandspit: { weather: "Sandstorm" },
  primordialsea: { weather: "RainDance", note: "Primordial Sea treated as Rain" },
  electricsurge: { terrain: "Electric Terrain" },
  grassysurge: { terrain: "Grassy Terrain" },
  mistysurge: { terrain: "Misty Terrain" },
  psychicsurge: { terrain: "Psychic Terrain" },
  orichalcumpulse: { weather: "SunnyDay" },
  hadronengine: { terrain: "Electric Terrain" },
};

export function impliedField(ability) {
  const abilityId = normalizeId(ability?.id ?? ability?.name ?? ability);
  return IMPLIED_FIELDS[abilityId] ?? {};
}

// Showdown: Download raises Sp. Atk when the foe's Defense (with stages, before item and
// ability modifiers) is at least its Sp. Def, otherwise Attack. Returns null without both stats.
export function downloadBoostStat(opposingDefenses) {
  const def = Number(opposingDefenses?.def);
  const spd = Number(opposingDefenses?.spd);
  if (!Number.isFinite(def) || !Number.isFinite(spd)) return null;
  return def >= spd ? "spa" : "atk";
}

// Stage changes the switch-in abilities cause: Intrepid Sword, Intimidate and the Champions-only
// Special Order (Mega Tatsugiri, +1 Sp. Atk). Each stat is a default only while its stage is
// still 0, so a stage the user set wins. Download depends on the foe and moves with it, so Battle
// tracks it separately (reconcileDownloadBoost in src/ui/battle-state.js).
export function impliedStageDefaults({ ownAbility, opposingAbility, stages = {} } = {}) {
  const own = normalizeId(ownAbility?.id ?? ownAbility?.name ?? ownAbility);
  const opposing = normalizeId(opposingAbility?.id ?? opposingAbility?.name ?? opposingAbility);
  const changes = { atk: 0, spa: 0 };
  if (own === "intrepidsword") changes.atk += 1;
  if (opposing === "intimidate") changes.atk -= 1;
  if (own === "specialorder") changes.spa += 1;
  const implied = {};
  for (const [stat, value] of Object.entries(changes)) {
    if (value !== 0 && (stages[stat] ?? 0) === 0) implied[stat] = value;
  }
  return implied;
}

// Showdown's Metronome table: ×2 is exactly 8192 at the sixth use, not 4096 + 5 × 819.
const METRONOME_MODIFIERS = [4096, 4915, 5734, 6553, 7372, 8192];

export const ITEM_MODIFIERS = {
  assaultvest: (ctx) =>
    !ctx.attackerPerspective && ctx.defenseStat === "spd"
      ? { kind: "defense", value: 1.5, label: "Assault Vest" }
      : null,
  choiceband: (ctx) =>
    ctx.attackerPerspective && ctx.attackStat === "atk" ? { kind: "attack", value: 1.5, label: "Choice Band" } : null,
  choicespecs: (ctx) =>
    ctx.attackerPerspective && ctx.attackStat === "spa" ? { kind: "attack", value: 1.5, label: "Choice Specs" } : null,
  lifeorb: (ctx) => (ctx.attackerPerspective
    ? { kind: "damage", value: 1.3, value4096: 5324, order: 60, label: "Life Orb" }
    : null),
  lightball: (ctx) =>
    ctx.attackerPerspective && normalizeId(ctx.attacker.name) === "pikachu"
      ? { kind: "attack", value: 2, label: "Light Ball" }
      : null,
  expertbelt: (ctx) =>
    ctx.attackerPerspective && ctx.typeMultiplier > 1
      ? { kind: "damage", value: 1.2, order: 50, label: "Expert Belt" }
      : null,
  // Metronome: each use of the same move in a row adds 819/4096 to the final damage, up to
  // ×2 from the sixth use (moveOptions.metronomeUses counts this use, 1 = first).
  metronome: (ctx) => {
    const uses = Math.max(1, Math.min(6, Math.trunc(Number(ctx.moveOptions?.metronomeUses ?? 1)) || 1));
    if (!ctx.attackerPerspective || uses < 2) return null;
    const value4096 = METRONOME_MODIFIERS[uses - 1];
    return { kind: "damage", value: value4096 / 4096, value4096, order: 60, label: `Metronome (use ${uses} in a row)` };
  },
  muscleband: (ctx) =>
    ctx.attackerPerspective && ctx.isPhysical ? { kind: "power", value: 1.1, value4096: 4505, label: "Muscle Band" } : null,
  wiseglasses: (ctx) =>
    ctx.attackerPerspective && !ctx.isPhysical ? { kind: "power", value: 1.1, value4096: 4505, label: "Wise Glasses" } : null,
  loadeddice: (ctx) => {
    if (!ctx.attackerPerspective || ctx.hitCountRange?.max <= 1 || normalizeId(ctx.move.id) === "dragondarts") return null;
    return {
      kind: "hits",
      value: [Math.max(4, ctx.hitCountRange.min), ctx.hitCountRange.max],
      label: "Loaded Dice",
    };
  },
};

for (const [itemId, type] of Object.entries(TYPE_BOOSTING_ITEMS)) {
  ITEM_MODIFIERS[itemId] = (ctx) =>
    ctx.attackerPerspective && type === ctx.moveType
      ? { kind: "power", value: 1.2, label: ctx.attackerState.item.name }
      : null;
}

for (const [itemId, type] of Object.entries(RESIST_BERRIES)) {
  ITEM_MODIFIERS[itemId] = (ctx) => {
    if (ctx.attackerPerspective || type !== ctx.moveType) return null;
    if (itemId !== "chilanberry" && ctx.typeMultiplier <= 1) return null;
    const ripen = hasActiveAbility(ctx.defenderState, "ripen", ctx.suppressDefenderAbility);
    return {
      kind: "damage",
      value: ripen ? 0.25 : 0.5,
      order: 70,
      firstHitOnly: true,
      firstHitEffect: "item",
      label: ripen ? "Ripen" : ctx.defenderState.item.name,
    };
  };
}

export const ABILITY_MODIFIERS = {
  aerilate: abilityTypeBoostModifier,
  dragonize: abilityTypeBoostModifier,
  galvanize: abilityTypeBoostModifier,
  normalize: abilityTypeBoostModifier,
  pixilate: abilityTypeBoostModifier,
  refrigerate: abilityTypeBoostModifier,
  hugepower: (ctx) =>
    ctx.attackerPerspective && ctx.attackStat === "atk"
      ? { kind: "attack", value: 2, label: ctx.attackerState.ability.name }
      : null,
  skilllink: (ctx) =>
    ctx.attackerPerspective && ctx.hitCountRange?.max > 1 && normalizeId(ctx.move.id) !== "dragondarts"
      ? { kind: "hits", value: "max", label: "Skill Link" }
      : null,
  purepower: (ctx) =>
    ctx.attackerPerspective && ctx.attackStat === "atk"
      ? { kind: "attack", value: 2, label: ctx.attackerState.ability.name }
      : null,
  // Showdown: Slow Start halves the user's Attack for 5 turns (state.slowStartActive, default true).
  slowstart: (ctx) =>
    ctx.attackerPerspective && ctx.attackStat === "atk" && ctx.attackerState.slowStartActive !== false
      ? { kind: "attack", value: 0.5, label: ctx.attackerState.ability.name }
      : null,
  guts: (ctx) =>
    ctx.attackerPerspective && ctx.attackerState.status === "burn" && ctx.attackStat === "atk"
      ? { kind: "attack", value: 1.5, label: "Guts" }
      : null,
  flareboost: (ctx) =>
    ctx.attackerPerspective && ctx.attackerState.status === "burn" && ctx.attackStat === "spa"
      ? { kind: "attack", value: 1.5, label: "Flare Boost" }
      : null,
  // Champions mod (Reg M-D, 2026-12-02): poisoned physical moves get 2x base power (base game: 1.5x).
  toxicboost: (ctx) =>
    ctx.attackerPerspective && ["poison", "toxic"].includes(ctx.attackerState.status) && ctx.isPhysical
      ? { kind: "power", value: 2, label: "Toxic Boost" }
      : null,
  // Flash Fire's boost starts once a Fire move hits the holder (state.flashFireActive), then
  // multiplies its Attack or Sp. Atk by 1.5 for Fire moves (Showdown onModifyAtk/SpA).
  flashfire: (ctx) =>
    ctx.attackerPerspective && ctx.attackerState.flashFireActive && ctx.moveType === "Fire"
      ? { kind: "attack", value: 1.5, label: ctx.attackerState.ability.name }
      : null,
  blaze: (ctx) => lowHpTypeBoostModifier(ctx, "Fire", "Blaze"),
  torrent: (ctx) => lowHpTypeBoostModifier(ctx, "Water", "Torrent"),
  overgrow: (ctx) => lowHpTypeBoostModifier(ctx, "Grass", "Overgrow"),
  swarm: (ctx) => lowHpTypeBoostModifier(ctx, "Bug", "Swarm"),
  technician: (ctx) =>
    ctx.attackerPerspective && ctx.power <= 60 ? { kind: "power", value: 1.5, label: "Technician" } : null,
  adaptability: (ctx) =>
    adaptabilityModifier(ctx),
  sheerforce: (ctx) =>
    ctx.attackerPerspective && hasSecondaryEffect(ctx.move)
      ? { kind: "power", value: 1.3, label: "Sheer Force" }
      : null,
  punkrock: (ctx) => {
    if (!ctx.move.flags?.sound) return null;
    return ctx.attackerPerspective
      ? { kind: "power", value: 1.3, label: "Punk Rock" }
      : { kind: "damage", value: 0.5, order: 32, label: "Punk Rock" };
  },
  reckless: (ctx) =>
    ctx.attackerPerspective && (ctx.move.recoil || ctx.move.hasCrashDamage)
      ? { kind: "power", value: 1.2, label: "Reckless" }
      : null,
  solarpower: (ctx) =>
    ctx.attackerPerspective && ctx.attackStat === "spa" && isSun(ctx.field.weather)
      ? { kind: "attack", value: 1.5, label: "Solar Power" }
      : null,
  plus: plusMinusModifier,
  minus: plusMinusModifier,
  hustle: (ctx) =>
    ctx.attackerPerspective && ctx.attackStat === "atk"
      ? { kind: "attack", value: 1.5, label: "Hustle (accuracy x0.8)" }
      : null,
  gorillatactics: (ctx) =>
    ctx.attackerPerspective && ctx.attackStat === "atk"
      ? { kind: "attack", value: 1.5, label: "Gorilla Tactics (locked move)" }
      : null,
  analytic: (ctx) =>
    ctx.attackerPerspective && ctx.moveOptions?.targetMoved
      ? { kind: "power", value: 1.3, label: "Analytic" }
      : null,
  rivalry: rivalryModifier,
  stakeout: (ctx) =>
    ctx.attackerPerspective && ctx.defenderState.switchedIn
      ? { kind: "power", value: 2, label: "Stakeout" }
      : null,
  supremeoverlord: (ctx) => {
    const count = Math.max(0, Math.min(5, Math.trunc(Number(ctx.attackerState.faintedAllyCount ?? 0))));
    return ctx.attackerPerspective && count > 0
      ? { kind: "power", value: 1 + 0.1 * count, label: `Supreme Overlord +${count}` }
      : null;
  },
  sandforce: (ctx) =>
    ctx.attackerPerspective && normalizeId(ctx.field.weather) === "sandstorm" && ["Rock", "Ground", "Steel"].includes(ctx.moveType)
      ? { kind: "power", value: 1.3, label: "Sand Force" }
      : null,
  waterbubble: (ctx) => {
    if (ctx.attackerPerspective && ctx.moveType === "Water") {
      return { kind: "attack", value: 2, label: "Water Bubble" };
    }
    if (!ctx.attackerPerspective && ctx.moveType === "Fire") {
      return { kind: "attack", value: 0.5, label: "Water Bubble" };
    }
    return null;
  },
  tintedlens: (ctx) =>
    ctx.attackerPerspective && ctx.typeMultiplier < 1 ? { kind: "damage", value: 2, order: 20, label: "Tinted Lens" } : null,
  prismarmor: superEffectiveReductionModifier,
  solidrock: superEffectiveReductionModifier,
  filter: superEffectiveReductionModifier,
  fluffy: (ctx) => {
    if (ctx.attackerPerspective) return null;
    let value = 1;
    if (ctx.moveType === "Fire") value *= 2;
    if (ctx.move.flags?.contact) value /= 2;
    return value === 1 ? null : { kind: "damage", value, order: 31, label: "Fluffy" };
  },
  orichalcumpulse: (ctx) =>
    ctx.attackerPerspective && ctx.attackStat === "atk" && (normalizeId(ctx.field.weather) === "sunnyday" || normalizeId(ctx.field.weather) === "desolateland")
      ? { kind: "attack", value: FIELD_ABILITY_BOOST, label: ctx.attackerState.ability.name }
      : null,
  hadronengine: (ctx) =>
    ctx.attackerPerspective && ctx.attackStat === "spa" && normalizeId(ctx.field.terrain) === "electricterrain"
      ? { kind: "attack", value: FIELD_ABILITY_BOOST, label: ctx.attackerState.ability.name }
      : null,
  multiscale: (ctx) =>
    !ctx.attackerPerspective && Number(ctx.defenderState.currentHpFraction ?? 1) === 1
      ? { kind: "damage", value: 0.5, order: 30, firstHitOnly: true, firstHitEffect: "fullHp", label: "Multiscale" }
      : null,
  auraguard: (ctx) =>
    !ctx.attackerPerspective && ctx.move.flags?.contact
      ? { kind: "damage", value: 0.5, label: "Aura Guard" }
      : null,
  shadowshield: (ctx) =>
    !ctx.attackerPerspective && Number(ctx.defenderState.currentHpFraction ?? 1) === 1
      ? { kind: "damage", value: 0.5, order: 30, firstHitOnly: true, firstHitEffect: "fullHp", label: "Shadow Shield" }
      : null,
  thickfat: (ctx) =>
    !ctx.attackerPerspective && (ctx.moveType === "Fire" || ctx.moveType === "Ice")
      ? { kind: "attack", value: 0.5, label: "Thick Fat" }
      : null,
  heatproof: (ctx) =>
    !ctx.attackerPerspective && ctx.moveType === "Fire"
      ? { kind: "attack", value: 0.5, label: "Heatproof" }
      : null,
  purifyingsalt: (ctx) =>
    !ctx.attackerPerspective && ctx.moveType === "Ghost"
      ? { kind: "attack", value: 0.5, label: "Purifying Salt" }
      : null,
  furcoat: (ctx) =>
    !ctx.attackerPerspective && ctx.isPhysical
      ? { kind: "defense", value: 2, label: "Fur Coat" }
      : null,
  marvelscale: (ctx) =>
    !ctx.attackerPerspective && ctx.isPhysical && ctx.defenderState.status
      ? { kind: "defense", value: 1.5, label: "Marvel Scale" }
      : null,
  grasspelt: (ctx) =>
    !ctx.attackerPerspective && ctx.isPhysical && normalizeId(ctx.field.terrain) === "grassyterrain"
      ? { kind: "defense", value: 1.5, label: "Grass Pelt" }
      : null,
  tabletsofruin: (ctx) =>
    !ctx.attackerPerspective && ctx.attackStat === "atk"
      ? { kind: "attack", value: 0.75, label: "Tablets of Ruin" }
      : null,
  vesselofruin: (ctx) =>
    !ctx.attackerPerspective && ctx.attackStat === "spa"
      ? { kind: "attack", value: 0.75, label: "Vessel of Ruin" }
      : null,
  swordofruin: (ctx) =>
    ctx.attackerPerspective && ctx.defenseStat === "def"
      ? { kind: "defense", value: 0.75, label: "Sword of Ruin" }
      : null,
  beadsofruin: (ctx) =>
    ctx.attackerPerspective && ctx.defenseStat === "spd"
      ? { kind: "defense", value: 0.75, label: "Beads of Ruin" }
      : null,
  protosynthesis: paradoxAbilityModifier,
  quarkdrive: paradoxAbilityModifier,
  defeatist: (ctx) =>
    ctx.attackerPerspective && ["atk", "spa"].includes(ctx.attackStat) && Number(ctx.attackerState.currentHpFraction ?? 1) <= 0.5
      ? { kind: "attack", value: 0.5, label: "Defeatist" }
      : null,
  flowergift: flowerGiftModifier,
  dryskin: (ctx) =>
    !ctx.attackerPerspective && ctx.moveType === "Fire"
      ? { kind: "power", value: 1.25, label: "Dry Skin" }
      : null,
  // Showdown skips multi-hit, charge, future and noparentalbond moves, and any move that hits
  // more than one target (spreadHit); a spread move that hits only one target gets the child hit.
  parentalbond: (ctx) =>
    ctx.attackerPerspective && ctx.hitCountRange?.min === 1 && ctx.hitCountRange?.max === 1 &&
      !ctx.spreadHit && !ctx.move.flags?.charge && !ctx.move.flags?.futuremove && !ctx.move.flags?.noparentalbond
      ? { kind: "hitDamageModifiers", value: [4096, 1024], label: "Parental Bond" }
      : null,
};

for (const [abilityId, info] of Object.entries(TYPE_POWER_ABILITIES)) {
  ABILITY_MODIFIERS[abilityId] = (ctx) =>
    ctx.attackerPerspective && info.type === ctx.moveType
      ? { kind: "attack", value: info.value, label: ctx.attackerState.ability.name }
      : null;
}

for (const [abilityId, info] of Object.entries(MOVE_FLAG_POWER_ABILITIES)) {
  ABILITY_MODIFIERS[abilityId] = (ctx) =>
    ctx.attackerPerspective && ctx.move.flags?.[info.flag]
      ? { kind: "power", value: info.value, label: ctx.attackerState.ability.name }
      : null;
}

// -- Generic (not item/ability-id-keyed) attacker-side modifiers ------------------------------

function plateModifier(ctx) {
  const item = ctx.attackerState.item;
  return item?.onPlate === ctx.moveType ? { kind: "power", value: 1.2, label: item.name } : null;
}

function weatherDamageValue(weather, move, moveType, item) {
  if (weatherBlockedByUmbrella(weather, item)) return 1;
  const weatherId = normalizeId(weather);
  if (normalizeId(move.id ?? move.name) === "hydrosteam" && (weatherId === "sunnyday" || weatherId === "desolateland")) {
    return 1.5;
  }
  if ((weatherId === "sunnyday" || weatherId === "desolateland") && moveType === "Fire") return 1.5;
  if ((weatherId === "sunnyday" || weatherId === "desolateland") && moveType === "Water") return 0.5;
  if ((weatherId === "raindance" || weatherId === "primordialsea") && moveType === "Water") return 1.5;
  if ((weatherId === "raindance" || weatherId === "primordialsea") && moveType === "Fire") return 0.5;
  return 1;
}

function weatherDamageLabel(weather, move) {
  if (normalizeId(move.id ?? move.name) === "hydrosteam") return "Hydro Steam in harsh sunlight";
  const weatherId = normalizeId(weather);
  if (weatherId === "sunnyday" || weatherId === "desolateland") return "Harsh sunlight";
  if (weatherId === "raindance" || weatherId === "primordialsea") return "Rain";
  return String(weather);
}

function weatherModifier(ctx) {
  const value = weatherDamageValue(ctx.field.weather, ctx.move, ctx.moveType, ctx.attackerState.item);
  if (value === 1) return null;
  return { kind: "weather", value, label: weatherDamageLabel(ctx.field.weather, ctx.move) };
}

// Collision Course / Electro Drift: +33% damage on a super-effective hit. Not an ability or
// item, but lived in the same flat function pre-migration; kept here as a generic check.
function superEffectiveMoveModifier(ctx) {
  const moveId = normalizeId(ctx.move.id ?? ctx.move.name);
  if ((moveId === "collisioncourse" || moveId === "electrodrift") && ctx.typeMultiplier > 1) {
    return { kind: "power", value: 4 / 3, value4096: 5461, label: `${ctx.move.name} super-effective boost` };
  }
  return null;
}

// -- Terrain basics (field.js task P1-01) ----------------------------------------------------
// Electric/Grassy/Psychic Terrain boost matching-type moves ×1.3 for the grounded user.
// Misty Terrain has no offensive boost of its own (only the Dragon reduction below).
const TERRAIN_BOOST_TYPES = {
  electricterrain: "Electric",
  grassyterrain: "Grass",
  psychicterrain: "Psychic",
};

function terrainPowerModifier(ctx) {
  const boostType = TERRAIN_BOOST_TYPES[normalizeId(ctx.field.terrain)];
  if (!boostType || boostType !== ctx.moveType) return null;
  if (!isGrounded(ctx.attacker, ctx.attackerState, ctx.field)) return null;
  return { kind: "power", value: 1.3, label: `${ctx.field.terrain} boost` };
}

function auraPowerModifier(ctx) {
  const auraType = ctx.moveType === "Fairy"
    ? "fairyaura"
    : ctx.moveType === "Dark"
      ? "darkaura"
      : "";
  if (!auraType) return null;
  if (!hasActiveAbility(ctx.attackerState, auraType, ctx.suppressAttackerAbility) &&
    !hasActiveAbility(ctx.defenderState, auraType, ctx.suppressDefenderAbility) &&
    !bystanderHas(ctx, auraType)) return null;
  return { kind: "power", value: 1.33, value4096: 5448, label: auraType === "fairyaura" ? "Fairy Aura" : "Dark Aura" };
}

// Misty Terrain halves Dragon-type damage against grounded targets.
function mistyTerrainDragonModifier(ctx) {
  if (normalizeId(ctx.field.terrain) !== "mistyterrain") return null;
  if (ctx.moveType !== "Dragon") return null;
  if (!isGrounded(ctx.defender, ctx.defenderState, ctx.field)) return null;
  return { kind: "power", value: 0.5, label: "Misty Terrain weakens Dragon moves" };
}

// Grassy Terrain halves ground-shaking moves against grounded targets.
const GRASSY_TERRAIN_HALVED_MOVE_IDS = new Set(["earthquake", "bulldoze", "magnitude"]);

function grassyTerrainGroundMoveModifier(ctx) {
  if (normalizeId(ctx.field.terrain) !== "grassyterrain") return null;
  if (!GRASSY_TERRAIN_HALVED_MOVE_IDS.has(normalizeId(ctx.move.id ?? ctx.move.name))) return null;
  if (!isGrounded(ctx.defender, ctx.defenderState, ctx.field)) return null;
  return { kind: "power", value: 0.5, label: "Grassy Terrain weakens ground-shaking moves" };
}

// -- Side conditions (field.js task P0-03, wired up in P1-02) -------------------------------
// `field.attackerSide` boosts the attacker's own move (Helping Hand, Power Spot, Battery,
// Steely Spirit); `field.defenderSide` reduces incoming damage (screens, Friend Guard).
// Both read straight off `ctx.field` rather than an ability/item id, so they live in the
// generic producer lists below rather than ITEM_MODIFIERS/ABILITY_MODIFIERS.

function attackerSideConditionModifiers(ctx) {
  const side = ctx.field?.attackerSide;
  if (!side) return [];
  const modifiers = [];
  if (side.helpingHand) modifiers.push({ kind: "power", value: 1.5, label: "Helping Hand" });
  if (side.battery && !ctx.isPhysical) modifiers.push({ kind: "power", value: 1.3, label: "Battery" });
  if (side.powerSpot) modifiers.push({ kind: "power", value: 1.3, label: "Power Spot" });
  if (side.steelySpirit && ctx.moveType === "Steel") {
    modifiers.push({ kind: "power", value: 1.5, label: "Steely Spirit" });
  }
  if (side.flowerGift && isSun((ctx.ambientField ?? ctx.field).weather) && ctx.attackStat === "atk") {
    modifiers.push({ kind: "attack", value: 1.5, label: "Flower Gift" });
  }
  return modifiers;
}

// Reflect/Light Screen/Aurora Veil never stack (Aurora Veil alone covers both categories) and
// are all skipped on a critical hit; Friend Guard is unrelated to crit and always applies.
function defenderSideConditionModifiers(ctx) {
  const side = ctx.field?.defenderSide;
  if (!side) return [];
  const modifiers = [];
  const infiltrator = hasActiveAbility(ctx.attackerState, "infiltrator", ctx.suppressAttackerAbility);
  if (!ctx.critical && !infiltrator) {
    const doubles = ctx.field?.format === "doubles";
    const screen = { kind: "damage", value: doubles ? 2732 / 4096 : 0.5, value4096: doubles ? 2732 : 2048, order: 10 };
    if (side.auroraVeil) {
      modifiers.push({ ...screen, label: "Aurora Veil" });
    } else if (side.reflect && ctx.isPhysical) {
      modifiers.push({ ...screen, label: "Reflect" });
    } else if (side.lightScreen && !ctx.isPhysical) {
      modifiers.push({ ...screen, label: "Light Screen" });
    }
  }
  if (side.friendGuard) modifiers.push({ kind: "damage", value: 0.75, order: 40, label: "Friend Guard" });
  if (side.flowerGift && isSun((ctx.ambientField ?? ctx.field).weather) && ctx.defenseStat === "spd") {
    modifiers.push({ kind: "defense", value: 1.5, label: "Flower Gift" });
  }
  return modifiers;
}

// Knock Off: ×1.5 base power (chained, 6144) when the target holds an item it can lose; a
// Mega Stone on the Pokémon that uses it cannot be knocked off.
function knockOffModifier(ctx) {
  if (normalizeId(ctx.move.id ?? ctx.move.name) !== "knockoff") return null;
  const item = ctx.defenderState.item;
  if (!item) return null;
  const defenderSpecies = normalizeId(ctx.defender.baseSpecies ?? ctx.defender.name ?? ctx.defender.id);
  if (item.megaStone && item.itemUser?.some((name) => normalizeId(name) === defenderSpecies)) return null;
  return { kind: "power", value: 1.5, label: "Knock Off (target holds an item)" };
}

// Charge (from the move, Electromorphosis or Wind Power) is a volatile, not an ability effect:
// it doubles the next Electric move's base power (Showdown onBasePower) even under Neutralizing
// Gas. The state flag `charged` stands for "the Charge effect is still waiting".
function chargedModifier(ctx) {
  if (!ctx.attackerState.charged || ctx.moveType !== "Electric") return null;
  return { kind: "power", value: 2, label: "Charge" };
}

const GENERIC_ATTACKER_MODIFIERS = [
  knockOffModifier,
  chargedModifier,
  weatherModifier,
  plateModifier,
  superEffectiveMoveModifier,
  terrainPowerModifier,
  auraPowerModifier,
  mistyTerrainDragonModifier,
  grassyTerrainGroundMoveModifier,
  attackerSideConditionModifiers,
  bystanderRuinModifiers,
];

function bystanderHas(ctx, abilityId) {
  const list = (ctx.ambientField ?? ctx.field)?.bystanderAbilities ?? ctx.field?.bystanderAbilities;
  return Array.isArray(list) && list.includes(abilityId);
}

// Ruin abilities on a bystander (the attacker's or the target's ally in doubles) lower that stat
// of every other active Pokémon. They don't stack, so one already applied by the attacker's or
// target's own ability is skipped, and a holder of the same Ruin is unaffected.
const BYSTANDER_RUINS = [
  { id: "swordofruin", side: "defender", stat: "def", kind: "defense", label: "Sword of Ruin" },
  { id: "beadsofruin", side: "defender", stat: "spd", kind: "defense", label: "Beads of Ruin" },
  { id: "tabletsofruin", side: "attacker", stat: "atk", kind: "attack", label: "Tablets of Ruin" },
  { id: "vesselofruin", side: "attacker", stat: "spa", kind: "attack", label: "Vessel of Ruin" },
];

function bystanderRuinModifiers(ctx) {
  const modifiers = [];
  for (const ruin of BYSTANDER_RUINS) {
    if (!bystanderHas(ctx, ruin.id)) continue;
    const stat = ruin.side === "defender" ? ctx.defenseStat : ctx.attackStat;
    if (stat !== ruin.stat) continue;
    if (hasAbility(ctx.attackerState, ruin.id) || hasAbility(ctx.defenderState, ruin.id)) continue;
    modifiers.push({ kind: ruin.kind, value: 0.75, label: ruin.label });
  }
  return modifiers;
}

// Glaive Rush leaves its user taking double damage until its next turn (Showdown volatile
// onSourceModifyDamage ×2); `glaiveRush` is set on the side that used it.
function glaiveRushModifier(ctx) {
  return ctx.defenderState.glaiveRush ? { kind: "damage", value: 2, order: 45, label: "Glaive Rush" } : null;
}

const GENERIC_DEFENDER_MODIFIERS = [defenderSideConditionModifiers, glaiveRushModifier];

function toList(result) {
  if (!result) return [];
  return Array.isArray(result) ? result : [result];
}

function superEffectiveReductionModifier(ctx) {
  return !ctx.attackerPerspective && ctx.typeMultiplier > 1
    ? { kind: "damage", value: 0.75, order: 33, label: ctx.defenderState.ability.name }
    : null;
}

/** 4096-based integer for one modifier (Showdown's chainModify numerator). */
export function chainValue(modifier) {
  if (Number.isInteger(modifier?.value4096)) return modifier.value4096;
  return Math.round(Number(modifier?.value ?? 1) * 4096);
}

/** Chain 4096-based modifiers with Showdown's rounding: ((a × b) + 2048) >> 12. */
export function chainModifiers(values) {
  return values.reduce((chain, value) => (value === 4096 ? chain : Math.floor((chain * value + 2048) / 4096)), 4096);
}

/** Apply a 4096-based modifier with Showdown's half-down rounding (pokeRound). */
export function applyModifier(amount, modifier) {
  if (modifier === 4096) return amount;
  return Math.floor((amount * modifier + 2047) / 4096);
}

function adaptabilityModifier(ctx) {
  if (!ctx.attackerPerspective) return null;
  const originalType = ctx.attacker.types.includes(ctx.moveType);
  const teraMatch = ctx.attackerState.teraType === ctx.moveType;
  if (!originalType && !teraMatch) return null;
  const value = originalType && teraMatch ? 2.25 : 2;
  return { kind: "stab", value, label: "Adaptability" };
}

function abilityTypeBoostModifier(ctx) {
  if (!ctx.attackerPerspective) return null;
  const conversion = abilityTypeConversion(ctx);
  return conversion?.boost ? { kind: "power", value: conversion.boost, label: conversion.label } : null;
}

function lowHpTypeBoostModifier(ctx, type, label) {
  return ctx.attackerPerspective && ctx.moveType === type && Number(ctx.attackerState.currentHpFraction ?? 1) <= 1 / 3
    ? { kind: "attack", value: 1.5, label }
    : null;
}

function plusMinusModifier(ctx) {
  return ctx.attackerPerspective && ctx.attackStat === "spa" && ctx.attackerState.allyPlusMinus
    ? { kind: "attack", value: 1.5, label: ctx.attackerState.ability.name }
    : null;
}

function rivalryModifier(ctx) {
  if (!ctx.attackerPerspective) return null;
  if (ctx.attackerState.rivalry === "same") return { kind: "power", value: 1.25, label: "Rivalry same gender" };
  if (ctx.attackerState.rivalry === "opposite") return { kind: "power", value: 0.75, label: "Rivalry opposite gender" };
  return null;
}

function paradoxAbilityModifier(ctx) {
  const pokemon = ctx.attackerPerspective ? ctx.attacker : ctx.defender;
  const state = ctx.attackerPerspective ? ctx.attackerState : ctx.defenderState;
  const boost = paradoxBoost(pokemon, state, ctx.ambientField ?? ctx.field);
  if (!boost) return null;
  if (ctx.attackerPerspective && boost.stat === ctx.attackStat) {
    return { kind: "attack", value: boost.value, label: boost.label };
  }
  if (!ctx.attackerPerspective && boost.stat === ctx.defenseStat) {
    return { kind: "defense", value: boost.value, label: boost.label };
  }
  return null;
}

function flowerGiftModifier(ctx) {
  if (!isSun((ctx.ambientField ?? ctx.field).weather)) return null;
  if (ctx.attackerPerspective && ctx.attackStat === "atk") {
    return { kind: "attack", value: 1.5, label: "Flower Gift" };
  }
  if (!ctx.attackerPerspective && ctx.defenseStat === "spd") {
    return { kind: "defense", value: 1.5, label: "Flower Gift" };
  }
  return null;
}

// Showdown builds `secondaries` from any truthy `secondary`, so an empty object (Stone Axe,
// Ceaseless Edge, whose effect lives elsewhere) still counts for Sheer Force.
function hasSecondaryEffect(move) {
  if (Array.isArray(move.secondaries) && move.secondaries.length > 0) return true;
  return Boolean(move.secondary && typeof move.secondary === "object") || Boolean(move.hasSheerForce);
}

function hasActiveAbility(state, abilityId, suppressed) {
  return !suppressed && hasAbility(state, abilityId);
}

export function collectModifiers(ctx) {
  const attackerAbilityId = ctx.suppressAttackerAbility
    ? ""
    : normalizeId(ctx.attackerState.ability?.id ?? ctx.attackerState.ability?.name);
  const attackerItemId = normalizeId(ctx.attackerState.item?.id ?? ctx.attackerState.item?.name);
  const defenderAbilityId = ctx.suppressDefenderAbility
    ? ""
    : normalizeId(ctx.defenderState.ability?.id ?? ctx.defenderState.ability?.name);
  const defenderItemId = normalizeId(ctx.defenderState.item?.id ?? ctx.defenderState.item?.name);

  const attackerCtx = { ...ctx, attackerPerspective: true };
  const defenderCtx = { ...ctx, attackerPerspective: false };

  const modifiers = [];
  modifiers.push(...toList(ITEM_MODIFIERS[attackerItemId]?.(attackerCtx)));
  for (const producer of GENERIC_ATTACKER_MODIFIERS) {
    modifiers.push(...toList(producer(attackerCtx)));
  }
  modifiers.push(...toList(ITEM_MODIFIERS[defenderItemId]?.(defenderCtx)));
  for (const producer of GENERIC_DEFENDER_MODIFIERS) {
    modifiers.push(...toList(producer(defenderCtx)));
  }
  modifiers.push(...toList(ABILITY_MODIFIERS[defenderAbilityId]?.(defenderCtx)));
  modifiers.push(...toList(ABILITY_MODIFIERS[attackerAbilityId]?.(attackerCtx)));
  return modifiers;
}
