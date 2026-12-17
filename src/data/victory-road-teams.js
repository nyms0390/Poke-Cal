// Victory Road (victoryroad.pro) tournament team lists for the Teams archive.
//
// Victory Road publishes results and open team lists for official Pokémon Champions events
// (Regionals, Internationals) and runs its own online VR Challenges (circuit.victoryroad.pro).
// Neither site has an API, so the sync reads their HTML and each team's VR Pastes entry; see
// docs/DECISIONS.md "Victory Road teams join the Teams archive". Only the Masters top cut is kept,
// in the same shape as the Limitless archive (src/data/limitless-teams.js), so the Teams page can
// list both. Usage numbers stay Limitless-only.
//
// Browser-safe: pure string parsing, no DOM or Node imports.

import { normalizeId } from "../identifiers.js";

export const VICTORY_ROAD_TEAM_ARCHIVE_VERSION = 1;
export const VICTORY_ROAD_SOURCE = "Victory Road";
export const VICTORY_ROAD_SOURCE_URL = "https://victoryroad.pro/";
export const VICTORY_ROAD_SITE = "https://victoryroad.pro";
export const VICTORY_ROAD_CIRCUIT = "https://circuit.victoryroad.pro";
export const VR_PASTE_API = "https://vrpaste-backend.vercel.app/api/paste";

const MONTHS = Object.freeze({
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
  jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
});
// Season pages link to their own navigation (other seasons, structure, invites) next to events.
const NON_EVENT_SLUG = /(season|calendar|structure|invites|events)(-|$)/;
const REGULATION = /Regulation Set\s+(M-[A-Z])\b/i;
const VR_PASTE_LINK = /https?:\/\/(?:www\.)?vrpastes\.com\/([A-Za-z0-9]+)/;

export async function loadVictoryRoadTeamArchive(fetcher = fetch) {
  const response = await fetcher("./public/web/victory-road-teams.json");
  if (!response.ok) throw new Error(`Victory Road team archive request failed: ${response.status}`);
  return response.json();
}

export function emptyVictoryRoadArchive() {
  return {
    version: VICTORY_ROAD_TEAM_ARCHIVE_VERSION,
    source: VICTORY_ROAD_SOURCE,
    sourceUrl: VICTORY_ROAD_SOURCE_URL,
    game: "VGC",
    format: null,
    tournaments: [],
  };
}

// Event pages linked from a season calendar (https://victoryroad.pro/2027-season-calendar/),
// e.g. https://victoryroad.pro/2027-las-vegas/. Order follows the page; duplicates are dropped.
export function parseSeasonCalendar(html) {
  const urls = new Set();
  for (const [, slug] of String(html ?? "").matchAll(/href="https:\/\/victoryroad\.pro\/(20\d\d-[a-z0-9-]+)\/?(?:#[^"]*)?"/g)) {
    if (NON_EVENT_SLUG.test(slug)) continue;
    urls.add(`${VICTORY_ROAD_SITE}/${slug}/`);
  }
  return [...urls];
}

// Standings pages of the VR Challenges listed on https://circuit.victoryroad.pro/.
export function parseCircuitIndex(html) {
  const urls = new Set();
  for (const [, slug] of String(html ?? "").matchAll(/href="\/tournament\/([a-z0-9-]+)"/g)) {
    urls.add(`${VICTORY_ROAD_CIRCUIT}/tournament/${slug}`);
  }
  return [...urls];
}

// A Regional or International page: the info box, then "Teams and results" with a "Top cut"
// table for Masters (Seniors and Juniors follow under their own heading and are skipped).
// Returns null for pages that are not Pokémon Champions events or have no top-cut team lists
// yet (upcoming events, in-game ladder Global Challenges).
export function parseEventPage(html, url) {
  const text = String(html ?? "");
  const info = infoBox(text);
  if (!/Pok[ée]mon Champions/i.test(info.Videogame ?? "")) return null;
  const format = (info.Season ?? "").match(REGULATION)?.[1]?.toUpperCase() ?? null;
  if (!format) return null;

  const masters = mastersSection(text);
  const table = masters ? tableAfterHeading(masters, /^Top cut$/i) : null;
  if (!table) return null;
  const topCut = parseResultsTable(table).filter((row) => row.placing !== null);
  if (topCut.length === 0 || !topCut.some((row) => row.pasteId)) return null;

  const location = info.Location?.trim() ?? "";
  return {
    id: eventId(url),
    format,
    name: info.Event?.trim() || pageTitle(text) || eventId(url),
    date: parseEventDate(info.Date),
    players: masterCount(info.Attendance),
    organizer: info.Organizer || info.Organizers
      ? { name: (info.Organizer ?? info.Organizers).trim() }
      : null,
    isOnline: location ? /^online$/i.test(location) : null,
    url,
    topCut,
  };
}

