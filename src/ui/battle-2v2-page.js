// 2v2 calculator (battle-2v2.html): both of your Pokémon against both of theirs for one turn.
// Four set cards (each picks one of its four moves and, for a single-target move, which foe),
// Battle's field strip, and the damage each target takes from the turn: hits in move order,
// summed by turnDamage with a Sitrus Berry between hits and the one-turn KO chance. The second
// view of Calc (1v1 and 2v2 in the header). Pure parts: src/ui/battle-2v2-state.js.
// See docs/DECISIONS.md "2v2 calculator".
import { activeSetFromState, applyActiveSet, createActiveSetStore } from "../data/active-set.js";
import { MY_TEAMS_STORAGE_KEY, SAVED_TEAMS_STORAGE_KEY, applyParsedMember, createMyTeamStore } from "../data/my-teams.js";
import { formatSetPaste } from "../data/set-paste.js";
import { normalizeId } from "../data/catalog.js";
import { hasShareHash, readShareHash, shareUrl, urlWithoutHash } from "../data/share-link.js";
import { rankedOpponents } from "../data/matchup-analysis.js";
import { commonTeammates } from "../data/pokemon.js";
import { championsDefaultsForPokemon } from "../data/usage-defaults.js";
import { turnDamage } from "../engine/combined-damage.js";
import { effectivePriority } from "../engine/battle-order.js";
import { calculateDamage } from "../engine/damage.js";
import { impliedField } from "../engine/modifiers.js";
import { initI18n, localizedName, localizedTerm, onLocaleChange, t, translateSubtree } from "../i18n.js";
import {
  SLOT_KEYS, TURN_SHARE_KEY, allySupport, allyMovesFirst, applyTurnMoves, bystanderAbilities, createTurnStore, entryStages, fieldForHit,
  hitsByTarget, moveTargeting, opposingSide, planHits, sideSlots, slotSide, turnStateFromPayload, turnStatePayload, withAllySupport,
  withEntryStages,
} from "./battle-2v2-state.js";
import { applyControl, buildCalcInput, createSideState, resetSideConditions } from "./battle-state.js";
import { mountBattleTeamStrip } from "./battle-team-strip.js";
import { loadCatalogs, showStatus } from "./bootstrap.js";
import { STAT_LABELS, browserStorage, moveTypeIcon, typeBadge } from "./components.js";
import { buildFacts, spStrip } from "./build-sheet.js";
import { ambientFieldLabels, mountAmbientFieldControls } from "./field-controls.js";
import { applyAmbientFieldControl, createAmbientFieldState } from "./field-state.js";
import { moveOptionsForSlot } from "./move-conditions.js";
import { damageBar, primaryType } from "./damage-bar.js";
import { createFadingStatus } from "./fading-status.js";
import { copyLinkToClipboard } from "./share-link-field.js";
import { mountSetEditor } from "./set-editor.js";
import { mountSetSheet } from "./set-sheet.js";

const FIELD_SIDE_KEYS = ["helpingHand", "tailwind", "lightScreen", "reflect", "auroraVeil", "friendGuard"];
const PHONE_QUERY = globalThis.matchMedia?.("(max-width: 720px)");

const $ = (selector) => document.querySelector(selector);
const elements = {
  status: $("#status"),
  ownTargets: $("#turn-own-targets"),
  foeTargets: $("#turn-foe-targets"),
  results: $(".turn-results"),
  tabs: [...document.querySelectorAll(".turn-switch [role=tab]")],
  ambient: $("#turn-ambient-field"),
  trickRoom: $("#turn-trick-room"),
  trickRoomToggle: $("#turn-trick-room-toggle"),
  fieldInputs: [...document.querySelectorAll('#turn-field-editor input[data-kind="field-side"]')],
  fieldChips: $("#turn-field-chips"),
  shareLink: $("#turn-share-link"),
  resetAll: $("#turn-reset-all"),
  shareStatus: $("#turn-share-status"),
};

const activeStore = createActiveSetStore(browserStorage());
const turnStore = createTurnStore(browserStorage());

let catalogs = null;
let slots = Object.fromEntries(SLOT_KEYS.map((key) => [key, null]));
let actions = Object.fromEntries(SLOT_KEYS.map((key) => [key, { moveIndex: null, target: null }]));
let field = { ...createAmbientFieldState(), trickRoom: false, attackerSide: neutralPanel(), defenderSide: neutralPanel() };
let shownTurn = "own";

function neutralPanel() {
  return Object.fromEntries(FIELD_SIDE_KEYS.map((key) => [key, false]));
}

