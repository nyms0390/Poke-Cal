import test from "node:test";
import assert from "node:assert/strict";

import { buildLimitlessUsage, mergeLimitlessUsage, TEAMMATE_LIMIT } from "../src/data/limitless-data.js";
import { downloadLimitlessChampionsData } from "../scripts/sync-limitless-champions-usage.mjs";

test("falls back to M-C usage when M-D has no tournaments", async () => {
  const requestedUrls = [];
  const { usage, teams } = await downloadLimitlessChampionsData({
    fetcher: async (url) => {
      requestedUrls.push(url);
      const parsed = new URL(url);
      if (parsed.pathname === "/api/tournaments") {
        if (parsed.searchParams.get("format") !== "M-C") return [];
        return [
          {
            id: "mb-event",
            game: "VGC",
            format: "M-C",
            name: "M-C Event",
            date: "2026-08-01T00:00:00.000Z",
            players: 1,
          },
        ];
      }
      if (parsed.pathname.endsWith("/standings")) {
        return [{ decklist: [{ id: "raichu", name: "Raichu" }] }];
      }
      if (parsed.pathname.endsWith("/details")) return { phases: [] };
      throw new Error(`Unexpected URL: ${url}`);
    },
    catalogs: {
      pokemon: [{ id: "raichu", name: "Raichu", champions: { legal: true } }],
      items: [],
    },
  });

  assert.deepEqual(
    requestedUrls
      .filter((url) => new URL(url).pathname === "/api/tournaments")
      .map((url) => new URL(url).searchParams.get("format")),
    ["M-D", "M-C", "M-B", "M-A"],
  );
  assert.equal(teams.format, "M-C");
  assert.equal(usage.tournamentCount, 1);
  assert.equal(usage.pokemon[0].id, "raichu");
});

test("archives beyond ten by default while retaining configurable limits and the usage sample", async () => {
  const tournaments = Array.from({ length: 12 }, (_, index) => ({
    id: `event-${index}`, format: "M-D", date: `2026-09-${String(20 - index).padStart(2, "0")}`,
  }));
  const requestedLimits = [];
  const fetcher = async (url) => {
    const parsed = new URL(url);
    if (parsed.pathname === "/api/tournaments") {
      requestedLimits.push(parsed.searchParams.get("limit"));
      return parsed.searchParams.get("format") === "M-D" ? tournaments : [];
    }
    if (parsed.pathname.endsWith("/standings")) return [{
      player: "winner", placing: 1, decklist: [{ id: "raichu", name: "Raichu" }],
    }];
    if (parsed.pathname.endsWith("/details")) return { phases: [{ phase: 1, type: "SINGLE_BRACKET" }] };
    if (parsed.pathname.endsWith("/pairings")) return [{ phase: 1, player1: "winner" }];
    throw new Error(`Unexpected URL: ${url}`);
  };
  const defaults = await downloadLimitlessChampionsData({ fetcher, apiDelayMs: 0 });
  assert.equal(defaults.teams.tournaments.length, 12);
  assert.equal(defaults.usage.tournamentCount, 12);
  const limited = await downloadLimitlessChampionsData({ fetcher, apiDelayMs: 0, archiveLimit: 3 });
  assert.equal(limited.teams.tournaments.length, 3);
  assert.equal(limited.usage.tournamentCount, 12);
  assert.deepEqual(requestedLimits, Array(8).fill("50"));
});

