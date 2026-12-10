// Battle's "Combined damage" card: the attacker and a partner hit the defender in the same turn
// (doubles double targeting). The partner comes from the selected My team or from the
// attacker's common Limitless teammates; the page supplies the side states and the calc, and
// src/engine/combined-damage.js adds the two hits. See docs/DECISIONS.md "Combined damage".

import { combinedDamage } from "../engine/combined-damage.js";
import { localizedName, t } from "../i18n.js";
import { optionElement } from "./components.js";

const NONE = "";

function isDamaging(move) {
  return Boolean(move) && move.category !== "Status";
}

function selectField(labelKey, id) {
  const label = document.createElement("label");
  label.className = "combined-damage-field";
  label.htmlFor = id;
  const text = document.createElement("span");
  text.textContent = t(labelKey);
  const select = document.createElement("select");
  select.id = id;
  label.append(text, select);
  return { label, select, text, key: labelKey };
}

function group(label, options) {
  const element = document.createElement("optgroup");
  element.label = label;
  element.append(...options);
  return element;
}

// The move that does the most to the defender, as the starting choice; null when none.
function strongestMove(entries, calculate) {
  let best = null;
  for (const entry of entries) {
    const damage = calculate(entry);
    const max = damage?.supported ? damage.maxDamage : -1;
    if (!best || max > best.max) best = { index: entry.index, max };
  }
  return best?.index ?? null;
}

function formatChance(chance) {
  return (Math.round(chance * 1000) / 10).toFixed(1).replace(/\.0$/, "");
}

/**
 * Mounts the card into `container`. `getContext()` returns, for the current render:
 *   attacker / defender: the active side states (null when a side is empty),
 *   attackerMoves: [{ move, index }] the attacker's selected moves,
 *   partners: [{ key, label, group, state }] candidate partner states (attacker species left out),
 *   partnerMoves(state): [{ move, index }] a partner's selected moves,
 *   calculate(sourceState, move, index): calculateDamage result against the defender,
 *   attackerFirst(partnerState, attackerMove, partnerMove): true when the attacker moves first.
 * Call render() after every Battle render.
 */
