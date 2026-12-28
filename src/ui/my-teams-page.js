import { attachShareLinkField, copyLinkToClipboard, hideShareLink, showShareLink } from "./share-link-field.js";
import {
  SAVED_TEAMS_STORAGE_KEY,
  TEAM_MEMBER_LIMIT,
  applyParsedMember,
  createMyTeamStore,
  formatTeamPaste,
  parseTeamMembers,
  readTeamPaste,
  splitTeamPaste,
} from "../data/my-teams.js";
import { formatSetPaste } from "../data/set-paste.js";
import { readTeamScreens } from "../data/team-screens.js";
import { TEAM_SHARE_KEY, readShareHash, shareUrl, teamFromShare, teamSharePayload, urlWithoutHash } from "../data/share-link.js";
import { championsDefaultsForPokemon } from "../data/usage-defaults.js";
import { formatSetWarning } from "../i18n-formatters.js";
import { getLocale, initI18n, localizedName, onLocaleChange, t, translateSubtree } from "../i18n.js";
import { confirmDialog } from "./app-dialog.js";
import { applyControl, createSideState } from "./battle-state.js";
import { catalogLoadedStatus, loadCatalogs, showStatus } from "./bootstrap.js";
import { openTeamInBattle } from "./battle-team-strip.js";
import { browserStorage } from "./components.js";
import { memberSetRow, teamMemberSprites } from "./my-teams-ui.js";
import { mountSetEditor } from "./set-editor.js";
import { mountSetSheet } from "./set-sheet.js";
import { createTextRenderer, imageFilePixels, loadNameFont } from "./team-screen-text.js";

const elements = {
  status: document.querySelector("#status"),
  newTeam: document.querySelector("#my-teams-new"),
  list: document.querySelector("#my-teams-list"),
  detail: document.querySelector("#my-teams-detail"),
  name: document.querySelector("#my-teams-name"),
  meta: document.querySelector("#my-teams-meta"),
  actions: document.querySelector("#my-teams-actions"),
  open: document.querySelector("#my-teams-open"),
  add: document.querySelector("#my-teams-add"),
  edit: document.querySelector("#my-teams-edit"),
  copy: document.querySelector("#my-teams-copy"),
  copyMine: document.querySelector("#my-teams-copy-mine"),
  share: document.querySelector("#my-teams-share"),
  remove: document.querySelector("#my-teams-delete"),
  teamStatus: document.querySelector("#my-teams-status"),
  shareUrl: document.querySelector("#my-teams-share-url"),
  members: document.querySelector("#my-teams-members"),
  dialog: document.querySelector("#my-teams-dialog"),
  form: document.querySelector("#my-teams-form"),
  dialogTitle: document.querySelector("#my-teams-dialog-title"),
  dialogClose: document.querySelector("#my-teams-dialog-close"),
  nameInput: document.querySelector("#my-teams-name-input"),
  paste: document.querySelector("#my-teams-paste"),
  parse: document.querySelector("#my-teams-parse"),
  cancel: document.querySelector("#my-teams-cancel"),
  save: document.querySelector("#my-teams-save"),
  screensButton: document.querySelector("#my-teams-screens-button"),
  screensInput: document.querySelector("#my-teams-screens-input"),
  screensStatus: document.querySelector("#my-teams-screens-status"),
  screensFiles: document.querySelector("#my-teams-screens-files"),
};

// One controller for both lists: my-teams.html (your own teams) and saved-teams.html (other
// players' teams, docs/DECISIONS.md "Saved teams"), which marks its workspace
// data-team-list="saved". Saved teams adds Copy to My teams. Open in Battle puts the team in
// Battle's Your team row (My teams) or Their team row (Saved teams).
const savedList = document.querySelector(".my-teams-tool")?.dataset.teamList === "saved";
const store = createMyTeamStore(browserStorage(), {
  ...(savedList ? { key: SAVED_TEAMS_STORAGE_KEY } : {}),
  defaultName: defaultTeamName,
});
const myTeamStore = savedList ? createMyTeamStore(browserStorage(), { defaultName: defaultTeamName }) : store;
// The empty-state hints name each list's own ways to add a team.
const emptyKeys = savedList
  ? { detail: "savedTeams.emptyDetail", team: "savedTeams.emptyTeam" }
  : { detail: "myTeams.emptyDetail", team: "myTeams.emptyTeam" };
