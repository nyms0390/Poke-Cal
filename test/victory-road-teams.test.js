import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import {
  archivedPastes,
  buildVictoryRoadTeamArchive,
  mergeTeamArchives,
  parseCircuitIndex,
  parseCircuitStandings,
  parseEventDate,
  parseEventPage,
  parseSeasonCalendar,
  pastePokemon,
  vrPasteApiUrl,
} from "../src/data/victory-road-teams.js";
import {
  downloadVictoryRoadTeams,
  seasonCalendarUrls,
  updateVictoryRoadTeams,
} from "../scripts/sync-victory-road-teams.mjs";

const fixture = (name) =>
  readFileSync(new URL(`./fixtures/victory-road/${name}`, import.meta.url), "utf8");
const LAS_VEGAS = "https://victoryroad.pro/2027-las-vegas/";
const ATLANTA = "https://victoryroad.pro/2027-atlanta/";
const CIRCUIT = "https://circuit.victoryroad.pro/tournament/vr-dec26";

test("reads a Regional's info box and Masters top cut only", () => {
  const event = parseEventPage(fixture("event-las-vegas.html"), LAS_VEGAS);
  assert.equal(event.id, "vr-2027-las-vegas");
  assert.equal(event.name, "2027 Las Vegas Regional Championships");
  assert.equal(event.format, "M-C");
  assert.equal(event.date, "2026-12-06");
  // "Capacity" is the venue limit, not attendance.
  assert.equal(event.players, null);
  assert.deepEqual(event.organizer, { name: "Gaming Generations" });
  assert.equal(event.isOnline, false);
  assert.deepEqual(event.topCut, [
    { placing: 1, playerName: "Raghav Malaviya", country: "IND", record: { wins: 10, losses: 2, ties: 0 }, pasteId: "F5kRAPjF", url: "https://vrpastes.com/F5kRAPjF" },
    { placing: 2, playerName: "Ian Holdeman", country: "USA", record: { wins: 10, losses: 2, ties: 0 }, pasteId: "KjYwCyBR", url: "https://vrpastes.com/KjYwCyBR" },
    { placing: 3, playerName: "Conner Pietrusinski", country: "USA", record: { wins: 10, losses: 2, ties: 0 }, pasteId: null, url: null },
  ]);
});

test("keeps a scraped non-VR Pastes team link only when it is an https address", () => {
  const withLink = (href) => parseEventPage(
    fixture("event-las-vegas.html").replace('href="https://vrpastes.com/KjYwCyBR"', `href="${href}"`),
    LAS_VEGAS,
  ).topCut[1];
  assert.equal(withLink("javascript:alert(1)").pasteId, null);
  assert.equal(withLink("javascript:alert(1)").url, null);
  assert.equal(withLink("/teams/ian").url, null);
  assert.equal(withLink("http://pokepast.es/abc").url, null);
  assert.equal(withLink("https://pokepast.es/abc?a=1&amp;b=2").url, "https://pokepast.es/abc?a=1&b=2");

  const event = parseEventPage(fixture("event-las-vegas.html"), LAS_VEGAS);
  event.topCut[0] = { ...event.topCut[0], url: "javascript:alert(1)" };
  const pastes = new Map([["F5kRAPjF", [{ id: "delphox", name: "Delphox", moves: [] }]]]);
  // An archived row saved before this check still falls back to the event page.
  assert.equal(buildVictoryRoadTeamArchive([event], pastes).tournaments[0].topCut[0].url, LAS_VEGAS);
});

test("skips upcoming events and pages that are not Champions results", () => {
  assert.equal(parseEventPage(fixture("event-upcoming.html"), ATLANTA), null);
  const sv = fixture("event-las-vegas.html").replace("<i>Pokémon Champions</i>", "<i>Pokémon Scarlet &amp; Violet</i>");
  assert.equal(parseEventPage(sv, LAS_VEGAS), null);
});

test("reads attendance as the Masters count", () => {
  const html = fixture("event-las-vegas.html").replace(
    "<th width=\"25%\">Capacity</th><th width=\"75%\">984 MA + 35 SR + 29 JR</th>",
    "<th width=\"25%\">Attendance</th><th width=\"75%\">1,013 MA + 45 SR + 34 JR</th>",
  );
  assert.equal(parseEventPage(html, LAS_VEGAS).players, 1013);
});

test("reads a VR Challenge's top cut in placing order, with the year from the slug", () => {
  const event = parseCircuitStandings(fixture("circuit-standings.html"), CIRCUIT);
  assert.equal(event.id, "vr-circuit-vr-dec26");
  assert.equal(event.name, "VR December Challenge #1");
  assert.equal(event.format, "M-D");
  assert.equal(event.date, "2026-12-12");
  assert.equal(event.players, 280);
  assert.equal(event.isOnline, true);
  assert.deepEqual(event.topCut.map(({ placing, playerName, country, record, pasteId }) => ({ placing, playerName, country, record, pasteId })), [
    { placing: 1, playerName: "Matthew Henry", country: "AU", record: { wins: 9, losses: 2, ties: 0 }, pasteId: "OFyyU86n" },
    { placing: 2, playerName: "Shunsuke Minami", country: "JP", record: { wins: 8, losses: 3, ties: 0 }, pasteId: "AAAA1111" },
  ]);
});

