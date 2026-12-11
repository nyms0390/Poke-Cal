// Battle share links (pure): the two active sides and the field packed into a compact object for
// src/data/share-link.js, and read back into the stored-state shape that battle-page.js's
// restoreSideState already accepts. Only keys that differ from a fresh side are written, and only
// keys with a reader in SIDE_READERS, holding a value the page can produce (a range or a list of
// choices per key), are read back, so a hand-edited link can't add state the page doesn't know
// or break it (a Speed modifier of 0, a type effect named "constructor"). The same readers clean
// a stored side (`sanitizeSideState`). See docs/DECISIONS.md "Share links".

import { createSideState } from "./battle-state.js";
import { createAmbientFieldState } from "./field-state.js";
import { TYPE_EFFECT_IDS } from "./battle-effects.js";
import { canonicalNature } from "../engine/natures.js";
import { normalizeTerrain, normalizeWeather } from "../engine/field.js";
import { TYPE_EFFECTIVENESS } from "../engine/type-chart.js";

export const CALC_SHARE_KEY = "calc";

const SIDES = ["attacker", "defender"];
const FIELD_SIDE_KEYS = ["helpingHand", "tailwind", "lightScreen", "reflect", "auroraVeil", "friendGuard"];
const FIELD_SIDES = ["attackerSide", "defenderSide"];
const FORMATS = new Set(["doubles", "singles"]);
// Set keys are always written, so a link keeps its set even if the receiver's defaults differ.
const ALWAYS_KEYS = new Set(["nature", "sp", "selectedMoveIds"]);
// Entries are written as ids and resolved by the page; `soaked` is a legacy alias of typeEffects.
const SKIPPED_KEYS = new Set(["pokemon", "ability", "item", "soaked"]);
const MAX_STRING = 40;
const WEATHERS = new Set(["", "SunnyDay", "RainDance", "Sandstorm", "Snowscape"]);
const TERRAINS = new Set(["", "Electric Terrain", "Grassy Terrain", "Misty Terrain", "Psychic Terrain"]);

function neutralSide() {
  return createSideState(null, { nature: "", sp: {}, ability: null, item: null, moves: [] });
}

function sameValue(left, right) {
  return JSON.stringify(left) === JSON.stringify(right);
}

function entryId(entry) {
  return entry?.id ? String(entry.id) : null;
}

export function sideShare(state) {
  if (!state?.pokemon?.id) return null;
  const neutral = neutralSide();
  const shared = { pokemon: String(state.pokemon.id), ability: entryId(state.ability), item: entryId(state.item) };
  for (const [key, fallback] of Object.entries(neutral)) {
    if (SKIPPED_KEYS.has(key) || !(key in state)) continue;
    if (ALWAYS_KEYS.has(key) || !sameValue(state[key], fallback)) shared[key] = state[key];
  }
  return shared;
}

export function fieldShare(field = {}) {
  const shared = {};
  const ambient = createAmbientFieldState();
  for (const key of Object.keys(ambient)) {
    if (field[key] !== undefined && field[key] !== ambient[key]) shared[key] = field[key];
  }
  if (field.trickRoom) shared.trickRoom = true;
  for (const side of FIELD_SIDES) {
    const on = FIELD_SIDE_KEYS.filter((key) => field[side]?.[key]);
    if (on.length) shared[side] = on;
  }
  return shared;
}