export function mountCombinedDamage(container, getContext) {
  const selection = { partner: NONE, attackerMove: null, partnerMove: null };
  const title = document.createElement("h3");
  title.className = "combined-damage-title";
  title.id = "combined-damage-title";
  const intro = document.createElement("p");
  intro.className = "combined-damage-intro";
  const fields = document.createElement("div");
  fields.className = "combined-damage-fields";
  const attackerMove = selectField("battle.combinedMove", "combined-attacker-move");
  const partner = selectField("battle.combinedPartner", "combined-partner");
  const partnerMove = selectField("battle.combinedPartnerMove", "combined-partner-move");
  fields.append(attackerMove.label, partner.label, partnerMove.label);
  const result = document.createElement("p");
  result.className = "combined-damage-result";
  result.setAttribute("aria-live", "polite");
  const note = document.createElement("p");
  note.className = "combined-damage-note";
  container.setAttribute("aria-labelledby", title.id);
  container.replaceChildren(title, intro, fields, result, note);

  attackerMove.select.addEventListener("input", () => {
    selection.attackerMove = Number(attackerMove.select.value);
    render();
  });
  partner.select.addEventListener("input", () => {
    selection.partner = partner.select.value;
    selection.partnerMove = null;
    render();
  });
  partnerMove.select.addEventListener("input", () => {
    selection.partnerMove = Number(partnerMove.select.value);
    render();
  });

  function render() {
    const context = getContext();
    title.textContent = t("battle.combinedTitle");
    intro.textContent = t("battle.combinedIntro");
    for (const field of [attackerMove, partner, partnerMove]) field.text.textContent = t(field.key);
    note.textContent = "";
    if (!context?.attacker?.pokemon || !context.defender?.pokemon) {
      container.hidden = true;
      return;
    }
    container.hidden = false;

    const ownMoves = (context.attackerMoves ?? []).filter(({ move }) => isDamaging(move));
    if (!ownMoves.some(({ index }) => index === selection.attackerMove)) {
      selection.attackerMove = strongestMove(ownMoves, (entry) => context.calculate(context.attacker, entry.move, entry.index));
    }
    attackerMove.select.replaceChildren(...ownMoves.map(({ move, index }) => optionElement(String(index), localizedName(move))));
    attackerMove.select.value = selection.attackerMove === null ? "" : String(selection.attackerMove);
    attackerMove.select.disabled = ownMoves.length === 0;

    const partners = context.partners ?? [];
    if (!partners.some(({ key }) => key === selection.partner)) selection.partner = NONE;
    const groups = new Map();
    for (const entry of partners) groups.set(entry.group, [...(groups.get(entry.group) ?? []), optionElement(entry.key, entry.label)]);
    partner.select.replaceChildren(
      optionElement(NONE, t("battle.combinedNone")),
      ...[...groups].map(([label, options]) => group(label, options)),
    );
    partner.select.value = selection.partner;
    partner.select.disabled = partners.length === 0;

    const chosen = partners.find(({ key }) => key === selection.partner) ?? null;
    const theirMoves = chosen ? context.partnerMoves(chosen.state).filter(({ move }) => isDamaging(move)) : [];
    if (!theirMoves.some(({ index }) => index === selection.partnerMove)) {
      selection.partnerMove = strongestMove(theirMoves, (entry) => context.calculate(chosen.state, entry.move, entry.index));
    }
    partnerMove.select.replaceChildren(...theirMoves.map(({ move, index }) => optionElement(String(index), localizedName(move))));
    partnerMove.select.value = selection.partnerMove === null ? "" : String(selection.partnerMove);
    partnerMove.select.disabled = theirMoves.length === 0;

    if (partners.length === 0) {
      result.textContent = t("battle.combinedNoPartners");
      return;
    }
    if (!chosen) {
      result.textContent = t("battle.combinedEmpty");
      return;
    }
    const own = ownMoves.find(({ index }) => index === selection.attackerMove);
    const theirs = theirMoves.find(({ index }) => index === selection.partnerMove);
    if (!own || !theirs) {
      result.textContent = t("battle.combinedNoMoves");
      return;
    }

    const ownResult = context.calculate(context.attacker, own.move, own.index);
    const theirResult = context.calculate(chosen.state, theirs.move, theirs.index);
    const attackerFirst = context.attackerFirst(chosen.state, own.move, theirs.move);
    const [first, second] = attackerFirst
      ? [[context.attacker, own.move, ownResult], [chosen.state, theirs.move, theirResult]]
      : [[chosen.state, theirs.move, theirResult], [context.attacker, own.move, ownResult]];
    const total = combinedDamage(first[2], second[2]);
    if (!total) {
      result.textContent = t("battle.combinedUnsupported");
      return;
    }
    const ko = total.koChance === 1
      ? t("battle.combinedKoSure")
      : total.koChance > 0
        ? t("battle.combinedKo", { chance: formatChance(total.koChance) })
        : t("battle.combinedNoKo");
    result.textContent = t("battle.combinedResult", {
      first: t("battle.combinedHit", { name: localizedName(first[0].pokemon), move: localizedName(first[1]) }),
      second: t("battle.combinedHit", { name: localizedName(second[0].pokemon), move: localizedName(second[1]) }),
      min: total.minPercent,
      max: total.maxPercent,
      ko,
    });
    const notes = [t("battle.combinedOrder", { name: localizedName(first[0].pokemon) })];
    if (total.sitrusBetweenHits && context.defender.item) notes.push(t("battle.combinedSitrus", { item: localizedName(context.defender.item) }));
    note.textContent = notes.join(" ");
  }

  return { render };
}
