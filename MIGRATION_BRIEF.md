# Kill Team Tracker — Migration Brief

Paste this into a fresh Claude Code session (in the project folder alongside `KillTeamTracker.jsx`) to pick up exactly where the prototype left off.

> **First step for the new session:** read `KillTeamTracker.jsx` in full before changing anything. It is the single source of truth for the current build.

---

## What this is

A personal, private game-tracker for **Warhammer 40,000: Kill Team (2024 / third edition)**. It exists because tracking wounds, command points, ploys, equipment, activations, and turning points on paper during a game is overwhelming. It is **not** for sale or distribution — strictly for one gaming group's own use.

**Scope rule that shapes the design:** the app is a framework that holds game *state* and lets users load *their own* roster data. Game rules are free from Games Workshop, and copying rules you already have into a private tracker is fine. Do **not** build anything intended for redistribution, and don't bake GW's verbatim rules text into a shared/published artifact. Importing a community dataset the user has free access to, stored locally on their device, is the intended pattern.

---

## Current state (what's built)

A working single-file React prototype. Two areas via a bottom tab bar:

1. **Teams** — roster builder. Create teams; add operatives (name, role, APL, move, save, wounds, weapons, notes); define ploys (strategy/firefight + CP cost + text) and equipment. Ships with one generic editable example team.
2. **Play** — live game tracker. Flexible setup for **2–6 players**, each picks a team and an alliance colour (supports 1v1, 1v2, 1v1v1, 2v2, free-for-all). In game: turning-point counter, phase toggle (Strategy → Firefight → next TP auto-resets activations), per-side CP and VP, tap-to-set wound pips (operative flips to INJURED at ≤ half wounds, DOWN at 0), per-operative activation toggle, ploy buttons that spend CP and log it, equipment viewer, and a running battle log.

### Tech as built
- **Single file**, React, default-exported `App` component.
- **Styling:** NOT Tailwind. A custom CSS string injected via `<style>{CSS}</style>`, driven by CSS variables. Dark "cogitator / data-slate" theme (gunmetal panels, hazard accents, condensed stencil display type). Keep this visual identity.
- **Fonts:** Google Fonts (`Saira Condensed`, `JetBrains Mono`, `Inter`) injected via a `<link>` in a `useEffect`.
- **Icons:** `lucide-react`.
- **Persistence:** `window.storage` (get/set, key + JSON value). ⚠️ This is the Claude *artifact* runtime API and **does not exist outside it.** Replacing it is task #1 below.

---

## Data model

```
Team       { id, name, faction, cpStart, operatives[], ploys[], equipment[] }
Operative  { id, name, role, apl, move, save, wounds, weapons[], notes }
Weapon     { id, name, atk, skill, dmg }
Ploy       { id, name, type: 'strategy'|'firefight', cp, text }
Equipment  { id, name, text }

Game       { tp, phase: 'strategy'|'firefight', sides[], log[] }
Side       { id, name (player), group (alliance index), teamId, teamName,
             faction, cp, vp, ploys[], equipment[], ops[] }
GameOp     = Operative + { cur, activated }
LogEntry   { id, tp, phase, text, ts }

Storage keys: "kt:teams", "kt:game"
```

---

## Build order for this session

**1. Make it a real project + fix persistence.**
Scaffold Vite + React. Replace every `window.storage` call with `localStorage` or (better) IndexedDB via `idb-keyval` or `dexie`. Keep the same `kt:teams` / `kt:game` keys and JSON shapes so nothing else changes. Verify a full game survives a refresh.

**2. Data import (the main reason for moving here).**
- Source: `github.com/vjosset/killteamjson` — community-maintained JSON dataset for KT2024, offered for app reuse with credit. (`github.com/vjosset/ktdash-v4-public` is the open-source ktdash app + API if the dataset alone isn't enough.)
- Write a transform script that maps the dataset's schema (operatives, weapon profiles, ploys, equipment, abilities) → the app's `Team` model above. Save the result as a local JSON bundle in `src/data/`.
- Add an in-app "team library": browse the imported teams and add any of them into your roster (then they're editable like any other team).
- Add an `npm run update-data` script so the dataset can be re-pulled and re-transformed when GW releases a balance dataslate (these are frequent).
- Credit the dataset in the repo/app per its request.

**3. Make it an installable PWA.**
Add `vite-plugin-pwa`: web manifest + service worker, installable to a phone home screen, full offline support including the cached team dataset. Self-host the three fonts (drop the Google Fonts `<link>`) so it works with no signal.

**4. Refactor the single file into components.**
Split into roughly `Teams/`, `Play/` (GameSetup, GameBoard, SidePanel, OperativeCard, GameLog), and `shared/` (Stepper, Modal, Field). Pure cleanup — no behaviour change.

---

## Gotchas / decisions to carry forward

- **`window.storage` must be swapped** before anything else works outside the artifact (task #1).
- **Fonts** are CDN-injected today; self-host for offline (task #3).
- **Alliance grouping is visual only** — a 2v2 doesn't pool CP across allies. KT multiplayer is homebrew anyway; only add shared-resource logic if the group actually wants it.
- **No undo** on game state yet. A simple action-history undo would be a nice low-cost add given how much tapping happens mid-game.
- **Game state is a single live snapshot.** Saving/naming finished battles or a match history is a natural later feature, not in scope yet.
- **Cross-device live sync is explicitly out of scope** for now (would need a small backend). The app is single-device per player. Revisit only if the group wants to share one live game across phones.

---

## One-line kickoff for the new session

> "Continue the Kill Team tracker described in MIGRATION_BRIEF.md. Read KillTeamTracker.jsx first, then start with build step 1 (Vite scaffold + replace window.storage with IndexedDB), and confirm the example game survives a refresh before moving on."
