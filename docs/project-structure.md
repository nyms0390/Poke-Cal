# Project structure

File layout of the repo. AGENTS.md "Architecture" explains the layers and how the pages share state; this file is the map.

```
PokéCal/
├── index.html                 # Lookup page (loads src/ui/lookup-page.js)
├── moves.html                 # Move catalog (loads src/ui/moves-page.js)
├── items.html                 # Item catalog (loads src/ui/items-page.js)
├── battle.html                # Battle calculator page (loads src/ui/battle-page.js)
├── battle-2v2.html            # 2v2 calculator, Battle's second view (loads src/ui/battle-2v2-page.js)
├── builder.html               # SP builder (loads src/ui/builder-page.js)
├── matchups.html              # Matchup overview (loads src/ui/matchups-page.js)
├── compare.html               # Set comparison (loads src/ui/compare-page.js)
├── speed.html                 # Speed tiers (loads src/ui/speed-page.js)
├── teams.html                 # Tournament teams (loads src/ui/teams-page.js)
├── my-teams.html              # Your saved teams (loads src/ui/my-teams-page.js)
├── saved-teams.html           # Other players' saved teams (same controller, own list)
├── manifest.webmanifest       # Offline app manifest (icons in public/app/)
├── src/
│   ├── identifiers.js          # Shared Showdown-style identifier normalization
│   ├── i18n.js                 # Locale state and translation helpers
│   ├── i18n-formatters.js      # Localized domain result formatting
│   ├── locales/                # English and Traditional Chinese messages
│   ├── engine/                 # Pure battle math — no DOM, no fetch
│   │   ├── constants.js        # LEVEL, STAT_KEYS
│   │   ├── natures.js          # NATURES table + natureMultiplier/natureOptionLabel
│   │   ├── type-chart.js       # TYPE_EFFECTIVENESS + typeEffectiveness()
│   │   ├── stats.js            # calculateStat, applyStage, totalBaseStats
│   │   ├── field.js            # createField() — weather/terrain/room/side conditions
│   │   ├── move-effects.js     # registry: moveId -> {basePower, moveType, hits, ...}
│   │   ├── modifiers.js        # registries: ability/item -> modifier producers
│   │   ├── damage.js           # the damage pipeline (orchestration only)
│   │   ├── ko-chance.js        # Repeated-hit KO probabilities
│   │   ├── result-text.js      # Pure damage-result summaries
│   │   ├── speed.js            # Speed calculation (Tailwind, paralysis, items, ...)
│   │   └── battle-order.js     # Move order (priority, Speed, Trick Room)
│   ├── data/                   # loading, parsing, usage
│   │   ├── data.js              # Data loading helpers (fetches public/web/*.json)
│   │   ├── web-catalogs.js      # Pure slim browser-catalog derivation (Champions selection)
│   │   ├── catalog-validation.js # Pure catalog metrics, minimums, and max-shrink checks
│   │   ├── catalog.js           # Catalog search/sort helpers
│   │   ├── effect-tags.js       # Hand-curated ability/item effect tags (on-hit, damage-boost, …) for the MCP
│   │   ├── pokemon.js           # Species helpers
│   │   ├── pokemon-art.js       # Catalog id → PokeAPI HOME render file (large sprite slots)
│   │   ├── showdown-data.js     # Pokémon Showdown export parsing
│   │   ├── champions-data.js    # Champions mod overlay (legality, learnsets, balance)
│   │   ├── limitless-data.js    # Limitless Champions usage building/merging
│   │   ├── limitless-teams.js   # Limitless tournament-team archive building/loading
│   │   ├── victory-road-teams.js # Victory Road event/paste parsing, archive building, merge with Limitless
│   │   ├── smogon-data.js       # Smogon ladder stats parsing (SP spreads)
│   │   ├── ncp-data.js          # NCP curated Champions set parsing/merging
│   │   ├── active-set.js        # Cross-page active-set persistence
│   │   ├── saved-sets.js        # Named saved-set persistence
│   │   ├── storage-store.js     # Versioned localStorage store shared by every persisted setting
│   │   ├── set-paste.js         # PokéCal/Showdown set import and export
│   │   ├── usage-defaults.js    # Default move/item/ability seeding from usage
│   │   ├── threats.js           # Usage-backed threat sets and SP presets
│   │   ├── matchups.js          # One-on-one KO race, observed opposing sets, Trick Room team shares
│   │   ├── matchup-analysis.js  # Matchups page analysis: rank, race, summarize, group
│   │   ├── uncommon-sets.js     # Fewest-rare-choice theory sets that beat a set
│   │   ├── niche-threats.js     # Rarely used Pokémon: harshest theory sets, grouped by pattern
│   │   ├── threat-preferences.js # Persisted opponent-count preferences
│   │   ├── speed-line.js        # Pure Speed-tier rows and breakpoints
│   │   ├── bulk-points.js       # Defensive SP frontier search
│   │   └── break-points.js      # Offensive SP breakpoint search
│   ├── ui/                     # DOM only — build inputs for the engine, render outputs
│   │   ├── components.js        # Shared DOM factories (search results, SP/stage inputs, STAT_LABELS)
│   │   ├── bootstrap.js         # Shared page init / catalog loading / usage ranking
│   │   ├── battle-results.js    # Battle-result expansion helpers
│   │   ├── builder-focus.js     # Builder card focus restoration
│   │   ├── field-controls.js    # Shared environment and side-condition controls
│   │   ├── field-state.js       # Pure field-control state updates
│   │   ├── live-update.js       # Shared immediate/deferred UI updates
│   │   ├── battle-state.js      # Pure battle-page state helpers (no DOM)
│   │   ├── builder-state.js     # Pure builder state and final stats
│   │   ├── lookup-page.js       # Lookup page controller
│   │   ├── moves-page.js        # Move catalog controller
│   │   ├── items-page.js        # Item catalog controller
│   │   ├── battle-page.js       # Battle calculator page controller
│   │   ├── battle-2v2-page.js   # 2v2 calculator controller (pure parts in battle-2v2-state.js)
│   │   ├── builder-page.js      # SP builder controller
│   │   ├── matchups-page.js     # Matchups page controller
│   │   ├── speed-page.js        # Speed tiers controller
│   │   └── teams-page.js        # Tournament-team browser controller
│   └── styles.css              # Shared styles
├── public/                    # Generated full catalogs plus Limitless tournament teams (MCP, scripts, skills)
│   ├── web/                   # Generated slim, minified browser catalogs (npm run build-web-catalogs)
│   ├── mcp-catalogs/          # Generated minified MCP Worker catalogs, every entry (npm run build-web-catalogs)
│   └── icons/                 # Type and move-category icons
├── scripts/
│   ├── lib/sync-utils.mjs                  # Shared sync CLI/JSON utilities and timeout/retry fetch helper
│   ├── lib/showdown-pin.mjs                # Read/validate/write the Showdown commit pin
│   ├── showdown-pin.json                  # Pinned smogon/pokemon-showdown commit used by sync-data
│   ├── bump-showdown-pin.mjs              # Move the pin to the latest Showdown master (npm run bump-showdown)
│   ├── showdown-pin-diff.mjs              # Plain-English Champions change summary for a pin bump PR
│   ├── sync-pokemon-data.mjs              # Regenerate public/*.json from Showdown (+ Champions mod) + PokeAPI
│   ├── sync-limitless-champions-usage.mjs # Overlay usage and build the team archive
│   ├── sync-champions-spreads.mjs         # Overlay Smogon ladder SP spreads
│   ├── sync-ncp-spreads.mjs               # Overlay NCP curated Champions sets
│   ├── build-web-catalogs.mjs             # Derive public/web/*.json and public/mcp-catalogs/*.json from public/*.json
│   ├── validate-data.mjs                  # Validate catalogs (minimums, --baseline shrink check)
│   ├── stage-site.mjs                     # Stage the GitHub Pages site into _site/ (writes sw.js from src/service-worker.js)
│   └── serve.mjs                          # Static file server (127.0.0.1:4173)
├── test/                      # Node built-in test runner suites (node --test)
├── .github/workflows/pages.yml # Tests, deploys _site/ to GitHub Pages and mcp/ to Cloudflare
├── .github/workflows/update-data.yml # Weekly sync (read-only job) + commit/deploy job
├── .github/workflows/bump-showdown.yml # Weekly self-merging "Bump Showdown pin" pull request
├── .github/workflows/audit.yml # npm audit gate for mcp/ (dependency changes + weekly)
├── .github/dependabot.yml      # Weekly updates for the SHA-pinned GitHub Actions and mcp/ npm deps
└── docs/                       # DECISIONS.md (owner decisions), ui-quality-workflow.md, ROADMAP.md (historical July 2026 plan), move-conditions.md
```

