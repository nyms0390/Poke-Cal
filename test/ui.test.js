import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

import {
  attachCombobox,
  consumeQueryParam,
  damagePercentColor,
  ensureRenderedRows,
  itemLabel,
  itemSpritePosition,
  moveCategoryIconPath,
  moveNameCell,
  movePropertyCell,
  pokemonSpriteUrls,
  searchResultButton,
  searchResultFocusIndex,
  typeBadge,
  visibleSearchResults,
  typeClassName,
  typeIconPath,
} from "../src/ui/components.js";
import { abilityChoices, abilityOptionElements, rankObservedUsage, requestedPokemonStatus } from "../src/ui/bootstrap.js";
import { restoreBuilderCardFocus } from "../src/ui/builder-focus.js";
import { createDeferredUpdater, createLiveUpdater } from "../src/ui/live-update.js";
import { expandedMoveIndexAfterClick, mostEffectiveMoveIndex } from "../src/ui/battle-results.js";
import { getLocale, setLocale, tFor } from "../src/i18n.js";

test("battle keeps Soak in the Battle state list, not the Status menu", () => {
  const html = readFileSync(new URL("../battle.html", import.meta.url), "utf8");
  for (const side of ["attacker", "defender"]) {
    const select = html.match(new RegExp(`<select id="${side}-status">[\\s\\S]*?<\\/select>`))?.[0] ?? "";
    assert.ok(select, `${side} status selector exists`);
    assert.doesNotMatch(select, /value="soak"/);
    for (const id of ["effects-add", "effects-list", "effects-menu", "effects-search", "effects-options"]) {
      assert.match(html, new RegExp(`id="${side}-${id}"`), `${side}-${id}`);
    }
  }
  assert.doesNotMatch(html, /assumption-panel/);
});

