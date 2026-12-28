// Stages the browser site for GitHub Pages into _site/ (or --out <dir>): the HTML pages,
// src/, the slim catalogs in public/web/, public/icons/, public/images/, the screenshot
// reader's name font in public/fonts/, THIRD_PARTY_NOTICES.md, and the offline app: manifest.webmanifest, its icons in
// public/app/, and sw.js, the service worker built from src/service-worker.js with this deploy's
// version and the list of every staged file to precache. Tests, docs, MCP, scripts, agent skills, and the full public/*.json catalogs are
// deliberately not published.
import { execFileSync } from "node:child_process";
import { cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { WEB_CATALOG_NAMES } from "../src/data/web-catalogs.js";
import { argumentValue, isMainModule } from "./lib/sync-utils.mjs";

const repositoryRoot = fileURLToPath(new URL("../", import.meta.url));

// Every deploy gets its own module URLs ("./i18n.js?v=<commit>"), so a browser never mixes a new
// page with JavaScript or CSS it cached from an older deploy (a new page with an old locale file
// showed raw i18n keys after the 2v2 page shipped).
const RELATIVE_SPECIFIER = /(\bfrom\s*|\bimport\s*\(?\s*)"(\.{1,2}\/[^"?]+\.js)"/g;
const HTML_ASSET = /((?:src|href)=")(\.\/src\/[^"?]+\.(?:js|css))"/g;

export function versionSpecifiers(source, version) {
  return source.replace(RELATIVE_SPECIFIER, (_, prefix, path) => `${prefix}"${path}?v=${version}"`);
}

export function versionHtmlAssets(html, version) {
  return html.replace(HTML_ASSET, (_, prefix, path) => `${prefix}${path}?v=${version}"`);
}

function siteVersion(root) {
  const fromCi = process.env.GITHUB_SHA;
  if (fromCi) return fromCi.slice(0, 12);
  try {
    return execFileSync("git", ["rev-parse", "--short=12", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
  } catch {
    return String(Date.now());
  }
}

const SERVICE_WORKER_SOURCE = join("src", "service-worker.js");
const SERVICE_WORKER_VERSION = 'const VERSION = "dev";';
const SERVICE_WORKER_PRECACHE = "const PRECACHE = [];";

// The service worker for one deploy: its cache name follows the version, and it precaches
// every file in the list (paths relative to the site root).
export function buildServiceWorker(source, { version, files }) {
  if (!source.includes(SERVICE_WORKER_VERSION) || !source.includes(SERVICE_WORKER_PRECACHE)) {
    throw new Error(`${SERVICE_WORKER_SOURCE} lost its VERSION or PRECACHE placeholder.`);
  }
  return source
    .replace(SERVICE_WORKER_VERSION, `const VERSION = ${JSON.stringify(version)};`)
    .replace(SERVICE_WORKER_PRECACHE, `const PRECACHE = ${JSON.stringify(files, null, 2)};`);
}

async function siteFiles(directory, prefix = "") {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(entries.map((entry) => {
    const relativePath = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.name.startsWith(".")) return [];
    if (entry.isDirectory()) return siteFiles(join(directory, entry.name), relativePath);
    return [relativePath];
  }));
  return nested.flat();
}

async function jsFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(entries.map((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return jsFiles(path);
    return entry.name.endsWith(".js") ? [path] : [];
  }));
  return nested.flat();
}

export async function stageSite({ root = repositoryRoot, out = join(root, "_site"), version = siteVersion(root) } = {}) {
  const outDirectory = resolve(out);
  await rm(outDirectory, { recursive: true, force: true });
  await mkdir(outDirectory, { recursive: true });

  const pages = (await readdir(root)).filter((name) => name.endsWith(".html")).sort();
  if (pages.length === 0) throw new Error(`No HTML pages found in ${root}.`);
  for (const page of pages) {
    await writeFile(join(outDirectory, page), versionHtmlAssets(await readFile(join(root, page), "utf8"), version));
  }

  const skipHidden = (source) => !basename(source).startsWith(".");
  const serviceWorkerSource = resolve(root, SERVICE_WORKER_SOURCE);
  await cp(join(root, "src"), join(outDirectory, "src"), {
    recursive: true,
    filter: (source) => skipHidden(source) && resolve(source) !== serviceWorkerSource,
  });
  for (const file of await jsFiles(join(outDirectory, "src"))) {
    await writeFile(file, versionSpecifiers(await readFile(file, "utf8"), version));
  }
  await cp(join(root, "public", "icons"), join(outDirectory, "public", "icons"), {
    recursive: true,
    filter: (source) => skipHidden(source) && !source.endsWith(".md"),
  });
  await cp(join(root, "public", "images"), join(outDirectory, "public", "images"), {
    recursive: true,
    filter: skipHidden,
  });
  // The screenshot reader's name font and its licence.
  await mkdir(join(outDirectory, "public", "fonts"), { recursive: true });
  for (const name of ["pokecal-names.woff2", "OFL.txt"]) {
    await cp(join(root, "public", "fonts", name), join(outDirectory, "public", "fonts", name));
  }
  await mkdir(join(outDirectory, "public", "web"), { recursive: true });
  for (const name of WEB_CATALOG_NAMES) {
    await cp(
      join(root, "public", "web", `${name}.json`),
      join(outDirectory, "public", "web", `${name}.json`),
    );
  }
  // The notices that go with the catalogs' third-party data.
  await cp(join(root, "THIRD_PARTY_NOTICES.md"), join(outDirectory, "THIRD_PARTY_NOTICES.md"));
  // The offline app's manifest and icons.
  await cp(join(root, "manifest.webmanifest"), join(outDirectory, "manifest.webmanifest"));
  await cp(join(root, "public", "app"), join(outDirectory, "public", "app"), {
    recursive: true,
    filter: skipHidden,
  });
  // Last, so the precache list holds every other staged file (sw.js itself is not precached).
  const files = (await siteFiles(outDirectory)).sort();
  await writeFile(
    join(outDirectory, "sw.js"),
    buildServiceWorker(await readFile(serviceWorkerSource, "utf8"), { version, files }),
  );
  // Serve files as-is (no Jekyll processing on GitHub Pages).
  await writeFile(join(outDirectory, ".nojekyll"), "");

  return { out: outDirectory, pages, version };
}

if (isMainModule(import.meta.url)) {
  try {
    const { out, pages } = await stageSite({
      out: argumentValue(process.argv.slice(2), "--out") ?? join(repositoryRoot, "_site"),
    });
    console.log(`Staged ${pages.length} pages, src/, public/, the manifest and sw.js into ${out}`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
