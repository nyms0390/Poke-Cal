import { normalizeId } from "../data/catalog.js";
import { activeSetFromState, createActiveSetStore, planActiveSetRefresh } from "../data/active-set.js";
import {
  popularOpponentPool,
  speedBreakpoints,
  speedItemIdForSet,
  speedTiers,
  SPEED_ITEM_IDS,
  SUPPORTED_SPEED_ABILITIES,
} from "../data/speed-line.js";
import { createThreatPreferencesStore } from "../data/threat-preferences.js";
import { threatList } from "../data/threats.js";
import { championsDefaultsForPokemon } from "../data/usage-defaults.js";
import { calculateStat } from "../engine/stats.js";
import {
  formatNumber,
  getLocale,
  initI18n,
  localizedName,
  localizedNatureEffect,
  localizedTerm,
  onLocaleChange,
  translateSubtree,
  t,
} from "../i18n.js";
import { loadCatalogs, requestedPokemonStatus, showStatus } from "./bootstrap.js";
import { centeredScrollTop } from "./speed-axis-scroll.js";
import {
  attachCombobox,
  browserStorage,
  consumeQueryParam,
  natureOptionGroups,
  optionElement,
  pokemonMiniSprite,
  pokemonSearchMatchers,
  pokemonSpriteElements,
  searchResultButton,
} from "./components.js";
import { attachEntryTooltip } from "./entry-tooltip.js";
import { mountSetSheet, mountSheetBar } from "./set-sheet.js";
import { createLiveUpdater } from "./live-update.js";
import { watchActiveSet } from "./active-set-sync.js";
import { mountTeamPanel } from "./team-panel.js";

const elements = {
  source: document.querySelector("#speed-source"),
  mode: document.querySelectorAll('input[name="speed-mode"]'),
  trickRoom: document.querySelector("#speed-trick-room"),
  axisOrder: document.querySelector("#speed-axis-order"),
  sprite: document.querySelector("#speed-sprite"),
  pokemonSearch: document.querySelector("#speed-pokemon-search"),
  pokemonResults: document.querySelector("#speed-pokemon-results"),
  opponentSearch: document.querySelector("#speed-opponent-search"),
  opponentResults: document.querySelector("#speed-opponent-results"),
  popularCount: document.querySelector("#speed-popular-count"),
  popularSummary: document.querySelector("#speed-popular-summary"),
  manualOpponents: document.querySelector("#speed-manual-opponents"),
  nature: document.querySelector("#speed-nature"),
  natureEffect: document.querySelector("#speed-nature-effect"),
  ability: document.querySelector("#speed-user-ability"),
  userAbilityActive: document.querySelector("#speed-user-ability-active"),
  userAbilityActiveLabel: document.querySelector("#speed-user-ability-active-label"),
  sp: document.querySelector("#speed-sp"),
  userStatLabel: document.querySelector("#speed-user-stat-label"),
  userBase: document.querySelector("#speed-user-base"),
  userFinal: document.querySelector("#speed-user-final"),
  userStage: document.querySelector("#speed-user-stage"),
  opponentStage: document.querySelector("#speed-opponent-stage"),
  userTailwind: document.querySelector("#speed-user-tailwind"),
  userParalysis: document.querySelector("#speed-user-paralysis"),
  speedItem: document.querySelector("#speed-user-item"),
  opponentTailwind: document.querySelector("#speed-opponent-tailwind"),
  opponentParalysis: document.querySelector("#speed-opponent-paralysis"),
  includeActiveAbilities: document.querySelector("#speed-include-active-abilities"),
  presetInputs: document.querySelectorAll("input[data-preset]"),
  battleOnly: document.querySelectorAll("[data-battle-only]"),
  battleGroups: document.querySelectorAll("[data-battle-group]"),
  userSummary: document.querySelector("#speed-user-summary"),
  rowCount: document.querySelector("#speed-row-count"),
  axis: document.querySelector("#speed-axis"),
  jumpToUser: document.querySelector("#speed-jump-user"),
  status: document.querySelector("#status"),
  likelyLegend: document.querySelector("#speed-likely-legend"),
};

