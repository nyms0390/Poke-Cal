// 2v2 calculator (battle-2v2.html), pure parts: the four field slots, who each move hits, the
// order the hits land on each target, and the saved page state. No DOM. The page controller is
// src/ui/battle-2v2-page.js; the hit sums are src/engine/combined-damage.js (turnDamage).
// See docs/DECISIONS.md "2v2 calculator".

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

/**
 * Support that comes from a Pokémon on the field, not from the field panels: Helping Hand when
 * the attacker's ally picked it this turn, and Friend Guard when the target's ally has it.
 * `moves` maps slot keys to the move each picked (null for none).
 */
export function allySupport({ slots, moves, attacker, target }) {
  const attackerAlly = allyOf(attacker);
  const targetAlly = allyOf(target);
  const present = (key) => Boolean(slots[key]?.pokemon);
  const id = (value) => String(value ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
  return {
    helpingHand: present(attackerAlly) && id(moves[attackerAlly]?.id) === "helpinghand",
    friendGuard: present(targetAlly) && targetAlly !== target && id(slots[targetAlly].ability?.id ?? slots[targetAlly].ability?.name) === "friendguard",
  };
}

/**
 * The field for one hit with the support above in place of the panels' own Helping Hand and
 * Friend Guard (the 2v2 page has no checkboxes for them).
 */
export function withAllySupport(hitField, support) {
  return {
    ...hitField,
    attackerSide: { ...hitField.attackerSide, helpingHand: support.helpingHand },
    defenderSide: { ...hitField.defenderSide, friendGuard: support.friendGuard },
  };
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
