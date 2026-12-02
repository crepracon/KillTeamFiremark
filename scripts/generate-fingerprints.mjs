#!/usr/bin/env node
// Generates src/data/kt24_fingerprints_base.json — a snapshot of the
// rules-fingerprint for every team in src/data/kt24_teams.json at a
// known point in time (the "baseline" dataset).
//
// Why this exists: saved teams get stamped with a `source` fingerprint
// so the app can tell "did GW's rules for this team change since I
// built it". The one-time migration (see App.jsx) needs to stamp
// *existing* teams that predate this feature — and it must stamp them
// with the fingerprints of the data they were actually built from
// (this baseline), not whatever kt24_teams.json happens to contain by
// the time the migration runs (which may already be a newer dataset).
//
// Run via: node scripts/generate-fingerprints.mjs [--data-version=YYYY-MM-DD]
// Re-run and commit the output whenever you want to capture a new
// baseline snapshot (normally you don't need to — this is meant to be
// a one-time snapshot of the May 31 2026 dataset).

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { fingerprintTeam } from "../src/lib/fingerprint.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TEAMS_PATH = path.join(__dirname, "../src/data/kt24_teams.json");
const OUT_PATH = path.join(__dirname, "../src/data/kt24_fingerprints_base.json");

const DEFAULT_DATA_VERSION = "2026-05-31";
const arg = process.argv.find((a) => a.startsWith("--data-version="));
const dataVersion = arg ? arg.split("=")[1] : DEFAULT_DATA_VERSION;

console.log(`Reading ${TEAMS_PATH}`);
const teams = JSON.parse(fs.readFileSync(TEAMS_PATH, "utf8"));

const out = { dataVersion, generatedFrom: "src/data/kt24_teams.json", teams: {} };
for (const team of teams) {
  const { teamFp, opFps } = fingerprintTeam(team);
  out.teams[team.id] = { name: team.name, teamFp, opFps };
}

fs.writeFileSync(OUT_PATH, JSON.stringify(out, null, 2));
console.log(`Wrote fingerprints for ${teams.length} teams (dataVersion ${dataVersion}) -> ${OUT_PATH}`);