let catalogs = null;
let user = null;
const activeSetStore = createActiveSetStore(browserStorage());
const threatPreferencesStore = createThreatPreferencesStore(browserStorage());
let popularOpponents = [];
let manualOpponents = [];
let unavailableRequestId = "";
let spriteId = "";
// The player's Pokémon and tier the axis box last opened on; a change scrolls the box to it.
let lastUserTierKey = "";
const updatePage = createLiveUpdater(render);

const settingsSheet = mountSetSheet({
  editor: document.querySelector("#speed-editor"),
  id: "speed-settings-sheet",
  titleKey: "speed.settings",
  editKey: "speed.editSettings",
  doneKey: "sheet.viewResults",
  summaryHost: document.querySelector("#speed-summary-card"),
});
mountSheetBar({ actions: [{ sheet: settingsSheet, labelKey: "speed.editSettings" }] });
// The shared team panel: the team row under the Pokémon field, its toggle in the heading.
const teamPanel = mountTeamPanel({
  prefix: "speed",
  toggleHost: document.querySelector("#speed-editor .speed-control-panel .panel-heading"),
  menuHost: document.querySelector("#speed-editor .speed-control-panel .set-editor-pokemon"),
  rowHost: document.querySelector("#speed-editor .speed-control-panel .set-editor-pokemon"),
  phoneHost: document.querySelector("#speed-summary-card"),
  getCatalogs: () => catalogs,
  readSet: () => activeSetStore.readSet(),
  loadSet: (set) => {
    activeSetStore.writeSet(set);
    unavailableRequestId = "";
    renderStatus();
    refreshFromActiveSet();
  },
});

initI18n();
initialize();

onLocaleChange(() => {
  if (!catalogs) return;
  renderStatus();
  renderNatureOptions();
  if (user) render();
});

async function initialize() {
  catalogs = await loadCatalogs({
    onStatus: (text, phase) => {
      showStatus(elements.status, text, { quiet: phase === "loaded" });
    },
  });
  if (!catalogs) return;
  attachEntryTooltip(elements.ability, () => catalogs.abilityLookup.get(normalizeId(elements.ability.value)) ?? null);
  attachEntryTooltip(elements.speedItem, () => catalogs.itemLookup.get(normalizeId(elements.speedItem.value)) ?? null);

  elements.popularCount.value = String(threatPreferencesStore.readThreatCount());
  renderNatureOptions();
  for (const select of [elements.userStage, elements.opponentStage]) {
    select.replaceChildren(...Array.from({ length: 13 }, (_, index) => {
      const stage = index - 6;
      return optionElement(stage, stage > 0 ? `+${stage}` : String(stage));
    }));
    select.value = "0";
  }

  popularOpponents = threatList(catalogs.pokemon, {
    count: 50,
    moveLookup: catalogs.moveLookup,
  }).map((threat) => ({
    pokemon: threat.pokemon,
    likelyPresetLabel: threat.spPresets.speed.find(({ likely }) => likely)?.label ?? "",
  }));

  attachCombobox({
    input: elements.pokemonSearch,
    resultsEl: elements.pokemonResults,
    ...pokemonSearchMatchers(() => catalogs),
    onSelect: (pokemon) => {
      unavailableRequestId = "";
      renderStatus();
      seedUser(pokemon, { activeSet: teamPanel.memberSet(pokemon.id) });
    },
    renderRow: (entry, onSelect) => searchResultButton(entry, onSelect, { preventBlur: true }),
  });
  attachCombobox({
    input: elements.opponentSearch,
    resultsEl: elements.opponentResults,
    ...pokemonSearchMatchers(() => catalogs),
    onSelect: addOpponent,
    renderRow: (entry, onSelect) => searchResultButton(entry, onSelect, { preventBlur: true }),
  });

  for (const input of [
    ...elements.mode,
    elements.trickRoom,
    elements.nature,
    elements.ability,
    elements.speedItem,
    elements.userAbilityActive,
    elements.sp,
    elements.userStage,
    elements.opponentStage,
    elements.userTailwind,
    elements.userParalysis,
    elements.opponentTailwind,
    elements.opponentParalysis,
    elements.includeActiveAbilities,
    elements.popularCount,
    ...elements.presetInputs,
  ]) input.addEventListener("input", handleControl);
  elements.jumpToUser.addEventListener("click", revealUserTier);

  // `?pokemon=` is a one-off hand-off: consume it so a reload restores the saved active set.
  const requestedId = consumeQueryParam("pokemon");
  const requested = requestedId
    ? catalogs.pokemon.find(({ id }) => normalizeId(id) === normalizeId(requestedId))
    : undefined;
  unavailableRequestId = requestedId && !requested ? requestedId : "";
  renderStatus();
  const activeSet = activeSetStore.readSet();
  const activePokemon = catalogs.pokemon.find(({ id }) => normalizeId(id) === activeSet?.pokemonId);
  const initialPokemon = requested ?? activePokemon ?? popularOpponents[0]?.pokemon ?? catalogs.pokemon[0];
  seedUser(initialPokemon, {
    activeSet: activeSet?.pokemonId === normalizeId(initialPokemon?.id) ? activeSet : null,
  });
  watchActiveSet(refreshFromActiveSet);
}

