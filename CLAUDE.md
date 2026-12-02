# Kill Team Firemark — standing rules

This is a private companion app for Warhammer 40,000: Kill Team (2024 / third edition), built for one gaming group's own use. The person you're working with isn't a developer — explain things in plain language, and ask when something is unclear instead of guessing.

## Golden rule

The user's saved teams ("Your Kill Teams" — IndexedDB key `kt:teams`, idb-keyval default store) must never be renamed, reset, overwritten, or deleted by any migration, data update, or startup code. Code may add missing metadata (like a rules-version `source` stamp), but anything the user can see or edit changes only when they edit it or explicitly tap "Apply update" on a flagged team. Never rename the storage key or database.

Before any migration or bulk data change touches saved teams, take a safety-net snapshot first (see `pushTeamsSnapshot` in `src/App.jsx` and the "Restore previous version" UI).

## Workflow

- Default branch is `master`. Pushing to `master` deploys automatically via GitHub Pages — never push or merge there without the user's explicit OK, and do all work on a separate branch first.
- Test any data or migration change on the **Canoptek Circle** test team before rolling it out to all teams (it's the designated test case used throughout this project's history).
- `npm run build` must pass before considering a change complete.
- Commit in small, logical steps with clear messages; let the user review before merging.

## Data

- Team rules data comes from [KTDash](https://ktdash.app) by Vincent Josset. Keep the visible credit line ("Team data from KTDash by Vincent Josset (ktdash.app)") on the Library and Rules screens, and in the README.
- `npm run update-data` (`scripts/transform-data.cjs`) refreshes team data from KTDash's API in one request. Dry run by default (writes a report, touches nothing committed); `--apply` writes `src/data/kt24_teams.json` + `kt24_meta.json`; `--only=<ID,ID>` limits which teams get replaced.
- **Never hardcode GW's PDF download URLs** anywhere in the app or scripts — GW changes them on every rules update. Team rules PDFs live in `public/rules/<killteamId>.pdf`, referenced by a team's `rulesPdf` field, not by a live URL to warhammer-community.com.
- The GW downloads page (`warhammer-community.com/en-gb/downloads/kill-team/`) is JavaScript-rendered and can't be fetched directly — finding current PDF links requires web search or asking the user to grab them manually.
- `scripts/rename-team-rules.mjs` cross-checks a folder of downloaded team-rules PDFs against `src/data/kt24_teams.json` and copies confirmed matches into `public/rules/`. Supports `--src=<folder>` to point at a staging folder.
- `downloads/` is gitignored — it's a scratch staging area for freshly downloaded PDFs, not meant to be committed.

## Rules-version flagging

`src/lib/ruleSignature.js` hashes the rules-relevant fields of a team (stats, weapon profiles, abilities, ploys, equipment text) so the app can tell when GW's rules for a team have changed since the player built it. Keep this file's name clear of the word "fingerprint" in any new file — ad blockers and privacy extensions block any file literally named `fingerprint.js` (`net::ERR_BLOCKED_BY_CLIENT`), which crashes the whole app silently for anyone with one enabled. (This already happened once during development — see git history if the symptom reappears: a blank black screen with no console error, a `net::ERR_BLOCKED_BY_CLIENT` line in the Network tab is the tell.)
