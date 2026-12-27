import {
  formatMoveAccuracy,
  formatMovePower,
  formatUsagePercent,
  localizedEffectText,
  resolvePokemonAbilities,
  applyScopedUsage,
  resolveChampionsPokemonMoves,
  sortByGameMoveOrder,
  sortMoves,
  normalizeId,
} from "../data/catalog.js";
import { abilityTypeImmunity } from "../data/ability-immunities.js";
import { activeSetFromState, createActiveSetStore } from "../data/active-set.js";
import { commonTeammates, megaFamily } from "../data/pokemon.js";
import { championsDefaultsForPokemon, parseUsageSpread, topUsageEntry } from "../data/usage-defaults.js";
import { ncpActiveSet } from "../data/ncp-data.js";
import { totalBaseStats } from "../engine/stats.js";
import { defensiveMatchups } from "../engine/type-chart.js";
import {
  getLocale,
  initI18n,
  localizedName,
  localizedSpreadName,
  localizedTerm,
  onLocaleChange,
  translateSubtree,
  t,
  toTraditionalChinese,
} from "../i18n.js";
import { formatChampionsUsage } from "../i18n-formatters.js";
import { catalogLoadedStatus, loadCatalogs, rankByUsage, rankObservedUsage, showStatus } from "./bootstrap.js";
import {
  browserStorage,
  FULL_STAT_LABELS,
  itemLabel,
  moveCategoryMark,
  moveChip,
  moveNameCell,
  movePropertyCell,
  natureLabel,
  optionElement,
  pokemonSpriteElements,
  pokemonSpriteUrls,
  searchResultFocusIndex,
  setRow,
  textCell,
  typeBadge,
} from "./components.js";
import { abilityTerm, itemTerm } from "./entry-tooltip.js";
import { buildSheet, spStrip } from "./build-sheet.js";
import { lookupBrowseEntries, lookupQueryAfterSelect } from "./lookup-browse.js";

const elements = {
  search: document.querySelector("#pokemon-search"),
  results: document.querySelector("#search-results"),
  browseContext: document.querySelector("#browse-context"),
  selectedCalculator: document.querySelector("#selected-calculator"),
  selectedSprite: document.querySelector("#selected-sprite"),
  selectedName: document.querySelector("#selected-name"),
  selectedTypes: document.querySelector("#selected-types"),
  selectedAlias: document.querySelector("#selected-alias"),
  selectedUsage: document.querySelector("#selected-usage"),
  selectedUsageSource: document.querySelector("#selected-usage-source"),
  baseStats: document.querySelector("#base-stats"),
  baseStatTotal: document.querySelector("#base-stat-total"),
  baseStatTotalCell: document.querySelector(".base-stat-total"),
  formField: document.querySelector("#form-field"),
  form: document.querySelector("#form"),
  commonBuildCard: document.querySelector("#common-build-card"),
  commonBuildHeadline: document.querySelector("#common-build-headline"),
  commonBuildSource: document.querySelector("#common-build-source"),
  commonBuildFacts: document.querySelector("#common-build-facts"),
  commonBuildCalculator: document.querySelector("#common-build-calculator"),
  typeMatchupCard: document.querySelector("#type-matchup-card"),
  typeMatchupList: document.querySelector("#type-matchup-list"),
  typeMatchupNote: document.querySelector("#type-matchup-note"),
  teammatesCard: document.querySelector("#teammates-card"),
  teammatesMeta: document.querySelector("#teammates-meta"),
  teammateList: document.querySelector("#teammate-list"),
  spreadCount: document.querySelector("#spread-count"),
  spreadList: document.querySelector("#spread-list"),
  ncpSetCount: document.querySelector("#ncp-set-count"),
  ncpSetList: document.querySelector("#ncp-set-list"),
  abilityCount: document.querySelector("#ability-count"),
  abilityList: document.querySelector("#ability-list"),
  itemCount: document.querySelector("#item-count"),
  itemList: document.querySelector("#item-list"),
  itemListToggle: document.querySelector("#item-list-toggle"),
  moveCount: document.querySelector("#move-count"),
  moveList: document.querySelector("#move-list"),
  moveSortButtons: [...document.querySelectorAll(".move-sort-button")],
  status: document.querySelector("#status"),
};

const TEAMMATE_DISPLAY_LIMIT = 8;

