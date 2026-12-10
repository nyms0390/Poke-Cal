// Combined damage: two allies hitting the same target in one turn (doubles "double targeting").
// Takes two calculateDamage results against the same defender, in the order the hits land, and
// returns the total range and the chance that the pair KOs this turn.
// Pure: no DOM, no fetch.
//
// The first hit uses its `distribution` (first-hit effects such as Multiscale, Sturdy, Focus
// Sash or a resist berry included); the second uses `repeatDistribution`, since those effects
// are spent by then. A Sitrus Berry (`pinchHeal`) heals between the hits when the first leaves
// the target at half HP or less. Other healing waits for the end of the turn, so it can't
// change a one-turn KO.

import { convolveDistributions } from "./ko-chance.js";

function percent(value, total) {
  return Math.floor((value * 1000) / total) / 10;
}

function distributionOf(result, key) {
  const list = Array.isArray(result?.[key]) && result[key].length > 0 ? result[key] : result?.distribution;
  if (Array.isArray(list) && list.length > 0) return list;
  const rolls = result?.rolls ?? [];
  return rolls.map((damage) => ({ damage, chance: 1 / rolls.length }));
}

// `pinchHeal` defaults to the smaller of the two results' own (an Unnerve on either attacker
// blocks the berry for both hits).
export function combinedDamage(first, second, { pinchHeal = Math.min(first?.pinchHeal ?? 0, second?.pinchHeal ?? 0) } = {}) {
  if (!first?.supported || !second?.supported) return null;
  const maxHp = Number(first.defenderHp);
  const currentHp = Number(first.defenderCurrentHp ?? maxHp);
  if (!(maxHp > 0) || !(currentHp > 0)) return null;
  const firstHits = distributionOf(first, "distribution");
  const secondHits = distributionOf(second, "repeatDistribution");
  if (firstHits.length === 0 || secondHits.length === 0) return null;

  const totals = convolveDistributions([firstHits, secondHits]);
  const minDamage = Math.min(...totals.map(({ damage }) => damage));
  const maxDamage = Math.max(...totals.map(({ damage }) => damage));

  const heal = Math.max(0, Math.trunc(pinchHeal));
  let koChance = 0;
  for (const hit of firstHits) {
    let remaining = currentHp - hit.damage;
    if (remaining <= 0) {
      koChance += hit.chance;
      continue;
    }
    if (heal > 0 && remaining <= maxHp / 2) remaining = Math.min(maxHp, remaining + heal);
    for (const next of secondHits) {
      if (next.damage >= remaining) koChance += hit.chance * next.chance;
    }
  }
  if (koChance >= 1 - 1e-9) koChance = 1;

  return {
    minDamage,
    maxDamage,
    minPercent: percent(minDamage, maxHp),
    maxPercent: percent(maxDamage, maxHp),
    koChance,
    defenderHp: maxHp,
    defenderCurrentHp: currentHp,
    sitrusBetweenHits: heal > 0,
  };
}