test("builder exposes user and global threat status controls without per-threat editing", () => {
  const html = readFileSync(new URL("../builder.html", import.meta.url), "utf8");
  const source = readFileSync(new URL("../src/ui/builder-page.js", import.meta.url), "utf8");
  const expectedOptions = [
    ["", "Healthy"],
    ["burn", "Burned"],
    ["poison", "Poisoned"],
    ["toxic", "Badly Poisoned"],
    ["paralysis", "Paralyzed"],
    ["sleep", "Asleep"],
    ["freeze", "Frozen"],
    ["soak", "Soaked"],
  ];

  const select = html.match(/<select id="builder-threat-status">[\s\S]*?<\/select>/)?.[0] ?? "";
  assert.ok(select, "builder-threat-status exists");
  assert.deepEqual(
    [...select.matchAll(/<option value="([^"]*)">([^<]+)<\/option>/g)]
      .map(([, value, label]) => [value, label]),
    expectedOptions,
  );
  // Your own status lives in the shared set editor, with the same options.
  const editor = readFileSync(new URL("../src/ui/set-editor.js", import.meta.url), "utf8");
  assert.match(editor, /<select id="\$\{id\("status"\)\}" data-kind="status">/);
  assert.match(source, /statusOptions/);
  const statusOptions = editor.match(/export const STATUS_OPTIONS = \[([\s\S]*?)\];/)?.[1] ?? "";
  assert.deepEqual(
    [...statusOptions.matchAll(/\["([^"]*)", "([^"]+)"\]/g)].map(([, value, label]) => [value, label]),
    expectedOptions,
  );
  assert.doesNotMatch(source, /threatSelect\("Status"/);
  assert.match(source, /applyGlobalThreatStatus\(threats, state\.threatStatus\)/);
});

test("builder exposes per-move critical-hit controls for offensive breakpoint analysis", () => {
  const html = readFileSync(new URL("../builder.html", import.meta.url), "utf8");
  const source = readFileSync(new URL("../src/ui/builder-page.js", import.meta.url), "utf8");

  const components = readFileSync(new URL("../src/ui/components.js", import.meta.url), "utf8");

  const editor = readFileSync(new URL("../src/ui/set-editor.js", import.meta.url), "utf8");

  assert.doesNotMatch(html, /builder-critical-toggle/);
  assert.match(editor, /critToggleButton\(\{[\s\S]*?onToggle: \(pressed\) => edit\(\{ kind: "crit"/);
  assert.match(source, /if \(control\.kind === "crit" \|\| control\.kind === "singleTarget"\)/);
  assert.match(editor, /singleTargetToggleButton\(\{[\s\S]*?onToggle: \(pressed\) => edit\(\{ kind: "singleTarget"/);
  assert.match(components, /crit\.dataset\.kind = "crit"/);
  assert.match(components, /const pressed = crit\.getAttribute\("aria-pressed"\) !== "true";[\s\S]*?crit\.setAttribute\("aria-pressed", String\(pressed\)\)/);
  assert.match(source, /critical: Boolean\(setup\.critMoves\?\./);
  assert.doesNotMatch(source, /breakCritical/);
});

test("Speed tiers expose user and opponent active-ability controls and source metadata", () => {
  const html = readFileSync(new URL("../speed.html", import.meta.url), "utf8");
  const source = readFileSync(new URL("../src/ui/speed-page.js", import.meta.url), "utf8");
  const speedLineSource = readFileSync(new URL("../src/data/speed-line.js", import.meta.url), "utf8");
  const enLocale = readFileSync(new URL("../src/locales/en.js", import.meta.url), "utf8");

  assert.match(html, /id="speed-user-item"/);
  assert.match(html, /<option value=""[^>]*>None<\/option>/);
  assert.match(html, /<option value="choicescarf">Choice Scarf<\/option>/);
  assert.match(html, /<option value="ironball">Iron Ball<\/option>/);
  assert.match(html, /id="speed-user-ability"/);
  assert.match(html, /id="speed-user-ability-active"/);
  assert.match(html, /id="speed-include-active-abilities"/);
  assert.doesNotMatch(html, /speed-user-scarf/);
  assert.doesNotMatch(source, /speed-user-scarf/);
  assert.match(source, /speedItemIdForSet/);
  assert.match(source, /speedItem/);
  assert.match(source, /speedItem: speedItemIdForSet\(initialSet\.itemId\)/);
  assert.match(source, /item: user\.item/);
  assert.match(source, /includeActiveSpeedAbilities/);
  assert.match(source, /entry\.source/);
  assert.match(source, /entry\.nature/);
  assert.match(source, /entry\.sp/);
  assert.match(source, /entry\.item/);
  assert.match(source, /entry\.ability/);
  assert.match(source, /speed\.jointUsage/);
  assert.match(source, /formatNumber/);
  assert.match(source, /entry\.presetKey/);
  assert.match(speedLineSource, /speedProfiles/);
  assert.match(enLocale, /Ring marks the most-used Limitless nature, ability, and item; Speed SP is estimated separately/);
  assert.match(enLocale, /Speed SP estimated from a same-nature Smogon ladder spread/);
  assert.match(source, /speed\.likelyProfile/);
});

test("commits each live state change before rendering exactly once", () => {
  let state = { count: 0 };
  const renders = [];
  const update = createLiveUpdater((context) => renders.push({ state, context }));

  update(() => {
    state = { count: state.count + 1 };
  }, { focusKey: "counter" });

  assert.deepEqual(state, { count: 1 });
  assert.deepEqual(renders, [{ state: { count: 1 }, context: { focusKey: "counter" } }]);
});

test("stages editor changes without committing until Apply", () => {
  const commits = [];
  const editor = createDeferredUpdater(
    { nature: "Bold", sp: { hp: 0, def: 0 } },
    (draft) => commits.push(draft),
  );

  editor.stage((draft) => ({ ...draft, nature: "Calm" }));
  editor.stage((draft) => ({ ...draft, sp: { ...draft.sp, hp: 24 } }));

  assert.deepEqual(commits, []);
  assert.deepEqual(editor.current(), { nature: "Calm", sp: { hp: 24, def: 0 } });
  assert.equal(editor.apply(), true);
  assert.deepEqual(commits, [{ nature: "Calm", sp: { hp: 24, def: 0 } }]);
  assert.equal(editor.apply(), false);
  assert.equal(commits.length, 1);
});

test("builder target spread includes stages and applies after move setup", () => {
  const html = readFileSync(new URL("../builder.html", import.meta.url), "utf8");
  const editor = readFileSync(new URL("../src/ui/set-editor.js", import.meta.url), "utf8");
  const statHeader = editor.match(/<div class="set-editor-stat-heading"[^>]*>([\s\S]*?)<\/div>/)?.[1] ?? "";

  assert.match(
    html,
    /<button[^>]+id="builder-apply-spread"[^>]+data-i18n="builder\.applySpread"[^>]*>/,
  );
  assert.match(editor, /id="\$\{id\("stats"\)\}"[^>]+aria-label="Final stats"/);
  assert.match(html, /id="builder-general-bulk"/);
  assert.deepEqual(
    [...statHeader.matchAll(/<span>([^<]+)<\/span>/g)].map(([, label]) => label),
    ["Stat", "Base", "SP", "Stage", "Final"],
  );
  assert.ok(
    html.indexOf('id="builder-apply-spread"') > html.indexOf('id="builder-set-editor"'),
    "Apply spread should follow the move setup",
  );
  assert.ok(
    html.indexOf('id="builder-general-bulk"') < html.indexOf('id="bulk-points"'),
    "General bulk recommendation should precede matchup-specific bulk points",
  );
  assert.doesNotMatch(html, /aria-label="Live final stats"/);
});

test("reveals and focuses an edited builder card after it moves into a collapsed section", () => {
  const events = [];
  const section = {
    dataset: { analysisPanelKey: "bulk:coverage:covered" },
    open: false,
  };
  const control = {
    dataset: { liveKey: "bulk:charizard:sp:hp" },
    closest(selector) {
      assert.equal(selector, "details.builder-coverage-section");
      return section;
    },
    scrollIntoView(options) {
      events.push(["scroll", options]);
    },
    focus(options) {
      events.push(["focus", options]);
    },
  };
  const panel = {
    querySelectorAll(selector) {
      assert.equal(selector, "[data-live-key]");
      return [
        { dataset: { liveKey: "bulk:venusaur:sp:hp" } },
        control,
      ];
    },
  };

  restoreBuilderCardFocus(panel, "bulk:charizard:sp:hp", {
    onOpenPanel(panelKey) {
      events.push(["open", panelKey]);
    },
  });

  assert.equal(section.open, true);
  assert.deepEqual(events, [
    ["open", "bulk:coverage:covered"],
    ["scroll", { block: "center", inline: "nearest" }],
    ["focus", { preventScroll: true }],
  ]);
});

test("ability pickers list the Pokémon's abilities by usage, then every other ability A-Z", () => {
  const ability = (id, name, usageCount) => ({ id, name, champions: { legal: true, usageCount } });
  const lookup = new Map();
  for (const entry of [
    ability("intimidate", "Intimidate", 50),
    ability("moxie", "Moxie", 80),
    ability("levitate", "Levitate", 10),
    ability("adaptability", "Adaptability", 5),
    ability("zenmode", "Zen Mode", 1),
  ]) {
    lookup.set(entry.id, entry);
    lookup.set(entry.name, entry);
  }
  const gyarados = {
    abilities: ["Intimidate", "Moxie"],
    champions: { usage: { abilities: [{ id: "intimidate", usageCount: 90 }, { id: "moxie", usageCount: 10 }] } },
  };

  const { own, others } = abilityChoices(gyarados, lookup);
  assert.deepEqual(own.map(({ id }) => id), ["intimidate", "moxie"]);
  assert.deepEqual(others.map(({ id }) => id), ["adaptability", "levitate", "zenmode"]);

  const previousDocument = globalThis.document;
  class FakeElement {
    constructor(tagName) {
      this.tagName = tagName;
      this.children = [];
    }

    append(...children) {
      this.children.push(...children);
    }
  }
  globalThis.document = { createElement: (tagName) => new FakeElement(tagName) };
  try {
    const nodes = abilityOptionElements(gyarados, lookup, { emptyLabel: "No ability" });
    assert.deepEqual(nodes.slice(0, 3).map(({ value }) => value), ["", "intimidate", "moxie"]);
    assert.equal(nodes[3].tagName, "optgroup");
    assert.equal(nodes[3].label, "Other abilities");
    assert.deepEqual(nodes[3].children.map(({ value }) => value), ["adaptability", "levitate", "zenmode"]);
    assert.equal(abilityOptionElements(gyarados, lookup)[0].value, "intimidate");
  } finally {
    globalThis.document = previousDocument;
  }
});

test("normalizes type names for CSS badge classes", () => {
  assert.equal(typeClassName("Bug"), "type-bug");
  assert.equal(typeClassName("Mr. Mime"), "type-mr-mime");
  assert.equal(typeClassName(""), "type-unknown");
});

test("renders a type badge with a decorative icon and visible label", () => {
  const previousDocument = globalThis.document;
  class FakeElement {
    constructor(tagName) {
      this.tagName = tagName;
      this.children = [];
      this.attributes = {};
    }

    append(...children) {
      this.children.push(...children);
    }

    setAttribute(name, value) {
      this.attributes[name] = String(value);
    }

    getAttribute(name) {
      return this.attributes[name] ?? null;
    }
  }

  globalThis.document = { createElement: (tagName) => new FakeElement(tagName) };

  try {
    const badge = typeBadge("Fire");
    assert.equal(badge.className, "type-badge type-fire");
    assert.equal(badge.children[0].tagName, "img");
    assert.equal(badge.children[0].className, "type-badge-icon");
    assert.equal(badge.children[0].src, "public/icons/types/fire.png");
    assert.equal(badge.children[0].getAttribute("alt"), "");
    assert.equal(badge.children[0].getAttribute("aria-hidden"), "true");
    assert.equal(badge.children[1].className, "type-badge-label");
    assert.equal(badge.children[1].textContent, "Fire");
  } finally {
    globalThis.document = previousDocument;
  }
});

test("move property cells show each supported truthy flag as a localized tag", () => {
  const previousDocument = globalThis.document;
  const previousLocale = getLocale();
  class FakeElement {
    constructor(tagName) {
      this.tagName = tagName;
      this.children = [];
      this.dataset = {};
    }

    append(...children) {
      this.children.push(...children);
    }
  }
  globalThis.document = { createElement: (tagName) => new FakeElement(tagName) };

  try {
    for (const [locale, labels] of [
      ["en", ["Contact", "Punch"]],
      ["zh-TW", ["接觸", "拳類"]],
    ]) {
      setLocale(locale, { persist: false });
      const cell = movePropertyCell({
        flags: { contact: 1, punch: true, sound: 0, recharge: 1 },
      });
      assert.equal(cell.tagName, "td");
      assert.equal(cell.className, "move-property-cell");
      assert.equal(cell.dataset.label, tFor(locale, "label.moveProperties"));
      assert.equal(cell.children[0].className, "move-property-tags");
      assert.deepEqual(cell.children[0].children.map((tag) => tag.textContent), labels);
      assert.ok(cell.children[0].children.every((tag) => tag.className === "move-property-tag"));
    }
    for (const move of [{}, { flags: { sound: 0, recharge: true } }]) {
      assert.equal(movePropertyCell(move).textContent, "—");
    }
    setLocale("en", { persist: false });
    const allFlags = {
      contact: 1, sound: 1, punch: 1, bite: 1, pulse: 1,
      slicing: 1, bullet: 1, wind: 1, dance: 1, powder: 1,
    };
    assert.deepEqual(
      movePropertyCell({ flags: allFlags }).children[0].children.map((tag) => tag.textContent),
      ["Contact", "Sound", "Punch", "Bite", "Pulse", "Slicing", "Bullet", "Wind", "Dance", "Powder"],
    );
  } finally {
    setLocale(previousLocale, { persist: false });
    globalThis.document = previousDocument;
  }
});

test("both move tables include a localized properties column and matching row cells", () => {
  for (const [page, controller, columns] of [
    ["index.html", "lookup-page.js", 8],
    ["moves.html", "moves-page.js", 8],
  ]) {
    const html = readFileSync(new URL(`../${page}`, import.meta.url), "utf8");
    const source = readFileSync(new URL(`../src/ui/${controller}`, import.meta.url), "utf8");
    const table = html.match(/<table class="move-table[^"]*">([\s\S]*?)<\/table>/)?.[1] ?? "";
    assert.match(table, /<th scope="col"[\s\S]*?data-i18n="label\.moveProperties"/);
    assert.match(source, /movePropertyCell\(move\)/);
    assert.match(source, new RegExp(`cell\\.colSpan = ${columns};`));
  }
});

test("maps standard type icons to local PNG assets", () => {
  for (const type of [
    "Bug", "Dark", "Dragon", "Electric", "Fairy", "Fighting", "Fire", "Flying", "Ghost",
    "Grass", "Ground", "Ice", "Normal", "Poison", "Psychic", "Rock", "Steel", "Water",
  ]) {
    const path = `public/icons/types/${type.toLowerCase()}.png`;
    assert.equal(typeIconPath(type), path);
    const signature = readFileSync(new URL(`../${path}`, import.meta.url)).subarray(0, 8);
    assert.equal(signature.toString("hex"), "89504e470d0a1a0a");
  }

  assert.equal(typeIconPath("Unknown"), "");
  assert.equal(typeIconPath(""), "");
  assert.equal(typeIconPath("Typeless"), "");
  assert.equal(typeIconPath("Stellar"), "");
  assert.equal(typeIconPath("Not a type"), "");
});

test("maps damaging move categories to local Champions icons", () => {
  for (const [category, path] of [
    ["Physical", "public/icons/move-physical.png"],
    ["Special", "public/icons/move-special.png"],
    ["Status", "public/icons/move-status.png"],
  ]) {
    assert.equal(moveCategoryIconPath(category), path);
    const signature = readFileSync(new URL(`../${path}`, import.meta.url)).subarray(0, 8);
    assert.equal(signature.toString("hex"), "89504e470d0a1a0a");
  }
});

test("maps damage percentages from red to green", () => {
  assert.equal(damagePercentColor(0), "hsl(0 72% 56%)");
  assert.equal(damagePercentColor(50), "hsl(60 72% 56%)");
  assert.equal(damagePercentColor(100), "hsl(120 72% 56%)");
  assert.equal(damagePercentColor(-20), "hsl(0 72% 56%)");
  assert.equal(damagePercentColor(140), "hsl(120 72% 56%)");
});

test("maps damage ranges by their average percentage", () => {
  assert.equal(damagePercentColor(74.1, 87.6), "hsl(97 72% 56%)");
});

test("keeps dynamic damage hues on meter fills and battle text on an accessible color", () => {
  const battleSource = readFileSync(new URL("../src/ui/battle-page.js", import.meta.url), "utf8");
  const builderSource = readFileSync(new URL("../src/ui/builder-page.js", import.meta.url), "utf8");
  const styles = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");

  assert.doesNotMatch(battleSource, /damagePercentColor|--damage-percent-color/);
  assert.match(builderSource, /fill\.style\.background = defensive[\s\S]*?damagePercentColor/);
  assert.match(styles, /\.damage-percent \{[\s\S]*?color: var\(--ink\);/);
});

test("move name cells show the type without repeating the stable move ID", () => {
  const previousDocument = globalThis.document;
  class FakeElement {
    constructor(tagName) {
      this.tagName = tagName;
      this.children = [];
      this.dataset = {};
      this.attributes = {};
    }

    append(...children) {
      this.children.push(...children);
    }

    setAttribute(name, value) {
      this.attributes[name] = String(value);
    }
  }

  globalThis.document = {
    createElement: (tagName) => new FakeElement(tagName),
  };

  try {
    const cell = moveNameCell({ id: "playrough", name: "Play Rough", type: "Fairy" });
    assert.equal(cell.children[0].textContent, "Play Rough");
    assert.equal(cell.children[1].children.length, 1);
    assert.equal(cell.children[1].children[0].children[1].textContent, "Fairy");

    const lookupCell = moveNameCell(
      { id: "playrough", name: "Play Rough", type: "Fairy" },
      { showType: false },
    );
    assert.equal(lookupCell.children.length, 1);
    assert.equal(lookupCell.children[0].textContent, "Play Rough");
  } finally {
    globalThis.document = previousDocument;
  }
});

test("positions item sprites at sheet column and row boundaries", () => {
  assert.equal(itemSpritePosition({ spritenum: 0 }), "-0px -0px");
  assert.equal(itemSpritePosition({ spritenum: 15 }), "-360px -0px");
  assert.equal(itemSpritePosition({ spritenum: 16 }), "-0px -24px");
  assert.equal(itemSpritePosition({ spritenum: 17 }), "-24px -24px");
});

test("renders a full localized item label with a decorative icon", () => {
  const previousDocument = globalThis.document;
  class FakeElement {
    constructor(tagName) {
      this.tagName = tagName;
      this.children = [];
      this.attributes = {};
      this.style = {};
    }

    append(...children) {
      this.children.push(...children);
    }

    setAttribute(name, value) {
      this.attributes[name] = String(value);
    }

    getAttribute(name) {
      return this.attributes[name] ?? null;
    }
  }

  globalThis.document = { createElement: (tagName) => new FakeElement(tagName) };

  try {
    const label = itemLabel({ id: "leftovers", name: "Leftovers", spritenum: 1 });
    assert.equal(label.className, "item-label");
    assert.equal(label.children[0].className, "item-icon");
    assert.equal(label.children[0].getAttribute("aria-hidden"), "true");
    assert.equal(label.children[0].style.backgroundPosition, "-24px -0px");
    assert.match(label.children[0].style.backgroundImage, /itemicons-sheet\.png\?v1/);
    assert.equal(label.children[1].className, "item-label-text");
    assert.equal(label.children[1].textContent, "Leftovers");
  } finally {
    globalThis.document = previousDocument;
  }
});

test("renders compact item labels accessibly without a visible name", () => {
  const previousDocument = globalThis.document;
  class FakeElement {
    constructor(tagName) {
      this.tagName = tagName;
      this.children = [];
      this.attributes = {};
      this.style = {};
    }

    append(...children) {
      this.children.push(...children);
    }

    setAttribute(name, value) {
      this.attributes[name] = String(value);
    }

    getAttribute(name) {
      return this.attributes[name] ?? null;
    }
  }

  globalThis.document = { createElement: (tagName) => new FakeElement(tagName) };

  try {
    const label = itemLabel({ id: "leftovers", name: "Leftovers", spritenum: 1 }, { showName: false });
    assert.equal(label.children.length, 1);
    assert.equal(label.children[0].className, "item-icon");
    assert.equal(label.getAttribute("aria-label"), "Leftovers");
    assert.equal(label.getAttribute("title"), "Leftovers");
  } finally {
    globalThis.document = previousDocument;
  }
});

test("expands capped search results when requested", () => {
  const matches = ["a", "b", "c"];
  assert.deepEqual(visibleSearchResults(matches, { limit: 2 }), {
    matches: ["a", "b"],
    canExpand: true,
  });
  assert.deepEqual(visibleSearchResults(matches, { limit: 2, expanded: true }), {
    matches,
    canExpand: false,
  });
  assert.deepEqual(visibleSearchResults(["a"], { limit: 2 }), {
    matches: ["a"],
    canExpand: false,
  });
});

test("search-result arrows wrap focus through the popup", () => {
  assert.equal(searchResultFocusIndex(0, 3, "ArrowDown"), 1);
  assert.equal(searchResultFocusIndex(2, 3, "ArrowDown"), 0);
  assert.equal(searchResultFocusIndex(0, 3, "ArrowUp"), 2);
  assert.equal(searchResultFocusIndex(1, 3, "ArrowUp"), 0);
  assert.equal(searchResultFocusIndex(1, 3, "Home"), 0);
  assert.equal(searchResultFocusIndex(1, 3, "End"), 2);
  assert.equal(searchResultFocusIndex(1, 0, "ArrowDown"), -1);
  assert.equal(searchResultFocusIndex(1, 3, "Escape"), -1);
});

test("pointer selection keeps the combobox input focused until the result click", () => {
  class FakeElement {
    constructor(tagName) {
      this.tagName = tagName;
      this.children = [];
      this.listeners = new Map();
    }

    append(...children) {
      this.children.push(...children);
    }

    addEventListener(type, listener) {
      this.listeners.set(type, listener);
    }

    dispatch(type, event = {}) {
      this.listeners.get(type)?.(event);
    }
  }

  const previousDocument = globalThis.document;
  globalThis.document = { createElement: (tagName) => new FakeElement(tagName) };
  const pikachu = { name: "Pikachu", aliases: [], baseSpecies: "Pikachu", baseSpeed: 90 };

  try {
    let pointerDownPrevented = false;
    let selected = null;
    const result = searchResultButton(pikachu, (entry) => {
      selected = entry;
    });

    result.dispatch("pointerdown", {
      preventDefault() {
        pointerDownPrevented = true;
      },
    });
    assert.equal(pointerDownPrevented, true, "pointer-down must not blur and close the popup");

    result.dispatch("click");
    assert.equal(selected, pikachu);
  } finally {
    globalThis.document = previousDocument;
  }
});

test("combobox updates Chinese suggestions during IME composition without selecting", () => {
  class FakeTarget {
    constructor() {
      this.attributes = new Map();
      this.listeners = new Map();
      this.hidden = true;
      this.value = "";
    }

    addEventListener(type, listener) {
      const listeners = this.listeners.get(type) ?? new Set();
      listeners.add(listener);
      this.listeners.set(type, listeners);
    }

    removeEventListener(type, listener) {
      this.listeners.get(type)?.delete(listener);
    }

    dispatch(type, event = { target: this }) {
      for (const listener of this.listeners.get(type) ?? []) listener(event);
    }

    setAttribute(name, value) {
      this.attributes.set(name, String(value));
    }

    removeAttribute(name) {
      this.attributes.delete(name);
    }

    contains(target) {
      return target === this;
    }

    replaceChildren(...children) {
      this.children = children;
    }
  }

  const previousDocument = globalThis.document;
  const fakeDocument = new FakeTarget();
  const input = new FakeTarget();
  const results = new FakeTarget();
  results.id = "ime-results";
  const pikachu = { name: "Pikachu" };
  const queries = [];
  let selected = null;
  globalThis.document = fakeDocument;

  try {
    attachCombobox({
      input,
      resultsEl: results,
      getMatches: (query) => {
        queries.push(query);
        return [pikachu];
      },
      onSelect: (entry) => {
        selected = entry;
      },
      renderRow: () => new FakeTarget(),
    });

    input.value = "皮卡";
    input.dispatch("input", { target: input, isComposing: true });
    assert.deepEqual(queries, ["皮卡"], "composition text must keep suggestions updated");
    assert.equal(results.hidden, false);

    let enterPrevented = false;
    input.dispatch("keydown", {
      key: "Enter",
      keyCode: 229,
      isComposing: false,
      preventDefault() {
        enterPrevented = true;
      },
    });
    assert.equal(enterPrevented, false, "IME Enter must remain available to accept the candidate");
    assert.equal(selected, null, "IME Enter must not select a search result");

    input.value = "皮卡丘";
    input.dispatch("input", { target: input, isComposing: false });
    assert.deepEqual(queries, ["皮卡", "皮卡丘"]);
    assert.equal(results.hidden, false);
  } finally {
    globalThis.document = previousDocument;
  }
});

test("combobox preserves internal pointer and focus interactions before closing", async () => {
  class FakeTarget {
    constructor() {
      this.attributes = new Map();
      this.listeners = new Map();
      this.children = [];
      this.hidden = false;
    }

    addEventListener(type, listener) {
      const listeners = this.listeners.get(type) ?? new Set();
      listeners.add(listener);
      this.listeners.set(type, listeners);
    }

    removeEventListener(type, listener) {
      this.listeners.get(type)?.delete(listener);
    }

    dispatch(type, event = { target: this }) {
      for (const listener of this.listeners.get(type) ?? []) listener(event);
    }

    focus() {
      globalThis.document.activeElement = this;
      this.dispatch("focus");
    }

    setAttribute(name, value) {
      this.attributes.set(name, String(value));
    }

    removeAttribute(name) {
      this.attributes.delete(name);
    }

    contains(target) {
      return target === this || target === this.inside || this.children.includes(target);
    }

    append(...children) {
      this.children.push(...children);
    }

    replaceChildren(...children) {
      this.children = children;
    }

    querySelectorAll(selector) {
      return selector === ".search-result"
        ? this.children.filter((child) => child.className === "search-result")
        : [];
    }
  }

  const previousDocument = globalThis.document;
  const fakeDocument = new FakeTarget();
  fakeDocument.createElement = () => new FakeTarget();
  const input = new FakeTarget();
  input.value = "pika";
  const results = new FakeTarget();
  results.id = "test-results";
  const insideResult = {};
  const outside = {};
  results.inside = insideResult;
  globalThis.document = fakeDocument;

  try {
    const entries = ["Pikachu", "Pikipek", "Pikachu-Mega"];
    const combobox = attachCombobox({
      input,
      resultsEl: results,
      getMatches: () => entries.slice(0, 2),
      getAllMatches: () => entries,
      resultLimit: 2,
      onSelect: () => {},
      renderRow: () => {
        const row = new FakeTarget();
        row.className = "search-result";
        return row;
      },
    });
    const settleFocus = () => new Promise((resolve) => queueMicrotask(resolve));

    results.hidden = false;
    fakeDocument.activeElement = insideResult;
    input.dispatch("focusout");
    await settleFocus();
    assert.equal(results.hidden, false, "input-to-result focus keeps the popup open");

    fakeDocument.activeElement = input;
    results.dispatch("focusout");
    await settleFocus();
    assert.equal(results.hidden, false, "result-to-input focus keeps the popup open");

    results.hidden = false;
    input.setAttribute("aria-expanded", "true");
    fakeDocument.activeElement = insideResult;
    let escapePrevented = false;
    results.dispatch("keydown", {
      key: "Escape",
      target: insideResult,
      preventDefault() {
        escapePrevented = true;
      },
    });
    assert.equal(escapePrevented, true);
    assert.equal(fakeDocument.activeElement, input, "Escape restores focus to the input");
    assert.equal(results.hidden, true, "Escape leaves the popup hidden after focus restoration");
    assert.equal(input.attributes.get("aria-expanded"), "false");

    fakeDocument.activeElement = outside;
    input.dispatch("focusout");
    await settleFocus();
    assert.equal(results.hidden, true, "Tab or Shift+Tab outside closes the popup");

    combobox.render();
    const showAll = results.children.at(-1);
    let pointerDownPrevented = false;
    showAll.dispatch("pointerdown", {
      preventDefault() {
        pointerDownPrevented = true;
      },
    });
    assert.equal(pointerDownPrevented, true, "Show all must not blur and close the popup");

    const clickEvent = {
      target: showAll,
      composedPath: () => [showAll, results, fakeDocument],
    };
    showAll.dispatch("click", clickEvent);
    fakeDocument.dispatch("click", clickEvent);
    assert.equal(results.hidden, false, "Show all stays open after replacing the clicked button");
    assert.equal(results.children.length, entries.length);
    assert.equal(input.attributes.get("aria-expanded"), "true");

    combobox.destroy();
    assert.equal(input.listeners.get("focusout")?.size, 0);
    assert.equal(results.listeners.get("focusout")?.size, 0);
  } finally {
    globalThis.document = previousDocument;
  }
});

test("auto-expands the highest-damage move and toggles one open move per side", () => {
  assert.equal(mostEffectiveMoveIndex([
    { supported: true, minPercent: 10, maxPercent: 90 },
    { supported: true, minPercent: 50, maxPercent: 80 },
    { supported: true, minPercent: 20, maxPercent: 55 },
  ]), 0);
  assert.equal(mostEffectiveMoveIndex([
    { supported: false, maxPercent: 0 },
    { supported: false, maxPercent: 0 },
  ]), 0);

  assert.equal(expandedMoveIndexAfterClick(1, 2), 2);
  assert.equal(expandedMoveIndexAfterClick(2, 2), null);
});

test("provides an animated fallback for Mega sprites missing from the Gen 5 sheet", () => {
  for (const pokemon of [
    { id: "raichumegay", name: "Raichu-Mega-Y", baseSpecies: "Raichu" },
    { id: "staraptormega", name: "Staraptor-Mega", baseSpecies: "Staraptor" },
  ]) {
    const spriteId = pokemon.name === "Raichu-Mega-Y" ? "raichu-megay" : "staraptor-mega";
    assert.deepEqual(pokemonSpriteUrls(pokemon), [
      `https://play.pokemonshowdown.com/sprites/gen5/${spriteId}.png`,
      `https://play.pokemonshowdown.com/sprites/ani/${spriteId}.gif`,
    ]);
  }
});

test("reuses rendered rows so a focused input is not replaced during live updates", () => {
  const focusedInput = {};
  const existingRow = { input: focusedInput };
  const container = {
    rows: [existingRow],
    replacements: 0,
    querySelectorAll() {
      return this.rows;
    },
    replaceChildren(...rows) {
      this.replacements += 1;
      this.rows = rows;
    },
  };

  const rows = ensureRenderedRows(container, ".stat-row", () => {
    throw new Error("existing rows must not be recreated");
  });

  assert.equal(container.replacements, 0);
  assert.strictEqual(rows[0], existingRow);
  assert.strictEqual(rows[0].input, focusedInput);
});

test("rebuilds reusable rows when their locale render key changes", () => {
  const container = {
    dataset: {},
    rows: [],
    replacements: 0,
    querySelectorAll() {
      return this.rows;
    },
    replaceChildren(...rows) {
      this.replacements += 1;
      this.rows = rows;
    },
  };

  const chineseRows = ensureRenderedRows(
    container,
    ".stat-row",
    () => [{ label: "攻擊" }],
    "zh-TW",
  );
  const reusedChineseRows = ensureRenderedRows(
    container,
    ".stat-row",
    () => [{ label: "must not replace" }],
    "zh-TW",
  );
  const englishRows = ensureRenderedRows(
    container,
    ".stat-row",
    () => [{ label: "Atk" }],
    "en",
  );

  assert.strictEqual(reusedChineseRows[0], chineseRows[0]);
  assert.notStrictEqual(englishRows[0], chineseRows[0]);
  assert.equal(englishRows[0].label, "Atk");
  assert.equal(container.replacements, 2);
});

test("lookup item ranking excludes catalog entries without observed Champions usage", () => {
  const entries = [
    { id: "lightball", name: "Light Ball" },
    { id: "leftovers", name: "Leftovers" },
  ];

  const ranked = rankObservedUsage(entries, [
    { id: "lightball", name: "Light Ball", usageCount: 4, usagePercent: 100 },
  ]);

  assert.deepEqual(ranked.map(({ id }) => id), ["lightball"]);
  assert.equal(ranked[0].champions.usageCount, 4);
  assert.equal(entries[0].champions, undefined);
  assert.deepEqual(
    rankObservedUsage([{ id: "stale", name: "Stale", champions: { usageCount: 99 } }]),
    [],
  );
});

test("lookup page separates battle profile from build details without a duplicate prose summary", () => {
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");

  assert.match(html, /<section[^>]+aria-labelledby="battle-profile-heading"/);
  assert.match(html, /<section[^>]+aria-labelledby="build-details-heading"/);
  assert.doesNotMatch(html, /id="playstyle-summary"/);
  assert.doesNotMatch(html, /id="usage-source"/);
});

test("lookup page reserves a selected Pokémon icon and renders its sprite", () => {
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const source = readFileSync(new URL("../src/ui/lookup-page.js", import.meta.url), "utf8");

  assert.match(html, /id="selected-sprite" class="pokemon-card-sprite"/);
  assert.match(source, /selectedSprite/);
  assert.match(source, /pokemonSpriteUrls\(entry\)/);
});

test("battle page shows each Pokémon name and icon together in the side heading", () => {
  const html = readFileSync(new URL("../battle.html", import.meta.url), "utf8");
  const source = readFileSync(new URL("../src/ui/battle-page.js", import.meta.url), "utf8");

  for (const side of ["attacker", "defender"]) {
    assert.match(
      html,
      new RegExp(
        `<div class="battle-side-summary">\\s*<strong id="${side}-summary">—</strong>\\s*<div id="${side}-pokemon-sprite" class="battle-pokemon-sprite"></div>\\s*</div>`,
      ),
    );
    assert.match(source, new RegExp(`${side}PokemonSprite`));
  }
  assert.match(source, /pokemonSpriteElements\(state\.pokemon, \{ size: 56 \}\)/);
  assert.match(
    source,
    /function sideSummary\(state\) \{\s*return localizedName\(state\.pokemon\);\s*\}/,
  );
});

test("lookup selection keeps the search results instead of resetting the list", () => {
  const source = readFileSync(new URL("../src/ui/lookup-page.js", import.meta.url), "utf8");
  const selectPokemon = source.match(/function selectPokemon\(entry, options = \{\}\) \{([\s\S]*?)\n\}/)?.[1] ?? "";
  const formInput = source.match(/elements\.form\.addEventListener\("input", \(\) => \{([\s\S]*?)\n\}\);/)?.[1] ?? "";

  for (const [name, body] of [["selectPokemon", selectPokemon], ["form input", formInput]]) {
    assert.ok(body, name);
    assert.match(body, /keepSearchIfSelectedMatches\(\);\s*renderBrowseList\(\);/, name);
    assert.doesNotMatch(body, /elements\.search\.value = ""/, name);
  }
  assert.match(source, /elements\.search\.value = lookupQueryAfterSelect\(/);
  assert.match(source, /button\.setAttribute\("aria-selected", String\(selected\)\)/);
});

test("battle and builder move-search results render type badges before category metadata", () => {
  const components = readFileSync(new URL("../src/ui/components.js", import.meta.url), "utf8");
  assert.match(
    components,
    /export function moveSearchResultRow\(move, onSelect\) \{\s*const details = document\.createDocumentFragment\(\);\s*details\.append\(typeBadge\(move\.type\), " · ", moveCategoryMark\(move\.category\)\);/,
  );
  assert.match(components, /renderRow: moveSearchResultRow/);
  for (const page of ["battle-page", "set-editor"]) {
    const source = readFileSync(new URL(`../src/ui/${page}.js`, import.meta.url), "utf8");
    assert.match(source, /moveSlotCombobox\(\{/, page);
  }
});

test("lookup move table omits the Champions usage column", () => {
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const source = readFileSync(new URL("../src/ui/lookup-page.js", import.meta.url), "utf8");
  const table = html.match(/<table class="move-table[^"]*">([\s\S]*?)<\/table>/)?.[1] ?? "";

  assert.doesNotMatch(table, />Champions<\/th>/);
  assert.doesNotMatch(source, /formatChampionsUsage\(move/);
});

test("lookup moves use sortable headers, a separate Type column, and no move filters", () => {
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const source = readFileSync(new URL("../src/ui/lookup-page.js", import.meta.url), "utf8");
  const table = html.match(/<table class="move-table[^"]*">([\s\S]*?)<\/table>/)?.[1] ?? "";

  for (const id of ["move-search", "move-type", "move-category", "move-property"]) {
    assert.doesNotMatch(html, new RegExp(`id="${id}"`));
  }
  for (const key of ["name", "type", "category", "power", "accuracy", "pp", "effect"]) {
    assert.match(table, new RegExp(`data-sort-key="${key}"`));
  }
  assert.match(source, /sortMoves/);
  assert.match(source, /aria-sort/);
  assert.match(source, /moveSort =/);
  assert.doesNotMatch(table, /<button[^>]+aria-sort/);
  assert.match(table, /data-i18n="label\.type">Type/);
  assert.match(source, /moveNameCell\(move, \{ showType: false \}\)/);
  assert.match(source, /typeCell\.append\(typeBadge\(move\.type\)\)/);
});

test("lookup keeps a compact seven-button sort toolbar on mobile", () => {
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const styles = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");
  const table = html.match(/<table class="move-table lookup-move-table sortable-move-table">([\s\S]*?)<\/table>/)?.[1] ?? "";

  assert.equal((table.match(/class="move-sort-button"/g) ?? []).length, 7);
  assert.match(styles, /\.sortable-move-table thead\s*\{[\s\S]*display: block/);
  assert.match(styles, /\.sortable-move-table thead tr\s*\{[\s\S]*flex-wrap: wrap/);
  assert.match(styles, /th\[aria-sort="ascending"\] \.move-sort-button/);
});

// docs/DECISIONS.md "No fixed-height scroll boxes in Lookup's results".
test("lookup lists end on whole rows instead of a cropped scroll box", () => {
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const source = readFileSync(new URL("../src/ui/lookup-page.js", import.meta.url), "utf8");
  const styles = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");

  const wrapRule = styles.match(/\.lookup-page \.move-table-wrap\s*\{([^}]*)\}/)?.[1] ?? "";
  assert.doesNotMatch(wrapRule, /max-height/);
  const itemRules = [...styles.matchAll(/(^|\n)[^{}\n]*\.item-list[^{}\n]*\{([^}]*)\}/g)].map((match) => match[2]).join("");
  assert.doesNotMatch(itemRules, /max-height:\s*(?!none)/);

  // The move pool always shows whole (owner chose); Items show 6, then "Show all".
  assert.doesNotMatch(html, /id="move-list-toggle"/);
  assert.match(source, /elements\.moveList\.replaceChildren\(\.\.\.moves\.map\(renderMoveRow\)\)/);
  assert.match(html, /id="item-list-toggle"[^>]*aria-expanded="false"/);
  assert.match(source, /COLLAPSED_ITEMS = 6/);

  // The card layout follows the results column, so tablets beside the sidebar get it too.
  assert.match(styles, /@container workspace \(max-width: 720px\) \{\s*\.move-table-wrap \{/);
  assert.match(styles, /@container workspace \(max-width: 680px\) \{\s*\.matchups-outcome-filter \{\s*display: none;/);

  // Build details: one grid of side-by-side, equal-height panels; Smogon spreads use the NCP SP strip.
  assert.doesNotMatch(html, /lookup-build-column/);
  // The move pool comes last, after Build details (owner asked 2026-12-11).
  assert.ok(html.indexOf('id="move-pool-heading"') > html.indexOf('id="build-details-heading"'));
  assert.match(source, /row\.append\(spStrip\(parsed\)\)/);
});

test("standalone moves page keeps the four combined filters and full catalog table", () => {
  const html = readFileSync(new URL("../moves.html", import.meta.url), "utf8");
  const source = readFileSync(new URL("../src/ui/moves-page.js", import.meta.url), "utf8");

  assert.match(html, /<a href="\.\/moves\.html" aria-current="page" data-i18n="nav\.moves">Moves<\/a>/);
  for (const id of ["move-search", "move-type", "move-category", "move-property", "move-count", "move-list"]) {
    assert.match(html, new RegExp(`id="${id}"`));
  }
  assert.match(html, /src\/ui\/moves-page\.js/);
  assert.match(source, /loadCatalogs/);
  assert.match(source, /filterMoves/);
  assert.match(source, /localizedEffectText/);
  assert.match(source, /moveNameCell/);
  assert.match(source, /onLocaleChange/);
  assert.match(html, /data-i18n-aria-label="moves\.ariaLabel"/);
  assert.match(html, /data-i18n="moves\.footer"/);
});

test("standalone moves page sorts the catalog table with the same header buttons as Lookup", () => {
  const html = readFileSync(new URL("../moves.html", import.meta.url), "utf8");
  const source = readFileSync(new URL("../src/ui/moves-page.js", import.meta.url), "utf8");
  const table = html.match(/<table class="move-table sortable-move-table">([\s\S]*?)<\/table>/)?.[1] ?? "";

  // Type has its own sortable column since the 2026-12-26 refresh, as on Lookup.
  for (const key of ["name", "type", "category", "power", "accuracy", "pp", "effect"]) {
    assert.match(table, new RegExp(`<th scope="col" data-sort-key="${key}" aria-sort="none">`));
    assert.match(table, new RegExp(`<button class="move-sort-button" type="button" data-sort-key="${key}">`));
  }
  assert.equal((table.match(/class="move-sort-button"/g) ?? []).length, 7);
  assert.match(source, /moveNameCell\(move, \{ showType: false \}\)/);
  assert.match(source, /typeCell\.append\(typeBadge\(move\.type\)\)/);
  assert.match(table, /class="move-property-heading"/);
  assert.doesNotMatch(table, /<button[^>]+aria-sort/);
  assert.match(source, /sortMoves\(filtered, moveSort\)/);
  assert.match(source, /aria-sort/);
});

// The header every page carries: four destinations, with the current one opened into its views.
const NAV_DESTINATIONS = [
  { id: "calc", href: "./battle.html", label: "Calc", views: [["./battle.html", "1v1"], ["./battle-2v2.html", "2v2"]] },
  {
    id: "team",
    href: "./my-teams.html",
    label: "My team",
    views: [
      ["./my-teams.html", "Team"],
      ["./builder.html", "Builder"],
      ["./speed.html", "Speed Tiers"],
      ["./matchups.html", "Matchups"],
      ["./compare.html", "Compare sets"],
    ],
  },
  { id: "dex", href: "./index.html", label: "Dex", views: [["./index.html", "Pokémon"], ["./moves.html", "Moves"], ["./items.html", "Items"]] },
  { id: "meta", href: "./teams.html", label: "Meta", views: [["./teams.html", "Tournament teams"], ["./saved-teams.html", "Saved teams"]] },
];
const NAV_PAGES = {
  "battle.html": "calc",
  "battle-2v2.html": "calc",
  "accuracy.html": "calc",
  "my-teams.html": "team",
  "builder.html": "team",
  "speed.html": "team",
  "matchups.html": "team",
  "compare.html": "team",
  "index.html": "dex",
  "moves.html": "dex",
  "items.html": "dex",
  "teams.html": "meta",
  "saved-teams.html": "meta",
};

function readPageNav(page) {
  const html = readFileSync(new URL(`../${page}`, import.meta.url), "utf8");
  const nav = html.match(/<nav class="page-nav"[\s\S]*?<\/nav>/)?.[0] ?? "";
  const anchors = [...nav.matchAll(/<a ([^>]*)>([^<]+)<\/a>/g)].map(([, attributes, label]) => ({
    label,
    href: attributes.match(/href="([^"]+)"/)?.[1],
    dest: attributes.match(/data-dest="([^"]+)"/)?.[1],
    current: attributes.match(/aria-current="([^"]+)"/)?.[1],
    active: /class="nav-dest active"/.test(attributes),
    key: attributes.match(/data-i18n="([^"]+)"/)?.[1],
  }));
  return { html, nav, anchors };
}

test("every page's header lists the four destinations in order: Calc, My team, Dex, Meta", () => {
  for (const page of Object.keys(NAV_PAGES)) {
    const { anchors } = readPageNav(page);
    assert.deepEqual(
      anchors.filter((anchor) => anchor.dest).map(({ dest, href, label }) => [dest, href, label]),
      NAV_DESTINATIONS.map(({ id, href, label }) => [id, href, label]),
      page,
    );
    // Every link is translated by key, so a re-render or a language switch cannot miss one.
    assert.ok(anchors.every((anchor) => anchor.key), page);
  }
});

test("each page opens only its own destination into views, and marks exactly one link as the page", () => {
  for (const [page, current] of Object.entries(NAV_PAGES)) {
    const { nav, anchors } = readPageNav(page);
    const destination = NAV_DESTINATIONS.find(({ id }) => id === current);
    assert.deepEqual(anchors.filter((anchor) => anchor.active).map((anchor) => anchor.dest), [current], page);
    assert.equal((nav.match(/class="nav-group/g) ?? []).length, 1, page);
    const views = anchors.filter((anchor) => !anchor.dest);
    assert.deepEqual(views.map(({ href, label }) => [href, label]), destination.views, page);
    // Accuracy belongs to Calc but is none of its views, so nothing there is the current page.
    const expectedPage = page === "accuracy.html" ? [] : [`./${page}`];
    assert.deepEqual(anchors.filter((anchor) => anchor.current === "page").map((anchor) => anchor.href), expectedPage, page);
    // A destination with views is current as a group ("true"); the page itself is one of its views.
    const active = anchors.find((anchor) => anchor.active);
    assert.equal(active.current, destination.views.length > 0 ? "true" : "page", page);
  }
});

test("the views live only in the header: no page repeats them as a switch under its title", () => {
  for (const page of Object.keys(NAV_PAGES)) {
    const { html } = readPageNav(page);
    assert.doesNotMatch(html, /class="view-switch"/, page);
  }
  const matchups = readFileSync(new URL("../matchups.html", import.meta.url), "utf8");
  assert.match(matchups, /<script type="module" src="\.\/src\/ui\/matchups-page\.js"><\/script>/);
  const builder = readFileSync(new URL("../builder.html", import.meta.url), "utf8");
  assert.match(builder, /id="builder-matchups-link"[^>]+href="\.\/matchups\.html"/);
});

test("the current destination and its views share one capsule above phone widths", () => {
  const styles = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");
  const wide = styles.match(/@media \(min-width: 701px\) \{\s*\/\* The current destination[\s\S]*?\n\}\n/)?.[0] ?? "";
  const group = wide.match(/\.lookup-header \.nav-group \{([^}]*)\}/)?.[1] ?? "";
  assert.match(group, /border: 1px solid var\(--accent\)/);
  assert.match(group, /border-radius: 999px/);
  assert.match(wide, /\.lookup-header \.nav-views \{[^}]*border-left: 1px solid var\(--line\)/);
  // The selected view takes the site-wide selected fill, without a second teal edge.
  const selected = wide.match(/\.nav-views a\[aria-current="page"\] \{([^}]*)\}/)?.[1] ?? "";
  assert.match(selected, /background: var\(--surface-tint\)/);
  assert.doesNotMatch(selected, /border/);
});

test("phones get the views as the header's scrolling row and the destinations as a bottom bar", () => {
  const styles = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");
  const phone = styles.match(/@media \(max-width: 700px\) \{\s*main \{[\s\S]*?\n\}\n/)?.[0] ?? "";
  // The capsule's boxes dissolve, so the views sit directly in the scrolling row.
  assert.match(phone, /\.lookup-header \.nav-group,\s*\.lookup-header \.nav-views \{\s*display: contents;/);
  const bar = phone.match(/\.lookup-header \.page-nav a\.nav-dest \{([^}]*)\}/)?.[1] ?? "";
  assert.match(bar, /position: fixed/);
  assert.match(bar, /bottom: 0/);
  assert.match(bar, /width: 25%/);
  assert.match(bar, /env\(safe-area-inset-bottom\)/);
  for (const [index, { id }] of NAV_DESTINATIONS.entries()) {
    const rule = phone.match(new RegExp(`a\\.nav-dest\\[data-dest="${id}"\\] \\{([^}]*)\\}`))?.[1] ?? "";
    assert.match(rule, new RegExp(`left: ${index === 0 ? "0" : `${index * 25}%`};`), id);
    // Each destination has an icon to carry the bar.
    assert.match(styles, new RegExp(`\\.nav-dest\\[data-dest="${id}"\\] \\{\\s*--nav-icon: url\\(`), id);
  }
  // Keyboard focus is an outline at every width (the old underline is gone from both), so the
  // rule sits outside the width queries, and focus scrolling stops above the bar.
  const unscoped = styles.replace(/@media[^{]*\{[\s\S]*?\n\}\n/g, "");
  assert.match(
    unscoped,
    /a\.nav-dest:focus-visible,\s*\.lookup-header \.page-nav \.nav-views a:focus-visible \{\s*outline: 2px solid var\(--accent\)/,
  );
  assert.match(phone, /\n  html \{\s*scroll-padding-bottom: calc\(var\(--tab-bar-height\)/);
  // The page ends above the bar, and the pinned editor bar sits on top of it.
  assert.match(phone, /\n  body \{\s*padding-bottom: calc\(var\(--tab-bar-height\) \+ env\(safe-area-inset-bottom\)\);/);
  const pinned = styles.slice(styles.lastIndexOf("@media (max-width: 700px)"));
  assert.match(pinned, /\.sheet-bar \{\s*bottom: calc\(var\(--tab-bar-height\) \+ env\(safe-area-inset-bottom\)\);/);
});

test("Battle and the 2v2 calculator are the two views of Calc, and share the field strip", () => {
  for (const [page, current] of [["battle.html", "battle"], ["battle-2v2.html", "battle-2v2"]]) {
    const html = readFileSync(new URL(`../${page}`, import.meta.url), "utf8");
    assert.match(html, new RegExp(`<a href="\\./${current}\\.html" aria-current="page"`), page);
    assert.match(html, /<a class="nav-dest active" data-dest="calc" href="\.\/battle\.html" aria-current="true"/, page);
  }
  const turn = readFileSync(new URL("../battle-2v2.html", import.meta.url), "utf8");
  assert.match(turn, /<script type="module" src="\.\/src\/ui\/battle-2v2-page\.js"><\/script>/);
  // The field strip and editor are Battle's, minus Helping Hand and Friend Guard, which come
  // from the Pokémon on the field (allySupport).
  assert.match(turn, /class="battle-field-strip"/);
  assert.match(turn, /data-kind="field-side" data-side="defenderSide" data-key="reflect"/);
  assert.doesNotMatch(turn, /data-key="(helpingHand|friendGuard)"/);
  for (const slot of ["ownLeft", "ownRight", "foeLeft", "foeRight"]) {
    assert.match(turn, new RegExp(`class="battle-set-card turn-slot" data-slot="${slot}"`), slot);
    assert.match(turn, new RegExp(`id="turn-${slot}-set-editor"`), slot);
  }
});

test("Saved teams runs the My teams controller on its own list, with Copy to My teams", () => {
  const mine = readFileSync(new URL("../my-teams.html", import.meta.url), "utf8");
  const saved = readFileSync(new URL("../saved-teams.html", import.meta.url), "utf8");
  assert.match(saved, /<div class="workspace teams-tool my-teams-tool" data-team-list="saved">/);
  assert.match(saved, /<script type="module" src="\.\/src\/ui\/my-teams-page\.js"><\/script>/);
  assert.match(saved, /<button id="my-teams-copy-mine" class="team-action" type="button" data-i18n="savedTeams\.copyToMine">/);
  const ids = (html) => [...html.matchAll(/id="(my-teams-[^"]+)"/g)].map(([, id]) => id);
  assert.deepEqual(ids(saved).filter((id) => id !== "my-teams-copy-mine"), ids(mine));
  const controller = readFileSync(new URL("../src/ui/my-teams-page.js", import.meta.url), "utf8");
  assert.match(controller, /dataset\.teamList === "saved"/);
  // What each list reads and what Copy to My teams writes: test/my-teams-page.test.js.
});

test("My teams is the Team view of My team, and Battle shows the saved-team strip", () => {
  const mine = readFileSync(new URL("../my-teams.html", import.meta.url), "utf8");
  assert.match(mine, /<a href="\.\/my-teams\.html" aria-current="page" data-i18n="nav\.viewTeam">Team<\/a>/);
  // The page is titled for what it holds, now that it no longer sits under Teams.
  assert.match(mine, /<h1 data-i18n="myTeams\.viewMine">My teams<\/h1>/);
  assert.match(mine, /<script type="module" src="\.\/src\/ui\/my-teams-page\.js"><\/script>/);
  // Members are added and edited in the shared set editor, opened in a dialog.
  const controller = readFileSync(new URL("../src/ui/my-teams-page.js", import.meta.url), "utf8");
  assert.match(controller, /mountSetEditor\(document\.querySelector\("#my-teams-set-editor"\)/);
  assert.match(controller, /classList\.add\("editor-dialog"\)/);
  for (const id of ["my-teams-list", "my-teams-members", "my-teams-dialog", "my-teams-paste", "my-teams-add", "my-teams-set-editor"]) {
    assert.match(mine, new RegExp(`id="${id}"`), id);
  }
  const battle = readFileSync(new URL("../battle.html", import.meta.url), "utf8");
  assert.ok(battle.indexOf('class="battle-team-strip"') < battle.indexOf('class="battle-pairing"'));
  for (const id of ["battle-team-select", "battle-team-members", "battle-team-save", "battle-foe-team-select", "battle-foe-team-members", "battle-foe-team-save"]) {
    assert.match(battle, new RegExp(`id="${id}"`), id);
  }
  // One row per side: your team from My teams, their team from Saved teams, on both views.
  for (const [page, controller, own, foe] of [
    ["battle.html", "battle-page.js", "attacker", "defender"],
    ["battle-2v2.html", "battle-2v2-page.js", "own", "foe"],
  ]) {
    const html = readFileSync(new URL(`../${page}`, import.meta.url), "utf8");
    const strip = html.match(/<section class="battle-team-strip"[\s\S]*?<\/section>/)?.[0] ?? "";
    assert.deepEqual([...strip.matchAll(/class="battle-team-row" data-side="([^"]+)"/g)].map(([, side]) => side), [own, foe], page);
    assert.deepEqual([...strip.matchAll(/class="battle-team-manage" href="([^"]+)"/g)].map(([, href]) => href), ["./my-teams.html", "./saved-teams.html"], page);
    assert.doesNotMatch(strip, /battle-team-target/, page);
    const source = readFileSync(new URL(`../src/ui/${controller}`, import.meta.url), "utf8");
    assert.match(source, /lists: \{ mine: myTeamStore, saved: savedTeamStore \}/, controller);
    assert.match(source, new RegExp(`startLists: \\{ ${own}: "mine", ${foe}: "saved" \\}`), controller);
  }
});

test("matchups page exposes the overview, one filtered results list and the turn grid", () => {
  const html = readFileSync(new URL("../matchups.html", import.meta.url), "utf8");
  for (const id of ["matchups-grid", "matchups-list", "matchups-outcome-filter", "matchups-outcome-select", "matchups-opponent-search", "matchups-share-legend", "matchups-showing"]) {
    assert.match(html, new RegExp(`id="${id}"`), id);
  }
  for (const key of ["matchups.overview", "matchups.koRace", "matchups.methodText"]) {
    assert.match(html, new RegExp(`data-i18n="${key.replace(".", "\\.")}"`), key);
  }
  assert.match(html, /<caption class="visually-hidden" data-i18n="matchups\.gridCaption">/);
  assert.match(html, /<select id="matchups-speed-mode">/);
  const overview = html.match(/<section id="matchups-overview"[\s\S]*?<\/section>/)?.[0] ?? "";
  assert.match(overview, /id="matchups-grid-view"[^>]*>/);
  assert.doesNotMatch(overview, /id="matchups-grid-view"[^>]*hidden/);
  assert.ok(overview.indexOf('id="matchups-share-note"') < overview.indexOf('id="matchups-grid-view"'));
  assert.doesNotMatch(html, /data-matchups-view/);
});

test("Matchups opens the set comparison and the comparison edits in the shared editor dialog", () => {
  const matchups = readFileSync(new URL("../matchups.html", import.meta.url), "utf8");
  const compare = readFileSync(new URL("../compare.html", import.meta.url), "utf8");
  const controller = readFileSync(new URL("../src/ui/compare-page.js", import.meta.url), "utf8");
  const battle = readFileSync(new URL("../src/ui/battle-page.js", import.meta.url), "utf8");
  // Matchups and Compare sets are neighbouring views of My team; each marks itself current.
  for (const [html, current] of [[matchups, "matchups"], [compare, "compare"]]) {
    assert.match(html, new RegExp(`href="\\./${current}\\.html" aria-current="page"`));
  }
  for (const id of ["compare-set-editor", "compare-variant-list", "compare-selected", "compare-summary-counts", "compare-matrix-body", "compare-filter"]) {
    assert.match(compare, new RegExp(`id="${id}"`));
  }
  assert.match(controller, /mountSetEditor\(document\.querySelector\("#compare-set-editor"\)/);
  assert.match(controller, /media: "\(min-width: 0px\)"/);
  assert.match(controller, /classList\.add\("editor-dialog"\)/);
  assert.match(battle, /classList\.add\("editor-dialog"\)/);
  assert.match(controller, /watchActiveSet\(refreshFromActiveSet\)/);
  // The pin is its own button beside the card's select button, never nested inside it.
  assert.match(controller, /card\.append\(main, pinButton\)/);
});

test("matchups page keeps the method behind a disclosure and the set editor in one region", () => {
  const html = readFileSync(new URL("../matchups.html", import.meta.url), "utf8");
  assert.match(html, /<section id="matchups-editor" class="matchups-editor workspace-sidebar"/);
  assert.match(html, /href="#matchups-overview"/);
  assert.match(html, /<details class="matchups-environment">/);
  assert.match(html, /<details class="matchups-method">\s*<summary data-i18n="matchups\.method">/);
  assert.match(html, /<div id="matchups-set-editor"><\/div>/);
  const editor = readFileSync(new URL("../src/ui/set-editor.js", import.meta.url), "utf8");
  assert.match(editor, /id="\$\{id\("sp-total"\)\}"[^>]+aria-live="polite"/);
  assert.match(html, /id="matchups-summary-card"/);
  assert.ok(html.indexOf("matchups.methodText") < html.indexOf('id="matchups-results"'), "method sits with the overview");
});

test("matchups page tabs pair each tab with its panel", () => {
  const html = readFileSync(new URL("../matchups.html", import.meta.url), "utf8");
  for (const tab of ["common", "beyond"]) {
    assert.match(html, new RegExp(`id="matchups-tab-${tab}"[^>]+role="tab"[^>]+aria-controls="matchups-${tab}-panel"`), tab);
    assert.match(html, new RegExp(`id="matchups-${tab}-panel"[^>]+role="tabpanel"[^>]+aria-labelledby="matchups-tab-${tab}"`), tab);
  }
  assert.match(html, /id="matchups-beyond-panel"[^>]+hidden>/);
  // Tab labels follow the Top N control, so they are set by the page, not data-i18n.
  assert.match(html, /id="matchups-tab-common-label"/);
  assert.match(html, /id="matchups-tab-beyond-label"/);
  for (const [key, en, zh] of [["matchups.topTab", "Top 100", "前 100 名"], ["matchups.beyondTab", "Beyond top 100", "前 100 名之外"]]) {
    assert.equal(tFor("en", key, { count: 100 }), en);
    assert.equal(tFor("zh-TW", key, { count: 100 }), zh);
  }
});

test("matchups page splits beyond-the-usual-sets into popular and rarely used Pokémon", () => {
  const html = readFileSync(new URL("../matchups.html", import.meta.url), "utf8");
  const section = html.match(/<section id="matchups-beyond-panel"[\s\S]*?<\/section>/)?.[0] ?? "";
  assert.match(section, /id="matchups-uncommon-heading"/);
  assert.ok(section.indexOf('id="matchups-uncommon"') < section.indexOf('id="matchups-niche"'), "popular before rarely used");
  assert.match(section, /<details id="matchups-niche-repeats" class="matchups-repeats" hidden>/);
  assert.match(section, /id="matchups-uncommon-status"[^>]+role="status"/);
});

test("set-editing pages name the editors and summary hosts the phone sheets use", () => {
  const read = (page) => readFileSync(new URL(`../${page}`, import.meta.url), "utf8");
  const matchups = read("matchups.html");
  assert.match(matchups, /id="matchups-editor"/);
  assert.match(matchups, /id="matchups-summary-card"/);
  const builder = read("builder.html");
  assert.match(builder, /id="builder-editor"/);
  assert.match(builder, /id="builder-summary-card"/);
  const battle = read("battle.html");
  for (const id of ["attacker-editor", "defender-editor", "field-editor", "attacker-summary-card", "defender-summary-card", "field-summary-card"]) {
    assert.match(battle, new RegExp(`id="${id}"`), id);
  }
  for (const [page, controller] of [["matchups.html", "matchups-page"], ["builder.html", "builder-page"], ["battle.html", "battle-page"], ["speed.html", "speed-page"]]) {
    const source = readFileSync(new URL(`../src/ui/${controller}.js`, import.meta.url), "utf8");
    assert.match(source, /mountSetSheet\(/, page);
    // Battle has no phone edit bar: each card has Edit set and the field strip has Edit, and
    // its Your side | Their side tabs switch the results (as on 2v2).
    if (controller === "battle-page") assert.doesNotMatch(source, /mountSheetBar\(/, page);
    else assert.match(source, /mountSheetBar\(/, page);
  }
});

test("sidebar routes use the shared Matchups workspace", () => {
  const read = (page) => readFileSync(new URL(`../${page}`, import.meta.url), "utf8");
  for (const page of ["moves.html", "builder.html", "matchups.html", "speed.html", "teams.html"]) {
    const html = read(page);
    assert.match(html, /class="workspace[ "]/, page);
    assert.match(html, /<div class="workspace-intro">\s*<h1/, page);
    assert.match(html, /class="[^"]*workspace-sidebar[^"]*"/, page);
    assert.match(html, /<div class="workspace-content">/, page);
    assert.doesNotMatch(html, /class="page-intro"/, page);
  }
  const lookup = read("index.html");
  assert.match(lookup, /class="search-panel workspace-sidebar"/);
  assert.match(lookup, /class="tool-page workspace-content"/);
});

test("battle shows both set summaries and shared field before full-width results", () => {
  const read = (page) => readFileSync(new URL(`../${page}`, import.meta.url), "utf8");
  const battle = read("battle.html");
  const controller = () => read("src/ui/battle-page.js");
  assert.match(battle, /class="battle-workspace[ "]/);
  assert.doesNotMatch(battle, /name="battle-side"/);
  const ordered = ["attacker-summary-card", "defender-summary-card", "field-summary-card", "damage-list"];
  for (let index = 1; index < ordered.length; index++) {
    assert.ok(battle.indexOf(`id="${ordered[index - 1]}"`) < battle.indexOf(`id="${ordered[index]}"`));
  }
  assert.match(battle, /id="attacker-editor"/);
  assert.match(battle, /id="defender-editor"/);
  assert.match(battle, /id="field-editor"/);
  // Each card is a build sheet (build-sheet.js) at every width, the same as on 2v2.
  assert.match(battle, /id="attacker-build" class="battle-set-build"/);
  assert.match(battle, /id="defender-build" class="battle-set-build"/);
  assert.match(read("battle-2v2.html"), /class="battle-set-build" id="turn-ownLeft-build"/);
  assert.match(controller(), /preview\.build\.replaceChildren\(buildFacts\(state\), spStrip\(state\)\)/);
  assert.match(battle, /id="field-conditions-preview"/);
  // No derived Speed on the cards: they show only what Edit set changes (owner, 2026-12-10).
  assert.doesNotMatch(battle, /data-i18n="label.speed"/);
  const controllerText = controller();
  assert.match(controllerText, /media: "\(min-width: 0px\)"/);
  // Results columns name the direction (attacker → defender) instead of a generic side label.
  assert.match(controllerText, /t\("battle\.damageDirection"/);
});

test("the set sheet breakpoint matches the stylesheet", async () => {
  const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");
  const source = readFileSync(new URL("../src/ui/set-sheet.js", import.meta.url), "utf8");
  const query = source.match(/SHEET_MEDIA_QUERY = "([^"]+)"/)?.[1];
  assert.equal(query, "(max-width: 720px)");
  const sheetSection = css.slice(css.indexOf("/* ---------- Set sheet (phones) ---------- */"));
  assert.ok(sheetSection.includes(`@media ${query}`), "the sheet CSS uses the same breakpoint");
});

test("Speed Tiers reuses the shared set editor's slot layout for the set it owns", () => {
  const html = readFileSync(new URL("../speed.html", import.meta.url), "utf8");
  const panel = html.match(/aria-label="Your Speed settings">([\s\S]*?)<\/section>/)?.[1] ?? "";
  const editor = readFileSync(new URL("../src/ui/set-editor.js", import.meta.url), "utf8");

  // Same slot order and classes as mountSetEditor: Pokémon with sprite, the ability/item/nature grid, stat row.
  const slots = ["set-editor-pokemon", "set-editor-sprite", "set-editor-fields", "set-editor-field", "set-editor-stats"];
  const positions = slots.map((slot) => panel.indexOf(`class="${slot}"`));
  assert.ok(positions.every((position) => position >= 0), `missing slot in ${JSON.stringify(positions)}`);
  assert.deepEqual([...positions].sort((a, b) => a - b), positions);
  for (const slot of slots) assert.match(editor, new RegExp(`class="${slot}"`));
  assert.match(panel, /<span>Stat<\/span><span>Base<\/span><span>SP<\/span><span>Stage<\/span><span>Final<\/span>/);
  assert.match(panel, /class="set-editor-stat-row"[\s\S]*id="speed-sp"[\s\S]*id="speed-user-stage"[\s\S]*id="speed-user-final"/);
  assert.match(panel, /data-i18n="matchups\.yourSet">Your set</);
  assert.doesNotMatch(html, /speed-spread-controls/);
});

test("Speed Tiers shows localized ability and item names", () => {
  const source = readFileSync(new URL("../src/ui/speed-page.js", import.meta.url), "utf8");

  assert.match(source, /abilityOptionElements\(user\.pokemon, catalogs\.abilityLookup\)/);
  assert.match(source, /t\("speed\.abilityActive", \{ ability: localizedName\(user\.ability\) \}\)/);
  assert.match(source, /catalogName\(entry\.ability, catalogs\.abilityLookup\)/);
  assert.match(source, /catalogName\(entry\.item, catalogs\.itemLookup\)/);
  assert.doesNotMatch(source, /(?:ability|item)\?*\.name \?\?/);
});

test("speed tier table combines each Pokémon with its set and omits the stage column", () => {
  const html = readFileSync(new URL("../speed.html", import.meta.url), "utf8");
  const header = html.match(/<div class="speed-axis-header"[^>]*>([\s\S]*?)<\/div>/)?.[1] ?? "";

  assert.deepEqual(
    [...header.matchAll(/<span>([^<]+)<\/span>/g)].map(([, label]) => label),
    ["Spe", "Pokémon / set", "Breakpoint"],
  );
  assert.doesNotMatch(header, />Preset</);
  assert.doesNotMatch(header, />Stage</);
});

test("speed tier colors keep their labels in the preset legend, not each table chip", () => {
  const html = readFileSync(new URL("../speed.html", import.meta.url), "utf8");
  const source = readFileSync(new URL("../src/ui/speed-page.js", import.meta.url), "utf8");

  for (const label of ["Max", "Fast", "Neutral", "Slow"]) {
    assert.match(html, new RegExp(`speed-preset-dot[^>]*><\\/span>${label}<\\/label>`));
  }
  assert.doesNotMatch(source, /presetLabel\.textContent/);
});

test("speed tier rings the colored dot for the likely preset and explains the ring", () => {
  const html = readFileSync(new URL("../speed.html", import.meta.url), "utf8");
  const source = readFileSync(new URL("../src/ui/speed-page.js", import.meta.url), "utf8");
  const styles = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");

  assert.match(html, /speed-preset-dot speed-preset-fast speed-preset-likely/);
  assert.match(html, />Ring marks likely preset</);
  assert.match(source, /entry\.likely \? " speed-preset-likely" : ""/);
  assert.doesNotMatch(source, /●/);
  assert.match(styles, /\.speed-preset-likely\s*\{[^}]*outline:/s);
});

test("speed tier source-backed chips collapse complete details behind native controls", () => {
  const source = readFileSync(new URL("../src/ui/speed-page.js", import.meta.url), "utf8");
  const styles = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");

  assert.match(source, /const sourceBacked = entry\.source === "NCP" \|\| entry\.source === "Limitless";/);
  assert.match(source, /document\.createElement\(sourceBacked \? "button" : "span"\)/);
  assert.match(source, /chip\.type = "button"/);
  assert.match(source, /chip\.className = `speed-axis-entry\$\{entry\.isUser \? " user" : ""\}\$\{sourceBacked \? " expandable" : ""\}`/);
  assert.match(source, /chip\.setAttribute\("aria-expanded", "false"\)/);
  assert.match(source, /details\.hidden = sourceBacked/);
  assert.match(source, /chip\.addEventListener\("click"/);
  assert.match(source, /details\.hidden = expanded/);
  assert.match(source, /chip\.setAttribute\("aria-expanded", String\(!expanded\)\)/);
  assert.match(styles, /\.speed-axis-entry\.expandable/);
  assert.match(styles, /\.speed-axis-entry\.expandable\s*\{[^}]*font-family: inherit;/s);
  assert.doesNotMatch(styles, /\.speed-axis-entry\.expandable\s*\{[^}]*font:\s*inherit;/s);
  assert.match(styles, /\.speed-axis-entry\.expandable\[aria-expanded="true"\]/);
  assert.match(styles, /overflow-wrap: anywhere/);
});

test("builder and speed tiers offer the same popular-threat dropdown choices", () => {
  const builderHtml = readFileSync(new URL("../builder.html", import.meta.url), "utf8");
  const speedHtml = readFileSync(new URL("../speed.html", import.meta.url), "utf8");
  const optionValues = (html, id) => {
    const select = html.match(new RegExp(`<select id="${id}"[^>]*>([\\s\\S]*?)<\\/select>`))?.[1] ?? "";
    return [...select.matchAll(/<option value="(\d+)"[^>]*>/g)].map(([, value]) => Number(value));
  };

  assert.deepEqual(optionValues(builderHtml, "builder-threat-count"), [10, 20, 30, 40, 50]);
  assert.deepEqual(optionValues(speedHtml, "speed-popular-count"), [10, 20, 30, 40, 50]);
});

test("comboboxes without a list id get unique option ids, aria-controls, and no stale options", () => {
  class FakeTarget {
    constructor() {
      this.attributes = new Map();
      this.listeners = new Map();
      this.children = [];
      this.hidden = true;
      this.id = "";
      this.value = "";
    }
    addEventListener(type, listener) {
      const listeners = this.listeners.get(type) ?? new Set();
      listeners.add(listener);
      this.listeners.set(type, listeners);
    }
    removeEventListener(type, listener) { this.listeners.get(type)?.delete(listener); }
    dispatch(type, event = { target: this }) {
      for (const listener of this.listeners.get(type) ?? []) listener(event);
    }
    setAttribute(name, value) { this.attributes.set(name, String(value)); }
    removeAttribute(name) { this.attributes.delete(name); }
    contains(target) { return target === this || this.children.includes(target); }
    append(...children) { this.children.push(...children); }
    replaceChildren(...children) { this.children = children; }
    focus() { globalThis.document.activeElement = this; }
    querySelectorAll(selector) {
      return selector === ".search-result" ? this.children.filter((child) => child.className === "search-result") : [];
    }
  }

  const previousDocument = globalThis.document;
  const fakeDocument = new FakeTarget();
  fakeDocument.createElement = () => new FakeTarget();
  globalThis.document = fakeDocument;
  try {
    const pickers = [0, 1].map(() => {
      const input = new FakeTarget();
      const results = new FakeTarget();
      attachCombobox({
        input,
        resultsEl: results,
        getMatches: () => ["Earthquake", "Rock Slide"],
        onSelect: () => {},
        renderRow: () => Object.assign(new FakeTarget(), { className: "search-result" }),
      });
      return { input, results };
    });
    const [first, second] = pickers;
    assert.ok(first.results.id);
    assert.notEqual(first.results.id, second.results.id);
    for (const { input, results } of pickers) {
      assert.equal(input.attributes.get("aria-controls"), results.id);
      assert.equal(input.attributes.get("aria-expanded"), "false");
    }

    first.input.value = "e";
    first.input.dispatch("input");
    second.input.value = "e";
    second.input.dispatch("input");
    const firstIds = first.results.children.map(({ id }) => id);
    const secondIds = second.results.children.map(({ id }) => id);
    assert.equal(firstIds.length, 2);
    assert.equal(new Set([...firstIds, ...secondIds]).size, 4, "option ids are unique across pickers");
    assert.equal(first.input.attributes.get("aria-expanded"), "true");

    first.input.dispatch("keydown", { key: "ArrowDown", preventDefault() {} });
    assert.equal(first.input.attributes.get("aria-activedescendant"), firstIds[0]);
    first.input.dispatch("keydown", { key: "Escape", preventDefault() {} });
    assert.equal(first.results.hidden, true);
    assert.equal(first.results.children.length, 0, "a closed list keeps no stale options");
    assert.equal(first.input.attributes.has("aria-activedescendant"), false);
    assert.equal(first.input.attributes.get("aria-expanded"), "false");
  } finally {
    globalThis.document = previousDocument;
  }
});

test("a ?pokemon= hand-off is consumed once and an unknown id is reported, not ignored", () => {
  const previous = { location: globalThis.location, history: globalThis.history };
  const replaced = [];
  globalThis.location = {
    href: "http://127.0.0.1:4173/builder.html?pokemon=amoonguss&tab=break#bulk",
    search: "?pokemon=amoonguss&tab=break",
  };
  globalThis.history = { state: null, replaceState: (_state, _title, url) => replaced.push(url) };
  try {
    assert.equal(consumeQueryParam("pokemon"), "amoonguss");
    assert.deepEqual(replaced, ["/builder.html?tab=break#bulk"]);
    globalThis.location = { href: "http://127.0.0.1:4173/builder.html", search: "" };
    assert.equal(consumeQueryParam("pokemon"), null);
    assert.equal(replaced.length, 1, "no history update without the parameter");
  } finally {
    globalThis.location = previous.location;
    globalThis.history = previous.history;
  }

  const catalogs = { pokemon: { length: 358 }, abilities: { length: 317 }, moves: { length: 515 } };
  const locale = getLocale();
  try {
    setLocale("en", { persist: false });
    assert.equal(requestedPokemonStatus(catalogs, "amoonguss"), "No Champions-legal Pokémon matches “amoonguss”.");
    assert.equal(requestedPokemonStatus(catalogs), tFor("en", "catalog.loaded", { pokemon: 358, abilities: 317, moves: 515 }));
    setLocale("zh-TW", { persist: false });
    assert.equal(requestedPokemonStatus(catalogs, "amoonguss"), "Champions 圖鑑中沒有符合「amoonguss」的寶可夢。");
  } finally {
    setLocale(locale, { persist: false });
  }
});

test("Builder and Matchups edit the set with the same shared editor", () => {
  const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
  const editor = read("src/ui/set-editor.js");
  for (const [page, controller, prefix] of [["builder.html", "builder-page", "builder"], ["matchups.html", "matchups-page", "matchups"]]) {
    const html = read(page);
    assert.match(html, new RegExp(`<section id="${prefix}-editor"[^>]+aria-labelledby="${prefix}-set-heading"`), page);
    assert.match(html, new RegExp(`<div id="${prefix}-set-editor"></div>`), page);
    const source = read(`src/ui/${controller}.js`);
    assert.match(source, new RegExp(`mountSetEditor\\(document\\.querySelector\\("#${prefix}-set-editor"\\), \\{\\s*prefix: "${prefix}"`), controller);
    assert.doesNotMatch(source, /moveSlotCombobox|critToggleButton/, controller);
  }
  // Sprite beside the search, no nature summary beside the heading, Stat/Base/SP/Stage/Final,
  // and each move slot led by its type mark (no slot number) with crit and condition controls.
  assert.match(editor, /class="set-editor-sprite"/);
  assert.doesNotMatch(editor, /builder\.summary/);
  assert.match(editor, /<span>Stat<\/span><span>Base<\/span><span>SP<\/span><span>Stage<\/span><span>Final<\/span>/);
  assert.match(editor, /row\.append\(icon, combobox\.element, crit\)/);
  assert.match(editor, /moveConditionSelect\(descriptor/);
});

test("Battle set cards, Teams and the shared set editor mark moves with the same round type icon", () => {
  const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
  assert.match(read("src/ui/components.js"), /export function moveTypeIcon\(move/);
  assert.match(read("src/ui/components.js"), /chip\.append\(moveTypeIcon\(move, \{ className: "move-chip-type" \}\), label\)/);
  assert.match(read("src/ui/battle-page.js"), /selectedDamageMoves\(side\)\.map\(\(\{ move \}\) => moveChip\(move\)\)/);
  assert.match(read("src/ui/battle-2v2-page.js"), /button\.append\(moveTypeIcon\(entry, \{ className: "move-chip-type" \}\), localizedName\(entry\)\)/);
  // Teams lists each submitted move with the same chip, keeping the raw name for unknown moves.
  assert.match(read("src/ui/teams-page.js"), /return moveChip\(entry, \{ label: entry \? localizedName\(entry\) : move \}\)/);
  // Its item shows the same sprite label as Lookup in the Item fact, with the details popup.
  assert.match(read("src/ui/teams-page.js"), /return entry \? itemTerm\(entry\) : value;/);
  assert.match(read("src/ui/teams-page.js"), /\[t\("label\.item"\), itemValue\(submitted\.item\)\]/);
  assert.match(read("src/ui/set-editor.js"), /const icon = moveTypeIcon\(selected\)/);
  // Game-style set previews: Battle's set card lists the four moves under its build sheet,
  // and Teams and Matchups' opponent set share the one-row setRow (Lookup's NCP sets add the build sheet).
  assert.match(read("battle.html"), /id="attacker-moves-preview" class="set-move-list battle-set-moves"/);
  for (const page of ["teams-page", "lookup-page", "matchups-page"]) {
    assert.match(read(`src/ui/${page}.js`), /setRow\(\{/);
  }
  assert.match(read("src/ui/components.js"), /spoken\.textContent = t\(direction === "up" \? "nature\.raises" : "nature\.lowers"\)/);
  // The Battle edit-set move slots lead with the type mark instead of "Move 1"…"Move 4".
  const battle = read("src/ui/battle-page.js");
  assert.match(battle, /const typeIcon = moveTypeIcon\(selectedMove\)/);
  assert.match(battle, /moveTypeIcon\(picked, \{ icon: typeIcon \}\)/);
  assert.match(battle, /row\.append\(typeIcon, combobox\.element\)/);
  assert.doesNotMatch(battle, /damage-move-number/);
});

test("Lookup lists Limitless teammates in the Battle profile and opens them in place", () => {
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const controller = readFileSync(new URL("../src/ui/lookup-page.js", import.meta.url), "utf8");
  const profile = html.match(/aria-labelledby="battle-profile-heading">([\s\S]*?)<\/section>\s*<section class="catalog-panel lookup-move-panel"/)?.[1] ?? "";

  assert.match(profile, /<section id="teammates-card" class="catalog-panel teammates-card" aria-labelledby="teammates-heading" hidden>/);
  assert.match(profile, /<h3 id="teammates-heading">Common teammates<\/h3>/);
  assert.match(profile, /<ol id="teammate-list" class="teammate-list"><\/ol>/);
  assert.match(controller, /commonTeammates\(selectedPokemon, pokemon, \{ limit: TEAMMATE_DISPLAY_LIMIT \}\)/);
  assert.match(controller, /button\.addEventListener\("click", \(\) => openTeammate\(teammate\.pokemon\)\)/);
  // The clicked row is replaced, so focus moves to the newly selected Pokémon's name.
  assert.match(controller, /function openTeammate\(entry\) \{\s*selectPokemon\(entry\);[\s\S]*?elements\.selectedName\.focus\(/);
});

test("headings take their size from a type role, and nested headings step down a role", () => {
  const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");
  const rule = (selector) => {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return css.match(new RegExp(`(?:^|\\n|,\\s*)${escaped}\\s*(?:,[^{]*)?\\{([^}]*)\\}`))?.[1] ?? "";
  };

  for (const role of ["page-title", "intro", "section-title", "subsection-title", "label", "supporting", "meta", "caption"]) {
    assert.match(css, new RegExp(`--type-${role}:`), `--type-${role} is defined`);
  }
  const roles = {
    ".workspace-intro h1": "page-title",
    ".battle-page-head h1": "page-title",
    ".compare-head h1": "page-title",
    ".panel-heading > h3": "section-title",
    ".lookup-section-heading h2": "section-title",
    ".set-editor-title": "section-title",
    ".matchups-heading": "section-title",
    ".compare-card-title": "section-title",
    ".battle-set-card .set-summary-text strong": "section-title",
    ".lookup-section .panel-heading > h3": "subsection-title",
    ".set-editor-subtitle": "subsection-title",
    ".matchups-subheading": "subsection-title",
    ".battle-side-title": "label",
    ".lookup-section-heading p": "supporting",
    ".panel-heading strong": "meta",
  };
  for (const [selector, role] of Object.entries(roles)) {
    assert.match(rule(selector), new RegExp(`font-size: var\\(--type-${role}\\)`), `${selector} uses --type-${role}`);
  }
  // Lookup once shrank its section titles below the panel titles inside them.
  assert.doesNotMatch(css, /\.lookup-page \.lookup-section-heading (?:h2|p)\s*\{[^}]*font-size/);
  assert.doesNotMatch(rule(".workspace-sidebar .panel-heading strong"), /font-size/);
});

test("battle lists NCP curated entries as whole sets in the Set picker, not as spreads", () => {
  const source = readFileSync(new URL("../src/ui/battle-page.js", import.meta.url), "utf8");
  assert.match(source, /function spreadOptionGroups\(usageSpreads\) \{/);
  assert.doesNotMatch(source, /optionElement\(set\.spreadName/);
  assert.match(source, /t\("battle\.ncpSpreadGroup"\),\s*ncpSets\.map\(\(set, index\)/);
  assert.match(source, /ncpSetPaste\(pokemonEntry, set\)/);
});

test("Lookup's NCP set rows open that set in Battle through the shared active set", () => {
  const source = readFileSync(new URL("../src/ui/lookup-page.js", import.meta.url), "utf8");
  assert.match(source, /title: ncpCalculatorLink\(set\),/);
  assert.match(source, /link\.href = `\.\/battle\.html\?left=\$\{encodeURIComponent\(entry\.id\)\}`/);
  assert.match(source, /activeSetStore\.writeSet\(ncpActiveSet\(entry, set, defaults\)\)/);
});

test("pages use the styled app dialogs instead of the browser's own prompt and confirm boxes", async () => {
  const { readdirSync } = await import("node:fs");
  const uiDir = new URL("../src/ui/", import.meta.url);
  for (const name of readdirSync(uiDir).filter((file) => file.endsWith(".js"))) {
    const source = readFileSync(new URL(name, uiDir), "utf8");
    assert.doesNotMatch(source, /\b(?:window|globalThis)\.(?:prompt|confirm|alert)\s*(?:\?\.)?\(/, name);
  }
});

test("My teams' member editor ids do not collide with the page's own ids", () => {
  const html = readFileSync(new URL("../my-teams.html", import.meta.url), "utf8");
  const source = readFileSync(new URL("../src/ui/my-teams-page.js", import.meta.url), "utf8");
  const editor = readFileSync(new URL("../src/ui/set-editor.js", import.meta.url), "utf8");
  const prefix = /mountSetEditor\([\s\S]*?prefix: "([^"]+)"/.exec(source)?.[1];
  assert.ok(prefix);
  const editorIds = [...editor.matchAll(/id\("([^"]+)"\)/g)].map((match) => `${prefix}-${match[1]}`);
  const pageIds = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]));
  assert.ok(editorIds.length > 5);
  assert.deepEqual(editorIds.filter((id) => pageIds.has(id)), []);
});

test("tournament teams copy and save through tournamentMemberPaste", () => {
  // The paste itself is tested on the pure helper in test/my-teams.test.js.
  const source = readFileSync(new URL("../src/ui/teams-page.js", import.meta.url), "utf8");
  assert.match(source, /submittedMemberPaste\(submitted, \{ megaForm: false \}\)/);
  assert.match(source, /return tournamentMemberPaste\(submitted, \{/);
});

test("My teams names the screenshot files it reads", () => {
  const source = readFileSync(new URL("../src/ui/my-teams-page.js", import.meta.url), "utf8");
  const html = readFileSync(new URL("../my-teams.html", import.meta.url), "utf8");
  assert.match(html, /<p id="my-teams-screens-files" class="my-teams-screens-status" data-i18n-skip><\/p>/);
  assert.match(source, /elements\.screensFiles\.textContent = t\("myTeams\.screensFiles"/);
});

test("My teams shows blurred example screenshots, with translated alt text", () => {
  const html = readFileSync(new URL("../my-teams.html", import.meta.url), "utf8");
  for (const screen of ["abilities", "stats"]) {
    assert.ok(existsSync(new URL(`../public/images/team-screens-example-${screen}.webp`, import.meta.url)));
    assert.match(html, new RegExp(`src="\\./public/images/team-screens-example-${screen}\\.webp"[^>]*loading="lazy"[^>]*data-i18n-alt=`));
  }
  const i18n = readFileSync(new URL("../src/i18n.js", import.meta.url), "utf8");
  assert.match(i18n, /const KEYED_ATTRIBUTES = \[[^\]]*"alt"\]/);
});

test("ability/item name buttons and radio labels meet the 24px target size", () => {
  const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");
  assert.match(css, /\.entry-term \{\n  display: inline;\n  margin: 0;\n  padding: 4px 0;/);
  assert.match(css, /\.radio-option \{\n  min-height: 32px;\n\}/);
  assert.match(css, /  \.inline-toggle,\n  \.radio-option \{\n    min-height: 44px;\n  \}/);
});

test("Speed Tiers stacks breakpoints at narrow widths and names the Trick Room order", () => {
  const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");
  const html = readFileSync(new URL("../speed.html", import.meta.url), "utf8");
  const source = readFileSync(new URL("../src/ui/speed-page.js", import.meta.url), "utf8");
  assert.match(css, /@container workspace \(max-width: 640px\) \{\n  \.speed-axis-header,\n  \.speed-axis-row \{\n    grid-template-columns: 48px minmax\(0, 1fr\);\n    min-width: 0;/);
  assert.match(html, /<p id="speed-axis-order" class="speed-axis-order" hidden><\/p>/);
  assert.match(source, /elements\.axisOrder\.hidden = !options\.trickRoom \|\| mode !== "battle";/);
});

test("Battle saves its field and restores it on load", () => {
  const source = readFileSync(new URL("../src/ui/battle-page.js", import.meta.url), "utf8");
  assert.match(source, /const FIELD_STORAGE_KEY = "pokecal\.battle\.field\.v1";/);
  assert.match(source, /let fieldState = fieldFromShare\(fieldStore\.read\(\)\.field\);/);
  assert.match(source, /function renderDamage\(\) \{\n(?:  .*\n)*?  persistField\(\);/);
  assert.match(source, /renderDamageShell\(\{ incoming, incomingSet \}\);\n(?:    \/\/.*\n)*    syncFieldInputs\(\);/);
});

test("Battle saves a share link's calc only after it renders", () => {
  // A link that broke the render used to be saved first, so every later load broke too.
  const source = readFileSync(new URL("../src/ui/battle-page.js", import.meta.url), "utf8");
  assert.match(source, /function persistField\(\) \{\n  if \(persistenceHeld\) return;/);
  assert.match(source, /function persistTeams\(\) \{\n  if \(persistenceHeld\) return;/);
  assert.match(source, /persistenceHeld = Boolean\(shared\);\n  let sharedMessage = shared \? placeSharedBattle\(shared\) : "";/);
  assert.match(source, /if \(shared && persistenceHeld\) \{\n    persistenceHeld = false;\n    persistTeams\(\);\n    persistField\(\);/);
  assert.match(source, /const storedState = sanitizeSideState\(savedState\);/);
  const turn = readFileSync(new URL("../src/ui/battle-2v2-page.js", import.meta.url), "utf8");
  assert.match(turn, /function update\(\) \{\n  normalizeActions\(\);\n(?:  \/\/.*\n)*  render\(\);\n  turnStore\.write/);
});

test("Battle's Reset all button clears the field and every member's conditions", () => {
  const html = readFileSync(new URL("../battle.html", import.meta.url), "utf8");
  const source = readFileSync(new URL("../src/ui/battle-page.js", import.meta.url), "utf8");
  assert.match(html, /<button id="battle-reset-all" class="icon-button" type="button" data-icon="reset" aria-label="Reset all"/);
  assert.match(source, /function resetAll\(\) \{\n  fieldState = fieldFromShare\(null\);\n  teams = resetTeamsConditions\(teams\);\n  persistTeams\(\);/);
  assert.match(source, /renderDamage\(\);\n  showFadingStatus\(t\("battle\.resetAllDone"\)\);\n\}/);
});

test("My teams' Save team follows readTeamPaste's canSave", () => {
  // The rule itself (junk text blocks Save, an empty paste doesn't) is tested on the pure
  // helper in test/my-teams.test.js.
  const source = readFileSync(new URL("../src/ui/my-teams-page.js", import.meta.url), "utf8");
  assert.match(source, /elements\.save\.disabled = !canSave;/);
  assert.match(source, /function saveDialog\(\) \{\n  if \(elements\.save\.disabled\) return;/);
  for (const locale of ["en", "zh-tw"]) {
    const text = readFileSync(new URL(`../src/locales/${locale}.js`, import.meta.url), "utf8");
    assert.match(text, /"myTeams\.parseNone":/);
  }
});

// docs/DECISIONS.md "Pages answer the player's first question first" (2026-12-26).
test("Battle states who moves first above the damage results", () => {
  const html = readFileSync(new URL("../battle.html", import.meta.url), "utf8");
  const panel = html.match(/<section class="catalog-panel battle-results-panel"[\s\S]*?<section class="set-paste-panel"/)?.[0] ?? "";
  const order = panel.indexOf('id="move-order"');
  assert.ok(order > 0, "the move order line is inside the results panel");
  assert.ok(order < panel.indexOf('class="turn-switch"'), "before the Your side | Their side tabs");
  assert.ok(order < panel.indexOf('id="damage-list"'), "before the result cards");
});

test("Battle shows a status move as a plain row with nothing to open, not as an unsupported result", () => {
  const source = readFileSync(new URL("../src/ui/battle-page.js", import.meta.url), "utf8");
  const styles = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");
  assert.match(source, /const isStatusMove = !damageResult\.supported && move\.category === "Status";/);
  assert.match(source, /document\.createElement\(isStatusMove \? "div" : "details"\)/);
  assert.match(source, /t\(isStatusMove \? "battle\.statusMove" : "battle\.unsupported"\)/);
  // The row is the heading alone; other unsupported moves keep their reason line.
  assert.match(source, /\} else if \(isStatusMove\) \{\s*card\.append\(heading\);\s*return card;\s*\} else \{[\s\S]*?formatDamageReason/);
  assert.match(styles, /\.damage-result-card\.is-status-move \{[^}]*background: var\(--surface-soft\)/);
  assert.equal(tFor("en", "battle.statusMove"), "Status move");
  assert.equal(tFor("zh-TW", "battle.statusMove"), "變化招式");
});

test("Battle's team strip drops its card frame while no team is saved, on both views", () => {
  const styles = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");
  const rule = styles.match(/\.battle-team-strip\.is-empty \{([^}]*)\}/)?.[1] ?? "";
  assert.match(rule, /border: 0/);
  assert.match(rule, /background: transparent/);
});

test("phones get a two-row header: brand with the language control, then one scrolling row of views", () => {
  const styles = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");
  const phone = styles.match(/@media \(max-width: 700px\) \{\s*main \{[\s\S]*?\n\}\n/)?.[0] ?? "";
  const navRule = phone.match(/\.lookup-header \.page-nav \{([^}]*)\}/)?.[1] ?? "";
  assert.match(navRule, /flex-wrap: nowrap/);
  assert.match(navRule, /overflow-x: auto/);
  // A mask on the row would hide the language control, which is positioned out of it.
  assert.doesNotMatch(navRule, /mask/);
  // Links stay a full touch target, and one reached by keyboard stops clear of the fade.
  assert.match(navRule, /scroll-padding-inline: 8px 40px/);
  assert.match(phone, /\.lookup-header \.page-nav a \{[^}]*min-width: 44px;[^}]*min-height: 44px;/);
  assert.match(phone, /\.lookup-header \.language-switch > span \{[^}]*clip-path: inset\(50%\)/);
  const wrapped = styles.match(/@media \(max-width: 1100px\) \{[\s\S]*?\n\}\n/)?.[0] ?? "";
  assert.match(wrapped, /\.lookup-header \.language-switch \{[^}]*position: absolute/);
  for (const page of ["index.html", "battle.html", "speed.html"]) {
    const html = readFileSync(new URL(`../${page}`, import.meta.url), "utf8");
    assert.match(html, /<select data-language-switch aria-label="Language">/, page);
  }
});

test("phone move cards put the numbers on one labeled line and drop an empty properties cell", () => {
  const styles = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");
  const components = readFileSync(new URL("../src/ui/components.js", import.meta.url), "utf8");
  assert.match(styles, /\.move-table \.numeric-cell::before \{[^}]*content: attr\(data-label\)/);
  assert.match(styles, /\.move-table \.move-property-cell\.is-empty \{\s*display: none;/);
  assert.match(styles, /\.move-table tbody tr \{\s*display: flex;\s*flex-wrap: wrap;/);
  assert.match(styles, /\.move-table \.effect-cell \{\s*flex-basis: 100%;/);
  // Desktop: the minimums that let all eight columns fit beside the sidebar at 1280px.
  assert.match(styles, /\n\.effect-cell \{\s*width: 36%;\s*min-width: 180px;/);
  assert.match(styles, /\n\.move-property-cell \{\s*min-width: 88px;/);
  assert.match(styles, /\n\.move-name-cell \{[^}]*min-width: 120px;/);
  assert.match(components, /"move-property-cell is-empty"/);
  for (const controller of ["moves-page.js", "lookup-page.js"]) {
    const source = readFileSync(new URL(`../src/ui/${controller}`, import.meta.url), "utf8");
    assert.match(source, /textCell\("", "move-category-cell", t\("label\.category"\)\)/, controller);
  }
});

test("Builder keeps its modelling notes behind How it works on both tabs", () => {
  const html = readFileSync(new URL("../builder.html", import.meta.url), "utf8");
  const notes = [...html.matchAll(/<details class="builder-method">\s*<summary data-i18n="matchups\.method">How it works<\/summary>\s*<p class="builder-assumption" data-i18n="(builder\.\w+)">/g)]
    .map(([, key]) => key);
  assert.deepEqual(notes, ["builder.bulkAssumption", "builder.breakAssumption"]);
});

test("Speed Tiers opens its axis on the player's tier and offers a way back to it", () => {
  const html = readFileSync(new URL("../speed.html", import.meta.url), "utf8");
  const source = readFileSync(new URL("../src/ui/speed-page.js", import.meta.url), "utf8");
  assert.match(html, /<button id="speed-jump-user" class="speed-jump-user" type="button" data-i18n="speed\.jumpToYours">/);
  assert.match(source, /if \(userTierKey !== lastUserTierKey\) revealUserTier\(\);/);
  assert.match(source, /wrap\.scrollTop = centeredScrollTop\(\{/);
  assert.match(source, /elements\.jumpToUser\.addEventListener\("click", revealUserTier\)/);
  // Only the axis box scrolls; scrollIntoView would move the page under the player.
  assert.doesNotMatch(source, /scrollIntoView/);
  assert.equal(tFor("zh-TW", "speed.jumpToYours"), "前往你的層級");
});
