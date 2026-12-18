import test from "node:test";
import assert from "node:assert/strict";

import {
  bulkCoverage,
  bulkCoverageTable,
  bulkPointMatchups,
  bulkPoints,
  compareKoTiers,
  coverageRespread,
  firstKo,
  generalBulkRecommendation,
  koHitCount,
  koIsGuaranteed,
  rankBulkCoverageGroups,
  threatDamage,
  zeroBulkState,
  bulkPointsShortfall,
  hpFirstBulkPoint,
} from "../src/data/bulk-points.js";
import { calculateDamage } from "../src/engine/damage.js";
import { createField } from "../src/engine/field.js";
import { calculateStat } from "../src/engine/stats.js";
import { createSideState } from "../src/ui/battle-state.js";
import { availableBulkSpBudget, canApplySpTargets } from "../src/ui/builder-state.js";

const defender = {
  id: "defender",
  name: "Defender",
  types: ["Normal"],
  baseStats: { hp: 100, atk: 80, def: 85, spa: 80, spd: 80, spe: 80 },
};
const attacker = {
  id: "attacker",
  name: "Attacker",
  types: ["Normal"],
  baseStats: { hp: 90, atk: 115, def: 80, spa: 120, spd: 80, spe: 90 },
};
const physicalMove = {
  id: "megapunch",
  name: "Mega Punch",
  type: "Normal",
  category: "Physical",
  basePower: 110,
  target: "normal",
};
const specialMove = {
  id: "hypervoice",
  name: "Hyper Voice",
  type: "Normal",
  category: "Special",
  basePower: 100,
  target: "normal",
};
const waterMove = {
  id: "waterpulse",
  name: "Water Pulse",
  type: "Water",
  category: "Special",
  basePower: 60,
  target: "normal",
};
const ohkoMove = {
  ...physicalMove,
  id: "giga-impact",
  name: "Giga Impact",
  basePower: 200,
};
const weatherBall = {
  id: "weatherball",
  name: "Weather Ball",
  type: "Normal",
  category: "Special",
  basePower: 50,
  target: "normal",
};
const superFang = {
  id: "superfang",
  name: "Super Fang",
  type: "Normal",
  category: "Physical",
  basePower: 0,
  target: "normal",
};

const threat = {
  pokemon: attacker,
  nature: "Hardy",
  ability: null,
  item: null,
  teraType: "",
  spPresets: {
    offense: { atk: 32, spa: 32 },
    bulk: { hp: 0, def: 0, spd: 0 },
  },
};

function userState(item = null) {
  return createSideState(defender, {
    nature: "Hardy",
    sp: { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 },
    ability: null,
    item,
    moves: [],
  });
}

test("orders KO tiers from no KO through guaranteed OHKO", () => {
  const ordered = [
    "not a KO within 5 hits",
    "25.0% chance to 5HKO",
    "guaranteed 5HKO",
    "1.0% chance to 4HKO",
    "guaranteed 2HKO",
    "1.0% chance to OHKO",
    "50.0% chance to OHKO",
    "guaranteed OHKO",
  ];

  for (let index = 1; index < ordered.length; index += 1) {
    assert.equal(compareKoTiers(ordered[index], ordered[index - 1]) > 0, true);
  }
});

test("zeros only defensive SP without mutating the current state", () => {
  const state = {
    ...userState({ id: "assaultvest", name: "Assault Vest" }),
    nature: "Careful",
    sp: { hp: 12, atk: 7, def: 8, spa: 9, spd: 10, spe: 11 },
    stages: { atk: 1, def: 2, spa: -1, spd: 3, spe: 0 },
    teraType: "Steel",
    status: "par",
  };
  const baseline = zeroBulkState(state);

  assert.deepEqual(baseline.sp, { hp: 0, atk: 7, def: 0, spa: 9, spd: 0, spe: 11 });
  assert.equal(baseline.nature, "Careful");
  assert.equal(baseline.item, state.item);
  assert.equal(baseline.stages, state.stages);
  assert.equal(baseline.teraType, "Steel");
  assert.equal(baseline.status, "par");
  assert.deepEqual(state.sp, { hp: 12, atk: 7, def: 8, spa: 9, spd: 10, spe: 11 });
});

test("recommends defenses when HP is already high for general bulk", () => {
  const state = {
    ...userState(),
    pokemon: {
      ...defender,
      baseStats: { ...defender.baseStats, hp: 125, def: 60, spd: 60 },
    },
  };

  assert.deepEqual(generalBulkRecommendation(state, { budget: 20 }), {
    sp: { hp: 0, def: 10, spd: 10 },
    addedSp: 20,
    stats: { hp: 200, def: 90, spd: 90 },
  });
});

test("recommends HP when it is low relative to both defenses", () => {
  const state = {
    ...userState(),
    pokemon: {
      ...defender,
      baseStats: { ...defender.baseStats, hp: 65, def: 80, spd: 80 },
    },
  };

  assert.deepEqual(generalBulkRecommendation(state, { budget: 20 }), {
    sp: { hp: 20, def: 0, spd: 0 },
    addedSp: 20,
    stats: { hp: 160, def: 100, spd: 100 },
  });
});