// ---------- Set editors (one dialog per slot) ----------

const slotCards = Object.fromEntries(SLOT_KEYS.map((key) => {
  const card = $(`.turn-slot[data-slot="${key}"]`);
  return [key, {
    card,
    stripe: card.querySelector(".battle-set-stripe"),
    build: card.querySelector(".battle-set-build"),
    move: card.querySelector(".turn-slot-moves"),
    state: card.querySelector(".turn-slot-entry"),
    targets: card.querySelector(".turn-slot-targets"),
  }];
}));

const editors = Object.fromEntries(SLOT_KEYS.map((key) => [key, mountSetEditor($(`#turn-${key}-set-editor`), {
  prefix: `turn-${key}`,
  getCatalogs: () => catalogs,
  getSetup: () => slots[key],
  onPokemonSelect: (pokemon) => {
    slots = { ...slots, [key]: createSide(pokemon) };
    actions = { ...actions, [key]: { moveIndex: null, target: actions[key].target } };
    applyImpliedField(slots[key].ability);
    editors[key].renderOptions();
    update();
  },
  onControl: (control) => {
    slots = { ...slots, [key]: applyControl(slots[key], control) };
    if (control.kind === "ability") applyImpliedField(slots[key].ability);
    update();
  },
})]));

const sheets = Object.fromEntries(SLOT_KEYS.map((key) => {
  const sheet = mountSetSheet({
    editor: $(`#turn-${key}-editor`),
    id: `turn-${key}-sheet`,
    titleKey: "sheet.editSet",
    doneKey: "sheet.viewResults",
    summaryHost: $(`#turn-${key}-summary`),
    media: "(min-width: 0px)",
    editIcon: "pencil",
    artwork: true,
  });
  sheet.element.classList.add("editor-dialog");
  return [key, sheet];
}));

// Type badges sit under each name inside the shared summary card, as on Battle's 1v1 cards.
const slotTypes = Object.fromEntries(SLOT_KEYS.map((key) => {
  const types = document.createElement("span");
  types.className = "battle-set-types";
  $(`#turn-${key}-summary .set-summary-text`)?.append(types);
  return [key, types];
}));

const fieldSheet = mountSetSheet({
  editor: $("#turn-field-editor"),
  id: "turn-field-sheet",
  titleKey: "sheet.editField",
  doneKey: "sheet.viewResults",
  editKey: "sheet.editFieldShort",
  summaryHost: $("#turn-field-summary"),
  media: "(min-width: 0px)",
  editIcon: "pencil",
});
fieldSheet.element.classList.add("editor-dialog");
$("#turn-field-summary .set-summary-text")?.append(elements.fieldChips);

const ambientControls = mountAmbientFieldControls(elements.ambient, {
  namePrefix: "turn",
  onChange: (control) => {
    field = applyAmbientFieldControl(field, control);
    update();
  },
  toggleElements: [elements.trickRoomToggle],
});

for (const input of elements.fieldInputs) {
  input.addEventListener("change", () => {
    const { side, key } = input.dataset;
    field = { ...field, [side]: { ...field[side], [key]: input.checked } };
    update();
  });
}
elements.trickRoom.addEventListener("change", () => {
  field = { ...field, trickRoom: elements.trickRoom.checked };
  update();
});

for (const [key, { move, targets }] of Object.entries(slotCards)) {
  move.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-move-index]");
    if (!button) return;
    actions = { ...actions, [key]: { ...actions[key], moveIndex: Number(button.dataset.moveIndex) } };
    update();
  });
  targets.addEventListener("change", (event) => {
    if (event.target.name !== `turn-${key}-target`) return;
    actions = { ...actions, [key]: { ...actions[key], target: event.target.value } };
    update();
  });
}

elements.shareLink.addEventListener("click", copyShareLink);
elements.resetAll.addEventListener("click", resetAll);
const fadingStatus = createFadingStatus(elements.shareStatus);

// ---------- My teams strip ----------

