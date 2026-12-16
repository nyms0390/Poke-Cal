// Effect tags: hand-curated for Champions-legal abilities and held items, derived for moves (below), so tools can answer
// "abilities that trigger when hit" or "damage-boosting items" without reading every effect
// text. Showdown has no such categories; these were drafted from the Showdown event handlers each
// entry defines (onDamagingHit → on-hit, onModifySpe → speed, ...) and checked against the effect
// text. An entry can have several tags. Mega Stones and Berries are tagged from the catalog
// (`megaStone`, `isBerry`), and type-boosting items and resist Berries from the damage engine's own
// tables (src/engine/modifiers.js), so they are not listed here. test/effect-tags.test.js checks
// the damage tags against the engine's ability and item modifiers. Entries with no tag get `other`.
import { RESIST_BERRIES, TYPE_BOOSTING_ITEMS } from "../engine/modifiers.js";

export const ABILITY_TAG_DESCRIPTIONS = Object.freeze({
  "on-hit": "Activates when this Pokémon is hit by (or targeted with) a move",
  "on-attack": "Activates when this Pokémon hits or KOs with its own move",
  "switch-in": "Activates when this Pokémon enters the field",
  "switch-out": "Activates when this Pokémon leaves the field",
  "damage-boost": "Raises the damage of this Pokémon's (or its ally's) moves",
  "damage-reduction": "Lowers the damage this Pokémon (or its ally) takes",
  immunity: "Makes this Pokémon immune to some moves, types or effects",
  speed: "Changes Speed or turn order",
  priority: "Changes or blocks move priority",
  weather: "Sets weather or works with it",
  terrain: "Sets terrain or works with it",
  "stat-stage": "Changes, copies or blocks stat stages (any of the three below)",
  "stage-raise": "Raises or copies stat stages of this Pokémon or its ally",
  "stage-lower": "Lowers the stat stages of other Pokémon",
  "stage-guard": "Blocks, ignores, resets or reverses stat stage changes",
  status: "Inflicts, prevents, cures or benefits from status conditions",
  recovery: "Restores HP",
  item: "Interacts with held items",
  ally: "Helps or affects the ally in doubles",
  "type-change": "Changes a move's or this Pokémon's type",
  accuracy: "Changes accuracy or evasion",
  other: "None of the above",
});

export const ITEM_TAG_DESCRIPTIONS = Object.freeze({
  "mega-stone": "Lets the matching Pokémon Mega Evolve",
  berry: "A Berry, eaten when its condition is met",
  "resist-berry": "Berry that halves damage from one super-effective type",
  choice: "Choice item: boosts a stat but locks the holder into one move",
  "damage-boost": "Raises the damage of the holder's moves",
  "type-boost": "1.2× power for one type's moves",
  defensive: "Lowers damage taken or lets the holder survive a hit",
  "on-hit": "Activates when the holder is hit",
  recovery: "Restores HP",
  speed: "Changes Speed or turn order",
  "stat-stage": "Changes, copies or restores stat stages (either of the two below)",
  "stage-raise": "Raises or copies the holder's stat stages",
  "stage-guard": "Restores the holder's lowered stat stages",
  status: "Cures or inflicts status conditions",
  "field-extender": "Makes the holder's weather, terrain or screens last 8 turns",
  weather: "Works with weather",
  terrain: "Works with terrain",
  switching: "Forces or allows a switch",
  accuracy: "Changes accuracy",
  critical: "Raises the critical-hit ratio",
  other: "None of the above",
});

// `stat-stage` is added to every entry with a stage-raise, stage-lower or stage-guard tag.
const tagTable = (groups) => {
  const table = {};
  for (const [tag, ids] of Object.entries(groups)) {
    for (const id of ids.trim().split(/\s+/)) (table[id] ??= []).push(tag);
  }
  for (const tags of Object.values(table)) {
    const at = tags.findIndex((tag) => tag.startsWith("stage-"));
    if (at >= 0) tags.splice(at, 0, "stat-stage");
  }
  return Object.freeze(table);
};