let catalogs = null;
// The team the dialog edits, or null while it creates a new team.
let editingId = null;
// The member open in the set editor: its team, its place (the member count when adding) and
// the side state being edited. Only "Save to team" writes it back; closing discards it.
let member = null;
let saveMemberOnClose = false;

const setEditor = mountSetEditor(document.querySelector("#my-teams-set-editor"), {
  prefix: "my-teams-member",
  getCatalogs: () => catalogs,
  getSetup: () => member?.side,
  onPokemonSelect: (pokemon) => {
    member = { ...member, side: seededSide(pokemon) };
    setEditor.renderOptions();
  },
  onControl: (control) => {
    member = { ...member, side: applyControl(member.side, control) };
  },
});
const memberSheet = mountSetSheet({
  editor: document.querySelector("#my-teams-editor"),
  id: "my-teams-member-sheet",
  titleKey: "myTeams.editorTitle",
  doneKey: "myTeams.saveMember",
  media: "(min-width: 0px)",
  onClose: () => {
    if (saveMemberOnClose) saveMember();
    saveMemberOnClose = false;
    member = null;
  },
});
memberSheet.element.classList.add("editor-dialog");
// The sheet closes itself on Done first; this listener runs before its close event.
memberSheet.element.querySelector(".set-sheet-done").addEventListener("click", () => {
  saveMemberOnClose = true;
});

initI18n();
initialize();

onLocaleChange(() => {
  if (!catalogs) return;
  showStatus(elements.status, catalogLoadedStatus(catalogs), { quiet: true });
  render();
  if (elements.dialog.open) renderParse();
  if (member) setEditor.renderOptions();
});

elements.newTeam.addEventListener("click", () => openDialog(null));
elements.edit.addEventListener("click", () => openDialog(store.selectedTeam()));
elements.add.addEventListener("click", () => {
  const team = store.selectedTeam();
  if (team) openMemberEditor(team, team.members.length);
});
elements.copy.addEventListener("click", copySelectedTeam);
elements.copyMine?.addEventListener("click", copyToMyTeams);
elements.share.addEventListener("click", copyTeamLink);
attachShareLinkField(elements.shareUrl);
elements.remove.addEventListener("click", deleteSelectedTeam);
elements.open?.addEventListener("click", () => {
  const team = store.selectedTeam();
  if (!team) return;
  store.selectTeam(team.id);
  openTeamInBattle(browserStorage(), savedList ? "saved" : "mine", team.id);
});
elements.dialogClose.addEventListener("click", () => elements.dialog.close());
elements.cancel.addEventListener("click", () => elements.dialog.close());
elements.paste.addEventListener("input", renderParse);
elements.screensButton.addEventListener("click", () => elements.screensInput.click());
elements.screensInput.addEventListener("change", () => {
  const files = [...elements.screensInput.files];
  elements.screensInput.value = "";
  if (files.length) readScreens(files);
});
elements.form.addEventListener("submit", (event) => {
  event.preventDefault();
  saveDialog();
});

async function initialize() {
  const data = await loadCatalogs({
    onStatus: (text, phase) => {
      showStatus(elements.status, text, { quiet: phase === "loaded" });
    },
  });
  if (!data) return;
  catalogs = data;
  render();
  openSharedTeam();
  // A share link pasted into this tab's address bar only changes the hash.
  globalThis.addEventListener?.("hashchange", openSharedTeam);
}

// A `#team=` share link opens the New team dialog filled with the shared team, so nothing is
// saved until the user presses Save team (docs/DECISIONS.md "Share links").
async function openSharedTeam() {
  const shared = teamFromShare(await readShareHash(globalThis.location?.hash, TEAM_SHARE_KEY));
  if (!shared) return;
  const next = urlWithoutHash(globalThis.location.href);
  try {
    if (next !== null) globalThis.history?.replaceState(globalThis.history.state, "", next);
  } catch {
    // Some embedded or file:// contexts refuse history updates.
  }
  openDialog(null);
  elements.nameInput.value = shared.name;
  elements.paste.value = shared.paste;
  renderParse();
  elements.screensStatus.textContent = t("myTeams.sharedOpened");
}

async function copyTeamLink() {
  const team = store.selectedTeam();
  if (!team) return;
  const url = shareUrl(globalThis.location.href, TEAM_SHARE_KEY, teamSharePayload(team));
  const copied = copyLinkToClipboard(url);
  showShareLink(elements.shareUrl, await url);
  if (await copied) {
    elements.teamStatus.textContent = t("myTeams.shareCopied", { name: team.name });
  } else {
    // No clipboard (insecure context or refused): the link stays selected in the field below.
    elements.teamStatus.textContent = t("myTeams.shareCopyFailed");
    elements.shareUrl.focus();
  }
}

