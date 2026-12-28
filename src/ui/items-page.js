import {
  filterItems,
  formatItemUsage,
  ITEM_TAG_ORDER,
  localizedEffectText,
  sortItems,
  sortItemsByUsage,
} from "../data/catalog.js";
import {
  getLocale,
  initI18n,
  localizedName,
  onLocaleChange,
  translateSubtree,
  t,
} from "../i18n.js";
import { itemTags } from "../data/effect-tags.js";
import { catalogLoadedStatus, loadCatalogs, showStatus } from "./bootstrap.js";
import { itemLabel, optionElement, textCell } from "./components.js";

const COLUMN_COUNT = 4;

const elements = {
  search: document.querySelector("#item-search"),
  tag: document.querySelector("#item-tag"),
  count: document.querySelector("#item-count"),
  list: document.querySelector("#item-list"),
  source: document.querySelector("#items-source"),
  status: document.querySelector("#status"),
  sortButtons: [...document.querySelectorAll(".move-sort-button")],
};

let catalogs = null;
let items = [];
let itemSort = { key: "", direction: "" };

initI18n();
initialize();

for (const control of [elements.search, elements.tag]) {
  control.addEventListener("input", renderItemList);
}

// Usage starts high to low, the way the page is read; the other columns start A to Z.
for (const button of elements.sortButtons) {
  button.addEventListener("click", () => {
    const key = button.dataset.sortKey;
    const first = key === "usage" ? "descending" : "ascending";
    itemSort = itemSort.key === key
      ? { key, direction: itemSort.direction === "ascending" ? "descending" : "ascending" }
      : { key, direction: first };
    renderItemList();
  });
}

onLocaleChange(() => {
  if (!catalogs) return;
  showStatus(elements.status, catalogLoadedStatus(catalogs), { quiet: true });
  renderPage();
});

async function initialize() {
  catalogs = await loadCatalogs({
    onStatus: (text, phase) => {
      showStatus(elements.status, text, { quiet: phase === "loaded" });
    },
  });
  if (!catalogs) return;
  items = sortItemsByUsage(catalogs.items);
  renderPage();
}

function renderPage() {
  elements.source.textContent = t("items.source");
  // The effect tags in their table order (the order the Category column sorts in); tags no listed
  // item carries are left out.
  const selected = elements.tag.value;
  const present = new Set(items.flatMap((item) => itemTags(item)));
  elements.tag.replaceChildren(
    optionElement("", t("items.allTags")),
    ...ITEM_TAG_ORDER.filter((tag) => present.has(tag)).map((tag) => optionElement(tag, t(`itemTag.${tag}`))),
  );
  elements.tag.value = selected;
  renderItemList();
  translateSubtree(elements.tag, elements.list);
}

function renderItemList() {
  const filtered = filterItems(items, { query: elements.search.value, tag: elements.tag.value });
  elements.count.textContent = t("items.count", { filtered: filtered.length, total: items.length });
  updateSortButtons();

  if (filtered.length === 0) {
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = COLUMN_COUNT;
    cell.className = "empty-moves";
    cell.textContent = t("items.noMatches");
    row.append(cell);
    elements.list.replaceChildren(row);
    return;
  }

  const sorted = itemSort.key
    ? sortItems(filtered, {
      ...itemSort,
      nameOf: (item) => localizedName(item),
      effectOf: (item) => localizedEffectText(item, getLocale()).text,
    })
    : filtered;
  elements.list.replaceChildren(...sorted.map(renderItemRow));
}

function updateSortButtons() {
  for (const button of elements.sortButtons) {
    const active = itemSort.key === button.dataset.sortKey;
    const direction = active ? itemSort.direction : "none";
    button.querySelector(".sort-icon").textContent = direction === "ascending"
      ? "↑"
      : direction === "descending" ? "↓" : "↕";
    button.closest("th")?.setAttribute("aria-sort", direction);
  }
}

function renderItemRow(item) {
  const row = document.createElement("tr");
  const nameCell = textCell("", "move-name-cell item-name-cell", t("label.item"));
  nameCell.append(itemLabel(item));
  row.append(
    nameCell,
    tagsCell(item),
    textCell(formatItemUsage(item), "numeric-cell item-usage-cell", t("items.usage")),
    effectCell(item),
  );
  return row;
}

// The item's effect tags as chips, in table order. "Stat stages" only groups the stage tags
// for the filter, and "Other" says nothing, so neither is shown on a row.
const HIDDEN_ROW_TAGS = new Set(["stat-stage", "other"]);

function tagsCell(item) {
  const shown = itemTags(item)
    .filter((tag) => !HIDDEN_ROW_TAGS.has(tag))
    .sort((a, b) => ITEM_TAG_ORDER.indexOf(a) - ITEM_TAG_ORDER.indexOf(b));
  const cell = textCell("", shown.length ? "move-property-cell item-tags-cell" : "move-property-cell item-tags-cell is-empty", t("items.tags"));
  if (!shown.length) {
    cell.textContent = "—";
    return cell;
  }
  const chips = document.createElement("div");
  chips.className = "move-property-tags";
  chips.append(...shown.map((tag) => {
    const chip = document.createElement("span");
    chip.className = "move-property-tag";
    chip.textContent = t(`itemTag.${tag}`);
    return chip;
  }));
  cell.append(chips);
  return cell;
}

// The item's effect text in the page language (localizedEffectText), marked with its language.
function effectCell(item) {
  const { text, lang } = localizedEffectText(item, getLocale());
  const cell = textCell(text || "—", "effect-cell", t("label.effect"));
  if (lang !== document.documentElement.lang) cell.lang = lang;
  return cell;
}
