// 2v2 calculator (battle-2v2.html), pure parts: the four field slots, who each move hits, the
// order the hits land on each target, and the saved page state. No DOM. The page controller is
// src/ui/battle-2v2-page.js; the hit sums are src/engine/combined-damage.js (turnDamage).
// See docs/DECISIONS.md "2v2 calculator".

import { entryStageChanges } from "../data/matchups.js";
import { compareMoveOrder } from "../engine/battle-order.js";
import { fieldFromShare, fieldShare, sideFromShare, sideShare } from "./battle-share.js";

export const SLOT_KEYS = ["ownLeft", "ownRight", "foeLeft", "foeRight"];
export const TURN_STORAGE_KEY = "pokecal.battle-2v2.v1";
// Share links: "#turn=…" (src/data/share-link.js), the same payload as the saved state.
export const TURN_SHARE_KEY = "turn";

const SIDE_SLOTS = { own: ["ownLeft", "ownRight"], foe: ["foeLeft", "foeRight"] };

export function slotSide(slot) {
  return slot.startsWith("own") ? "own" : "foe";
}

export function sideSlots(side) {
  return SIDE_SLOTS[side];
}

export function opposingSide(side) {
  return side === "own" ? "foe" : "own";
}

export function allyOf(slot) {
  return sideSlots(slotSide(slot)).find((key) => key !== slot);
}

/**
 * Who a move can hit: "none" (status moves and moves on the user or its ally), "single" (one
 * chosen foe), "foes" (both foes, e.g. Rock Slide) or "all" (both foes and the ally, e.g.
 * Earthquake).
 */
export function moveTargeting(move) {
  if (!move || move.category === "Status") return "none";
  if (move.target === "allAdjacentFoes") return "foes";
  if (move.target === "allAdjacent") return "all";
  if (["normal", "any", "randomNormal", "adjacentFoe", "scripted"].includes(move.target)) return "single";
  return "none";
}

/**
 * Every hit of one side's turn: [{ attacker, target, spread }]. `slots` maps slot keys to side
 * states (null for an empty slot); `actions` maps slot keys to { move, target } (move is the
 * move object, target a foe slot key for single-target moves). A spread move that finds only
 * one target hits it with full power, as in the games.
 */
export function planHits(side, slots, actions) {
  const foes = sideSlots(opposingSide(side)).filter((key) => slots[key]?.pokemon);
  const hits = [];
  for (const attacker of sideSlots(side)) {
    if (!slots[attacker]?.pokemon) continue;
    const action = actions[attacker];
    const targeting = moveTargeting(action?.move);
    let targets = [];
    if (targeting === "single") {
      const chosen = foes.includes(action.target) ? action.target : foes[0];
      targets = chosen ? [chosen] : [];
    } else if (targeting === "foes") {
      targets = foes;
    } else if (targeting === "all") {
      const ally = allyOf(attacker);
      targets = [...foes, ...(slots[ally]?.pokemon ? [ally] : [])];
    }
    const spread = targets.length > 1;
    for (const target of targets) hits.push({ attacker, target, spread });
  }
  return hits;
}

/**
 * The same hits grouped by target, each list in the order the hits land. `moveFirst(a, b)`
 * returns true when attacker slot `a` moves before `b`.
 */
export function hitsByTarget(hits, moveFirst) {
  const groups = new Map();
  for (const hit of hits) groups.set(hit.target, [...(groups.get(hit.target) ?? []), hit]);
  for (const [target, list] of groups) {
    groups.set(target, [...list].sort((a, b) => {
      if (a.attacker === b.attacker) return 0;
      return moveFirst(a.attacker, b.attacker) ? -1 : 1;
    }));
  }
  return groups;
}

/**
 * Whether ally slot `a` moves before ally `b` (same side of the field, so the same Tailwind).
 * A Speed tie goes to the left slot, so the result is stable.
 */
export function allyMovesFirst({ a, b, slotA, slotB, moveA, moveB, field, tailwind = false }) {
  const order = compareMoveOrder({
    attacker: { ...a, tailwind },
    defender: { ...b, tailwind },
    attackerMove: moveA,
    defenderMove: moveB,
    trickRoom: Boolean(field?.trickRoom),
    field,
  });
  if (order.firstSide === "tie") return SLOT_KEYS.indexOf(slotA) < SLOT_KEYS.indexOf(slotB);
  return order.firstSide === "attacker";
}

/**
 * The field as Battle stores it, seen from one side: its own panel supplies the attacker's
 * boosts and the other panel the defender's screens (see buildCalcInput). `targetSide` is the
 * side being hit (an ally hit by its partner's spread move uses its own panel for both).
 */
export function fieldForHit(field, attackerSide, targetSide) {
  const panel = (side) => (side === "own" ? field.attackerSide : field.defenderSide);
  return { ...field, attackerSide: panel(attackerSide), defenderSide: panel(targetSide) };
}

