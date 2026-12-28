import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import * as myTeams from "../src/data/my-teams.js";
import { tFor } from "../src/i18n.js";
import { setIconButton } from "../src/ui/components.js";

const PELIPPER = "Pelipper @ Damp Rock\nAbility: Drizzle\n- Hurricane";

// Runs the real My teams controller against a small DOM fixture. `list` is the workspace's
// data-team-list: "saved" for saved-teams.html, "" for my-teams.html.
async function page({ list = "saved", storage }) {
  const source = readFileSync(new URL("../src/ui/my-teams-page.js", import.meta.url), "utf8")
    .replace(/import[\s\S]*?from "[^"]+";\n/g, "")
    .replace("initialize();", "globalThis.ready = initialize();");
  const node = (tagName = "div") => ({
    tagName, children: [], textContent: "", hidden: false, disabled: false, dataset: {}, value: "", href: "",
    classList: { add() {}, toggle() {} }, attributes: {}, listeners: {},
    append(...children) { this.children.push(...children); },
    replaceChildren(...children) { this.children = children; },
    setAttribute(name, value) { this.attributes[name] = value; },
    addEventListener(name, listener) { this.listeners[name] = listener; },
    querySelector() { return node(); },
    focus() {}, select() {},
    click() { if (!this.disabled && !this.hidden) this.listeners.click?.(); },
  });
  const nodes = new Map();
  const tool = node();
  tool.dataset.teamList = list;
  const document = {
    querySelector(selector) {
      if (selector === ".my-teams-tool") return tool;
      if (selector === "#my-teams-copy-mine" && list !== "saved") return null;
      if (!nodes.has(selector)) nodes.set(selector, node());
      return nodes.get(selector);
    },
    createElement: node,
    createTextNode: (text) => ({ textContent: text }),
  };
  const context = {
    document, localStorage: storage, Intl, console, setTimeout, location: { hash: "", href: "http://test/saved-teams.html" },
    ...myTeams,
    t: (key, params) => tFor("en", key, params),
    getLocale: () => "en", initI18n() {}, onLocaleChange() {}, translateSubtree() {},
    localizedName: (entry) => entry?.name ?? "",
    browserStorage: () => storage,
    setIconButton,
    loadCatalogs: async () => ({ pokemon: [{ id: "pelipper", name: "Pelipper", types: ["Water", "Flying"] }], abilities: [], items: [], moves: [], moveLookup: new Map(), abilityLookup: new Map(), itemLookup: new Map() }),
    showStatus() {}, catalogLoadedStatus: () => "",
    mountSetEditor: () => ({ renderOptions() {}, elements: { pokemonSearch: node() } }),
    mountSetSheet: () => ({ element: node(), open() {} }),
    attachShareLinkField() {}, hideShareLink() {}, showShareLink() {}, copyLinkToClipboard: async () => false,
    TEAM_SHARE_KEY: "team", readShareHash: async () => null, teamFromShare: () => null,
    memberSetRow: () => node(), teamMemberSprites: () => node(),
  };
  runInNewContext(source, context);
  await context.ready;
  return { el: (id) => document.querySelector(`#my-teams-${id}`) };
}

function memoryStorage() {
  const values = new Map();
  return { values, getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, String(value)) };
}

test("Saved teams lists only saved teams, and Copy to My teams copies one while keeping it", async () => {
  const storage = memoryStorage();
  myTeams.createMyTeamStore(storage).createTeam({ name: "Mine", members: [PELIPPER] });
  myTeams.createMyTeamStore(storage, { key: myTeams.SAVED_TEAMS_STORAGE_KEY })
    .createTeam({ name: "Ash · Regional", members: [PELIPPER] });
  const view = await page({ storage });
  assert.equal(view.el("name").textContent, "Ash · Regional");
  assert.equal(view.el("list").children.length, 1);
  view.el("copy-mine").click();
  const names = (key) => Object.values(JSON.parse(storage.values.get(key)).teams).map((team) => [team.name, team.members]);
  assert.deepEqual(names(myTeams.MY_TEAMS_STORAGE_KEY), [["Mine", [PELIPPER]], ["Ash · Regional", [PELIPPER]]]);
  assert.deepEqual(names(myTeams.SAVED_TEAMS_STORAGE_KEY), [["Ash · Regional", [PELIPPER]]]);
  const [link] = view.el("status").children;
  assert.equal(link.href, "./my-teams.html");
  assert.equal(link.textContent, "Copied “Ash · Regional” to My teams.");
  // A second press adds no duplicate and says the team is already there.
  view.el("copy-mine").click();
  assert.equal(names(myTeams.MY_TEAMS_STORAGE_KEY).length, 2);
  assert.equal(view.el("status").children[0].textContent, "“Ash · Regional” is already in My teams.");
});

test("My teams still reads your own list and runs without Copy to My teams", async () => {
  const storage = memoryStorage();
  myTeams.createMyTeamStore(storage).createTeam({ name: "Mine", members: [PELIPPER] });
  myTeams.createMyTeamStore(storage, { key: myTeams.SAVED_TEAMS_STORAGE_KEY }).createTeam({ name: "Theirs" });
  const view = await page({ list: "", storage });
  assert.equal(view.el("name").textContent, "Mine");
  assert.equal(view.el("list").children.length, 1);
});