function defaultTeamName(number) {
  return t("myTeams.defaultName", { number });
}

function render() {
  // The team or its members changed, so a link copied before may no longer match.
  hideShareLink(elements.shareUrl);
  const teams = store.listTeams();
  const selected = store.selectedTeam();
  elements.list.replaceChildren(...(teams.length > 0
    ? teams.map((team) => teamListButton(team, team.id === selected?.id))
    : [emptyMessage(t("myTeams.emptyList"))]));
  renderDetail(selected);
}

function teamListButton(team, selected) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "my-teams-item";
  button.setAttribute("aria-pressed", String(selected));
  const top = document.createElement("span");
  top.className = "my-teams-item-top";
  const name = document.createElement("strong");
  name.textContent = team.name;
  const meta = document.createElement("small");
  meta.textContent = t("myTeams.memberCount", { count: team.members.length });
  top.append(name, meta);
  button.append(top, teamMemberSprites(parseTeamMembers(team, catalogs), { size: 30 }));
  button.addEventListener("click", () => {
    store.selectTeam(team.id);
    elements.teamStatus.textContent = "";
    render();
  });
  return button;
}

function renderDetail(team) {
  for (const control of [elements.edit, elements.copy, elements.share, elements.remove]) control.disabled = !team;
  elements.add.disabled = !team || team.members.length >= TEAM_MEMBER_LIMIT;
  if (elements.open) elements.open.hidden = !team || team.members.length === 0;
  if (elements.copyMine) elements.copyMine.disabled = !team || team.members.length === 0;
  if (!team) {
    elements.name.textContent = t("myTeams.noTeams");
    elements.meta.textContent = "";
    elements.actions.hidden = true;
    elements.members.replaceChildren(emptyMessage(t(emptyKeys.detail)));
    return;
  }
  elements.actions.hidden = false;
  elements.name.textContent = team.name;
  elements.meta.textContent = [
    t("myTeams.memberCount", { count: team.members.length }),
    formatEdited(team.updatedAt),
  ].filter(Boolean).join(" · ");
  const members = parseTeamMembers(team, catalogs);
  elements.members.replaceChildren(...(members.length > 0
    ? members.map((member, index) => memberRow(team, member, index))
    : [emptyMessage(t(emptyKeys.team))]));
  translateSubtree(elements.members);
}

function memberRow(team, member, index) {
  const row = memberSetRow(member, catalogs);
  const actions = document.createElement("div");
  actions.className = "my-teams-member-actions";
  const pokemonName = member.parsed.pokemon ? localizedName(member.parsed.pokemon) : t("myTeams.unknownPokemon");
  if (member.parsed.pokemon) {
    const edit = document.createElement("button");
    edit.type = "button";
    edit.className = "team-action";
    edit.textContent = t("myTeams.editMember");
    edit.setAttribute("aria-label", t("myTeams.editMemberLabel", { name: pokemonName }));
    edit.addEventListener("click", () => openMemberEditor(team, index));
    actions.append(edit);
  }
  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "team-action danger";
  remove.textContent = t("myTeams.removeMember");
  remove.setAttribute("aria-label", t("myTeams.removeMemberLabel", { name: pokemonName }));
  remove.addEventListener("click", () => {
    const before = team.members;
    if (!store.removeMember(team.id, index)) return;
    showUndo(t("myTeams.removed", { name: pokemonName }), t("myTeams.undoLabel", { name: pokemonName }), () => {
      if (!store.getTeam(team.id)) return;
      store.updateTeam(team.id, { members: before });
      elements.teamStatus.textContent = t("myTeams.restored", { name: pokemonName });
      render();
    });
    render();
    elements.teamStatus.querySelector(".my-teams-undo")?.focus();
  });
  actions.append(remove);
  row.append(actions);
  return row;
}

// A Pokémon's usage-based defaults, as Battle and Matchups seed a newly picked Pokémon.
function seededSide(pokemon) {
  return createSideState(pokemon, championsDefaultsForPokemon(pokemon, {
    abilityLookup: catalogs.abilityLookup,
    moveLookup: catalogs.moveLookup,
    items: catalogs.items,
  }));
}