export function battleSharePayload({ attacker, defender, field }) {
  return { attacker: sideShare(attacker), defender: sideShare(defender), field: fieldShare(field) };
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function clamp(value, minimum, maximum) {
  return Math.max(minimum, Math.min(maximum, Math.trunc(value)));
}

const entryIdIn = (value) => typeof value === "string" && value.length > 0 && value.length <= MAX_STRING;
const isFiniteNumber = (value) => typeof value === "number" && Number.isFinite(value);
const boolean = (value) => (typeof value === "boolean" ? value : undefined);
const oneOf = (choices) => (value) => (choices.includes(value) ? value : undefined);
const integerIn = (minimum, maximum) => (value) =>
  (Number.isInteger(value) && value >= minimum && value <= maximum ? value : undefined);
const nullOr = (read) => (value) => (value === null ? null : read(value));
// A four-slot list (one entry per move slot); any bad entry drops the whole list.
const slots = (read) => (value) => {
  if (!Array.isArray(value) || value.length > 4) return undefined;
  const result = value.map(read);
  return result.includes(undefined) ? undefined : result;
};
const statsIn = (stats, minimum, maximum) => (value) => {
  if (!isPlainObject(value)) return undefined;
  const result = {};
  for (const stat of stats) {
    if (Object.hasOwn(value, stat) && isFiniteNumber(value[stat])) result[stat] = clamp(value[stat], minimum, maximum);
  }
  return result;
};
const moveId = (value) => (typeof value === "string" && /^[a-z0-9]{0,40}$/.test(value) ? value : undefined);
// Per-slot move options as move-conditions.js writes them: known keys, short string values.
const MOVE_OPTION_KEYS = ["hitCount", "targetMoved", "conditionOverride", "faintedAllyCount", "hitsReceived",
  "stockpileCount", "beatUpPartyCount", "metronomeUses", "allOut"];
const moveOptions = (value) => {
  if (!isPlainObject(value)) return undefined;
  const result = {};
  for (const key of MOVE_OPTION_KEYS) {
    if (Object.hasOwn(value, key) && typeof value[key] === "string" && /^(?:\d{1,2}|yes|no)$/.test(value[key])) result[key] = value[key];
  }
  return result;
};

// Every side key a link or stored state may carry, with the values the page can produce.
// test/battle-share.test.js fails when createSideState gains a key with no reader here.
export const SIDE_READERS = {
  nature: (value) => (value === "" ? "" : canonicalNature(typeof value === "string" ? value : "") ?? undefined),
  sp: statsIn(["hp", "atk", "def", "spa", "spd", "spe"], 0, 32),
  stages: statsIn(["atk", "def", "spa", "spd", "spe"], -6, 6),
  status: oneOf(["", "burn", "poison", "toxic", "paralysis", "sleep", "freeze"]),
  currentHpFraction: (value) => (isFiniteNumber(value) && value > 0 && value <= 1 ? value : undefined),
  selectedMoveIds: slots(moveId),
  selectedHitCounts: slots(nullOr(integerIn(1, 10))),
  targetMovedOverrides: slots(nullOr(boolean)),
  critMoves: slots(boolean),
  conditionOverrides: slots(nullOr(boolean)),
  moveOptionsBySlot: slots(moveOptions),
  singleTargetMoves: slots(boolean),
  allyPlusMinus: boolean,
  rivalry: oneOf(["off", "same", "opposite"]),
  switchedIn: boolean,
  faintedAllyCount: integerIn(0, 5),
  boosterEnergy: boolean,
  iceFaceIntact: boolean,
  disguiseIntact: boolean,
  slowStartActive: boolean,
  charged: boolean,
  flashFireActive: boolean,
  glaiveRush: boolean,
  electrified: boolean,
  smackedDown: boolean,
  typeEffects: (value) => (Array.isArray(value) && value.length <= TYPE_EFFECT_IDS.length &&
    value.every((id) => TYPE_EFFECT_IDS.includes(id)) && new Set(value).size === value.length ? value : undefined),
  itemConsumed: boolean,
  speedMultiplier: oneOf([0.5, 1, 1.5, 2]),
  typeChangeUsed: boolean,
  // Tatsugiri commanding: not on a fresh side, kept in storage only (battle-effects.js).
  commanded: boolean,
  commandedStages: statsIn(["atk", "def", "spa", "spd", "spe"], 0, 2),
  typeChangeType: (value) => (value === "" || (typeof value === "string" && Object.hasOwn(TYPE_EFFECTIVENESS, value)) ? value : undefined),
};

// One shared value checked by its key's reader; undefined drops it.
function readValue(key, value) {
  return Object.hasOwn(SIDE_READERS, key) ? SIDE_READERS[key](value) : undefined;
}

/**
 * A stored side with every key that fails its reader dropped (the caller fills those from a
 * fresh side). `pokemon`, `ability` and `item` pass through for the caller to resolve, and
 * the legacy `soaked` flag stays when it is a boolean.
 */
export function sanitizeSideState(stored) {
  if (!isPlainObject(stored)) return null;
  const result = {};
  for (const key of ["pokemon", "ability", "item"]) {
    if (Object.hasOwn(stored, key)) result[key] = stored[key];
  }
  if (typeof stored.soaked === "boolean") result.soaked = stored.soaked;
  for (const key of Object.keys(SIDE_READERS)) {
    if (!Object.hasOwn(stored, key)) continue;
    const value = readValue(key, stored[key]);
    if (value !== undefined) result[key] = value;
  }
  return result;
}

// A shared side as the stored-state shape restoreSideState reads ({ pokemon: { id }, … }), or null.
export function sideFromShare(shared) {
  if (!isPlainObject(shared) || !entryIdIn(shared.pokemon)) return null;
  const stored = {
    pokemon: { id: shared.pokemon },
    ability: entryIdIn(shared.ability) ? { id: shared.ability } : null,
    item: entryIdIn(shared.item) ? { id: shared.item } : null,
  };
  for (const key of Object.keys(SIDE_READERS)) {
    if (!Object.hasOwn(shared, key)) continue;
    const value = readValue(key, shared[key]);
    if (value !== undefined) stored[key] = value;
  }
  return stored;
}

// The shared field merged over a neutral field (Trick Room and both side panels off).
export function fieldFromShare(shared) {
  const source = isPlainObject(shared) ? shared : {};
  const ambient = createAmbientFieldState({
    format: FORMATS.has(source.format) ? source.format : undefined,
    weather: typeof source.weather === "string" && WEATHERS.has(normalizeWeather(source.weather)) ? normalizeWeather(source.weather) : undefined,
    terrain: typeof source.terrain === "string" && TERRAINS.has(normalizeTerrain(source.terrain)) ? normalizeTerrain(source.terrain) : undefined,
    gravity: source.gravity === true,
  });
  const field = { ...ambient, trickRoom: source.trickRoom === true };
  for (const side of FIELD_SIDES) {
    const on = new Set(Array.isArray(source[side]) ? source[side] : []);
    field[side] = Object.fromEntries(FIELD_SIDE_KEYS.map((key) => [key, on.has(key)]));
  }
  return field;
}

export function battleFromShare(payload) {
  if (!isPlainObject(payload)) return null;
  const sides = Object.fromEntries(SIDES.map((side) => [side, sideFromShare(payload[side])]));
  if (!sides.attacker && !sides.defender) return null;
  return { ...sides, field: fieldFromShare(payload.field) };
}

// Where a shared side goes on its team: over the member of the same species, else the first
// empty slot, else over the active member (`replaced` names that case for the status line).
export function planSharedSlot(team, pokemonId, normalize = (value) => String(value ?? "")) {
  const slots = team?.slots ?? [];
  const same = slots.findIndex((slot) => slot && normalize(slot.pokemon?.id) === normalize(pokemonId));
  if (same >= 0) return { index: same, replaced: false };
  const empty = slots.findIndex((slot) => !slot);
  if (empty >= 0) return { index: empty, replaced: false };
  return { index: team?.activeIndex ?? 0, replaced: true };
}