// A VR Challenge standings page on circuit.victoryroad.pro: rows marked data-cut="1" made the
// top cut. The page gives "12 December" without a year; the slug (vr-dec26) carries it.
export function parseCircuitStandings(html, url) {
  const text = String(html ?? "");
  const format = text.match(REGULATION)?.[1]?.toUpperCase() ?? null;
  if (!format) return null;
  const name = stripTags(text.match(/<h1[^>]*>([\s\S]*?)<\/h1>/)?.[1] ?? "") || eventId(url);
  const players = Number(text.match(/<div class="n">([\d,]+)<\/div><div class="l">Players<\/div>/)?.[1]?.replace(/,/g, ""));
  const dateText = stripTags(text.match(/<p class="tp-fecha">([\s\S]*?)<\/p>/)?.[1] ?? "").split("·")[0];

  const topCut = [];
  for (const [, attributes, body] of text.matchAll(/<tr([^>]*\bdata-cut="1"[^>]*)>([\s\S]*?)<\/tr>/g)) {
    const placing = integer(stripTags(cell(body, "c-pos")));
    const playerName = stripTags(body.match(/<span class="jug">([\s\S]*?)<(?:button|\/span)/)?.[1] ?? "");
    const pasteUrl = body.match(/<a class="team" href="([^"]+)"/)?.[1] ?? null;
    topCut.push({
      placing,
      playerName,
      country: attributes.match(/data-c="([A-Z]{2,3})"/)?.[1] ?? null,
      record: parseRecord(stripTags(cell(body, "c-rec"))),
      ...pasteFields(pasteUrl),
    });
  }
  if (topCut.length === 0) return null;
  return {
    id: eventId(url),
    format,
    name,
    date: circuitDate(dateText, url),
    players: Number.isFinite(players) && players > 0 ? players : null,
    organizer: { name: VICTORY_ROAD_SOURCE },
    isOnline: true,
    url,
    topCut: topCut.sort((a, b) => (a.placing ?? Infinity) - (b.placing ?? Infinity)),
  };
}

// A VR Pastes API response (`/api/paste/<id>`) as archive sets. Open team lists hide SPs; Megas
// are listed as the base species holding the stone, as on Limitless.
export function pastePokemon(paste) {
  return (Array.isArray(paste?.teams) ? paste.teams : [])
    .filter((set) => set && typeof set === "object" && (set.species || set.name))
    .map((set) => {
      const name = baseCosmeticForm(String(set.species ?? set.name));
      return {
        id: normalizeId(name),
        name,
        item: set.item || null,
        ability: set.ability || null,
        moves: (Array.isArray(set.moves) ? set.moves : []).filter(Boolean).map(String),
        nature: set.nature || null,
        tera: null,
      };
    });
}

// VR Pastes keeps cosmetic patterns (Vivillon-Marine); the catalogs and Limitless have one
// Vivillon.
const COSMETIC_FORM = /^(Vivillon|Alcremie|Furfrou|Florges|Floette|Flabébé)-(?!Eternal\b)/;

export function baseCosmeticForm(name) {
  return COSMETIC_FORM.test(name) ? name.split("-")[0] : name;
}

export function vrPasteApiUrl(pasteId) {
  return `${VR_PASTE_API}/${encodeURIComponent(pasteId)}`;
}

// Joins parsed events with their fetched pastes (`pastesById`: paste id -> archive sets) into
// the archive, newest first and at most `limit` events per regulation.
export function buildVictoryRoadTeamArchive(events = [], pastesById = new Map(), { limit = 30 } = {}) {
  const ordered = [...events]
    .filter(Boolean)
    .sort((a, b) => dateValue(b.date) - dateValue(a.date) || String(a.id).localeCompare(String(b.id)));
  const countsByFormat = new Map();
  const tournaments = [];
  const seen = new Set();
  for (const event of ordered) {
    if (seen.has(event.id) || (countsByFormat.get(event.format) ?? 0) >= limit) continue;
    const topCut = event.topCut.map((row) => ({
      playerId: null,
      playerName: row.playerName || "—",
      country: row.country ?? null,
      placing: row.placing ?? null,
      record: row.record ?? null,
      drop: null,
      deck: null,
      url: httpsLink(row.url) ?? event.url,
      pokemon: row.pasteId ? (pastesById.get(row.pasteId) ?? []) : [],
    }));
    if (!topCut.some((team) => team.pokemon.length > 0)) continue;
    tournaments.push({
      id: event.id,
      source: VICTORY_ROAD_SOURCE,
      format: event.format,
      name: event.name,
      date: event.date,
      players: event.players ?? null,
      organizer: event.organizer ?? null,
      platform: null,
      isOnline: event.isOnline ?? null,
      phases: [],
      url: event.url,
      topCut,
    });
    seen.add(event.id);
    countsByFormat.set(event.format, (countsByFormat.get(event.format) ?? 0) + 1);
  }
  return {
    ...emptyVictoryRoadArchive(),
    format: tournaments[0]?.format ?? null,
    tournaments,
  };
}