// The part of the shared set this page owns (nature, Speed SP, ability, item); the other stats'
// SP and the moves come from `fallback`, the stored set.
function speedActiveSet(fallback) {
  return activeSetFromState({
    pokemon: user.pokemon,
    nature: user.nature,
    sp: { spe: user.spe },
    ability: user.ability,
    item: user.item,
  }, fallback);
}

// Another page or tab changed the shared set (or Back restored this page): show the stored set.
function refreshFromActiveSet() {
  if (!catalogs || !user) return;
  const stored = activeSetStore.readSet();
  const plan = planActiveSetRefresh(stored, speedActiveSet(stored));
  if (plan === "none") return;
  const pokemon = catalogs.pokemon.find(({ id }) => normalizeId(id) === stored.pokemonId);
  if (!pokemon) return;
  seedUser(pokemon, { activeSet: stored, previous: plan === "apply" ? user : null });
}

function renderNatureOptions() {
  const selected = elements.nature.value;
  elements.nature.replaceChildren(...natureOptionGroups());
  if (selected) elements.nature.value = selected;
}


function renderStatus() {
  showStatus(elements.status, requestedPokemonStatus(catalogs, unavailableRequestId), { quiet: !unavailableRequestId });
}

// `previous` (same Pokémon) keeps the ability's "active" toggle when the ability is unchanged.
function seedUser(pokemon, { activeSet = null, previous = null } = {}) {
  if (!pokemon) return;
  const defaults = championsDefaultsForPokemon(pokemon, {
    abilityLookup: catalogs.abilityLookup,
    moveLookup: catalogs.moveLookup,
    items: catalogs.items,
  });
  const defaultSet = activeSetFromState(defaults);
  const initialSet = activeSet ?? defaultSet;
  updatePage(() => {
    activeSetStore.writeSet(initialSet);
    user = {
      pokemon,
      nature: initialSet.nature || defaults.nature,
      spe: initialSet.sp.spe ?? defaults.sp.spe ?? 0,
      ability: catalogs.abilityLookup.get(initialSet.abilityId)
        ?? defaults.ability
        ?? null,
      item: catalogs.itemLookup.get(initialSet.itemId)
        ?? defaults.item
        ?? null,
      speedItem: speedItemIdForSet(initialSet.itemId),
      abilityActive: false,
    };
    if (previous?.abilityActive && normalizeId(previous.ability?.id) === normalizeId(user.ability?.id)) {
      user = { ...user, abilityActive: true };
    }
    manualOpponents = manualOpponents.filter(({ pokemon: opponent }) =>
      normalizeId(opponent.id) !== normalizeId(pokemon.id));
  });
}

