// PokéCal's offline service worker. `npm run stage-site` writes it to the site root as sw.js,
// filling in VERSION (the deploy's commit) and PRECACHE (every staged file), so each deploy is a
// new worker with its own cache. Plain script, no imports: it must run as a classic worker.
//
// - App files (pages, src/, public/) come from this deploy's cache first; they are all
//   precached on install, so every page works offline once the app has loaded once.
// - A new deploy installs in the background and waits; the page offers "Reload" (the
//   "skip-waiting" message), so an open page never mixes files from two deploys.
// - Sprites and HOME renders from the sprite hosts are cached as they are shown (CORS only:
//   opaque responses would cost megabytes of quota each), up to IMAGE_CACHE_LIMIT entries.

const VERSION = "dev";
const PRECACHE = [];

const CACHE_PREFIX = "pokecal-";
const APP_CACHE = `${CACHE_PREFIX}app-${VERSION}`;
const IMAGE_CACHE = `${CACHE_PREFIX}images-v1`;
const IMAGE_CACHE_LIMIT = 900;
const IMAGE_HOSTS = ["play.pokemonshowdown.com", "raw.githubusercontent.com"];

// How a request is answered: "app" (this deploy's cache), "image" (the sprite cache) or ""
// (left to the network).
function requestKind(request, scopeUrl) {
  if (request.method !== "GET") return "";
  const url = new URL(request.url);
  if (url.origin === new URL(scopeUrl).origin) {
    return url.pathname.startsWith(new URL(scopeUrl).pathname) ? "app" : "";
  }
  return IMAGE_HOSTS.includes(url.hostname) && /\.(png|gif)$/i.test(url.pathname) ? "image" : "";
}

// The precached file a same-origin URL stands for: the scope root is index.html, and the
// deploy's "?v=" query (and any other) is ignored, since the cache holds one deploy only.
function appCacheKey(url, scopeUrl) {
  const scope = new URL(scopeUrl);
  const parsed = new URL(url);
  const path = parsed.pathname === scope.pathname ? `${scope.pathname}index.html` : parsed.pathname;
  return new URL(path, scope.origin).href;
}

async function precache() {
  const cache = await caches.open(APP_CACHE);
  const scope = self.registration.scope;
  await cache.addAll(PRECACHE.map((path) => new Request(new URL(path, scope), { cache: "reload" })));
}

async function removeOldCaches() {
  const names = await caches.keys();
  await Promise.all(
    names
      .filter((name) => name.startsWith(CACHE_PREFIX) && name !== APP_CACHE && name !== IMAGE_CACHE)
      .map((name) => caches.delete(name)),
  );
}

async function appResponse(request) {
  const key = appCacheKey(request.url, self.registration.scope);
  const cached = await caches.match(key, { cacheName: APP_CACHE });
  if (cached) return cached;
  return fetch(request);
}

async function trimImageCache(cache) {
  const keys = await cache.keys();
  const excess = keys.length - IMAGE_CACHE_LIMIT;
  for (let index = 0; index < excess; index += 1) await cache.delete(keys[index]);
}

async function imageResponse(request) {
  const cache = await caches.open(IMAGE_CACHE);
  const cached = await cache.match(request.url);
  if (cached) return cached;
  let response;
  try {
    response = await fetch(request.url, { mode: "cors", credentials: "omit" });
  } catch {
    // No CORS (or offline): let the browser load it as an ordinary image, uncached.
    return fetch(request);
  }
  if (response.ok) {
    await cache.put(request.url, response.clone());
    await trimImageCache(cache);
  }
  return response;
}

if (typeof self !== "undefined" && typeof self.addEventListener === "function") {
  self.addEventListener("install", (event) => {
    event.waitUntil(precache());
  });

  self.addEventListener("activate", (event) => {
    event.waitUntil(removeOldCaches().then(() => self.clients.claim()));
  });

  self.addEventListener("message", (event) => {
    if (event.data?.type === "skip-waiting") self.skipWaiting();
    if (event.data?.type === "version") event.source?.postMessage({ type: "version", version: VERSION });
  });

  self.addEventListener("fetch", (event) => {
    const kind = requestKind(event.request, self.registration.scope);
    if (kind === "app") event.respondWith(appResponse(event.request));
    else if (kind === "image") event.respondWith(imageResponse(event.request));
  });
}
