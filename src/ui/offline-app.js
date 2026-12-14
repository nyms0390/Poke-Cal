// Installable offline app (see docs/DECISIONS.md "PokéCal installs as an offline app"): registers
// the service worker that `npm run stage-site` writes to the site root, keeps installed copies'
// storage from being evicted, offers "Reload" when a new deploy has downloaded, shows iPhone and
// iPad users how to add the app to the Home Screen (Safari has no install prompt), and caches the
// small sprites of every legal Pokémon once per deploy in an installed copy, so offline pages
// still show them.
import { WEB_CATALOG_BASE } from "../data/data.js";
import { t } from "../i18n.js";
import { browserStorage, pokemonSpriteUrls } from "./components.js";

export const INSTALL_HINT_DISMISSED_KEY = "pokecal.install-hint.dismissed.v1";
export const SPRITES_CACHED_KEY = "pokecal.offline.sprites.v1";
const WORKER_URL = "./sw.js";
const SPRITE_FETCH_CONCURRENCY = 4;

// iPhone, iPod and iPad (iPadOS reports itself as a Mac with a touch screen).
export function isIosDevice(nav = globalThis.navigator) {
  const userAgent = String(nav?.userAgent ?? "");
  if (/iPhone|iPad|iPod/.test(userAgent)) return true;
  return nav?.platform === "MacIntel" && Number(nav?.maxTouchPoints) > 1;
}

// Running as an installed app (Home Screen on iOS, installed PWA elsewhere).
export function isStandalone(win = globalThis.window) {
  if (win?.navigator?.standalone === true) return true;
  try {
    return Boolean(win?.matchMedia?.("(display-mode: standalone)").matches);
  } catch {
    return false;
  }
}

export function shouldShowInstallHint({ ios, standalone, dismissed }) {
  return Boolean(ios && !standalone && !dismissed);
}

// The first (gen5) sprite of every Pokémon in the slim catalog, without duplicates.
export function spriteUrlsToCache(pokemon) {
  const urls = new Set();
  for (const entry of Array.isArray(pokemon) ? pokemon : []) {
    const [first] = pokemonSpriteUrls(entry);
    if (first) urls.add(first);
  }
  return [...urls];
}

function readStorage(key) {
  try {
    return browserStorage()?.getItem(key) ?? "";
  } catch {
    return "";
  }
}

function writeStorage(key, value) {
  try {
    browserStorage()?.setItem(key, value);
  } catch {
    // Private modes may refuse storage; the notice just comes back next time.
  }
}

let notice = null;

function noticeElement() {
  if (notice?.isConnected) return notice;
  notice = document.createElement("div");
  notice.className = "app-notice";
  notice.setAttribute("role", "status");
  notice.hidden = true;
  const header = document.querySelector("main > header");
  if (header) header.after(notice);
  else document.querySelector("main")?.prepend(notice);
  return notice;
}

// One line: a message key, then an action button and/or a close button.
function showNotice({ messageKey, actionKey = "", onAction = null, onDismiss = null }) {
  const element = noticeElement();
  // The data-i18n keys let a language switch retranslate the line with the rest of the page.
  const text = document.createElement("span");
  text.className = "app-notice-text";
  text.dataset.i18n = messageKey;
  text.textContent = t(messageKey);
  const children = [text];
  if (actionKey && onAction) {
    const action = document.createElement("button");
    action.type = "button";
    action.className = "app-notice-action";
    action.dataset.i18n = actionKey;
    action.textContent = t(actionKey);
    action.addEventListener("click", onAction);
    children.push(action);
  }
  if (onDismiss) {
    const close = document.createElement("button");
    close.type = "button";
    close.className = "app-notice-close";
    close.dataset.i18nAriaLabel = "app.dismiss";
    close.setAttribute("aria-label", t("app.dismiss"));
    close.textContent = "×";
    close.addEventListener("click", () => {
      element.hidden = true;
      element.replaceChildren();
      onDismiss();
    });
    children.push(close);
  }
  element.replaceChildren(...children);
  element.hidden = false;
}

// Set once the person picks Reload, so only that switch reloads the page (the first install
// also changes the controller, through clients.claim()).
let reloadRequested = false;

function offerReload(registration) {
  showNotice({
    messageKey: "app.updateReady",
    actionKey: "app.reload",
    onAction: () => {
      if (!registration.waiting) {
        window.location.reload();
        return;
      }
      reloadRequested = true;
      registration.waiting.postMessage({ type: "skip-waiting" });
    },
  });
}

function watchForUpdates(registration) {
  // The first install has no older copy to replace, so there is nothing to offer then.
  const offerWhenInstalled = (worker) => {
    worker?.addEventListener("statechange", () => {
      if (worker.state === "installed" && navigator.serviceWorker.controller) offerReload(registration);
    });
  };
  if (registration.waiting && navigator.serviceWorker.controller) offerReload(registration);
  // register() may already have started installing a new deploy before this runs.
  offerWhenInstalled(registration.installing);
  registration.addEventListener("updatefound", () => offerWhenInstalled(registration.installing));
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!reloadRequested) return;
    reloadRequested = false;
    window.location.reload();
  });
}

async function workerVersion() {
  const controller = navigator.serviceWorker.controller;
  if (!controller) return "";
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(""), 3000);
    const listener = (event) => {
      if (event.data?.type !== "version") return;
      clearTimeout(timer);
      navigator.serviceWorker.removeEventListener("message", listener);
      resolve(String(event.data.version ?? ""));
    };
    navigator.serviceWorker.addEventListener("message", listener);
    controller.postMessage({ type: "version" });
  });
}

async function cacheSprites() {
  const version = await workerVersion();
  if (!version || readStorage(SPRITES_CACHED_KEY) === version || !navigator.onLine) return;
  const response = await fetch(`${WEB_CATALOG_BASE}pokemon.json`);
  if (!response.ok) return;
  const queue = spriteUrlsToCache(await response.json());
  let failures = 0;
  const worker = async () => {
    while (queue.length > 0) {
      const url = queue.shift();
      try {
        const sprite = await fetch(url, { mode: "cors", credentials: "omit" });
        if (!sprite.ok) failures += 1;
      } catch {
        failures += 1;
      }
    }
  };
  await Promise.all(Array.from({ length: SPRITE_FETCH_CONCURRENCY }, worker));
  // Try again on a later launch if the sprite host refused or the connection dropped.
  if (failures === 0) writeStorage(SPRITES_CACHED_KEY, version);
}

function whenIdle(callback) {
  if (typeof window.requestIdleCallback === "function") window.requestIdleCallback(callback, { timeout: 10000 });
  else setTimeout(callback, 3000);
}

export async function startOfflineApp() {
  const standalone = isStandalone();
  if (shouldShowInstallHint({
    ios: isIosDevice(),
    standalone,
    dismissed: readStorage(INSTALL_HINT_DISMISSED_KEY) === "true",
  })) {
    showNotice({
      messageKey: "app.installHint",
      onDismiss: () => writeStorage(INSTALL_HINT_DISMISSED_KEY, "true"),
    });
  }
  if (!("serviceWorker" in navigator)) return;
  let registration;
  try {
    registration = await navigator.serviceWorker.register(WORKER_URL);
  } catch {
    // No sw.js (the local dev server serves the repository, not the staged site): stay online-only.
    return;
  }
  watchForUpdates(registration);
  if (standalone) {
    navigator.storage?.persist?.().catch(() => {});
    await navigator.serviceWorker.ready;
    whenIdle(() => cacheSprites().catch(() => {}));
  }
}

if (typeof document !== "undefined" && typeof window !== "undefined") {
  startOfflineApp();
}
