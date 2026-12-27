import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { buildAbilityLookup, buildItemLookup, buildMoveLookup } from "../src/data/catalog.js";
import { SAVED_TEAMS_STORAGE_KEY, createMyTeamStore } from "../src/data/my-teams.js";
import { setFromPaste } from "../src/data/team-sets.js";
import { mountBattleTeamStrip } from "../src/ui/battle-team-strip.js";

const load = (file) => JSON.parse(readFileSync(new URL(`../public/web/${file}`, import.meta.url), "utf8"));
const abilities = load("abilities.json");
const items = load("items.json");
const moves = load("moves.json");
const catalogs = {
  pokemon: load("pokemon.json"),
  abilities,
  items,
  moves,
  abilityLookup: buildAbilityLookup(abilities),
  itemLookup: buildItemLookup(items),
  moveLookup: buildMoveLookup(moves),
};

const INCINEROAR = "Incineroar @ Sitrus Berry\nAbility: Intimidate\n- Fake Out";
const PELIPPER = "Pelipper @ Damp Rock\nAbility: Drizzle\n- Hurricane";
const CHARIZARD = "Charizard @ Charizardite Y\nAbility: Blaze\n- Heat Wave";

// A minimal DOM: enough for the strip's rows, buttons and sprites.
function node(tagName = "div") {
  return {
    tagName, children: [], textContent: "", hidden: false, disabled: false, dataset: {}, value: "", className: "",
    attributes: {}, listeners: {}, style: {},
    classList: {
      values: new Set(),
      add(...names) { names.forEach((name) => this.values.add(name)); },
      remove(...names) { names.forEach((name) => this.values.delete(name)); },
      toggle(name, force) { (force ?? !this.values.has(name)) ? this.values.add(name) : this.values.delete(name); },
      contains(name) { return this.values.has(name); },
    },
    get firstChild() { return this.children[0]; },
    append(...children) { this.children.push(...children); },
    replaceChildren(...children) { this.children = children; },
    setAttribute(name, value) { this.attributes[name] = String(value); },
    getAttribute(name) { return this.attributes[name]; },
    removeAttribute(name) { delete this.attributes[name]; },
    addEventListener(name, listener) { this.listeners[name] = listener; },
    querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; },
    querySelectorAll(selector) {
      const name = selector.slice(1);
      return this.children.flatMap((child) => [
        ...(child.className?.split?.(" ").includes(name) ? [child] : []),
        ...(child.querySelectorAll ? child.querySelectorAll(selector) : []),
      ]);
    },
    click() { if (!this.disabled) this.listeners.click?.(); },
  };
}

function strip(sides) {
  const root = node("section");
  const rows = {};
  for (const side of sides) {
    const row = node();
    const select = node("select");
    const save = node("button");
    const members = node();
    rows[side] = { row, select, save, members };
    row.querySelector = (selector) => ({ select, ".battle-team-members": members, ".team-action": save })[selector];
  }
  const status = node("p");
  root.querySelector = (selector) => {
    if (selector === ".battle-team-status") return status;
    const side = /data-side="([^"]+)"/.exec(selector)?.[1];
    return rows[side]?.row ?? null;
  };
  return { root, rows, status };
}

function memoryStorage() {
  const values = new Map();
  return { values, getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, String(value)) };
}

globalThis.document = { createElement: node, createTextNode: (text) => ({ textContent: text }) };

function mount({ held = {}, sideSaves = () => [] } = {}) {
  const storage = memoryStorage();
  const mine = createMyTeamStore(storage);
  const saved = createMyTeamStore(storage, { key: SAVED_TEAMS_STORAGE_KEY });
  mine.createTeam({ name: "Rain", members: [INCINEROAR, PELIPPER] });
  saved.createTeam({ name: "Ash · Regional", members: [CHARIZARD] });
  const view = strip(["attacker", "defender"]);
  const loads = [];
  const teamStrip = mountBattleTeamStrip(view.root, {
    stores: { attacker: mine, defender: saved },
    sides: ["attacker", "defender"],
    getCatalogs: () => catalogs,
    sideSets: (side) => held[side] ?? [],
    onLoad: (parsed, side) => loads.push([parsed.pokemon.name, side]),
    sideSaves,
  });
  teamStrip.render();
  return { ...view, loads, mine, saved, teamStrip };
}

const memberNames = (members) => members.children.map((button) => button.children[1].textContent);

test("each row lists its own store and a tap loads into that row's side", () => {
  const view = mount();
  assert.deepEqual(view.rows.attacker.select.children.map((option) => option.textContent), ["Rain"]);
  assert.deepEqual(view.rows.defender.select.children.map((option) => option.textContent), ["Ash · Regional"]);
  assert.deepEqual(memberNames(view.rows.attacker.members), ["Incineroar", "Pelipper"]);
  assert.deepEqual(memberNames(view.rows.defender.members), ["Charizard"]);
  view.rows.defender.members.children[0].click();
  view.rows.attacker.members.children[1].click();
  assert.deepEqual(view.loads, [["Charizard", "defender"], ["Pelipper", "attacker"]]);
});

test("a member is marked loaded only in the row of the side that holds it", () => {
  const set = setFromPaste(INCINEROAR, catalogs);
  const view = mount({ held: { attacker: [set], defender: [set] } });
  const [incineroar] = view.rows.attacker.members.children;
  assert.equal(incineroar.classList.contains("is-loaded"), true);
  assert.equal(incineroar.getAttribute("aria-pressed"), "true");
  assert.equal(view.rows.defender.members.children[0].classList.contains("is-loaded"), false);
});

test("Save in their row writes their side into Saved teams, not My teams", () => {
  const view = mount({
    sideSaves: (side) => (side === "defender" ? [{ pokemonId: "pelipper", name: "Pelipper", text: PELIPPER }] : []),
  });
  view.rows.defender.save.click();
  assert.deepEqual(view.saved.selectedTeam().members, [CHARIZARD, PELIPPER]);
  assert.deepEqual(view.mine.selectedTeam().members, [INCINEROAR, PELIPPER]);
  assert.equal(view.status.textContent, "Added Pelipper to Ash · Regional.");
  assert.equal(view.rows.defender.save.attributes["aria-label"], "Save their side to team");
});

test("an empty list leaves only that row's save-as-new-team button", () => {
  const storage = memoryStorage();
  const view = strip(["own", "foe"]);
  const teamStrip = mountBattleTeamStrip(view.root, {
    stores: { own: createMyTeamStore(storage), foe: createMyTeamStore(storage, { key: SAVED_TEAMS_STORAGE_KEY }) },
    sides: ["own", "foe"],
    getCatalogs: () => catalogs,
    sideSets: () => [],
    onLoad() {},
    sideSaves: () => [],
  });
  teamStrip.render();
  assert.equal(view.root.classList.contains("is-empty"), true);
  assert.equal(view.rows.foe.row.classList.contains("is-empty"), true);
  assert.equal(view.rows.foe.save.textContent, "Save their side as a new team");
});