// Opens the shared set editor on member `index` of `team`, or on a new member when `index` is
// the member count (seeded with the most used Pokémon not on the team yet).
function openMemberEditor(team, index) {
  if (!catalogs || !team) return;
  const parsed = parseTeamMembers(team, catalogs)[index]?.parsed;
  let side;
  if (parsed?.pokemon) {
    side = applyParsedMember(seededSide(parsed.pokemon), parsed);
  } else {
    if (index < team.members.length || index >= TEAM_MEMBER_LIMIT) return;
    const onTeam = new Set(parseTeamMembers(team, catalogs).map((entry) => entry.parsed.pokemon?.id));
    const pick = [...catalogs.pokemon]
      .sort((a, b) => (b.champions?.usagePercent ?? 0) - (a.champions?.usagePercent ?? 0))
      .find((entry) => !onTeam.has(entry.id));
    if (!pick) return;
    side = seededSide(pick);
  }
  member = { teamId: team.id, index, side };
  saveMemberOnClose = false;
  setEditor.renderOptions();
  memberSheet.open();
  if (index === team.members.length) {
    setEditor.elements.pokemonSearch.focus();
    setEditor.elements.pokemonSearch.select();
  }
}

function saveMember() {
  if (!member?.side?.pokemon) return;
  const text = formatSetPaste(member.side, { moves: catalogs.moves });
  const saved = store.setMember(member.teamId, member.index, text);
  if (saved) elements.teamStatus.textContent = t("myTeams.memberSaved", { name: localizedName(member.side.pokemon) });
  render();
}

function openDialog(team) {
  editingId = team?.id ?? null;
  elements.dialogTitle.textContent = t(team ? "myTeams.editTeam" : "myTeams.newTeam");
  elements.nameInput.value = team?.name ?? "";
  elements.nameInput.placeholder = t("myTeams.defaultName", { number: store.listTeams().length + 1 });
  elements.paste.value = team ? formatTeamPaste(team) : "";
  elements.screensStatus.textContent = "";
  elements.screensFiles.textContent = "";
  renderParse();
  elements.dialog.showModal();
  elements.nameInput.focus();
}

// Live summary of what the paste holds: the Pokémon it found, any blocks past the sixth, and
// the parser's warnings (unknown names, SP over 66 is only warned about on the calculator).
function renderParse() {
  if (!catalogs) return;
  const { members, parsed, recognized, extra, canSave } = readTeamPaste(elements.paste.value, catalogs);
  const lines = [];
  elements.save.disabled = !canSave;
  if (members.length === 0) {
    lines.push(["", t("myTeams.parseEmpty")]);
  } else if (recognized === 0) {
    lines.push(["warn", t("myTeams.parseNone")]);
  } else {
    const names = parsed.map((entry) => entry.pokemon ? localizedName(entry.pokemon) : "?");
    lines.push(["ok", t("myTeams.parseFound", { count: parsed.length, names: names.join(" · ") })]);
  }
  if (extra > 0) {
    lines.push(["warn", t("myTeams.parseTooMany", { count: extra })]);
  }
  for (const entry of parsed) {
    for (const warning of entry.warnings) lines.push(["warn", formatSetWarning(warning, getLocale())]);
  }
  elements.parse.replaceChildren(...lines.map(([tone, text]) => {
    const line = document.createElement("p");
    if (tone) line.className = tone === "ok" ? "my-teams-parse-ok" : "my-teams-parse-warn";
    line.textContent = text;
    return line;
  }));
}