test("aggregates Limitless standings into usage rates", () => {
  const tournaments = [{ id: "event-1", game: "VGC", format: "M-C" }];
  const standings = new Map([
    [
      "event-1",
      [
        {
          decklist: [
            {
              id: "raichu",
              name: "Raichu",
              item: "Raichunite Y",
              ability: "Lightning Rod",
              attacks: ["Fake Out", "Zap Cannon", "Protect", "Focus Blast"],
              nature: "Timid",
              tera: "Electric",
            },
            {
              id: "sneasler",
              name: "Sneasler",
              item: "White Herb",
              ability: "Unburden",
              attacks: ["Fake Out", "Dire Claw", "Close Combat", "Protect"],
              nature: "Jolly",
              tera: "Water",
            },
          ],
        },
        {
          decklist: [
            {
              id: "raichu",
              name: "Raichu",
              item: "Focus Sash",
              ability: "Lightning Rod",
              attacks: ["Fake Out", "Zap Cannon", "Grass Knot", "Protect"],
              nature: "Modest",
              tera: "Fire",
            },
          ],
        },
      ],
    ],
  ]);

  const usage = buildLimitlessUsage(tournaments, standings);

  assert.equal(usage.source, "Limitless");
  assert.equal(usage.tournamentCount, 1);
  assert.equal(usage.teamCount, 2);
  assert.deepEqual(
    usage.pokemon.map(({ id, usageCount, usagePercent }) => [id, usageCount, usagePercent]),
    [
      ["raichu", 2, 100],
      ["sneasler", 1, 50],
    ],
  );
  assert.deepEqual(
    usage.pokemon[0].usage.items.map(({ id, usageCount, usagePercent }) => [
      id,
      usageCount,
      usagePercent,
    ]),
    [
      ["focussash", 1, 50],
      ["raichunitey", 1, 50],
    ],
  );
  assert.deepEqual(
    usage.pokemon[0].usage.moves.map(({ id, usageCount }) => [id, usageCount]).slice(0, 2),
    [
      ["fakeout", 2],
      ["protect", 2],
    ],
  );
  assert.equal("teras" in usage.pokemon[0].usage, false);
});

test("counts each Pokémon's teammates as a share of its Limitless teams", () => {
  const tournaments = [{ id: "event-1", game: "VGC", format: "M-C" }];
  const team = (...ids) => ({ decklist: ids.map((id) => ({ id, name: id[0].toUpperCase() + id.slice(1) })) });
  const standings = new Map([
    ["event-1", [team("raichu", "sneasler", "incineroar"), team("raichu", "incineroar"), team("sneasler", "raichu"), { decklist: [] }]],
  ]);

  const usage = buildLimitlessUsage(tournaments, standings);
  const byId = new Map(usage.pokemon.map((entry) => [entry.id, entry]));

  assert.deepEqual(
    byId.get("raichu").usage.teammates.map(({ id, name, usageCount, usagePercent }) => [id, name, usageCount, usagePercent]),
    [
      ["incineroar", "Incineroar", 2, (2 / 3) * 100],
      ["sneasler", "Sneasler", 2, (2 / 3) * 100],
    ],
  );
  assert.deepEqual(
    byId.get("sneasler").usage.teammates.map(({ id, usagePercent }) => [id, usagePercent]),
    [
      ["raichu", 100],
      ["incineroar", 50],
    ],
  );
});

test("keeps only each Pokémon's most common Limitless teammates", () => {
  const tournaments = [{ id: "event-1", game: "VGC", format: "M-C" }];
  const others = Array.from({ length: 14 }, (_, index) => `mon${String(index).padStart(2, "0")}`);
  // mon00 shares two teams with Raichu; every other Pokémon shares one.
  const decklist = (ids) => ({ decklist: ids.map((id) => ({ id, name: id })) });
  const standings = new Map([
    ["event-1", [decklist(["raichu", ...others.slice(0, 5)]), ...others.slice(5).map((id) => decklist(["raichu", id])), decklist(["raichu", "mon00"])]],
  ]);

  const teammates = buildLimitlessUsage(tournaments, standings).pokemon
    .find(({ id }) => id === "raichu").usage.teammates;

  assert.equal(teammates.length, TEAMMATE_LIMIT);
  assert.deepEqual(teammates[0], { id: "mon00", name: "mon00", usageCount: 2, usagePercent: (2 / 11) * 100 });
});

test("canonicalizes Limitless teammates against the Pokémon catalog", () => {
  const merged = mergeLimitlessUsage(
    {
      pokemon: [
        { id: "raichu", name: "Raichu", champions: { legal: true } },
        { id: "incineroar", name: "Incineroar", champions: { legal: true } },
        { id: "sneasler", name: "Sneasler", champions: { legal: false } },
      ],
      abilities: [],
      items: [],
      moves: [],
    },
    {
      pokemon: [
        {
          id: "raichu",
          name: "Raichu",
          usageCount: 3,
          usagePercent: 100,
          usage: {
            teammates: [
              { id: "Incineroar", name: "incineroar", usageCount: 2, usagePercent: 66.7 },
              { id: "sneasler", name: "Sneasler", usageCount: 1, usagePercent: 33.3 },
              { id: "typomon", name: "Typo Mon", usageCount: 1, usagePercent: 33.3 },
            ],
          },
        },
      ],
      abilities: [],
      items: [],
      moves: [],
    },
  );

  assert.deepEqual(
    merged.pokemon.find(({ id }) => id === "raichu").champions.usage.teammates,
    [{ id: "incineroar", name: "Incineroar", usageCount: 2, usagePercent: 66.7 }],
  );
});

