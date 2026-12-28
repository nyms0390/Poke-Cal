import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

import { setIconButton } from "../src/ui/components.js";
import { mountSetSheet } from "../src/ui/set-sheet.js";
import { tFor } from "../src/i18n.js";

const root = new URL("../", import.meta.url);
const read = (path) => readFileSync(new URL(path, root), "utf8");
const pages = readdirSync(root).filter((name) => name.endsWith(".html"));
const css = read("src/styles.css");

// One opening tag by id, so each check reads the control a player presses.
function tagById(html, id) {
  return html.match(new RegExp(`<(button|a)\\b[^>]*\\bid="${id}"[^>]*>([\\s\\S]*?)</\\1>`));
}

// docs/DECISIONS.md "Common actions are icon buttons": the words stay as the accessible name
// and the tooltip, in both languages, and no visible text is left beside the icon.
const STATIC_ICON_BUTTONS = [
  ["battle.html", "swap-sides", "swap", "battle.swapSides"],
  ["battle.html", "battle-share-link", "link", "battle.shareLink"],
  ["battle.html", "battle-reset-all", "reset", "battle.resetAll"],
  ["battle.html", "attacker-delete-set", "trash", "battle.deleteSavedSet"],
  ["battle.html", "defender-delete-set", "trash", "battle.deleteSavedSet"],
  ["battle-2v2.html", "turn-share-link", "link", "battle.shareLink"],
  ["battle-2v2.html", "turn-reset-all", "reset", "battle.resetAll"],
  ["my-teams.html", "my-teams-open", "calc", "myTeams.openBattle"],
  ["my-teams.html", "my-teams-add", "plus", "myTeams.addMember"],
  ["my-teams.html", "my-teams-edit", "pencil", "myTeams.editPaste"],
  ["my-teams.html", "my-teams-copy", "copy", "myTeams.copyPaste"],
  ["saved-teams.html", "my-teams-open", "calc", "myTeams.openBattle"],
  ["saved-teams.html", "my-teams-add", "plus", "myTeams.addMember"],
  ["saved-teams.html", "my-teams-edit", "pencil", "myTeams.editPaste"],
  ["saved-teams.html", "my-teams-copy", "copy", "myTeams.copyPaste"],
  ["my-teams.html", "my-teams-share", "link", "myTeams.shareLink"],
  ["my-teams.html", "my-teams-delete", "trash", "myTeams.delete"],
  ["saved-teams.html", "my-teams-share", "link", "myTeams.shareLink"],
  ["saved-teams.html", "my-teams-delete", "trash", "myTeams.delete"],
  ["teams.html", "teams-search-submit", "search", "teams.search"],
  ["teams.html", "teams-reset", "close", "teams.clear"],
];

test("static icon buttons carry an icon, a translated name and tooltip, and no visible text", () => {
  const en = (key) => tFor("en", key);
  const zh = (key) => tFor("zh-TW", key);
  for (const [page, id, icon, key] of STATIC_ICON_BUTTONS) {
    const where = `${page} #${id}`;
    const match = tagById(read(page), id);
    assert.ok(match, where);
    const [tag, , inner] = match;
    const opening = tag.slice(0, tag.indexOf(">") + 1);
    assert.match(opening, /class="[^"]*\bicon-button\b/, where);
    assert.match(opening, new RegExp(`data-icon="${icon}"`), where);
    assert.match(opening, new RegExp(`data-i18n-aria-label="${key.replace(".", "\\.")}"`), where);
    assert.match(opening, new RegExp(`data-i18n-title="${key.replace(".", "\\.")}"`), where);
    assert.ok(opening.includes(`aria-label="${en(key)}"`), `${where} English name`);
    assert.ok(opening.includes(`title="${en(key)}"`), `${where} English tooltip`);
    assert.doesNotMatch(opening, /\bdata-i18n="/, `${where} must not be refilled with text`);
    assert.equal(inner.trim(), "", `${where} has no visible text`);
    assert.notEqual(zh(key), en(key), `${key} has a zh-TW name`);
  }
});

