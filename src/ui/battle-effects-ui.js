// Battle state list for one side: active effects as removable chips (with their value control
// where an effect has one) and an "+ Add" popover menu offering only the effects that can apply.
// The page owns the state; this module reports applyControl-shaped controls through onControl.
import { localizedName, localizedTerm, t } from "../i18n.js";
import { EFFECT_GROUPS, activeEffects, addableEffects } from "./battle-effects.js";

const RIVALRY_CHOICES = ["same", "opposite"];

export function mountBattleEffects({ side, elements, getState, getContext, moveLookup, onControl }) {
  const { add, list, menu, search, options } = elements;

  function labelParams(effect, state) {
    const move = effect.moveId ? moveLookup.get(effect.moveId) : null;
    return {
      ability: state?.ability ? localizedName(state.ability) : "",
      move: move ? localizedName(move) : "",
    };
  }

  function label(effect, state) {
    return t(effect.labelKey, labelParams(effect, state));
  }

  function hint(effect, state) {
    return t(`${effect.labelKey}.hint`, labelParams(effect, state));
  }

  function valueControl(effect, state, context) {
    if (!effect.value) return null;
    const select = document.createElement("select");
    select.setAttribute("aria-label", label(effect, state));
    let choices = [];
    if (effect.value === "typeChangeType") {
      choices = (context.typeChangeTypes ?? []).map((type) => [type, localizedTerm("type", type)]);
    } else if (effect.value === "rivalry") {
      choices = RIVALRY_CHOICES.map((value) => [value, t(`battle.effect.rivalry.${value}`)]);
    } else if (effect.value === "faintedAllyCount") {
      choices = [1, 2, 3, 4, 5].map((count) => [String(count), String(count)]);
    }
    for (const [value, text] of choices) {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = text;
      select.append(option);
    }
    select.value = String(state?.[effect.value] ?? "");
    select.addEventListener("change", () => onControl({ kind: effect.value, side, value: select.value }));
    return select;
  }

  function chip(effect, state, context) {
    const item = document.createElement("span");
    item.className = "battle-effect-chip";
    const text = document.createElement("span");
    text.textContent = label(effect, state);
    item.append(text);
    const control = valueControl(effect, state, context);
    if (control) item.append(control);
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "battle-effect-remove";
    remove.setAttribute("aria-label", t("battle.effectRemove", { effect: label(effect, state) }));
    remove.textContent = "×";
    remove.addEventListener("click", () => {
      onControl({ kind: "effect", side, key: effect.id, value: false });
      add.focus();
    });
    item.append(remove);
    return item;
  }

  function menuItems(state, context) {
    const query = search.value.trim().toLowerCase();
    const addable = addableEffects(state, context).filter((effect) => {
      if (!query) return true;
      return `${label(effect, state)} ${hint(effect, state)}`.toLowerCase().includes(query);
    });
    const nodes = [];
    for (const group of EFFECT_GROUPS) {
      const effects = addable.filter((effect) => effect.group === group);
      if (!effects.length) continue;
      if (nodes.length) {
        const separator = document.createElement("hr");
        separator.className = "set-menu-separator";
        nodes.push(separator);
      }
      const heading = document.createElement("p");
      heading.className = "set-menu-label";
      heading.textContent = t(`battle.effectGroup.${group}`);
      nodes.push(heading);
      for (const effect of effects) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "set-menu-item battle-effect-option";
        const name = document.createElement("span");
        name.textContent = label(effect, state);
        const detail = document.createElement("small");
        detail.textContent = hint(effect, state);
        button.append(name, detail);
        button.addEventListener("click", () => {
          menu.hidePopover();
          onControl({ kind: "effect", side, key: effect.id, value: true });
        });
        nodes.push(button);
      }
    }
    if (!nodes.length) {
      const empty = document.createElement("p");
      empty.className = "battle-effects-empty";
      empty.textContent = t("battle.effectsNoMatch");
      nodes.push(empty);
    }
    return nodes;
  }

  function renderMenu() {
    options.replaceChildren(...menuItems(getState(), getContext()));
  }

  function place() {
    const rect = add.getBoundingClientRect();
    const width = Math.min(320, globalThis.innerWidth - 32);
    menu.style.width = `${width}px`;
    menu.style.left = `${Math.max(16, Math.min(rect.right - width, globalThis.innerWidth - width - 16))}px`;
    const below = rect.bottom + 6;
    const room = globalThis.innerHeight - below - 16;
    if (room >= 240 || room >= rect.top) {
      menu.style.top = `${below}px`;
      menu.style.bottom = "auto";
      menu.style.maxHeight = `${Math.max(200, room)}px`;
    } else {
      menu.style.top = "auto";
      menu.style.bottom = `${globalThis.innerHeight - rect.top + 6}px`;
      menu.style.maxHeight = `${rect.top - 22}px`;
    }
  }

  add.addEventListener("click", () => {
    if (menu.matches(":popover-open")) {
      menu.hidePopover();
      return;
    }
    search.value = "";
    renderMenu();
    place();
    menu.showPopover();
    search.focus();
  });
  menu.addEventListener("toggle", (event) => {
    const open = event.newState === "open";
    add.setAttribute("aria-expanded", String(open));
    if (!open && menu.contains(document.activeElement)) add.focus();
  });
  search.addEventListener("input", renderMenu);
  search.addEventListener("keydown", (event) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      options.querySelector("button")?.focus();
    } else if (event.key === "Enter") {
      const first = options.querySelector("button");
      if (first) {
        event.preventDefault();
        first.click();
      }
    }
  });
  options.addEventListener("keydown", (event) => {
    if (!["ArrowDown", "ArrowUp"].includes(event.key)) return;
    const buttons = [...options.querySelectorAll("button")];
    const index = buttons.indexOf(document.activeElement);
    if (index < 0) return;
    event.preventDefault();
    const next = event.key === "ArrowDown" ? buttons[index + 1] : buttons[index - 1];
    (next ?? (event.key === "ArrowUp" ? search : null))?.focus();
  });

  return {
    render() {
      const state = getState();
      const context = getContext();
      const active = state?.pokemon ? activeEffects(state, context) : [];
      list.replaceChildren(...active.map((effect) => chip(effect, state, context)));
      add.disabled = !state?.pokemon;
      if (menu.matches(":popover-open")) renderMenu();
    },
    /** Short chip texts for the set card. */
    summaries() {
      const state = getState();
      const context = getContext();
      if (!state?.pokemon) return [];
      return activeEffects(state, context).map((effect) => {
        const text = label(effect, state);
        if (effect.value === "typeChangeType" && state.typeChangeType) return `${text} ${localizedTerm("type", state.typeChangeType)}`;
        if (effect.value === "rivalry") return `${text} ${t(`battle.effect.rivalry.${state.rivalry}`)}`;
        if (effect.value === "faintedAllyCount") return `${text} ${state.faintedAllyCount}`;
        return text;
      });
    },
  };
}