function addOpponent(pokemon) {
  if (!pokemon) return;
  const alreadyPresent = normalizeId(user?.pokemon.id) === normalizeId(pokemon.id) || selectedOpponents()
    .some((entry) => normalizeId(entry.pokemon.id) === normalizeId(pokemon.id));
  updatePage(() => {
    if (!alreadyPresent) {
      manualOpponents = [...manualOpponents, {
        pokemon,
        likelyPresetLabel: "max (neutral 32)",
        manual: true,
      }];
    }
    elements.opponentSearch.value = "";
  });
}

function removeOpponent(id) {
  updatePage(() => {
    manualOpponents = manualOpponents.filter(({ pokemon }) => normalizeId(pokemon.id) !== normalizeId(id));
  });
}

function handleControl(event) {
  if (!user) return;
  updatePage(() => {
    if (event.target === elements.popularCount) {
      event.target.value = String(threatPreferencesStore.writeThreatCount(event.target.value));
    }
    if (event.target === elements.nature) user = { ...user, nature: event.target.value };
    if (event.target === elements.ability) {
      user = {
        ...user,
        ability: catalogs.abilityLookup.get(normalizeId(event.target.value)) ?? null,
        abilityActive: false,
      };
    }
    if (event.target === elements.userAbilityActive) {
      user = { ...user, abilityActive: event.target.checked };
    }
    if (event.target === elements.speedItem) {
      user = { ...user, speedItem: speedItemIdForSet(event.target.value) };
    }
    if (event.target === elements.sp) {
      const sp = Math.max(0, Math.min(32, Math.trunc(Number(event.target.value) || 0)));
      user = { ...user, spe: sp };
    }
    if ([...elements.presetInputs].includes(event.target) && ![...elements.presetInputs].some(({ checked }) => checked)) {
      event.target.checked = true;
    }
  });
}

