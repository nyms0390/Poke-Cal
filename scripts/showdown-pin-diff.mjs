// Summarizes, in plain English, what a Showdown pin bump changes for Pokémon Champions. Run by
// the `summarize` job of .github/workflows/bump-showdown.yml (read-only, no credentials), whose
// output becomes part of the "Bump Showdown pin" pull-request body.
//
//   node scripts/showdown-pin-diff.mjs --from <sha> --to <sha> --out <file.md>
//       [--repo smogon/pokemon-showdown] [--compare <compare.json>] [--commits <commits.json>]
//
// It builds the Showdown catalogs at both commits with the same code the weekly sync uses
// (`downloadEverything` in sync-pokemon-data.mjs, so upstream TypeScript only runs in the
// permission-restricted child process) and compares the Champions-legal entries: species, moves,
// items and abilities that became legal or illegal, and changed stats, types, abilities,
// learnsets, move numbers and effect text. `--compare` (GitHub compare API JSON) and `--commits`
// (GitHub commits API JSON for data/mods/champions/) add the changed mod files and commit titles.
import { writeFile, readFile } from "node:fs/promises";

import { downloadEverything } from "./sync-pokemon-data.mjs";
import { fetchText, argumentValue, isMainModule } from "./lib/sync-utils.mjs";
import { isValidShowdownPin } from "../src/data/champions-data.js";

export const CHAMPIONS_MOD_PATH = "data/mods/champions/";
const MAX_LISTED = 40;
const MAX_SUMMARY_LENGTH = 40_000;

const STAT_LABELS = { hp: "HP", atk: "Atk", def: "Def", spa: "SpA", spd: "SpD", spe: "Spe" };
const MOVE_FIELDS = {
  basePower: "power",
  accuracy: "accuracy",
  pp: "PP",
  priority: "priority",
  type: "type",
  category: "category",
  target: "target",
  critRatio: "crit ratio",
};
const TEXT_FIELDS = ["shortDesc", "desc"];
// Keys that never describe a mechanic (names, aliases, sprites, Limitless usage, legality,
// which is reported separately).
const IGNORED_KEYS = new Set([
  "id", "name", "num", "aliases", "champions", "spritenum", "contestType", "gen",
  "block", "start", "end", "activate", "fail", "isNonstandard", ...TEXT_FIELDS,
]);