test("keeps correlated nature, ability, and item Limitless Speed profiles", () => {
  const usage = buildLimitlessUsage(
    [{ id: "event-1", game: "VGC", format: "M-C" }],
    new Map([[
      "event-1",
      [{ decklist: [
        { id: "pelipper", name: "Pelipper", nature: "Jolly", ability: "Adaptability", item: "Choice Scarf" },
        { id: "pelipper", name: "Pelipper", nature: "Adamant", ability: "Swift Swim", item: "Focus Sash" },
        { id: "pelipper", name: "Pelipper", nature: "Jolly", ability: "Adaptability", item: "Choice Scarf" },
      ] }],
    ]]),
  );

  assert.deepEqual(usage.pokemon[0].usage.speedProfiles, [
    {
      nature: "Jolly",
      ability: { id: "adaptability", name: "Adaptability" },
      item: { id: "choicescarf", name: "Choice Scarf" },
      usageCount: 2,
      usagePercent: (2 / 3) * 100,
    },
    {
      nature: "Adamant",
      ability: { id: "swiftswim", name: "Swift Swim" },
      item: { id: "focussash", name: "Focus Sash" },
      usageCount: 1,
      usagePercent: (1 / 3) * 100,
    },
  ]);
});

test("canonicalizes and filters nested Limitless Speed profile catalogs", () => {
  const merged = mergeLimitlessUsage(
    {
      pokemon: [{ id: "pelipper", name: "Pelipper", champions: { legal: true } }],
      abilities: [{ id: "adaptability", name: "Adaptability", champions: { legal: true } }],
      items: [{ id: "choicescarf", name: "Choice Scarf", champions: { legal: true } }],
      moves: [],
    },
    {
      pokemon: [{
        id: "pelipper",
        name: "Pelipper",
        usageCount: 2,
        usagePercent: 100,
        usage: {
          abilities: [],
          items: [],
          moves: [],
          natures: [],
          speedProfiles: [
            {
              nature: "Jolly",
              ability: { id: "ADAPTABILITY", name: "wrong ability name" },
              item: { id: "CHOICE SCARF", name: "wrong item name" },
              usageCount: 1,
              usagePercent: 50,
            },
            {
              nature: "Adamant",
              ability: { id: "missing-ability", name: "Missing Ability" },
              item: { id: "missing-item", name: "Missing Item" },
              usageCount: 1,
              usagePercent: 50,
            },
            {
              nature: "quiet",
              ability: { id: "ADAPTABILITY", name: "wrong ability name" },
              item: { id: "CHOICE SCARF", name: "wrong item name" },
              usageCount: 1,
              usagePercent: 50,
            },
            {
              nature: "Adamany",
              ability: { id: "ADAPTABILITY", name: "wrong ability name" },
              item: { id: "CHOICE SCARF", name: "wrong item name" },
              usageCount: 1,
              usagePercent: 50,
            },
          ],
        },
      }],
      abilities: [],
      items: [],
      moves: [],
    },
  );

  assert.deepEqual(merged.pokemon[0].champions.usage.speedProfiles, [
    {
      nature: "Jolly",
      ability: { id: "adaptability", name: "Adaptability" },
      item: { id: "choicescarf", name: "Choice Scarf" },
      usageCount: 1,
      usagePercent: 50,
    },
    {
      nature: "Quiet",
      ability: { id: "adaptability", name: "Adaptability" },
      item: { id: "choicescarf", name: "Choice Scarf" },
      usageCount: 1,
      usagePercent: 50,
    },
  ]);
});