test("general bulk recommendation spends only unassigned SP", () => {
  const state = {
    ...userState(),
    pokemon: {
      ...defender,
      baseStats: { ...defender.baseStats, hp: 125, def: 60, spd: 60 },
    },
    sp: { hp: 5, atk: 20, def: 0, spa: 0, spd: 0, spe: 21 },
  };

  assert.deepEqual(generalBulkRecommendation(state, { budget: 25 }), {
    sp: { hp: 5, def: 10, spd: 10 },
    addedSp: 20,
    stats: { hp: 205, def: 90, spd: 90 },
  });
  assert.deepEqual(state.sp, { hp: 5, atk: 20, def: 0, spa: 0, spd: 0, spe: 21 });
});

test("general bulk recommendation offers the bulkiest spread on a reachable HP number", () => {
  const state = {
    ...userState(),
    pokemon: {
      ...defender,
      baseStats: { ...defender.baseStats, hp: 65, def: 80, spd: 80 },
    },
  };
  const free = generalBulkRecommendation(state, { budget: 20 });
  const withRule = generalBulkRecommendation(state, {
    budget: 20,
    hpMatches: (hp) => hp % 16 === 15,
  });

  assert.deepEqual({ sp: withRule.sp, stats: withRule.stats }, { sp: free.sp, stats: free.stats });
  assert.equal(withRule.hpFits, false);
  assert.equal(withRule.hpOption.stats.hp % 16, 15);
  assert.equal(withRule.hpOption.sp.hp + withRule.hpOption.sp.def + withRule.hpOption.sp.spd, 20);
  const score = ({ hp, def, spd }) => (hp * def * spd) / (def + spd);
  assert.ok(Math.abs(
    withRule.hpOption.bulkCostHp -
      free.stats.hp * (1 - score(withRule.hpOption.stats) / score(free.stats)),
  ) < 1e-9);
  assert.ok(withRule.hpOption.bulkCostHp > 0);
});

test("general bulk recommendation has no HP option when the bulkiest spread fits or none can", () => {
  const state = {
    ...userState(),
    pokemon: {
      ...defender,
      baseStats: { ...defender.baseStats, hp: 65, def: 80, spd: 80 },
    },
  };
  const fits = generalBulkRecommendation(state, { budget: 20, hpMatches: (hp) => hp === 160 });
  assert.equal(fits.hpFits, true);
  assert.equal(fits.hpOption, null);

  const none = generalBulkRecommendation(state, { budget: 20, hpMatches: () => false });
  assert.equal(none.hpFits, false);
  assert.equal(none.hpOption, null);
});

test("targets the next modeled KO tier from every non-terminal origin", () => {
  const tiers = [
    ["guaranteed OHKO", 1, 2],
    ["guaranteed 2HKO", 2, 3],
    ["guaranteed 3HKO", 3, 4],
    ["guaranteed 4HKO", 4, 5],
    ["guaranteed 5HKO", 5, 6],
  ];

  for (const [koText, originHits, targetHits] of tiers) {
    const coverage = bulkCoverage(userState(), [coverageMatchup(physicalMove, koText)], {
      budget: 0,
    });
    assert.equal(coverage.originHits, originHits);
    assert.equal(coverage.targetHits, targetHits);
  }
});

test("treats a terminal zero-bulk tier as covered at zero required SP", () => {
  const coverage = bulkCoverage(
    userState(),
    [coverageMatchup(physicalMove, "not a KO within 5 hits")],
    { budget: 0 },
  );

  assert.deepEqual(coverage, {
    status: "covered",
    originHits: 6,
    targetHits: 6,
    currentHits: 6,
    requiredSp: 0,
  });
});

test("requires every form's constraining matchup to reach the family target", () => {
  const physicalThreat = {
    ...threat,
    pokemon: { ...attacker, id: "attacker", name: "Attacker" },
    moves: [ohkoMove],
  };
  const specialThreat = {
    ...threat,
    pokemon: { ...attacker, id: "attackermega", name: "Attacker-Mega" },
    moves: [{ ...ohkoMove, id: "mega-wave", name: "Mega Wave", category: "Special" }],
  };
  const physicalOnly = withDefensiveSp(userState(), { def: 23 });
  const partialMatchups = bulkPointMatchups(
    physicalOnly,
    [physicalThreat, specialThreat],
    { budget: 66 },
  );

  assert.equal(
    partialMatchups.find(({ scenario }) => scenario.move.category === "Physical").covered,
    true,
  );
  assert.equal(
    partialMatchups.find(({ scenario }) => scenario.move.category === "Special").covered,
    false,
  );
  assert.notEqual(
    bulkCoverage(physicalOnly, partialMatchups, { budget: 66 }).status,
    "covered",
  );

  const coveringState = withDefensiveSp(userState(), { hp: 28, def: 5, spd: 13 });
  const coveredMatchups = bulkPointMatchups(
    coveringState,
    [physicalThreat, specialThreat],
    { budget: 66 },
  );
  assert.equal(bulkCoverage(coveringState, coveredMatchups, { budget: 66 }).status, "covered");
});