// Reads the game's two team screens into the paste (src/data/team-screens.js). Uncertain
// fields are listed so they get checked before saving.
let textRenderer = null;
async function readScreens(files) {
  if (!catalogs) return;
  elements.screensFiles.textContent = t("myTeams.screensFiles", { names: files.map((file) => file.name).join(" · ") });
  elements.screensButton.disabled = true;
  elements.screensStatus.textContent = t("myTeams.screensReading");
  try {
    const [images] = await Promise.all([Promise.all(files.map(imageFilePixels)), loadNameFont()]);
    // Let the status paint before the synchronous matching runs.
    await new Promise((resolve) => setTimeout(resolve, 0));
    textRenderer ??= createTextRenderer();
    const result = readTeamScreens(images, catalogs, textRenderer);
    if (!result.screens.length) {
      elements.screensStatus.textContent = t("myTeams.screensNone");
      return;
    }
    if (!result.members.length) {
      elements.screensStatus.textContent = t(result.warnings.includes("noStats") ? "myTeams.screensNoStats" : "myTeams.screensNone");
      return;
    }
    elements.paste.value = result.paste;
    renderParse();
    const messages = [t("myTeams.screensRead", { count: result.members.length })];
    if (result.warnings.includes("noAbilities")) messages.push(t("myTeams.screensNoAbilities"));
    const unidentified = result.warnings.find((w) => w?.unidentified)?.unidentified;
    if (unidentified) messages.push(t("myTeams.screensUnidentified", { count: unidentified }));
    const checks = result.members
      .filter((entry) => entry.warnings.length)
      .map((entry) => t("myTeams.screensCheckEntry", { name: localizedName(entry.species), fields: entry.warnings.map(screenFieldLabel) }));
    if (checks.length) messages.push(t("myTeams.screensCheck", { list: checks.join(t("myTeams.screensCheckJoin")) }));
    elements.screensStatus.textContent = messages.join(t("myTeams.screensSentenceJoin"));
  } catch {
    elements.screensStatus.textContent = t("myTeams.screensFailed");
  } finally {
    elements.screensButton.disabled = false;
  }
}

function screenFieldLabel(field) {
  const move = /^move(\d)$/.exec(field);
  return move ? t("myTeams.screensField.move", { number: Number(move[1]) }) : t(`myTeams.screensField.${field}`);
}

function saveDialog() {
  if (elements.save.disabled) return;
  const { name: pastedName, members } = splitTeamPaste(elements.paste.value);
  const name = elements.nameInput.value.trim() || pastedName || elements.nameInput.placeholder;
  const kept = members.slice(0, TEAM_MEMBER_LIMIT);
  const team = editingId
    ? store.updateTeam(editingId, { name, members: kept })
    : store.createTeam({ name, members: kept });
  if (team) {
    store.selectTeam(team.id);
    elements.teamStatus.textContent = t("myTeams.saved", { name: team.name });
  }
  elements.dialog.close();
  render();
}

async function copySelectedTeam() {
  const team = store.selectedTeam();
  if (!team) return;
  try {
    await navigator.clipboard.writeText(formatTeamPaste(team));
    elements.teamStatus.textContent = t("myTeams.copied", { name: team.name });
  } catch {
    elements.teamStatus.textContent = t("myTeams.copyFailed");
    openDialog(team);
    elements.paste.select();
  }
}

// Saved teams only: a copy of the team in My teams, to play it yourself. The saved team stays.
function copyToMyTeams() {
  const team = store.selectedTeam();
  if (!team || team.members.length === 0) return;
  // A second press finds the copy already there and points to it instead of adding another.
  const existing = myTeamStore.listTeams()
    .find((entry) => entry.name === team.name && entry.members.join("\n\n") === team.members.join("\n\n"));
  if (existing) myTeamStore.selectTeam(existing.id);
  const copy = existing ?? myTeamStore.createTeam({ name: team.name, members: team.members });
  const link = document.createElement("a");
  link.href = "./my-teams.html";
  link.textContent = t(existing ? "savedTeams.alreadyInMine" : "savedTeams.copiedToMine", { name: copy.name });
  elements.teamStatus.replaceChildren(link);
}

async function deleteSelectedTeam() {
  const team = store.selectedTeam();
  if (!team) return;
  const confirmed = await confirmDialog(t("myTeams.deleteConfirm", { name: team.name }), {
    confirmLabel: t("dialog.delete"),
    danger: true,
  });
  if (!confirmed || !store.getTeam(team.id)) return;
  store.deleteTeam(team.id);
  elements.teamStatus.textContent = t("myTeams.deleted", { name: team.name });
  render();
}

// The status line with an Undo button; any later status text replaces it.
function showUndo(text, label, undo) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "team-action my-teams-undo";
  button.textContent = t("myTeams.undo");
  button.setAttribute("aria-label", label);
  button.addEventListener("click", undo, { once: true });
  elements.teamStatus.replaceChildren(document.createTextNode(text), button);
}

function emptyMessage(text) {
  const message = document.createElement("p");
  message.className = "teams-message";
  message.textContent = text;
  return message;
}

function formatEdited(value) {
  const timestamp = Date.parse(value ?? "");
  if (!Number.isFinite(timestamp)) return "";
  return t("myTeams.edited", { date: new Intl.DateTimeFormat(getLocale(), { dateStyle: "medium" }).format(timestamp) });
}
