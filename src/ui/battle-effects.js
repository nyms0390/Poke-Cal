// Battle state effects: one registry for every per-side battle state Battle can assume (ability
// activations, volatile effects from moves, type changes). Pure, no DOM: battle-page.js renders
// the list and the Add menu from it, and buildCalcInput turns a side's effects into engine state.
//
// Most effects keep their existing flat state field (switchedIn, boosterEnergy, ...), so stored
// teams and tests keep working; type-changing moves are kept in order in `typeEffects`, since
// later ones build on earlier ones (Forest's Curse after Soak gives Water/Grass).
import { isGrounded } from "../engine/field.js";
import { normalizeId } from "../identifiers.js";

export const EFFECT_GROUPS = ["ability", "moves", "battle"];

const abilityIs = (...ids) => (state) => ids.includes(normalizeId(state?.ability?.id ?? state?.ability?.name));

function flag(key, { on = true } = {}) {
  return {
    isActive: (state) => (on ? Boolean(state?.[key]) : state?.[key] === false),
    activate: (state) => ({ ...state, [key]: on }),
    deactivate: (state) => ({ ...state, [key]: !on }),
  };
}

// Each type effect transforms `{ types, added }`: `added` is the third type from Forest's Curse or
// Trick-or-Treat (a later one replaces it; Soak, Magic Powder and Reflect Type clear it).
const TYPE_EFFECTS = {
  soak: { apply: () => ({ types: ["Water"], added: null }) },
  magicpowder: { apply: () => ({ types: ["Psychic"], added: null }) },
  reflecttype: { apply: (current, other) => (other?.length ? { types: [...other], added: null } : current) },
  forestscurse: { apply: (current) => ({ ...current, added: "Grass" }) },
  trickortreat: { apply: (current) => ({ ...current, added: "Ghost" }) },
  // Burn Up and Double Shock turn that type into the typeless "???" type (Showdown).
  burnup: { needsType: "Fire", apply: (current) => ({ ...current, types: current.types.map((type) => (type === "Fire" ? "Typeless" : type)) }) },
  doubleshock: { needsType: "Electric", apply: (current) => ({ ...current, types: current.types.map((type) => (type === "Electric" ? "Typeless" : type)) }) },
  // Roost hides Flying for the turn; with no type left the Pokémon is Normal meanwhile.
  roost: { needsType: "Flying", hidesFlying: true, apply: (current) => current },
};

export const TYPE_EFFECT_IDS = Object.freeze(Object.keys(TYPE_EFFECTS));

function typeEffect(id) {
  const info = TYPE_EFFECTS[id];
  return {
    id,
    group: "moves",
    moveId: id,
    labelKey: `battle.effect.${id}`,
    available: (state, context) => !info.needsType || baseTypes(state, context).includes(info.needsType),
    isActive: (state) => typeEffectIds(state).includes(id),
    activate: (state) => ({ ...state, soaked: false, typeEffects: [...typeEffectIds(state).filter((entry) => entry !== id), id] }),
    deactivate: (state) => ({ ...state, soaked: false, typeEffects: typeEffectIds(state).filter((entry) => entry !== id) }),
  };
}