test("distinguishes independent thresholds from one legal joint allocation", () => {
  const moves = [
    ohkoMove,
    { ...ohkoMove, id: "special-impact", name: "Special Impact", category: "Special" },
  ];
  const matchups = bulkPointMatchups(userState(), [{ ...threat, moves }], { budget: 32 });

  assert.deepEqual(
    matchups
      .map(({ baselinePoints }) => baselinePoints[0].totalSp)
      .sort((left, right) => left - right),
    [23, 32],
  );
  assert.deepEqual(bulkCoverage(userState(), matchups, { budget: 32 }), {
    status: "unreachable",
    originHits: 1,
    targetHits: 2,
    currentHits: 1,
    requiredSp: Infinity,
  });

  const possible = bulkCoverage(userState(), matchups, { budget: 46 });
  assert.equal(possible.status, "possible");
  assert.equal(possible.requiredSp, 46);

  const coveringState = withDefensiveSp(userState(), { hp: 28, def: 5, spd: 13 });
  const coveredMatchups = bulkPointMatchups(
    coveringState,
    [{ ...threat, moves }],
    { budget: 46 },
  );
  assert.deepEqual(bulkCoverage(coveringState, coveredMatchups, { budget: 46 }), {
    status: "covered",
    originHits: 1,
    targetHits: 2,
    currentHits: 2,
    requiredSp: 46,
  });
});

test("treats a tier only a re-spread reaches as unreachable and offers that re-spread", () => {
  const specialImpact = { ...ohkoMove, id: "special-impact", name: "Special Impact", category: "Special" };
  const state = withDefensiveSp(userState(), { hp: 0, def: 32, spd: 0 });
  const matchups = bulkPointMatchups(state, [{ ...threat, moves: [specialImpact] }], { budget: 46 });
  const coverage = bulkCoverage(state, matchups, { budget: 46 });
  assert.equal(coverage.status, "unreachable");
  assert.ok(Number.isFinite(coverage.requiredSp));
  assert.deepEqual(matchups[0].points, []);

  const respread = coverageRespread(state, matchups, coverage, { budget: 46 });
  assert.ok(respread);
  assert.deepEqual(respread.movedFrom, ["def"]);
  assert.ok(respread.totalSp <= 46);
  const moved = withDefensiveSp(userState(), respread.sp);
  assert.ok(koHitCount(threatDamage(moved, matchups[0].scenario).koText) >= coverage.targetHits);
  assert.equal(respread.koText, threatDamage(moved, matchups[0].scenario).koText);

  const addOnly = withDefensiveSp(userState(), { hp: 0, def: 0, spd: 0 });
  const addMatchups = bulkPointMatchups(addOnly, [{ ...threat, moves: [specialImpact] }], { budget: 46 });
  const addCoverage = bulkCoverage(addOnly, addMatchups, { budget: 46 });
  assert.equal(addCoverage.status, "possible");
  assert.equal(coverageRespread(addOnly, addMatchups, addCoverage, { budget: 46 }), null);
});

test("matches a brute-force reference minimum over legal joint defensive spreads", () => {
  const moves = [
    ohkoMove,
    { ...ohkoMove, id: "special-impact", name: "Special Impact", category: "Special" },
  ];
  const state = userState();
  const matchups = bulkPointMatchups(state, [{ ...threat, moves }], { budget: 66 });
  const coverage = bulkCoverage(state, matchups, { budget: 66 });

  assert.equal(
    coverage.requiredSp,
    bruteForceRequiredSp(state, matchups, coverage.targetHits, 66),
  );
});

test("ranks coverage by origin tier and joint SP while preserving complete ties", () => {
  const groups = [
    coverageGroup("two-unreachable", 2, Infinity),
    coverageGroup("terminal", 6, 0),
    coverageGroup("ohko-costly", 1, 20),
    coverageGroup("four", 4, 3),
    coverageGroup("ohko-tie-a", 1, 4),
    coverageGroup("five", 5, 1),
    coverageGroup("ohko-unreachable", 1, Infinity),
    coverageGroup("three", 3, 7),
    coverageGroup("ohko-tie-b", 1, 4),
    coverageGroup("two-cheap", 2, 2),
  ];

  assert.deepEqual(
    rankBulkCoverageGroups(groups).map(({ id }) => id),
    [
      "ohko-tie-a",
      "ohko-tie-b",
      "ohko-costly",
      "ohko-unreachable",
      "two-cheap",
      "two-unreachable",
      "three",
      "four",
      "five",
      "terminal",
    ],
  );
});