const myTeamStore = createMyTeamStore(browserStorage(), { defaultName: (number) => t("myTeams.defaultName", { number }) });
const savedTeamStore = createMyTeamStore(browserStorage(), {
  key: SAVED_TEAMS_STORAGE_KEY,
  defaultName: (number) => t("myTeams.defaultName", { number }),
});
// When a tap loads a new Pokémon into a side, it replaces the slot loaded longest ago (left first).
let loadOrder = { own: ["ownLeft", "ownRight"], foe: ["foeLeft", "foeRight"] };
const teamStrip = mountBattleTeamStrip($(".battle-team-strip"), {
  lists: { mine: myTeamStore, saved: savedTeamStore },
  startLists: { own: "mine", foe: "saved" },
  storage: browserStorage(),
  sides: ["own", "foe"],
  getCatalogs: () => catalogs,
  sideSets: (side) => sideSlots(side).filter((key) => slots[key]?.pokemon).map((key) => activeSetFromState(slots[key])),
  onLoad: loadTeamMember,
  sideSaves: (side) => sideSlots(side).filter((key) => slots[key]?.pokemon).map((key) => ({
    pokemonId: slots[key].pokemon.id,
    name: localizedName(slots[key].pokemon),
    text: formatSetPaste(slots[key], { moves: catalogs.moves }),
  })),
});
globalThis.addEventListener?.("pageshow", (event) => {
  if (event.persisted) teamStrip.render();
});
globalThis.addEventListener?.("storage", (event) => {
  if (event.key === MY_TEAMS_STORAGE_KEY || event.key === SAVED_TEAMS_STORAGE_KEY) teamStrip.render();
});

// A member already on that side is updated in place; otherwise it takes the slot loaded
// longest ago. Like Battle, the load replaces that slot without asking.
function loadTeamMember(parsed, side) {
  const keys = sideSlots(side);
  const id = normalizeId(parsed.pokemon.id);
  const key = keys.find((slot) => normalizeId(slots[slot]?.pokemon?.id) === id) ?? loadOrder[side][0];
  slots = { ...slots, [key]: applyParsedMember(createSide(parsed.pokemon), parsed) };
  actions = { ...actions, [key]: { moveIndex: null, target: actions[key].target } };
  loadOrder = { ...loadOrder, [side]: [...loadOrder[side].filter((slot) => slot !== key), key] };
  applyImpliedField(slots[key].ability);
  editors[key].renderOptions();
  update();
}

// "Reset all", as on Battle: the field back to defaults and every slot's battle conditions
// (stages, status, HP, Battle state) cleared; Pokémon, sets, moves and targets stay. Abilities
// that set weather or terrain apply again.
function resetAll() {
  field = { ...createAmbientFieldState(), trickRoom: false, attackerSide: neutralPanel(), defenderSide: neutralPanel() };
  slots = Object.fromEntries(SLOT_KEYS.map((key) => [key, slots[key] ? resetSideConditions(slots[key]) : null]));
  for (const key of SLOT_KEYS) if (slots[key]) applyImpliedField(slots[key].ability);
  syncFieldInputs();
  for (const editor of Object.values(editors)) editor.renderOptions();
  update();
  fadingStatus.show(t("battle.resetAllDone"));
}

for (const tab of elements.tabs) {
  tab.addEventListener("click", () => {
    shownTurn = tab.dataset.turn;
    renderTabs();
  });
}

initI18n();
onLocaleChange(() => {
  if (!catalogs) return;
  for (const editor of Object.values(editors)) editor.renderOptions();
  teamStrip.render();
  render();
});
initialize();

// ---------- State ----------

async function initialize() {
  catalogs = await loadCatalogs({ onStatus: (message, phase) => showStatus(elements.status, message, { quiet: phase === "loaded" }) });
  if (!catalogs) return;
  // A share link wins over the saved turn, and is then dropped from the address bar.
  const shared = turnStateFromPayload(await readShareHash(globalThis.location?.hash, TURN_SHARE_KEY));
  const stored = shared ?? turnStore.read();
  if (stored) {
    slots = Object.fromEntries(SLOT_KEYS.map((key) => [key, restoreSlot(stored.slots[key])]));
    actions = stored.actions;
    // Helping Hand and Friend Guard come from the Pokémon here (allySupport), not the panels.
    const panel = (side) => ({ ...side, helpingHand: false, friendGuard: false });
    field = { ...stored.field, attackerSide: panel(stored.field.attackerSide), defenderSide: panel(stored.field.defenderSide) };
  }
  if (shared) {
    removeShareHash();
    if (SLOT_KEYS.some((key) => stored.slots[key] && !slots[key])) elements.shareStatus.textContent = t("turn.shareMissing");
  }
  globalThis.addEventListener?.("hashchange", () => {
    if (hasShareHash(globalThis.location?.hash, TURN_SHARE_KEY)) globalThis.location.reload();
  });
  fillEmptySlots();
  syncFieldInputs();
  teamStrip.render();
  for (const editor of Object.values(editors)) editor.renderOptions();
  update();
}