// Escapes upstream text for a GitHub Markdown body: no HTML, no @mentions, no links or
// formatting smuggled in through names or commit titles.
export function escapeMarkdown(text) {
  return String(text ?? "")
    .replace(/[\r\n]+/g, " ")
    .replace(/[\\`*_{}[\]()<>#|!~]/g, (character) => `\\${character}`)
    .replace(/@/g, "@​")
    .trim();
}

function isLegal(entry) {
  return entry?.champions?.legal === true;
}

function legalById(entries = []) {
  return new Map(entries.filter(isLegal).map((entry) => [entry.id, entry]));
}

function formatValue(value) {
  if (value === true) return "always hits";
  if (value === undefined || value === null) return "none";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

function sameJson(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

function listNames(names) {
  const sorted = [...names].sort((a, b) => a.localeCompare(b));
  const shown = sorted.slice(0, MAX_LISTED).map(escapeMarkdown).join(", ");
  return sorted.length > MAX_LISTED ? `${shown}, and ${sorted.length - MAX_LISTED} more` : shown;
}

// Text, then named fields, then any other changed key (secondary effects, flags, boosts...).
function entryChanges(before, after, namedFields = {}) {
  const changes = [];
  for (const [key, label] of Object.entries(namedFields)) {
    if (!sameJson(before[key], after[key])) {
      changes.push(`${label} ${formatValue(before[key])} → ${formatValue(after[key])}`);
    }
  }
  const other = [...new Set([...Object.keys(before), ...Object.keys(after)])]
    .filter((key) => !IGNORED_KEYS.has(key) && !(key in namedFields))
    .filter((key) => !sameJson(before[key], after[key]))
    .sort();
  if (other.length > 0) changes.push(`effect details changed (${other.join(", ")})`);
  const textChanged = TEXT_FIELDS.some((key) => !sameJson(before[key], after[key]));
  if (textChanged) {
    const text = after.shortDesc || after.desc;
    changes.push(text ? `now reads “${text}”` : "description changed");
  }
  return changes;
}

function pokemonChanges(before, after) {
  const changes = [];
  if (!sameJson(before.types, after.types)) {
    changes.push(`type ${before.types.join("/")} → ${after.types.join("/")}`);
  }
  const stats = Object.keys(STAT_LABELS)
    .filter((stat) => before.baseStats?.[stat] !== after.baseStats?.[stat])
    .map((stat) => `${STAT_LABELS[stat]} ${before.baseStats?.[stat]} → ${after.baseStats?.[stat]}`);
  if (stats.length > 0) changes.push(`base stats ${stats.join(", ")}`);
  if (!sameJson(before.abilities, after.abilities)) {
    changes.push(`abilities ${before.abilities.join(", ")} → ${after.abilities.join(", ")}`);
  }
  if (before.champions?.tier !== after.champions?.tier && before.champions?.tier && after.champions?.tier) {
    changes.push(`tier ${before.champions.tier} → ${after.champions.tier}`);
  }
  return changes;
}

function diffKind(beforeEntries, afterEntries, describe) {
  const before = legalById(beforeEntries);
  const after = legalById(afterEntries);
  const added = [...after.values()].filter((entry) => !before.has(entry.id)).map((entry) => entry.name);
  const removed = [...before.values()].filter((entry) => !after.has(entry.id)).map((entry) => entry.name);
  const changed = [];
  for (const [id, entry] of after) {
    if (!before.has(id)) continue;
    const changes = describe(before.get(id), entry);
    if (changes.length > 0) changed.push({ name: entry.name, changes });
  }
  changed.sort((a, b) => a.name.localeCompare(b.name));
  return { added, removed, changed };
}

// Compares two catalog sets (`{ pokemon, moves, items, abilities }` as built by the sync).
export function diffCatalogs(before, after) {
  const pokemon = diffKind(before.pokemon, after.pokemon, pokemonChanges);
  const learnsets = [];
  const beforePokemon = legalById(before.pokemon);
  const moveNames = new Map((after.moves ?? []).map((move) => [move.id, move.name]));
  for (const entry of legalById(after.pokemon).values()) {
    const previous = beforePokemon.get(entry.id);
    if (!previous) continue;
    const old = new Set(previous.moves ?? []);
    const now = new Set(entry.moves ?? []);
    const gained = [...now].filter((id) => !old.has(id)).map((id) => moveNames.get(id) ?? id);
    const lost = [...old].filter((id) => !now.has(id)).map((id) => moveNames.get(id) ?? id);
    if (gained.length || lost.length) learnsets.push({ name: entry.name, gained, lost });
  }
  learnsets.sort((a, b) => a.name.localeCompare(b.name));
  return {
    pokemon,
    learnsets,
    moves: diffKind(before.moves, after.moves, (a, b) => entryChanges(a, b, MOVE_FIELDS)),
    items: diffKind(before.items, after.items, (a, b) => entryChanges(a, b)),
    abilities: diffKind(before.abilities, after.abilities, (a, b) => entryChanges(a, b)),
  };
}

function kindSection(title, { added, removed, changed }, nouns) {
  const lines = [];
  if (added.length) lines.push(`- **Newly legal ${nouns} (${added.length}):** ${listNames(added)}`);
  if (removed.length) lines.push(`- **No longer legal (${removed.length}):** ${listNames(removed)}`);
  for (const { name, changes } of changed.slice(0, MAX_LISTED)) {
    lines.push(`- ${escapeMarkdown(name)}: ${changes.map(escapeMarkdown).join("; ")}`);
  }
  if (changed.length > MAX_LISTED) lines.push(`- …and ${changed.length - MAX_LISTED} more changed ${nouns}`);
  return lines.length ? [`#### ${title}`, "", ...lines, ""] : [];
}

// Grouped by move ("Psych Up: newly learned by …"), which reads better than one line per Pokémon.
function learnsetSection(learnsets) {
  if (!learnsets.length) return [];
  const byMove = new Map();
  for (const { name, gained, lost } of learnsets) {
    for (const [moves, verb] of [[gained, "newly learned by"], [lost, "no longer learned by"]]) {
      for (const move of moves) {
        const key = `${move}\u0000${verb}`;
        if (!byMove.has(key)) byMove.set(key, { move, verb, pokemon: [] });
        byMove.get(key).pokemon.push(name);
      }
    }
  }
  const groups = [...byMove.values()].sort((a, b) => a.move.localeCompare(b.move) || a.verb.localeCompare(b.verb));
  const lines = groups
    .slice(0, MAX_LISTED)
    .map(({ move, verb, pokemon }) => `- ${escapeMarkdown(move)}: ${verb} ${listNames(pokemon)}`);
  if (groups.length > MAX_LISTED) lines.push(`- …and ${groups.length - MAX_LISTED} more moves`);
  return ["#### Learnsets", "", ...lines, ""];
}

// `compare`: GitHub compare API response; `commits`: GitHub commits API response for the mod path.
export function upstreamSection({ compare, commits, from } = {}) {
  const lines = [];
  const hasFiles = Array.isArray(compare?.files);
  const files = hasFiles ? compare.files.filter((file) => file.filename?.startsWith(CHAMPIONS_MOD_PATH)) : [];
  if (files.length) {
    lines.push(
      `Changed files under \`${CHAMPIONS_MOD_PATH}\`: ` +
        files
          .map((file) => `\`${file.filename.slice(CHAMPIONS_MOD_PATH.length).replace(/`/g, "")}\` (+${file.additions}/−${file.deletions})`)
          .join(", "),
      "",
    );
  } else if (hasFiles) {
    lines.push(`No files under \`${CHAMPIONS_MOD_PATH}\` changed.`, "");
  }
  // The commits API lists history before `from` too: keep only commits in the compared range
  // (or, without a comparison, stop at `from`).
  const inRange = Array.isArray(compare?.commits) ? new Set(compare.commits.map((commit) => commit.sha)) : undefined;
  const titles = [];
  for (const commit of Array.isArray(commits) ? commits : []) {
    if (commit.sha === from) break;
    if (inRange && !inRange.has(commit.sha)) continue;
    const title = String(commit.commit?.message ?? "").split(/\r?\n/)[0];
    if (title) titles.push(`- ${escapeMarkdown(title.slice(0, 160))}`);
  }
  if (titles.length) lines.push("Upstream commits touching the Champions mod:", "", ...titles.slice(0, MAX_LISTED), "");
  return lines;
}

