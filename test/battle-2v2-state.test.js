import assert from "node:assert/strict";
import test from "node:test";

import {
  allyOf, createTurnStore, fieldForHit, hitsByTarget, moveTargeting, planHits, turnStateFromPayload, turnStatePayload,
} from "../src/ui/battle-2v2-state.js";
import { createSideState } from "../src/ui/battle-state.js";

const move = (target, category = "Physical") => ({ id: target, target, category });
const side = (id) => createSideState({ id, name: id, types: ["Normal"], baseStats: {} }, { nature: "Hardy", sp: {}, moves: [] });
const full = { ownLeft: side("a"), ownRight: side("b"), foeLeft: side("c"), foeRight: side("d") };

test("moves are sorted into single, both-foe, everyone and no-damage targeting", () => {
  assert.equal(moveTargeting(move("normal")), "single");
  assert.equal(moveTargeting(move("any")), "single");
  assert.equal(moveTargeting(move("allAdjacentFoes")), "foes");
  assert.equal(moveTargeting(move("allAdjacent")), "all");
  assert.equal(moveTargeting(move("normal", "Status")), "none");
  assert.equal(moveTargeting(move("self")), "none");
  assert.equal(moveTargeting(null), "none");
  assert.equal(allyOf("foeRight"), "foeLeft");
});

test("each move hits its chosen foe, both foes, or both foes and the ally", () => {
  const hits = planHits("own", full, {
    ownLeft: { move: move("normal"), target: "foeRight" },
    ownRight: { move: move("allAdjacent") },
  });
  assert.deepEqual(hits, [
    { attacker: "ownLeft", target: "foeRight", spread: false },
    { attacker: "ownRight", target: "foeLeft", spread: true },
    { attacker: "ownRight", target: "foeRight", spread: true },
    { attacker: "ownRight", target: "ownLeft", spread: true },
  ]);
  const rockSlide = planHits("foe", full, { foeLeft: { move: move("allAdjacentFoes") }, foeRight: { move: move("normal", "Status") } });
  assert.deepEqual(rockSlide.map(({ target }) => target), ["ownLeft", "ownRight"]);
});

test("a spread move with one target left hits at full power, and a missing target falls back", () => {
  const alone = { ...full, foeRight: null, ownRight: null };
  assert.deepEqual(planHits("own", alone, { ownLeft: { move: move("allAdjacent") } }), [
    { attacker: "ownLeft", target: "foeLeft", spread: false },
  ]);
  assert.deepEqual(planHits("own", alone, { ownLeft: { move: move("normal"), target: "foeRight" } }), [
    { attacker: "ownLeft", target: "foeLeft", spread: false },
  ]);
});

test("hits on each target are listed in move order", () => {
  const hits = [
    { attacker: "ownLeft", target: "foeLeft", spread: false },
    { attacker: "ownRight", target: "foeLeft", spread: false },
    { attacker: "ownRight", target: "foeRight", spread: false },
  ];
  const groups = hitsByTarget(hits, (a) => a === "ownRight");
  assert.deepEqual(groups.get("foeLeft").map(({ attacker }) => attacker), ["ownRight", "ownLeft"]);
  assert.deepEqual(groups.get("foeRight").map(({ attacker }) => attacker), ["ownRight"]);
});

test("each side's panel supplies its attackers' boosts and its own screens", () => {
  const field = { weather: "", attackerSide: { helpingHand: true }, defenderSide: { reflect: true } };
  assert.deepEqual(fieldForHit(field, "own", "foe"), { weather: "", attackerSide: { helpingHand: true }, defenderSide: { reflect: true } });
  assert.deepEqual(fieldForHit(field, "foe", "own"), { weather: "", attackerSide: { reflect: true }, defenderSide: { helpingHand: true } });
  assert.deepEqual(fieldForHit(field, "own", "own"), { weather: "", attackerSide: { helpingHand: true }, defenderSide: { helpingHand: true } });
});

test("the page state round-trips through storage and drops what it can't use", () => {
  const storage = new Map();
  const store = createTurnStore({ getItem: (key) => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) });
  store.write({
    slots: { ...full, foeRight: null },
    actions: { ownLeft: { moveIndex: 2, target: "foeRight" }, ownRight: { moveIndex: 9, target: "ownLeft" } },
    field: { format: "doubles", trickRoom: true, attackerSide: { tailwind: true }, defenderSide: {} },
  });
  const read = store.read();
  assert.equal(read.slots.ownLeft.pokemon.id, "a");
  assert.equal(read.slots.foeRight, null);
  assert.deepEqual(read.actions.ownLeft, { moveIndex: 2, target: "foeRight" });
  // An out-of-range move and a target on its own side are dropped.
  assert.deepEqual(read.actions.ownRight, { moveIndex: null, target: null });
  assert.equal(read.field.trickRoom, true);
  assert.equal(read.field.attackerSide.tailwind, true);
  assert.equal(turnStateFromPayload({ slots: {} }), null);
  assert.equal(turnStateFromPayload("nope"), null);
  assert.ok(turnStatePayload({ slots: full, actions: {}, field: {} }).slots.foeLeft);
});

test("a share link carries the same payload as the saved turn", async () => {
  const { readShareHash, shareUrl } = await import("../src/data/share-link.js");
  const { TURN_SHARE_KEY } = await import("../src/ui/battle-2v2-state.js");
  const url = shareUrl("https://example.test/battle-2v2.html?x=1", TURN_SHARE_KEY, turnStatePayload({
    slots: full,
    actions: { foeLeft: { moveIndex: 1, target: "ownRight" } },
    field: { trickRoom: true, attackerSide: {}, defenderSide: {} },
  }));
  assert.match(url, /battle-2v2\.html#turn=/);
  const read = turnStateFromPayload(readShareHash(new URL(url).hash, TURN_SHARE_KEY));
  assert.equal(read.slots.foeRight.pokemon.id, "d");
  assert.deepEqual(read.actions.foeLeft, { moveIndex: 1, target: "ownRight" });
  assert.equal(read.field.trickRoom, true);
});

test("Helping Hand comes from the ally's move and Friend Guard from the target's ally", async () => {
  const { allySupport, withAllySupport } = await import("../src/ui/battle-2v2-state.js");
  const slots = { ...full, foeRight: { ...full.foeRight, ability: { id: "friendguard", name: "Friend Guard" } } };
  const moves = { ownRight: { id: "helpinghand", target: "adjacentAlly", category: "Status" } };
  assert.deepEqual(allySupport({ slots, moves, attacker: "ownLeft", target: "foeLeft" }), { helpingHand: true, friendGuard: true });
  assert.deepEqual(allySupport({ slots, moves, attacker: "ownRight", target: "foeRight" }), { helpingHand: false, friendGuard: false });
  // No ally on the field, no support.
  assert.deepEqual(allySupport({ slots: { ...slots, ownRight: null, foeRight: null }, moves, attacker: "ownLeft", target: "foeLeft" }),
    { helpingHand: false, friendGuard: false });
  const field = withAllySupport({ attackerSide: { helpingHand: true, tailwind: true }, defenderSide: { friendGuard: true } }, { helpingHand: false, friendGuard: false });
  assert.deepEqual(field, { attackerSide: { helpingHand: false, tailwind: true }, defenderSide: { friendGuard: false } });
});
