// Hand-curated effect tags for Champions-legal abilities and held items, so tools can answer
// "abilities that trigger when hit" or "damage-boosting items" without reading every effect
// text. Showdown has no such categories; these were drafted from the Showdown event handlers each
// entry defines (onDamagingHit → on-hit, onModifySpe → speed, ...) and checked against the effect
// text. An entry can have several tags. Mega Stones and Berries are tagged from the catalog
// (`megaStone`, `isBerry`), so they are not listed here. Entries with no tag here get `other`.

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
  "stat-change": "Raises, lowers, copies or blocks stat stages",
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
  "stat-change": "Raises, copies or restores stat stages",
  status: "Cures or inflicts status conditions",
  "field-extender": "Makes the holder's weather, terrain or screens last 8 turns",
  weather: "Works with weather",
  terrain: "Works with terrain",
  switching: "Forces or allows a switch",
  accuracy: "Changes accuracy",
  critical: "Raises the critical-hit ratio",
  other: "None of the above",
});

const tagTable = (groups) => {
  const table = {};
  for (const [tag, ids] of Object.entries(groups)) {
    for (const id of ids.trim().split(/\s+/)) (table[id] ??= []).push(tag);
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
  "stat-change": `angerpoint battlebond berserk bigpecks clearbody competitive contrary costar curiousmedicine defiant
    download eelevate flowerveil gooey guarddog hypercutter illuminate innerfocus intimidate justified keeneye
    lightningrod mirrorarmor moody motordrive moxie oblivious opportunist owntempo rattled sapsipper scrappy simple
    specialorder speedboost stamina steadfast stormdrain supersweetsyrup thermalexchange unaware watercompaction
    weakarmor whitesmoke`,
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
  "resist-berry": `babiriberry chartiberry chilanberry chopleberry cobaberry colburberry habanberry kasibberry
    kebiaberry occaberry passhoberry payapaberry rindoberry roseliberry shucaberry tangaberry wacanberry yacheberry`,
  choice: "choiceband choicescarf choicespecs",
  "damage-boost": `blackbelt blackglasses charcoal choiceband choicespecs dragonfang expertbelt fairyfeather hardstone
    lifeorb lightball magnet metalcoat metronome miracleseed muscleband mysticwater nevermeltice normalgem poisonbarb
    sharpbeak silkscarf silverpowder softsand spelltag twistedspoon wiseglasses`,
  "type-boost": `blackbelt blackglasses charcoal dragonfang fairyfeather hardstone magnet metalcoat miracleseed
    mysticwater nevermeltice poisonbarb sharpbeak silkscarf silverpowder softsand spelltag twistedspoon`,
  defensive: `airballoon assaultvest babiriberry brightpowder chartiberry chilanberry chopleberry cobaberry colburberry
    electricseed focusband focussash grassyseed habanberry kasibberry kebiaberry mistyseed occaberry passhoberry
    payapaberry psychicseed rindoberry roseliberry shucaberry tangaberry wacanberry yacheberry`,
  "on-hit": `airballoon babiriberry chartiberry chilanberry chopleberry cobaberry colburberry ejectbutton focusband
    focussash habanberry kasibberry kebiaberry occaberry passhoberry payapaberry redcard rindoberry rockyhelmet
    roseliberry shucaberry tangaberry wacanberry weaknesspolicy yacheberry`,
  recovery: "bigroot leftovers oranberry shellbell sitrusberry",
  speed: "adrenalineorb choicescarf ironball quickclaw",
  "stat-change": "adrenalineorb electricseed grassyseed mirrorherb mistyseed psychicseed weaknesspolicy whiteherb",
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
  const tags = [...(entry?.megaStone ? ["mega-stone"] : []), ...(entry?.isBerry ? ["berry"] : []), ...(ITEM_TAGS[entry?.id] ?? [])];
  return tags.length ? [...new Set(tags)] : ["other"];
}