function render() {
  if (!user) return;
  activeSetStore.writeSet(speedActiveSet(activeSetStore.readSet()));
  const mode = [...elements.mode].find(({ checked }) => checked)?.value ?? "battle";
  const battle = mode === "battle";
  for (const input of elements.battleOnly) input.disabled = !battle;
  for (const group of elements.battleGroups) group.classList.toggle("disabled", !battle);

  elements.pokemonSearch.value = localizedName(user.pokemon);
  elements.nature.value = user.nature;
  elements.natureEffect.textContent = localizedNatureEffect(user.nature);
  renderAbilityOptions();
  elements.ability.value = user.ability?.id ?? "";
  renderSpeedItemOptions();
  elements.sp.value = String(user.spe);
  renderSpeedStatRow(battle);
  const abilityId = normalizeId(user.ability?.id ?? user.ability?.name);
  const supportsActiveAbility = SUPPORTED_SPEED_ABILITIES.has(abilityId);
  elements.userAbilityActiveLabel.textContent = supportsActiveAbility
    ? t("speed.abilityActive", { ability: localizedName(user.ability) })
    : t("speed.abilityActiveUnsupported");
  elements.userAbilityActive.disabled = !battle || !supportsActiveAbility;
  if (!supportsActiveAbility || !battle) {
    elements.userAbilityActive.checked = false;
  } else {
    elements.userAbilityActive.checked = Boolean(user.abilityActive);
  }
  const unburdenActive = abilityId === "unburden" && elements.userAbilityActive.checked;
  elements.speedItem.disabled = !battle || unburdenActive;
  elements.userSummary.textContent = battle
    ? t("speed.userSummary", { nature: localizedTerm("nature", user.nature), sp: user.spe })
    : t("speed.baseSummary", { value: user.pokemon.baseStats.spe });
  settingsSheet.update({ pokemon: user.pokemon, meta: elements.userSummary.textContent });
  teamPanel.render();
  const popularCount = Number(elements.popularCount.value);
  elements.popularSummary.textContent = t("speed.popularSummary", { count: popularCount });
  elements.source.textContent = battle
    ? t("speed.battleSource", { count: popularCount })
    : t("speed.baseSource", { count: popularCount });
  renderManualOpponents();

  const options = {
    mode,
    trickRoom: elements.trickRoom.checked,
    presetFilter: [...elements.presetInputs].filter(({ checked }) => checked).map(({ value }) => value),
    userMods: modsFromControls("user"),
    opponentMods: modsFromControls("opponent"),
    includeActiveSpeedAbilities: elements.includeActiveAbilities.checked,
  };
  const rows = speedTiers(user, selectedOpponents(), options);
  const breakpoints = new Map(speedBreakpoints(user, rows).map((point) => [point.tierSpeed, point]));
  elements.rowCount.textContent = t("speed.tierCount", { count: rows.length });
  // The axis always runs fastest to slowest; under Trick Room say that the bottom moves first.
  elements.axisOrder.hidden = !options.trickRoom || mode !== "battle";
  elements.axisOrder.textContent = elements.axisOrder.hidden ? "" : t("speed.trickRoomOrder");
  elements.axis.replaceChildren(...rows.map((row) => renderSpeedRow(row, breakpoints.get(row.speed))));
  // Open on the player's own tier, and follow it when their Pokémon or Speed changes. Other
  // changes (presets, Trick Room, opponents) leave the box where the player scrolled it.
  const userTier = rows.find((row) => row.entries.some(({ isUser }) => isUser));
  const userTierKey = userTier ? `${user.pokemon.id}:${userTier.speed}` : "";
  if (userTierKey !== lastUserTierKey) revealUserTier();
  lastUserTierKey = userTierKey;
  elements.jumpToUser.hidden = !userTier;
  renderLikelihoodLegend(rows);
  translateSubtree(elements.axis, elements.likelyLegend, elements.manualOpponents);
}

// Scrolls the axis box, never the page, so the player's tier sits mid-box with the tiers just
// faster and just slower around it.
function revealUserTier() {
  const wrap = elements.axis.closest(".speed-axis-wrap");
  const row = elements.axis.querySelector(".speed-axis-row.user");
  if (!wrap || !row) return;
  const wrapBox = wrap.getBoundingClientRect();
  const rowBox = row.getBoundingClientRect();
  wrap.scrollTop = centeredScrollTop({
    rowTop: rowBox.top - wrapBox.top + wrap.scrollTop,
    rowHeight: rowBox.height,
    viewHeight: wrap.clientHeight,
    headerHeight: wrap.querySelector(".speed-axis-header")?.offsetHeight ?? 0,
    scrollHeight: wrap.scrollHeight,
  });
}

function selectedOpponents() {
  return popularOpponentPool(
    popularOpponents,
    manualOpponents,
    elements.popularCount.value,
    catalogs.pokemon,
    { excludePokemonId: user?.pokemon.id },
  );
}

function modsFromControls(side) {
  return {
    stage: Number(elements[`${side}Stage`].value),
    tailwind: elements[`${side}Tailwind`].checked,
    paralysis: elements[`${side}Paralysis`].checked,
    speedItem: side === "user" ? user.speedItem : "",
    ability: side === "user" ? user.ability : null,
    item: side === "user" ? user.item : null,
    abilityActive: side === "user" && elements.userAbilityActive.checked,
  };
}