export const ABILITY_TAGS = tagTable({
  "on-hit": `aftermath angerpoint berserk colorchange cursedbody cutecharm disguise dryskin eartheater effectspore
    electromorphosis emergencyexit flamebody flashfire gooey illusion innardsout justified lightningrod motordrive
    mummy pickpocket poisonpoint rattled roughskin sandspit sapsipper seedsower spicyspray stamina static
    stormdrain thermalexchange toxicdebris voltabsorb wanderingspirit waterabsorb watercompaction weakarmor`,
  "on-attack": "battlebond eelevate magician moxie poisontouch stench",
  "switch-in": `anticipation cloudnine commander costar curiousmedicine download drizzle drought electricsurge
    fairyaura forewarn frisk grassysurge hospitality imposter intimidate psychicsurge sandstream screencleaner
    slowstart snowwarning specialorder supersweetsyrup trace unnerve`,
  "switch-out": "naturalcure regenerator zerotohero",
  "damage-boost": `adaptability aerilate analytic blaze dragonize dragonsmaw fairyaura firemane flashfire guts
    hugepower hustle ironfist megalauncher megasol merciless minus overgrow parentalbond pixilate plus punkrock
    purepower reckless refrigerate rivalry sandforce sharpness sheerforce skilllink sniper solarpower stakeout
    steelyspirit strongjaw superluck supremeoverlord swarm technician torrent toughclaws toxicboost transistor
    waterbubble`,
  "damage-reduction": `auraguard battlearmor disguise filter fluffy friendguard furcoat grasspelt heatproof
    magicguard marvelscale multiscale punkrock purifyingsalt rockhead shellarmor solidrock sturdy thickfat
    waterbubble`,
  immunity: `armortail aromaveil bulletproof commander dryskin eartheater eelevate flashfire goodasgold innerfocus
    levitate lightningrod magicbounce motordrive oblivious overcoat owntempo queenlymajesty sapsipper shielddust
    soundproof stormdrain sturdy telepathy voltabsorb waterabsorb`,
  speed: `chlorophyll galewings motordrive prankster quickdraw quickfeet rattled sandrush slowstart slushrush
    speedboost stall steadfast surgesurfer swiftswim unburden weakarmor`,
  priority: "armortail galewings prankster queenlymajesty quickdraw stall",
  weather: `chlorophyll cloudnine drizzle drought dryskin forecast harvest hydration icebody leafguard megasol
    raindish sandforce sandrush sandspit sandstream sandveil slushrush snowcloak snowwarning solarpower swiftswim`,
  terrain: "electricsurge grassysurge grasspelt mimicry psychicsurge seedsower surgesurfer",
  "stage-raise": `angerpoint battlebond berserk competitive costar defiant download eelevate guarddog justified
    lightningrod moody motordrive moxie opportunist rattled sapsipper simple specialorder speedboost stamina steadfast
    stormdrain thermalexchange watercompaction weakarmor`,
  "stage-lower": "gooey intimidate mirrorarmor supersweetsyrup",
  "stage-guard": `bigpecks clearbody contrary curiousmedicine flowerveil guarddog hypercutter illuminate innerfocus
    keeneye mirrorarmor oblivious owntempo scrappy unaware whitesmoke`,
  status: `aromaveil corrosion cutecharm earlybird effectspore flamebody flowerveil guts healer hydration immunity
    insomnia leafguard limber magmaarmor marvelscale merciless naturalcure oblivious owntempo poisonheal poisonpoint
    poisontouch purifyingsalt quickfeet shedskin spicyspray static sweetveil synchronize thermalexchange toxicboost
    vitalspirit waterbubble waterveil`,
  recovery: "cheekpouch cudchew dryskin eartheater hospitality icebody poisonheal raindish regenerator voltabsorb waterabsorb",
  item: "cheekpouch cudchew gluttony harvest klutz magician pickpocket pickup ripen stickyhold symbiosis unburden unnerve",
  ally: `aromaveil armortail commander costar curiousmedicine flowerveil friendguard healer hospitality lightningrod
    minus plus queenlymajesty receiver steelyspirit stormdrain sweetveil symbiosis telepathy`,
  "type-change": "aerilate colorchange dragonize forecast libero liquidvoice mimicry pixilate protean refrigerate",
  accuracy: "compoundeyes hustle illuminate keeneye noguard sandveil snowcloak supersweetsyrup tangledfeet",
});