export const BATTLE_EFFECTS = [
  { id: "flashFireActive", group: "ability", labelKey: "battle.effect.flashFire", available: abilityIs("flashfire"), ...flag("flashFireActive") },
  { id: "boosterEnergy", group: "ability", labelKey: "battle.effect.boosterEnergy", available: abilityIs("protosynthesis", "quarkdrive"), ...flag("boosterEnergy") },
  {
    id: "typeChangeUsed", group: "ability", labelKey: "battle.effect.typeChange", available: abilityIs("protean", "libero"),
    value: "typeChangeType",
    isActive: (state) => Boolean(state?.typeChangeUsed),
    activate: (state, context) => ({ ...state, typeChangeUsed: true, typeChangeType: state.typeChangeType || context?.typeChangeTypes?.[0] || "" }),
    deactivate: (state) => ({ ...state, typeChangeUsed: false, typeChangeType: "" }),
  },
  { id: "itemConsumed", group: "ability", labelKey: "battle.effect.itemConsumed", available: abilityIs("unburden"), ...flag("itemConsumed") },
  { id: "iceFaceBroken", group: "ability", labelKey: "battle.effect.iceFaceBroken", available: abilityIs("iceface"), ...flag("iceFaceIntact", { on: false }) },
  { id: "disguiseBroken", group: "ability", labelKey: "battle.effect.disguiseBroken", available: abilityIs("disguise"), ...flag("disguiseIntact", { on: false }) },
  { id: "slowStartEnded", group: "ability", labelKey: "battle.effect.slowStartEnded", available: abilityIs("slowstart"), ...flag("slowStartActive", { on: false }) },
  { id: "allyPlusMinus", group: "ability", labelKey: "battle.effect.allyPlusMinus", available: abilityIs("plus", "minus"), ...flag("allyPlusMinus") },
  {
    id: "rivalry", group: "ability", labelKey: "battle.effect.rivalry", available: abilityIs("rivalry"), value: "rivalry",
    isActive: (state) => ["same", "opposite"].includes(state?.rivalry),
    activate: (state) => ({ ...state, rivalry: ["same", "opposite"].includes(state.rivalry) ? state.rivalry : "same" }),
    deactivate: (state) => ({ ...state, rivalry: "off" }),
  },
  {
    id: "faintedAllyCount", group: "ability", labelKey: "battle.effect.faintedAllies", available: abilityIs("supremeoverlord"), value: "faintedAllyCount",
    isActive: (state) => Number(state?.faintedAllyCount ?? 0) > 0,
    activate: (state) => ({ ...state, faintedAllyCount: Number(state.faintedAllyCount ?? 0) > 0 ? state.faintedAllyCount : 1 }),
    deactivate: (state) => ({ ...state, faintedAllyCount: 0 }),
  },
  { id: "charged", group: "moves", moveId: "charge", labelKey: "battle.effect.charged", available: () => true, ...flag("charged") },
  { id: "glaiveRush", group: "moves", moveId: "glaiverush", labelKey: "battle.effect.glaiveRush", available: () => true, ...flag("glaiveRush") },
  { id: "electrified", group: "moves", moveId: "electrify", labelKey: "battle.effect.electrified", available: () => true, ...flag("electrified") },
  {
    id: "smackedDown", group: "moves", moveId: "smackdown", labelKey: "battle.effect.smackedDown",
    available: (state, context) => state?.smackedDown || !isGrounded({ types: baseTypes(state, context) }, { ...state, grounded: undefined }),
    ...flag("smackedDown"),
  },
  ...Object.keys(TYPE_EFFECTS).map(typeEffect),
  // Commander: a Tatsugiri ally inside Dondozo raises all its stats by 2 on entry. The +2 is added
  // to the current stages and stays editable (Intimidate still lowers Attack afterwards); the
  // change actually applied (less at the +6 cap) is kept in `commandedStages` so removing the
  // effect undoes exactly that. Dondozo is then the only target, so spread moves aimed at it skip
  // the 0.75x reduction (owner, per the in-game update notes; see docs/DECISIONS.md).
  {
    id: "commanded", group: "battle", labelKey: "battle.effect.commanded",
    available: (state) => state?.commanded || normalizeId(state?.pokemon?.id ?? state?.pokemon?.name) === "dondozo",
    isActive: (state) => Boolean(state?.commanded),
    activate: (state) => {
      const { stages, applied } = shiftStages(state?.stages, COMMANDER_BOOST);
      return { ...state, commanded: true, stages, commandedStages: applied };
    },
    deactivate: (state) => {
      const applied = state?.commandedStages ?? Object.fromEntries(COMMANDER_STATS.map((stat) => [stat, COMMANDER_BOOST]));
      const stages = { ...state?.stages };
      for (const stat of COMMANDER_STATS) stages[stat] = clampStage(Number(stages[stat] ?? 0) - Number(applied[stat] ?? 0));
      const { commandedStages: _applied, ...rest } = state ?? {};
      return { ...rest, commanded: false, stages };
    },
  },
  { id: "switchedIn", group: "battle", labelKey: "battle.effect.switchedIn", available: () => true, ...flag("switchedIn") },
];