test("lists season calendar events and circuit standings pages", () => {
  const calendar = [
    '<a href="https://victoryroad.pro/2027-las-vegas/#content">x</a>',
    '<a href="https://victoryroad.pro/2027-season-calendar/">x</a>',
    '<a href="https://victoryroad.pro/2027-worlds-invites/">x</a>',
    '<a href="https://victoryroad.pro/2026-season-events/">x</a>',
    '<a href="https://victoryroad.pro/2027-las-vegas/">x</a>',
    '<a href="https://victoryroad.pro/2027-euic/">x</a>',
  ].join("");
  assert.deepEqual(parseSeasonCalendar(calendar), [LAS_VEGAS, "https://victoryroad.pro/2027-euic/"]);
  assert.deepEqual(
    parseCircuitIndex('<a href="/tournament/vr-dec26">R</a><a href="/hall-of-fame#vr-dec26">H</a><a href="/tournament/vr-nov26-2">R</a><a href="/tournament/vr-dec26">R</a>'),
    [CIRCUIT, "https://circuit.victoryroad.pro/tournament/vr-nov26-2"],
  );
});

test("parses event dates as the last day", () => {
  assert.equal(parseEventDate("5–6 December 2026"), "2026-12-06");
  assert.equal(parseEventDate("28 February – 1 March 2026"), "2026-03-01");
  assert.equal(parseEventDate("30 May 2026"), "2026-05-30");
  assert.equal(parseEventDate("TBD"), null);
});

test("turns a VR Pastes response into archive sets without SPs", () => {
  const sets = pastePokemon(JSON.parse(fixture("paste.json")));
  assert.deepEqual(sets[0], {
    id: "floetteeternal",
    name: "Floette-Eternal",
    item: "Floettite",
    ability: "Flower Veil",
    moves: ["Calm Mind", "Protect", "Draining Kiss", "Dazzling Gleam"],
    nature: "Modest",
    tera: null,
  });
  assert.equal(sets[2].name, "Garchomp");
  assert.equal(sets[2].item, "Garchompite Z");
  assert.deepEqual(pastePokemon({ teams: [{ species: "Vivillon-Marine" }] }).map(({ id, name }) => [id, name]), [["vivillon", "Vivillon"]]);
  assert.equal(vrPasteApiUrl("OFyyU86n"), "https://vrpaste-backend.vercel.app/api/paste/OFyyU86n");
});

test("builds the archive newest first, capped per regulation, skipping events without teams", () => {
  const vegas = parseEventPage(fixture("event-las-vegas.html"), LAS_VEGAS);
  const circuit = parseCircuitStandings(fixture("circuit-standings.html"), CIRCUIT);
  const pastes = new Map([
    ["F5kRAPjF", [{ id: "delphox", name: "Delphox", moves: [] }]],
    ["OFyyU86n", pastePokemon(JSON.parse(fixture("paste.json")))],
  ]);
  const archive = buildVictoryRoadTeamArchive([vegas, circuit], pastes);
  assert.equal(archive.source, "Victory Road");
  assert.equal(archive.format, "M-D");
  assert.deepEqual(archive.tournaments.map(({ id, source }) => [id, source]), [
    ["vr-circuit-vr-dec26", "Victory Road"],
    ["vr-2027-las-vegas", "Victory Road"],
  ]);
  const [first, second, third] = archive.tournaments[1].topCut;
  assert.equal(first.pokemon[0].name, "Delphox");
  assert.equal(first.url, "https://vrpastes.com/F5kRAPjF");
  assert.deepEqual(second.pokemon, []);
  assert.equal(third.url, LAS_VEGAS);

  assert.deepEqual(buildVictoryRoadTeamArchive([vegas], new Map()).tournaments, []);
  assert.equal(buildVictoryRoadTeamArchive([vegas, vegas], pastes).tournaments.length, 1);
  const older = { ...vegas, id: "vr-older", date: "2026-11-01" };
  assert.deepEqual(
    buildVictoryRoadTeamArchive([older, vegas], pastes, { limit: 1 }).tournaments.map(({ id }) => id),
    ["vr-2027-las-vegas"],
  );
  assert.deepEqual([...archivedPastes(archive).keys()].sort(), ["F5kRAPjF", "OFyyU86n"]);
});

test("merges the Limitless and Victory Road archives by date and keeps each source", () => {
  const limitless = {
    source: "Limitless",
    format: "M-D",
    tournaments: [{ id: "l1", name: "Cup", date: "2026-12-13T20:30:00.000Z", topCut: [] }],
  };
  const victoryRoad = buildVictoryRoadTeamArchive(
    [parseCircuitStandings(fixture("circuit-standings.html"), CIRCUIT)],
    new Map([["OFyyU86n", [{ id: "incineroar", name: "Incineroar", moves: [] }]]]),
  );
  const merged = mergeTeamArchives(limitless, victoryRoad);
  assert.deepEqual(merged.sources, ["Limitless", "Victory Road"]);
  assert.equal(merged.format, "M-D");
  assert.deepEqual(merged.tournaments.map(({ id, source, format }) => [id, source, format]), [
    ["l1", "Limitless", "M-D"],
    ["vr-circuit-vr-dec26", "Victory Road", "M-D"],
  ]);
  assert.deepEqual(mergeTeamArchives(limitless, null).sources, ["Limitless"]);
});