let pokemon = [];
let abilityLookup = new Map();
let moveLookup = new Map();
let itemLookup = new Map();
let items = [];
let selectedPokemon = null;
let selectedFamily = [];
let selectedMoves = [];
let moveSort = { key: "", direction: "" };
// Items show the most used first and the rest behind "Show all"; the move pool always shows whole
// (owner chose, 2026-12-11).
const COLLAPSED_ITEMS = 6;
let itemsExpanded = false;
let selectedItems = [];
let catalogs = null;
const activeSetStore = createActiveSetStore(browserStorage());

initI18n();
elements.search.setAttribute("aria-autocomplete", "list");
elements.search.setAttribute("aria-haspopup", "listbox");
elements.search.setAttribute("aria-expanded", "true");
elements.search.addEventListener("input", () => renderBrowseList());
elements.search.addEventListener("keydown", handleSearchKeydown);
elements.results.addEventListener("keydown", handleBrowseKeydown);
fitSidebarToViewport();
initialize();

onLocaleChange(() => {
  if (catalogs) showStatus(elements.status, catalogLoadedStatus(catalogs), { quiet: true });
  if (!selectedPokemon) return;
  renderFormOptions();
  selectForm(selectedPokemon, { syncActive: false, resetMoveSort: false });
});

async function initialize() {
  const data = await loadCatalogs({
    onStatus: (text, phase) => {
      showStatus(elements.status, text, { quiet: phase === "loaded" });
    },
  });
  if (!data) return;
  catalogs = data;
  pokemon = data.pokemon;
  abilityLookup = data.abilityLookup;
  moveLookup = data.moveLookup;
  itemLookup = data.itemLookup;
  items = data.items;
  const activeSet = activeSetStore.readSet();
  const activePokemon = pokemon.find(({ id }) => id === activeSet?.pokemonId);
  selectPokemon(activePokemon ?? pokemon.find(({ id }) => id === "pikachu") ?? pokemon[0], {
    syncActive: !activePokemon,
  });
}

elements.form.addEventListener("input", () => {
  const form = selectedFamily.find(({ id }) => id === elements.form.value);
  if (form) {
    selectForm(form, { syncBrowse: false });
    keepSearchIfSelectedMatches();
    renderBrowseList();
  }
});

for (const button of elements.moveSortButtons) {
  button.addEventListener("click", () => {
    const key = button.dataset.sortKey;
    moveSort = moveSort.key === key
      ? { key, direction: moveSort.direction === "ascending" ? "descending" : "ascending" }
      : { key, direction: "ascending" };
    renderMoveList();
  });
}

elements.itemListToggle.addEventListener("click", () => {
  itemsExpanded = !itemsExpanded;
  renderItems();
  translateSubtree(elements.itemList);
  if (!itemsExpanded) elements.itemListToggle.scrollIntoView({ block: "nearest" });
});

function selectPokemon(entry, options = {}) {
  if (!entry) return;
  selectedFamily = megaFamily(pokemon, entry);
  renderFormOptions();
  selectForm(entry, { ...options, syncBrowse: false });
  keepSearchIfSelectedMatches();
  renderBrowseList();
}

function keepSearchIfSelectedMatches() {
  elements.search.value = lookupQueryAfterSelect(pokemon, selectedPokemon, elements.search.value, {
    abilityLookup,
    moveLookup,
    itemLookup,
  });
}

function renderFormOptions() {
  elements.form.replaceChildren(
    ...selectedFamily.map((entry) => optionElement(entry.id, localizedName(entry))),
  );
  elements.formField.hidden = selectedFamily.length === 1;
}

function renderBaseStats(entry) {
  elements.baseStats.replaceChildren(
    ...Object.entries(FULL_STAT_LABELS).map(([key, label]) => {
      const stat = document.createElement("div");
      stat.className = `base-stat${key === "spe" ? " speed-stat" : ""}`;
      const name = document.createElement("span");
      name.textContent = localizedTerm("stat", label);
      const value = document.createElement("strong");
      value.textContent = String(entry.baseStats[key]);
      stat.append(name, value);
      return stat;
    }),
  );
  elements.baseStats.append(elements.baseStatTotalCell);
}

