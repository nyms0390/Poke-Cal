// The saved-team strip above Battle's set cards, on both views (1v1 and 2v2): the team select,
// a Your side | Their side switch for where a tap loads, a save button for that side, and one
// button per member marked with the side it is on (filled teal for your side, dashed grey for
// theirs) and an amber dot when that side's copy is edited. The page owns its sides: it tells
// the strip what each side holds (`sideSets`), loads a member (`onLoad`) and lists what a side
// saves (`sideSaves`).
import { memberSlotFor, parseTeamMembers } from "../data/my-teams.js";
import { sameBuild, teamMemberSets } from "../data/team-sets.js";
import { localizedName, t } from "../i18n.js";
import { optionElement } from "./components.js";
import { teamMemberSprite } from "./my-teams-ui.js";

const SIDE_LABEL_KEYS = ["myTeams.sideOwn", "myTeams.sideFoe"];
const SIDE_BADGE_KEYS = ["side.attacker", "side.defender"];
const SIDE_CLASSES = ["on-attacker", "on-defender"];

function normalizeId(value) {
  return String(value ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

// root: the strip's <section>. sides: the radio values, your side first ("attacker", "defender"
// on 1v1; "own", "foe" on 2v2). getCatalogs(): { pokemon, abilities, items, moves, abilityLookup,
// itemLookup, moveLookup }. sideSets(side): the active sets ({ pokemonId, … }) that side holds.
// onLoad(parsed, side): load a member's parsed paste. sideSaves(side): [{ pokemonId, name, text }].
export function mountBattleTeamStrip(root, { store, sides, getCatalogs, sideSets, onLoad, sideSaves }) {
  const select = root.querySelector("select");
  const members = root.querySelector(".battle-team-members");
  const save = root.querySelector(".team-action");
  const status = root.querySelector(".battle-team-status");
  const targets = [...root.querySelectorAll('input[type="radio"]')];

  const targetSide = () => targets.find((input) => input.checked)?.value ?? sides[0];
  const sideIndex = (side) => Math.max(0, sides.indexOf(side));
  const sideLabel = (side) => t(SIDE_LABEL_KEYS[sideIndex(side)]);
  const pasteCatalogs = () => {
    const { pokemon, abilities, items, moves } = getCatalogs();
    return { pokemon, abilities, items, moves };
  };

  select.addEventListener("input", () => {
    store.selectTeam(select.value);
    status.textContent = "";
    render();
  });
  for (const target of targets) target.addEventListener("input", render);
  save.addEventListener("click", saveSide);

  function render() {
    if (!getCatalogs()) return;
    const savedTeams = store.listTeams();
    const team = store.selectedTeam();
    const side = targetSide();
    select.replaceChildren(...(savedTeams.length > 0
      ? savedTeams.map((entry) => optionElement(entry.id, entry.name))
      : [optionElement("", t("myTeams.emptyList"))]));
    select.value = team?.id ?? "";
    select.disabled = savedTeams.length === 0;
    // With no saved team there is nothing to pick or tap: one row of Save and Manage teams.
    root.classList.toggle("is-empty", savedTeams.length === 0);
    save.textContent = t(team ? "myTeams.saveSide" : "myTeams.saveSideNew", { side: sideLabel(side) });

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
      button.setAttribute("aria-label", t("myTeams.loadMember", { name, side: sideLabel(side) }));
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
      button.addEventListener("click", () => loadMember(store.getTeam(team.id), index, targetSide()));
      return button;
    }));
    sync();
  }

  // Marks the members each side holds (by species), and those a side has edited since loading
  // (the same "Edited" dot as the shared team panel on the other pages).
  function sync() {
    const catalogs = getCatalogs();
    if (!catalogs) return;
    const held = sides.map((side) => sideSets(side).filter((set) => set?.pokemonId));
    const memberSets = teamMemberSets(store.selectedTeam(), catalogs);
    for (const button of members.querySelectorAll(".battle-team-member")) {
      const id = button.dataset.pokemonId;
      const member = memberSets[Number(button.dataset.memberIndex)];
      const onSides = sides.filter((_, index) => held[index].some((set) => normalizeId(set.pokemonId) === id));
      const edited = Boolean(member?.set) && sides.some((_, index) => held[index]
        .some((set) => normalizeId(set.pokemonId) === id && !sameBuild(set, member.set, catalogs)));
      const mark = button.querySelector(".team-panel-edited-mark");
      mark.hidden = !edited;
      mark.firstChild.textContent = t("teamPanel.edited");
      sides.forEach((side, index) => button.classList.toggle(SIDE_CLASSES[index], onSides.includes(side)));
      button.querySelector(".battle-team-member-side").textContent = onSides
        .map((side) => t(SIDE_BADGE_KEYS[sideIndex(side)]))
        .join(" · ");
    }
  }

  // Loads a saved member into a side, replacing what that side holds (by owner decision,
  // without asking). The member's side badge shows the load; no message repeats it.
  function loadMember(team, index, side) {
    const member = team ? parseTeamMembers(team, pasteCatalogs())[index] : null;
    if (!member?.parsed.pokemon) {
      status.textContent = t("myTeams.memberMissing");
      return;
    }
    onLoad(member.parsed, side);
    status.textContent = "";
    sync();
  }

  // Saves the chosen side's sets into the selected team: each over the member of the same
  // species, else into a free place; with no saved team yet, it starts one.
  function saveSide() {
    const saves = sideSaves(targetSide()).filter((entry) => entry?.pokemonId);
    if (saves.length === 0) return;
    let team = store.selectedTeam();
    if (!team) {
      const created = store.createTeam({ name: t("myTeams.defaultName", { number: 1 }), members: saves.map(({ text }) => text) });
      status.textContent = saves.map(({ name }) => t("myTeams.added", { name, team: created.name })).join(" ");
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
    status.textContent = outcomes.join(" ");
    render();
  }

  return { render, sync, targetSide };
}