test("marks a move covered only when its exact KO hit count improves", () => {
  const coveredState = withDefensiveSp(userState(), { def: 23 });
  const [covered] = bulkPointMatchups(
    coveredState,
    [{ ...threat, moves: [ohkoMove] }],
    { budget: 66 },
  );
  assert.equal(covered.covered, true);
  assert.equal(koHitCount(covered.baselineDamage.koText), 1);
  assert.equal(koHitCount(covered.damage.koText), 2);

  const sameTierState = withDefensiveSp(userState(), { def: 1 });
  const [sameTier] = bulkPointMatchups(
    sameTierState,
    [{ ...threat, moves: [ohkoMove] }],
    { budget: 66 },
  );
  assert.notEqual(sameTier.damage.maxPct, sameTier.baselineDamage.maxPct);
  assert.equal(koHitCount(sameTier.damage.koText), koHitCount(sameTier.baselineDamage.koText));
  assert.equal(sameTier.covered, false);
});

test("does not treat Super Fang HP parity as a possible bulk threshold", () => {
  const matchups = bulkPointMatchups(
    userState(),
    [{ ...threat, moves: [superFang] }],
    { budget: 64 },
  );

  assert.equal(matchups[0].damage.koText, "not a KO within 5 hits");
  assert.deepEqual(matchups[0].points, []);
  assert.deepEqual(bulkCoverage(userState(), matchups, { budget: 64 }), {
    status: "covered",
    originHits: 6,
    targetHits: 6,
    currentHits: 6,
    requiredSp: 0,
  });
});

test("wraps the damage engine with the threat on the attacker side", () => {
  const result = threatDamage(userState(), { threat, move: physicalMove });

  assert.equal(Number.isFinite(result.minPct), true);
  assert.equal(result.maxPct >= result.minPct, true);
  assert.match(result.koText, /(OHKO|2HKO|3HKO|4HKO|5HKO|not a KO)/);
});

test("passes a Soaked threat into the damage engine as a Water attacker", () => {
  const neutral = threatDamage(userState(), { threat: { ...threat, moves: [waterMove] }, move: waterMove });
  const soaked = threatDamage(userState(), {
    threat: { ...threat, moves: [waterMove], status: "", soaked: true },
    move: waterMove,
  });

  assert.equal(soaked.maxPct > neutral.maxPct, true);
});

test("more HP and relevant defense SP never increases incoming damage percent", () => {
  const scenario = { threat, move: specialMove };
  let previous = Infinity;
  for (let sp = 0; sp <= 32; sp += 1) {
    const state = userState();
    state.sp = { ...state.sp, hp: sp, spd: sp };
    const { maxPct } = threatDamage(state, scenario);
    assert.equal(maxPct <= previous, true, `${sp} SP should not increase ${previous}%`);
    previous = maxPct;
  }
});

test("returns only frontier points whose tier is unreachable more cheaply", () => {
  const state = userState();
  const scenario = { threat, move: physicalMove };
  const points = bulkPoints(state, scenario);

  assert.equal(points.length > 0, true);
  assert.deepEqual(points.map(({ totalSp }) => totalSp), [...points.map(({ totalSp }) => totalSp)].sort((a, b) => a - b));
  for (const point of points) {
    const pointState = withBulk(state, point.hpSp, point.defSp, "def");
    const pointTier = threatDamage(pointState, scenario).koText;
    for (let hpSp = 0; hpSp <= 32; hpSp += 1) {
      for (let defSp = 0; defSp <= 32; defSp += 1) {
        if (hpSp + defSp >= point.totalSp) continue;
        const cheaperTier = threatDamage(withBulk(state, hpSp, defSp, "def"), scenario).koText;
        assert.equal(compareKoTiers(cheaperTier, pointTier) > 0, true);
      }
    }
  }
});

test("shows the cheapest spread that changes an OHKO into guaranteed survival", () => {
  const state = userState();
  const scenario = { threat, move: ohkoMove };
  const points = bulkPoints(state, scenario);

  assert.deepEqual(points, [{
    hpSp: 0,
    defSp: 23,
    totalSp: 23,
    fromKoText: "guaranteed OHKO",
    achieves: "survives 1 hit (guaranteed) · guaranteed 2HKO",
    koText: "guaranteed 2HKO",
    ko: { hits: 2, chance: 1 },
    maxPct: 99.4,
  }]);

  for (let hpSp = 0; hpSp <= 32; hpSp += 1) {
    for (let defSp = 0; defSp <= 32; defSp += 1) {
      if (hpSp + defSp >= points[0].totalSp) continue;
      assert.match(threatDamage(withBulk(state, hpSp, defSp, "def"), scenario).koText, /OHKO/);
    }
  }
});

test("never replaces already assigned defensive SP with a lower value", () => {
  const state = withBulk(userState(), 5, 7, "def");
  const points = bulkPoints(state, { threat, move: ohkoMove });

  assert.equal(points.length > 0, true);
  for (const point of points) {
    assert.equal(point.hpSp >= state.sp.hp, true);
    assert.equal(point.defSp >= state.sp.def, true);
    assert.equal(point.totalSp > state.sp.hp + state.sp.def, true);
  }
});

test("keeps supported matchups without a reachable bulk spread", () => {
  const state = userState();
  const matchups = bulkPointMatchups(state, [{
    ...threat,
    moves: [physicalMove, ohkoMove],
  }], { budget: 24 });

  assert.equal(matchups.length, 2);
  assert.deepEqual(
    matchups.find(({ scenario }) => scenario.move === ohkoMove).points.map(({ totalSp }) => totalSp),
    [23],
  );
  assert.deepEqual(
    matchups.find(({ scenario }) => scenario.move === physicalMove).points,
    [],
  );
});

