// Archives Victory Road tournament team lists (official Champions Regionals/Internationals from
// victoryroad.pro season calendars, and VR Challenges from circuit.victoryroad.pro) into
// public/victory-road-teams.json for the Teams page. Runs weekly in Update Data (non-blocking) or
// on the Mac; the Claude sandbox cannot reach these hosts. See docs/DECISIONS.md "Victory Road teams join the Teams archive".
//
// Polite by design: one request at a time with a delay, and teams already in the committed
// archive are reused, so a weekly re-run fetches only new events and their pastes.
import {
  VICTORY_ROAD_CIRCUIT,
  VICTORY_ROAD_SITE,
  archivedPastes,
  buildVictoryRoadTeamArchive,
  parseCircuitIndex,
  parseCircuitStandings,
  parseEventPage,
  parseSeasonCalendar,
  pastePokemon,
  vrPasteApiUrl,
} from "../src/data/victory-road-teams.js";
import { assertValidCatalogs } from "../src/data/catalog-validation.js";
import {
  argumentValue,
  delay,
  fetchJson as fetchUpstreamJson,
  fetchText as fetchUpstreamText,
  hasFlag,
  isMainModule,
  readJsonIfExists,
  writeJson,
} from "./lib/sync-utils.mjs";

const outputDirectory = new URL("../public/", import.meta.url);
const ARCHIVE_NAME = "victory-road-teams";
const DEFAULT_LIMIT = 30;
const REQUEST_DELAY_MS = 1000;
// Pokémon Champions VGC started with the 2026 season; later seasons are tried and skipped
// while their calendar page does not exist yet.
const FIRST_CHAMPIONS_SEASON = 2026;
const USER_AGENT = "Mozilla/5.0 (compatible; team-archive-sync; one request at a time)";
export const VICTORY_ROAD_MINIMUMS = Object.freeze({ teamTournaments: 3, teamCount: 24 });

export function seasonCalendarUrls(now = new Date()) {
  const lastSeason = now.getUTCFullYear() + 1;
  const urls = [];
  for (let season = lastSeason; season >= FIRST_CHAMPIONS_SEASON; season -= 1) {
    urls.push(`${VICTORY_ROAD_SITE}/${season}-season-calendar/`);
  }
  return urls;
}

export async function downloadVictoryRoadTeams({
  fetchHtml = fetchHtmlPage,
  fetchJson = fetchApiJson,
  previous,
  limit = DEFAULT_LIMIT,
  requestDelayMs = REQUEST_DELAY_MS,
  now = new Date(),
  log = () => {},
} = {}) {
  const pause = () => delay(requestDelayMs);
  const known = new Map((previous?.tournaments ?? []).map((tournament) => [tournament.url, tournament]));
  const pastes = archivedPastes(previous);

  // Event pages: every season calendar plus the circuit index. A missing calendar (a season
  // not announced yet) is skipped; a missing circuit index or every calendar failing is not.
  const eventUrls = [];
  let calendarsRead = 0;
  for (const url of seasonCalendarUrls(now)) {
    try {
      eventUrls.push(...parseSeasonCalendar(await fetchHtml(url)).map((page) => ({ page, kind: "event" })));
      calendarsRead += 1;
    } catch (error) {
      if (error?.status !== 404) throw error;
      log(`skip ${url} (not published)`);
    }
    await pause();
  }
  if (calendarsRead === 0) throw new Error("No Victory Road season calendar could be read.");
  eventUrls.push(...parseCircuitIndex(await fetchHtml(`${VICTORY_ROAD_CIRCUIT}/`)).map((page) => ({ page, kind: "circuit" })));
  await pause();

  // Calendars of neighbouring seasons link to the same events (Worlds, Internationals).
  const uniqueUrls = [...new Map(eventUrls.map((entry) => [entry.page, entry])).values()];
  const events = [];
  for (const { page, kind } of uniqueUrls) {
    const archived = known.get(page);
    if (archived) {
      // Results of a finished event do not change; reuse its rows (and pastes) as archived.
      events.push(archivedEvent(archived));
      continue;
    }
    let html;
    try {
      html = await fetchHtml(page);
    } catch (error) {
      if (error?.status !== 404) throw error;
      log(`skip ${page} (not found)`);
      continue;
    } finally {
      await pause();
    }
    const event = kind === "circuit" ? parseCircuitStandings(html, page) : parseEventPage(html, page);
    if (event) events.push(event);
  }

  // Fetch pastes only for events that can make the archive (newest `limit` per regulation).
  const candidates = buildVictoryRoadTeamArchive(events, new Map(events.flatMap((event) =>
    event.topCut.filter((row) => row.pasteId).map((row) => [row.pasteId, [{}]]))), { limit });
  const wanted = new Set(candidates.tournaments.map((tournament) => tournament.id));
  for (const event of events) {
    if (!wanted.has(event.id)) continue;
    for (const row of event.topCut) {
      if (!row.pasteId || pastes.has(row.pasteId)) continue;
      try {
        pastes.set(row.pasteId, pastePokemon(await fetchJson(vrPasteApiUrl(row.pasteId))));
      } catch (error) {
        if (error?.status !== 404) throw error;
        log(`skip paste ${row.pasteId} (not found)`);
        pastes.set(row.pasteId, []);
      }
      await pause();
    }
  }

  return buildVictoryRoadTeamArchive(events, pastes, { limit });
}

