# Inventory and rules coverage

Firemark uses the 28 December 2026 [KTDash](https://ktdash.app) source by Vincent Josset. This check used that same download so it could distinguish information lost during import from differences between the sources.

- All 51 teams have the same 13 universal equipment entries. These include the separate grenade choices. Fifty teams have four additional faction entries. Strike Force Variel has no faction entries in this source. It has seven ploys.
- The 200 faction items correspond to items in the 50 bundled GW team PDFs. Four names differ in spelling or wording. The library retains its existing names so that selections still match when a player applies an update.
- Of 446 range limits, the previous importer removed 445 distances and left one abbreviated. All are now displayed. Another 19 profiles accidentally carried rules from a different firing mode. Those profiles now have the blank rule list specified in the source.
- Every one of 2,210 weapon rule labels has a description. This includes 124 starred entries. Special rules use the operative’s own text. A profile with no weapon rules stays blank.
- All 514 operative types have their printed keyword lists from KTDash. Optional rules are available for nine teams. Options are for lookup only, and do not apply bonuses. Counts include options repeated on different operative cards.
- An inline rule link is a reference. Highlighted unit and faction names are identifiers and do not necessarily have their own rule. User-created terms with no definition stay as written.
- All 752 pages from the 50 PDFs rendered with searchable text. The Text view uses the current library. For layout, errata and exact wording, use Pages or the original PDF. Strike Force Variel has only Text and a link to KTDash.

## Items to check at the table

- The Bloatspawn’s Mutant Tentacles have 6 attack dice in KTDash and 5 on [the Gellerpox card](../public/rules/CHAOS-GPI.pdf#page=1). The Miraculist’s Fists have 1 attack die in KTDash and 2 on [the Sanctifiers card](../public/rules/IMP-SANC.pdf#page=3). This pass left both attack values unchanged.
- The [Hand of the Archon PDF](../public/rules/AEL-HOTA.pdf) lists the Archsybarite but lacks its full weapon card. Use Text to see the KTDash profiles. The Inquisitorial Agents list also includes requisitioned profiles sourced from other teams.
- The name pairs are Covert Disguises and Covert Guises, Toxic Coating and Toxin Coating, Stabilized and Stabilised Bolt Shells, and Shrieker Toxic Rounds and Shrieker Toxin Rounds.

## How to read the table

Ranges are a subset of weapon profiles. Tags count individual weapon rules. The check compares the app against the KTDash fields for each team. It also checks equipment names and looks for conflicting weapon profiles in the PDFs. The link checks verify the presence of a description. Exact wording and stats still require comparison with GW. Run `node --test scripts/rule-coverage.test.mjs` after future updates to catch missing labels and equipment.

| Team | Inventory | Profiles | Ranges | Tags | Abilities | Options | Ploys |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Angels Of Death | 17 | 47 | 12 | 69 | 19 | 72 | 8 |
| Battleclade | 17 | 17 | 6 | 34 | 16 | 0 | 8 |
| Blades Of Khaine | 17 | 24 | 7 | 35 | 16 | 0 | 8 |
| Blooded | 17 | 40 | 12 | 51 | 36 | 0 | 8 |
| Brood Brothers | 17 | 42 | 10 | 57 | 46 | 0 | 8 |
| Canoptek Circle | 17 | 15 | 2 | 22 | 19 | 0 | 8 |
| Celestian Insidiants | 17 | 19 | 7 | 44 | 48 | 0 | 8 |
| Chaos Cult | 17 | 13 | 6 | 19 | 27 | 12 | 8 |
| Corsair Voidscarred | 17 | 38 | 14 | 66 | 30 | 0 | 8 |
| Death Korps | 17 | 43 | 8 | 40 | 20 | 0 | 8 |
| Deathwatch | 17 | 35 | 11 | 50 | 35 | 0 | 8 |
| Elucidian Starstriders | 17 | 17 | 6 | 23 | 26 | 0 | 8 |
| Exaction Squad | 17 | 39 | 12 | 33 | 48 | 0 | 8 |
| Exodite Dragon Masters | 17 | 12 | 1 | 18 | 26 | 15 | 8 |
| Farstalker Kinband | 17 | 28 | 5 | 28 | 30 | 0 | 8 |
| Fellgor Ravagers | 17 | 25 | 11 | 37 | 33 | 0 | 8 |
| Gellerpox Infected | 17 | 19 | 7 | 27 | 34 | 27 | 8 |
| Goremongers | 17 | 15 | 8 | 22 | 34 | 0 | 8 |
| Hand Of The Archon | 17 | 27 | 5 | 39 | 27 | 0 | 8 |
| Hearthkyn Salvagers | 17 | 42 | 11 | 63 | 33 | 0 | 8 |
| Hernkyn Yaegirs | 17 | 26 | 8 | 40 | 30 | 0 | 8 |
| Hierotek Circle | 17 | 22 | 2 | 31 | 44 | 0 | 8 |
| Hunter Clade | 17 | 51 | 8 | 82 | 38 | 0 | 8 |
| Imperial Navy Breachers | 17 | 36 | 14 | 49 | 41 | 0 | 8 |
| Inquisitorial Agents | 17 | 163 | 40 | 178 | 114 | 0 | 8 |
| Kasrkin | 17 | 31 | 7 | 31 | 29 | 0 | 8 |
| Kommandos | 17 | 27 | 8 | 40 | 26 | 0 | 8 |
| Legion Of The Damned | 17 | 18 | 8 | 30 | 17 | 0 | 8 |
| Legionaries | 17 | 43 | 16 | 68 | 32 | 50 | 8 |
| Mandrakes | 17 | 14 | 1 | 22 | 35 | 0 | 8 |
| Murderwing | 17 | 31 | 16 | 53 | 41 | 0 | 8 |
| Nemesis Claw | 17 | 32 | 12 | 47 | 28 | 0 | 8 |
| Nobz Mob | 17 | 40 | 13 | 65 | 40 | 3 | 8 |
| Novitiates | 17 | 29 | 12 | 40 | 31 | 0 | 8 |
| Pathfinders | 17 | 35 | 3 | 32 | 34 | 0 | 8 |
| Phobos Strike Team | 17 | 31 | 2 | 23 | 46 | 5 | 8 |
| Plague Marines | 17 | 19 | 9 | 50 | 32 | 0 | 8 |
| Ratlings | 17 | 38 | 2 | 38 | 33 | 2 | 8 |
| Raveners | 17 | 15 | 9 | 29 | 29 | 0 | 8 |
| Sanctifiers | 17 | 27 | 10 | 59 | 39 | 0 | 8 |
| Scout Squad | 17 | 24 | 7 | 19 | 11 | 0 | 8 |
| Spectre Squad | 17 | 35 | 3 | 44 | 41 | 0 | 8 |
| Strike Force Variel | 13 | 17 | 6 | 20 | 12 | 0 | 7 |
| Tempestus Aquilon | 17 | 29 | 9 | 40 | 29 | 0 | 8 |
| Vespid Stingwings | 17 | 16 | 3 | 24 | 32 | 0 | 8 |
| Void-Dancer Troupe | 17 | 22 | 9 | 41 | 13 | 0 | 8 |
| Warp Coven | 17 | 32 | 8 | 55 | 26 | 103 | 8 |
| Wolf Scouts | 17 | 21 | 9 | 40 | 30 | 0 | 8 |
| Wrecka Krew | 17 | 18 | 3 | 30 | 28 | 0 | 8 |
| Wyrmblade | 17 | 36 | 12 | 49 | 34 | 0 | 8 |
| XV26 Stealth Battlesuits | 17 | 37 | 16 | 64 | 32 | 0 | 8 |
| **Total** | 863 | 1572 | 446 | 2210 | 1650 | 289 | 407 |