export const ITEM_TAGS = tagTable({
  choice: "choiceband choicescarf choicespecs",
  "damage-boost": "choiceband choicespecs expertbelt lifeorb lightball metronome muscleband normalgem wiseglasses",
  defensive: "airballoon assaultvest brightpowder electricseed focusband focussash grassyseed mistyseed psychicseed",
  "on-hit": "airballoon ejectbutton focusband focussash redcard rockyhelmet weaknesspolicy",
  recovery: "bigroot leftovers oranberry shellbell sitrusberry",
  speed: "adrenalineorb choicescarf ironball quickclaw",
  "stage-raise": "adrenalineorb electricseed grassyseed mirrorherb mistyseed psychicseed weaknesspolicy",
  "stage-guard": "whiteherb",
  status: "aspearberry cheriberry chestoberry flameorb lumberry mentalherb pechaberry persimberry rawstberry toxicorb",
  "field-extender": "damprock heatrock icyrock lightclay smoothrock terrainextender",
  weather: "damprock heatrock icyrock smoothrock",
  terrain: "electricseed grassyseed mistyseed psychicseed terrainextender",
  switching: "ejectbutton redcard shedshell",
  accuracy: "brightpowder widelens zoomlens",
  critical: "leek scopelens",
});

/** Tags for an ability catalog entry. */
export function abilityTags(entry) {
  return ABILITY_TAGS[entry?.id] ?? ["other"];
}

/** Tags for an item catalog entry; Mega Stones and Berries come from the catalog fields. */
export function itemTags(entry) {
  const id = entry?.id;
  const tags = [
    ...(entry?.megaStone ? ["mega-stone"] : []),
    ...(entry?.isBerry ? ["berry"] : []),
    ...(id in RESIST_BERRIES ? ["resist-berry", "defensive", "on-hit"] : []),
    ...(id in TYPE_BOOSTING_ITEMS ? ["type-boost", "damage-boost"] : []),
    ...(ITEM_TAGS[id] ?? []),
  ];
  return tags.length ? [...new Set(tags)] : ["other"];
}