test("passes the user's defensive item through to the damage engine", () => {
  const scenario = { threat, move: specialMove };
  const unvested = threatDamage(userState(), scenario);
  const vested = threatDamage(userState({ id: "assaultvest", name: "Assault Vest" }), scenario);

  assert.equal(vested.maxPct < unvested.maxPct, true);
});

test("uses the selected ambient field for threat damage and every bulk matchup", () => {
  const weatherThreat = { ...threat, moves: [weatherBall] };
  const scenario = { threat: weatherThreat, move: weatherBall };
  const sunnyField = createField({ weather: "SunnyDay" });
  const neutral = threatDamage(userState(), scenario);
  const sunny = threatDamage(userState(), { ...scenario, field: sunnyField });
  const [matchup] = bulkPointMatchups(userState(), [weatherThreat], {
    budget: 0,
    field: sunnyField,
  });

  assert.equal(sunny.maxPct > neutral.maxPct, true);
  assert.deepEqual(matchup.damage, sunny);
  assert.equal(matchup.scenario.field, sunnyField);
});

test("offers only bulk points that fit beside SP already in the other defence stat", () => {
  const heavyMove = { ...physicalMove, id: "heavyhit", name: "Heavy Hit", basePower: 250 };
  const scenario = { threat, move: heavyMove };
  const state = withBulk(userState(), 0, 30, "spd");
  const budget = availableBulkSpBudget(state.sp);

  // With an empty SpD the same threat has a reachable 62-SP frontier point.
  assert.deepEqual(
    bulkPoints(userState(), scenario, { budget }).map(({ totalSp }) => totalSp),
    [62],
  );
  // 30 SpD leaves only 36 SP for HP + Def, so that point must not be offered.
  assert.deepEqual(bulkPoints(state, scenario, { budget }), []);

  const midMove = { ...physicalMove, id: "midhit", name: "Mid Hit", basePower: 110 };
  assert.deepEqual(bulkPoints(state, { threat, move: midMove }, { budget }), []);
  assert.deepEqual(
    bulkPoints(withBulk(userState(), 0, 20, "spd"), { threat, move: midMove }, { budget })
      .map(({ hpSp, defSp, totalSp }) => [hpSp, defSp, totalSp]),
    [[6, 32, 38]],
  );
});

test("every offered bulk point is applicable within the builder SP budget", () => {
  const moves = [physicalMove, specialMove, ohkoMove,
    { ...physicalMove, id: "heavyhit", name: "Heavy Hit", basePower: 250 },
    { ...specialMove, id: "heavyvoice", name: "Heavy Voice", basePower: 200 }];
  const spreads = [
    { atk: 0, spa: 0, spe: 0, def: 0, spd: 0 },
    { atk: 0, spa: 0, spe: 0, def: 0, spd: 30 },
    { atk: 0, spa: 0, spe: 0, def: 24, spd: 0 },
    { atk: 10, spa: 0, spe: 20, def: 8, spd: 12 },
    { atk: 32, spa: 0, spe: 32, def: 0, spd: 2 },
  ];
  let offered = 0;
  for (const spread of spreads) {
    const state = { ...userState(), sp: { ...userState().sp, ...spread } };
    const budget = availableBulkSpBudget(state.sp);
    for (const move of moves) {
      const defenseStat = move.category === "Physical" ? "def" : "spd";
      for (const point of bulkPoints(state, { threat, move }, { budget })) {
        offered += 1;
        assert.equal(point.hpSp <= 32 && point.defSp <= 32, true);
        assert.equal(
          canApplySpTargets(state.sp, { hp: point.hpSp, [defenseStat]: point.defSp }),
          true,
          `${move.name} ${JSON.stringify(spread)} -> ${JSON.stringify(point)}`,
        );
      }
    }
  }
  assert.equal(offered > 0, true);
});

test("general bulk and joint coverage stay within the HP + Def + SpD budget", () => {
  const state = { ...userState(), sp: { ...userState().sp, atk: 20, spe: 20, spd: 10 } };
  const budget = availableBulkSpBudget(state.sp);
  const recommendation = generalBulkRecommendation(state, { budget });
  assert.equal(recommendation.sp.hp + recommendation.sp.def + recommendation.sp.spd, budget);
  assert.equal(canApplySpTargets(state.sp, recommendation.sp), true);

  const matchups = bulkPointMatchups(state, [{ ...threat, moves: [physicalMove, specialMove] }], {
    budget,
  });
  const coverage = bulkCoverage(state, matchups, { budget });
  if (Number.isFinite(coverage.requiredSp)) assert.equal(coverage.requiredSp <= budget, true);
});

function withBulk(state, hpSp, defenseSp, defenseStat) {
  return {
    ...state,
    sp: { ...state.sp, hp: hpSp, [defenseStat]: defenseSp },
  };
}