## Architecture notes

How the pages share layout, editors and state. AGENTS.md points here.

- Thirteen static HTML entry points: `index.html` -> `src/ui/lookup-page.js` (lookup), `moves.html` -> `src/ui/moves-page.js` (move catalog), `items.html` -> `src/ui/items-page.js` (held item catalog: category filter and chips from the item effect tags in `src/data/effect-tags.js`, Limitless usage share, effect text; filter and sort helpers `filterItems`/`sortItems` in `src/data/catalog.js`), `battle.html` -> `src/ui/battle-page.js` (calculator), `battle-2v2.html` -> `src/ui/battle-2v2-page.js` (one doubles turn, Battle's second view the 2v2 view of Calc in the header), `builder.html` -> `src/ui/builder-page.js` (SP bulk/break points), `matchups.html` -> `src/ui/matchups-page.js` (one-on-one KO race against top usage, laid out as a sticky set sidebar plus "Common sets" / "Beyond the usual sets" tabs, with one results list filtered by outcome and opponent search, and the turn grid in the overview card under the KO race chart; analysis in `src/data/matchup-analysis.js`, rare-choice theory sets in `src/data/uncommon-sets.js`, rarely used Pokémon in `src/data/niche-threats.js`), `compare.html` -> `src/ui/compare-page.js` (set comparison, the second Matchups view: both pages put an Overview | Compare sets `.view-switch` under their title and intro and keep Matchups current in the nav; up to six variants of one Pokémon's set raced against the same opponents; the pinned variant is the baseline and mirrors the shared active set, comparisons are stored per Pokémon in `pokecal.compare-sets.v1`, and the pure state, diff and storage helpers are in `src/data/set-comparison.js`), `speed.html` -> `src/ui/speed-page.js` (Speed tiers), `teams.html` -> `src/ui/teams-page.js` (tournament teams), and `my-teams.html` -> `src/ui/my-teams-page.js` (the user's own teams, the second Teams view behind a Tournament teams | My teams `.view-switch`; teams live in browser storage under `pokecal.my-teams.v1` as Showdown pastes, with the pure store and paste helpers in `src/data/my-teams.js` and shared rows and sprites in `src/ui/my-teams-ui.js`; Battle's team strip has a row per side, each offering My teams and Saved teams (your side starts on My teams, theirs on Saved teams), and loads a member into that row's side or saves the side back, Teams saves a tournament team to Saved teams), `saved-teams.html` -> `src/ui/my-teams-page.js` again (other players' teams, the Saved teams view of Meta: the workspace's `data-team-list="saved"` switches the store to `pokecal.saved-teams.v1`, adds Copy to My teams, and its Open in Battle puts the team in Battle's Their team row), and `accuracy.html` -> `src/ui/accuracy-page.js` (the public accuracy record, linked from Battle's footer). Every page also loads `src/ui/offline-app.js`, which registers the offline app's service worker (`src/service-worker.js`, staged as `sw.js`) and shows its one-line notices under the header. All share `src/styles.css` and load the slim catalogs from `public/web/*.json` (`src/data/data.js`, `src/data/limitless-teams.js`, `src/data/victory-road-teams.js`). The full `public/*.json` catalogs are for scripts and `.agents/skills/poke-strategy`; the MCP Worker (`mcp/`, assets from `../public`) loads the minified `public/mcp-catalogs/*.json`.
- Shared workspace: Lookup, Moves, Builder, Matchups, Speed, and Teams use the Matchups layout from the "Shared workspace" section of `src/styles.css` (`.workspace` with `.workspace-intro` for the page title, `.workspace-sidebar` for inputs and `.workspace-content` for results; Lookup puts its search list in the sidebar and its selected Pokémon in the title role). Moves and Teams keep their filters in the sidebar. Battle uses a full-width `.battle-workspace` ("Battle: paired workspace" in `src/styles.css`, after `docs/design-references/battle-calculator-concept.html`) with paired Your side / Their side cards (`renderSetPreview` fills the `#<side>-*-preview` slots and moves the type badges into each summary card), a shared field strip (`#field-conditions-preview` chips), and full-width damage results in Your side / Their side columns (`battle.damageDirection` is each column's accessible name), switched by tabs on phones like the 2v2 view. `.workspace-content` is the `workspace` size container, so narrow results columns (tablets) reuse the single-column layouts on the other routes.
- Set editor: Builder and Matchups build their "Your set" sidebar with the same `mountSetEditor` from `src/ui/set-editor.js` (Pokémon search with sprite, nature, ability/item/status, the Stat / Base / SP / Stage / Final table with the 66 SP meter, and four move slots: type mark, move search, crit toggle and move conditions). The page owns the state: the editor reports applyControl-shaped controls through `onControl` and redraws from `getSetup()` (Builder stages edits until "Apply spread"; Matchups applies them at once). Its styles are the "Shared set editor" section of `src/styles.css`. Speed Tiers keeps its own controls but uses the same slot markup and classes in its "Your set" panel (sprite + Pokémon search, nature, ability / Speed item pair, and the Spe row of the stat table), and its opponent filters share Builder's "Test against" two-column grid; keep those slots in step when the editor changes (pinned in `test/ui.test.js`). Matchups races your stat stages, status, crit toggles and move conditions (`matchupSetFromSide` → `moveSettings`, aligned with `moves`); opponents never assume a crit.
- Shared active set: Lookup, Battle (attacker), Speed Tiers, Builder, Matchups and Compare sets (its baseline) share one set in localStorage (`pokecal.active-set.v1`, `src/data/active-set.js`); `?pokemon=` only names the Pokémon. Speed Tiers owns nature, Speed SP, ability and item and keeps the other SP as stored (it does not enforce the 66 SP total, by design). `watchActiveSet` (`src/ui/active-set-sync.js`) keeps pages current: Speed Tiers, Builder, Matchups and Compare sets re-read the set on a back/forward-cache restore, on another tab's write (deferred while hidden) and when shown, and apply it via `planActiveSetRefresh` (the shared set wins over Builder's unapplied draft). Battle keeps its own team copies, so it takes a pending hand-off only on load or a back/forward-cache restore, never from another tab; a hand-off for a Pokémon already on the attacker team updates that member with the shared set unless the set is just that Pokémon's defaults (a fresh pick on Lookup or Speed Tiers), which keeps the member's edits (`incomingSetUpdatesMember`). Shared team panel (`src/ui/team-panel.js`, pure helpers in `src/data/team-sets.js`): Builder, Speed Tiers and Matchups mount `mountTeamPanel` with a toggle host (the "Your set" heading: the working team's name, which hides or shows the row, `pokecal.team-row.v1`), a menu host (the Pokémon row gains the "⋯" set menu, a popover with team switch, saved sets from `pokecal.sets.v1`, Save set as…, Add to team and Manage teams), the row host (member sprites plus the edited line with Save to team and Revert, inserted after the Pokémon row) and a phone host (a second row under the summary card). A tap loads the member through the page's `loadSet`, which writes the active set and calls the page's refresh. Membership is by species and the state is derived by `teamSetStatus`, which compares builds through the paste round trip (`sameBuild`), so move conditions and gaps a paste can't hold never count as edits. Nature fields in the shared editor and Speed Tiers use `natureOptionGroups` (names grouped by raised stat) with `localizedNatureEffect` beside the label. Battle's strip marks edited members with the same dot. Nav order follows the tuning flow: Lookup, Moves, Battle, Speed Tiers, Builder, Matchups, Teams.
- Set sheet: `src/ui/set-sheet.js` (`mountSetSheet`, `mountSheetBar`, `SHEET_MEDIA_QUERY` = 720px, kept in step with the "Set sheet" section of `src/styles.css`) moves an editor element into a modal `<dialog>` and renders a summary card. Matchups, Builder (closing the sheet applies staged setup edits), and Speed Tiers use bottom sheets at phone widths with an inline desktop editor. Battle uses the same original attacker, defender, and field editors in centered dialogs on desktop and bottom sheets on phones, keeping their summaries visible in the paired workspace; Compare sets opens its one editor the same way from "Edit full set" (both add `.editor-dialog`). Moves and Teams keep their filters inline on phones.