test("derives form-specific Mega usage from matching legal stones", () => {
  const tournaments = [{ id: "event-1", game: "VGC", format: "M-C" }];
  const standings = new Map([
    [
      "event-1",
      [
        {
          decklist: [
            {
              id: "charizard",
              name: "Charizard",
              item: "Charizardite X",
              ability: "Blaze",
              attacks: ["Flamethrower", "Protect", "Dragon Claw", "Tailwind"],
              nature: "Adamant",
            },
            {
              id: "raichu",
              name: "Raichu",
              item: "Raichunite X",
              ability: "Lightning Rod",
              attacks: ["Fake Out", "Protect", "Thunderbolt", "Helping Hand"],
              nature: "Jolly",
            },
          ],
        },
        {
          decklist: [
            {
              id: "charizard",
              name: "Charizard",
              item: "Charizardite Y",
              ability: "Blaze",
              attacks: ["Heat Wave", "Protect", "Air Slash", "Solar Beam"],
              nature: "Modest",
            },
            {
              id: "raichu",
              name: "Raichu",
              item: "Raichunite Y",
              ability: "Lightning Rod",
              attacks: ["Thunderbolt", "Protect", "Nasty Plot", "Fake Out"],
              nature: "Timid",
            },
          ],
        },
        {
          decklist: [
            {
              id: "charizard",
              name: "Charizard",
              item: "Charizardite X",
              ability: "Blaze",
              attacks: ["Flamethrower", "Protect", "Dragon Claw", "Tailwind"],
              nature: "Jolly",
            },
            {
              id: "raichu",
              name: "Raichu",
              item: "Focus Sash",
              ability: "Lightning Rod",
              attacks: ["Fake Out", "Protect", "Volt Switch", "Helping Hand"],
              nature: "Modest",
            },
            { id: "pikachu", name: "Pikachu", item: "Raichunite X", ability: "Static" },
            { id: "venusaur", name: "Venusaur", item: "Venusanite", ability: "Overgrow" },
            { id: "blastoise", name: "Blastoise", item: "Blastoisinite", ability: "Torrent" },
          ],
        },
      ],
    ],
  ]);
  const catalogs = {
    pokemon: [
      { id: "charizardmegax", name: "Charizard-Mega-X", abilities: ["Tough Claws"], champions: { legal: true } },
      { id: "charizardmegay", name: "Charizard-Mega-Y", abilities: ["Drought"], champions: { legal: true } },
      { id: "raichumegax", name: "Raichu-Mega-X", abilities: ["Electric Surge"], champions: { legal: true } },
      { id: "raichumegay", name: "Raichu-Mega-Y", abilities: ["No Guard"], champions: { legal: true } },
      { id: "venusaurmega", name: "Venusaur-Mega", abilities: ["Thick Fat"], champions: { legal: false } },
    ],
    items: [
      { id: "charizarditex", name: "Charizardite X", megaStone: { Charizard: "Charizard-Mega-X" } },
      { id: "charizarditey", name: "Charizardite Y", megaStone: { Charizard: "Charizard-Mega-Y" } },
      { id: "raichunitex", name: "Raichunite X", megaStone: { Raichu: "Raichu-Mega-X" } },
      { id: "raichunitey", name: "Raichunite Y", megaStone: { Raichu: "Raichu-Mega-Y" } },
      { id: "venusanite", name: "Venusanite", megaStone: { Venusaur: "Venusaur-Mega" } },
      { id: "blastoisinite", name: "Blastoisinite", megaStone: { Blastoise: "Blastoise-Mega" } },
    ],
  };

  const usage = buildLimitlessUsage(tournaments, standings, catalogs);
  const byId = new Map(usage.pokemon.map((entry) => [entry.id, entry]));

  assert.equal(byId.get("charizard").usageCount, 3);
  assert.equal(byId.get("raichu").usageCount, 3);
  assert.deepEqual(
    ["charizardmegax", "charizardmegay", "raichumegax", "raichumegay"].map((id) => [
      id,
      byId.get(id).usageCount,
      byId.get(id).usagePercent,
    ]),
    [
      ["charizardmegax", 2, (2 / 3) * 100],
      ["charizardmegay", 1, (1 / 3) * 100],
      ["raichumegax", 1, (1 / 3) * 100],
      ["raichumegay", 1, (1 / 3) * 100],
    ],
  );

  const charizardX = byId.get("charizardmegax");
  assert.deepEqual(charizardX.usage.abilities.map(({ id, usagePercent }) => [id, usagePercent]), [
    ["toughclaws", 100],
  ]);
  assert.deepEqual(charizardX.usage.items.map(({ id, usagePercent }) => [id, usagePercent]), [
    ["charizarditex", 100],
  ]);
  assert.deepEqual(charizardX.usage.moves.map(({ id }) => id), [
    "dragonclaw",
    "flamethrower",
    "protect",
    "tailwind",
  ]);
  assert.deepEqual(charizardX.usage.natures.map(({ id, usageCount }) => [id, usageCount]), [
    ["adamant", 1],
    ["jolly", 1],
  ]);
  assert.deepEqual(charizardX.usage.speedProfiles, [
    {
      nature: "Adamant",
      ability: { id: "toughclaws", name: "Tough Claws" },
      item: { id: "charizarditex", name: "Charizardite X" },
      usageCount: 1,
      usagePercent: 50,
    },
    {
      nature: "Jolly",
      ability: { id: "toughclaws", name: "Tough Claws" },
      item: { id: "charizarditex", name: "Charizardite X" },
      usageCount: 1,
      usagePercent: 50,
    },
  ]);
  // Mega forms list the base species they were teamed with, never their own species.
  assert.deepEqual(charizardX.usage.teammates.map(({ id, usageCount }) => [id, usageCount]), [
    ["raichu", 2],
    ["blastoise", 1],
    ["pikachu", 1],
    ["venusaur", 1],
  ]);
  assert.deepEqual(byId.get("charizardmegay").usage.items.map(({ id }) => id), ["charizarditey"]);
  assert.deepEqual(byId.get("charizardmegay").usage.moves.map(({ id }) => id), [
    "airslash",
    "heatwave",
    "protect",
    "solarbeam",
  ]);
  assert.deepEqual(byId.get("charizardmegay").usage.natures.map(({ id }) => id), ["modest"]);
  assert.deepEqual(byId.get("raichumegax").usage.abilities.map(({ id }) => id), ["electricsurge"]);
  assert.deepEqual(byId.get("raichumegay").usage.abilities.map(({ id }) => id), ["noguard"]);
  // The base form describes only the sets that stay base: Mega Stone holders count the team
  // but not their moves, item, ability or nature.
  const raichu = byId.get("raichu");
  assert.deepEqual(raichu.usage.items.map(({ id, usagePercent }) => [id, usagePercent]), [
    ["focussash", 100],
  ]);
  assert.deepEqual(raichu.usage.moves.map(({ id }) => id), ["fakeout", "helpinghand", "protect", "voltswitch"]);
  assert.deepEqual(raichu.usage.natures.map(({ id }) => id), ["modest"]);
  assert.equal(raichu.usage.speedProfiles.length, 1);
  assert.equal(raichu.usage.teammates.find(({ id }) => id === "charizard").usagePercent, 100);
  assert.deepEqual(byId.get("charizard").usage.moves, []);
  assert.equal(usage.items.find(({ id }) => id === "charizarditex").usageCount, 2);

  assert.equal(usage.items.find(({ id }) => id === "charizarditex").usageCount, 2);
  assert.equal(usage.abilities.find(({ id }) => id === "blaze").usageCount, 3);
  assert.equal(usage.abilities.some(({ id }) => id === "toughclaws"), false);
  assert.equal(byId.has("venusaurmega"), false);
  assert.equal(byId.has("blastoisemega"), false);
  assert.equal(byId.has("raichumegaz"), false);
});