// The Spe row of the shared set editor's stat table: Final is the stat with its stage, as in
// Builder and Matchups (Tailwind, items, abilities and paralysis show on the axis instead).
function renderSpeedStatRow(battle) {
  if (spriteId !== user.pokemon.id) {
    spriteId = user.pokemon.id;
    elements.sprite.replaceChildren(...pokemonSpriteElements(user.pokemon, { size: 56 }));
  }
  elements.userStatLabel.textContent = localizedTerm("stat", "Spe");
  elements.userBase.textContent = String(user.pokemon.baseStats.spe);
  elements.userFinal.textContent = battle
    ? String(calculateStat({
      base: user.pokemon.baseStats.spe,
      stat: "spe",
      sp: user.spe,
      nature: user.nature,
      stage: Number(elements.userStage.value) || 0,
    }))
    : "—";
}

function renderSpeedItemOptions() {
  const selected = user?.speedItem ?? "";
  const options = [optionElement("", t("speed.itemNone")), ...SPEED_ITEM_IDS.map((id) => {
    const item = catalogs.itemLookup.get(id) ?? { id, name: id };
    return optionElement(id, localizedName(item));
  })];
  elements.speedItem.replaceChildren(...options);
  elements.speedItem.value = speedItemIdForSet(selected);
}

function renderAbilityOptions() {
  if (!user?.pokemon) return;
  const abilities = (user.pokemon.abilities ?? [])
    .map((ability) => catalogs.abilityLookup.get(normalizeId(ability))
      ?? { id: normalizeId(ability), name: ability })
    .filter((ability) => ability.champions?.legal !== false);
  elements.ability.replaceChildren(...abilities.map((ability) => optionElement(ability.id, localizedName(ability))));
}

function renderLikelihoodLegend(rows) {
  const hasJointProfileRing = rows.some(({ entries }) => entries
    .some((entry) => entry.source === "Limitless" && entry.likely));
  const text = hasJointProfileRing ? t("speed.likelyProfile") : t("speed.likelyPreset");
  const dot = document.createElement("span");
  dot.className = `speed-preset-dot ${hasJointProfileRing ? "speed-preset-limitless" : "speed-preset-fast"} speed-preset-likely`;
  dot.setAttribute("aria-hidden", "true");
  elements.likelyLegend.replaceChildren(dot, document.createTextNode(text));
}

function renderManualOpponents() {
  elements.manualOpponents.replaceChildren(...manualOpponents.map(({ pokemon }) => {
    const chip = document.createElement("span");
    chip.className = "speed-opponent-chip";
    chip.append(pokemonMiniSprite(pokemon));
    const name = document.createElement("span");
    name.textContent = localizedName(pokemon);
    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "×";
    remove.setAttribute("aria-label", t("speed.remove", { name: localizedName(pokemon) }));
    remove.addEventListener("click", () => removeOpponent(pokemon.id));
    chip.append(name, remove);
    return chip;
  }));
}

// Speed-line entries carry only `{ id, name }`; look the catalog entry up for its localized name.
function catalogName(entry, lookup) {
  return localizedName(lookup.get(normalizeId(entry.id ?? entry.name)) ?? entry);
}

