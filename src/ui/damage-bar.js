// The damage bar both Battle views draw on a result card (styles: "2v2 calculator" .turn-bar in
// src/styles.css): each hit's minimum as a solid segment in its attacker's first type color, the
// roll range up to the maximum hatched in the last hit's color, an optional Sitrus heal as a
// green hatch over the damage it gives back, and an optional 50% mark.
//
// segments: [{ percent, type }] in hit order; maxPercent: the total maximum; healPercent: the
// heal drawn back from the minimum; half: show the 50% mark; label: the bar's accessible name.
export function damageBar({ segments, maxPercent, healPercent = 0, half = false, label = "" }) {
  const bar = document.createElement("div");
  bar.className = "turn-bar";
  bar.setAttribute("role", "img");
  if (label) bar.setAttribute("aria-label", label);
  const track = document.createElement("div");
  track.className = "turn-bar-track";
  let left = 0;
  const segment = (className, width) => {
    const element = document.createElement("span");
    element.className = className;
    element.style.left = `${Math.min(100, left)}%`;
    element.style.width = `${Math.max(0, Math.min(100 - left, width))}%`;
    return element;
  };
  for (const { percent, type } of segments) {
    track.append(segment(`turn-bar-hit type-${type}`, percent));
    left += percent;
  }
  const minPercent = left;
  const lastType = segments.at(-1)?.type ?? "normal";
  track.append(segment(`turn-bar-range type-${lastType}`, maxPercent - minPercent));
  if (healPercent > 0) {
    left = Math.max(0, minPercent - healPercent);
    track.append(segment("turn-bar-heal", healPercent));
  }
  bar.append(track);
  if (half) {
    const mark = document.createElement("span");
    mark.className = "turn-bar-half";
    bar.append(mark);
  }
  return bar;
}

// A Pokémon state's first type, lower case, for the .type-* color classes.
export function primaryType(state) {
  return String(state?.pokemon?.types?.[0] ?? "normal").toLowerCase();
}