function removeShareHash() {
  const next = urlWithoutHash(globalThis.location?.href ?? "");
  if (next === null) return;
  try {
    globalThis.history?.replaceState(globalThis.history.state, "", next);
  } catch {
    // Sandboxed frames can refuse replaceState; the hash is harmless there.
  }
}

// Copies a link that restores all four sets, their moves and targets, and the field.
async function copyShareLink() {
  fadingStatus.cancel();
  const pending = shareUrl(globalThis.location.href, TURN_SHARE_KEY, turnStatePayload({ slots, actions, field }));
  const copied = copyLinkToClipboard(pending);
  const url = await pending;
  if (await copied) {
    elements.shareStatus.textContent = t("turn.shareCopied");
  } else {
    // No clipboard (insecure context or refused): put the link in the address bar instead.
    try {
      globalThis.history?.replaceState(globalThis.history.state, "", url);
      elements.shareStatus.textContent = t("battle.shareCopyFailed");
    } catch {
      elements.shareStatus.textContent = url;
    }
  }
}

function createSide(pokemon) {
  return createSideState(pokemon, championsDefaultsForPokemon(pokemon, {
    abilityLookup: catalogs.abilityLookup,
    moveLookup: catalogs.moveLookup,
    items: catalogs.items,
  }));
}

function findPokemon(id) {
  const key = normalizeId(id);
  return catalogs.pokemon.find((entry) => normalizeId(entry.id) === key) ?? null;
}

// A saved slot (share-link shape) resolved against the catalogs, like Battle's restoreSideState.
function restoreSlot(stored) {
  const pokemon = stored?.pokemon?.id ? findPokemon(stored.pokemon.id) : null;
  if (!pokemon) return null;
  const base = createSide(pokemon);
  const resolve = (entry, lookup) => (entry ? lookup.get(normalizeId(entry.id)) ?? null : null);
  return {
    ...base,
    ...stored,
    pokemon,
    ability: stored.ability ? resolve(stored.ability, catalogs.abilityLookup) : base.ability,
    item: stored.item ? resolve(stored.item, catalogs.itemLookup) : null,
    sp: { ...base.sp, ...(stored.sp ?? {}) },
    stages: { ...base.stages, ...(stored.stages ?? {}) },
    selectedMoveIds: Array.from({ length: 4 }, (_, index) => normalizeId(stored.selectedMoveIds?.[index] ?? base.selectedMoveIds[index] ?? "")),
  };
}

// Empty slots start from the shared active set (your left), its most common Limitless teammate
// (your right) and the two most used Pokémon not already on the field (their side).
function fillEmptySlots() {
  const empty = SLOT_KEYS.filter((key) => !slots[key]);
  const used = () => new Set(SLOT_KEYS.map((key) => slots[key] && normalizeId(slots[key].pokemon.id)).filter(Boolean));
  if (!slots.ownLeft) {
    const active = activeStore.readSet();
    const pokemon = active && findPokemon(active.pokemonId);
    if (pokemon) {
      slots.ownLeft = applyActiveSet(createSide(pokemon), active, catalogs);
    }
  }
  const ranked = rankedOpponents(catalogs.pokemon, 12).map(({ pokemon }) => pokemon);
  if (!slots.ownLeft && ranked[0]) slots.ownLeft = createSide(ranked[0]);
  if (!slots.ownRight && slots.ownLeft) {
    const taken = used();
    const mate = commonTeammates(slots.ownLeft.pokemon, catalogs.pokemon, { limit: 6 })
      .find(({ pokemon }) => !taken.has(normalizeId(pokemon.id)));
    if (mate) slots.ownRight = createSide(mate.pokemon);
  }
  for (const key of ["ownRight", "foeLeft", "foeRight"]) {
    if (slots[key]) continue;
    const taken = used();
    const pick = ranked.find((pokemon) => !taken.has(normalizeId(pokemon.id)));
    if (pick) slots[key] = createSide(pick);
  }
  for (const key of empty) if (slots[key]) applyImpliedField(slots[key].ability);
}

// Weather and terrain setters (Drought, Electric Surge, …) set the field when picked, as on
// Battle; the field controls can still change it afterwards.
function applyImpliedField(ability) {
  const implied = impliedField(ability);
  if (implied.weather !== undefined) field = { ...field, weather: implied.weather };
  if (implied.terrain !== undefined) field = { ...field, terrain: implied.terrain };
  if (implied.weather !== undefined || implied.terrain !== undefined) ambientControls.sync(field);
}