test("Battle's Manage links are gear icons named Manage teams", () => {
  for (const page of ["battle.html", "battle-2v2.html"]) {
    const links = [...read(page).matchAll(/<a class="battle-team-manage"[^>]*>([\s\S]*?)<\/a>/g)];
    assert.equal(links.length, 2, page);
    for (const [tag, inner] of links) {
      assert.match(tag, /data-icon="gear"/, page);
      assert.match(tag, /aria-label="Manage teams"/, page);
      assert.match(tag, /title="Manage teams"/, page);
      assert.match(tag, /data-i18n-aria-label="myTeams\.manage"/, page);
      assert.match(tag, /data-i18n-title="myTeams\.manage"/, page);
      assert.equal(inner.trim(), "", page);
    }
  }
});

test("Battle's team Save buttons start as save icons with no text", () => {
  for (const [page, prefix] of [["battle.html", "battle"], ["battle-2v2.html", "turn"]]) {
    for (const id of [`${prefix}-team-save`, `${prefix}-foe-team-save`]) {
      const [tag, , inner] = tagById(read(page), id) ?? [];
      assert.match(tag ?? "", /class="team-action icon-button"[^>]*data-icon="save"[^>]*aria-label="Save"/, `${page} #${id}`);
      assert.equal(inner?.trim(), "", `${page} #${id}`);
    }
  }
  assert.match(read("src/ui/battle-team-strip.js"), /setIconButton\(save, "save", t\(team \? "myTeams\.saveSide" : "myTeams\.saveSideNew", \{ side: sideLabel\(\) \}\)\)/);
});

test("the header language control shows a globe in place of the word, and keeps its name", () => {
  for (const page of pages) {
    const html = read(page);
    assert.match(html, /<label class="language-switch">\s*<span data-icon="globe" aria-hidden="true"><\/span>/, page);
    assert.match(html, /<select data-language-switch aria-label="Language">/, page);
  }
});

test("every icon a page or controller names is drawn in the stylesheet", () => {
  const sources = [...pages, ...readdirSync(new URL("src/ui/", root)).map((name) => `src/ui/${name}`)];
  const used = new Set();
  for (const path of sources) {
    const text = read(path);
    for (const [, name] of text.matchAll(/data-icon="([a-z-]+)"/g)) used.add(name);
    for (const [, name] of text.matchAll(/(?:setIconButton\([^,]+,|editIcon:|dataset\.icon =) "([a-z-]+)"/g)) used.add(name);
  }
  for (const name of ["swap", "link", "reset", "trash", "search", "close", "gear", "globe", "pencil", "copy", "save", "plus", "calc"]) {
    assert.ok(used.has(name), `${name} is used`);
  }
  for (const name of used) {
    assert.match(css, new RegExp(`\\[data-icon="${name}"\\] \\{\\s*--icon: url\\(`), name);
  }
  assert.match(css, /\[data-icon\]::before \{[^}]*mask: var\(--icon\)/);
});

test("icon buttons are square, 40px, and 44px on phones", () => {
  const rule = css.match(/:is\(button, a\)\.icon-button\[data-icon\] \{[^}]*\}/)?.[0] ?? "";
  assert.match(rule, /width: var\(--control-height\)/);
  assert.match(rule, /padding: 0/);
  const phone = css.slice(css.indexOf("/* Icon buttons: phone */"));
  assert.match(phone, /:is\(button, a\)\.icon-button\[data-icon\] \{[^}]*width: 44px;[^}]*min-height: 44px/);
});

function fakeButton() {
  const attributes = new Map();
  const classes = new Set(["team-action"]);
  return {
    textContent: "Remove",
    dataset: {},
    classList: { add: (name) => classes.add(name), contains: (name) => classes.has(name) },
    setAttribute: (name, value) => attributes.set(name, value),
    getAttribute: (name) => attributes.get(name),
  };
}

