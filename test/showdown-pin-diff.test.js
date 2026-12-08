import test from "node:test";
import assert from "node:assert/strict";

import {
  diffCatalogs,
  escapeMarkdown,
  showdownPinSummary,
  summaryMarkdown,
  upstreamSection,
} from "../scripts/showdown-pin-diff.mjs";

const legal = { legal: true };
const illegal = { legal: false };

function mon(id, name, overrides = {}) {
  return {
    id,
    name,
    baseSpecies: name,
    types: ["Normal"],
    baseStats: { hp: 50, atk: 50, def: 50, spa: 50, spd: 50, spe: 50 },
    abilities: ["Run Away"],
    moves: ["tackle"],
    champions: legal,
    ...overrides,
  };
}

const before = {
  pokemon: [
    mon("rattata", "Rattata"),
    mon("heatran", "Heatran", { champions: illegal }),
    mon("pidgey", "Pidgey", { champions: { legal: true, usage: { count: 9 } } }),
  ],
  moves: [
    { id: "tackle", name: "Tackle", basePower: 40, accuracy: 100, champions: legal },
    { id: "rockslide", name: "Rock Slide", basePower: 75, accuracy: 90, secondary: { chance: 30 }, shortDesc: "30% flinch.", champions: legal },
    { id: "bite", name: "Bite", champions: legal },
  ],
  items: [{ id: "assaultvest", name: "Assault Vest", champions: illegal }],
  abilities: [{ id: "toxicboost", name: "Toxic Boost", shortDesc: "1.5x.", champions: legal }],
};

const after = {
  pokemon: [
    mon("rattata", "Rattata", { baseStats: { ...before.pokemon[0].baseStats, spe: 72 }, moves: ["tackle", "bite"] }),
    mon("heatran", "Heatran"),
    mon("pidgey", "Pidgey"),
  ],
  moves: [
    { id: "tackle", name: "Tackle", basePower: 40, accuracy: 100, champions: legal, aliases: ["撞擊"] },
    { id: "rockslide", name: "Rock Slide", basePower: 75, accuracy: 95, secondary: { chance: 20 }, shortDesc: "20% flinch.", champions: legal },
    { id: "bite", name: "Bite", champions: illegal },
  ],
  items: [{ id: "assaultvest", name: "Assault Vest", champions: legal }],
  abilities: [{ id: "toxicboost", name: "Toxic Boost", shortDesc: "2x physical power.", champions: legal }],
};

test("diffCatalogs reports legality, stat, move, learnset and text changes for Champions-legal entries", () => {
  const diff = diffCatalogs(before, after);
  assert.deepEqual(diff.pokemon.added, ["Heatran"]);
  assert.deepEqual(diff.pokemon.removed, []);
  assert.deepEqual(diff.pokemon.changed, [{ name: "Rattata", changes: ["base stats Spe 50 → 72"] }]);
  assert.deepEqual(diff.learnsets, [{ name: "Rattata", gained: ["Bite"], lost: [] }]);
  assert.deepEqual(diff.moves.removed, ["Bite"]);
  assert.deepEqual(diff.moves.changed, [
    {
      name: "Rock Slide",
      changes: ["accuracy 90 → 95", "effect details changed (secondary)", "now reads “20% flinch.”"],
    },
  ]);
  assert.deepEqual(diff.items.added, ["Assault Vest"]);
  assert.deepEqual(diff.abilities.changed, [{ name: "Toxic Boost", changes: ["now reads “2x physical power.”"] }]);
});

test("summaryMarkdown renders sections and says when nothing changed", () => {
  const text = summaryMarkdown(diffCatalogs(before, after));
  assert.match(text, /\*\*Newly legal Pokémon and forms \(1\):\*\* Heatran/);
  assert.match(text, /- Rock Slide: accuracy 90 → 95/);
  assert.match(text, /#### Learnsets\n\n- Bite: newly learned by Rattata/);
  const empty = summaryMarkdown(diffCatalogs(before, before));
  assert.match(empty, /No Champions-legal Pokémon, move, item, ability or learnset changes/);
});

test("upstream text is escaped so it cannot add links, HTML or mentions", () => {
  assert.equal(escapeMarkdown("[x](http://e) <b>@someone</b>\nnext"), "\\[x\\]\\(http://e\\) \\<b\\>@​someone\\</b\\> next");
});

test("upstreamSection lists changed mod files and only commits in the compared range", () => {
  const compare = {
    files: [
      { filename: "data/mods/champions/moves.ts", additions: 3, deletions: 1 },
      { filename: "server/chat.ts", additions: 9, deletions: 9 },
    ],
    commits: [{ sha: "b" }, { sha: "c" }],
  };
  const commits = [
    { sha: "c", commit: { message: "Champions: Fix Rock Slide\n\nbody" } },
    { sha: "b", commit: { message: "Champions: Ban @item" } },
    { sha: "a", commit: { message: "Older" } },
  ];
  const text = upstreamSection({ compare, commits, from: "a" }).join("\n");
  assert.match(text, /`moves\.ts` \(\+3\/−1\)/);
  assert.doesNotMatch(text, /chat\.ts/);
  assert.match(text, /- Champions: Fix Rock Slide\n- Champions: Ban @​item/);
  assert.doesNotMatch(text, /Older/);
  assert.deepEqual(upstreamSection({ compare: { message: "Not Found" } }), []);
});

test("showdownPinSummary refuses non-SHA pins before fetching anything", async () => {
  let fetched = false;
  await assert.rejects(
    showdownPinSummary({
      repo: "smogon/pokemon-showdown",
      from: "master",
      to: "2".repeat(40),
      fetcher: () => {
        fetched = true;
        return "";
      },
    }),
    /Invalid pins/,
  );
  assert.equal(fetched, false);
});
