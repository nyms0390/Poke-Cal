// Accuracy page: what the engine is checked against, from the generated fixture summary
// (src/data/accuracy-summary.js). Static otherwise; no catalogs are loaded.
import { ACCURACY_SUMMARY } from "../data/accuracy-summary.js";
import { getLocale, initI18n, onLocaleChange, t } from "../i18n.js";

// Groups shown before "Show all": enough to read the table's shape without a long scroll.
const COLLAPSED_GROUPS = 10;

const elements = {
  scenarios: document.querySelector("#accuracy-scenarios"),
  rolls: document.querySelector("#accuracy-rolls"),
  speed: document.querySelector("#accuracy-speed"),
  referenceDamage: document.querySelector("#accuracy-reference-damage"),
  groups: document.querySelector("#accuracy-groups"),
  toggle: document.querySelector("#accuracy-groups-toggle"),
};

let expanded = false;

function cell(tag, text, className) {
  const element = document.createElement(tag);
  element.textContent = text;
  if (className) element.className = className;
  return element;
}

function groupRow({ name, scenarios, rolls }, number) {
  const row = document.createElement("tr");
  const label = cell("th", name);
  label.scope = "row";
  label.lang = "en";
  const result = document.createElement("td");
  const match = cell("span", "✓ ", "accuracy-match");
  match.append(cell("span", t("accuracy.match"), "accuracy-match-text"));
  result.append(match);
  row.append(label, cell("td", number.format(scenarios), "numeric"), cell("td", number.format(rolls), "numeric"), result);
  return row;
}

function render() {
  const { damage, speed } = ACCURACY_SUMMARY;
  const number = new Intl.NumberFormat(getLocale());
  elements.scenarios.textContent = number.format(damage.scenarios);
  elements.rolls.textContent = number.format(damage.rolls);
  elements.speed.textContent = number.format(speed.checks);
  // "@smogon/calc 0.12.0 (Gen 9, …)": the sidebar lists the rules on their own line.
  elements.referenceDamage.textContent = damage.reference.split(" (")[0];

  const shown = expanded ? damage.groups : damage.groups.slice(0, COLLAPSED_GROUPS);
  elements.groups.replaceChildren(...shown.map((group) => groupRow(group, number)));
  const collapsible = damage.groups.length > COLLAPSED_GROUPS;
  elements.toggle.hidden = !collapsible;
  elements.toggle.setAttribute("aria-expanded", String(expanded));
  elements.toggle.textContent = expanded
    ? t("accuracy.showFewerGroups")
    : t("accuracy.showAllGroups", { count: number.format(damage.groups.length) });
}

elements.toggle.addEventListener("click", () => {
  expanded = !expanded;
  render();
});

initI18n();
render();
onLocaleChange(render);
