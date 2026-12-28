# PokéCal

A compact competitive Pokémon toolkit for Pokémon Champions doubles: lookup, a battle calculator, an SP builder, matchups, Speed tiers and tournament teams. It is a plain browser app (ES modules, no build step, no npm dependencies), in English and Traditional Chinese.

## Pages

| Route | What it does |
| --- | --- |
| `/` | Pokémon lookup: stats, usage, teammates, spreads, move pool |
| `/moves.html` | Filterable, sortable Champions move catalog |
| `/items.html` | Champions held items with Limitless usage and effect text |
| `/battle.html` | Damage, KO chance and move order for two Pokémon |
| `/battle-2v2.html` | One doubles turn: both your Pokémon against both of theirs, with spread moves and combined KO chances |
| `/speed.html` | Interactive Speed tiers and breakpoints |
| `/builder.html` | Defensive bulk and offensive break points against top threats |
| `/matchups.html` | What beats one set, what it beats, and where Speed decides |
| `/compare.html` | Up to six variants of a set raced against the same opponents |
| `/teams.html` | Recent Limitless Champions tournament teams |
| `/my-teams.html` | Your saved teams, loaded into Battle or Matchups in one tap |
| `/saved-teams.html` | Other players' teams you kept, from tournaments, pastes or share links |
| `/accuracy.html` | How the damage and Speed numbers are checked against `@smogon/calc` |

A read-only Cloudflare Worker MCP with the same engine lives in [`mcp/`](mcp/README.md).

## Quick start

Requires Node.js 22. Nothing to install.

```sh
npm start   # http://127.0.0.1:4173 (PORT and SERVE_ROOT change the port and root)
npm test    # app test suite, including the design lint
```

Generated catalogs in `public/` are committed and refreshed weekly by GitHub Actions, so you only sync data to refresh it sooner. Pushes to `main` deploy the site to GitHub Pages and the MCP to Cloudflare. The site installs as an offline app (Add to Home Screen on iPhone and iPad, Install in Chrome and Edge) and picks up new data on its next online launch.

## Docs

- [AGENTS.md](AGENTS.md): commands, architecture and conventions for working on the code
- [DESIGN.md](DESIGN.md) and [docs/ui-quality-workflow.md](docs/ui-quality-workflow.md): UI design rules and how to verify UI changes
- [docs/DECISIONS.md](docs/DECISIONS.md): owner decisions on scope, mechanics, data and workflow
- [docs/mechanics.md](docs/mechanics.md): Builder and Matchups assumptions, the accuracy record, mechanics not modeled yet
- [docs/data-pipeline.md](docs/data-pipeline.md): data sources, sync commands and generated files
- [docs/project-structure.md](docs/project-structure.md): file layout

## Licence

PokéCal's own code and documents are under the [PolyForm Noncommercial License 1.0.0](LICENSE.md): use, change and share them for any noncommercial purpose, and keep the licence and its `Required Notice` line with copies. For commercial use, ask the owner (`nyms0390`).

It does not cover what others made:

- **Pokémon names, icons and game pictures or text.** Pokémon and its characters are trademarks of Nintendo, Creatures and GAME FREAK; PokéCal is not affiliated with or endorsed by them.
- **Data in the catalogs** from Pokémon Showdown (MIT), PokeAPI (BSD 3-Clause), the NCP calculator (MIT), Smogon, Limitless and Victory Road: [docs/data-pipeline.md](docs/data-pipeline.md) says what comes from where, and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) holds the notices that go with copies.
- **Third-party parts**: npm packages, the font in `public/fonts/` (SIL Open Font License) and the skills listed in [.agents/skills/VENDORED_SOURCES.md](.agents/skills/VENDORED_SOURCES.md).
