// Turn damage: every hit one target takes in one turn of a doubles battle (one attacker, or two
// allies "double targeting"). Takes calculateDamage results against the same defender, in the
// order the hits land, and returns the total range, the HP lost once a Sitrus Berry has healed,
// and the chance that the turn KOs. Pure: no DOM, no fetch.
//
// The first hit uses its `distribution` (first-hit effects such as Multiscale, Sturdy, Focus
// Sash or a resist berry included); later hits use `repeatDistribution`, since those effects
// are spent by then. A Sitrus Berry (`pinchHeal`) heals once, right after the first hit that
// leaves the target at half HP or less (the KO check for the next hit includes it). Other
// healing waits for the end of the turn, so it can't change a one-turn KO.

function percent(value, total) {
  return Math.floor((value * 1000) / total) / 10;
}

function distributionOf(result, key) {
  const list = Array.isArray(result?.[key]) && result[key].length > 0 ? result[key] : result?.distribution;
  if (Array.isArray(list) && list.length > 0) return list;
  const rolls = result?.rolls ?? [];
  return rolls.map((damage) => ({ damage, chance: 1 / rolls.length }));
}

function range(list) {
  const damages = list.map(({ damage }) => damage);
  return { min: Math.min(...damages), max: Math.max(...damages) };
}

// Collapses equal states so long chains of hits stay small.
function merge(states) {
  const merged = new Map();
  for (const state of states) {
    const key = `${state.remaining}|${state.healed}|${state.dealt}`;
    const existing = merged.get(key);
    if (existing) existing.chance += state.chance;
    else merged.set(key, { ...state });
  }
  return [...merged.values()];
}

/**
 * `results`: calculateDamage results on one defender, in hit order (1 or more).
 * `pinchHeal` defaults to the smallest of the results' own (Unnerve on any attacker blocks the
 * berry for every hit). Returns null when a result is unsupported.
 */
export function turnDamage(results, { pinchHeal = Math.min(...(results ?? []).map((result) => result?.pinchHeal ?? 0)) } = {}) {
  if (!Array.isArray(results) || results.length === 0 || results.some((result) => !result?.supported)) return null;
  const maxHp = Number(results[0].defenderHp);
  const currentHp = Number(results[0].defenderCurrentHp ?? maxHp);
  if (!(maxHp > 0) || !(currentHp > 0)) return null;
  const hits = results.map((result, index) => distributionOf(result, index === 0 ? "distribution" : "repeatDistribution"));
  if (hits.some((list) => list.length === 0)) return null;

  const heal = Math.max(0, Math.trunc(Number.isFinite(pinchHeal) ? pinchHeal : 0));
  // remaining: HP left (0 = fainted); healed: the berry is spent; dealt: raw damage so far.
  let states = [{ remaining: currentHp, healed: false, dealt: 0, chance: 1 }];
  for (const list of hits) {
    const next = [];
    for (const state of states) {
      if (state.remaining <= 0) {
        next.push(state);
        continue;
      }
      for (const hit of list) {
        let remaining = Math.max(0, state.remaining - hit.damage);
        let healed = state.healed;
        if (!healed && heal > 0 && remaining > 0 && remaining <= maxHp / 2) {
          remaining = Math.min(maxHp, remaining + heal);
          healed = true;
        }
        next.push({ remaining, healed, dealt: state.dealt + hit.damage, chance: state.chance * hit.chance });
      }
    }
    states = merge(next);
  }

  let koChance = 0;
  let healChance = 0;
  for (const state of states) {
    if (state.remaining <= 0) koChance += state.chance;
    if (state.healed) healChance += state.chance;
  }
  if (koChance >= 1 - 1e-9) koChance = 1;
  const minDamage = hits.reduce((sum, list) => sum + range(list).min, 0);
  const maxDamage = hits.reduce((sum, list) => sum + range(list).max, 0);
  const lost = states.map(({ remaining }) => currentHp - remaining);

  return {
    hits: hits.map((list) => {
      const { min, max } = range(list);
      return { minDamage: min, maxDamage: max, minPercent: percent(min, maxHp), maxPercent: percent(max, maxHp) };
    }),
    minDamage,
    maxDamage,
    minPercent: percent(minDamage, maxHp),
    maxPercent: percent(maxDamage, maxHp),
    // HP lost by the end of the turn, Sitrus included (a KO loses all current HP).
    netMinPercent: percent(Math.min(...lost), maxHp),
    netMaxPercent: percent(Math.max(...lost), maxHp),
    koChance,
    healChance: healChance >= 1 - 1e-9 ? 1 : healChance,
    healPercent: heal > 0 ? percent(heal, maxHp) : 0,
    defenderHp: maxHp,
    defenderCurrentHp: currentHp,
  };
}
