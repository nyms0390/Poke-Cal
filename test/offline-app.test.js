import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

import { buildServiceWorker, stageSite } from "../scripts/stage-site.mjs";
import { EN_MESSAGES } from "../src/locales/en.js";
import { ZH_TW_MESSAGES } from "../src/locales/zh-tw.js";
import {
  isIosDevice,
  isStandalone,
  shouldShowInstallHint,
  spriteUrlsToCache,
} from "../src/ui/offline-app.js";

const root = fileURLToPath(new URL("../", import.meta.url));
const pages = readdirSync(root).filter((name) => name.endsWith(".html")).sort();
const workerSource = readFileSync(join(root, "src", "service-worker.js"), "utf8");

// The service worker's helpers, run as the classic script it is (no `self`, so no listeners).
function workerHelpers(source = workerSource) {
  const context = vm.createContext({ URL });
  // Top-level consts are not context properties, so expose the ones the tests read.
  vm.runInContext(`${source}\nthis.constants = { VERSION, PRECACHE, APP_CACHE };`, context);
  return { ...context.constants, requestKind: context.requestKind, appCacheKey: context.appCacheKey };
}

test("every page links the manifest and icons and starts the offline app", () => {
  for (const page of pages) {
    const html = readFileSync(join(root, page), "utf8");
    assert.match(html, /<link rel="manifest" href="\.\/manifest\.webmanifest" \/>/, page);
    assert.match(html, /<link rel="apple-touch-icon" href="\.\/public\/app\/apple-touch-icon\.png" \/>/, page);
    assert.match(html, /<link rel="icon" href="\.\/public\/app\/favicon-32\.png"/, page);
    assert.match(html, /<script type="module" src="\.\/src\/ui\/offline-app\.js"><\/script>/, page);
  }
});

test("the manifest installs the site root as a standalone app with existing icons", () => {
  const manifest = JSON.parse(readFileSync(join(root, "manifest.webmanifest"), "utf8"));
  assert.equal(manifest.name, "PokéCal");
  assert.equal(manifest.start_url, "./index.html");
  assert.equal(manifest.scope, "./");
  assert.equal(manifest.display, "standalone");
  const purposes = new Set(manifest.icons.map((icon) => icon.purpose));
  assert.ok(purposes.has("any") && purposes.has("maskable"));
  for (const icon of manifest.icons) assert.ok(existsSync(join(root, icon.src)), icon.src);
  for (const size of ["192x192", "512x512"]) assert.ok(manifest.icons.some((icon) => icon.sizes === size), size);
});

test("stage-site writes sw.js that precaches every staged file of this deploy", async () => {
  const out = await mkdtemp(join(tmpdir(), "pokecal-sw-"));
  try {
    await stageSite({ out, version: "abc123" });
    const worker = workerHelpers(await readFile(join(out, "sw.js"), "utf8"));
    assert.equal(worker.VERSION, "abc123");
    assert.equal(worker.APP_CACHE, "pokecal-app-abc123");
    const precache = [...worker.PRECACHE];
    assert.deepEqual(precache, [...precache].sort());
    for (const path of precache) assert.ok(existsSync(join(out, path)), path);
    for (const path of [
      ...pages,
      "manifest.webmanifest",
      "src/styles.css",
      "src/ui/offline-app.js",
      "src/ui/battle-page.js",
      "public/web/pokemon.json",
      "public/app/icon-512.png",
      "public/fonts/pokecal-names.woff2",
    ]) {
      assert.ok(precache.includes(path), `${path} is precached`);
    }
    assert.equal(precache.includes("sw.js"), false);
    assert.equal(precache.some((path) => path.startsWith(".")), false);
    assert.equal(existsSync(join(out, "src", "service-worker.js")), false);
  } finally {
    await rm(out, { recursive: true, force: true });
  }
});

test("buildServiceWorker refuses a worker without its placeholders", () => {
  assert.throws(() => buildServiceWorker("const VERSION = 1;", { version: "x", files: [] }), /placeholder/);
});