function selectForm(entry, options = {}) {
  if (entry !== selectedPokemon) itemsExpanded = false;
  selectedPokemon = entry;
  if (options.resetMoveSort !== false) moveSort = { key: "", direction: "" };
  renderSelectedSprite(entry);
  elements.selectedName.textContent = localizedName(entry);
  elements.selectedTypes.replaceChildren(...(entry.types ?? []).map(typeBadge));
  elements.selectedAlias.textContent = getLocale() === "zh-TW"
    ? entry.name
    : entry.aliases.map(toTraditionalChinese).join(" · ") || entry.baseSpecies;
  elements.baseStatTotal.textContent = totalBaseStats(entry.baseStats);
  elements.form.value = entry.id;
  elements.selectedCalculator.href = `./battle.html?left=${encodeURIComponent(entry.id)}`;
  renderBaseStats(entry);
  if (options.syncActive !== false) persistActiveDefaults(entry);
  renderCatalog();
  if (options.syncBrowse !== false) renderBrowseList();
}

function renderBrowseList() {
  elements.browseContext.textContent = t(elements.search.value.trim()
    ? "lookup.browseResults"
    : "lookup.browsePopular");
  const matches = lookupBrowseEntries(pokemon, selectedPokemon, elements.search.value, {
    abilityLookup,
    moveLookup,
    itemLookup,
  });
  if (matches.length === 0) {
    const empty = document.createElement("p");
    empty.className = "lookup-browse-empty";
    empty.textContent = t("search.noMatches");
    elements.results.replaceChildren(empty);
    return;
  }
  elements.results.replaceChildren(...matches.map((entry) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "lookup-browse-row";
    button.id = `browse-${entry.id}`;
    button.setAttribute("role", "option");
    const selected = entry.id === selectedPokemon?.id;
    button.setAttribute("aria-selected", String(selected));
    if (selected) button.classList.add("is-selected");

    const sprite = document.createElement("img");
    sprite.alt = "";
    sprite.width = 52;
    sprite.height = 52;
    sprite.loading = "lazy";
    const [source, fallback] = pokemonSpriteUrls(entry);
    sprite.src = source;
    sprite.addEventListener("error", () => {
      if (sprite.src !== fallback) sprite.src = fallback;
      else sprite.hidden = true;
    });

    const names = document.createElement("span");
    names.className = "lookup-browse-names";
    const name = document.createElement("strong");
    name.textContent = localizedName(entry);
    const alias = document.createElement("small");
    alias.textContent = getLocale() === "zh-TW"
      ? entry.name
      : entry.aliases.map(toTraditionalChinese).join(" · ");
    names.append(name, alias);
    button.append(sprite, names);
    button.addEventListener("click", () => {
      selectPokemon(entry);
      elements.results.querySelector(`#browse-${entry.id}`)?.focus({ preventScroll: true });
    });
    return button;
  }));
}

function handleSearchKeydown(event) {
  if (event.isComposing || event.keyCode === 229) return;
  if (event.key === "Escape") {
    elements.search.value = "";
    renderBrowseList();
    return;
  }
  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    const rows = [...elements.results.querySelectorAll(".lookup-browse-row")];
    const row = event.key === "ArrowDown" ? rows[0] : rows.at(-1);
    if (row) {
      event.preventDefault();
      row.focus();
    }
    return;
  }
  if (event.key === "Enter") {
    const first = elements.results.querySelector(".lookup-browse-row");
    if (first) {
      event.preventDefault();
      first.click();
    }
  }
}

function handleBrowseKeydown(event) {
  if (event.key === "Escape") {
    event.preventDefault();
    elements.search.value = "";
    renderBrowseList();
    elements.search.focus();
    return;
  }
  if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
  const rows = [...elements.results.querySelectorAll(".lookup-browse-row")];
  const current = rows.indexOf(event.target.closest?.(".lookup-browse-row"));
  const next = searchResultFocusIndex(current, rows.length, event.key);
  if (next >= 0) {
    event.preventDefault();
    rows[next].focus();
  }
}

function renderSelectedSprite(entry) {
  elements.selectedSprite.replaceChildren(...pokemonSpriteElements(entry, {
    size: 96,
    className: entry.id === "pikachu" ? "compact-sprite" : "",
    fetchPriority: "high",
    artwork: true,
  }));
}

function persistActiveDefaults(entry) {
  // Re-selecting the Pokémon already shared across pages must not reset its edited set to defaults.
  if (activeSetStore.readSet()?.pokemonId === normalizeId(entry?.id)) return;
  const defaults = championsDefaultsForPokemon(entry, { abilityLookup, moveLookup, items });
  activeSetStore.writeSet(activeSetFromState(defaults));
}