test("merges Limitless usage without keeping old catalog-source metadata", () => {
  const usage = {
    pokemon: [
      {
        id: "raichu",
        name: "Raichu",
        usageCount: 2,
        usagePercent: 100,
        usage: {
          abilities: [{ id: "lightningrod", name: "Lightning Rod", usageCount: 2, usagePercent: 100 }],
          items: [{ id: "raichunitey", name: "Raichunite Y", usageCount: 2, usagePercent: 100 }],
          moves: [{ id: "fakeout", name: "Fake Out", usageCount: 2, usagePercent: 100 }],
          natures: [{ id: "timid", name: "Timid", usageCount: 2, usagePercent: 100 }],
          teras: [{ id: "fire", name: "Fire", usageCount: 2, usagePercent: 100 }],
        },
      },
    ],
    abilities: [{ id: "lightningrod", name: "Lightning Rod", usageCount: 2, usagePercent: 100 }],
    items: [{ id: "raichunitey", name: "Raichunite Y", usageCount: 2, usagePercent: 100 }],
    moves: [{ id: "fakeout", name: "Fake Out", usageCount: 2, usagePercent: 100 }],
  };

  const merged = mergeLimitlessUsage(
    {
      pokemon: [
        {
          id: "raichu",
          name: "Raichu",
          champions: {
            legal: true,
            source: "Legacy Catalog",
            sourceUrl: "https://example.test/raichu",
            usageCount: 418,
          },
        },
        {
          id: "pikachu",
          name: "Pikachu",
          champions: {
            legal: true,
            source: "Legacy Catalog",
            sourceUrl: "https://example.test/pikachu",
            usageCount: 8,
          },
        },
      ],
      abilities: [{ id: "lightningrod", name: "Lightning Rod" }],
      items: [{ id: "raichunitey", name: "Raichunite Y" }],
      moves: [{ id: "fakeout", name: "Fake Out" }],
    },
    usage,
  );

  assert.deepEqual(merged.pokemon.map(({ id }) => id), ["pikachu", "raichu"]);
  assert.equal(merged.pokemon[1].champions.source, "Limitless");
  assert.equal(merged.pokemon[1].champions.catalogSource, undefined);
  assert.equal(merged.pokemon[1].champions.usageCount, 2);
  assert.equal(merged.pokemon[1].champions.usage.items[0].id, "raichunitey");
  assert.equal("teras" in merged.pokemon[1].champions.usage, false);
  assert.equal(merged.pokemon[0].champions.source, undefined);
  assert.equal(merged.pokemon[0].champions.usageCount, undefined);
  assert.equal(merged.pokemon[0].champions.catalogSource, undefined);
});