test("the service worker answers app files from its cache and sprite-host images from the image cache", () => {
  const { requestKind } = workerHelpers();
  const scope = "https://nyms0390.github.io/Poke-Cal/";
  const get = (url) => ({ method: "GET", url });
  assert.equal(requestKind(get(`${scope}battle.html`), scope), "app");
  assert.equal(requestKind(get(`${scope}src/ui/battle-page.js?v=abc`), scope), "app");
  assert.equal(requestKind(get(`${scope}public/web/pokemon.json`), scope), "app");
  assert.equal(requestKind({ method: "POST", url: `${scope}battle.html` }, scope), "");
  assert.equal(requestKind(get("https://nyms0390.github.io/other-site/index.html"), scope), "");
  assert.equal(requestKind(get("https://play.pokemonshowdown.com/sprites/gen5/garchomp.png"), scope), "image");
  assert.equal(requestKind(get("https://play.pokemonshowdown.com/sprites/ani/garchomp.gif"), scope), "image");
  assert.equal(
    requestKind(get("https://play.pokemonshowdown.com/sprites/itemicons-sheet.png?v1"), scope),
    "image",
  );
  assert.equal(
    requestKind(get("https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/home/445.png"), scope),
    "image",
  );
  assert.equal(requestKind(get("https://pokeapi.co/api/v2/pokemon/445"), scope), "");
});

test("the service worker ignores the deploy's ?v= query and serves the scope root as index.html", () => {
  const { appCacheKey } = workerHelpers();
  const scope = "https://nyms0390.github.io/Poke-Cal/";
  assert.equal(appCacheKey(`${scope}src/i18n.js?v=abc`, scope), `${scope}src/i18n.js`);
  assert.equal(appCacheKey(scope, scope), `${scope}index.html`);
  assert.equal(appCacheKey(`${scope}?lang=zh`, scope), `${scope}index.html`);
  assert.equal(appCacheKey(`${scope}battle.html#calc=2.abc`, scope), `${scope}battle.html`);
});

test("the Home Screen hint shows only on iPhone and iPad outside the installed app until dismissed", () => {
  const iphone = { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X)", platform: "iPhone" };
  const ipad = { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", platform: "MacIntel", maxTouchPoints: 5 };
  const mac = { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", platform: "MacIntel", maxTouchPoints: 0 };
  const android = { userAgent: "Mozilla/5.0 (Linux; Android 15; Pixel 9)", platform: "Linux armv8l", maxTouchPoints: 5 };
  assert.equal(isIosDevice(iphone), true);
  assert.equal(isIosDevice(ipad), true);
  assert.equal(isIosDevice(mac), false);
  assert.equal(isIosDevice(android), false);
  assert.equal(shouldShowInstallHint({ ios: true, standalone: false, dismissed: false }), true);
  assert.equal(shouldShowInstallHint({ ios: true, standalone: true, dismissed: false }), false);
  assert.equal(shouldShowInstallHint({ ios: true, standalone: false, dismissed: true }), false);
  assert.equal(shouldShowInstallHint({ ios: false, standalone: false, dismissed: false }), false);
});

test("standalone detection reads iOS's navigator.standalone and the display-mode query", () => {
  assert.equal(isStandalone({ navigator: { standalone: true } }), true);
  assert.equal(isStandalone({ navigator: {}, matchMedia: () => ({ matches: true }) }), true);
  assert.equal(isStandalone({ navigator: {}, matchMedia: () => ({ matches: false }) }), false);
  assert.equal(isStandalone({ navigator: {} }), false);
});

test("the sprites cached for offline use are each Pokémon's gen5 sprite, once", () => {
  const pokemon = [
    { id: "garchomp", name: "Garchomp" },
    { id: "garchomp", name: "Garchomp" },
    { id: "charizardmegax", name: "Charizard-Mega-X", baseSpecies: "Charizard" },
  ];
  assert.deepEqual(spriteUrlsToCache(pokemon), [
    "https://play.pokemonshowdown.com/sprites/gen5/garchomp.png",
    "https://play.pokemonshowdown.com/sprites/gen5/charizard-megax.png",
  ]);
  assert.deepEqual(spriteUrlsToCache(null), []);
});

test("the offline app's notices are translated", () => {
  for (const key of ["app.updateReady", "app.reload", "app.installHint", "app.dismiss"]) {
    assert.equal(typeof EN_MESSAGES[key], "string", key);
    assert.notEqual(ZH_TW_MESSAGES[key], EN_MESSAGES[key], key);
  }
});
