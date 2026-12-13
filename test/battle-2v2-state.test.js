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
  const url = await shareUrl("https://example.test/battle-2v2.html?x=1", TURN_SHARE_KEY, turnStatePayload({
    slots: full,
    actions: { foeLeft: { moveIndex: 1, target: "ownRight" } },
    field: { trickRoom: true, attackerSide: {}, defenderSide: {} },
  }));
  assert.match(url, /battle-2v2\.html#turn=2\./);
  const read = turnStateFromPayload(await readShareHash(new URL(url).hash, TURN_SHARE_KEY));
  assert.equal(read.slots.foeRight.pokemon.id, "d");
  assert.deepEqual(read.actions.foeLeft, { moveIndex: 1, target: "ownRight" });
  assert.equal(read.field.trickRoom, true);
});

test("Helping Hand comes from the ally's move and Friend Guard from the target's ally", async () => {
  const { allySupport, withAllySupport } = await import("../src/ui/battle-2v2-state.js");
  const slots = { ...full, foeRight: { ...full.foeRight, ability: { id: "friendguard", name: "Friend Guard" } } };
  const moves = { ownRight: { id: "helpinghand", target: "adjacentAlly", category: "Status" } };
  const support = allySupport({ slots, moves, attacker: "ownLeft", target: "foeLeft" });
  assert.equal(support.helpingHand, true);
  assert.equal(support.friendGuard, true);
  const other = allySupport({ slots, moves, attacker: "ownRight", target: "foeRight" });
  assert.equal(other.helpingHand, false);
  assert.equal(other.friendGuard, false);
  // No ally on the field, no support.
  const alone = allySupport({ slots: { ...slots, ownRight: null, foeRight: null }, moves, attacker: "ownLeft", target: "foeLeft" });
  assert.equal(alone.helpingHand, false);
  assert.equal(alone.friendGuard, false);
  const field = withAllySupport({ attackerSide: { helpingHand: true, tailwind: true }, defenderSide: { friendGuard: true } }, other, ["vesselofruin"]);
  assert.equal(field.attackerSide.helpingHand, false);
  assert.equal(field.attackerSide.tailwind, true);
  assert.equal(field.defenderSide.friendGuard, false);
  assert.deepEqual(field.bystanderAbilities, ["vesselofruin"]);
});

const withAbility = (state, id) => ({ ...state, ability: { id, name: id } });

test("ally abilities boost the attacker: Power Spot, Battery, Steely Spirit, Flower Gift and Plus/Minus", async () => {
  const { allySupport } = await import("../src/ui/battle-2v2-state.js");
  const pick = (allyAbility, ownAbility = "") => allySupport({
    slots: { ...full, ownLeft: withAbility(full.ownLeft, ownAbility), ownRight: withAbility(full.ownRight, allyAbility) },
    moves: {},
    attacker: "ownLeft",
    target: "foeLeft",
  });
  assert.equal(pick("powerspot").powerSpot, true);
  assert.equal(pick("battery").battery, true);
  assert.equal(pick("steelyspirit").steelySpirit, true);
  assert.equal(pick("flowergift").flowerGift, true);
  assert.equal(pick("minus", "plus").allyPlusMinus, true);
  assert.equal(pick("minus").allyPlusMinus, false);
  // The ally's Flower Gift also raises the target side's Sp. Def when it is the target's ally.
  const guarded = allySupport({ slots: { ...full, foeRight: withAbility(full.foeRight, "flowergift") }, moves: {}, attacker: "ownLeft", target: "foeLeft" });
  assert.equal(guarded.targetFlowerGift, true);
  // An ally hit by its partner's spread move gets no boost from that partner.
  assert.equal(allySupport({ slots: { ...full, ownRight: withAbility(full.ownRight, "battery") }, moves: {}, attacker: "ownLeft", target: "ownRight" }).battery, false);
});

test("bystanders are the two Pokémon that are neither attacker nor target", async () => {
  const { bystanderAbilities } = await import("../src/ui/battle-2v2-state.js");
  const slots = { ...full, ownRight: withAbility(full.ownRight, "swordofruin"), foeRight: withAbility(full.foeRight, "neutralizinggas") };
  assert.deepEqual(bystanderAbilities(slots, "ownLeft", "foeLeft"), ["swordofruin", "neutralizinggas"]);
  assert.deepEqual(bystanderAbilities(slots, "ownRight", "foeLeft"), ["neutralizinggas"]);
  assert.deepEqual(bystanderAbilities({ ...slots, foeRight: null }, "ownLeft", "foeLeft"), ["swordofruin"]);
});

