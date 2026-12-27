// The team strip above Battle's set cards, on both views (1v1 and 2v2): one row per side, each
// with its own team list, a Save button for that side and one button per member. A tap in a row
// loads into that row's side, so there is no side switch (docs/DECISIONS.md "Saved teams"): your
// side's row reads My teams and their side's row reads Saved teams. The member a side holds is
// marked, with an amber dot when that side's copy is edited. The page owns its sides: it tells
// the strip what each side holds (`sideSets`), loads a member (`onLoad`) and lists what a side
// saves (`sideSaves`).
import { memberSlotFor, parseTeamMembers } from "../data/my-teams.js";
import { sameBuild, teamMemberSets } from "../data/team-sets.js";
import { localizedName, t } from "../i18n.js";
import { optionElement } from "./components.js";
import { teamMemberSprite } from "./my-teams-ui.js";

const SIDE_LABEL_KEYS = ["myTeams.sideOwn", "myTeams.sideFoe"];

function normalizeId(value) {
  return String(value ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

// root: the strip's <section>, holding one `.battle-team-row[data-side]` per side and a shared
// `.battle-team-status`. sides: your side first ("attacker", "defender" on 1v1; "own", "foe" on
// 2v2). stores: the team store each side's row reads, by side. getCatalogs(): { pokemon,
// abilities, items, moves, abilityLookup, itemLookup, moveLookup }. sideSets(side): the active
// sets ({ pokemonId, … }) that side holds. onLoad(parsed, side): load a member's parsed paste.
// sideSaves(side): [{ pokemonId, name, text }].
export function mountBattleTeamStrip(root, { stores, sides, getCatalogs, sideSets, onLoad, sideSaves }) {
  const status = root.querySelector(".battle-team-status");
  const rows = sides.map((side, index) => mountRow(root.querySelector(`.battle-team-row[data-side="${side}"]`), {
    side,
    store: stores[side],
    sideLabel: () => t(SIDE_LABEL_KEYS[index]),
    getCatalogs,
    sideSets,
    onLoad,
    sideSaves,
    say: (text) => { status.textContent = text; },
  }));

  function render() {
    if (!getCatalogs()) return;
    for (const row of rows) row.render();
    // With no team in either list the strip is only the Save and Manage buttons: no card frame,
    // so an empty box does not push the set cards down.
    root.classList.toggle("is-empty", rows.every((row) => row.isEmpty()));
  }

  function sync() {
    for (const row of rows) row.sync();
  }

  return { render, sync };
}

function mountRow(row, { side, store, sideLabel, getCatalogs, sideSets, onLoad, sideSaves, say }) {
  const select = row.querySelector("select");
  const members = row.querySelector(".battle-team-members");
  const save = row.querySelector(".team-action");
  const pasteCatalogs = () => {
    const { pokemon, abilities, items, moves } = getCatalogs();
    return { pokemon, abilities, items, moves };
  };

  select.addEventListener("input", () => {
    store.selectTeam(select.value);
    say("");
    render();
  });
  save.addEventListener("click", saveSide);

  const isEmpty = () => store.listTeams().length === 0;

  function render() {
    if (!getCatalogs()) return;
    const savedTeams = store.listTeams();
    const team = store.selectedTeam();
    select.replaceChildren(...(savedTeams.length > 0
      ? savedTeams.map((entry) => optionElement(entry.id, entry.name))
      : [optionElement("", t("myTeams.emptyList"))]));
    select.value = team?.id ?? "";
    select.disabled = savedTeams.length === 0;
    row.classList.toggle("is-empty", savedTeams.length === 0);
    save.textContent = t(team ? "myTeams.saveShort" : "myTeams.saveSideNew", { side: sideLabel() });
    save.setAttribute("aria-label", t(team ? "myTeams.saveSide" : "myTeams.saveSideNew", { side: sideLabel() }));

    if (!team) {
      members.replaceChildren();
      return;
    }
    if (team.members.length === 0) {
      const empty = document.createElement("p");
      empty.className = "battle-team-empty";
      empty.textContent = t("myTeams.emptyTeam");
      members.replaceChildren(empty);
      return;
    }
    members.replaceChildren(...parseTeamMembers(team, pasteCatalogs()).map(({ parsed }, index) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "battle-team-member";
      button.dataset.pokemonId = normalizeId(parsed.pokemon?.id);
      button.dataset.memberIndex = String(index);
      button.disabled = !parsed.pokemon;
      const name = parsed.pokemon ? localizedName(parsed.pokemon) : t("myTeams.unknownPokemon");
      button.setAttribute("aria-label", t("myTeams.loadMember", { name, side: sideLabel() }));
      const sprite = teamMemberSprite(parsed.pokemon, { size: 40 });
      sprite.setAttribute("aria-hidden", "true");
      const label = document.createElement("span");
      label.className = "battle-team-member-name";
      label.textContent = name;
      const edited = document.createElement("span");
      edited.className = "team-panel-edited-mark";
      edited.hidden = true;
      const editedText = document.createElement("span");
      editedText.className = "visually-hidden";
      edited.append(editedText);
      button.append(sprite, label, edited);
      button.addEventListener("click", () => loadMember(store.getTeam(team.id), index));
      return button;
    }));
    sync();
  }

  // Marks the members this row's side holds (by species), and those it has edited since loading
  // (the same "Edited" dot as the shared team panel on the other pages).
  function sync() {
    const catalogs = getCatalogs();
    if (!catalogs) return;
    const held = sideSets(side).filter((set) => set?.pokemonId);
    const memberSets = teamMemberSets(store.selectedTeam(), catalogs);
    for (const button of members.querySelectorAll(".battle-team-member")) {
      const id = button.dataset.pokemonId;
      const member = memberSets[Number(button.dataset.memberIndex)];
      const sets = held.filter((set) => normalizeId(set.pokemonId) === id);
      const edited = Boolean(member?.set) && sets.some((set) => !sameBuild(set, member.set, catalogs));
      const mark = button.querySelector(".team-panel-edited-mark");
      mark.hidden = !edited;
      mark.firstChild.textContent = t("teamPanel.edited");
      button.classList.toggle("is-loaded", sets.length > 0);
      button.setAttribute("aria-pressed", String(sets.length > 0));
    }
  }

  // Loads a saved member into this row's side, replacing what that side holds (by owner
  // decision, without asking). The member's mark shows the load; no message repeats it.
  function loadMember(team, index) {
    const member = team ? parseTeamMembers(team, pasteCatalogs())[index] : null;
    if (!member?.parsed.pokemon) {
      say(t("myTeams.memberMissing"));
      return;
    }
    onLoad(member.parsed, side);
    say("");
    sync();
  }

  // Saves this side's sets into the row's selected team: each over the member of the same
  // species, else into a free place; with no team in the list yet, it starts one.
  function saveSide() {
    const saves = sideSaves(side).filter((entry) => entry?.pokemonId);
    if (saves.length === 0) return;
    let team = store.selectedTeam();
    if (!team) {
      const created = store.createTeam({ name: t("myTeams.defaultName", { number: 1 }), members: saves.map(({ text }) => text) });
      say(saves.map(({ name }) => t("myTeams.added", { name, team: created.name })).join(" "));
      render();
      return;
    }
    const outcomes = [];
    for (const { pokemonId, name, text } of saves) {
      team = store.getTeam(team.id);
      const memberIds = parseTeamMembers(team, pasteCatalogs()).map(({ parsed }) => parsed.pokemon?.id ?? "");
      const { outcome, index } = memberSlotFor(memberIds, pokemonId);
      if (outcome === "full") {
        outcomes.push(t("myTeams.teamFull", { team: team.name }));
        break;
      }
      store.setMember(team.id, index, text);
      outcomes.push(t(outcome === "replaced" ? "myTeams.replaced" : "myTeams.added", { name, team: team.name }));
    }
    say(outcomes.join(" "));
    render();
  }

  return { render, sync, isEmpty };
}
