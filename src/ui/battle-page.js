import {
  resolvePokemonAbilities,
  resolveChampionsPokemonMoves,
} from "../data/catalog.js";
import { compareMoveOrder, formatMovePriority } from "../engine/battle-order.js";
import { STAT_KEYS } from "../engine/constants.js";
import {
  calculateDamage,
  formatDamageResult,
  resolveMoveType,
} from "../engine/damage.js";
import { NATURES } from "../engine/natures.js";
import { calculateStat } from "../engine/stats.js";
import { impliedField, impliedStageDefaults } from "../engine/modifiers.js";
import { mountBattleEffects } from "./battle-effects-ui.js";
import { effectiveSideTypes } from "./battle-effects.js";
import { moveConditionDescriptors, moveConditionValue, moveOptionsForSlot } from "./move-conditions.js";
import { formatSetPaste, parseSetPaste } from "../data/set-paste.js";
import {
  activeSetFromState,
  applyActiveSet,
  createActiveSetStore,
  isActiveSetUnconsumed,
} from "../data/active-set.js";
import { ncpSetPaste } from "../data/ncp-data.js";
import { createSavedSetStore } from "../data/saved-sets.js";
import { confirmDialog, promptSetName } from "./app-dialog.js";
import { createStorageStore } from "../data/storage-store.js";
import { MY_TEAMS_STORAGE_KEY, applyParsedMember, createMyTeamStore, memberSlotFor, parseTeamMembers } from "../data/my-teams.js";
import { sameBuild, teamMemberSets } from "../data/team-sets.js";
import { finalSpeed } from "../engine/speed.js";
import { commonTeammates } from "../data/pokemon.js";
import { mountCombinedDamage } from "./battle-combined.js";
import { readShareHash, shareUrl, urlWithoutHash } from "../data/share-link.js";
import { CALC_SHARE_KEY, battleFromShare, battleSharePayload, planSharedSlot } from "./battle-share.js";
import { championsDefaultsForPokemon } from "../data/usage-defaults.js";
import {
  getLocale,
  initI18n,
  localizedName,
  localizedNatureDropdownLabel,
  localizedSpreadName,
  localizedTerm,
  onLocaleChange,
  translateSubtree,
  t,
} from "../i18n.js";
import {
  formatDamageNote,
  formatDamageReason,
  formatKoResult,
  formatMoveOrderResult,
  formatResultDescription,
  formatSetWarning,
} from "../i18n-formatters.js";
import {
  activateTeamSlot as activateTeamSlotState,
  applyControl,
  buildCalcInput,
  clearTeamSlot as clearTeamSlotState,
  createSideState,
  createTeamsState,
  incomingSetUpdatesMember,
  isTypeChangeAbility,
  normalizeTypeChangeState,
  planIncomingTeamSlot,
  reconcileDownloadBoost,
  setTeamSlot as setTeamSlotState,
  sideStateForCalc,
  spreadSelectionForState,
  swapTeamsState,
  TEAM_SIZE,
  updateActiveTeamSlot,
  urlWithoutConsumedParams,
} from "./battle-state.js";
import { catalogLoadedStatus, loadCatalogs, rankByUsage, showStatus } from "./bootstrap.js";
import {
  attachCombobox,
  browserStorage,
  critToggleButton,
  ensureRenderedRows,
  moveConditionSelect,
  moveSlotCombobox,
  optionElement,
  pokemonSearchMatchers,
  pokemonSpriteElements,
  searchResultButton,
  singleTargetToggleButton,
  statEditorRow,
  STAT_LABELS,
  typeBadge,
  moveChip,
  moveTypeIcon,
  natureLabel,
} from "./components.js";
import { watchActiveSet } from "./active-set-sync.js";
import { abilityTerm, attachEntryTooltip, itemTerm } from "./entry-tooltip.js";
import { ambientFieldLabels, mountAmbientFieldControls } from "./field-controls.js";
import { mountSetSheet, mountSheetBar } from "./set-sheet.js";
import {
  applyAmbientFieldControl,
  createAmbientFieldState,
} from "./field-state.js";
import { expandedMoveIndexAfterClick, mostEffectiveMoveIndex } from "./battle-results.js";
import { teamMemberSprite } from "./my-teams-ui.js";

const elements = {
  damageSource: document.querySelector("#damage-source"),
  attackerSummary: document.querySelector("#attacker-summary"),
  defenderSummary: document.querySelector("#defender-summary"),
  attackerPokemon: document.querySelector("#attacker-pokemon"),
  defenderPokemon: document.querySelector("#defender-pokemon"),
  attackerPokemonSprite: document.querySelector("#attacker-pokemon-sprite"),
  defenderPokemonSprite: document.querySelector("#defender-pokemon-sprite"),
  attackerPokemonSearch: document.querySelector("#attacker-pokemon-search"),
  defenderPokemonSearch: document.querySelector("#defender-pokemon-search"),
  attackerPokemonResults: document.querySelector("#attacker-pokemon-results"),
  defenderPokemonResults: document.querySelector("#defender-pokemon-results"),
  attackerTeamSlots: document.querySelector("#attacker-team-slots"),
  defenderTeamSlots: document.querySelector("#defender-team-slots"),
  attackerSavedSet: document.querySelector("#attacker-saved-set"),
  defenderSavedSet: document.querySelector("#defender-saved-set"),
  attackerSaveSet: document.querySelector("#attacker-save-set"),
  defenderSaveSet: document.querySelector("#defender-save-set"),
  attackerDeleteSet: document.querySelector("#attacker-delete-set"),
  defenderDeleteSet: document.querySelector("#defender-delete-set"),
  attackerSpread: document.querySelector("#attacker-spread"),
  defenderSpread: document.querySelector("#defender-spread"),
  attackerNature: document.querySelector("#attacker-nature"),
  defenderNature: document.querySelector("#defender-nature"),
  attackerAbility: document.querySelector("#attacker-ability"),
  defenderAbility: document.querySelector("#defender-ability"),
  attackerItem: document.querySelector("#attacker-item"),
  defenderItem: document.querySelector("#defender-item"),
  attackerMovePicks: document.querySelector("#attacker-move-picks"),
  defenderMovePicks: document.querySelector("#defender-move-picks"),
  attackerStatEditor: document.querySelector("#attacker-stat-editor"),
  defenderStatEditor: document.querySelector("#defender-stat-editor"),
  attackerSpeedMultiplier: document.querySelector("#attacker-speed-multiplier"),
  defenderSpeedMultiplier: document.querySelector("#defender-speed-multiplier"),
  attackerStatus: document.querySelector("#attacker-status"),
  defenderStatus: document.querySelector("#defender-status"),
  attackerCurrentHp: document.querySelector("#attacker-current-hp"),
  defenderCurrentHp: document.querySelector("#defender-current-hp"),
  attackerMaxHp: document.querySelector("#attacker-max-hp"),
  defenderMaxHp: document.querySelector("#defender-max-hp"),
  attackerHpPercent: document.querySelector("#attacker-hp-percent"),
  defenderHpPercent: document.querySelector("#defender-hp-percent"),
  attackerSpeedReadout: document.querySelector("#attacker-speed-readout"),
  defenderSpeedReadout: document.querySelector("#defender-speed-readout"),
  trickRoom: document.querySelector("#trick-room"),
  trickRoomToggle: document.querySelector("#trick-room-toggle"),
  swapSides: document.querySelector("#swap-sides"),
  shareLink: document.querySelector("#battle-share-link"),
  shareStatus: document.querySelector("#battle-share-status"),
  ambientField: document.querySelector("#battle-ambient-field"),
  fieldSideInputs: document.querySelectorAll('input[data-kind="field-side"]'),
  setPaste: document.querySelector("#set-paste"),
  setPasteStatus: document.querySelector("#set-paste-status"),
  setPasteWarnings: document.querySelector("#set-paste-warnings"),
  importAttackerSet: document.querySelector("#import-attacker-set"),
  importDefenderSet: document.querySelector("#import-defender-set"),
  exportAttackerSet: document.querySelector("#export-attacker-set"),
  exportDefenderSet: document.querySelector("#export-defender-set"),
  moveOrder: document.querySelector("#move-order"),
  speedSummary: document.querySelector("#speed-summary"),
  damageCount: document.querySelector("#damage-count"),
  damageList: document.querySelector("#damage-list"),
  status: document.querySelector("#status"),
  teamSelect: document.querySelector("#battle-team-select"),
  teamMembers: document.querySelector("#battle-team-members"),
  teamSave: document.querySelector("#battle-team-save"),
  teamStatus: document.querySelector("#battle-team-status"),
  teamTargets: [...document.querySelectorAll('input[name="battle-team-target"]')],
};

const setPreviews = Object.fromEntries(["attacker", "defender"].map((side) => [side, {
  types: document.querySelector(`#${side}-types-preview`),
  nature: document.querySelector(`#${side}-nature-preview`),
  spread: document.querySelector(`#${side}-spread-preview`),
  ability: document.querySelector(`#${side}-ability-preview`),
  item: document.querySelector(`#${side}-item-preview`),
  speed: document.querySelector(`#${side}-speed-preview`),
  moves: document.querySelector(`#${side}-moves-preview`),
  effects: document.querySelector(`#${side}-effects-preview`),
  mobile: document.querySelector(`#${side}-mobile-preview`),
}]));

const SP_STATS = STAT_KEYS;
const savedSetStore = createSavedSetStore(browserStorage());
const activeSetStore = createActiveSetStore(browserStorage());
// The user's own saved teams (My teams), shown in the team strip above the set cards. Battle's
// six working slots per side (`teamStore` below) stay its own calc state.
const myTeamStore = createMyTeamStore(browserStorage(), { defaultName: (number) => t("myTeams.defaultName", { number }) });
const TEAM_STORAGE_KEY = "pokecal.teams.v1";
const teamStore = createStorageStore(browserStorage(), {
  key: TEAM_STORAGE_KEY,
  createEmpty: () => ({ version: 1, teams: {} }),
  isValid: (value) => value?.version === 1 && value.teams,
});
// Revision of the shared active set (src/data/active-set.js) that this page last consumed or
// wrote itself. Only a newer revision written by another page is handed into the team.
const ACTIVE_SET_CONSUMED_KEY = "pokecal.battle.active-set-consumed.v1";
const activeSetConsumedStore = createStorageStore(browserStorage(), {
  key: ACTIVE_SET_CONSUMED_KEY,
  createEmpty: () => ({ version: 1, revision: null }),
  isValid: (value) => value?.version === 1,
});