// The paste ids an archived tournament already has, so a re-run fetches only new teams.
export function archivedPastes(archive) {
  const pastes = new Map();
  for (const tournament of archive?.tournaments ?? []) {
    for (const team of tournament.topCut ?? []) {
      const pasteId = team.url?.match(VR_PASTE_LINK)?.[1];
      if (pasteId && team.pokemon?.length) pastes.set(pasteId, team.pokemon);
    }
  }
  return pastes;
}

// One archive for the Teams page from the Limitless and Victory Road archives: every tournament
// keeps its own `source` and the list is newest first. The Limitless archive's `format` (the
// current regulation) stays the default selection.
export function mergeTeamArchives(primary, ...others) {
  const archives = [primary, ...others].filter((archive) => Array.isArray(archive?.tournaments));
  if (archives.length === 0) return null;
  const tournaments = archives.flatMap((archive) => archive.tournaments.map((tournament) => ({
    ...tournament,
    format: tournament.format ?? archive.format ?? null,
    source: tournament.source ?? archive.source ?? null,
  })));
  tournaments.sort((a, b) => dateValue(b.date) - dateValue(a.date));
  const base = archives[0];
  return {
    ...base,
    sources: [...new Set(archives.map((archive) => archive.source).filter(Boolean))],
    format: base.format ?? tournaments[0]?.format ?? null,
    tournaments,
  };
}

// "5–6 December 2026", "28 February – 1 March 2026", "30 May 2026": the last day, as an ISO date.
export function parseEventDate(value) {
  const match = String(value ?? "").trim().match(/(\d{1,2})\s+([A-Za-z]+)\.?\s+(\d{4})$/);
  if (!match) return null;
  return isoDate(Number(match[3]), monthIndex(match[2]), Number(match[1]));
}

function circuitDate(text, url) {
  const day = text.match(/(\d{1,2})\s+([A-Za-z]+)/);
  const slug = String(url ?? "").match(/vr-([a-z]{3})(\d{2})(?:-\d+)?\/?$/);
  if (!day || !slug) return null;
  return isoDate(2000 + Number(slug[2]), monthIndex(day[2]), Number(day[1]));
}

function isoDate(year, month, day) {
  if (!Number.isInteger(year) || month === undefined || !Number.isInteger(day)) return null;
  const date = new Date(Date.UTC(year, month, day));
  return Number.isFinite(date.getTime()) ? date.toISOString().slice(0, 10) : null;
}

function monthIndex(name) {
  return MONTHS[String(name ?? "").slice(0, 3).toLowerCase()];
}

// "1,013 MA + 45 SR + 34 JR" (attendance) gives the Masters count. A "Capacity" row is the
// venue limit, not attendance, so it is not read.
function masterCount(value) {
  const count = Number(String(value ?? "").match(/([\d,]+)\s*MA\b/)?.[1]?.replace(/,/g, ""));
  return Number.isFinite(count) && count > 0 ? count : null;
}

function infoBox(html) {
  const table = html.match(/<table[^>]*class="infobox"[^>]*>([\s\S]*?)<\/table>/)?.[1] ?? "";
  const info = {};
  for (const [, row] of table.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)) {
    const cells = [...row.matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/g)].map(([, value]) => value);
    if (cells.length < 2) continue;
    const label = stripTags(cells[0]);
    // Line breaks separate values such as "8+4 Swiss rounds<br>Open team lists".
    info[label] = stripTags(cells[1].replace(/<br\s*\/?>/gi, "\n"));
  }
  return info;
}