function withDefensiveSp(state, { hp = 0, def = 0, spd = 0 }) {
  return {
    ...state,
    sp: { ...state.sp, hp, def, spd },
  };
}

function coverageMatchup(move, koText) {
  const damage = { minPct: 10, maxPct: 20, koText };
  return {
    scenario: { threat, move },
    baselineDamage: damage,
    baselinePoints: [],
    damage,
    points: [],
    covered: false,
  };
}

function coverageGroup(id, originHits, requiredSp) {
  return {
    id,
    coverage: {
      status: Number.isFinite(requiredSp) ? "possible" : "unreachable",
      originHits,
      targetHits: Math.min(6, originHits + 1),
      currentHits: originHits,
      requiredSp,
    },
  };
}

function bruteForceRequiredSp(state, matchups, targetHits, budget) {
  for (let totalSp = 0; totalSp <= budget; totalSp += 1) {
    for (let hp = 0; hp <= 32; hp += 1) {
      for (let def = 0; def <= 32; def += 1) {
        const spd = totalSp - hp - def;
        if (spd < 0 || spd > 32) continue;
        const candidate = withDefensiveSp(state, { hp, def, spd });
        if (matchups.every(({ scenario }) =>
          koHitCount(threatDamage(candidate, scenario).koText) >= targetHits)) {
          return totalSp;
        }
      }
    }
  }
  return Infinity;
}

const fightingMove = {
  id: "brickbreak",
  name: "Brick Break",
  type: "Fighting",
  category: "Physical",
  basePower: 75,
  target: "normal",
};
const doubleFightingMove = {
  id: "doublekick",
  name: "Double Kick",
  type: "Fighting",
  category: "Physical",
  basePower: 30,
  multihit: 2,
  target: "normal",
};
const chopleBerry = { id: "chopleberry", name: "Chople Berry" };
const multiscale = { id: "multiscale", name: "Multiscale" };

function attackerSide() {
  return createSideState(attacker, {
    nature: "Hardy",
    sp: { hp: 0, atk: 32, def: 0, spa: 32, spd: 0, spe: 0 },
    ability: null,
    item: null,
    moves: [],
  });
}

// Every HP x defence cell of the coverage table, asked of the engine one cell at a time.
function engineCoverageTiers(state, scenario, defenseStat) {
  const baseline = zeroBulkState(state);
  return Array.from({ length: 33 }, (_, hpSp) => Array.from({ length: 33 }, (_, defSp) =>
    koHitCount(threatDamage(withBulk(baseline, hpSp, defSp, defenseStat), scenario))));
}

function tableRows(table) {
  return table.tiers.map((row) => [...row]);
}

for (const { name, state, scenario } of [
  { name: "no first-hit effect", state: userState(), scenario: { threat, move: fightingMove } },
  { name: "a resist berry", state: userState(chopleBerry), scenario: { threat, move: fightingMove } },
  {
    name: "a resist berry with Ripen",
    state: { ...userState(chopleBerry), ability: { id: "ripen", name: "Ripen" } },
    scenario: { threat, move: fightingMove },
  },
  { name: "Multiscale", state: { ...userState(), ability: multiscale }, scenario: { threat, move: physicalMove } },
  {
    name: "Multiscale against a two-hit move",
    state: { ...userState(), ability: multiscale },
    scenario: { threat, move: doubleFightingMove },
  },
  {
    name: "Sitrus Berry recovery",
    state: userState({ id: "sitrusberry", name: "Sitrus Berry" }),
    scenario: { threat, move: physicalMove },
  },
  {
    name: "Leftovers recovery",
    state: userState({ id: "leftovers", name: "Leftovers" }),
    scenario: { threat, move: specialMove },
  },
  {
    name: "Grassy Terrain recovery",
    state: userState(),
    scenario: { threat, move: physicalMove, field: createField({ terrain: "grassy" }) },
  },
]) {
  test(`coverage table matches the engine in every cell with ${name}`, () => {
    const table = bulkCoverageTable(state, { scenario });
    assert.deepEqual(tableRows(table), engineCoverageTiers(state, scenario, table.defenseStat));
  });
}

test("resist berry coverage counts the berry on the first hit only", () => {
  const state = userState(chopleBerry);
  const scenario = { threat, move: fightingMove };
  const table = bulkCoverageTable(state, { scenario });
  const unberried = bulkCoverageTable(userState(), { scenario });
  const first = calculateDamage({
    attacker: attacker,
    defender: defender,
    move: fightingMove,
    attackerState: attackerSide(),
    defenderState: { ...zeroBulkState(state), currentHpFraction: 1 },
    field: createField(),
  });
  assert.equal(first.distribution.at(-1).damage < first.repeatDistribution.at(-1).damage, true);
  // Halving every hit would at least double the hits; the berry only buys one hit at most.
  for (let hpSp = 0; hpSp <= 32; hpSp += 1) {
    for (let defSp = 0; defSp <= 32; defSp += 1) {
      assert.equal(table.tiers[hpSp][defSp] - unberried.tiers[hpSp][defSp] <= 1, true);
    }
  }
});

