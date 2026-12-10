// Corrected zh-TW effect text where the official in-game text is wrong for Pokémon Champions
// (docs/DECISIONS.md "Effect text follows the Champions mod"), or where PokeAPI has one text for
// several forms. Each entry is the official text with only the wrong part changed, in the games'
// own wording (大幅 for two stages). Add one only when the Champions mod changes something the
// official text states; a changed chance the text never gives a number for ("有時") still reads
// right and needs none. Keyed by catalog id.
export const ZH_EFFECT_TEXT_OVERRIDES = {
  moves: {
    // Champions: no freeze chance.
    freezedry: "急速冷凍對手。對水屬性寶可夢也是效果絕佳。",
    // Champions: Sp. Atk −2 (official: −1).
    makeitrain: "撒出大量硬幣進行攻擊。自己的特攻會大幅降低。戰鬥後還可以得到錢。",
    // Champions: the hit count resets when the user switches out.
    ragefist: "將憤怒化為能量進行攻擊。受到的攻擊次數越多，招式的威力越大。交換下場後次數會重新計算。",
    // Champions: Speed −2 (official: −1).
    toxicthread: "將混有毒的絲吐向對手。使其中毒，進而大幅降低對手的速度。",
  },
  abilities: {
    // PokeAPI's one Embody Aspect text is the Cornerstone Mask's (Defense); the other masks.
    embodyaspecthearthflame: "將回憶映於心中，使火灶面具發出光輝，提高自己的攻擊。",
    embodyaspectteal: "將回憶映於心中，使碧草面具發出光輝，提高自己的速度。",
    embodyaspectwellspring: "將回憶映於心中，使水井面具發出光輝，提高自己的特防。",
    // Champions: moves also ignore Substitute.
    stalwart: "能無視具有吸引對手招式效果的特性或招式的影響，還可穿透替身進行攻擊。",
    // Champions: hits through protection deal 1/4 damage.
    unseenfist: "只要是接觸到對手的招式，就可以無視對手的防守效果進行攻擊，但傷害會變為4分之1。",
  },
  items: {},
};