// Maps a control element's id suffix (after "attacker-"/"defender-") to the `kind` passed to
// applyControl. Kept in sync with battle.html's control ids.
const ID_CONTROL_KINDS = {
  spread: "spread",
  nature: "nature",
  ability: "ability",
  item: "item",
  "speed-multiplier": "speedMultiplier",
  status: "status",
};

let pokemon = [];
let abilities = [];
let abilityLookup = new Map();
let itemLookup = new Map();
let moveLookup = new Map();
let items = [];
let moves = [];
let teams = createTeamsState();
let damageState = {
  attacker: null,
  defender: null,
};
const moveComboboxCleanups = { attacker: [], defender: [] };

// One field-card panel's worth of side conditions — see battle-state.js's buildCalcInput doc
// comment for why this combines boost- and screen-type keys.
function neutralFieldSidePanel() {
  return {
    helpingHand: false,
    tailwind: false,
    lightScreen: false,
    reflect: false,
    auroraVeil: false,
    friendGuard: false,
  };
}

// Module-level field selections (docs/ROADMAP.md P1-01 step 2) — kept separate from damageState so
// switching either side's Pokémon never resets weather/terrain/format/gravity/Trick Room.
// attackerSide/defenderSide (P1-02) are keyed by physical field side ("Attacker's side"/
// "Defender's side" panels), not by calculation direction — buildCalcInput derives both
// directions' Field objects from these two panels.
let fieldState = {
  ...createAmbientFieldState(),
  trickRoom: false,
  attackerSide: neutralFieldSidePanel(),
  defenderSide: neutralFieldSidePanel(),
};
const ambientFieldControls = mountAmbientFieldControls(elements.ambientField, {
  namePrefix: "battle",
  onChange: handleAmbientFieldControl,
  toggleElements: [elements.trickRoomToggle],
});
ambientFieldControls.sync(fieldState);

// The paired workspace keeps both set summaries visible. Editors use the existing bottom sheets
// on phones and centered dialogs on larger screens, without cloning their live controls.
const sideSheets = Object.fromEntries(["attacker", "defender"].map((side) => [side, mountSetSheet({
  editor: document.querySelector(`#${side}-editor`),
  id: `${side}-sheet`,
  titleKey: side === "attacker" ? "sheet.editAttacker" : "sheet.editDefender",
  doneKey: "sheet.viewResults",
  summaryHost: document.querySelector(`#${side}-summary-card`),
  media: "(min-width: 0px)",
  artwork: true,
})]));
const fieldSheet = mountSetSheet({
  editor: document.querySelector("#field-editor"),
  id: "field-sheet",
  titleKey: "sheet.editField",
  doneKey: "sheet.viewResults",
  editKey: "sheet.editFieldShort",
  summaryHost: document.querySelector("#field-summary-card"),
  media: "(min-width: 0px)",
});
for (const sheet of [...Object.values(sideSheets), fieldSheet]) {
  sheet.element.classList.add("editor-dialog");
}
// Type badges sit under each name, and the field chips sit beside the field label, inside the
// shared summary cards.
for (const side of ["attacker", "defender"]) {
  document.querySelector(`#${side}-summary-card .set-summary-text`)?.append(setPreviews[side].types);
}
const fieldConditionsPreview = document.querySelector("#field-conditions-preview");
document.querySelector("#field-summary-card .set-summary-text")?.append(fieldConditionsPreview);
const sheetBar = mountSheetBar({
  actions: [
    { sheet: sideSheets.attacker, labelKey: "sheet.attacker" },
    { sheet: sideSheets.defender, labelKey: "sheet.defender" },
    { sheet: fieldSheet, labelKey: "sheet.field" },
  ],
});

// Partners offered on the Combined damage card: common Limitless teammates of the attacker.
const COMBINED_TEAMMATE_LIMIT = 8;
const combinedCard = mountCombinedDamage(document.querySelector("#combined-damage"), combinedDamageContext);

initI18n();
initialize();

onLocaleChange(() => {
  if (pokemon.length === 0) return;
  showStatus(elements.status, catalogLoadedStatus({ pokemon, abilities, moves }), { quiet: true });
  renderDamageShell();
  renderTeamStrip();
});

async function initialize() {
  const data = await loadCatalogs({
    onStatus: (text, phase) => {
      showStatus(elements.status, text, { quiet: phase === "loaded" });
    },
  });
  if (!data) return;
  pokemon = data.pokemon;
  abilities = data.abilities;
  abilityLookup = data.abilityLookup;
  itemLookup = data.itemLookup;
  moveLookup = data.moveLookup;
  items = data.items;
  moves = data.moves;
  for (const side of ["attacker", "defender"]) {
    attachEntryTooltip(elements[`${side}Ability`], () => selectedOptionEntry(elements[`${side}Ability`], abilityLookup));
    attachEntryTooltip(elements[`${side}Item`], () => selectedOptionEntry(elements[`${side}Item`], itemLookup));
  }
  const storedTeams = loadStoredTeams();
  teams = storedTeams ? restoreTeams(storedTeams) : createTeamsState();
  const requestedLeftId = new URLSearchParams(globalThis.location?.search ?? "").get("left");
  const requestedLeft = findPokemon(requestedLeftId);
  const activeEntry = activeSetStore.readEntry();
  const activePokemon = isActiveSetUnconsumed(activeEntry, activeSetConsumedStore.read().revision)
    ? findPokemon(activeEntry.set.pokemonId)
    : null;
  // A share link wins over a `?left=` link or a pending hand-off.
  const shared = battleFromShare(readShareHash(globalThis.location?.hash, CALC_SHARE_KEY));
  const sharedMessage = shared ? placeSharedBattle(shared) : "";
  const incoming = shared ? null : requestedLeft ?? activePokemon ?? null;
  const incomingSet = incoming && activeEntry.set?.pokemonId === normalizeDamageId(incoming.id)
    ? activeEntry.set
    : null;
  markActiveSetConsumed(activeEntry.revision);
  removeConsumedUrlParams();
  if (shared) removeShareHash();
  renderDamageShell({ incoming, incomingSet });
  if (shared) {
    syncFieldInputs();
    if (damageState.attacker) persistActiveAttacker(damageState.attacker);
    elements.shareStatus.textContent = sharedMessage;
  }
  // A share link pasted into this tab's address bar only changes the hash: read it like a load.
  globalThis.addEventListener?.("hashchange", () => {
    if (readShareHash(globalThis.location?.hash, CALC_SHARE_KEY)) globalThis.location.reload();
  });
  renderTeamStrip();
  // Back from My teams, or an edit in another tab, refreshes the strip.
  globalThis.addEventListener?.("pageshow", (event) => {
    if (event.persisted) renderTeamStrip();
  });
  globalThis.addEventListener?.("storage", (event) => {
    if (event.key === MY_TEAMS_STORAGE_KEY) renderTeamStrip();
  });
  // Battle keeps its own team copies, so it takes a hand-off only when shown again by Back /
  // Forward (as a fresh load would), never from a background tab: placing a Pokémon already on
  // the team can write Battle's copy to the shared set (see incomingSetUpdatesMember).
  watchActiveSet(takePendingHandOff, { crossTab: false });
}

// Puts a share link's sides on their teams (planSharedSlot) and takes its field. Returns the
// status line: which calc was loaded, and which member it replaced on a full team.
function placeSharedBattle(shared) {
  const replaced = [];
  const names = [];
  for (const side of ["attacker", "defender"]) {
    if (!shared[side]) continue;
    const state = restoreSideState(shared[side]);
    if (!state) continue;
    const { index, replaced: wasReplaced } = planSharedSlot(teams[side], state.pokemon.id, normalizeDamageId);
    const previous = teams[side].slots[index];
    if (wasReplaced && previous?.pokemon) replaced.push(localizedName(previous.pokemon));
    teams = setTeamSlotState(teams, side, index, state);
    teams = activateTeamSlotState(teams, side, index);
    names.push(localizedName(state.pokemon));
  }
  fieldState = { ...fieldState, ...shared.field };
  persistTeams();
  if (names.length === 0) return t("battle.shareMissing");
  const loaded = t("battle.shareLoaded", { names: names.join(t("battle.shareVs")) });
  return replaced.length ? `${loaded} ${t("battle.shareReplaced", { names: replaced.join(", ") })}` : loaded;
}

function removeShareHash() {
  const next = urlWithoutHash(globalThis.location?.href ?? "");
  if (next === null) return;
  try {
    globalThis.history?.replaceState(globalThis.history.state, "", next);
  } catch {
    // See removeConsumedUrlParams.
  }
}

// Copies a link that restores both active sides and the field (src/ui/battle-share.js).
async function copyShareLink() {
  const url = shareUrl(globalThis.location.href, CALC_SHARE_KEY, battleSharePayload({
    attacker: damageState.attacker,
    defender: damageState.defender,
    field: fieldState,
  }));
  try {
    await navigator.clipboard.writeText(url);
    elements.shareStatus.textContent = t("battle.shareCopied");
  } catch {
    // No clipboard (insecure context or refused): put the link in the address bar instead.
    try {
      globalThis.history?.replaceState(globalThis.history.state, "", url);
      elements.shareStatus.textContent = t("battle.shareCopyFailed");
    } catch {
      elements.shareStatus.textContent = url;
    }
  }
}

// Back / Forward restored this page: take a hand-off written since it was last shown.
function takePendingHandOff() {
  const activeEntry = activeSetStore.readEntry();
  if (!isActiveSetUnconsumed(activeEntry, activeSetConsumedStore.read().revision)) return;
  const incoming = findPokemon(activeEntry.set.pokemonId);
  markActiveSetConsumed(activeEntry.revision);
  if (!incoming) return;
  placeIncomingAttacker(incoming, activeEntry.set);
  renderDamage();
}

function findPokemon(id) {
  if (!id) return undefined;
  return pokemon.find((entry) => normalizeDamageId(entry.id) === normalizeDamageId(id));
}

function markActiveSetConsumed(revision) {
  activeSetConsumedStore.write({ version: 1, revision });
}

// Builder and Speed keep their state in storage and treat `?pokemon=` as a one-off hand-off;
// do the same here so a reload after editing restores the saved team, not the URL's defaults.
function removeConsumedUrlParams() {
  const next = urlWithoutConsumedParams(globalThis.location?.href ?? "");
  if (next === null) return;
  try {
    globalThis.history?.replaceState(globalThis.history.state, "", next);
  } catch {
    // Some embedded or file:// contexts refuse history updates; the page still works.
  }
}