function renderSpeedRow(row, breakpoint) {
  const item = document.createElement("div");
  item.className = "speed-axis-row";
  if (row.entries.some(({ isUser }) => isUser)) item.classList.add("user");

  const speed = document.createElement("strong");
  speed.textContent = String(row.speed);

  const pokemon = document.createElement("div");
  pokemon.className = "speed-axis-pokemon";
  for (const entry of row.entries) {
    const sourceBacked = entry.source === "NCP" || entry.source === "Limitless";
    const chip = document.createElement(sourceBacked ? "button" : "span");
    chip.className = `speed-axis-entry${entry.isUser ? " user" : ""}${sourceBacked ? " expandable" : ""}`;
    if (sourceBacked) {
      chip.type = "button";
      chip.setAttribute("aria-expanded", "false");
    }
    chip.append(pokemonMiniSprite(entry));
    const label = document.createElement("span");
    label.textContent = localizedName(entry);
    const details = document.createElement("span");
    details.className = "speed-axis-entry-details";
    details.hidden = sourceBacked;
    const nature = localizedTerm("nature", entry.nature);
    const sourceLabel = entry.source === "NCP"
      ? t("speed.sourceNcp")
      : t("speed.sourceLimitlessProfile");
    const activeLabel = entry.abilityActive
      ? ` · ${t("speed.active")}${entry.itemConsumed ? ` · ${t("speed.itemConsumed")}` : ""}`
      : "";
    const usageLabel = Number.isFinite(entry.usagePercent)
      ? ` · ${t("speed.jointUsage", {
        value: formatNumber(entry.usagePercent, getLocale(), { maximumFractionDigits: 1 }),
      })}`
      : "";
    details.textContent = entry.source === "NCP"
      ? `${sourceLabel} · ${entry.setLabel} · ${nature} · ${entry.sp} SP · ${entry.item ? catalogName(entry.item, catalogs.itemLookup) : t("speed.noItem")} · ${entry.ability ? catalogName(entry.ability, catalogs.abilityLookup) : t("speed.noAbility")}${activeLabel}`
      : entry.source === "Limitless"
        ? `${sourceLabel} · ${nature} · ${entry.sp} SP · ${entry.item ? catalogName(entry.item, catalogs.itemLookup) : t("speed.noItem")} · ${entry.ability ? catalogName(entry.ability, catalogs.abilityLookup) : t("speed.noAbility")} · ${t(entry.spSource === "Smogon" ? "speed.smogonSpEstimate" : "speed.assumedSp")}${usageLabel}${activeLabel}`
        : localizedTerm("speedPreset", entry.presetLabel);
    const preset = document.createElement("span");
    preset.className = "speed-axis-preset";
    const dot = document.createElement("span");
    dot.className = `speed-preset-dot speed-preset-${entry.presetKey}${entry.likely ? " speed-preset-likely" : ""}`;
    dot.setAttribute("aria-hidden", "true");
    preset.append(dot);
    chip.append(label, details, preset);
    if (sourceBacked) {
      chip.addEventListener("click", () => {
        const expanded = chip.getAttribute("aria-expanded") === "true";
        chip.setAttribute("aria-expanded", String(!expanded));
        details.hidden = expanded;
      });
    }
    pokemon.append(chip);
  }

  item.append(speed, pokemon, renderBreakpointChoices(breakpoint));

  if (row.entries.some(({ isUser }) => isUser)) {
    const divider = document.createElement("div");
    divider.className = "speed-user-divider";
    divider.textContent = t("speed.yourTier");
    item.append(divider);
  }
  return item;
}

function renderBreakpointChoices(point) {
  const choices = document.createElement("div");
  choices.className = "speed-axis-breakpoints";
  if (!point || point.choices.length === 0) {
    choices.classList.add("empty");
    // A quiet dash, so the few reachable breakpoints stand out; screen readers still hear
    // "Unreachable" where a breakpoint was searched for.
    const label = document.createElement("span");
    label.textContent = "—";
    label.setAttribute("aria-hidden", "true");
    choices.append(label);
    if (point) {
      const spoken = document.createElement("span");
      spoken.className = "visually-hidden";
      spoken.textContent = t("speed.unreachable");
      choices.append(spoken);
    }
    return choices;
  }

  // Names the column when the row stacks it under the Pokémon at narrow widths.
  const columnLabel = document.createElement("span");
  columnLabel.className = "speed-axis-breakpoint-label";
  columnLabel.textContent = t("speed.breakpointColumn");
  choices.append(columnLabel);
  for (const choice of point.choices) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "speed-breakpoint-choice";
    button.textContent = `${localizedTerm("nature", choice.nature)} (${localizedTerm("speedClass", choice.natureLabel)}) · ${choice.requiredSp} SP`;
    button.addEventListener("click", () => {
      updatePage(() => {
        user = { ...user, spe: choice.requiredSp, nature: choice.nature };
      });
    });
    choices.append(button);
  }
  return choices;
}