function archivedEvent(tournament) {
  return {
    id: tournament.id,
    format: tournament.format,
    name: tournament.name,
    date: tournament.date,
    players: tournament.players,
    organizer: tournament.organizer,
    isOnline: tournament.isOnline,
    url: tournament.url,
    topCut: tournament.topCut.map((team) => ({
      placing: team.placing,
      playerName: team.playerName,
      country: team.country,
      record: team.record,
      url: team.url,
      pasteId: team.url?.match(/vrpastes\.com\/([A-Za-z0-9]+)/)?.[1] ?? null,
    })),
  };
}

// Fails closed: an archive below the minimums, or one that shrank by more than 25% against the
// committed file, is not written.
export async function updateVictoryRoadTeams({
  directory = outputDirectory,
  allowShrink = false,
  minimums = VICTORY_ROAD_MINIMUMS,
  ...options
} = {}) {
  const previous = await readJsonIfExists(directory, ARCHIVE_NAME);
  const teams = await downloadVictoryRoadTeams({ ...options, previous });
  assertValidCatalogs(
    { teams },
    {
      label: "Victory Road team archive",
      baseline: previous?.tournaments?.length ? { teams: previous } : undefined,
      metrics: ["teamTournaments", "teamCount"],
      minimums,
      allowShrink,
    },
  );
  await writeJson(directory, ARCHIVE_NAME, teams);
  return teams;
}

function fetchHtmlPage(url) {
  return fetchUpstreamText(url, { expect: "html", headers: { "User-Agent": USER_AGENT } });
}

function fetchApiJson(url) {
  return fetchUpstreamJson(url, { headers: { "User-Agent": USER_AGENT } });
}

if (isMainModule(import.meta.url)) {
  try {
    const argv = process.argv.slice(2);
    const teams = await updateVictoryRoadTeams({
      limit: Number(argumentValue(argv, "--limit") ?? DEFAULT_LIMIT),
      allowShrink: hasFlag(argv, "--allow-shrink"),
      log: (line) => console.log(line),
    });
    const teamCount = teams.tournaments.reduce((sum, tournament) => sum + tournament.topCut.length, 0);
    console.log(
      `Updated public/${ARCHIVE_NAME}.json: ${teams.tournaments.length} Victory Road tournaments, ` +
        `${teamCount} top-cut teams. Run npm run build-web-catalogs next.`,
    );
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