function chosenMoves() {
  return Object.fromEntries(SLOT_KEYS.map((key) => [key, moveAt(slots[key], actions[key]?.moveIndex)]));
}

// Each slot with the stage changes its and the foes' entry abilities cause (Intimidate,
// Intrepid Sword, …), on stats still at 0 in its editor.
function battleSlots() {
  const changes = entryStages(slots);
  return Object.fromEntries(SLOT_KEYS.map((key) => [key, withEntryStages(slots[key], changes[key])]));
}

function moveAt(state, index) {
  const id = state?.selectedMoveIds?.[index];
  return id ? catalogs.moveLookup.get(normalizeId(id)) ?? null : null;
}

function firstFoe(key) {
  return sideSlots(opposingSide(slotSide(key))).find((slot) => slots[slot]?.pokemon) ?? null;
}

function calculateHit(attackerKey, targetKey, spread, index = actions[attackerKey].moveIndex) {
  const attacker = slots[attackerKey];
  const move = moveAt(attacker, index);
  if (!move) return null;
  const staged = battleSlots();
  const support = supportFor(attackerKey, targetKey);
  const hitField = withAllySupport(
    fieldForHit(field, slotSide(attackerKey), slotSide(targetKey)),
    support,
    bystanderAbilities(slots, attackerKey, targetKey),
  );
  const input = buildCalcInput({ attacker: staged[attackerKey], defender: staged[targetKey] }, hitField);
  // buildCalcInput keeps only the panels' Helping Hand and screens; the ally abilities and the
  // bystanders come from the Pokémon on the field.
  input.field = {
    ...input.field,
    bystanderAbilities: hitField.bystanderAbilities,
    attackerSide: {
      ...input.field.attackerSide,
      powerSpot: support.powerSpot,
      battery: support.battery,
      steelySpirit: support.steelySpirit,
      flowerGift: support.flowerGift,
    },
    defenderSide: { ...input.field.defenderSide, flowerGift: support.targetFlowerGift },
  };
  input.attackerState = { ...input.attackerState, allyPlusMinus: support.allyPlusMinus };
  const moveOptions = { ...moveOptionsForSlot(attacker, index, move), singleTarget: !spread };
  return calculateDamage({
    attacker: input.attacker,
    defender: input.defender,
    move,
    attackerState: input.attackerState,
    defenderState: input.defenderState,
    field: input.field,
    critical: Boolean(attacker.critMoves?.[index]),
    moveOptions,
  });
}

function supportFor(attackerKey, targetKey) {
  return allySupport({ slots, moves: chosenMoves(), attacker: attackerKey, target: targetKey });
}

// Keeps each slot's chosen move and target valid: a missing move starts on the damaging move
// that does the most to the chosen (or first) foe.
function normalizeActions() {
  const next = { ...actions };
  for (const key of SLOT_KEYS) {
    const state = slots[key];
    if (!state?.pokemon) continue;
    let { moveIndex, target } = next[key] ?? {};
    const foes = sideSlots(opposingSide(slotSide(key))).filter((slot) => slots[slot]?.pokemon);
    if (!foes.includes(target)) target = foes[0] ?? null;
    if (!Number.isInteger(moveIndex) || !moveAt(state, moveIndex)) moveIndex = strongestMove(key, target);
    next[key] = { moveIndex, target };
  }
  actions = next;
}

function strongestMove(key, target) {
  let best = null;
  for (let index = 0; index < 4; index += 1) {
    const move = moveAt(slots[key], index);
    if (!move) continue;
    if (moveTargeting(move) === "none") {
      if (!best) best = { index, max: -1 };
      continue;
    }
    const result = target ? calculateHit(key, target, moveTargeting(move) !== "single", index) : null;
    const max = result?.supported ? result.maxDamage : 0;
    if (!best || max > best.max) best = { index, max };
  }
  return best?.index ?? 0;
}

function update() {
  normalizeActions();
  // Saved only after a render succeeds, so a turn that can't render isn't kept for the next load.
  render();
  turnStore.write({ slots, actions, field });
}

// ---------- Rendering ----------

function render() {
  for (const key of SLOT_KEYS) renderSlot(key);
  teamStrip.sync();
  renderField();
  renderTurn("own", elements.ownTargets);
  renderTurn("foe", elements.foeTargets);
  renderTabs();
}