test("entry stages: each foe's Intimidate counts, with the target's reactions, and editor stages win", async () => {
  const { entryStages, withEntryStages } = await import("../src/ui/battle-2v2-state.js");
  const slots = {
    ownLeft: withAbility(full.ownLeft, "defiant"),
    ownRight: withAbility(full.ownRight, "clearbody"),
    foeLeft: withAbility(full.foeLeft, "intimidate"),
    foeRight: withAbility(full.foeRight, "intimidate"),
  };
  const changes = entryStages(slots);
  assert.deepEqual(changes.ownLeft, { atk: 2 }); // two Intimidates, each -1 then Defiant +2
  assert.equal(changes.ownRight, undefined); // Clear Body
  assert.equal(changes.foeLeft, undefined);
  const plain = entryStages({ ...slots, ownLeft: withAbility(full.ownLeft, "blaze"), foeRight: withAbility(full.foeRight, "intrepidsword") });
  assert.deepEqual(plain.ownLeft, { atk: -1 });
  assert.deepEqual(plain.foeRight, { atk: 1 });
  assert.equal(withEntryStages({ ...full.ownLeft, stages: { atk: 0 } }, { atk: -1 }).stages.atk, -1);
  assert.equal(withEntryStages({ ...full.ownLeft, stages: { atk: 2 } }, { atk: -1 }).stages.atk, 2);
});

test("this turn's moves: Follow Me and Rage Powder redirect, Protect and the Guards block", async () => {
  const { applyTurnMoves } = await import("../src/ui/battle-2v2-state.js");
  const tackle = { id: "tackle", target: "normal", category: "Physical", type: "Normal", flags: { contact: 1 } };
  const rockSlide = { id: "rockslide", target: "allAdjacentFoes", category: "Physical", type: "Rock", flags: {} };
  const status = (id) => ({ id, target: "self", category: "Status", flags: {} });
  const run = (hits, moves, { slots = full, priority = {} } = {}) => applyTurnMoves(hits, { slots, moves, priorityOf: (key) => priority[key] ?? 0 });
  const single = [{ attacker: "ownLeft", target: "foeLeft", spread: false }];
  const spread = [{ attacker: "ownLeft", target: "foeLeft", spread: true }, { attacker: "ownLeft", target: "foeRight", spread: true }];

  assert.equal(run(single, { ownLeft: tackle, foeRight: status("followme") })[0].target, "foeRight");
  assert.equal(run(single, { ownLeft: tackle, foeRight: status("followme") })[0].redirected, true);
  // Spread moves and Fake Out (+3) are not redirected.
  assert.deepEqual(run(spread, { ownLeft: rockSlide, foeRight: status("followme") }).map((hit) => hit.target), ["foeLeft", "foeRight"]);
  assert.equal(run(single, { ownLeft: tackle, foeRight: status("followme") }, { priority: { ownLeft: 3 } })[0].target, "foeLeft");
  // Rage Powder doesn't pull Grass types; Stalwart ignores redirection.
  const grass = { ...full, ownLeft: { ...full.ownLeft, pokemon: { ...full.ownLeft.pokemon, types: ["Grass"] } } };
  assert.equal(run(single, { ownLeft: tackle, foeRight: status("ragepowder") }, { slots: grass })[0].target, "foeLeft");
  const stalwart = { ...full, ownLeft: withAbility(full.ownLeft, "stalwart") };
  assert.equal(run(single, { ownLeft: tackle, foeRight: status("followme") }, { slots: stalwart })[0].target, "foeLeft");
  // Lightning Rod pulls Electric moves.
  const rod = { ...full, foeRight: withAbility(full.foeRight, "lightningrod") };
  assert.equal(run(single, { ownLeft: { ...tackle, type: "Electric" } }, { slots: rod })[0].target, "foeRight");

  assert.equal(run(single, { ownLeft: tackle, foeLeft: status("protect") })[0].blockedBy, "protect");
  assert.equal(run(single, { ownLeft: { ...tackle, id: "feint" }, foeLeft: status("protect") })[0].blockedBy, null);
  const fist = { ...full, ownLeft: withAbility(full.ownLeft, "unseenfist") };
  assert.equal(run(single, { ownLeft: tackle, foeLeft: status("protect") }, { slots: fist })[0].blockedBy, null);
  assert.deepEqual(run(spread, { ownLeft: rockSlide, foeRight: status("wideguard") }).map((hit) => hit.blockedBy), ["wideguard", "wideguard"]);
  assert.equal(run(single, { ownLeft: tackle, foeRight: status("wideguard") })[0].blockedBy, null);
  assert.equal(run(single, { ownLeft: tackle, foeRight: status("quickguard") }, { priority: { ownLeft: 1 } })[0].blockedBy, "quickguard");
  assert.equal(run(single, { ownLeft: tackle, foeRight: status("quickguard") })[0].blockedBy, null);
});
