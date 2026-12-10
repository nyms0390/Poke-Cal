// The build sheet both Battle views show on a set card: only the slots Edit set changes, each
// with its value. Item | Ability, then the SP strip (Nature plus six SP cells, ▲/▼ on the stats
// the nature raises and lowers, zeros greyed). Same markup on 1v1 and 2v2; CSS puts Nature as
// the strip's first cell on a wide card and as a line above the cells on a narrow one. Lookup's
// NCP set cards use the same sheet.
import { STAT_KEYS } from "../engine/constants.js";
import { NATURES } from "../engine/natures.js";
import { localizedTerm, t } from "../i18n.js";
import { STAT_LABELS } from "./components.js";
import { abilityTerm, itemTerm } from "./entry-tooltip.js";

function fact(captionText, value, className = "") {
  const cell = document.createElement("div");
  cell.className = ["build-fact", className].filter(Boolean).join(" ");
  const caption = document.createElement("span");
  caption.className = "build-caption";
  caption.textContent = captionText;
  const strong = document.createElement("strong");
  strong.className = "build-value";
  strong.append(value);
  cell.append(caption, strong);
  return cell;
}

// state: { item, ability } catalog entries. display: values to show instead (a node or text,
// e.g. an NCP set's item name the catalog doesn't match).
export function buildFacts(state, display = {}) {
  const row = document.createElement("div");
  row.className = "build-facts";
  row.append(
    fact(t("label.item"), display.item || (state?.item ? itemTerm(state.item) : t("builder.noItem"))),
    fact(t("label.ability"), display.ability || (state?.ability ? abilityTerm(state.ability) : t("builder.noAbility"))),
  );
  return row;
}

// The facts and SP strip in the divider-topped block both set cards use.
export function buildSheet(state, display = {}) {
  const block = document.createElement("div");
  block.className = "battle-set-build";
  block.append(buildFacts(state, display), spStrip(state));
  return block;
}

export function spStrip(state) {
  const strip = document.createElement("div");
  strip.className = "build-sp";
  strip.setAttribute("role", "group");
  strip.setAttribute("aria-label", t("matchups.spread"));
  const nature = NATURES[state?.nature] ?? {};
  strip.append(fact(t("label.nature"), localizedTerm("nature", state?.nature ?? "Hardy"), "build-sp-nature"));
  for (const stat of STAT_KEYS) {
    const value = Number(state?.sp?.[stat] ?? 0);
    const cell = fact(localizedTerm("stat", STAT_LABELS[stat]), String(value), value === 0 ? "is-zero" : "");
    const direction = nature.up === nature.down ? "" : stat === nature.up ? "up" : stat === nature.down ? "down" : "";
    if (direction) {
      const caption = cell.querySelector(".build-caption");
      const arrow = document.createElement("span");
      arrow.className = `build-nature-${direction}`;
      arrow.setAttribute("aria-hidden", "true");
      arrow.textContent = direction === "up" ? " ▲" : " ▼";
      const spoken = document.createElement("span");
      spoken.className = "visually-hidden";
      spoken.textContent = ` ${t(direction === "up" ? "battle.natureUp" : "battle.natureDown")}`;
      caption.append(arrow, spoken);
    }
    strip.append(cell);
  }
  return strip;
}
