# Translation decisions

## 2026-10-12

- Decision: Proper nouns (Pokémon, move, ability, item names and other catalog-sourced game names) keep their existing localized catalog form; UI copy around them is polished.
- Context: Owner request for the zh-TW polish pass.
- Locale: zh-TW
- Status: approved

- Decision: "set" = 配置 everywhere; the Builder page name 配招構築 is unchanged.
- Context: Previously split between 配招 and 配置.
- Locale: zh-TW
- Status: approved

- Decision: Speed presets — Max (+Spe, 32 SP) = 極速; Fast (neutral, 32 SP) = 滿速; Neutral (0 SP) = 無投資; Slow (-Spe, 0 SP) = 0速 (changed from 最慢 by owner, 2026-10-12).
- Context: Owner decision during setup.
- Locale: zh-TW
- Status: approved

- Decision: Rotom forms use their official full names (加熱洛托姆, 清洗洛托姆, 結冰洛托姆, 旋轉洛托姆, 切割洛托姆) via zh-tw-name-overrides.js, without a form suffix.
- Context: Owner request; PokeAPI only lists 洛托姆 for every form.
- Locale: zh-TW
- Status: approved

## 2026-10-27

- Decision: The per-move "1 target" toggle for spread moves = 單體 (as opposed to 範圍).
- Context: New Battle / set editor control that skips the doubles spread modifier.
- Locale: zh-TW
- Status: approved

## 2026-12-10

- Decision: Battle's sides are 我方 / 對手 on both views (1v1 used 攻擊方 / 防守方), matching the 2v2 view's existing "Your side" / "Their side"; "Edit set" = 編輯配置 for both sides' dialogs.
- Context: Owner asked to align Battle's 1v1 and 2v2 layouts and to call the attacker "your side".
- Locale: zh-TW
- Status: approved

## 2026-12-27

- Decision: The four nav destinations are 計算 (Calc), 我的隊伍 (My team), 圖鑑 (Dex) and 賽事 (Meta). Their views reuse the existing page names (配招構築, 速度線, 對位分析, 比較配置, 招式); the two new view names are 隊伍 (Team) and 寶可夢 (Pokémon).
- Context: Four-destination navigation. The wording is Claude's proposal; the owner chose the structure and has not yet reviewed these labels.
- Locale: zh-TW
- Status: proposed

- Decision: Saved teams (other players' teams, Meta's second view) = 已儲存隊伍; a tournament team's "Save team" = 儲存隊伍; "Copy to My teams" = 複製到我的隊伍; the Meta views are 賽事隊伍 (Tournament teams) and 已儲存隊伍 (Saved teams).
- Context: New Saved teams view from the four-destination nav. First guess by Claude, not yet seen by the owner.
- Locale: zh-TW
- Status: proposed

- Decision: Items page (Dex > Items) = 道具 (also the Dex capsule view `nav.viewItems`), catalog title 道具圖鑑; category filter and column 分類 (all: 所有道具) using the MCP item effect tags: 超級石, 樹果, 減傷樹果 (resist Berry), 講究道具 (Choice), 提升傷害, 屬性強化 (type boost), 防禦, 受擊發動 (on hit; was 受到攻擊時, owner found it awkward), 回復, 速度, 能力變化 (stat stages), 提升能力, 復原能力 (restores lowered stats), 異常狀態, 延長場地 (field extender), 天氣, 場地, 替換, 命中, 擊中要害, 其他; usage column 使用率.
- Context: New Items page in the four-destination navigation regroup; follows 招式 / 招式圖鑑 on the Moves page.
- Locale: zh-TW
- Status: approved (owner, 2026-12-28)

- Decision: Battle's team strip rows = 我方隊伍 (Your team) and 對手隊伍 (Their team); their short buttons = 儲存 (Save) and 管理 (Manage).
- Context: One team row per side in Battle's strip (Saved teams for Their side). Claude's wording, not yet seen by the owner.
- Locale: zh-TW
- Status: proposed

- Decision: Icon buttons take their existing zh-TW labels as name and tooltip (交換雙方, 複製連結, 全部重設, 編輯配置, 編輯, 移除, 刪除, 搜尋隊伍, 清除搜尋, 複製); Battle's Manage gear reads 管理隊伍 (was the short 管理), and the saved-set trash in the set editor reads 刪除已存配置 (new, after 已存配置).
- Context: Common actions became icon buttons (docs/DECISIONS.md, 2026-12-28). Claude's wording for the one new string, not yet seen by the owner.
- Locale: zh-TW
- Status: proposed

- Decision: Battle's empty team list option = 無隊伍 (No team), in place of 還沒有儲存的隊伍。 in the list only; the Save disk takes 將我方存入隊伍 / 將對手存成新隊伍 as its name and tooltip, and the short 儲存 label is gone.
- Context: Owner found the list text and the long Save label too long (2026-12-28). Claude's wording, not yet seen by the owner.
- Locale: zh-TW
- Status: proposed