// The HTML from the first "Teams and results" heading up to the next h2 (Seniors & Juniors,
// Streaming, ...).
function mastersSection(html) {
  const headings = [...html.matchAll(/<h2[^>]*>([\s\S]*?)<\/h2>/g)];
  const index = headings.findIndex(([, inner]) => /^Teams and results$/i.test(stripTags(inner)));
  if (index === -1) return null;
  const start = headings[index].index + headings[index][0].length;
  const end = headings[index + 1]?.index ?? html.length;
  return html.slice(start, end);
}

function tableAfterHeading(html, pattern) {
  for (const heading of html.matchAll(/<h3[^>]*>([\s\S]*?)<\/h3>/g)) {
    if (!pattern.test(stripTags(heading[1]))) continue;
    const rest = html.slice(heading.index + heading[0].length);
    const table = rest.match(/^[\s\S]*?(<table[\s\S]*?<\/table>)/);
    const nextHeading = rest.search(/<h[23][\s>]/);
    if (table && (nextHeading === -1 || rest.indexOf(table[1]) < nextHeading)) return table[1];
  }
  return null;
}

// Rows of a "# · Swiss · Flag · Player · Prize · Team · OTS · Replica" table, read by header.
function parseResultsTable(table) {
  const header = table.match(/<thead[^>]*>([\s\S]*?)<\/thead>/)?.[1] ?? "";
  const columns = [...header.matchAll(/<th[^>]*>([\s\S]*?)<\/th>/g)].map(([, value]) => stripTags(value).toLowerCase());
  const column = (name) => columns.indexOf(name);
  const body = table.match(/<tbody[^>]*>([\s\S]*?)<\/tbody>/)?.[1] ?? "";
  const rows = [];
  for (const [, row] of body.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)) {
    const cells = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map(([, value]) => value);
    if (cells.length < columns.length - 1) continue;
    const at = (name) => cells[column(name)] ?? "";
    const pasteUrl = at("ots").match(/href="([^"]+)"/)?.[1] ?? null;
    rows.push({
      placing: integer(stripTags(at("#"))),
      // The player cell is "<b>Name</b><br>(<a>handle</a>)"; the name is the first line.
      playerName: stripTags(at("player").split(/<br\s*\/?>/i)[0]),
      country: at("flag").match(/title="([A-Z]{2,3})"/)?.[1] ?? null,
      record: parseRecord(stripTags(at("swiss"))),
      ...pasteFields(pasteUrl),
    });
  }
  return rows;
}

function pasteFields(pasteUrl) {
  const pasteId = pasteUrl?.match(VR_PASTE_LINK)?.[1] ?? null;
  return {
    pasteId,
    url: pasteId ? `https://vrpastes.com/${pasteId}` : httpsLink(pasteUrl),
  };
}

// A scraped team link is a third party's markup: keep it only as an absolute https address, so a
// relative path or a javascript: link never reaches an href. Callers fall back to the event page.
function httpsLink(value) {
  try {
    const url = new URL(String(value ?? "").replace(/&amp;/g, "&"));
    return url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

function parseRecord(value) {
  const match = String(value ?? "").match(/(\d+)\s*[-–]\s*(\d+)(?:\s*[-–]\s*(\d+))?/);
  if (!match) return null;
  return { wins: Number(match[1]), losses: Number(match[2]), ties: Number(match[3] ?? 0) };
}

function cell(row, className) {
  return row.match(new RegExp(`<td class="${className}"[^>]*>([\\s\\S]*?)</td>`))?.[1] ?? "";
}

function pageTitle(html) {
  return stripTags(html.match(/<title>([\s\S]*?)<\/title>/)?.[1] ?? "").replace(/\s+[–-]\s+Victory Road$/, "");
}

function eventId(url) {
  const path = String(url ?? "").replace(/^https?:\/\/[^/]+/, "").replace(/\/+$/, "");
  const slug = path.split("/").filter(Boolean).at(-1) ?? "";
  return /circuit\./.test(String(url ?? "")) ? `vr-circuit-${slug}` : `vr-${slug}`;
}

function integer(value) {
  const number = Number(String(value ?? "").trim());
  return Number.isInteger(number) && number > 0 ? number : null;
}

function dateValue(value) {
  const parsed = Date.parse(value ?? "");
  return Number.isFinite(parsed) ? parsed : 0;
}

export function stripTags(value) {
  return decodeEntities(String(value ?? "").replace(/<[^>]*>/g, " "))
    .replace(/[ \t\r\f\v ]+/g, " ")
    .replace(/\s*\n\s*/g, "\n")
    .trim();
}

function decodeEntities(value) {
  return value
    .replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&quot;/g, "\"")
    .replace(/&#039;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}