for (const control of [
  elements.attackerSpread,
  elements.defenderSpread,
  elements.attackerNature,
  elements.defenderNature,
  elements.attackerAbility,
  elements.defenderAbility,
  elements.attackerItem,
  elements.defenderItem,
  elements.attackerSpeedMultiplier,
  elements.defenderSpeedMultiplier,
  elements.attackerStatus,
  elements.defenderStatus,
  elements.attackerCurrentHp,
  elements.defenderCurrentHp,
  elements.attackerHpPercent,
  elements.defenderHpPercent,
]) {
  control.addEventListener("input", handleDamageControl);
}

for (const control of [
  ...elements.fieldSideInputs,
  elements.trickRoom,
]) {
  control.addEventListener("input", handleFieldControl);
}

const effectLists = Object.fromEntries(["attacker", "defender"].map((side) => [side, mountBattleEffects({
  side,
  elements: {
    add: document.querySelector(`#${side}-effects-add`),
    list: document.querySelector(`#${side}-effects-list`),
    menu: document.querySelector(`#${side}-effects-menu`),
    search: document.querySelector(`#${side}-effects-search`),
    options: document.querySelector(`#${side}-effects-options`),
  },
  getState: () => damageState[side],
  getContext: () => ({ types: damageState[side]?.pokemon?.types, typeChangeTypes: typeChangeMoveTypes(side) }),
  moveLookup: { get: (id) => moveLookup.get(id) },
  onControl: handleEffectControl,
})]));

// Battle state chips and the Add menu report applyControl-shaped controls here.
function handleEffectControl(control) {
  const state = damageState[control.side];
  if (!state) return;
  writeActiveTeamState(control.side, applyControl(state, { ...control, effectiveTypes: typeChangeMoveTypes(control.side) }));
  if (control.key === "typeChangeUsed" || control.kind === "typeChangeType") normalizeTypeChangeForSide(control.side);
  // Reflect Type and Smack Down read the other side too.
  syncAssumptionInputs("attacker");
  syncAssumptionInputs("defender");
  renderDamage();
}

elements.swapSides.addEventListener("click", swapSides);
elements.shareLink.addEventListener("click", copyShareLink);
elements.teamSelect.addEventListener("input", () => {
  myTeamStore.selectTeam(elements.teamSelect.value);
  elements.teamStatus.textContent = "";
  renderTeamStrip();
});
for (const target of elements.teamTargets) target.addEventListener("input", renderTeamStrip);
elements.teamSave.addEventListener("click", saveSideToTeam);
document.addEventListener("keydown", handleKeyboardControl);

elements.importAttackerSet.addEventListener("click", () => importSetPaste("attacker"));
elements.importDefenderSet.addEventListener("click", () => importSetPaste("defender"));
elements.exportAttackerSet.addEventListener("click", () => exportSetPaste("attacker"));
elements.exportDefenderSet.addEventListener("click", () => exportSetPaste("defender"));

for (const side of ["attacker", "defender"]) {
  const input = elements[`${side}PokemonSearch`];
  elements[`${side}SavedSet`].addEventListener("input", () => applySavedSet(side));
  elements[`${side}SaveSet`].addEventListener("click", () => saveCurrentSet(side));
  elements[`${side}DeleteSet`].addEventListener("click", () => deleteCurrentSet(side));
  attachCombobox({
    input,
    resultsEl: elements[`${side}PokemonResults`],
    ...pokemonSearchMatchers(() => ({ pokemon, abilityLookup, moveLookup, itemLookup })),
    onSelect: (picked) => seedDamageSide(side, picked),
    renderRow: (entry, onSelect) => searchResultButton(entry, onSelect, { preventBlur: true }),
  });
}

function renderDamageShell({ incoming = null, incomingSet = null } = {}) {
  const natureOptions = Object.keys(NATURES).map((nature) =>
    optionElement(nature, localizedNatureDropdownLabel(nature)),
  );
  elements.attackerNature.replaceChildren(...natureOptions.map((option) => option.cloneNode(true)));
  elements.defenderNature.replaceChildren(...natureOptions.map((option) => option.cloneNode(true)));

  renderSideInputs("attacker");
  renderSideInputs("defender");

  for (const side of ["attacker", "defender"]) {
    if (side === "attacker" && incoming) placeIncomingAttacker(incoming, incomingSet);
    else if (teams[side].slots.some(Boolean)) renderActiveTeamSlot(side);
    else seedDamageSide(side, defaultPokemonForSide(side));
  }
  renderDamage();
}

// Hands a Pokémon from another page (lookup, builder, speed, or a `?left=` link) to the
// attacker team without replacing an existing member; see planIncomingTeamSlot.
function placeIncomingAttacker(entry, activeSet) {
  const side = "attacker";
  const { outcome, index } = planIncomingTeamSlot(teams[side], entry.id);
  if (outcome === "placed") {
    teams = activateTeamSlotState(teams, side, index);
    seedDamageSide(side, entry, { activeSet });
    return;
  }
  if (outcome === "kept" || outcome === "activated") {
    teams = activateTeamSlotState(teams, side, index);
    const defaultSet = activeSetFromState(championsDefaultsForPokemon(entry, { abilityLookup, moveLookup, items }));
    if (incomingSetUpdatesMember(activeSet, defaultSet)) {
      const member = teams[side].slots[index];
      teams = updateActiveTeamSlot(teams, side, applyActiveSet(member, activeSet, { abilityLookup, itemLookup }));
    }
    persistTeams();
  }
  if (teams[side].slots.some(Boolean)) renderActiveTeamSlot(side);
  else seedDamageSide(side, defaultPokemonForSide(side));
  if (outcome === "full") {
    showStatus(elements.status, t("battle.teamFull", { name: localizedName(entry) }));
  }
}

function swapSides() {
  teams = swapTeamsState(teams);
  fieldState = {
    ...fieldState,
    attackerSide: fieldState.defenderSide,
    defenderSide: fieldState.attackerSide,
  };
  persistTeams();
  renderActiveTeamSlot("attacker");
  renderActiveTeamSlot("defender");
  syncFieldInputs();
  applyAbilityImpliedStages();
  syncSideInputs("attacker");
  syncSideInputs("defender");
  renderDamage();
}

function defaultPokemonForSide(side) {
  if (side === "attacker") return pokemon.find(({ id }) => id === "pikachu") ?? pokemon[0];
  return pokemon.find(({ id }) => id === "blastoise") ?? pokemon.find(({ id }) => id !== "pikachu") ?? pokemon[0];
}

