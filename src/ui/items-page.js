import {
  filterItems,
  formatUsagePercent,
  ITEM_KINDS,
  itemKind,
  itemUsagePercent,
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
import { catalogLoadedStatus, loadCatalogs, showStatus } from "./bootstrap.js";
import { itemLabel, optionElement, textCell } from "./components.js";

const COLUMN_COUNT = 4;

const elements = {
  search: document.querySelector("#item-search"),
  kind: document.querySelector("#item-kind"),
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

for (const control of [elements.search, elements.kind]) {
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
  // Same order as the Kind column sorts (Mega Stone, Berry, Other), not alphabetical.
  const selected = elements.kind.value;
  elements.kind.replaceChildren(
    optionElement("", t("items.allKinds")),
    ...ITEM_KINDS.filter((kind) => items.some((item) => itemKind(item) === kind))
      .map((kind) => optionElement(kind, t(`items.kind.${kind}`))),
  );
  elements.kind.value = selected;
  renderItemList();
  translateSubtree(elements.kind, elements.list);
}

function renderItemList() {
  const filtered = filterItems(items, { query: elements.search.value, kind: elements.kind.value });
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
    kindCell(item),
    textCell(formatUsagePercent(itemUsagePercent(item)), "numeric-cell item-usage-cell", t("items.usage")),
    effectCell(item),
  );
  return row;
}

// Only Mega Stones and Berries name their kind; "Other" on most rows would say nothing.
function kindCell(item) {
  const kind = itemKind(item);
  return kind === "other"
    ? textCell("", "item-kind-cell is-empty", t("items.kind"))
    : textCell(t(`items.kind.${kind}`), "item-kind-cell", t("items.kind"));
}

// The item's effect text in the page language (localizedEffectText), marked with its language.
function effectCell(item) {
  const { text, lang } = localizedEffectText(item, getLocale());
  const cell = textCell(text || "—", "effect-cell", t("label.effect"));
  if (lang !== document.documentElement.lang) cell.lang = lang;
  return cell;
}