function renderCatalog() {
  renderCommonBuild();
  renderDefensiveMatchups();
  renderTeammates();

  const usage = selectedPokemon?.champions?.usage;
  const abilities = rankByUsage(resolvePokemonAbilities(selectedPokemon, abilityLookup), usage?.abilities);
  const rankedItems = rankObservedUsage(items, usage?.items);
  selectedMoves = sortByGameMoveOrder(applyScopedUsage(resolveChampionsPokemonMoves(selectedPokemon, moveLookup), usage?.moves));

  renderSpreads();
  renderAbilities(abilities);
  renderItems(rankedItems);
  renderMoveList();
  translateSubtree(
    elements.commonBuildCard,
    elements.typeMatchupCard,
    elements.spreadList,
    elements.ncpSetList,
    elements.abilityList,
    elements.itemList,
    elements.moveList,
  );
}

function renderCommonBuild() {
  const champions = selectedPokemon?.champions;
  const usage = champions?.usage;
  if (!usage || !Number.isFinite(champions.usageCount)) {
    elements.commonBuildCard.hidden = true;
    elements.commonBuildFacts.replaceChildren();
    elements.selectedUsage.hidden = true;
    elements.selectedUsageSource.hidden = true;
    return;
  }

  const defaults = championsDefaultsForPokemon(selectedPokemon, {
    abilityLookup,
    moveLookup,
    items,
  });
  const nature = topUsageEntry(usage.natures);
  const moves = defaults.moves.slice(0, 4);

  elements.commonBuildHeadline.textContent = t("lookup.commonHeadline", {
    usage: formatUsagePercent(champions.usagePercent),
    samples: champions.usageCount.toLocaleString(getLocale()),
  });
  elements.commonBuildSource.textContent = t("lookup.commonSource");
  elements.selectedUsage.textContent = elements.commonBuildHeadline.textContent;
  elements.selectedUsageSource.textContent = elements.commonBuildSource.textContent;
  elements.selectedUsage.hidden = false;
  elements.selectedUsageSource.hidden = false;
  elements.commonBuildFacts.replaceChildren(
    commonBuildFact(t("label.ability"), defaults.ability),
    commonBuildFact(t("label.item"), defaults.item),
    commonBuildFact(t("label.nature"), nature ?? { name: defaults.nature }),
    commonBuildMoves(moves),
  );
  elements.commonBuildCalculator.href =
    `./battle.html?left=${encodeURIComponent(selectedPokemon.id)}`;
  elements.commonBuildCard.hidden = false;
}

function commonBuildFact(labelText, entry) {
  const row = document.createElement("div");
  row.className = "common-build-fact";

  const label = document.createElement("span");
  label.textContent = labelText;
  const value = document.createElement("strong");
  const rawName = entry?.name;
  if (!entry) value.textContent = "—";
  else if (labelText === t("label.item")) value.append(itemTerm(entry));
  else if (labelText === t("label.nature")) value.append(rawName ? natureLabel(rawName) : "—");
  else value.append(abilityTerm(entry));
  if (Number.isFinite(entry?.usagePercent)) {
    const usage = document.createElement("small");
    usage.textContent = formatUsagePercent(entry.usagePercent);
    value.append(usage);
  }
  row.append(label, value);
  return row;
}

function commonBuildMoves(moves) {
  const row = document.createElement("div");
  row.className = "common-build-fact common-build-moves";
  const label = document.createElement("span");
  label.textContent = t("label.moves");
  const list = document.createElement("div");
  list.className = "common-build-move-list set-move-list";
  list.append(
    ...moves.map((move) => {
      const item = moveChip(move);
      if (Number.isFinite(move.usagePercent)) {
        const usage = document.createElement("small");
        usage.textContent = formatUsagePercent(move.usagePercent);
        item.append(usage);
      }
      return item;
    }),
  );
  row.append(label, list);
  return row;
}