const COMMANDER_BOOST = 2;
const COMMANDER_STATS = ["atk", "def", "spa", "spd", "spe"];

function clampStage(value) {
  return Math.max(-6, Math.min(6, value));
}

// Adds `amount` to each Commander stat; `applied` is the change that fit under the ±6 cap.
function shiftStages(stages = {}, amount) {
  const next = { ...stages };
  const applied = {};
  for (const stat of COMMANDER_STATS) {
    const before = Number(stages?.[stat] ?? 0);
    next[stat] = clampStage(before + amount);
    applied[stat] = next[stat] - before;
  }
  return { stages: next, applied };
}

const EFFECTS_BY_ID = new Map(BATTLE_EFFECTS.map((effect) => [effect.id, effect]));

export function battleEffect(id) {
  return EFFECTS_BY_ID.get(id) ?? null;
}

export function typeEffectIds(state) {
  const ids = Array.isArray(state?.typeEffects) ? state.typeEffects.filter((id) => Object.hasOwn(TYPE_EFFECTS, id)) : [];
  // A side soaked through an older Status menu counts as Soak applied first.
  return state?.soaked && !ids.includes("soak") ? ["soak", ...ids] : ids;
}

function baseTypes(state, context) {
  return context?.types ?? state?.pokemon?.types ?? [];
}

/** The effects active on a side, in registry order (type changes in the order applied). */
export function activeEffects(state, context = {}) {
  return BATTLE_EFFECTS.filter((effect) => effect.isActive(state) && effectApplies(effect, state, context));
}

/** The effects the Add menu offers a side: those that can apply and are not active yet. */
export function addableEffects(state, context = {}) {
  return BATTLE_EFFECTS.filter((effect) => !effect.isActive(state) && effectApplies(effect, state, context));
}

function effectApplies(effect, state, context) {
  return Boolean(effect.available(state, context));
}

export function setEffect(state, id, active, context = {}) {
  const effect = battleEffect(id);
  if (!effect) return state;
  return active ? effect.activate(state, context) : effect.deactivate(state, context);
}

/**
 * A side's current types after its type-changing effects, or null when it has none.
 * `otherTypes` are the opposing side's current types (for Reflect Type).
 */
export function effectiveSideTypes(state, otherTypes = []) {
  const ids = typeEffectIds(state);
  if (!ids.length || !state?.pokemon) return null;
  let current = { types: [...(state.pokemon.types ?? [])], added: null };
  for (const id of ids) current = TYPE_EFFECTS[id].apply(current, otherTypes);
  let types = [...new Set([...current.types, current.added].filter(Boolean))];
  if (ids.some((id) => TYPE_EFFECTS[id].hidesFlying)) {
    types = types.filter((type) => type !== "Flying");
    if (!types.length) types = ["Normal"];
  }
  return types;
}

/** Engine state for a side: maps the Battle-only effects to the fields calculateDamage reads. */
export function effectStateForCalc(state, otherState) {
  const otherTypes = effectiveSideTypes(otherState) ?? otherState?.pokemon?.types ?? [];
  const types = effectiveSideTypes(state, otherTypes);
  const { typeEffects: _typeEffects, smackedDown, ...rest } = state;
  return {
    ...rest,
    soaked: false,
    ...(types ? { typesOverride: types } : {}),
    ...(smackedDown ? { grounded: true } : {}),
  };
}
