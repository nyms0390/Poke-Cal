import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  WEB_CATALOG_NAMES,
  deriveWebCatalogs,
  selectChampionsCatalogs,
  serializeWebCatalog,
  stripGenerationHistory,
} from "../src/data/web-catalogs.js";
import { emptyVictoryRoadArchive } from "../src/data/victory-road-teams.js";
import { stageSite, versionHtmlAssets, versionSpecifiers } from "../scripts/stage-site.mjs";

const readPublic = (path) =>
  readFileSync(new URL(`../public/${path}`, import.meta.url), "utf8");

function committedFullCatalogs() {
  const [pokemon, abilities, moves, items, teams] = [
    "pokemon",
    "abilities",
    "moves",
    "items",
    "limitless-teams",
  ].map((name) => JSON.parse(readPublic(`${name}.json`)));
  const victoryRoadPath = new URL("../public/victory-road-teams.json", import.meta.url);
  const victoryRoadTeams = existsSync(victoryRoadPath)
    ? JSON.parse(readFileSync(victoryRoadPath, "utf8"))
    : emptyVictoryRoadArchive();
  return { pokemon, abilities, moves, items, teams, victoryRoadTeams };
}

test("committed public/web catalogs equal the derivation of the full catalogs", () => {
  const derived = deriveWebCatalogs(committedFullCatalogs());
  for (const name of WEB_CATALOG_NAMES) {
    assert.equal(
      readPublic(`web/${name}.json`),
      serializeWebCatalog(derived[name]),
      `public/web/${name}.json is stale; run npm run build-web-catalogs`,
    );
  }
});

test("the browser selection is idempotent on the slim catalogs", () => {
  const slim = Object.fromEntries(
    ["pokemon", "abilities", "moves", "items"].map((name) => [
      name,
      JSON.parse(readPublic(`web/${name}.json`)),
    ]),
  );
  assert.deepEqual(selectChampionsCatalogs(slim), slim);
});

test("keeps only Champions entries, Mega families, and referenced abilities", () => {
  const derived = deriveWebCatalogs({
    pokemon: [
      { id: "charizard", name: "Charizard", baseSpecies: "Charizard", abilities: ["Blaze"], champions: { legal: true } },
      { id: "charizardmegax", name: "Charizard-Mega-X", baseSpecies: "Charizard", abilities: ["Tough Claws"] },
      { id: "pikachu", name: "Pikachu", baseSpecies: "Pikachu", abilities: ["Static"], champions: { legal: false } },
    ],
    abilities: [
      { id: "blaze", name: "Blaze", champions: { legal: true }, gen5: { desc: "old" } },
      { id: "toughclaws", name: "Tough Claws", champions: { legal: false } },
      { id: "static", name: "Static", champions: { legal: false } },
    ],
    moves: [
      { id: "flamethrower", name: "Flamethrower", basePower: 90, champions: { legal: true }, gen4: { shortDesc: "x" }, gen7letsgo: {} },
      { id: "fakeout", name: "Fake Out", champions: { legal: false } },
    ],
    items: [{ id: "charizarditex", name: "Charizardite X", gen: 6, champions: { legal: true } }],
    teams: { tournaments: [] },
  });

  assert.deepEqual(derived.pokemon.map(({ id }) => id), ["charizard", "charizardmegax"]);
  assert.deepEqual(derived.abilities.map(({ id }) => id), ["blaze", "toughclaws"]);
  assert.equal("gen5" in derived.abilities[0], false);
  assert.deepEqual(derived.moves, [
    { id: "flamethrower", name: "Flamethrower", basePower: 90, champions: { legal: true } },
  ]);
  assert.equal(derived.items[0].gen, 6);
  assert.deepEqual(derived["limitless-teams"], { tournaments: [] });
});

test("strips only per-generation history keys", () => {
  const entry = { id: "a", gen: 3, gen8: {}, gen8bdsp: {}, generation: "keep", desc: "d" };
  assert.deepEqual(stripGenerationHistory(entry), { id: "a", gen: 3, generation: "keep", desc: "d" });
  const untouched = { id: "b" };
  assert.equal(stripGenerationHistory(untouched), untouched);
});

test("slim browser catalogs are minified and much smaller than the full catalogs", () => {
  const full = readPublic("pokemon.json");
  const slim = readPublic("web/pokemon.json");
  assert.equal(slim.includes("\n  "), false);
  assert.ok(slim.length < full.length / 2);
});

test("staged module and stylesheet URLs carry the deploy version", async () => {
  assert.equal(
    versionSpecifiers('import { t } from "../i18n.js";\nexport { a } from "./a.js";\nconst m = import("./b.js");\nimport "node:fs";', "abc"),
    'import { t } from "../i18n.js?v=abc";\nexport { a } from "./a.js?v=abc";\nconst m = import("./b.js?v=abc");\nimport "node:fs";',
  );
  assert.equal(
    versionHtmlAssets('<link rel="stylesheet" href="./src/styles.css" /><script type="module" src="./src/ui/battle-page.js"></script><a href="./battle.html">', "abc"),
    '<link rel="stylesheet" href="./src/styles.css?v=abc" /><script type="module" src="./src/ui/battle-page.js?v=abc"></script><a href="./battle.html">',
  );
  const out = await mkdtemp(join(tmpdir(), "pokecal-site-"));
  try {
    await stageSite({ out, version: "test123" });
    const i18n = readFileSync(join(out, "src", "i18n.js"), "utf8");
    assert.match(i18n, /from "\.\/locales\/en\.js\?v=test123"/);
    assert.doesNotMatch(i18n, /from "\.{1,2}\/[^"?]+\.js"/);
    assert.match(readFileSync(join(out, "battle-2v2.html"), "utf8"), /src="\.\/src\/ui\/battle-2v2-page\.js\?v=test123"/);
  } finally {
    await rm(out, { recursive: true, force: true });
  }
});

test("stages only the browser site for GitHub Pages", async () => {
  const out = await mkdtemp(join(tmpdir(), "pokecal-site-"));
  try {
    const { pages } = await stageSite({ out });
    assert.deepEqual(pages, [
      "accuracy.html",
      "battle-2v2.html",
      "battle.html",
      "builder.html",
      "compare.html",
      "index.html",
      "items.html",
      "matchups.html",
      "moves.html",
      "my-teams.html",
      "saved-teams.html",
      "speed.html",
      "teams.html",
    ]);
    const top = (await readdir(out)).sort();
    assert.deepEqual(top, [".nojekyll", "THIRD_PARTY_NOTICES.md", ...pages, "manifest.webmanifest", "public", "src", "sw.js"].sort());
    assert.deepEqual((await readdir(join(out, "public"))).sort(), ["app", "fonts", "icons", "images", "web"]);
    assert.deepEqual(
      (await readdir(join(out, "public", "web"))).sort(),
      WEB_CATALOG_NAMES.map((name) => `${name}.json`).sort(),
    );
    assert.ok(existsSync(join(out, "src", "ui", "lookup-page.js")));
    assert.ok(existsSync(join(out, "public", "icons", "types", "fire.png")));
    assert.ok(existsSync(join(out, "public", "images", "team-screens-example-stats.webp")));
    assert.deepEqual((await readdir(join(out, "public", "fonts"))).sort(), ["OFL.txt", "pokecal-names.woff2"]);
    assert.equal(existsSync(join(out, "public", "icons", "README.md")), false);
    assert.equal(existsSync(join(out, "public", "pokemon.json")), false);
  } finally {
    await rm(out, { recursive: true, force: true });
  }
});