// Move tags are derived from Showdown's move data (flags, targets, secondary effects, boosts),
// so new moves are tagged without curation. MOVE_TAG_OVERRIDES adds what the data only has in
// event handlers (e.g. Parting Shot's stat drops).
export const MOVE_TAG_DESCRIPTIONS = Object.freeze({
  priority: "Positive priority",
  spread: "Hits both foes or all adjacent Pokémon",
  contact: "Makes contact",
  sound: "Sound move",
  punch: "Punch move (Iron Fist)",
  bite: "Bite move (Strong Jaw)",
  slicing: "Slicing move (Sharpness)",
  pulse: "Pulse move (Mega Launcher)",
  bullet: "Ball or bomb move (Bulletproof)",
  wind: "Wind move (Wind Rider, Wind Power)",
  dance: "Dance move (Dancer)",
  powder: "Powder move (Grass types and Overcoat are immune)",
  protection: "Protects the user or its side (Protect, Wide Guard)",
  recoil: "User takes recoil, crash damage or faints",
  drain: "Heals the user by a share of the damage dealt",
  recovery: "Restores HP",
  "stat-stage": "Changes or resets stat stages (includes stage-raise and stage-lower)",
  "stage-raise": "Raises the user's or an ally's stat stages",
  "stage-lower": "Lowers the target's stat stages",
  "self-drop": "Lowers the user's own stat stages (Close Combat, Draco Meteor)",
  status: "Inflicts a status condition or confusion",
  flinch: "Can make the target flinch",
  "speed-control": "Changes Speed or turn order (Tailwind, Trick Room, Icy Wind)",
  weather: "Sets weather",
  terrain: "Sets terrain",
  field: "Sets a side or field condition (screens, Tailwind, hazards, Trick Room)",
  pivot: "User switches out after using it",
  "force-switch": "Forces the target to switch out",
  redirection: "Draws moves to the user (Follow Me, Rage Powder)",
  ally: "Targets the user's ally or side",
  "multi-hit": "Hits more than once",
  "high-crit": "Raised critical-hit ratio or always crits",
  ohko: "One-hit KO",
  "fixed-damage": "Fixed damage, ignoring stats",
  "two-turn": "Charges for a turn first",
  recharge: "User must recharge next turn",
  disruption: "Limits the target's move choices (Taunt, Encore, Disable)",
  trapping: "Stops the target from switching out",
  "ability-change": "Changes or suppresses an ability",
  "type-change": "Changes a Pokémon's type",
  item: "Swaps, removes or restores held items",
  other: "None of the above",
});

export const MOVE_TAG_OVERRIDES = Object.freeze({
  partingshot: ["stage-lower"],
  octolock: ["stage-lower", "trapping"],
  bellydrum: ["stage-raise"], stockpile: ["stage-raise"], stuffcheeks: ["stage-raise"], decorate: ["stage-raise", "ally"],
  tidyup: ["stage-raise", "speed-control"], psychup: ["stage-raise"],
  afteryou: ["speed-control", "ally"], quash: ["speed-control", "disruption"], speedswap: ["speed-control"], allyswitch: ["ally"],
  superfang: ["fixed-damage"], finalgambit: ["fixed-damage"], endeavor: ["fixed-damage"], ruination: ["fixed-damage"],
  taunt: ["disruption"], encore: ["disruption"], disable: ["disruption"], torment: ["disruption"], imprison: ["disruption"], spite: ["disruption"],
  block: ["trapping"], meanlook: ["trapping"], fairylock: ["trapping"],
  skillswap: ["ability-change"], roleplay: ["ability-change"], entrainment: ["ability-change"], simplebeam: ["ability-change"],
  worryseed: ["ability-change"], gastroacid: ["ability-change"], doodle: ["ability-change"],
  soak: ["type-change"], forestscurse: ["type-change"], trickortreat: ["type-change"], reflecttype: ["type-change"],
  conversion: ["type-change"], conversion2: ["type-change"], electrify: ["type-change"], magicpowder: ["type-change"],
  trick: ["item"], switcheroo: ["item"], recycle: ["item"], knockoff: ["item"], covet: ["item"], thief: ["item"], incinerate: ["item"],
  aquaring: ["recovery"], ingrain: ["recovery", "trapping"], painsplit: ["recovery"],
  substitute: ["protection"], defog: ["field"], courtchange: ["field"], haze: ["stat-stage"], clearsmog: ["stat-stage"],
  yawn: ["status"], attract: ["status"], triattack: ["status"],
  spiritshackle: ["trapping"], leechseed: ["drain"], focusenergy: ["high-crit"],
});

const FOE_TARGETS = new Set(["normal", "allAdjacentFoes", "allAdjacent", "any", "adjacentFoe", "randomNormal", "foeSide"]);
const ALLY_TARGETS = new Set(["adjacentAlly", "adjacentAllyOrSelf", "allies", "allySide"]);
const SELF_TARGETS = new Set(["self", "adjacentAllyOrSelf", "allies", "allySide"]);
const FLAG_TAGS = ["contact", "sound", "punch", "bite", "slicing", "pulse", "bullet", "wind", "dance", "powder"];

