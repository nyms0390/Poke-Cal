// The team strip above Battle's set cards, on both views (1v1 and 2v2): one row per side, each
// with a team select, a Save button for that side and one button per member. A tap in a row
// loads into that row's side, so there is no side switch (docs/DECISIONS.md "Saved teams"). Both
// rows offer every stored team, My teams and Saved teams in two groups, so any team can play
// either side; your side starts on My teams and their side on Saved teams, and each row
// remembers its own pick. The member a side holds is marked, with an amber dot when that side's
// copy is edited. The page owns its sides: it tells the strip what each side holds
// (`sideSets`), loads a member (`onLoad`) and lists what a side saves (`sideSaves`).
import { memberSlotFor, parseTeamMembers } from "../data/my-teams.js";
import { createStorageStore } from "../data/storage-store.js";
import { sameBuild, teamMemberSets } from "../data/team-sets.js";
import { localizedName, t } from "../i18n.js";
import { optionElement } from "./components.js";
import { teamMemberSprite } from "./my-teams-ui.js";

const SIDE_LABEL_KEYS = ["myTeams.sideOwn", "myTeams.sideFoe"];
// Each row's team: { [side]: { list, id } }. Battle and 2v2 name their sides differently, so
// the two views keep their own picks in one blob.
export const BATTLE_TEAM_ROWS_STORAGE_KEY = "pokecal.battle-team-rows.v1";
// The two lists, in the order both selects group them, with each list's page.
const LISTS = [
  { list: "mine", labelKey: "myTeams.listTitle", href: "./my-teams.html" },
  { list: "saved", labelKey: "savedTeams.title", href: "./saved-teams.html" },
];

function normalizeId(value) {
  return String(value ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

function rowPicks(storage) {
  return createStorageStore(storage, {
    key: BATTLE_TEAM_ROWS_STORAGE_KEY,
    createEmpty: () => ({ version: 1, rows: {} }),
    isValid: (value) => value?.version === 1 && value.rows && typeof value.rows === "object",
  });
}

// Open in Battle on My teams and Saved teams (after selecting the team in its list): the row that
// starts on that list (your side for My teams, their side for Saved teams, on both Battle views)
// drops any pick from the other list, so it shows the selected team.
export function openTeamInBattle(storage, list) {
  const picks = rowPicks(storage);
  const blob = picks.read();
  for (const side of list === "saved" ? ["defender", "foe"] : ["attacker", "own"]) delete blob.rows[side];
  picks.write(blob);
}

// root: the strip's <section>, holding one `.battle-team-row[data-side]` per side and a shared
// `.battle-team-status`. sides: your side first ("attacker", "defender" on 1v1; "own", "foe" on
// 2v2). lists: { mine, saved } team stores. startLists: the list each side starts on, by side.
// storage: where each row's pick is kept. getCatalogs(): { pokemon, abilities, items, moves,
// abilityLookup, itemLookup, moveLookup }. sideSets(side): the active sets ({ pokemonId, … })
// that side holds. onLoad(parsed, side): load a member's parsed paste. sideSaves(side):
// [{ pokemonId, name, text }].
export function mountBattleTeamStrip(root, { lists, startLists, storage = null, sides, getCatalogs, sideSets, onLoad, sideSaves }) {
  const status = root.querySelector(".battle-team-status");
  const picks = rowPicks(storage);
  const rows = sides.map((side, index) => mountRow(root.querySelector(`.battle-team-row[data-side="${side}"]`), {
    side,
    lists,
    startList: startLists[side] ?? "mine",
    picks,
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

function mountRow(row, { side, lists, startList, picks, sideLabel, getCatalogs, sideSets, onLoad, sideSaves, say }) {
  const select = row.querySelector("select");
  const members = row.querySelector(".battle-team-members");
  const save = row.querySelector(".team-action");
  const manage = row.querySelector(".battle-team-manage");
  const pasteCatalogs = () => {
    const { pokemon, abilities, items, moves } = getCatalogs();
    return { pokemon, abilities, items, moves };
  };

  select.addEventListener("input", () => {
    const [list, ...rest] = select.value.split(":");
    const id = rest.join(":");
    if (!lists[list]?.getTeam(id)) return;
    if (list === startList) {
      // A team from the row's own list is that list's selected team, so the row keeps following
      // it when it is switched elsewhere (My teams, the team panel's menu, Saved teams).
      lists[list].selectTeam(id);
      writePick(null);
    } else {
      // A team from the other list is this row's own pick and leaves that list's selection,
      // and with it the other row, alone.
      writePick({ list, id });
    }
    say("");
    render();
  });
  save.addEventListener("click", saveSide);

  const isEmpty = () => LISTS.every(({ list }) => lists[list].listTeams().length === 0);

  function writePick(pick) {
    const blob = picks.read();
    if (pick) blob.rows[side] = pick;
    else delete blob.rows[side];
    picks.write(blob);
  }

  // The row's team and its list: a team picked from the other list while it exists, else the
  // selected team of the row's own list (none when that list is empty: the row never borrows a
  // team from the other list, so Save can't write one side into the other side's list).
  function current() {
    const pick = picks.read().rows[side];
    const picked = pick && pick.list !== startList && lists[pick.list]?.getTeam(pick.id);
    if (picked) return { list: pick.list, team: picked };
    return { list: startList, team: lists[startList].selectedTeam() };
  }

  function render() {
    if (!getCatalogs()) return;
    const { list, team } = current();
    const groups = LISTS
      .map(({ list: name, labelKey }) => ({ name, labelKey, teams: lists[name].listTeams() }))
      .filter(({ teams }) => teams.length > 0)
      .map(({ name, labelKey, teams }) => {
        const group = document.createElement("optgroup");
        group.setAttribute("label", t(labelKey));
        group.append(...teams.map((entry) => optionElement(`${name}:${entry.id}`, entry.name)));
        return group;
      });
    // With nothing in the row's own list and nothing picked, the select says so above the groups.
    select.replaceChildren(...(team ? [] : [optionElement("", t("myTeams.emptyList"))]), ...groups);
    select.value = team ? `${list}:${team.id}` : "";
    select.disabled = groups.length === 0;
    row.classList.toggle("is-empty", groups.length === 0);
    if (manage) manage.href = LISTS.find((entry) => entry.list === list).href;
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
      button.addEventListener("click", () => loadMember(lists[list].getTeam(team.id), index));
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
    const memberSets = teamMemberSets(current().team, catalogs);
    for (const button of members.querySelectorAll(".battle-team-member")) {
      const id = button.dataset.pokemonId;
      const member = memberSets[Number(button.dataset.memberIndex)];
      const sets = held.filter((set) => normalizeId(set.pokemonId) === id);
      const edited = Boolean(member?.set) && sets.some((set) => !sameBuild(set, member.set, catalogs));
      const mark = button.querySelector(".team-panel-edited-mark");
      mark.hidden = !edited;
      mark.firstChild.textContent = t("teamPanel.edited");
      button.classList.toggle("is-loaded", sets.length > 0);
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

  // Saves this side's sets into the row's team (in whichever list it is): each over the member
  // of the same species, else into a free place; with no team at all, it starts one in the list
  // the side starts on.
  function saveSide() {
    const saves = sideSaves(side).filter((entry) => entry?.pokemonId);
    if (saves.length === 0) return;
    let { list, team } = current();
    const store = lists[list];
    if (!team) {
      const created = store.createTeam({ name: t("myTeams.defaultName", { number: 1 }), members: saves.map(({ text }) => text) });
      writePick({ list, id: created.id });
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