function handleKeyboardControl(event) {
  const input = event.target;
  if (input?.tagName !== "INPUT" || input.type !== "number") return;
  if (!["ArrowUp", "ArrowDown"].includes(event.key)) return;

  const step = Number(input.step);
  const minimum = Number(input.min);
  const maximum = Number(input.max);
  const amount = Number.isFinite(step) && step > 0 ? step : 1;
  const current = Number(input.value);
  const base = Number.isFinite(current) ? current : Number.isFinite(minimum) ? minimum : 0;
  const next = base + (event.key === "ArrowUp" ? amount : -amount);
  const bounded = Number.isFinite(minimum) ? Math.max(minimum, next) : next;
  input.value = String(Number.isFinite(maximum) ? Math.min(maximum, bounded) : bounded);
  event.preventDefault();
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

function hidePokemonSearchResults(side) {
  elements[`${side}PokemonResults`].hidden = true;
  elements[`${side}PokemonSearch`].setAttribute("aria-expanded", "false");
}

function renderSideInputs(side) {
  elements[`${side}StatEditor`].replaceChildren();
}

function seedDamageSide(side, entry, { activeSet = null } = {}) {
  if (!entry) return;
  const existingState = damageState[side];
  const defaults = championsDefaultsForPokemon(entry, {
    abilityLookup,
    moveLookup,
    items,
  });

  // createSideState gives the pure/default shape; the existing battle-condition controls for
  // this side are preserved rather than reset, same as before the battle-state.js extraction.
  const defaultActiveSet = activeSetFromState(defaults);
  let state = createSideState(entry, defaults);
  if (activeSet) state = applyActiveSet(state, activeSet, { abilityLookup, itemLookup });
  state.speedMultiplier = existingState ? Number(elements[`${side}SpeedMultiplier`]?.value ?? 1) : 1;
  state = applyControl(state, {
    kind: "status",
    value: existingState ? elements[`${side}Status`]?.value ?? "" : "",
  });
  writeActiveTeamState(side, state, { activeFallback: activeSet ?? defaultActiveSet });
  renderActiveTeamSlot(side);
  applyAbilityImpliedField(damageState[side].ability);
  applyAbilityImpliedStages();
  syncSideInputs("attacker");
  syncSideInputs("defender");
  renderDamage();
}

function renderActiveTeamSlot(side) {
  const state = teams[side].slots[teams[side].activeIndex];
  damageState[side] = state;
  renderTeamSlots(side);
  if (!state) {
    renderEmptySide(side);
    renderDamage();
    return;
  }

  setSideControlsDisabled(side, false);
  elements[`${side}Pokemon`].value = state.pokemon.id;
  elements[`${side}PokemonSearch`].value = localizedName(state.pokemon);
  renderPokemonSprite(side, state);
  hidePokemonSearchResults(side);
  renderSideSelects(side);
  syncSideInputs(side);
  if (side === "attacker") persistActiveAttacker(state);
}

function renderTeamSlots(side) {
  const container = elements[`${side}TeamSlots`];
  if (!container) return;
  const team = teams[side];
  container.replaceChildren(
    ...team.slots.map((state, index) => {
      const slot = document.createElement("div");
      slot.className = "team-slot";
      if (index === team.activeIndex) slot.classList.add("active");

      const activate = document.createElement("button");
      activate.type = "button";
      activate.className = "team-slot-button";
      activate.textContent = state ? localizedName(state.pokemon) : "+";
      activate.setAttribute("aria-label", state ? `${localizedName(state.pokemon)}, ${index + 1}` : t("battle.addSlot", { number: index + 1 }));
      activate.addEventListener("click", () => activateTeamSlot(side, index));

      const clear = document.createElement("button");
      clear.type = "button";
      clear.className = "team-slot-clear";
      clear.textContent = "×";
      clear.disabled = !state;
      clear.setAttribute("aria-label", t("battle.clearSlot", { number: index + 1 }));
      clear.addEventListener("click", () => clearTeamSlot(side, index));

      slot.append(activate, clear);
      return slot;
    }),
  );
}

function activateTeamSlot(side, index) {
  teams = activateTeamSlotState(teams, side, index);
  persistTeams();
  renderActiveTeamSlot(side);
  applyAbilityImpliedStages();
  syncSideInputs("attacker");
  syncSideInputs("defender");
  renderDamage();
}

function clearTeamSlot(side, index) {
  teams = clearTeamSlotState(teams, side, index);
  persistTeams();
  renderActiveTeamSlot(side);
  applyAbilityImpliedStages();
  syncSideInputs("attacker");
  syncSideInputs("defender");
  renderDamage();
}

function writeActiveTeamState(side, state, { persist = true, activeFallback } = {}) {
  damageState[side] = state;
  teams = updateActiveTeamSlot(teams, side, state);
  if (persist) persistTeams();
  if (side === "attacker") persistActiveAttacker(state, activeFallback);
}

function setSideControlsDisabled(side, disabled) {
  for (const key of [
    "SavedSet", "SaveSet", "DeleteSet", "Spread", "Nature", "Ability", "Item", "SpeedMultiplier",
    "Status", "CurrentHp", "HpPercent",
  ]) {
    elements[`${side}${key}`].disabled = disabled;
  }
  for (const input of document.querySelectorAll(`[data-side="${side}"]`)) input.disabled = disabled;
}

function renderEmptySide(side) {
  clearMoveComboboxes(side);
  setSideControlsDisabled(side, true);
  elements[`${side}Pokemon`].value = "";
  elements[`${side}PokemonSearch`].value = "";
  elements[`${side}PokemonSprite`].replaceChildren();
  elements[`${side}SavedSet`].replaceChildren(optionElement("", t("battle.choosePokemonFirst")));
  elements[`${side}Spread`].replaceChildren(optionElement("", t("battle.choosePokemonFirst")));
  elements[`${side}Nature`].replaceChildren(optionElement("", t("battle.choosePokemonFirst")));
  elements[`${side}Ability`].replaceChildren(optionElement("", t("battle.choosePokemonFirst")));
  elements[`${side}Item`].replaceChildren(optionElement("", t("battle.choosePokemonFirst")));
  elements[`${side}StatEditor`].replaceChildren();
  elements[`${side}MovePicks`].replaceChildren();
  hidePokemonSearchResults(side);
  if (side === "attacker") markActiveSetConsumed(activeSetStore.clearSet());
}

function renderPokemonSprite(side, state) {
  elements[`${side}PokemonSprite`].replaceChildren(...pokemonSpriteElements(state.pokemon, { size: 56 }));
}

function persistActiveAttacker(state, fallback = activeSetStore.readSet()) {
  if (!state?.pokemon) {
    markActiveSetConsumed(activeSetStore.clearSet());
    return;
  }
  markActiveSetConsumed(activeSetStore.writeEntry(activeSetFromState(state, fallback)).revision);
}

function renderSideSelects(side) {
  const spreadSelect = elements[`${side}Spread`];
  const natureSelect = elements[`${side}Nature`];
  const abilitySelect = elements[`${side}Ability`];
  const itemSelect = elements[`${side}Item`];
  const usage = damageState[side].pokemon?.champions?.usage;
  const abilities = rankByUsage(resolvePokemonAbilities(damageState[side].pokemon, abilityLookup), usage?.abilities);
  const rankedItems = rankByUsage(items, usage?.items);

  const usageSpreads = usage?.spreads ?? [];
  spreadSelect.replaceChildren(
    optionElement(
      "",
      usageSpreads.length > 0 ? t("battle.customSpread") : t("battle.noSpreadSource"),
    ),
    ...spreadOptionGroups(usageSpreads),
  );
  syncSpreadSelect(side);
  natureSelect.value = damageState[side].nature;
  abilitySelect.replaceChildren(
    optionElement("", t("battle.noAbility")),
    ...abilities.map((ability) =>
      optionElement(ability.id, localizedName(ability)),
    ),
  );
  itemSelect.replaceChildren(
    optionElement("", t("battle.noItem")),
    ...rankedItems.map((item) =>
      optionElement(item.id, localizedName(item)),
    ),
  );
  abilitySelect.value = damageState[side].ability?.id ?? "";
  itemSelect.value = damageState[side].item?.id ?? "";
  renderDamageMovePickers(side);
  renderSavedSetSelect(side);
}

// NCP sets carry item, ability, nature, SP and moves, so they live in the Set picker
// (applied whole); the Spread picker only lists Smogon ladder nature + SP spreads.
function spreadOptionGroups(usageSpreads) {
  const groups = [];
  if (usageSpreads.length > 0) {
    groups.push(
      optionGroup(
        t("battle.smogonSpreadGroup"),
        usageSpreads.map((spread) =>
          optionElement(
            spread.name,
            Number.isFinite(spread.usagePercent)
              ? `${localizedSpreadName(spread.name)} (${spread.usagePercent}%)`
              : localizedSpreadName(spread.name),
          ),
        ),
      ),
    );
  }
  return groups;
}

function optionGroup(label, options) {
  const group = document.createElement("optgroup");
  group.label = label;
  group.append(...options);
  return group;
}

// Option values for NCP sets are prefixed so they never collide with a saved set's name;
// the option's data-source says which kind was picked.
const NCP_SET_PREFIX = "ncp:";

function renderSavedSetSelect(side, selectedValue = "") {
  const state = damageState[side];
  const sets = savedSetStore.listSets(state?.pokemon?.id);
  const ncpSets = state?.pokemon?.champions?.ncp?.sets ?? [];
  const select = elements[`${side}SavedSet`];
  select.replaceChildren(
    optionElement("", t("battle.championsDefault")),
    ...sets.map((set) => optionElement(set.name, set.name)),
    ...(ncpSets.length > 0
      ? [optionGroup(
        t("battle.ncpSpreadGroup"),
        ncpSets.map((set, index) => {
          const option = optionElement(`${NCP_SET_PREFIX}${index}`, set.name);
          option.dataset.source = "ncp";
          return option;
        }),
      )]
      : []),
  );
  select.value = [...select.options].some((option) => option.value === selectedValue && option.value)
    ? selectedValue
    : "";
  elements[`${side}DeleteSet`].disabled = !select.value || selectedSetSource(side) === "ncp";
}

function selectedSetSource(side) {
  return elements[`${side}SavedSet`].selectedOptions[0]?.dataset.source === "ncp" ? "ncp" : "saved";
}

// The spread dropdown always reflects the side's actual nature + SP: the matching preset, or
// the "Custom spread" option when no preset matches exactly.
function syncSpreadSelect(side) {
  const select = elements[`${side}Spread`];
  const state = damageState[side];
  if (!select || !state) return;
  const names = [...select.options].map((option) => option.value).filter(Boolean);
  select.value = spreadSelectionForState(state, names);
}

function syncSideInputs(side) {
  const state = damageState[side];
  if (!state) return;
  elements[`${side}Nature`].value = state.nature;
  syncSpreadSelect(side);
  elements[`${side}SpeedMultiplier`].value = String(state.speedMultiplier);
  elements[`${side}Status`].value = state.status;
  syncCurrentHpInputs(side);
  for (const input of elements[`${side}StatEditor`].querySelectorAll('input[data-kind="sp"]')) {
    input.value = state.sp[input.dataset.stat] ?? 0;
  }
  for (const input of elements[`${side}StatEditor`].querySelectorAll('select[data-kind="stage"]')) {
    input.value = state.stages[input.dataset.stat] ?? 0;
  }
  syncAssumptionInputs(side);
}

// Updates the ambient controls shared with Builder. Format changes also affect which moves are
// treated as spread moves, so refresh those pickers before recalculating.
function handleAmbientFieldControl(control) {
  fieldState = applyAmbientFieldControl(fieldState, control);
  if (control.key === "format") {
    renderDamageMovePickers("attacker");
    renderDamageMovePickers("defender");
  }
  renderDamage();
}

// Updates the calculator-only side conditions and Trick Room setting.
function handleFieldControl(event) {
  const { id, checked, dataset } = event.target;
  if (dataset.kind === "field-side") {
    const { side, key } = dataset;
    fieldState = { ...fieldState, [side]: { ...fieldState[side], [key]: checked } };
  } else if (id === "trick-room") {
    fieldState = { ...fieldState, trickRoom: checked };
  }
  renderDamage();
}

// Translates a raw DOM event into battle-state.js's `applyControl` call, then writes any
// DOM-visible side effects (SP/stage clamping echoed back into the input, spread selection
// re-syncing the nature/SP/stage inputs) before re-rendering.
function handleDamageControl(event) {
  const control = controlFromTarget(event.target);
  if (control) {
    const state = damageState[control.side];
    if (state) {
      writeActiveTeamState(control.side, applyControl(state, control));
      if (control.kind === "spread") syncSideInputs(control.side);
      if (control.kind === "nature") syncSpreadSelect(control.side);
      if (control.kind === "ability") {
        applyAbilityImpliedField(damageState[control.side].ability);
        applyAbilityImpliedStages();
        syncSideInputs("attacker");
        syncSideInputs("defender");
      }
      if (control.kind === "move" || control.kind === "ability" || control.kind === "typeChangeUsed" || control.kind === "typeChangeType") {
        normalizeTypeChangeForSide(control.side);
        syncAssumptionInputs(control.side);
      }
      if (["move", "crit", "ability", "item"].includes(control.kind)) {
        renderDamageMovePickers(control.side);
      }
      if (control.kind === "sp" || control.kind === "stage") {
        const key = control.kind === "stage" ? "stages" : "sp";
        event.target.value = damageState[control.side][key][control.stat];
        if (control.kind === "sp") syncSpreadSelect(control.side);
      }
      // The foe's Defense and Sp. Def decide Download's stat, so re-check it after any edit.
      if (["sp", "stage", "nature", "spread"].includes(control.kind) && reconcileDownloadBoosts()) {
        persistTeams();
        syncSideInputs("attacker");
        syncSideInputs("defender");
      }
    }
  }
  renderDamage();
}

function applyAbilityImpliedField(ability) {
  const implied = impliedField(ability);
  let nextFieldState = fieldState;
  if (implied.weather !== undefined && fieldState.weather !== implied.weather) {
    nextFieldState = { ...nextFieldState, weather: implied.weather };
  }
  if (implied.terrain !== undefined && fieldState.terrain !== implied.terrain) {
    nextFieldState = { ...nextFieldState, terrain: implied.terrain };
  }
  fieldState = nextFieldState;
  ambientFieldControls.sync(fieldState);
}

function applyAbilityImpliedStages() {
  let changed = false;
  for (const side of ["attacker", "defender"]) {
    const opposingSide = side === "attacker" ? "defender" : "attacker";
    const state = damageState[side];
    const opposingState = damageState[opposingSide];
    if (!state || !opposingState) continue;
    const implied = impliedStageDefaults({
      ownAbility: state.ability,
      opposingAbility: opposingState.ability,
      stages: state.stages,
    });
    if (Object.keys(implied).length > 0) {
      writeActiveTeamState(
        side,
        { ...state, stages: { ...state.stages, ...implied } },
        { persist: false },
      );
      changed = true;
    }
  }
  if (reconcileDownloadBoosts()) changed = true;
  if (changed) persistTeams();
}

// Moves Download's +1 to the stat the current foe calls for (see reconcileDownloadBoost).
// Returns whether a side changed; the caller persists.
function reconcileDownloadBoosts() {
  let changed = false;
  for (const side of ["attacker", "defender"]) {
    const state = damageState[side];
    const opposingState = damageState[side === "attacker" ? "defender" : "attacker"];
    if (!state) continue;
    const defenses = opposingState?.pokemon
      ? { def: finalStat(opposingState, "def"), spd: finalStat(opposingState, "spd") }
      : null;
    const next = reconcileDownloadBoost(state, defenses);
    if (next !== state) {
      writeActiveTeamState(side, next, { persist: false });
      changed = true;
    }
  }
  return changed;
}

function syncFieldInputs() {
  ambientFieldControls.sync(fieldState);
  elements.trickRoom.checked = fieldState.trickRoom;
  for (const input of elements.fieldSideInputs) {
    input.checked = Boolean(fieldState[input.dataset.side]?.[input.dataset.key]);
  }
}

function importSetPaste(side) {
  const parsed = parseSetPaste(elements.setPaste.value, setPasteCatalogs());
  applyParsedSet(side, parsed);
  setSetPasteStatus(parsed.warnings);
}

function applySavedSet(side) {
  const selectedName = elements[`${side}SavedSet`].value;
  if (!selectedName) {
    seedDamageSide(side, damageState[side]?.pokemon);
    setSetPasteStatus([]);
    return;
  }

  const text = selectedSetSource(side) === "ncp"
    ? ncpSetText(side, selectedName)
    : savedSetStore
      .listSets(damageState[side]?.pokemon?.id)
      .find((set) => set.name === selectedName)?.text;
  if (!text) {
    renderSavedSetSelect(side);
    return;
  }

  elements.setPaste.value = text;
  const parsed = parseSetPaste(text, setPasteCatalogs());
  applyParsedSet(side, parsed);
  renderSavedSetSelect(side, selectedName);
  setSetPasteStatus(parsed.warnings);
}

function ncpSetText(side, value) {
  const pokemonEntry = damageState[side]?.pokemon;
  const set = pokemonEntry?.champions?.ncp?.sets?.[Number(value.slice(NCP_SET_PREFIX.length))];
  return set ? ncpSetPaste(pokemonEntry, set) : "";
}

async function saveCurrentSet(side) {
  const pokemonId = damageState[side]?.pokemon?.id;
  if (!pokemonId) return;
  const name = await promptSetName(savedSetStore, pokemonId, localizedName(damageState[side].pokemon));
  const state = damageState[side];
  if (!name || state?.pokemon?.id !== pokemonId) return;

  const stateForPaste = {
    ...state,
    moves: selectedDamageMoves(side).map(({ move }) => move),
  };
  const saved = savedSetStore.saveSet(state.pokemon.id, name, stateForPaste);
  if (!saved) return;
  elements.setPaste.value = saved.text;
  renderSavedSetSelect(side, saved.name);
  setSetPasteStatus([]);
}

async function deleteCurrentSet(side) {
  const selectedName = elements[`${side}SavedSet`].value;
  const pokemonId = damageState[side]?.pokemon?.id;
  if (!pokemonId || !selectedName || selectedSetSource(side) === "ncp") return;
  const confirmed = await confirmDialog(t("battle.deleteConfirm", { name: selectedName }), {
    confirmLabel: t("dialog.delete"),
    danger: true,
  });
  if (!confirmed) return;

  savedSetStore.deleteSet(pokemonId, selectedName);
  renderSavedSetSelect(side);
  setSetPasteStatus([]);
}

function applyParsedSet(side, parsed) {
  if (parsed.pokemon) seedDamageSide(side, parsed.pokemon);
  const state = damageState[side];
  if (state) {
    writeActiveTeamState(side, {
      ...state,
      ability: parsed.ability ?? state.ability,
      ...(parsed.ability && !isTypeChangeAbility(parsed.ability)
        ? { typeChangeUsed: false, typeChangeType: "" }
        : {}),
      item: parsed.item ?? state.item,
      nature: parsed.nature || state.nature,
      sp: parsed.hasSpread ? parsed.sp : state.sp,
      selectedMoveIds: parsed.selectedMoveIds.length
        ? [0, 1, 2, 3].map((index) => parsed.selectedMoveIds[index] ?? "")
        : state.selectedMoveIds,
    });
    normalizeTypeChangeForSide(side);
    renderSideSelects(side);
    syncSideInputs(side);
    applyAbilityImpliedField(damageState[side].ability);
    applyAbilityImpliedStages();
    syncSideInputs("attacker");
    syncSideInputs("defender");
    renderDamage();
  }
}

function exportSetPaste(side) {
  const state = damageState[side];
  if (!state) return;
  const text = formatSetPaste(state, { moves: damageMovesForSide(side) });
  elements.setPaste.value = text;
  navigator.clipboard?.writeText(text);
  setSetPasteStatus([]);
}

function setPasteCatalogs() {
  return { pokemon, abilities, items, moves };
}

function setSetPasteStatus(warnings) {
  elements.setPasteStatus.textContent = warnings.length
    ? t("count.warnings", { count: warnings.length })
    : t("battle.ready");
  elements.setPasteWarnings.hidden = warnings.length === 0;
  elements.setPasteWarnings.textContent = warnings.map((warning) => formatSetWarning(warning, getLocale())).join(" · ");
}

function controlFromTarget(target) {
  const idMatch = /^(attacker|defender)-(spread|nature|ability|item|speed-multiplier|status|current-hp|hp-percent)$/.exec(
    target.id ?? "",
  );
  if (idMatch) {
    const [, side, key] = idMatch;
    const kind = ID_CONTROL_KINDS[key];
    if (key === "current-hp" || key === "hp-percent") {
      const maxHp = finalStat(damageState[side], "hp");
      const value = key === "current-hp" ? Number(target.value) / maxHp : Number(target.value) / 100;
      return { kind: "currentHpFraction", side, value, maxHp };
    }
    return { kind, side, value: controlValue(kind, target) };
  }
  if (target.dataset.kind === "sp" || target.dataset.kind === "stage") {
    const { side, kind, stat } = target.dataset;
    return { kind, side, stat, value: target.value };
  }
  if (target.dataset.kind === "damage-move") {
    const { side, index } = target.dataset;
    return { kind: "move", side, index: Number(index), value: target.value };
  }
  if (target.dataset.kind === "single-target") {
    const { side, index } = target.dataset;
    return { kind: "singleTarget", side, index: Number(index), value: target.getAttribute("aria-pressed") === "true" };
  }
  if (target.dataset.kind === "move-option") {
    const { side, index, key } = target.dataset;
    return { kind: "moveOption", side, index: Number(index), key, value: target.value };
  }
  if (target.dataset.kind === "crit") {
    const { side, index } = target.dataset;
    return { kind: "crit", side, index: Number(index), value: target.getAttribute("aria-pressed") === "true" };
  }
  return null;
}

function controlValue(kind, target) {
  if (kind === "ability") return selectedOptionEntry(target, abilityLookup);
  if (kind === "item") return selectedOptionEntry(target, itemLookup);
  return target.value;
}

function selectedOptionEntry(select, lookup) {
  if (!select.value) return null;
  return lookup.get(normalizeDamageId(select.value)) ?? {
    id: select.value,
    name: select.selectedOptions[0]?.textContent?.split(" · ")[0] ?? select.value,
  };
}

function renderDamageMovePickers(side) {
  const state = damageState[side];
  if (!state?.pokemon) {
    clearMoveComboboxes(side);
    return;
  }
  const sideMoves = damageMovesForSide(side);
  clearMoveComboboxes(side);

  elements[`${side}MovePicks`].replaceChildren(
    ...[0, 1, 2, 3].map((index) => {
      const row = document.createElement("div");
      row.className = "damage-move-row";
      const selectedId = state.selectedMoveIds[index] ?? sideMoves[index]?.id ?? "";
      const selectedMove = sideMoves.find((move) => normalizeDamageId(move.id) === normalizeDamageId(selectedId));
      // The move's type mark leads the slot, as in the Builder and Matchups set editor; the
      // search input is still named "Move 1"…"Move 4".
      const typeIcon = moveTypeIcon(selectedMove);
      const hidden = document.createElement("input");
      hidden.type = "hidden";
      hidden.value = selectedMove?.id ?? selectedId;
      hidden.dataset.kind = "damage-move";
      hidden.dataset.side = side;
      hidden.dataset.index = String(index);
      const combobox = moveSlotCombobox({
        index,
        moves: sideMoves,
        selectedMove,
        showSelection: "placeholder",
        onSelect: (picked, search) => {
          hidden.value = picked.id;
          moveTypeIcon(picked, { icon: typeIcon });
          search.value = localizedName(picked);
          search.placeholder = localizedName(picked);
          handleDamageControl({ target: hidden });
        },
      });
      combobox.element.prepend(hidden);
      moveComboboxCleanups[side].push(combobox.destroy);
      row.append(typeIcon, combobox.element);

      row.append(critToggleButton({
        index,
        side,
        selectedMove,
        pokemon: state.pokemon,
        state,
        manual: state.critMoves?.[index],
        onToggle: (_pressed, crit) => handleDamageControl({ target: crit }),
      }));
      const singleTarget = singleTargetToggleButton({
        index,
        side,
        selectedMove,
        pressed: state.singleTargetMoves?.[index],
        onToggle: (_pressed, button) => handleDamageControl({ target: button }),
      });
      if (singleTarget) row.append(singleTarget);

      for (const descriptor of moveConditionDescriptors(selectedMove, state)) {
        row.append(moveConditionSelect(descriptor, {
          index,
          side,
          value: moveConditionValue(state, index, descriptor),
          onInput: handleDamageControl,
        }));
      }
      return row;
    }),
  );
}

function clearMoveComboboxes(side) {
  for (const cleanup of moveComboboxCleanups[side]) cleanup();
  moveComboboxCleanups[side] = [];
}

function renderDamage() {
  const attacker = damageState.attacker;
  const defender = damageState.defender;
  if (!attacker?.pokemon || !defender?.pokemon) {
    elements.damageSource.textContent = t("battle.selectSides");
    elements.attackerSummary.textContent = attacker ? sideSummary(attacker) : "—";
    elements.defenderSummary.textContent = defender ? sideSummary(defender) : "—";
    elements.attackerStatEditor.replaceChildren();
    elements.defenderStatEditor.replaceChildren();
    elements.moveOrder.textContent = t("battle.selectSidesOrder");
    elements.speedSummary.textContent = "";
    elements.damageCount.textContent = "—";
    elements.damageList.replaceChildren();
    combinedCard.render();
    renderSheetSummaries();
    return;
  }

  elements.damageSource.textContent = t("battle.defaults");
  renderSheetSummaries();

  elements.attackerSummary.textContent = sideSummary(attacker);
  elements.defenderSummary.textContent = sideSummary(defender);
  const speedContext = finalSpeedContext();
  renderStatEditor("attacker", speedContext.field, speedContext.options);
  renderStatEditor("defender", speedContext.field, speedContext.options);
  syncCurrentHpInputs("attacker");
  syncCurrentHpInputs("defender");

  // Weather, terrain, item, and other field-dependent move conversions can change the
  // available current-type choices without a side-control event. Normalize both sides before
  // assembling the render's immutable calculation input so stale established types are cleared.
  normalizeTypeChangeForSide("attacker");
  normalizeTypeChangeForSide("defender");
  const calcInput = buildCalcInput(damageState, fieldState);

  syncAssumptionInputs("attacker");
  syncAssumptionInputs("defender");

  renderMoveOrder(calcInput.field, calcInput);
  const attackerRows = renderDamageCards("attacker", calcInput);
  const defenderRows = renderDamageCards("defender", calcInput);
  const rows = [...attackerRows, ...defenderRows];
  elements.damageCount.textContent = t("count.moves", { count: rows.length });
  elements.damageList.replaceChildren(
    damageColumn(t("battle.damageDirection", {
      attacker: localizedName(attacker.pokemon),
      defender: localizedName(defender.pokemon),
    }), attackerRows),
    damageColumn(t("battle.damageDirection", {
      attacker: localizedName(defender.pokemon),
      defender: localizedName(attacker.pokemon),
    }), defenderRows),
  );
  translateSubtree(elements.attackerStatEditor, elements.defenderStatEditor, elements.damageList);
  combinedCard.render();
}

// The Combined damage card's view of the page (see mountCombinedDamage in battle-combined.js).
function combinedDamageContext() {
  const attacker = damageState.attacker;
  const defender = damageState.defender;
  if (!attacker?.pokemon || !defender?.pokemon) return { attacker, defender };
  return {
    attacker,
    defender,
    attackerMoves: selectedDamageMoves("attacker"),
    partners: combinedPartners(attacker),
    partnerMoves: partnerDamageMoves,
    calculate: calculatePartnerDamage,
    attackerFirst: (partner, attackerMove, partnerMove) => compareMoveOrder({
      attacker: { ...attacker, tailwind: Boolean(fieldState.attackerSide?.tailwind) },
      defender: { ...partner, tailwind: Boolean(fieldState.attackerSide?.tailwind) },
      attackerMove,
      defenderMove: partnerMove,
      trickRoom: fieldState.trickRoom,
      field: fieldState,
    }).firstSide !== "defender",
  };
}

// The selected My team's members first, then the attacker's common teammates; the attacker's
// own species and repeats are left out.
function combinedPartners(attacker) {
  const seen = new Set([normalizeDamageId(attacker.pokemon.id)]);
  const partners = [];
  const team = myTeamStore.selectedTeam();
  if (team) {
    parseTeamMembers(team, setPasteCatalogs()).forEach(({ parsed }, index) => {
      const id = normalizeDamageId(parsed.pokemon?.id);
      if (!id || seen.has(id)) return;
      seen.add(id);
      partners.push({
        key: `team:${index}`,
        label: localizedName(parsed.pokemon),
        group: t("battle.combinedGroupTeam", { team: team.name }),
        state: applyParsedMember(partnerDefaults(parsed.pokemon), parsed),
      });
    });
  }
  for (const { pokemon: entry } of commonTeammates(attacker.pokemon, pokemon, { limit: COMBINED_TEAMMATE_LIMIT })) {
    const id = normalizeDamageId(entry.id);
    if (seen.has(id)) continue;
    seen.add(id);
    partners.push({
      key: `mate:${id}`,
      label: localizedName(entry),
      group: t("battle.combinedGroupMates", { name: localizedName(attacker.pokemon) }),
      state: partnerDefaults(entry),
    });
  }
  return partners;
}

function partnerDefaults(entry) {
  return createSideState(entry, championsDefaultsForPokemon(entry, { abilityLookup, moveLookup, items }));
}

function partnerDamageMoves(state) {
  const movesById = new Map(resolveChampionsPokemonMoves(state.pokemon, moveLookup).map((move) => [normalizeDamageId(move.id), move]));
  return state.selectedMoveIds
    .map((id, index) => {
      const move = movesById.get(normalizeDamageId(id));
      return move ? { move, index } : null;
    })
    .filter(Boolean);
}

// One hit on the defender by `state` (the attacker, with its card's move settings, or a partner
// on the attacker's side of the field).
function calculatePartnerDamage(state, move, index) {
  const input = buildCalcInput({ attacker: state, defender: damageState.defender }, fieldState);
  const moveOptions = state === damageState.attacker
    ? moveOptionsForDamage("attacker", index, move)
    : { ...moveOptionsForSlot(state, index, move), critical: Boolean(state.critMoves?.[index]) };
  return calculateDamage({
    attacker: input.attacker,
    defender: input.defender,
    move,
    attackerState: input.attackerState,
    defenderState: input.defenderState,
    field: input.field,
    critical: moveOptions.critical,
    moveOptions,
  });
}

function targetMovedForMove(side, index, move) {
  const stored = damageState[side].targetMovedOverrides?.[index];
  if (stored !== null && stored !== undefined) return Boolean(stored);
  const otherSide = side === "attacker" ? "defender" : "attacker";
  if (!damageState[otherSide]?.pokemon) return false;
  const opponentMove = selectedDamageMoves(otherSide)[0]?.move;
  if (!opponentMove) return false;
  const sideState = {
    ...damageState[side],
    tailwind: Boolean(fieldState[`${side}Side`]?.tailwind),
  };
  const otherState = {
    ...damageState[otherSide],
    tailwind: Boolean(fieldState[`${otherSide}Side`]?.tailwind),
  };
  const order = compareMoveOrder({
    attacker: sideState,
    defender: otherState,
    attackerMove: move,
    defenderMove: opponentMove,
    trickRoom: fieldState.trickRoom,
    field: fieldState,
  });
  return order.firstSide === "defender";
}

function moveOptionsForDamage(side, index, move) {
  const otherSide = side === "attacker" ? "defender" : "attacker";
  const slotOptions = moveOptionsForSlot(damageState[side], index, move);
  return {
    ...slotOptions,
    critical: Boolean(damageState[side].critMoves?.[index]),
    opponentMove: selectedDamageMoves(otherSide)[0]?.move,
    targetMoved: slotOptions.targetMoved ?? targetMovedForMove(side, index, move),
  };
}

function renderStatEditor(side, field = {}, speedOptions = {}) {
  const state = damageState[side];
  const container = elements[`${side}StatEditor`];
  if (!state?.pokemon) {
    container.replaceChildren();
    return;
  }
  const nature = NATURES[state.nature] ?? {};
  const fieldStateForSide = {
    ...sideStateForCalc(state),
    tailwind: Boolean(fieldState[`${side}Side`]?.tailwind),
  };
  elements[`${side}SpeedReadout`].textContent = t("battle.speed", { value: finalSpeed(fieldStateForSide, field, speedOptions) });
  const rows = ensureRenderedRows(
    container,
    ".battle-stat-editor-row",
    () => [statEditorHeader(), ...SP_STATS.map((stat) => statEditorRow(stat, {
      side,
      base: state.pokemon.baseStats[stat],
      sp: state.sp[stat] ?? 0,
      final: finalStat(fieldStateForSide, stat, field, speedOptions),
      stage: state.stages[stat] ?? 0,
      onChange: handleDamageControl,
    }))],
  );
  for (const [index, stat] of SP_STATS.entries()) {
    const row = rows[index];
    row.querySelector(".stat-cell-base").textContent = String(state.pokemon.baseStats[stat]);
    row.querySelector('input[data-kind="sp"]').value = String(state.sp[stat] ?? 0);
    const final = row.querySelector(".stat-cell-final");
    final.textContent = String(finalStat(fieldStateForSide, stat, field, speedOptions));
    final.classList.toggle("increase", nature.up === stat);
    final.classList.toggle("decrease", nature.down === stat);
    const stage = row.querySelector('select[data-kind="stage"]');
    if (stage) stage.value = String(state.stages[stat] ?? 0);
  }
}

function statEditorHeader() {
  const header = document.createElement("div");
  header.className = "battle-stat-editor-header";
  for (const label of [t("battle.statHeader"), t("battle.baseHeader"), "SP", t("battle.finalHeader"), t("battle.stageHeader")]) {
    const cell = document.createElement("span");
    cell.textContent = label;
    header.append(cell);
  }
  return header;
}

function syncCurrentHpInputs(side) {
  const state = damageState[side];
  if (!state?.pokemon) return;
  const maxHp = finalStat(state, "hp");
  const currentHp = Math.min(maxHp, Math.max(1, Math.round(maxHp * state.currentHpFraction)));
  elements[`${side}CurrentHp`].min = "1";
  elements[`${side}CurrentHp`].max = String(maxHp);
  elements[`${side}CurrentHp`].value = String(currentHp);
  elements[`${side}MaxHp`].textContent = `/ ${maxHp}`;
  elements[`${side}HpPercent`].value = String(Number(((currentHp / maxHp) * 100).toFixed(1)));
}

function syncAssumptionInputs(side) {
  effectLists[side]?.render();
}

function normalizeTypeChangeForSide(side) {
  const state = damageState[side];
  if (!state) return;
  const normalized = normalizeTypeChangeState(state, typeChangeMoveTypes(side));
  if (normalized !== state) writeActiveTeamState(side, normalized);
}

function typeChangeMoveTypes(side) {
  const state = damageState[side];
  if (!state?.pokemon) return [];
  const moveState = {
    ...state,
    typeChangeUsed: false,
    typeChangeType: "",
  };
  const calcInput = damageState.attacker?.pokemon && damageState.defender?.pokemon
    ? buildCalcInput(damageState, fieldState)
    : null;
  const attacker = state.pokemon;
  const field = calcInput?.field ?? fieldState;
  const suppressed = neutralizingGasActive();
  return [...new Set(selectedDamageMoves(side).map(({ move }) => resolveMoveType({
    attacker,
    defender: side === "attacker" ? calcInput?.defender ?? damageState.defender?.pokemon : calcInput?.attacker ?? damageState.attacker?.pokemon,
    move,
    attackerState: moveState,
    defenderState: side === "attacker" ? calcInput?.defenderState ?? {} : calcInput?.attackerState ?? {},
    field,
    suppressAttackerAbility: suppressed,
  })).filter(Boolean))];
}

function finalStat(state, stat, field = {}, speedOptions = {}) {
  if (stat === "spe") return finalSpeed(state, field, speedOptions);
  return calculateStat({
    base: state.pokemon.baseStats[stat],
    stat,
    sp: state.sp[stat] ?? 0,
    nature: state.nature,
    stage: stat === "hp" ? 0 : state.stages[stat] ?? 0,
  });
}

function damageColumn(title, cards) {
  const column = document.createElement("section");
  column.className = "damage-result-column";
  column.setAttribute("aria-label", title);

  const heading = document.createElement("h3");
  heading.textContent = title;
  column.append(heading, ...cards);
  return column;
}

function renderDamageCards(sourceSide, calcInput) {
  const entries = selectedDamageMoves(sourceSide).map(({ move, index }) => ({
    move,
    index,
    moveOptions: moveOptionsForDamage(sourceSide, index, move),
  }));
  const results = entries.map(({ move, moveOptions }) => calculateDamageForMove(move, sourceSide, calcInput, moveOptions));
  const initialExpandedIndex = mostEffectiveMoveIndex(results);
  let expandedIndex = initialExpandedIndex;
  let cards = [];

  cards = entries.map(({ move, index, moveOptions }, cardIndex) => renderDamageCard(
    move,
    sourceSide,
    cardIndex === initialExpandedIndex,
    calcInput,
    moveOptions,
    results[cardIndex],
    (open) => {
      if (!open) {
        if (expandedIndex === cardIndex) expandedIndex = null;
        return;
      }
      expandedIndex = expandedMoveIndexAfterClick(expandedIndex, cardIndex);
      for (const sibling of cards) {
        if (sibling !== cards[cardIndex]) sibling.open = false;
      }
    },
  ));
  return cards;
}

function calculateDamageForMove(move, sourceSide, calcInput, moveOptions = {}) {
  const isDefenderSource = sourceSide === "defender";
  return calculateDamage({
    attacker: isDefenderSource ? calcInput.defender : calcInput.attacker,
    defender: isDefenderSource ? calcInput.attacker : calcInput.defender,
    move,
    attackerState: isDefenderSource ? calcInput.defenderState : calcInput.attackerState,
    defenderState: isDefenderSource ? calcInput.attackerState : calcInput.defenderState,
    // The Defender's side conditions boost the defender's own moves when it's the source of
    // this row (and the Attacker's side conditions become the incoming screens) — see
    // battle-state.js's buildCalcInput doc comment.
    field: isDefenderSource ? calcInput.reverseField : calcInput.field,
    critical: moveOptions.critical,
    moveOptions,
  });
}

function renderDamageCard(move, sourceSide, selected, calcInput, moveOptions = {}, result = null, onToggle) {
  const damageResult = result ?? calculateDamageForMove(move, sourceSide, calcInput, moveOptions);
  const isDefenderSource = sourceSide === "defender";
  const description = formatResultDescription({
    attackerState: isDefenderSource ? calcInput.defenderState : calcInput.attackerState,
    defenderState: isDefenderSource ? calcInput.attackerState : calcInput.defenderState,
    move,
    field: isDefenderSource ? calcInput.reverseField : calcInput.field,
    result: damageResult,
  }, getLocale());

  const card = document.createElement("details");
  card.className = "damage-result-card";
  card.open = selected;

  const summary = document.createElement("summary");
  const heading = document.createElement("span");
  heading.className = "damage-result-heading";

  const name = document.createElement("strong");
  name.textContent = localizedName(move);

  const percent = document.createElement("span");
  percent.className = "damage-percent";
  percent.textContent = damageResult.supported ? formatDamageResult(damageResult) : t("battle.unsupported");
  heading.append(name, percent);

  const meta = document.createElement("span");
  meta.className = "damage-result-meta";
  if (move.type) meta.append(typeBadge(move.type));

  const priority = Number(move.priority ?? 0);
  if (priority !== 0) {
    const priorityBadge = document.createElement("span");
    priorityBadge.className = `move-priority-badge inline ${priority > 0 ? "positive" : "negative"}`;
    priorityBadge.textContent = formatMovePriority(priority);
    meta.append(priorityBadge);
  }

  const ko = document.createElement("span");
  ko.className = "damage-ko";
  ko.textContent = damageResult.supported
    ? formatKoResult(damageResult.ko, getLocale())
    : formatDamageReason(formatDamageResult(damageResult), getLocale());
  summary.append(heading, meta, ko);
  card.append(summary);

  const details = document.createElement("div");
  details.className = "damage-result-details";
  if (damageResult.supported) {
    const line = document.createElement("p");
    line.className = "damage-result-line";
    line.textContent = description;

    const copy = document.createElement("button");
    copy.type = "button";
    copy.className = "damage-copy-button";
    copy.textContent = t("battle.copy");
    copy.addEventListener("click", () => {
      navigator.clipboard?.writeText(description);
    });

    details.append(line, copy);
  }

  if (damageResult.supported && damageResult.notes?.length) {
    const notes = document.createElement("p");
    notes.className = "damage-notes";
    notes.textContent = damageResult.notes.map((note) => formatDamageNote(note, getLocale(), {
      move,
      entities: [
        calcInput.attackerState.ability,
        calcInput.attackerState.item,
        calcInput.defenderState.ability,
        calcInput.defenderState.item,
      ],
    })).join(" · ");
    details.append(notes);
  }

  card.append(details);
  card.addEventListener("toggle", () => onToggle?.(card.open));
  return card;
}

function renderMoveOrder(field, calcInput) {
  const [attackerEntry] = selectedDamageMoves("attacker");
  const [defenderEntry] = selectedDamageMoves("defender");
  const attackerMove = attackerEntry?.move;
  const defenderMove = defenderEntry?.move;
  if (!attackerMove || !defenderMove) {
    elements.moveOrder.textContent = t("battle.selectMovesOrder");
    return;
  }

  const result = compareMoveOrder({
    attacker: calcInput.attackerState,
    defender: calcInput.defenderState,
    attackerMove,
    defenderMove,
    trickRoom: field.trickRoom,
    field,
  });
  elements.moveOrder.textContent = formatMoveOrderResult(result, field, getLocale());
  elements.speedSummary.textContent = t("battle.speedComparison", {
    attacker: localizedName(damageState.attacker.pokemon),
    attackerSpeed: result.attackerSpeed,
    defender: localizedName(damageState.defender.pokemon),
    defenderSpeed: result.defenderSpeed,
  });
}

function neutralizingGasActive() {
  return [damageState.attacker, damageState.defender]
    .some((state) => normalizeDamageId(state?.ability?.id ?? state?.ability?.name) === "neutralizinggas");
}

function finalSpeedContext() {
  const neutralizingGas = neutralizingGasActive();
  const weatherSuppressed = !neutralizingGas && [damageState.attacker, damageState.defender]
    .some((state) => ["cloudnine", "airlock"].includes(
      normalizeDamageId(state?.ability?.id ?? state?.ability?.name),
    ));
  return {
    field: weatherSuppressed ? { ...fieldState, weather: "" } : fieldState,
    options: { suppressAbility: neutralizingGas },
  };
}

function selectedDamageMoves(side) {
  const movesById = new Map(damageMovesForSide(side).map((move) => [normalizeDamageId(move.id), move]));
  return damageState[side].selectedMoveIds
    .map((id, index) => {
      const move = movesById.get(normalizeDamageId(id));
      return move ? { move, index } : null;
    })
    .filter(Boolean);
}

function damageMovesForSide(side) {
  const state = damageState[side];
  if (!state?.pokemon) return [];
  return rankByUsage(
    resolveChampionsPokemonMoves(state.pokemon, moveLookup),
    state.pokemon.champions?.usage?.moves,
  );
}

function sideSummary(state) {
  return localizedName(state.pokemon);
}

function renderSetPreview(side) {
  const state = damageState[side];
  const preview = setPreviews[side];
  if (!state?.pokemon) {
    preview.types.replaceChildren();
    preview.moves.replaceChildren();
    preview.effects.replaceChildren();
    for (const key of ["nature", "spread", "ability", "item", "speed"]) preview[key].textContent = "—";
    preview.mobile.textContent = "";
    return;
  }

  const otherSide = side === "attacker" ? "defender" : "attacker";
  const currentTypes = effectiveSideTypes(state, effectiveSideTypes(damageState[otherSide]) ?? damageState[otherSide]?.pokemon?.types ?? []);
  preview.types.replaceChildren(...(currentTypes ?? state.pokemon.types).map(typeBadge));
  preview.nature.replaceChildren(natureLabel(state.nature));
  preview.spread.textContent = `${SP_STATS.map((stat) => state.sp[stat] ?? 0).join("/")} SP`;
  if (state.ability) preview.ability.replaceChildren(abilityTerm(state.ability));
  else preview.ability.textContent = t("builder.noAbility");
  if (state.item) preview.item.replaceChildren(itemTerm(state.item));
  else preview.item.textContent = t("builder.noItem");
  const speedContext = finalSpeedContext();
  const speed = finalSpeed({
    ...sideStateForCalc(state),
    tailwind: Boolean(fieldState[`${side}Side`]?.tailwind),
  }, speedContext.field, speedContext.options);
  const selectedMoves = selectedDamageMoves(side);
  preview.speed.textContent = String(speed);
  preview.mobile.textContent = t("battle.mobileSetPreview", { speed, count: selectedMoves.length });
  preview.moves.replaceChildren(...selectedMoves.map(({ move }) => moveChip(move)));
  preview.effects.replaceChildren(...(effectLists[side]?.summaries() ?? []).map((text) => {
    const chip = document.createElement("span");
    chip.className = "battle-field-chip";
    chip.textContent = text;
    return chip;
  }));
}

function renderSheetSummaries() {
  const names = ["attacker", "defender"].map((side) => {
    const state = damageState[side];
    renderSetPreview(side);
    sideSheets[side].update({
      pokemon: state?.pokemon ?? null,
      label: t(side === "attacker" ? "sheet.attacker" : "sheet.defender"),
      title: state?.pokemon ? localizedName(state.pokemon) : "—",
      meta: state?.pokemon
        ? [localizedTerm("nature", state.nature), state.item ? localizedName(state.item) : t("builder.noItem")].join(" · ")
        : "",
    });
    return state?.pokemon ? localizedName(state.pokemon) : "";
  });
  const sideConditions = ["attackerSide", "defenderSide"]
    .reduce((total, side) => total + Object.values(fieldState[side] ?? {}).filter(Boolean).length, 0);
  const fieldMeta = [
    fieldState.trickRoom ? t("matchups.speedTrickRoom") : "",
    sideConditions > 0 ? t("sheet.sideConditions", { count: sideConditions }) : "",
  ].filter(Boolean);
  fieldSheet.update({
    label: t("battle.fieldConditions"),
    title: ambientFieldLabels(fieldState).join(" · "),
    meta: fieldMeta.join(" · ") || t("sheet.noFieldEffects"),
  });
  fieldConditionsPreview.replaceChildren(...[
    ...ambientFieldLabels(fieldState),
    ...(fieldMeta.length > 0 ? fieldMeta : [t("sheet.noFieldEffects")]),
  ].map((text) => {
    const chip = document.createElement("span");
    chip.className = "battle-field-chip";
    chip.textContent = text;
    return chip;
  }));
  sheetBar.setNames([...names, ""]);
  syncTeamStripSides();
}

// ---------- My teams strip ----------

function teamTargetSide() {
  return elements.teamTargets.find((input) => input.checked)?.value === "defender" ? "defender" : "attacker";
}

function teamSideLabel(side) {
  return t(side === "defender" ? "myTeams.sideDefender" : "myTeams.sideAttacker");
}

function renderTeamStrip() {
  if (pokemon.length === 0) return;
  // The Combined damage card offers the selected team's members as partners.
  combinedCard.render();
  const savedTeams = myTeamStore.listTeams();
  const team = myTeamStore.selectedTeam();
  const side = teamTargetSide();
  elements.teamSelect.replaceChildren(...(savedTeams.length > 0
    ? savedTeams.map((entry) => optionElement(entry.id, entry.name))
    : [optionElement("", t("myTeams.emptyList"))]));
  elements.teamSelect.value = team?.id ?? "";
  elements.teamSelect.disabled = savedTeams.length === 0;
  elements.teamSave.textContent = t(team ? "myTeams.saveSide" : "myTeams.saveSideNew", { side: teamSideLabel(side) });

  // With no team the select, the save button and Manage teams say what to do.
  if (!team) {
    elements.teamMembers.replaceChildren();
    return;
  }
  if (team.members.length === 0) {
    const empty = document.createElement("p");
    empty.className = "battle-team-empty";
    empty.textContent = t("myTeams.emptyTeam");
    elements.teamMembers.replaceChildren(empty);
    return;
  }
  elements.teamMembers.replaceChildren(...parseTeamMembers(team, setPasteCatalogs()).map(({ parsed }, index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "battle-team-member";
    button.dataset.pokemonId = normalizeDamageId(parsed.pokemon?.id);
    button.dataset.memberIndex = String(index);
    button.disabled = !parsed.pokemon;
    const name = parsed.pokemon ? localizedName(parsed.pokemon) : t("myTeams.unknownPokemon");
    button.setAttribute("aria-label", t("myTeams.loadMember", { name, side: teamSideLabel(side) }));
    const sprite = teamMemberSprite(parsed.pokemon, { size: 40 });
    sprite.setAttribute("aria-hidden", "true");
    const label = document.createElement("span");
    label.className = "battle-team-member-name";
    label.textContent = name;
    const badge = document.createElement("span");
    badge.className = "battle-team-member-side";
    badge.setAttribute("aria-hidden", "true");
    const edited = document.createElement("span");
    edited.className = "team-panel-edited-mark";
    edited.hidden = true;
    const editedText = document.createElement("span");
    editedText.className = "visually-hidden";
    edited.append(editedText);
    button.append(sprite, label, badge, edited);
    button.addEventListener("click", () => loadTeamMember(myTeamStore.getTeam(team.id), index, teamTargetSide()));
    return button;
  }));
  syncTeamStripSides();
}

// Marks the members currently loaded on each side (by species), and those a side has edited
// since loading (the same "Edited" state as the shared team panel on the other pages).
function syncTeamStripSides() {
  const loaded = {
    attacker: normalizeDamageId(damageState.attacker?.pokemon?.id),
    defender: normalizeDamageId(damageState.defender?.pokemon?.id),
  };
  const setCatalogs = { ...setPasteCatalogs(), abilityLookup, itemLookup, moveLookup };
  const members = teamMemberSets(myTeamStore.selectedTeam(), setCatalogs);
  for (const button of elements.teamMembers.querySelectorAll(".battle-team-member")) {
    const sides = ["attacker", "defender"].filter((side) => loaded[side] && loaded[side] === button.dataset.pokemonId);
    const member = members[Number(button.dataset.memberIndex)];
    const edited = Boolean(member?.set) && sides.some((side) =>
      !sameBuild(activeSetFromState(damageState[side]), member.set, setCatalogs));
    const mark = button.querySelector(".team-panel-edited-mark");
    mark.hidden = !edited;
    mark.firstChild.textContent = t("teamPanel.edited");
    button.classList.toggle("on-attacker", sides.includes("attacker"));
    button.classList.toggle("on-defender", sides.includes("defender"));
    button.querySelector(".battle-team-member-side").textContent = sides
      .map((side) => t(side === "attacker" ? "sheet.attacker" : "sheet.defender"))
      .join(" · ");
  }
}

// Loads a saved member into a side, replacing what that side holds (by owner decision, without
// asking), the same way Battle's set import does.
function loadTeamMember(team, index, side) {
  const member = team ? parseTeamMembers(team, setPasteCatalogs())[index] : null;
  if (!member?.parsed.pokemon) {
    elements.teamStatus.textContent = t("myTeams.memberMissing");
    return;
  }
  applyParsedSet(side, member.parsed);
  setSetPasteStatus(member.parsed.warnings);
  // The member's side badge shows the load; no message repeats it.
  elements.teamStatus.textContent = "";
  syncTeamStripSides();
}

// Saves the chosen side's set into the selected team: over the member of the same species, else
// into a free place; with no saved team yet, it starts one.
function saveSideToTeam() {
  const side = teamTargetSide();
  const state = damageState[side];
  if (!state?.pokemon) return;
  const text = formatSetPaste(state, { moves: damageMovesForSide(side) });
  const name = localizedName(state.pokemon);
  const team = myTeamStore.selectedTeam();
  if (!team) {
    const created = myTeamStore.createTeam({ name: t("myTeams.defaultName", { number: 1 }), members: [text] });
    elements.teamStatus.textContent = t("myTeams.added", { name, team: created.name });
    renderTeamStrip();
    return;
  }
  const memberIds = parseTeamMembers(team, setPasteCatalogs()).map(({ parsed }) => parsed.pokemon?.id ?? "");
  const { outcome, index } = memberSlotFor(memberIds, state.pokemon.id);
  if (outcome === "full") {
    elements.teamStatus.textContent = t("myTeams.teamFull", { team: team.name });
    return;
  }
  myTeamStore.setMember(team.id, index, text);
  elements.teamStatus.textContent = t(outcome === "replaced" ? "myTeams.replaced" : "myTeams.added", { name, team: team.name });
  renderTeamStrip();
}

function normalizeDamageId(value) {
  return String(value ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

function loadStoredTeams() {
  return teamStore.read().teams;
}

function persistTeams() {
  teamStore.write({ version: 1, teams });
}

function restoreTeams(storedTeams) {
  const restored = createTeamsState();
  for (const side of ["attacker", "defender"]) {
    const source = storedTeams?.[side];
    if (!source) continue;
    const slots = Array.from({ length: TEAM_SIZE }, (_, index) => restoreSideState(source.slots?.[index]));
    const activeIndex = Number.isInteger(source.activeIndex) && source.activeIndex >= 0 && source.activeIndex < TEAM_SIZE
      ? source.activeIndex
      : 0;
    restored[side] = { slots, activeIndex };
  }
  return restored;
}

function restoreSideState(storedState) {
  if (!storedState?.pokemon?.id) return null;
  const entry = pokemon.find(({ id }) => normalizeDamageId(id) === normalizeDamageId(storedState.pokemon.id));
  if (!entry) return null;

  const defaults = championsDefaultsForPokemon(entry, { abilityLookup, moveLookup, items });
  const base = createSideState(entry, defaults);
  const { teraType: _ignoredTeraType, tailwind: _ignoredTailwind, ...stored } = storedState;
  const selectedMoveIds = Array.isArray(storedState.selectedMoveIds)
    ? Array.from({ length: 4 }, (_, index) => normalizeDamageId(storedState.selectedMoveIds[index]))
    : base.selectedMoveIds;
  return {
    ...base,
    ...stored,
    pokemon: entry,
    ability: storedState.ability ? resolveStoredEntry(storedState.ability, abilityLookup) : null,
    item: storedState.item ? resolveStoredEntry(storedState.item, itemLookup) : null,
    sp: { ...base.sp, ...(storedState.sp ?? {}) },
    stages: { ...base.stages, ...(storedState.stages ?? {}) },
    selectedMoveIds,
    selectedHitCounts: Array.from({ length: 4 }, (_, index) => storedState.selectedHitCounts?.[index] ?? null),
    targetMovedOverrides: Array.from({ length: 4 }, (_, index) => storedState.targetMovedOverrides?.[index] ?? null),
    critMoves: Array.from({ length: 4 }, (_, index) => Boolean(storedState.critMoves?.[index])),
    conditionOverrides: Array.from({ length: 4 }, (_, index) => storedState.conditionOverrides?.[index] ?? null),
    singleTargetMoves: Array.from({ length: 4 }, (_, index) => Boolean(storedState.singleTargetMoves?.[index])),
  };
}

function resolveStoredEntry(storedEntry, lookup) {
  return lookup.get(normalizeDamageId(storedEntry.id ?? storedEntry.name)) ?? storedEntry;
}