const id = (value) => String(value ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
const abilityId = (state) => id(state?.ability?.id ?? state?.ability?.name);
const itemId = (state) => id(state?.item?.id ?? state?.item?.name);
const present = (slots, key) => Boolean(key && slots[key]?.pokemon);

/**
 * Support that comes from a Pokémon on the field, not from the field panels: Helping Hand when
 * the attacker's ally picked it this turn; Power Spot, Battery, Steely Spirit, Flower Gift and
 * Plus/Minus from the attacker's ally; Friend Guard and Flower Gift from the target's ally.
 * `moves` maps slot keys to the move each picked (null for none).
 */
export function allySupport({ slots, moves, attacker, target }) {
  const attackerAlly = allyOf(attacker);
  const targetAlly = allyOf(target);
  const helper = present(slots, attackerAlly) && attackerAlly !== target ? abilityId(slots[attackerAlly]) : "";
  const guard = present(slots, targetAlly) && targetAlly !== target ? abilityId(slots[targetAlly]) : "";
  const own = abilityId(slots[attacker]);
  return {
    helpingHand: present(slots, attackerAlly) && id(moves[attackerAlly]?.id) === "helpinghand",
    powerSpot: helper === "powerspot",
    battery: helper === "battery",
    steelySpirit: helper === "steelyspirit",
    flowerGift: helper === "flowergift",
    allyPlusMinus: ["plus", "minus"].includes(own) && ["plus", "minus"].includes(helper),
    friendGuard: guard === "friendguard",
    targetFlowerGift: guard === "flowergift",
  };
}

/**
 * The field for one hit with the support above in place of the panels' own Helping Hand and
 * Friend Guard (the 2v2 page has no checkboxes for them), plus the bystanders' abilities.
 */
export function withAllySupport(hitField, support, bystanderAbilities = []) {
  return {
    ...hitField,
    bystanderAbilities,
    attackerSide: {
      ...hitField.attackerSide,
      helpingHand: support.helpingHand,
      powerSpot: support.powerSpot,
      battery: support.battery,
      steelySpirit: support.steelySpirit,
      flowerGift: support.flowerGift,
    },
    defenderSide: { ...hitField.defenderSide, friendGuard: support.friendGuard, flowerGift: support.targetFlowerGift },
  };
}

// Abilities of the Pokémon on the field other than the attacker and the target (Ruin
// abilities, auras, Neutralizing Gas, Cloud Nine and Air Lock act field-wide).
export function bystanderAbilities(slots, attacker, target) {
  return SLOT_KEYS
    .filter((key) => key !== attacker && key !== target && present(slots, key))
    .map((key) => abilityId(slots[key]))
    .filter(Boolean);
}

/**
 * Stage changes from abilities on entry, per slot: each foe's Intimidate (with the reactions in
 * entryStageChanges: Clear Body and similar, Guard Dog, Contrary, Simple, Defiant, Competitive,
 * Mirror Armor), plus the Pokémon's own Intrepid Sword and Special Order once. Download needs the
 * foes' defenses, so it is left to the set editor's Stage column.
 */
export function entryStages(slots) {
  const result = {};
  for (const key of SLOT_KEYS) {
    if (!present(slots, key)) continue;
    const own = slots[key].ability;
    const changes = { ...entryStageChanges(own, null) };
    for (const foe of sideSlots(opposingSide(slotSide(key)))) {
      if (!present(slots, foe)) continue;
      const withFoe = entryStageChanges(own, slots[foe].ability);
      const base = entryStageChanges(own, null);
      for (const stat of new Set([...Object.keys(withFoe), ...Object.keys(base)])) {
        const delta = (withFoe[stat] ?? 0) - (base[stat] ?? 0);
        if (delta) changes[stat] = (changes[stat] ?? 0) + delta;
      }
    }
    const nonzero = Object.fromEntries(Object.entries(changes).filter(([stat, value]) => value !== 0 && stat !== "spe"));
    if (Object.keys(nonzero).length) result[key] = nonzero;
  }
  return result;
}

// The entry changes applied to a side state: only stats whose stage is still 0, so a stage set
// in the editor wins (as Battle's implied stage defaults do).
export function withEntryStages(state, changes = {}) {
  if (!state || Object.keys(changes).length === 0) return state;
  const stages = { ...(state.stages ?? {}) };
  for (const [stat, value] of Object.entries(changes)) {
    if ((stages[stat] ?? 0) === 0) stages[stat] = Math.max(-6, Math.min(6, value));
  }
  return { ...state, stages };
}

// ---------- This turn's protection and redirection ----------

const PROTECT_MOVES = new Set([
  "protect", "detect", "spikyshield", "kingsshield", "banefulbunker", "silktrap", "burningbulwark", "obstruct",
]);
const REDIRECT_MOVES = new Set(["followme", "ragepowder"]);
const REDIRECT_ABILITIES = { lightningrod: "Electric", stormdrain: "Water" };
const IGNORES_REDIRECTION = new Set(["stalwart", "propellertail"]);

/**
 * Applies the moves picked this turn to the planned hits: Follow Me and Rage Powder (then
 * Lightning Rod and Storm Drain for their type) pull single-target hits from the other side to
 * the user, except moves faster than Follow Me's +2 (Fake Out), Stalwart, Propeller Tail, Snipe
 * Shot, and Rage Powder against Grass types, Overcoat or Safety Goggles. Then Protect and the
 * like block hits on their user (Feint goes through, and Unseen Fist for contact moves), Wide
 * Guard blocks spread moves on its side and Quick Guard blocks priority moves on its side.
 * `priorityOf(slot)` is the effective priority of that slot's move. Returns the hits with
 * `target` updated and `blockedBy` (a move id) on blocked ones.
 */
export function applyTurnMoves(hits, { slots, moves, priorityOf }) {
  const chose = (key, ids) => present(slots, key) && ids.has(id(moves[key]?.id));
  return hits.map((hit) => {
    const move = moves[hit.attacker];
    const moveId = id(move?.id);
    const attacker = slots[hit.attacker];
    let target = hit.target;
    const targetSide = slotSide(target);
    const fromFoe = slotSide(hit.attacker) !== targetSide;
    if (fromFoe && moveTargeting(move) === "single" && moveId !== "snipeshot" && !IGNORES_REDIRECTION.has(abilityId(attacker))) {
      const sideKeys = sideSlots(targetSide);
      const follower = priorityOf(hit.attacker) <= 2 && sideKeys.find((key) => {
        if (!chose(key, REDIRECT_MOVES)) return false;
        if (id(moves[key]?.id) !== "ragepowder") return true;
        const grass = (attacker.pokemon?.types ?? []).includes("Grass");
        return !grass && abilityId(attacker) !== "overcoat" && itemId(attacker) !== "safetygoggles";
      });
      const rod = !follower && sideKeys.find((key) => present(slots, key) && REDIRECT_ABILITIES[abilityId(slots[key])] === move?.type);
      target = follower || rod || target;
    }
    let blockedBy = null;
    if (moveId !== "feint") {
      const unseenFist = abilityId(attacker) === "unseenfist" && Boolean(move?.flags?.contact);
      if (!unseenFist && chose(target, PROTECT_MOVES)) blockedBy = id(moves[target].id);
      const guardSide = sideSlots(slotSide(target));
      if (!blockedBy && ["foes", "all"].includes(moveTargeting(move)) && guardSide.some((key) => chose(key, new Set(["wideguard"])))) {
        blockedBy = "wideguard";
      }
      if (!blockedBy && priorityOf(hit.attacker) > 0 && guardSide.some((key) => chose(key, new Set(["quickguard"])))) {
        blockedBy = "quickguard";
      }
    }
    return { ...hit, target, redirected: target !== hit.target, blockedBy };
  });
}

// ---------- Saved state ----------

export function turnStatePayload({ slots, actions, field }) {
  return {
    slots: Object.fromEntries(SLOT_KEYS.map((key) => [key, sideShare(slots[key])])),
    actions: Object.fromEntries(SLOT_KEYS.map((key) => [key, {
      move: Number.isInteger(actions[key]?.moveIndex) ? actions[key].moveIndex : null,
      target: SLOT_KEYS.includes(actions[key]?.target) ? actions[key].target : null,
    }])),
    field: fieldShare(field),
  };
}

// The saved payload read back through the share-link whitelist: { slots, actions, field }, or
// null when nothing usable is stored. Slots come back in the stored-state shape
// ({ pokemon: { id }, … }) for the page to resolve against its catalogs.
export function turnStateFromPayload(payload) {
  if (!payload || typeof payload !== "object") return null;
  const slots = Object.fromEntries(SLOT_KEYS.map((key) => [key, sideFromShare(payload.slots?.[key])]));
  if (!SLOT_KEYS.some((key) => slots[key])) return null;
  const actions = Object.fromEntries(SLOT_KEYS.map((key) => {
    const stored = payload.actions?.[key] ?? {};
    const moveIndex = Number.isInteger(stored.move) && stored.move >= 0 && stored.move < 4 ? stored.move : null;
    const target = SLOT_KEYS.includes(stored.target) && slotSide(stored.target) !== slotSide(key) ? stored.target : null;
    return [key, { moveIndex, target }];
  }));
  return { slots, actions, field: fieldFromShare(payload.field) };
}

export function createTurnStore(storage) {
  return {
    read() {
      try {
        return turnStateFromPayload(JSON.parse(storage?.getItem(TURN_STORAGE_KEY) ?? "null"));
      } catch {
        return null;
      }
    },
    write(state) {
      try {
        storage?.setItem(TURN_STORAGE_KEY, JSON.stringify(turnStatePayload(state)));
      } catch {
        // Storage full or blocked: the page still works for this visit.
      }
    },
  };
}
