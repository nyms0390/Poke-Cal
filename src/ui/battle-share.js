// Battle share links (pure): the two active sides and the field packed into a compact object for
// src/data/share-link.js, and read back into the stored-state shape that battle-page.js's
// restoreSideState already accepts. Only keys that differ from a fresh side are written, and only
// keys a fresh side has, with the same kind of value, are read back, so a hand-edited link can't
// add state the page doesn't know. See docs/DECISIONS.md "Share links".

import { createSideState } from "./battle-state.js";
import { createAmbientFieldState } from "./field-state.js";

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

function isPrimitiveLike(value) {
  return value === null || typeof value === "boolean" || (typeof value === "number" && Number.isFinite(value)) ||
    (typeof value === "string" && value.length <= MAX_STRING);
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function clamp(value, minimum, maximum) {
  return Math.max(minimum, Math.min(maximum, Math.trunc(value)));
}

// One shared value, checked against the fresh side's value for the same key; undefined drops it.
function readValue(key, value, fallback) {
  if (key === "sp" || key === "stages") {
    if (!isPlainObject(value)) return undefined;
    const [minimum, maximum] = key === "sp" ? [0, 32] : [-6, 6];
    const result = {};
    for (const stat of Object.keys(value)) {
      if ((key === "stages" && !(stat in fallback)) || typeof value[stat] !== "number" || !Number.isFinite(value[stat])) continue;
      if (key === "sp" && !["hp", "atk", "def", "spa", "spd", "spe"].includes(stat)) continue;
      result[stat] = clamp(value[stat], minimum, maximum);
    }
    return result;
  }
  if (key === "currentHpFraction") {
    return typeof value === "number" && value > 0 && value <= 1 ? value : undefined;
  }
  if (Array.isArray(fallback)) {
    if (!Array.isArray(value) || value.length > 4) return undefined;
    const ok = value.every((element) => isPrimitiveLike(element) ||
      (isPlainObject(element) && Object.values(element).every(isPrimitiveLike)));
    return ok ? value : undefined;
  }
  if (fallback === null) return isPrimitiveLike(value) ? value : undefined;
  if (typeof fallback === "number") return typeof value === "number" && Number.isFinite(value) ? value : undefined;
  if (typeof fallback === "boolean") return typeof value === "boolean" ? value : undefined;
  if (typeof fallback === "string") return typeof value === "string" && value.length <= MAX_STRING ? value : undefined;
  return undefined;
}

// A shared side as the stored-state shape restoreSideState reads ({ pokemon: { id }, … }), or null.
export function sideFromShare(shared) {
  if (!isPlainObject(shared) || typeof shared.pokemon !== "string" || !shared.pokemon) return null;
  const neutral = neutralSide();
  const stored = {
    pokemon: { id: shared.pokemon },
    ability: typeof shared.ability === "string" && shared.ability ? { id: shared.ability } : null,
    item: typeof shared.item === "string" && shared.item ? { id: shared.item } : null,
  };
  for (const [key, fallback] of Object.entries(neutral)) {
    if (SKIPPED_KEYS.has(key) || !(key in shared)) continue;
    const value = readValue(key, shared[key], fallback);
    if (value !== undefined) stored[key] = value;
  }
  return stored;
}

// The shared field merged over a neutral field (Trick Room and both side panels off).
export function fieldFromShare(shared) {
  const source = isPlainObject(shared) ? shared : {};
  const ambient = createAmbientFieldState({
    format: FORMATS.has(source.format) ? source.format : undefined,
    weather: typeof source.weather === "string" && source.weather.length <= MAX_STRING ? source.weather : undefined,
    terrain: typeof source.terrain === "string" && source.terrain.length <= MAX_STRING ? source.terrain : undefined,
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
