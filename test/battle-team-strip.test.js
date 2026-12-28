import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { buildAbilityLookup, buildItemLookup, buildMoveLookup } from "../src/data/catalog.js";
import { SAVED_TEAMS_STORAGE_KEY, createMyTeamStore } from "../src/data/my-teams.js";
import { setFromPaste } from "../src/data/team-sets.js";
import { mountBattleTeamStrip, openTeamInBattle } from "../src/ui/battle-team-strip.js";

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
    const manage = node("a");
    rows[side] = { row, select, save, members, manage };
    row.querySelector = (selector) => ({ select, ".battle-team-members": members, ".team-action": save, ".battle-team-manage": manage })[selector];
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

function mount({ held = {}, sideSaves = () => [], storage = memoryStorage() } = {}) {
  const mine = createMyTeamStore(storage);
  const saved = createMyTeamStore(storage, { key: SAVED_TEAMS_STORAGE_KEY });
  if (!mine.listTeams().length) mine.createTeam({ name: "Rain", members: [INCINEROAR, PELIPPER] });
  if (!saved.listTeams().length) saved.createTeam({ name: "Ash · Regional", members: [CHARIZARD] });
  const view = strip(["attacker", "defender"]);
  const loads = [];
  const teamStrip = mountBattleTeamStrip(view.root, {
    lists: { mine, saved },
    startLists: { attacker: "mine", defender: "saved" },
    storage,
    sides: ["attacker", "defender"],
    getCatalogs: () => catalogs,
    sideSets: (side) => held[side] ?? [],
    onLoad: (parsed, side) => loads.push([parsed.pokemon.name, side]),
    sideSaves,
  });
  teamStrip.render();
  return { ...view, loads, mine, saved, teamStrip, storage };
}

// The select's groups as [label, [option texts]], and the chosen option's value.
const groups = (select) => select.children.map((group) => [group.attributes.label, group.children.map((option) => option.textContent)]);
function choose(select, text) {
  select.value = select.children.flatMap((group) => group.children).find((option) => option.textContent === text).value;
  select.listeners.input();
}

const memberNames = (members) => members.children.map((button) => button.children[1].textContent);

test("both rows offer every team; your side starts on My teams and theirs on Saved teams", () => {
  const view = mount();
  for (const side of ["attacker", "defender"]) {
    assert.deepEqual(groups(view.rows[side].select), [["My teams", ["Rain"]], ["Saved teams", ["Ash · Regional"]]], side);
  }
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
  assert.equal(view.rows.defender.members.children[0].classList.contains("is-loaded"), false);
});

test("a team of your own can play their side, and each row keeps its own pick", () => {
  const view = mount();
  choose(view.rows.defender.select, "Rain");
  assert.deepEqual(memberNames(view.rows.defender.members), ["Incineroar", "Pelipper"]);
  assert.deepEqual(memberNames(view.rows.attacker.members), ["Incineroar", "Pelipper"]);
  view.rows.defender.members.children[1].click();
  assert.deepEqual(view.loads, [["Pelipper", "defender"]]);
  assert.equal(view.rows.defender.manage.href, "./my-teams.html");
  choose(view.rows.attacker.select, "Ash · Regional");
  const again = mount({ storage: view.storage });
  assert.deepEqual(memberNames(again.rows.attacker.members), ["Charizard"]);
  assert.deepEqual(memberNames(again.rows.defender.members), ["Incineroar", "Pelipper"]);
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
    lists: { mine: createMyTeamStore(storage), saved: createMyTeamStore(storage, { key: SAVED_TEAMS_STORAGE_KEY }) },
    startLists: { own: "mine", foe: "saved" },
    storage,
    sides: ["own", "foe"],
    getCatalogs: () => catalogs,
    sideSets: () => [],
    onLoad() {},
    sideSaves: () => [],
  });
  teamStrip.render();
  assert.equal(view.root.classList.contains("is-empty"), true);
  assert.equal(view.rows.foe.row.classList.contains("is-empty"), true);
  // The empty option is two words, so the list stays narrow beside the icons.
  assert.equal(view.rows.foe.select.children[0].textContent, "No team");
  // The Save button is an icon; its words are its name and tooltip.
  assert.equal(view.rows.foe.save.textContent, "");
  assert.equal(view.rows.foe.save.dataset.icon, "save");
  assert.equal(view.rows.foe.save.getAttribute("aria-label"), "Save their side as a new team");
  assert.equal(view.rows.foe.save.getAttribute("title"), "Save their side as a new team");
});

test("Open in Battle puts a saved team in their row, over the row's earlier pick", () => {
  const view = mount();
  choose(view.rows.defender.select, "Rain");
  view.saved.createTeam({ name: "Top cut", members: [PELIPPER] });
  openTeamInBattle(view.storage, "saved");
  const again = mount({ storage: view.storage });
  assert.deepEqual(memberNames(again.rows.defender.members), ["Pelipper"]);
  assert.deepEqual(memberNames(again.rows.attacker.members), ["Incineroar", "Pelipper"]);
});

test("a row's pick from the other list moves neither the other row nor that list's selection", () => {
  const view = mount();
  const sun = view.mine.createTeam({ name: "Sun", members: [CHARIZARD] });
  const rain = view.mine.listTeams().find((team) => team.name === "Rain");
  view.mine.selectTeam(rain.id);
  const again = mount({ storage: view.storage });
  choose(again.rows.defender.select, "Sun");
  assert.deepEqual(memberNames(again.rows.defender.members), ["Charizard"]);
  assert.deepEqual(memberNames(again.rows.attacker.members), ["Incineroar", "Pelipper"]);
  assert.equal(again.mine.selectedTeam().id, rain.id);
  // Picking in your own row still switches the working team, and the row follows it after.
  choose(again.rows.attacker.select, "Sun");
  assert.equal(again.mine.selectedTeam().id, sun.id);
  again.mine.selectTeam(rain.id);
  again.teamStrip.render();
  assert.deepEqual(memberNames(again.rows.attacker.members), ["Incineroar", "Pelipper"]);
});

test("an empty list leaves its row empty: their Save starts a Saved team, never edits yours", () => {
  const storage = memoryStorage();
  const mine = createMyTeamStore(storage);
  const saved = createMyTeamStore(storage, { key: SAVED_TEAMS_STORAGE_KEY });
  mine.createTeam({ name: "Rain", members: [INCINEROAR] });
  const view = strip(["attacker", "defender"]);
  const teamStrip = mountBattleTeamStrip(view.root, {
    lists: { mine, saved },
    startLists: { attacker: "mine", defender: "saved" },
    storage,
    sides: ["attacker", "defender"],
    getCatalogs: () => catalogs,
    sideSets: () => [],
    onLoad() {},
    sideSaves: (side) => (side === "defender" ? [{ pokemonId: "pelipper", name: "Pelipper", text: PELIPPER }] : []),
  });
  teamStrip.render();
  assert.equal(view.rows.defender.save.getAttribute("title"), "Save their side as a new team");
  assert.deepEqual(view.rows.defender.members.children, []);
  view.rows.defender.save.click();
  assert.deepEqual(saved.selectedTeam().members, [PELIPPER]);
  assert.deepEqual(mine.selectedTeam().members, [INCINEROAR]);
});
