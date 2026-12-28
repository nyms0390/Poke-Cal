# PokéCal design system

PokéCal is a frequently used competitive Pokémon analysis tool. The interface should make it quick to find Pokémon and moves, edit battle inputs, compare numerical results, identify SP targets, read Speed rankings, and inspect tournament teams.

This file holds the general rules. Page-specific layouts (Battle's 1v1/2v2 frame, Compare sets, My teams, the team panel, the Accuracy page) are owner decisions recorded in [docs/DECISIONS.md](docs/DECISIONS.md); they are the current best choice, not fixed, so change them when something better turns up and update the entry. How to verify UI work is in [docs/ui-quality-workflow.md](docs/ui-quality-workflow.md).

## Product character

The visual direction is calm, precise, compact, readable, and consistent. Every route shares the slim brand and navigation header, white working surfaces, quiet dividers, and sparse elevation. Deep teal marks interaction; Pokémon sprites, type colors, move-category marks, and aligned battle data provide the domain character. Avoid generic dashboard styling, decorative gradients, glow, and ornamental icon tiles.

PokéCal uses the system font stack declared in `src/styles.css`. Do not add downloaded or proprietary fonts.

## Tokens and roles

`src/styles.css` is the source of truth for tokens. Deep teal (`--accent`, `--accent-dark`, `--accent-soft`, `--accent-ring`) marks the active page, selected state, focus, primary actions, and emphasized results. It does not replace semantic colors for success, warning, danger, raised/lowered stats, Pokémon types, move categories, or Speed presets. Every selected state uses one style: a `--surface-tint` fill, `--accent-dark` text at weight 700 and a 1px teal edge (segmented switches, filter chips, toggles, move and target picks, menu items, list cards); underlined tabs carry the same text with a teal underline instead of the fill. Selected options stay teal whatever they mean; an outcome color on a selected option would make the color mean two things. Hover uses `--accent-soft` without the bold or the edge. KO results use one pill set on both Battle views (danger for a sure KO, warning for a chance, grey otherwise).

Use `--ink` for primary text, `--muted` for supporting text, and `--subtle` only when it still meets ordinary-text contrast. Use `--canvas`, `--surface`, `--surface-soft`, and `--surface-tint` to distinguish the page, working areas, grouped controls, and selected rows. Use a border or the soft shadow for depth, not both on the same wrapper.

Large areas of type or outcome color (set-card stripes, damage bars, the KO race strip) use `--quiet-fill`, one step below full saturation, so they stay quieter than deep teal. Text, small badges and KO pills keep full color.

Spacing mostly follows 4, 8, 12, 16, 24, 32 and 48px steps, with optical adjustments where controls or table rules need them. Controls use an 8px radius, cards 12px, and badges or compact chips may be pills. Inside a rounded group that clips its children (a segmented switch), the end options take the group's inner radius (its radius less its border) so a selected option's teal edge is not cut off at the corners. Standard controls are 40px high; frequent touch targets should reach about 44px, while dense numeric cells may stay compact when the surrounding row gives a usable target.

## Typography and data

Page titles are the strongest type role; section titles, field labels, primary values, supporting text and metadata step down from them. Field labels and table headers use sentence case; the small uppercase voice is for compact metadata. Source attribution is plain muted text.

### Type roles

Headings and text take their size from a role token in `src/styles.css` (`--type-*`), chosen by the element's place in the page rather than how big it should look. A heading inside a titled section uses the next role down. `npm run lint:design` flags raw `--text-*` steps and literal sizes; older exceptions sit in its shrink-only baseline.

| Role | Token | Size | Weight | Use |
|---|---|---|---|---|
| Page title | `--type-page-title` | 1.4–1.8rem (fluid) | 700 | One `h1` per route (`.workspace-intro h1`, Battle and Compare heads) |
| Intro | `--type-intro` | 0.95rem | 400, muted | The sentence under the page title (`.intro`) |
| Section title | `--type-section-title` | 1.25rem | 700 | Top-level cards and sections: `.panel-heading` titles, `.lookup-section-heading h2`, sidebar titles, set editor, the Pokémon name on Battle's set cards, Matchups and Compare card titles |
| Subsection title | `--type-subsection-title` | 1.05rem | 700 | Headings inside a titled section: Lookup's panels under Battle profile and Build details, set editor Moves, the Matchups turn grid, the damage range on Battle's result cards |
| Label | `--type-label` | 0.85rem | 500 | Field labels and legends; Battle's Your side / Their side group labels (600, muted) |
| Supporting | `--type-supporting` | 0.85rem | 400, muted | A sentence describing a section beside or under its title |
| Meta | `--type-meta` | 0.85rem | 600, muted, tabular | Counts and summaries beside a heading (`.panel-heading strong`), secondary row facts |
| Caption | `--type-caption` | 0.7rem | 600, muted | Labels inside dense summaries (Battle set-card facts and Moves) and the compact uppercase voice: stat abbreviations, BST, tiny badges |

Display-size figures may use literal sizes: Lookup's selected Pokémon name and its base-stat and BST values (the list lives in `scripts/lib/design-lint.mjs`). A new element that seems to need another size usually fits an existing role. `test/ui.test.js` pins the shared heading selectors to their roles.

Use tabular numerals for stats, percentages, counts, damage ranges, Speed values and aligned numeric columns. Use an em dash for unavailable values and keep units such as `%`, `SP`, `EV` and multipliers explicit. Semantic colors keep their meanings and also need text or another non-color cue.

## Copy and labels

Avoid unnecessary secondary labels and descriptions. Let the layout do the explaining. Grouping, headings, column headers, axis labels, selected states and control names already say what a region is and does, so do not repeat them in a sentence beside it. A route keeps its intro sentence, precise source attribution, and notes that state a modelling limit the layout cannot show (such as Matchups' one-on-one model). Leave out how-to sentences ("Pick a cell to…"), restatements of a heading or control, and confirmations of a change the screen already shows. Empty states get a short line, not a tutorial. A table caption that only restates its headers stays for screen readers and is hidden visually. Failures, warnings and results the page does not otherwise show stay visible.

## Components and interaction

Navigation uses the same brand, four destinations (Calc, My team, Dex, Meta) and language control on every page. Above phone widths the current destination opens into one teal-edged capsule that holds its name, a thin divider and its views; the current view takes the selected fill and `aria-current="page"`, and the other destinations stay plain links. The row wraps under the brand on tablets. On phones the views are one sideways-scrolling row under the brand, opened with the current view in sight, and the four destinations are a bar with icons fixed to the bottom of the screen; a pinned editor bar sits on top of that bar, and a lone pinned button floats as a pill instead of adding a second full bar. Most routes share one workspace: an input sidebar of about 280–340px, a quiet divider, and results on the right with the page title and intro at the top (Lookup uses the selected Pokémon's name as its title). Battle uses a full-width paired workspace. Views are reached from the header only; a page does not repeat them as a switch under its title. Every page begins with a keyboard-visible skip link and has one `main` landmark.

Ability and item names shown as text open one shared effect popup on hover, focus or tap (`src/ui/entry-tooltip.js`); it never takes focus and closes on Escape or a tap elsewhere.

Search pickers use a labeled input and a popup list that supports typing, Arrow Up/Down, Enter, Escape, Tab, Shift+Tab, pointer selection, a visible no-match state and clear focus, and is not clipped by its panel. Prefer native inputs, selects, checkboxes and radios.

Tables stay tables for numerical comparison at wider sizes; on phones, move tables become compact cards with the same facts. Keep labels and values aligned and let long names and localized copy wrap; keep truncation for compact navigation aids whose full name stays accessible. Avoid fixed-height scroll boxes inside results, since macOS hides their scrollbars and they read as cut off; use one only where a two-dimensional comparison cannot fit otherwise.

Buttons with the same role share height, padding, radius, border and state treatment. Common actions with a widely known symbol (copy link, copy, edit, add, save, remove, delete, swap, reset, search, clear, manage, open in Battle) are icon buttons: the icon alone, 40px square and 44px on phones, with the words kept as the accessible name and tooltip (`setIconButton`, `[data-icon]`; the list is in `docs/DECISIONS.md`). An action keeps its words when a similar icon already sits beside it. The main action of a row keeps the filled teal button with its icon. Inline links used as next actions get a practical hit area. Destructive actions keep a confirmation or an undo. Motion only communicates state and respects reduced-motion preferences.

Set editors sit inline beside their results on wide screens and move into a bottom sheet at 720px and below (`src/ui/set-sheet.js`); Battle, Compare sets and My teams open the editor in a dialog. The editor element moves rather than being copied, so its controls and state are never duplicated.

## States and responsive behavior

Render the resting, hover, focus, selected, expanded, disabled, loading, empty, error and success states a component actually has; do not invent asynchronous states. Loading and result messages that matter are polite status updates, not announced on every keystroke. Localize interface copy, and mark source-specific English mechanics text with `lang="en"` where no translation exists. Widths, locales and zoom levels to check are listed in docs/ui-quality-workflow.md.