test("setIconButton swaps a button's text for an icon and keeps the words as name and tooltip", () => {
  const button = fakeButton();
  assert.equal(setIconButton(button, "trash", "Remove Pikachu from this team"), button);
  assert.equal(button.textContent, "");
  assert.equal(button.dataset.icon, "trash");
  assert.ok(button.classList.contains("icon-button"));
  assert.ok(button.classList.contains("team-action"), "keeps its own classes");
  assert.equal(button.getAttribute("aria-label"), "Remove Pikachu from this team");
  assert.equal(button.getAttribute("title"), "Remove Pikachu from this team");
});

test("rendered icon buttons: result Copy, team member Edit and Remove, Compare's Remove, set and field Edit", () => {
  assert.match(read("src/ui/battle-page.js"), /setIconButton\(copy, "copy", t\("battle\.copy"\)\)/);
  const myTeams = read("src/ui/my-teams-page.js");
  assert.match(myTeams, /setIconButton\(edit, "pencil", t\("myTeams\.editMemberLabel", \{ name: pokemonName \}\)\)/);
  assert.match(myTeams, /setIconButton\(remove, "trash", t\("myTeams\.removeMemberLabel", \{ name: pokemonName \}\)\)/);
  assert.match(read("src/ui/compare-page.js"), /setIconButton\(removeButton, "trash", t\("compare\.remove"\)\)/);
  for (const page of ["src/ui/battle-page.js", "src/ui/battle-2v2-page.js"]) {
    assert.equal(read(page).match(/editIcon: "pencil"/g)?.length, 2, `${page}: set cards and the field row`);
  }
  const builder = read("src/ui/builder-page.js");
  assert.match(builder, /mark\.dataset\.icon = "pencil";\n  mark\.title = t\("builder\.editBuild"\);\n  mark\.append\(textSpan\(t\("builder\.editBuild"\), "visually-hidden"\)\);/);
});

// Enough DOM for mountSetSheet to build its summary card.
function fakeNode(tagName = "div") {
  return {
    tagName, className: "", id: "", hidden: false, textContent: "", children: [], dataset: {}, attributes: {},
    classList: { toggle() {}, add() {} },
    append(...nodes) { this.children.push(...nodes); },
    replaceChildren(...nodes) { this.children = nodes; },
    before() {}, after() {},
    setAttribute(name, value) { this.attributes[name] = String(value); },
    addEventListener() {},
  };
}

function summaryEditButton(options) {
  const previous = globalThis.document;
  globalThis.document = { createElement: fakeNode, body: fakeNode("body") };
  try {
    const summaryHost = fakeNode();
    const sheet = mountSetSheet({ editor: fakeNode(), summaryHost, ...options });
    sheet.update({ label: "Your side", title: "Pikachu" });
    return summaryHost.children[0].children.find((child) => child.className === "set-summary-edit");
  } finally {
    globalThis.document = previous;
  }
}

test("a summary card's edit button shows the icon alone when the page asks for one", () => {
  const icon = summaryEditButton({ editIcon: "pencil" });
  assert.equal(icon.dataset.icon, "pencil");
  assert.deepEqual(icon.children.map((child) => [child.className, child.dataset.i18n]), [["visually-hidden", "sheet.editSet"]]);
  assert.equal(icon.attributes.title, "Edit set");
  assert.equal(icon.attributes["aria-label"], "Edit set: Your side Pikachu");

  const words = summaryEditButton({});
  assert.equal(words.dataset.icon, undefined);
  assert.deepEqual(words.children.map((child) => child.className), ["", "set-summary-chevron"]);
  assert.equal(words.attributes.title, undefined);
});

test("the pencil on Battle's set cards is 44px tall on phones", () => {
  const phone = css.slice(css.indexOf("/* Icon buttons: phone */"));
  assert.match(phone, /\.battle-set-card \.set-summary-edit\[data-icon\],\n  \.set-summary-edit\[data-icon\] \{[^}]*min-width: 44px;[^}]*min-height: 44px/);
});