test("drops unmatched usage rows and malformed nested catalog usage", () => {
  const merged = mergeLimitlessUsage(
    {
      pokemon: [
        { id: "raichu", name: "Raichu", champions: { legal: true } },
        { id: "stale", name: "Stale", champions: { source: "Limitless", usageCount: 1 } },
      ],
      abilities: [{ id: "lightningrod", name: "Lightning Rod", champions: { legal: true } }],
      items: [{ id: "raichunitey", name: "Raichunite Y", champions: { legal: true } }],
      moves: [
        { id: "fakeout", name: "Fake Out", champions: { legal: true } },
        { id: "illegalmove", name: "Illegal Move", champions: { legal: false } },
      ],
    },
    {
      pokemon: [
        {
          id: "raichu",
          name: "Raichu",
          usageCount: 2,
          usagePercent: 100,
          usage: {
            abilities: [
              { id: "lightningrod", name: "Lightning Rod", usageCount: 2, usagePercent: 100 },
              { id: "typoability", name: "Typo Ability", usageCount: 1, usagePercent: 50 },
            ],
            items: [
              { id: "raichunitey", name: "Raichunite Y", usageCount: 2, usagePercent: 100 },
              { id: "typoitem", name: "Typo Item", usageCount: 1, usagePercent: 50 },
            ],
            moves: [
              { id: "fakeout", name: "Fake Out", usageCount: 2, usagePercent: 100 },
              { id: "typomove", name: "Typo Move", usageCount: 1, usagePercent: 50 },
              { id: "illegalmove", name: "Illegal Move", usageCount: 1, usagePercent: 50 },
            ],
          },
        },
        { id: "unknownpokemon", name: "Unknown Pokémon", usageCount: 1, usagePercent: 50, usage: {} },
      ],
      abilities: [
        { id: "lightningrod", name: "Lightning Rod", usageCount: 2, usagePercent: 100 },
        { id: "typoability", name: "Typo Ability", usageCount: 1, usagePercent: 50 },
      ],
      items: [
        { id: "raichunitey", name: "Raichunite Y", usageCount: 2, usagePercent: 100 },
        { id: "typoitem", name: "Typo Item", usageCount: 1, usagePercent: 50 },
      ],
      moves: [
        { id: "fakeout", name: "Fake Out", usageCount: 2, usagePercent: 100 },
        { id: "typomove", name: "Typo Move", usageCount: 1, usagePercent: 50 },
        { id: "illegalmove", name: "Illegal Move", usageCount: 1, usagePercent: 50 },
      ],
    },
  );

  assert.deepEqual(merged.pokemon.map(({ id }) => id), ["raichu"]);
  assert.deepEqual(merged.abilities.map(({ id }) => id), ["lightningrod"]);
  assert.deepEqual(merged.items.map(({ id }) => id), ["raichunitey"]);
  assert.deepEqual(merged.moves.map(({ id }) => id), ["fakeout", "illegalmove"]);
  assert.deepEqual(merged.pokemon[0].champions.usage.abilities.map(({ id }) => id), ["lightningrod"]);
  assert.deepEqual(merged.pokemon[0].champions.usage.items.map(({ id }) => id), ["raichunitey"]);
  assert.deepEqual(merged.pokemon[0].champions.usage.moves.map(({ id }) => id), ["fakeout"]);
  assert.equal(merged.moves.find(({ id }) => id === "illegalmove").champions.usageCount, undefined);
});

