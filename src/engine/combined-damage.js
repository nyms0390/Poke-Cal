// Turn damage: every hit one target takes in one turn of a doubles battle (one attacker, or two
// allies "double targeting"). Takes calculateDamage results against the same defender, in the
// order the hits land, and returns the total range, the HP lost once a Sitrus Berry has healed,
// and the chance that the turn KOs. Pure: no DOM, no fetch.
//
// Each hit uses its `distribution` (first-hit effects included) while the effects it lists in
// `firstHitEffects` are still there, and `repeatDistribution` once an earlier hit spent them:
// "fullHp" effects (Multiscale, Shadow Shield, Sturdy, Focus Sash) last while the target is at
// full HP, a resist berry ("item") and Disguise or Ice Face ("form") until a hit triggers them.
// So Dragon Claw into an Occa Berry Kingambit leaves the berry for a Fire Fang after it.
// Results without `firstHitEffects` fall back to: first hit `distribution`, later hits
// `repeatDistribution`. A Sitrus Berry (`pinchHeal`) heals once, right after the first hit that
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

// The first-hit effect groups of `result` still there in `state`.
function activeEffects(result, state, maxHp) {
  return result.firstHitEffects.filter((group) =>
    group === "fullHp" ? state.remaining === maxHp : !state.spent.includes(group));
}

// The damage this hit can do from `state`: all, none or some of its first-hit effects active.
function hitDistribution(result, index, state, maxHp) {
  if (!Array.isArray(result.firstHitEffects)) {
    return distributionOf(result, index === 0 ? "distribution" : "repeatDistribution");
  }
  const active = activeEffects(result, state, maxHp);
  if (active.length === result.firstHitEffects.length) return distributionOf(result, "distribution");
  if (active.length === 0) return distributionOf(result, "repeatDistribution");
  const partial = result.firstHitDistributions?.[active.join("+")];
  return Array.isArray(partial) && partial.length > 0 ? partial : distributionOf(result, "repeatDistribution");
}

// Collapses equal states so long chains of hits stay small.
function merge(states) {
  const merged = new Map();
  for (const state of states) {
    const key = `${state.remaining}|${state.healed}|${state.dealt}|${state.spent.join("+")}`;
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
  if (results.some((result) => distributionOf(result, "distribution").length === 0)) return null;

  const heal = Math.max(0, Math.trunc(Number.isFinite(pinchHeal) ? pinchHeal : 0));
  // remaining: HP left (0 = fainted); healed: the Sitrus Berry is spent; dealt: raw damage so
  // far; spent: first-hit effect groups ("item", "form") an earlier hit triggered.
  let states = [{ remaining: currentHp, healed: false, dealt: 0, spent: [], chance: 1 }];
  // Per hit, the damage range over every distribution a surviving state used.
  const hits = [];
  for (const [index, result] of results.entries()) {
    const next = [];
    let min = Infinity;
    let max = -Infinity;
    for (const state of states) {
      if (state.remaining <= 0) {
        next.push(state);
        continue;
      }
      const list = hitDistribution(result, index, state, maxHp);
      const triggered = Array.isArray(result.firstHitEffects)
        ? activeEffects(result, state, maxHp).filter((group) => group !== "fullHp")
        : [];
      const spent = triggered.length > 0 ? [...new Set([...state.spent, ...triggered])].sort() : state.spent;
      min = Math.min(min, range(list).min);
      max = Math.max(max, range(list).max);
      for (const hit of list) {
        let remaining = Math.max(0, state.remaining - hit.damage);
        let healed = state.healed;
        if (!healed && heal > 0 && remaining > 0 && remaining <= maxHp / 2) {
          remaining = Math.min(maxHp, remaining + heal);
          healed = true;
        }
        next.push({ remaining, healed, dealt: state.dealt + hit.damage, spent, chance: state.chance * hit.chance });
      }
    }
    // A hit after a guaranteed KO still shows its own range.
    if (min === Infinity) ({ min, max } = range(distributionOf(result, index === 0 ? "distribution" : "repeatDistribution")));
    hits.push({ min, max });
    states = merge(next);
  }

  let koChance = 0;
  let healChance = 0;
  for (const state of states) {
    if (state.remaining <= 0) koChance += state.chance;
    if (state.healed) healChance += state.chance;
  }
  if (koChance >= 1 - 1e-9) koChance = 1;
  const minDamage = hits.reduce((sum, { min }) => sum + min, 0);
  const maxDamage = hits.reduce((sum, { max }) => sum + max, 0);
  const lost = states.map(({ remaining }) => currentHp - remaining);

  return {
    hits: hits.map(({ min, max }) =>
      ({ minDamage: min, maxDamage: max, minPercent: percent(min, maxHp), maxPercent: percent(max, maxHp) })),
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
