import test from "node:test";
import assert from "node:assert/strict";

import {
  NCP_SETDEX_URL,
  buildNcpSets,
  mergeNcpSets,
  parseNcpSetdex,
} from "../src/data/ncp-data.js";

const setdexJs = `//For the Champions calc
var SETDEX_GEN10 = {
    "Venusaur": {
        //M-B
        "Sun Sleep Offense": {
            "sps": {
                "hp": 2,
                "at": 0,
                "df": 0,
                "sa": 32,
                "sd": 0,
                "sp": 32
            },
            "nature": "Modest",
            "ability": "Chlorophyll",
            "item": "Focus Sash",
            "moves": [
                "Leaf Storm",
                "Sludge Bomb",
                "Earth Power",
                "Sleep Powder"
            ],
        },
        "Broken Nature": {
            "sps": {
                "hp": 2,
                "at": 0,
                "df": 0,
                "sa": 32,
                "sd": 0,
                "sp": 32
            },
            "nature": "NotANature",
            "ability": "Chlorophyll",
            "item": "Focus Sash",
            "moves": ["Leaf Storm"],
        },
    },
    "Urshifu-Rapid-Strike": {
        "Band": {
            "level": 50,
            "sps": {
                "hp": 2,
                "at": 32,
                "df": 0,
                "sa": 0,
                "sd": 0,
                "sp": 32
            },
            "nature": "Jolly",
            "ability": "Unseen Fist",
            "item": "Choice Band",
            "moves": [
                "Surging Strikes",
                "Close Combat",
                "Aqua Jet",
                "U-turn"
            ],
        },
    },
    //"": {
    //    "": {},
    //},
};
`;

test("parses the setdex JS assignment despite comments and trailing commas", () => {
  const setdex = parseNcpSetdex(setdexJs);
  assert.deepEqual(Object.keys(setdex), ["Venusaur", "Urshifu-Rapid-Strike"]);
  assert.equal(setdex.Venusaur["Sun Sleep Offense"].nature, "Modest");
  assert.throws(() => parseNcpSetdex("var X = [1, 2];"));
});

test("parses single-quoted set names that contain double quotes", () => {
  const setdex = parseNcpSetdex(`var SETDEX_GEN10 = {
    // Victreebel's Mega set
    "Victreebel": {
        'The "Hit me! Hit me!" Mega': { "item": "Victreebelite", "moves": ["Sludge Bomb",], },
        'It\\'s escaped': { "item": "Leftovers", },
    },
};`);
  assert.deepEqual(Object.keys(setdex.Victreebel), ['The "Hit me! Hit me!" Mega', "It's escaped"]);
  assert.equal(setdex.Victreebel['The "Hit me! Hit me!" Mega'].item, "Victreebelite");
  assert.throws(() => parseNcpSetdex(`var X = { 'open: 1 };`), /Unterminated/);
});

test("builds NCP set entries, converting sps keys and dropping invalid sets", () => {
  const ncp = buildNcpSets(parseNcpSetdex(setdexJs));

  assert.equal(ncp.source, "NCP");
  assert.equal(ncp.dataUrl, NCP_SETDEX_URL);

  const [urshifu, venusaur] = ncp.pokemon;
  assert.equal(venusaur.id, "venusaur");
  assert.equal(venusaur.sets.length, 1, "invalid-nature set is dropped, not repaired");
  assert.deepEqual(venusaur.sets[0], {
    name: "Sun Sleep Offense",
    spreadName: "Modest:2/0/0/32/0/32",
    nature: "Modest",
    sps: { hp: 2, atk: 0, def: 0, spa: 32, spd: 0, spe: 32 },
    ability: "Chlorophyll",
    item: "Focus Sash",
    moves: ["Leaf Storm", "Sludge Bomb", "Earth Power", "Sleep Powder"],
  });

  assert.equal(urshifu.id, "urshifurapidstrike");
  assert.equal(urshifu.sets[0].spreadName, "Jolly:2/32/0/0/0/32");
});

test("merges NCP sets into the Pokémon catalog and clears stale entries", () => {
  const ncp = buildNcpSets(parseNcpSetdex(setdexJs));
  const merged = mergeNcpSets(
    [
      { id: "venusaur", name: "Venusaur", champions: { legal: true, usage: { natures: [] } } },
      { id: "pikachu", name: "Pikachu", champions: { legal: true, ncp: { sets: [] } } },
      { id: "urshifurapidstrike", name: "Urshifu-Rapid-Strike" },
    ],
    ncp,
  );

  const [venusaur, pikachu, urshifu] = merged;
  assert.equal(venusaur.champions.ncp.sets.length, 1);
  assert.equal(venusaur.champions.ncp.meta.source, "NCP");
  assert.deepEqual(venusaur.champions.usage.natures, [], "existing usage is preserved");
  assert.equal(venusaur.champions.legal, true);
  assert.equal(pikachu.champions.ncp, undefined, "stale NCP data is cleared");
  assert.equal(urshifu.champions.ncp.sets[0].name, "Band");
});