function renderSlot(key) {
  const state = slots[key];
  const { card, stripe, move, targets } = slotCards[key];
  sheets[key].update({
    pokemon: state?.pokemon ?? null,
    title: state?.pokemon ? localizedName(state.pokemon) : t("turn.emptySlot"),
    meta: "",
  });
  slotTypes[key].replaceChildren(...(state?.pokemon?.types ?? []).map(typeBadge));
  stripe.className = `battle-set-stripe type-${primaryType(state)}`;
  card.dataset.type = primaryType(state);
  // The four moves as buttons; tapping one picks it for this turn.
  const picks = [];
  for (let index = 0; index < 4; index += 1) {
    const entry = moveAt(state, index);
    if (!entry) continue;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "move-chip turn-move-pick";
    button.dataset.moveIndex = String(index);
    button.setAttribute("aria-pressed", String(actions[key]?.moveIndex === index));
    button.append(moveTypeIcon(entry, { className: "move-chip-type" }), localizedName(entry));
    picks.push(button);
  }
  move.replaceChildren(...picks);
  move.setAttribute("aria-label", t("turn.moveFor", { name: state?.pokemon ? localizedName(state.pokemon) : "" }));
  slotCards[key].build.replaceChildren(...(state?.pokemon ? [buildFacts(state), spStrip(state)] : []));

  const targeting = moveTargeting(moveAt(state, actions[key]?.moveIndex));
  const foes = sideSlots(opposingSide(slotSide(key))).filter((slot) => slots[slot]?.pokemon);
  if (targeting === "single") {
    const group = document.createElement("div");
    group.className = "turn-target-chips";
    group.setAttribute("role", "radiogroup");
    group.setAttribute("aria-label", t("turn.targetFor", { name: localizedName(state.pokemon) }));
    for (const foe of foes) {
      const label = document.createElement("label");
      label.className = "turn-target-chip";
      const input = document.createElement("input");
      input.type = "radio";
      input.name = `turn-${key}-target`;
      input.value = foe;
      input.checked = actions[key].target === foe;
      const text = document.createElement("span");
      text.textContent = `→ ${localizedName(slots[foe].pokemon)}`;
      label.append(input, text);
      group.append(label);
    }
    targets.replaceChildren(group);
  } else {
    const note = document.createElement("span");
    note.className = targeting === "none" ? "turn-target-note" : "turn-target-chip is-fixed";
    note.textContent = t(targeting === "foes" ? "turn.targetFoes" : targeting === "all" ? "turn.targetAll" : "turn.targetNone");
    targets.replaceChildren(note);
  }
  renderState(key);
}

// Entry-ability stage changes this slot starts the turn with (Intimidate from a foe, its own
// Intrepid Sword, …). They are applied automatically, not set in the popup, so a small muted
// line under the moves says so when there are some.
function renderState(key) {
  const { state: holder } = slotCards[key];
  const state = slots[key];
  if (!state?.pokemon) {
    holder.textContent = "";
    return;
  }
  const before = state.stages ?? {};
  const after = battleSlots()[key]?.stages ?? {};
  const changed = Object.keys(STAT_LABELS).filter((stat) => (after[stat] ?? 0) !== (before[stat] ?? 0));
  const stages = changed
    .map((stat) => `${localizedTerm("stat", STAT_LABELS[stat])} ${after[stat] > 0 ? "+" : "−"}${Math.abs(after[stat])}`)
    .join(" · ");
  holder.textContent = stages ? t("turn.entryStages", { stages }) : "";
}

function renderField() {
  const sideConditions = ["attackerSide", "defenderSide"]
    .reduce((total, side) => total + Object.values(field[side] ?? {}).filter(Boolean).length, 0);
  const meta = [
    field.trickRoom ? t("matchups.speedTrickRoom") : "",
    sideConditions > 0 ? t("sheet.sideConditions", { count: sideConditions }) : "",
  ].filter(Boolean);
  fieldSheet.update({
    label: t("battle.fieldConditions"),
    title: ambientFieldLabels(field).join(" · "),
    meta: meta.join(" · ") || t("sheet.noFieldEffects"),
  });
  elements.fieldChips.replaceChildren(...[...ambientFieldLabels(field), ...meta]
    .map((text) => {
      const chip = document.createElement("span");
      chip.className = "battle-field-chip";
      chip.textContent = text;
      return chip;
    }));
}

function syncFieldInputs() {
  ambientControls.sync(field);
  elements.trickRoom.checked = Boolean(field.trickRoom);
  for (const input of elements.fieldInputs) input.checked = Boolean(field[input.dataset.side]?.[input.dataset.key]);
}