/** Tags for a move catalog entry, derived from its data. */
export function moveTags(move) {
  if (!move) return ["other"];
  const tags = new Set();
  const flags = move.flags ?? {};
  const secondaries = [...(move.secondary ? [move.secondary] : []), ...(move.secondaries ?? [])];
  const signs = (boosts) => Object.values(boosts ?? {});
  const selfBoosts = [
    ...(SELF_TARGETS.has(move.target) || ALLY_TARGETS.has(move.target) ? [move.boosts] : []),
    move.self?.boosts, move.selfBoost?.boosts, ...secondaries.map((effect) => effect.self?.boosts),
  ].filter(Boolean);
  const targetBoosts = [...(FOE_TARGETS.has(move.target) ? [move.boosts] : []), ...secondaries.map((effect) => effect.boosts)].filter(Boolean);
  const touchesSpeed = [...selfBoosts, ...targetBoosts].some((boosts) => "spe" in boosts);

  if ((move.priority ?? 0) > 0) tags.add("priority");
  if (move.target === "allAdjacent" || move.target === "allAdjacentFoes") tags.add("spread");
  for (const flag of FLAG_TAGS) if (flags[flag]) tags.add(flag);
  if (move.stallingMove || ["wideguard", "quickguard", "craftyshield", "matblock"].includes(move.sideCondition)) tags.add("protection");
  if (move.recoil || move.mindBlownRecoil || move.hasCrashDamage || move.selfdestruct) tags.add("recoil");
  if (move.drain) tags.add("drain");
  if (Array.isArray(move.heal) || (flags.heal && move.category === "Status")) tags.add("recovery");
  if (selfBoosts.some((boosts) => signs(boosts).some((value) => value > 0))) tags.add("stage-raise");
  if (targetBoosts.some((boosts) => signs(boosts).some((value) => value < 0))) tags.add("stage-lower");
  if (move.category !== "Status" && [move.self?.boosts, move.selfBoost?.boosts].some((boosts) => signs(boosts).some((value) => value < 0))) tags.add("self-drop");
  if (move.status || secondaries.some((effect) => effect.status || effect.volatileStatus === "confusion") || move.volatileStatus === "confusion") tags.add("status");
  if (secondaries.some((effect) => effect.volatileStatus === "flinch")) tags.add("flinch");
  if (touchesSpeed || move.sideCondition === "tailwind" || move.pseudoWeather === "trickroom") tags.add("speed-control");
  if (move.weather) tags.add("weather");
  if (move.terrain) tags.add("terrain");
  if ((move.sideCondition && !tags.has("protection")) || move.pseudoWeather) tags.add("field");
  if (move.selfSwitch) tags.add("pivot");
  if (move.volatileStatus === "partiallytrapped") tags.add("trapping");
  if (move.forceSwitch) tags.add("force-switch");
  if (["followme", "ragepowder", "spotlight"].includes(move.volatileStatus)) tags.add("redirection");
  if (ALLY_TARGETS.has(move.target) && !["allySide"].includes(move.target) || move.target === "allySide" && move.category === "Status" && !tags.has("protection") && !tags.has("field")) tags.add("ally");
  if (move.multihit) tags.add("multi-hit");
  if ((move.critRatio ?? 1) > 1 || move.willCrit) tags.add("high-crit");
  if (move.ohko) tags.add("ohko");
  if (move.category !== "Status" && (typeof move.damage === "number" || move.damage === "level")) tags.add("fixed-damage");
  if (flags.charge) tags.add("two-turn");
  if (flags.recharge) tags.add("recharge");
  for (const tag of MOVE_TAG_OVERRIDES[move.id] ?? []) tags.add(tag);
  if (tags.has("stage-raise") || tags.has("stage-lower")) tags.add("stat-stage");
  const ordered = Object.keys(MOVE_TAG_DESCRIPTIONS).filter((tag) => tags.has(tag));
  return ordered.length ? ordered : ["other"];
}