test("formats an NCP set as set text that parses back to the full set", async () => {
  const { ncpSetPaste } = await import("../src/data/ncp-data.js");
  const { parseSetPaste } = await import("../src/data/set-paste.js");
  const [set] = buildNcpSets(parseNcpSetdex(setdexJs)).pokemon
    .find((entry) => entry.id === "urshifurapidstrike").sets;
  const pokemon = { id: "urshifurapidstrike", name: "Urshifu-Rapid-Strike" };
  const text = ncpSetPaste(pokemon, set);
  assert.equal(
    text,
    [
      "Urshifu-Rapid-Strike @ Choice Band",
      "Ability: Unseen Fist",
      "SPs: 2 HP / 32 Atk / 32 Spe",
      "Jolly Nature",
      "- Surging Strikes",
      "- Close Combat",
      "- Aqua Jet",
      "- U-turn",
    ].join("\n"),
  );

  const catalog = (name) => ({ id: name.toLowerCase().replace(/[^a-z0-9]/g, ""), name });
  const parsed = parseSetPaste(text, {
    pokemon: [pokemon],
    items: [catalog("Choice Band")],
    abilities: [catalog("Unseen Fist")],
    moves: ["Surging Strikes", "Close Combat", "Aqua Jet", "U-turn"].map(catalog),
  });
  assert.deepEqual(parsed.warnings, []);
  assert.equal(parsed.item.name, "Choice Band");
  assert.equal(parsed.ability.name, "Unseen Fist");
  assert.equal(parsed.nature, "Jolly");
  assert.deepEqual(parsed.sp, { hp: 2, atk: 32, def: 0, spa: 0, spd: 0, spe: 32 });
  assert.deepEqual(parsed.selectedMoveIds, ["surgingstrikes", "closecombat", "aquajet", "uturn"]);
});

test("leaves blank NCP fields out of the set text", async () => {
  const { ncpSetPaste } = await import("../src/data/ncp-data.js");
  const text = ncpSetPaste(
    { name: "Venusaur" },
    { nature: "Modest", sps: { hp: 2, spa: 32, spe: 32 }, ability: "", item: "", moves: [] },
  );
  assert.equal(text, "Venusaur\nSPs: 2 HP / 32 SpA / 32 Spe\nModest Nature");
});

test("hands an NCP set over as the shared active set, keeping the defaults for blank fields", async () => {
  const { ncpActiveSet } = await import("../src/data/ncp-data.js");
  const { createActiveSetStore } = await import("../src/data/active-set.js");
  const defaults = {
    pokemonId: "pikachu",
    nature: "Jolly",
    abilityId: "lightningrod",
    itemId: "focussash",
    moveIds: ["fakeout", "nuzzle", "", ""],
  };
  const set = ncpActiveSet(
    { id: "pikachu" },
    {
      nature: "Naive",
      sps: { hp: 0, atk: 2, def: 0, spa: 32, spd: 0, spe: 32 },
      ability: "",
      item: "Light Ball",
      moves: ["Fake Out", "Rising Voltage", "Volt Tackle", "Grass Knot"],
    },
    defaults,
  );
  assert.deepEqual(set, {
    pokemonId: "pikachu",
    nature: "Naive",
    sp: { hp: 0, atk: 2, def: 0, spa: 32, spd: 0, spe: 32 },
    abilityId: "lightningrod",
    itemId: "lightball",
    moveIds: ["fakeout", "risingvoltage", "volttackle", "grassknot"],
  });
  // The store's own normalizer accepts it as written.
  const memory = new Map();
  const store = createActiveSetStore({
    getItem: (key) => memory.get(key) ?? null,
    setItem: (key, value) => memory.set(key, String(value)),
    removeItem: (key) => memory.delete(key),
  });
  store.writeSet(set);
  assert.deepEqual(store.readSet().moveIds, set.moveIds);
  assert.equal(store.readSet().itemId, "lightball");
  // Defaults for another Pokémon are ignored.
  assert.equal(ncpActiveSet({ id: "raichu" }, { sps: {}, moves: [] }, defaults).abilityId, "");
});
