/**
 * Fetches archetype mappings for all kill teams from the KTDash API.
 * The tac ops themselves are universal (archetype-based) and already in the app.
 * This just gets which archetypes each team has access to.
 *
 * Output: scripts/scraped-archetypes.json
 * Run: node scripts/scrape-tacops.mjs
 */

import { writeFileSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";

const __dir = dirname(fileURLToPath(import.meta.url));
const API = "https://ktdash.app/api/killteams";

// KTDash archetype strings → normalised names used in our app
const ARCHETYPE_MAP = {
  "recon": "Recon",
  "security": "Security",
  "infiltration": "Infiltration",
  "seek and destroy": "Seek And Destroy",
};

function parseArchetypes(raw) {
  if (!raw) return [];
  return raw.split("/")
    .map(s => s.trim().toLowerCase())
    .map(s => ARCHETYPE_MAP[s])
    .filter(Boolean);
}

async function main() {
  console.log(`Fetching all kill teams from ${API}...`);
  const res = await fetch(API);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const teams = await res.json();
  console.log(`Got ${teams.length} teams\n`);

  const result = {};
  for (const team of teams) {
    const id = team.killteamId;
    const raw = team.archetypes || "";
    const archetypes = parseArchetypes(raw);
    result[id] = archetypes;
    console.log(`${id.padEnd(14)} ${raw.padEnd(30)} → [${archetypes.join(", ")}]`);
  }

  const outPath = join(__dir, "scraped-archetypes.json");
  writeFileSync(outPath, JSON.stringify(result, null, 2));
  console.log(`\nWritten to scripts/scraped-archetypes.json`);

  // Diff against existing
  const existingPath = join(__dir, "../src/data/kt24_archetypes.json");
  const existing = JSON.parse(await (await import("fs")).promises.readFile(existingPath, "utf8"));
  const diffs = [];
  for (const [id, newArch] of Object.entries(result)) {
    const old = existing[id];
    if (!old) { diffs.push(`NEW   ${id}: [${newArch.join(", ")}]`); continue; }
    const added = newArch.filter(a => !old.includes(a));
    const removed = old.filter(a => !newArch.includes(a));
    if (added.length || removed.length) {
      diffs.push(`DIFF  ${id}: was [${old.join(", ")}] → now [${newArch.join(", ")}]`);
    }
  }
  for (const id of Object.keys(existing)) {
    if (!result[id]) diffs.push(`GONE  ${id}: [${existing[id].join(", ")}]`);
  }

  if (diffs.length === 0) {
    console.log("\nNo differences from existing kt24_archetypes.json — data is already in sync.");
  } else {
    console.log(`\n${diffs.length} differences from existing data:`);
    diffs.forEach(d => console.log(" " + d));
  }
}

main().catch(console.error);