function renderDefensiveMatchups() {
  const types = selectedPokemon?.types ?? [];
  if (types.length === 0) {
    elements.typeMatchupCard.hidden = true;
    return;
  }

  const labels = {
    x4: "4×",
    x2: "2×",
    x1: "1×",
    x05: "½×",
    x025: "¼×",
    x0: "0×",
  };
  const matchups = defensiveMatchups(types);
  elements.typeMatchupList.replaceChildren(
    ...Object.entries(matchups)
      .filter(([bucket, entries]) => bucket !== "x1" && entries.length > 0)
      .map(([bucket, entries]) => matchupRow(labels[bucket], entries)),
  );

  const immunities = resolvePokemonAbilities(selectedPokemon, abilityLookup)
    .map((ability) => ({ ability, type: abilityTypeImmunity(ability) }))
    .filter(({ type }) => type)
    .map(({ ability, type }) => t("lookup.abilityImmunity", {
      ability: localizedName(ability),
      type: localizedTerm("type", type),
    }));
  elements.typeMatchupNote.textContent = immunities.join(" · ");
  elements.typeMatchupNote.hidden = immunities.length === 0;
  elements.typeMatchupCard.hidden = false;
}

function matchupRow(labelText, types) {
  const row = document.createElement("div");
  row.className = "type-matchup-row";
  const label = document.createElement("strong");
  label.textContent = labelText;
  const badges = document.createElement("div");
  badges.className = "type-badges";
  badges.append(...types.map(typeBadge));
  row.append(label, badges);
  return row;
}

function renderTeammates() {
  const champions = selectedPokemon?.champions;
  const teammates = commonTeammates(selectedPokemon, pokemon, { limit: TEAMMATE_DISPLAY_LIMIT });
  if (teammates.length === 0 || !Number.isFinite(champions?.usageCount)) {
    elements.teammatesCard.hidden = true;
    elements.teammateList.replaceChildren();
    return;
  }

  elements.teammatesMeta.textContent = t("lookup.teammatesMeta", {
    teams: champions.usageCount.toLocaleString(getLocale()),
  });
  elements.teammateList.replaceChildren(...teammates.map(teammateRow));
  elements.teammatesCard.hidden = false;
}

function teammateRow(teammate) {
  const row = document.createElement("li");
  const button = document.createElement("button");
  button.type = "button";
  button.className = "teammate-row";

  const sprite = document.createElement("img");
  sprite.alt = "";
  sprite.width = 40;
  sprite.height = 40;
  sprite.loading = "lazy";
  const [source, fallback] = pokemonSpriteUrls(teammate.pokemon);
  sprite.src = source;
  sprite.addEventListener("error", () => {
    if (sprite.src !== fallback) sprite.src = fallback;
    else sprite.hidden = true;
  });

  const name = document.createElement("span");
  name.className = "teammate-name";
  name.textContent = localizedName(teammate.pokemon);
  const share = document.createElement("strong");
  share.className = "teammate-share";
  share.textContent = formatUsagePercent(teammate.usagePercent);
  const count = document.createElement("small");
  count.className = "teammate-count";
  count.textContent = t("lookup.teammateTeams", { count: teammate.usageCount });

  button.append(sprite, name, share, count);
  button.addEventListener("click", () => openTeammate(teammate.pokemon));
  row.append(button);
  return row;
}

// The clicked row is re-rendered for the new Pokémon, so focus moves to its name.
function openTeammate(entry) {
  selectPokemon(entry);
  elements.selectedName.tabIndex = -1;
  elements.selectedName.focus({ preventScroll: true });
  elements.selectedName.scrollIntoView({ block: "nearest" });
}

// Smogon ladder SP spreads and NCP curated sets are separate panels, each with its own source.
function renderSpreads() {
  const usageSpreads = selectedPokemon?.champions?.usage?.spreads ?? [];
  const ncpSets = selectedPokemon?.champions?.ncp?.sets ?? [];
  const meta = selectedPokemon?.champions?.spreadsMeta;
  elements.spreadCount.textContent = String(usageSpreads.length);
  elements.spreadList.replaceChildren(...(usageSpreads.length > 0
    ? [...usageSpreads.map(renderUsageSpreadRow), sourceLine(t("lookup.smogonSpreadSource", { month: meta?.month, cutoff: meta?.cutoff }))]
    : [emptyCatalog(t("lookup.noSmogonSpreads"))]));
  elements.ncpSetCount.textContent = String(ncpSets.length);
  elements.ncpSetList.replaceChildren(...(ncpSets.length > 0
    ? [...ncpSets.map(renderNcpSetCard), sourceLine(t("lookup.ncpSpreadSource"))]
    : [emptyCatalog(t("lookup.noNcpSets"))]));
}

function emptyCatalog(text) {
  const empty = document.createElement("p");
  empty.className = "empty-catalog";
  empty.textContent = text;
  return empty;
}