test("keeps Smogon SP spreads when merging or clearing Limitless usage", () => {
  const spreads = [{ name: "Jolly:2/32/0/0/0/32", usageCount: 60, usagePercent: 60 }];
  const usage = {
    pokemon: [
      {
        id: "raichu",
        name: "Raichu",
        usageCount: 2,
        usagePercent: 100,
        usage: { abilities: [], items: [], moves: [], natures: [] },
      },
    ],
    abilities: [],
    items: [],
    moves: [],
  };

  const merged = mergeLimitlessUsage(
    {
      pokemon: [
        {
          id: "raichu",
          name: "Raichu",
          champions: { legal: true, spreadsMeta: { source: "Smogon" }, usage: { spreads } },
        },
        {
          id: "pikachu",
          name: "Pikachu",
          champions: {
            legal: true,
            source: "Limitless",
            usageCount: 4,
            spreadsMeta: { source: "Smogon" },
            usage: {
              spreads,
              moves: [{ id: "fakeout", name: "Fake Out" }],
              speedProfiles: [{ nature: "Jolly" }],
            },
          },
        },
      ],
      abilities: [],
      items: [],
      moves: [],
    },
    usage,
  );

  const [pikachu, raichu] = merged.pokemon;
  assert.deepEqual(raichu.champions.usage.spreads, spreads);
  assert.deepEqual(raichu.champions.usage.abilities, []);
  assert.equal(raichu.champions.spreadsMeta.source, "Smogon");
  assert.equal(raichu.champions.legal, true);

  assert.deepEqual(pikachu.champions.usage, { spreads });
  assert.equal(pikachu.champions.usageCount, undefined);
  assert.equal(pikachu.champions.spreadsMeta.source, "Smogon");
  assert.equal(pikachu.champions.legal, true);
});


function regulationFetcher(eventsByFormat, requestedUrls = []) {
  return async (url) => {
    requestedUrls.push(url);
    const parsed = new URL(url);
    if (parsed.pathname === "/api/tournaments") {
      return eventsByFormat[parsed.searchParams.get("format")] ?? [];
    }
    const id = parsed.pathname.split("/").at(-2);
    const tournament = Object.values(eventsByFormat).flat().find((event) => event.id === id);
    if (!tournament) throw new Error(`Unexpected URL: ${url}`);
    if (parsed.pathname.endsWith("/standings")) return [{
      player: "winner", placing: 1,
      decklist: [{ id: tournament.format === "M-D" ? "raichu" : "pikachu", name: tournament.format === "M-D" ? "Raichu" : "Pikachu" }],
    }];
    if (parsed.pathname.endsWith("/details")) return { phases: [{ phase: 1, type: "SINGLE_BRACKET" }] };
    if (parsed.pathname.endsWith("/pairings")) return [{ phase: 1, player1: "winner" }];
    throw new Error(`Unexpected URL: ${url}`);
  };
}

function regulationEvents(format, count = 3) {
  return Array.from({ length: count }, (_, index) => ({
    id: `${format}-${index}`, game: "VGC", format,
    date: `2026-09-${String(10 + index).padStart(2, "0")}`,
  }));
}

test("archives all Champions regulations with independent limits and current-only usage", async () => {
  const requestedUrls = [];
  const events = Object.fromEntries(["M-D", "M-C", "M-B", "M-A"].map((format) => [format, regulationEvents(format)]));
  // A query response may contain unrelated rows; these must not leak into either output.
  events["M-D"].push({ id: "sv-event", game: "VGC", format: "I", date: "2026-10-01" });
  const { usage, teams } = await downloadLimitlessChampionsData({
    fetcher: regulationFetcher(events, requestedUrls), apiDelayMs: 0, archiveLimit: 2,
  });
  assert.equal(teams.format, "M-D");
  assert.equal(teams.tournaments.length, 8);
  for (const format of ["M-D", "M-C", "M-B", "M-A"]) {
    assert.deepEqual(teams.tournaments.filter((event) => event.format === format).map(({ id }) => id), [
      `${format}-2`, `${format}-1`,
    ]);
  }
  assert.equal(usage.tournamentCount, 3);
  assert.equal(usage.teamCount, 3);
  assert.deepEqual(usage.pokemon.map(({ id }) => id), ["raichu"]);
  const queries = requestedUrls.filter((url) => new URL(url).pathname === "/api/tournaments");
  assert.deepEqual(queries.map((url) => new URL(url).searchParams.get("format")), ["M-D", "M-C", "M-B", "M-A"]);
  assert.ok(queries.every((url) => new URL(url).searchParams.get("limit") === "50"));
  assert.equal(new Set(requestedUrls).size, requestedUrls.length, "each resource is downloaded once");
  assert.equal(requestedUrls.some((url) => url.includes("sv-event")), false);
});

