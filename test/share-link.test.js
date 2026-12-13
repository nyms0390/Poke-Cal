import assert from "node:assert/strict";
import test from "node:test";

import {
  MAX_SHARE_HASH_LENGTH,
  MAX_SHARE_JSON_BYTES,
  SHARE_KEY_ALIASES,
  decodeAnySharePayload,
  decodeSharePayload,
  encodeCompactSharePayload,
  encodeSharePayload,
  hasShareHash,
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
  SIDE_READERS,
  sanitizeSideState,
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

test("readShareHash needs the key and the current version", async () => {
  const url = await shareUrl("https://example.test/Poke-Cal/battle.html?left=pikachu#old", "calc", { a: 1 });
  const parsed = new URL(url);
  assert.equal(parsed.search, "");
  assert.match(parsed.hash, /^#calc=2\.[A-Za-z0-9_-]+$/);
  assert.deepEqual(await readShareHash(parsed.hash, "calc"), { v: 1, a: 1 });
  assert.equal(await readShareHash(parsed.hash, "team"), null);
  assert.equal(await readShareHash(`#calc=${encodeSharePayload({ v: 2, a: 1 })}`, "calc"), null);
  assert.equal(await readShareHash(`#calc=${await encodeCompactSharePayload({ v: 2, a: 1 })}`, "calc"), null);
  assert.equal(await readShareHash("", "calc"), null);
  assert.equal(hasShareHash(parsed.hash, "calc"), true);
  assert.equal(hasShareHash(parsed.hash, "team"), false);
  assert.equal(hasShareHash("#calc=", "calc"), false);
});

test("links made before compact links still open", async () => {
  // A link copied on 2026-12-10, before compact links: plain base64url JSON.
  const payload = { v: 1, attacker: { pokemon: "incineroar", sp: { hp: 32, atk: 2 }, selectedMoveIds: ["fakeout"] }, field: { trickRoom: true } };
  const old = `#calc=${encodeSharePayload(payload)}`;
  assert.match(old, /^#calc=eyJ/);
  assert.deepEqual(await readShareHash(old, "calc"), payload);
});

test("compact links round-trip every aliased key, Chinese text included, and are shorter", async () => {
  const value = Object.fromEntries(Object.keys(SHARE_KEY_ALIASES).map((key, index) => [key, { [key]: [index, null, "雨"] }]));
  const compact = await encodeCompactSharePayload(value);
  assert.match(compact, /^2\.[A-Za-z0-9_-]+$/);
  assert.deepEqual(await decodeAnySharePayload(compact), value);
  assert.ok(compact.length < encodeSharePayload(value).length / 2);
  // Keys that look like codes, or start with the escape, read back as written.
  const tricky = { a: 1, "~a": 2, "~~": 3, attacker: { s: 4, sp: 5 } };
  assert.deepEqual(await decodeAnySharePayload(await encodeCompactSharePayload(tricky)), tricky);
});

test("compact key codes are unique and never collide with a long key", () => {
  const codes = Object.values(SHARE_KEY_ALIASES);
  assert.equal(new Set(codes).size, codes.length);
  for (const code of codes) assert.equal(Object.hasOwn(SHARE_KEY_ALIASES, code), false, code);
  // Every side key the Battle readers accept has a code, so new keys get one too.
  for (const key of Object.keys(SIDE_READERS)) assert.ok(Object.hasOwn(SHARE_KEY_ALIASES, key), key);
});

test("broken or oversized compact text decodes to null", async () => {
  assert.equal(await decodeAnySharePayload("2."), null);
  assert.equal(await decodeAnySharePayload("2.not base64!"), null);
  assert.equal(await decodeAnySharePayload("2.AAAA"), null);
  assert.equal(await decodeAnySharePayload(`2.${"A".repeat(MAX_SHARE_HASH_LENGTH)}`), null);
  // A small link that would inflate past the cap (a zip bomb) is refused.
  const bomb = await encodeCompactSharePayload({ v: 1, name: "x".repeat(MAX_SHARE_JSON_BYTES + 10) });
  assert.ok(bomb.length < 1000);
  assert.equal(await decodeAnySharePayload(bomb), null);
});

test("a real Battle calc link is less than half as long as the first links", async () => {
  const attacker = sideFor("incineroar", { nature: "Careful", sp: { hp: 32, atk: 2, def: 10, spa: 0, spd: 22, spe: 0 },
    ability: { id: "intimidate" }, item: { id: "sitrusberry" }, selectedMoveIds: ["fakeout", "flareblitz", "partingshot", "knockoff"] });
  const defender = sideFor("garchomp", { nature: "Jolly", sp: { hp: 2, atk: 32, def: 0, spa: 0, spd: 0, spe: 32 },
    ability: { id: "roughskin" }, item: { id: "choicescarf" }, selectedMoveIds: ["earthquake", "rockslide", "dragonclaw", "protect"],
    stages: { atk: -1, def: 0, spa: 0, spd: 0, spe: 0 } });
  const payload = battleSharePayload({ attacker, defender, field: { weather: "SunnyDay", attackerSide: { tailwind: true } } });
  const compact = await shareUrl("https://example.test/battle.html", "calc", payload);
  const plain = `https://example.test/battle.html#calc=${encodeSharePayload({ v: 1, ...payload })}`;
  assert.ok(compact.length * 2 < plain.length, `${compact.length} vs ${plain.length}`);
  assert.deepEqual(battleFromShare(await readShareHash(new URL(compact).hash, "calc")), battleFromShare({ v: 1, ...payload }));
});

test("browsers without CompressionStream still write and read plain links", async () => {
  const saved = globalThis.CompressionStream;
  globalThis.CompressionStream = undefined;
  try {
    const text = await encodeCompactSharePayload({ v: 1, a: 1 });
    assert.match(text, /^eyJ/);
    assert.deepEqual(await decodeAnySharePayload(text), { v: 1, a: 1 });
  } finally {
    globalThis.CompressionStream = saved;
  }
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
  const shared = sideShare(sideFor("charizard", { stages: { atk: 0, def: 0, spa: 1, spd: 0, spe: 0 }, status: "burn" }));
  assert.equal(shared.pokemon, "charizard");
  assert.equal(shared.ability, "blaze");
  assert.equal(shared.item, "charcoal");
  assert.equal(shared.nature, "Timid");
  assert.deepEqual(shared.selectedMoveIds, ["heatwave", "airslash", "protect", ""]);
  assert.equal(shared.status, "burn");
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

test("every side key has a reader, and every value the page can set reads back", () => {
  const fresh = createSideState(null, { nature: "", sp: {}, ability: null, item: null, moves: [] });
  const passThrough = new Set(["pokemon", "ability", "item", "soaked"]);
  assert.deepEqual(Object.keys(fresh).filter((key) => !passThrough.has(key) && !Object.hasOwn(SIDE_READERS, key)), []);
  for (const [key, value] of Object.entries(fresh)) {
    if (!passThrough.has(key)) assert.deepEqual(SIDE_READERS[key](value), value, key);
  }
  const busy = {
    pokemon: "charizard",
    nature: "Timid",
    status: "paralysis",
    speedMultiplier: 1.5,
    rivalry: "same",
    faintedAllyCount: 3,
    typeEffects: ["soak", "forestscurse"],
    typeChangeUsed: true,
    typeChangeType: "Water",
    selectedHitCounts: [null, 5, null, null],
    targetMovedOverrides: [true, null, false, null],
    conditionOverrides: [null, true, null, null],
    moveOptionsBySlot: [{ hitCount: "3" }, { metronomeUses: "4", allOut: "yes" }, {}, {}],
  };
  const stored = sideFromShare(busy);
  for (const [key, value] of Object.entries(busy)) {
    if (key !== "pokemon") assert.deepEqual(stored[key], value, key);
  }
});

test("a link with values the page can't produce can't break Battle", () => {
  // Found by review (2026-12-11): each of these threw on every later load once saved.
  const stored = sideFromShare({
    pokemon: "charizard",
    speedMultiplier: 0,
    typeEffects: ["constructor"],
    status: "burned",
    rivalry: "toString",
    faintedAllyCount: 99,
    nature: "Bogus",
    typeChangeType: "__proto__",
    selectedHitCounts: [0, null, null, null],
    selectedMoveIds: ["Flamethrower!", "", "", ""],
    moveOptionsBySlot: [{ hitCount: "3", constructor: "x", bogus: "1", metronomeUses: "lots" }, {}, {}, {}],
  });
  for (const key of ["speedMultiplier", "typeEffects", "status", "rivalry", "faintedAllyCount", "nature",
    "typeChangeType", "selectedHitCounts", "selectedMoveIds"]) {
    assert.equal(Object.hasOwn(stored, key), false, key);
  }
  assert.deepEqual(stored.moveOptionsBySlot, [{ hitCount: "3" }, {}, {}, {}]);
  assert.equal(sideFromShare({ pokemon: "charizard", typeEffects: ["soak", "soak"] }).typeEffects, undefined);
  const field = fieldFromShare({ weather: "constructor", terrain: "grassy" });
  assert.equal(field.weather, "");
  assert.equal(field.terrain, "Grassy Terrain");
});

test("a stored side keeps its entries and Commander state, and loses values outside the readers", () => {
  const saved = {
    pokemon: { id: "dondozo", name: "Dondozo" },
    ability: { id: "unaware", name: "Unaware" },
    item: null,
    soaked: true,
    commanded: true,
    commandedStages: { atk: 2, def: 2, spa: 2, spd: 2, spe: 2 },
    speedMultiplier: 0,
    typeEffects: ["constructor"],
    tailwind: true,
  };
  const clean = sanitizeSideState(saved);
  assert.deepEqual(clean, {
    pokemon: saved.pokemon,
    ability: saved.ability,
    item: null,
    soaked: true,
    commanded: true,
    commandedStages: saved.commandedStages,
  });
  assert.equal(sanitizeSideState(null), null);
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