function sourceLine(text) {
  const source = document.createElement("p");
  source.className = "usage-source spread-source";
  source.textContent = text;
  return source;
}

// A Smogon spread as the same SP strip NCP sets show (Nature, then the six SP with the nature's
// ▲/▼), with its share beside it. A name that isn't Nature:hp/atk/def/spa/spd/spe stays as text.
function renderUsageSpreadRow(spread) {
  const row = document.createElement("div");
  row.className = "spread-row";

  const parsed = parseUsageSpread(spread.name);
  if (parsed) {
    row.append(spStrip(parsed));
  } else {
    const name = document.createElement("strong");
    name.className = "spread-row-name";
    name.textContent = localizedSpreadName(spread.name);
    row.append(name);
  }

  const usage = document.createElement("span");
  usage.className = "spread-row-share";
  usage.textContent = Number.isFinite(spread.usagePercent) ? `${spread.usagePercent}%` : "—";

  row.append(usage);
  return row;
}

// An NCP set as a set row: its name, the build sheet, then its moves.
function renderNcpSetCard(set) {
  const itemEntry = set.item ? itemLookup.get(normalizeId(set.item)) : null;
  const abilityEntry = set.ability ? abilityLookup.get(normalizeId(set.ability)) : null;
  // The same build sheet as Battle's set cards: Item | Ability, then Nature and the six SP.
  const row = setRow({
    className: "ncp-set-row",
    title: ncpCalculatorLink(set),
    moves: set.moves.map((move) => {
      const entry = moveLookup.get(normalizeId(move));
      return moveChip(entry, { label: localizedCatalogValue(move, moveLookup) });
    }),
  });
  row.querySelector(".set-row-facts").replaceWith(buildSheet(
    { item: itemEntry, ability: abilityEntry, nature: set.nature, sp: set.sps },
    {
      // A fact the setdex leaves blank (often the ability) shows a dash, not "No ability".
      item: itemEntry ? "" : localizedCatalogValue(set.item, itemLookup) || "—",
      ability: abilityEntry ? "" : localizedCatalogValue(set.ability, abilityLookup) || "—",
    },
  ));
  return row;
}

// The set's name opens Battle with this set on Your side. The click hands the set over through the shared
// active set (as Lookup already does with the usage defaults), so Builder and Speed Tiers get
// it too; a blank setdex field keeps the Champions default.
function ncpCalculatorLink(set) {
  const entry = selectedPokemon;
  const link = document.createElement("a");
  link.className = "ncp-set-calculator";
  link.href = `./battle.html?left=${encodeURIComponent(entry.id)}`;
  const name = document.createElement("span");
  name.className = "ncp-set-calculator-name";
  name.textContent = set.name;
  const arrow = document.createElement("span");
  arrow.setAttribute("aria-hidden", "true");
  arrow.textContent = "→";
  link.append(name, arrow);
  link.setAttribute("aria-label", t("lookup.openSetInCalculator", { name: set.name }));
  const handOff = () => {
    const defaults = activeSetFromState(championsDefaultsForPokemon(entry, { abilityLookup, moveLookup, items }));
    activeSetStore.writeSet(ncpActiveSet(entry, set, defaults));
  };
  // A middle click opens the link in a new tab without a click event.
  link.addEventListener("click", handOff);
  link.addEventListener("auxclick", handOff);
  return link;
}

function renderAbilities(abilities) {
  elements.abilityCount.textContent = String(abilities.length);
  elements.abilityList.replaceChildren(
    ...abilities.map((ability) => {
      const card = document.createElement("article");
      card.className = "ability-card";

      const heading = document.createElement("div");
      heading.className = "ability-heading";

      const name = document.createElement("strong");
      name.textContent = localizedName(ability);
      heading.append(name);

      if (ability.rating !== undefined) {
        const rating = document.createElement("span");
        rating.textContent = t("lookup.rating", { value: ability.rating });
        heading.append(rating);
      }

      const usage = document.createElement("span");
      usage.textContent = formatChampionsUsage(ability, getLocale());
      heading.append(usage);

      const description = document.createElement("p");
      const effect = localizedEffectText(ability, getLocale());
      description.textContent = effect.text || "—";
      description.lang = effect.lang;

      card.append(heading, description);
      return card;
    }),
  );
}

