import assert from "node:assert/strict";
import test from "node:test";

import {
  MAX_SHARE_HASH_LENGTH,
  decodeSharePayload,
  encodeSharePayload,
  readShareHash,
  shareUrl,
  teamFromShare,
  teamSharePayload,
  urlWithoutHash,
} from "../src/data/share-link.js";
import {
  battleFromShare,
  battleSharePayload,
  fieldFromShare,
  fieldShare,
  planSharedSlot,
  sideFromShare,
  sideShare,
} from "../src/ui/battle-share.js";
import { createSideState } from "../src/ui/battle-state.js";

test("share payloads round-trip through URL-safe base64, Chinese text included", () => {
  const value = { v: 1, name: "雨天隊 Rain", list: [1, null, true] };
  const encoded = encodeSharePayload(value);
  assert.match(encoded, /^[A-Za-z0-9_-]+$/);
  assert.deepEqual(decodeSharePayload(encoded), value);
});

test("broken or oversized share text decodes to null", () => {
  assert.equal(decodeSharePayload(""), null);
  assert.equal(decodeSharePayload("not base64!"), null);
  assert.equal(decodeSharePayload(encodeSharePayload("x").slice(0, 1)), null);
  assert.equal(decodeSharePayload("A".repeat(MAX_SHARE_HASH_LENGTH + 1)), null);
});

test("readShareHash needs the key and the current version", () => {
  const url = shareUrl("https://example.test/Poke-Cal/battle.html?left=pikachu#old", "calc", { a: 1 });
  const parsed = new URL(url);
  assert.equal(parsed.search, "");
  assert.deepEqual(readShareHash(parsed.hash, "calc"), { v: 1, a: 1 });
  assert.equal(readShareHash(parsed.hash, "team"), null);
  assert.equal(readShareHash(`#calc=${encodeSharePayload({ v: 2, a: 1 })}`, "calc"), null);
  assert.equal(readShareHash("", "calc"), null);
});

test("urlWithoutHash drops only the hash", () => {
  assert.equal(urlWithoutHash("https://example.test/a/battle.html?x=1#calc=abc"), "/a/battle.html?x=1");
  assert.equal(urlWithoutHash("https://example.test/a/battle.html"), null);
});

test("a team shares as its name and pastes, and reads back as one paste", () => {
  const team = { id: "t1", name: "Sun", members: ["Charizard @ Charcoal\n- Heat Wave", "Venusaur\n- Sleep Powder"] };
  const payload = teamSharePayload(team);
  assert.deepEqual(payload, { name: "Sun", members: team.members });
  assert.deepEqual(teamFromShare(payload), { name: "Sun", paste: `${team.members[0]}\n\n${team.members[1]}` });
  assert.equal(teamFromShare({ name: "Empty", members: [] }), null);
  assert.equal(teamFromShare({ members: "Charizard" }), null);
});

function sideFor(id, overrides = {}) {
  const state = createSideState({ id, name: id }, {
    nature: "Timid",
    sp: { hp: 2, atk: 0, def: 0, spa: 32, spd: 0, spe: 32 },
    ability: { id: "blaze", name: "Blaze" },
    item: { id: "charcoal", name: "Charcoal" },
    moves: [{ id: "heatwave" }, { id: "airslash" }, { id: "protect" }],
  });
  return { ...state, ...overrides };
}

test("a side shares its set and only the state that differs from a fresh side", () => {
  const shared = sideShare(sideFor("charizard", { stages: { atk: 0, def: 0, spa: 1, spd: 0, spe: 0 }, status: "brn" }));
  assert.equal(shared.pokemon, "charizard");
  assert.equal(shared.ability, "blaze");
  assert.equal(shared.item, "charcoal");
  assert.equal(shared.nature, "Timid");
  assert.deepEqual(shared.selectedMoveIds, ["heatwave", "airslash", "protect", ""]);
  assert.equal(shared.status, "brn");
  assert.equal(shared.stages.spa, 1);
  assert.equal("critMoves" in shared, false);
  assert.equal("currentHpFraction" in shared, false);
  assert.equal(sideShare(null), null);
});