test("coverage SP with a resist berry matches a brute-force engine search", () => {
  const state = userState(chopleBerry);
  const budget = 40;
  const matchups = bulkPointMatchups(state, [{ ...threat, moves: [fightingMove, specialMove] }], { budget });
  const coverage = bulkCoverage(state, matchups, { budget });
  assert.equal(
    coverage.requiredSp,
    bruteForceRequiredSp(state, matchups, coverage.targetHits, budget),
  );
});

test("the engine reports later uses without first-hit effects and whether it heals between them", () => {
  const input = (defenderState) => ({
    attacker,
    defender,
    move: physicalMove,
    attackerState: attackerSide(),
    defenderState: { ...defenderState, currentHpFraction: 1 },
    field: createField(),
  });
  const plain = calculateDamage(input(userState()));
  assert.deepEqual(plain.repeatDistribution, plain.distribution);
  assert.equal(plain.recovers, false);

  const scaled = calculateDamage(input({ ...userState(), ability: multiscale }));
  assert.equal(scaled.distribution.at(-1).damage < scaled.repeatDistribution.at(-1).damage, true);
  assert.deepEqual(scaled.repeatDistribution, plain.distribution);

  assert.equal(calculateDamage(input(userState({ id: "leftovers", name: "Leftovers" }))).recovers, true);
});

test("KO helpers read the structured KO chances before the English text", () => {
  const damage = {
    koText: "guaranteed OHKO",
    ko: { hits: 3, chance: 0.25 },
  };
  assert.equal(koHitCount(damage), 3);
  assert.equal(koIsGuaranteed(damage), false);
  assert.equal(koHitCount({ koText: "no structured value", ko: { hits: null, chance: 0 } }), 6);
  assert.equal(koHitCount({ koText: "Unsupported", ko: null }), 0);
  assert.equal(compareKoTiers({ ko: { hits: 2, chance: 1 } }, { ko: { hits: 2, chance: 0.5 } }) > 0, true);
  assert.equal(compareKoTiers({ ko: { hits: 2, chance: 0.12341 } }, { ko: { hits: 2, chance: 0.12339 } }), 0);
  // Text-only summaries keep working.
  assert.equal(koHitCount({ koText: "12.5% chance to 3HKO" }), 3);
  assert.equal(koIsGuaranteed("guaranteed 2HKO"), true);
});

test("Sturdy surviving at full HP counts as the following hit, as the engine's chances say", () => {
  assert.deepEqual(firstKo({
    text: "survives with Sturdy at full HP",
    chances: [{ hits: 1, chance: 0 }, { hits: 2, chance: 1 }],
  }), { hits: 2, chance: 1 });
  assert.deepEqual(firstKo({ chances: [{ hits: 1, chance: 0 }] }), { hits: null, chance: 0 });
});

test("bulk points size SP against raw damage, ignoring the user's Focus Sash", () => {
  const sash = { id: "focussash", name: "Focus Sash" };
  const raw = threatDamage(userState(), { threat, move: ohkoMove });
  assert.match(raw.koText, /OHKO/);
  assert.deepEqual(threatDamage(userState(sash), { threat, move: ohkoMove }), raw);
  assert.deepEqual(
    bulkPoints(userState(sash), { threat, move: ohkoMove }),
    bulkPoints(userState(), { threat, move: ohkoMove }),
  );
});

test("explains an empty bulk-points list with the nearest survival tier", () => {
  const scenario = (move) => ({ threat, move, field: createField() });
  const withSp = (sp) => ({ ...userState(), sp: { ...userState().sp, ...sp } });

  // The next tier costs 38 SP, more than the 10 still free: name the spread and the gap.
  assert.deepEqual(bulkPoints(userState(), scenario(physicalMove), { budget: 10 }), []);
  assert.deepEqual(bulkPointsShortfall(userState(), scenario(physicalMove), { budget: 10 }), {
    reason: "overBudget",
    defenseStat: "def",
    hpSp: 6,
    defSp: 32,
    totalSp: 38,
    extraSp: 38,
    freeSp: 10,
    fromKoText: "guaranteed 2HKO",
    koText: "guaranteed 3HKO",
    maxPct: 49.7,
  });

  // Even 32 HP / 32 Def stays a 2HKO.
  const maxed = bulkPointsShortfall(withSp({ hp: 32, def: 32 }), scenario(ohkoMove), { budget: 66 });
  assert.equal(maxed.reason, "maxedOut");
  assert.equal(maxed.koText, "guaranteed 2HKO");

  // Five uses cannot KO: no higher tier exists.
  assert.equal(bulkPointsShortfall(withSp({ hp: 32, spd: 32 }), scenario(waterMove), { budget: 66 }).reason, "noKo");

  // A non-empty list needs no explanation.
  assert.equal(bulkPointsShortfall(userState(), scenario(physicalMove), { budget: 66 }), null);
});