function renderItems(items = selectedItems) {
  selectedItems = items;
  elements.itemCount.textContent = String(items.length);

  if (items.length === 0) {
    const empty = document.createElement("p");
    empty.className = "empty-catalog";
    empty.textContent = t("lookup.noItems");
    elements.itemList.replaceChildren(empty);
    elements.itemListToggle.hidden = true;
    return;
  }

  const collapsible = items.length > COLLAPSED_ITEMS;
  const shown = collapsible && !itemsExpanded ? items.slice(0, COLLAPSED_ITEMS) : items;
  elements.itemListToggle.hidden = !collapsible;
  elements.itemListToggle.setAttribute("aria-expanded", String(itemsExpanded));
  elements.itemListToggle.textContent = itemsExpanded
    ? t("lookup.showFewerItems")
    : t("lookup.showAllItems", { count: items.length });
  elements.itemList.replaceChildren(
    ...shown.map((item) => {
      const card = document.createElement("article");
      card.className = "item-card";

      const heading = document.createElement("div");
      heading.className = "item-heading";

      const name = itemLabel(item);
      const usage = document.createElement("span");
      usage.textContent = formatChampionsUsage(item, getLocale());
      heading.append(name, usage);

      const description = document.createElement("p");
      const effect = localizedEffectText(item, getLocale());
      description.textContent = effect.text || "—";
      description.lang = effect.lang;

      card.append(heading, description);
      return card;
    }),
  );
}

function renderMoveList() {
  const moves = moveSort.key ? sortMoves(selectedMoves, moveSort) : selectedMoves;
  elements.moveCount.textContent = String(selectedMoves.length);
  updateMoveSortButtons();

  if (moves.length === 0) {
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = 8;
    cell.className = "empty-moves";
    cell.textContent = t("lookup.noMoveMatches");
    row.append(cell);
    elements.moveList.replaceChildren(row);
    return;
  }

  elements.moveList.replaceChildren(...moves.map(renderMoveRow));
}

function updateMoveSortButtons() {
  for (const button of elements.moveSortButtons) {
    const active = moveSort.key === button.dataset.sortKey;
    const direction = active ? moveSort.direction : "none";
    const header = button.closest("th");
    button.querySelector(".sort-icon").textContent = direction === "ascending"
      ? "↑"
      : direction === "descending" ? "↓" : "↕";
    header?.setAttribute("aria-sort", direction);
  }
}

function renderMoveRow(move) {
  const row = document.createElement("tr");
  const categoryCell = textCell("", "move-category-cell", t("label.category"));
  categoryCell.append(moveCategoryMark(move.category));
  const typeCell = textCell("", "move-type-cell", t("label.type"));
  typeCell.append(typeBadge(move.type));
  row.append(
    moveNameCell(move, { showType: false }),
    typeCell,
    categoryCell,
    movePropertyCell(move),
    textCell(formatMovePower(move.basePower), "numeric-cell", t("label.power")),
    textCell(formatMoveAccuracy(move.accuracy), "numeric-cell", t("label.accuracy")),
    textCell(String(move.pp ?? "—"), "numeric-cell", "PP"),
    effectCell(move),
  );
  return row;
}

function localizedCatalogValue(value, lookup) {
  if (!value) return "";
  const entry = lookup.get(String(value).toLowerCase().replace(/[^a-z0-9]/g, ""));
  return localizedName(entry ?? { name: value });
}


// The move's effect text in the page language (localizedEffectText), marked with its language.
function effectCell(move) {
  const { text, lang } = localizedEffectText(move, getLocale());
  const cell = textCell(text || "—", "effect-cell", t("label.effect"));
  if (lang !== document.documentElement.lang) cell.lang = lang;
  return cell;
}

// On wide screens the sidebar is a sticky column one viewport tall. At the top of the page it starts
// below the header, so a plain 100vh ran its bottom (and the list's last rows) past the window. The
// page tells CSS how much of the header is still in view (--sidebar-offset) so the sidebar ends at
// the window's bottom edge with its padding below the last row.
function fitSidebarToViewport() {
  const sidebar = document.querySelector(".lookup-page .workspace-sidebar");
  const workspace = sidebar?.parentElement;
  if (!sidebar || !workspace) return;
  let frame = 0;
  const update = () => {
    frame = 0;
    const offset = Math.max(0, Math.round(workspace.getBoundingClientRect().top));
    sidebar.style.setProperty("--sidebar-offset", `${offset}px`);
  };
  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(update);
  };
  window.addEventListener("scroll", schedule, { passive: true });
  window.addEventListener("resize", schedule);
  update();
}