test("a shared side reads back into the stored-state shape", () => {
  const state = sideFor("charizard", { currentHpFraction: 0.5, critMoves: [true, false, false, false], tailwind: true });
  const stored = sideFromShare(JSON.parse(JSON.stringify(sideShare(state))));
  assert.deepEqual(stored.pokemon, { id: "charizard" });
  assert.deepEqual(stored.ability, { id: "blaze" });
  assert.deepEqual(stored.item, { id: "charcoal" });
  assert.equal(stored.currentHpFraction, 0.5);
  assert.deepEqual(stored.critMoves, [true, false, false, false]);
  assert.deepEqual(stored.sp, state.sp);
  assert.equal("tailwind" in stored, false);
});

test("a hand-edited side drops unknown keys and clamps or drops bad values", () => {
  const stored = sideFromShare({
    pokemon: "charizard",
    ability: 5,
    sp: { spa: 99, spe: -3, hp: "x", bogus: 4 },
    stages: { atk: 9, foo: 2 },
    currentHpFraction: 2,
    status: "x".repeat(200),
    critMoves: "yes",
    selectedMoveIds: ["a", "b", "c", "d", "e"],
    __proto__evil: true,
    constructor: "nope",
  });
  assert.equal(stored.ability, null);
  assert.deepEqual(stored.sp, { spa: 32, spe: 0 });
  assert.deepEqual(stored.stages, { atk: 6 });
  for (const key of ["currentHpFraction", "status", "critMoves", "selectedMoveIds", "__proto__evil", "constructor"]) {
    assert.equal(Object.hasOwn(stored, key), false, key);
  }
  assert.equal(sideFromShare({ pokemon: "" }), null);
  assert.equal(sideFromShare("charizard"), null);
});

test("the field shares only what is on and reads back over a neutral field", () => {
  const field = {
    format: "doubles", weather: "SunnyDay", terrain: "", gravity: false, trickRoom: true,
    attackerSide: { helpingHand: true, tailwind: true, lightScreen: false, reflect: false, auroraVeil: false, friendGuard: false },
    defenderSide: { helpingHand: false, tailwind: false, lightScreen: false, reflect: true, auroraVeil: false, friendGuard: false },
  };
  const shared = fieldShare(field);
  assert.deepEqual(shared, { weather: "SunnyDay", trickRoom: true, attackerSide: ["helpingHand", "tailwind"], defenderSide: ["reflect"] });
  assert.deepEqual(fieldFromShare(shared), field);
  assert.equal(fieldFromShare({ format: "triples" }).format, "doubles");
});

test("battleFromShare needs at least one side", () => {
  const payload = JSON.parse(JSON.stringify(battleSharePayload({ attacker: sideFor("charizard"), defender: null, field: {} })));
  const battle = battleFromShare(payload);
  assert.equal(battle.attacker.pokemon.id, "charizard");
  assert.equal(battle.defender, null);
  assert.equal(battle.field.format, "doubles");
  assert.equal(battleFromShare({ attacker: null, defender: null }), null);
  assert.equal(battleFromShare(null), null);
});

test("a shared side goes over the same species, else an empty slot, else the active member", () => {
  const slot = (id) => ({ pokemon: { id } });
  assert.deepEqual(planSharedSlot({ slots: [slot("a"), slot("b"), null], activeIndex: 0 }, "b"), { index: 1, replaced: false });
  assert.deepEqual(planSharedSlot({ slots: [slot("a"), null, null], activeIndex: 0 }, "c"), { index: 1, replaced: false });
  assert.deepEqual(planSharedSlot({ slots: [slot("a"), slot("b")], activeIndex: 1 }, "c"), { index: 1, replaced: true });
});
