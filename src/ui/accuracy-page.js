// Accuracy page: what the engine is checked against, from the generated fixture summary
// (src/data/accuracy-summary.js). Static otherwise; no catalogs are loaded.
import { ACCURACY_SUMMARY } from "../data/accuracy-summary.js";
import { getLocale, initI18n, onLocaleChange, t } from "../i18n.js";

const elements = {
  scenarios: document.querySelector("#accuracy-scenarios"),
  rolls: document.querySelector("#accuracy-rolls"),
  speed: document.querySelector("#accuracy-speed"),
  referenceDamage: document.querySelector("#accuracy-reference-damage"),
  referenceSpeed: document.querySelector("#accuracy-reference-speed"),
  groups: document.querySelector("#accuracy-groups"),
};

function render() {
  const { damage, speed } = ACCURACY_SUMMARY;
  const number = new Intl.NumberFormat(getLocale());
  elements.scenarios.textContent = number.format(damage.scenarios);
  elements.rolls.textContent = number.format(damage.rolls);
  elements.speed.textContent = number.format(speed.checks);
  elements.referenceDamage.textContent = t("accuracy.referenceDamage", { reference: damage.reference });
  elements.referenceSpeed.textContent = t("accuracy.referenceSpeed", { reference: speed.reference });
  elements.groups.replaceChildren(...damage.groups.map(({ name, scenarios }) => {
    const row = document.createElement("tr");
    const label = document.createElement("td");
    label.textContent = name;
    const count = document.createElement("td");
    count.className = "numeric";
    count.textContent = number.format(scenarios);
    row.append(label, count);
    return row;
  }));
}

initI18n();
render();
onLocaleChange(render);