test("season calendars run from 2026 to next year", () => {
  assert.deepEqual(seasonCalendarUrls(new Date("2026-12-16T00:00:00Z")), [
    "https://victoryroad.pro/2027-season-calendar/",
    "https://victoryroad.pro/2026-season-calendar/",
  ]);
});

function fakeSite(overrides = {}) {
  const requests = [];
  const pages = {
    "https://victoryroad.pro/2027-season-calendar/": `<a href="${LAS_VEGAS}">LV</a><a href="${ATLANTA}">ATL</a>`,
    // The previous season's calendar links to the same event again (as with Worlds).
    "https://victoryroad.pro/2026-season-calendar/": `<a href="${LAS_VEGAS}">LV</a>`,
    "https://circuit.victoryroad.pro/": '<a href="/tournament/vr-dec26">Results</a>',
    [LAS_VEGAS]: fixture("event-las-vegas.html"),
    [ATLANTA]: fixture("event-upcoming.html"),
    [CIRCUIT]: fixture("circuit-standings.html"),
    ...overrides,
  };
  const notFound = () => Object.assign(new Error("HTTP 404"), { status: 404 });
  return {
    requests,
    fetchHtml: async (url) => {
      requests.push(url);
      if (pages[url] === undefined) throw notFound();
      return pages[url];
    },
    fetchJson: async (url) => {
      requests.push(url);
      if (url.endsWith("/KjYwCyBR")) throw notFound();
      return JSON.parse(fixture("paste.json"));
    },
  };
}

test("downloads events and pastes, and reuses archived events on the next run", async () => {
  const site = fakeSite();
  const options = { requestDelayMs: 0, now: new Date("2026-12-16T00:00:00Z") };
  const archive = await downloadVictoryRoadTeams({ ...site, ...options });
  assert.deepEqual(archive.tournaments.map(({ id }) => id), ["vr-circuit-vr-dec26", "vr-2027-las-vegas"]);
  assert.equal(archive.tournaments[1].topCut[0].pokemon.length, 3);
  assert.deepEqual(archive.tournaments[1].topCut[1].pokemon, []);
  assert.equal(site.requests.filter((url) => url === LAS_VEGAS).length, 1);
  assert.equal(site.requests.filter((url) => url.includes("/api/paste/")).length, 4);

  const rerun = fakeSite();
  const again = await downloadVictoryRoadTeams({ ...rerun, ...options, previous: archive });
  assert.deepEqual(again, archive);
  assert.equal(rerun.requests.includes(LAS_VEGAS), false);
  // Only the paste that was missing (and archived empty) is asked for again.
  assert.deepEqual(rerun.requests.filter((url) => url.includes("/api/paste/")), [
    "https://vrpaste-backend.vercel.app/api/paste/KjYwCyBR",
  ]);
});

test("a missing circuit index fails the sync", async () => {
  const site = fakeSite({ "https://circuit.victoryroad.pro/": undefined });
  await assert.rejects(
    downloadVictoryRoadTeams({ ...site, requestDelayMs: 0, now: new Date("2026-12-16T00:00:00Z") }),
    /404/,
  );
});

test("writes the archive only when it passes the minimums", async () => {
  const directory = await mkdtemp(join(tmpdir(), "pokecal-vr-"));
  const url = pathToFileURL(`${directory}/`);
  const options = { ...fakeSite(), requestDelayMs: 0, now: new Date("2026-12-16T00:00:00Z") };
  try {
    await assert.rejects(updateVictoryRoadTeams({ ...options, directory: url }), /teamTournaments/);
    await assert.rejects(readFile(join(directory, "victory-road-teams.json")));

    const teams = await updateVictoryRoadTeams({
      ...options,
      directory: url,
      minimums: { teamTournaments: 2, teamCount: 5 },
    });
    const written = JSON.parse(await readFile(join(directory, "victory-road-teams.json"), "utf8"));
    assert.deepEqual(written, teams);

    // A shrunk upstream (only the circuit event left) is refused against the written baseline.
    await writeFile(join(directory, "victory-road-teams.json"), JSON.stringify({
      ...teams,
      tournaments: [...teams.tournaments, { ...teams.tournaments[1], id: "x", url: "https://victoryroad.pro/x/" }],
    }));
    await assert.rejects(
      updateVictoryRoadTeams({
        ...fakeSite({ "https://victoryroad.pro/2027-season-calendar/": "" }),
        requestDelayMs: 0,
        now: new Date("2026-12-16T00:00:00Z"),
        directory: url,
        minimums: { teamTournaments: 1, teamCount: 1 },
      }),
      /shrank/,
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