export function summaryMarkdown(diff, upstream = {}) {
  const sections = [
    ...kindSection("Pokémon", diff.pokemon, "Pokémon and forms"),
    ...kindSection("Moves", diff.moves, "moves"),
    ...kindSection("Items", diff.items, "items"),
    ...kindSection("Abilities", diff.abilities, "abilities"),
    ...learnsetSection(diff.learnsets),
  ];
  const lines = ["### What changes for Champions", ""];
  if (sections.length) {
    lines.push(
      "Champions-legal catalog differences between the old and new pin, as the data sync will build them:",
      "",
      ...sections,
    );
  } else {
    lines.push("No Champions-legal Pokémon, move, item, ability or learnset changes in the synced catalogs.", "");
  }
  lines.push(
    "Battle mechanics coded in the mod's scripts or conditions (not catalog data) are not listed above; see the files and commits below.",
    "",
    ...upstreamSection(upstream),
  );
  let text = lines.join("\n");
  if (text.length > MAX_SUMMARY_LENGTH) {
    text = `${text.slice(0, MAX_SUMMARY_LENGTH)}\n\n…summary truncated; see the compare link.\n`;
  }
  return text;
}

// Fetches each URL once (PokeAPI files are identical for both commits).
function cachedFetcher(fetcher = fetchText) {
  const cache = new Map();
  return (url) => {
    if (!cache.has(url)) cache.set(url, fetcher(url));
    return cache.get(url);
  };
}

export async function showdownPinSummary({ repo, from, to, fetcher, upstream } = {}) {
  const fromPin = { repo, commit: from };
  const toPin = { repo, commit: to };
  if (!isValidShowdownPin(fromPin) || !isValidShowdownPin(toPin)) {
    throw new Error(`Invalid pins: ${from} -> ${to}`);
  }
  const fetchOnce = cachedFetcher(fetcher);
  const before = await downloadEverything(fetchOnce, { pin: fromPin });
  const after = await downloadEverything(fetchOnce, { pin: toPin });
  return summaryMarkdown(diffCatalogs(before, after), { ...upstream, from });
}

async function readJsonFile(path) {
  if (!path) return undefined;
  try {
    return JSON.parse(await readFile(path, "utf8"));
  } catch (error) {
    console.warn(`Ignoring ${path}: ${error.message}`);
    return undefined;
  }
}

if (isMainModule(import.meta.url)) {
  try {
    const argv = process.argv;
    const out = argumentValue(argv, "--out");
    if (!out) throw new Error("--out <file> is required");
    const summary = await showdownPinSummary({
      repo: argumentValue(argv, "--repo") ?? "smogon/pokemon-showdown",
      from: argumentValue(argv, "--from"),
      to: argumentValue(argv, "--to"),
      upstream: {
        compare: await readJsonFile(argumentValue(argv, "--compare")),
        commits: await readJsonFile(argumentValue(argv, "--commits")),
      },
    });
    await writeFile(out, summary);
    console.log(summary);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