test("fallback reuses M-C resources and archives M-B without mixing usage", async () => {
  const requestedUrls = [];
  const { usage, teams } = await downloadLimitlessChampionsData({
    fetcher: regulationFetcher({ "M-C": regulationEvents("M-C", 1), "M-B": regulationEvents("M-B", 1) }, requestedUrls),
    apiDelayMs: 0,
  });
  assert.equal(teams.format, "M-C");
  assert.deepEqual(new Set(teams.tournaments.map(({ format }) => format)), new Set(["M-C", "M-B"]));
  assert.equal(usage.tournamentCount, 1);
  assert.equal(usage.teamCount, 1);
  assert.equal(new Set(requestedUrls).size, requestedUrls.length);
});

test("an explicit earlier regulation archives only it and its predecessors", async () => {
  const requestedUrls = [];
  const { teams, usage } = await downloadLimitlessChampionsData({
    format: "M-C", apiDelayMs: 0,
    fetcher: regulationFetcher({ "M-C": regulationEvents("M-C", 1), "M-B": regulationEvents("M-B", 1) }, requestedUrls),
  });
  assert.equal(teams.format, "M-C");
  assert.equal(usage.tournamentCount, 1);
  assert.deepEqual(requestedUrls.filter((url) => new URL(url).pathname === "/api/tournaments")
    .map((url) => new URL(url).searchParams.get("format")), ["M-C", "M-B", "M-A"]);
});

test("explicit non-Champions overrides preserve single-format downloads", async () => {
  const requestedUrls = [];
  const { usage, teams } = await downloadLimitlessChampionsData({
    format: "I", apiDelayMs: 0,
    fetcher: regulationFetcher({ I: regulationEvents("I", 1) }, requestedUrls),
  });
  assert.equal(teams.format, "I");
  assert.equal(usage.tournamentCount, 1);
  assert.deepEqual(requestedUrls.filter((url) => new URL(url).pathname === "/api/tournaments")
    .map((url) => new URL(url).searchParams.get("format")), ["I"]);
});


test("bounds each regulation query to its requested sample and archive cap", async () => {
  const requestedUrls = [];
  const events = Object.fromEntries(["M-D", "M-C", "M-B", "M-A"].map((format) => [format,
    Array.from({ length: 52 }, (_, index) => ({
      id: `${format}-${index}`, game: "VGC", format,
      date: new Date(Date.UTC(2026, 8, 1 + index)).toISOString(),
    })),
  ]));
  const { usage, teams } = await downloadLimitlessChampionsData({
    fetcher: regulationFetcher(events, requestedUrls), apiDelayMs: 0,
  });
  assert.equal(usage.tournamentCount, 50);
  assert.equal(teams.tournaments.length, 200);
  for (const format of ["M-D", "M-C", "M-B", "M-A"]) {
    const tournaments = teams.tournaments.filter((event) => event.format === format);
    assert.equal(tournaments.length, 50);
    assert.equal(tournaments[0].id, `${format}-51`);
    assert.equal(tournaments.at(-1).id, `${format}-2`);
    assert.equal(requestedUrls.some((url) => url.includes(`/tournaments/${format}-0/`)), false);
  }
});


test("an explicit game override retains the existing fallback without Champions expansion", async () => {
  const requestedUrls = [];
  const { usage, teams } = await downloadLimitlessChampionsData({
    game: "OTHER", apiDelayMs: 0,
    fetcher: regulationFetcher({ "M-C": regulationEvents("M-C", 1) }, requestedUrls),
  });
  assert.equal(usage.tournamentCount, 1);
  assert.equal(teams.format, "M-C");
  assert.deepEqual(requestedUrls.filter((url) => new URL(url).pathname === "/api/tournaments")
    .map((url) => new URL(url).searchParams.get("format")), ["M-D", "M-C"]);
});