test("HP-first bulk point reaches the same tier and leaves the most bulk on the other side", () => {
  for (const budget of [66, 40]) {
    const state = userState();
    const scenario = { threat, move: ohkoMove };
    const [point] = bulkPoints(state, scenario, { budget });
    const hpFirst = hpFirstBulkPoint(state, scenario, point, { budget });

    assert.ok(hpFirst, `budget ${budget}`);
    assert.ok(hpFirst.hpSp > point.hpSp);
    assert.ok(hpFirst.totalSp <= budget);
    assert.equal(hpFirst.extraSp, hpFirst.totalSp - point.totalSp);
    assert.equal(hpFirst.otherDefenseStat, "spd");
    assert.equal(hpFirst.otherSp, Math.min(32, budget - hpFirst.totalSp));
    const reached = threatDamage(withBulk(state, hpFirst.hpSp, hpFirst.defSp, "def"), scenario);
    assert.equal(compareKoTiers(reached, point) <= 0, true);
    assert.equal(reached.koText, hpFirst.koText);

    // Brute force: no split reaching the tier leaves more HP x SpD with the rest in SpD.
    const otherBulk = (hpSp, defSp) => {
      const spdSp = Math.min(32, budget - hpSp - defSp);
      const stats = withDefensiveSp(state, { hp: hpSp, def: defSp, spd: spdSp }).sp;
      return calculateStat({ base: defender.baseStats.hp, stat: "hp", sp: stats.hp, nature: "Hardy" }) *
        calculateStat({ base: defender.baseStats.spd, stat: "spd", sp: stats.spd, nature: "Hardy" });
    };
    const best = otherBulk(hpFirst.hpSp, hpFirst.defSp);
    for (let hpSp = 0; hpSp <= 32; hpSp += 1) {
      for (let defSp = 0; defSp <= 32 && hpSp + defSp <= budget; defSp += 1) {
        const damage = threatDamage(withBulk(state, hpSp, defSp, "def"), scenario);
        if (compareKoTiers(damage, point) > 0) continue;
        assert.ok(otherBulk(hpSp, defSp) <= best, `${hpSp}/${defSp} beats ${hpFirst.hpSp}/${hpFirst.defSp}`);
      }
    }
  }
});

test("HP-first bulk point is null when the fewest-SP spread already has the most HP", () => {
  const state = withBulk(userState(), 32, 0, "def");
  const scenario = { threat, move: physicalMove };
  for (const point of bulkPoints(state, scenario)) {
    assert.equal(hpFirstBulkPoint(state, scenario, point), null);
  }
  assert.equal(hpFirstBulkPoint(userState(), scenario, null), null);
});

test("HP-first bulk point checks every split when Sitrus Berry heals between hits", () => {
  // workhub R-20261218-01: healing makes the tier go up and down across the HP x Def grid, so a
  // staircase walk skipped 13 HP / 0 Def and offered 17 HP / 22 Def.
  const sitrus = { id: "sitrusberry", name: "Sitrus Berry" };
  const scenario = { threat, move: physicalMove };
  const cases = [
    { state: userState(sitrus), budget: 40 },
    { state: withDefensiveSp(userState(sitrus), { hp: 4, spd: 10 }), budget: 30 },
  ];
  for (const { state, budget } of cases) {
    const currentHp = state.sp.hp;
    const currentSpd = state.sp.spd;
    const freeSp = budget - currentSpd;
    const otherBulk = (hpSp, defSp) => {
      const spdSp = Math.min(32, currentSpd + freeSp - hpSp - defSp);
      return calculateStat({ base: defender.baseStats.hp, stat: "hp", sp: hpSp, nature: "Hardy" }) *
        calculateStat({ base: defender.baseStats.spd, stat: "spd", sp: spdSp, nature: "Hardy" });
    };
    for (const point of bulkPoints(state, scenario, { budget })) {
      let bestBulk = -1;
      let bestHp = -1;
      for (let hpSp = currentHp; hpSp <= 32; hpSp += 1) {
        for (let defSp = 0; defSp <= 32 && hpSp + defSp <= freeSp; defSp += 1) {
          const damage = threatDamage(withBulk(state, hpSp, defSp, "def"), scenario);
          if (compareKoTiers(damage, point) > 0) continue;
          const bulk = otherBulk(hpSp, defSp);
          if (bulk > bestBulk) {
            bestBulk = bulk;
            bestHp = hpSp;
          }
        }
      }
      const hpFirst = hpFirstBulkPoint(state, scenario, point, { budget });
      if (bestHp <= point.hpSp) continue;
      assert.ok(hpFirst, `${point.koText} at budget ${budget}`);
      assert.equal(otherBulk(hpFirst.hpSp, hpFirst.defSp), bestBulk, `${hpFirst.hpSp}/${hpFirst.defSp}`);
    }
  }

  const [point] = bulkPoints(userState(sitrus), scenario, { budget: 40 });
  const hpFirst = hpFirstBulkPoint(userState(sitrus), scenario, point, { budget: 40 });
  assert.deepEqual([point.hpSp, point.defSp, point.koText], [0, 9, "guaranteed 3HKO after Sitrus Berry recovery"]);
  assert.deepEqual([hpFirst.hpSp, hpFirst.defSp, hpFirst.totalSp], [13, 0, 13]);
});