function renderTabs() {
  elements.results.dataset.turn = shownTurn;
  for (const tab of elements.tabs) {
    const selected = tab.dataset.turn === shownTurn;
    tab.setAttribute("aria-selected", String(selected));
    tab.tabIndex = selected ? 0 : -1;
  }
}

function formatPercent(min, max) {
  return `${min}–${max}%`;
}

function formatChance(chance) {
  return (Math.round(chance * 1000) / 10).toFixed(1).replace(/\.0$/, "");
}

function moveFirst(side) {
  return (a, b) => allyMovesFirst({
    a: slots[a],
    b: slots[b],
    slotA: a,
    slotB: b,
    moveA: moveAt(slots[a], actions[a].moveIndex),
    moveB: moveAt(slots[b], actions[b].moveIndex),
    field,
    tailwind: Boolean((side === "own" ? field.attackerSide : field.defenderSide)?.tailwind),
  });
}

function renderTurn(side, container) {
  const hits = planHits(side, slots, Object.fromEntries(SLOT_KEYS.map((key) => [key, {
    move: moveAt(slots[key], actions[key]?.moveIndex),
    target: actions[key]?.target,
  }])));
  // Follow Me, Rage Powder, Lightning Rod and Storm Drain move hits; Protect, Wide Guard and
  // Quick Guard block them (the blocked hits stay listed).
  const moved = applyTurnMoves(hits, {
    slots,
    moves: chosenMoves(),
    priorityOf: (key) => effectivePriority(moveAt(slots[key], actions[key]?.moveIndex), slots[key], field),
  });
  const groups = hitsByTarget(moved, moveFirst(side));
  const targets = [
    ...sideSlots(opposingSide(side)).filter((key) => slots[key]?.pokemon),
    ...sideSlots(side).filter((key) => groups.has(key)),
  ];
  container.replaceChildren(...targets.map((target) => targetCard(target, groups.get(target) ?? [], slotSide(target) === side)));
  translateSubtree(container);
}

function targetCard(targetKey, hits, isAlly) {
  const target = slots[targetKey];
  const card = document.createElement("article");
  card.className = "turn-target";
  const header = document.createElement("div");
  header.className = "turn-target-head";
  const name = document.createElement("h3");
  name.textContent = `→ ${localizedName(target.pokemon)}${isAlly ? ` ${t("turn.allySuffix")}` : ""}`;
  header.append(name);
  card.append(header);
  if (hits.length === 0) {
    card.classList.add("is-empty");
    const empty = document.createElement("span");
    empty.className = "turn-target-empty";
    empty.textContent = t("turn.notTargeted");
    header.append(empty);
    return card;
  }

  const blocked = hits.filter((hit) => hit.blockedBy);
  const results = hits.filter((hit) => !hit.blockedBy)
    .map((hit) => ({ ...hit, result: calculateHit(hit.attacker, hit.target, hit.spread) }));
  if (results.length === 0) {
    card.classList.add("is-empty");
    const note = document.createElement("span");
    note.className = "turn-target-empty";
    note.textContent = t("turn.allBlocked");
    header.append(note);
    card.append(blockedList(blocked));
    return card;
  }
  const total = turnDamage(results.map(({ result }) => result));
  if (!total) {
    const note = document.createElement("span");
    note.className = "turn-target-empty";
    note.textContent = t("turn.unsupported");
    header.append(note);
    return card;
  }
  const healed = total.healChance > 0;
  const amount = document.createElement("strong");
  amount.className = "turn-target-total";
  amount.textContent = healed ? formatPercent(total.netMinPercent, total.netMaxPercent) : formatPercent(total.minPercent, total.maxPercent);
  header.append(amount);
  if (healed) {
    const after = document.createElement("small");
    after.className = "turn-target-after";
    after.textContent = t("turn.afterSitrus");
    header.append(after);
  }
  const ko = document.createElement("span");
  ko.className = `turn-ko ${total.koChance === 1 ? "is-sure" : total.koChance > 0 ? "is-chance" : "is-none"}`;
  ko.textContent = total.koChance === 1 ? t("turn.koSure") : total.koChance > 0 ? t("turn.koChance", { chance: formatChance(total.koChance) }) : t("turn.koNone");
  header.append(ko);

  card.append(turnBar(results, total, target), hitList(results, total, { ...target, slot: targetKey }));
  if (blocked.length > 0) card.append(blockedList(blocked));
  return card;
}

function blockedList(hits) {
  const list = document.createElement("ul");
  list.className = "turn-hits turn-hits-blocked";
  for (const { attacker, blockedBy, target } of hits) {
    const state = slots[attacker];
    const row = document.createElement("li");
    row.className = "turn-hit-note";
    row.textContent = t("turn.blocked", {
      name: localizedName(state.pokemon),
      move: localizedName(moveAt(state, actions[attacker].moveIndex)),
      by: localizedName(catalogs.moveLookup.get(blockedBy)) || blockedBy,
      user: localizedName(slots[guardUser(target, blockedBy)]?.pokemon) || "",
    });
    list.append(row);
  }
  return list;
}

// The Pokémon whose move blocked a hit: the target for Protect, otherwise whichever of the
// target's side picked Wide Guard or Quick Guard.
function guardUser(targetKey, moveId) {
  const moves = chosenMoves();
  return sideSlots(slotSide(targetKey)).find((key) => normalizeId(moves[key]?.id) === moveId) ?? targetKey;
}

// Each hit's minimum as a segment in its attacker's card color, the spread to the maximum
// hatched, and the Sitrus heal as a green hatch over the damage it gives back.
function turnBar(results, total, target) {
  return damageBar({
    segments: results.map(({ attacker }, index) => ({ percent: total.hits[index].minPercent, type: primaryType(slots[attacker]) })),
    maxPercent: total.maxPercent,
    healPercent: total.healChance > 0 ? total.healPercent : 0,
    half: results.some(({ result }) => result?.pinchHeal > 0) || total.healChance > 0,
    label: t("turn.barLabel", { name: localizedName(target.pokemon), min: total.minPercent, max: total.maxPercent }),
    text: t("battle.damageHp", { min: total.minDamage, max: total.maxDamage }),
  });
}

function allyOfTarget(targetKey) {
  const ally = sideSlots(slotSide(targetKey)).find((key) => key !== targetKey);
  return slots[ally]?.pokemon ? ally : null;
}

function hitList(results, total, target) {
  const list = document.createElement("ol");
  list.className = "turn-hits";
  results.forEach(({ attacker, spread, redirected }, index) => {
    const state = slots[attacker];
    const move = moveAt(state, actions[attacker].moveIndex);
    const row = document.createElement("li");
    const swatch = document.createElement("span");
    swatch.className = `turn-hit-swatch type-${primaryType(state)}`;
    swatch.setAttribute("aria-hidden", "true");
    const order = document.createElement("span");
    order.className = "turn-hit-order";
    order.textContent = results.length > 1 ? t(index === 0 ? "turn.first" : "turn.second") : "";
    const label = document.createElement("span");
    label.className = "turn-hit-label";
    const helped = supportFor(attacker, target.slot).helpingHand;
    label.textContent = [
      t(spread ? "turn.hitSpread" : "turn.hit", { name: localizedName(state.pokemon), move: localizedName(move) }),
      helped ? t("turn.helped", { move: localizedName(catalogs.moveLookup.get("helpinghand")) || "Helping Hand" }) : "",
      redirected ? t("turn.redirected") : "",
    ].filter(Boolean).join(" ");
    const value = document.createElement("span");
    value.className = "turn-hit-value";
    value.textContent = formatPercent(total.hits[index].minPercent, total.hits[index].maxPercent);
    row.append(swatch, order, label, value);
    list.append(row);
  });
  const guard = allyOfTarget(target.slot);
  if (guard && supportFor(results[0].attacker, target.slot).friendGuard) {
    const note = document.createElement("li");
    note.className = "turn-hit-note";
    note.textContent = t("turn.friendGuard", {
      ability: localizedName(slots[guard].ability),
      name: localizedName(slots[guard].pokemon),
    });
    list.append(note);
  }
  if (total.healChance > 0) {
    const row = document.createElement("li");
    row.className = "turn-hit-heal";
    const swatch = document.createElement("span");
    swatch.className = "turn-hit-swatch";
    swatch.setAttribute("aria-hidden", "true");
    const label = document.createElement("span");
    label.className = "turn-hit-label";
    label.textContent = total.healChance < 1
      ? t("turn.sitrusSometimes", { item: localizedName(target.item), chance: formatChance(total.healChance) })
      : localizedName(target.item);
    const value = document.createElement("span");
    value.className = "turn-hit-value";
    value.textContent = `+${total.healPercent}%`;
    row.append(swatch, document.createElement("span"), label, value);
    list.append(row);
  }
  return list;
}

PHONE_QUERY?.addEventListener?.("change", renderTabs);
