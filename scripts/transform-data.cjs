#!/usr/bin/env node
// Refreshes src/data/kt24_teams.json from KTDash (https://ktdash.app),
// by Vincent Josset — the successor to vjosset/killteamjson, which
// stopped updating on May 31 2026.
//
// Usage:
//   npm run update-data                          -> dry run: fetch + transform + write a
//                                                    change report, but do NOT touch
//                                                    src/data/kt24_teams.json or kt24_meta.json
//   npm run update-data -- --apply                -> write src/data/kt24_teams.json (all non-SPEC
//                                                    teams) and src/data/kt24_meta.json
//   npm run update-data -- --apply --only=NEC-CAN,TYR-RAV
//                                                  -> only replace these killteamIds in
//                                                    kt24_teams.json; leaves kt24_meta.json
//                                                    alone (the rest of the library wasn't refreshed)
//
// Always sends exactly ONE request to the API (?full=y already includes
// every team's operatives/ploys/equipment — no per-team loop needed).

const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const TEAMS_PATH = path.join(ROOT, "src", "data", "kt24_teams.json");
const META_PATH = path.join(ROOT, "src", "data", "kt24_meta.json");
const RULES_DIR = path.join(ROOT, "public", "rules");
const STAGING_PATH = path.join(ROOT, "data", ".ktdash-raw-staging.json");
const REPORT_PATH = path.join(ROOT, "data", "update-report-2026-12.md");
const API_URL = "https://ktdash.app/api/killteams?full=y";

const FACTION_NAMES = {
  IMP: "Imperium",
  AEL: "Aeldari",
  TAU: "T'au",
  NEC: "Necrons",
  CHAOS: "Chaos",
  TYR: "Tyranids",
  ORK: "Orks",
  VOT: "Leagues of Votann",
};

const args = process.argv.slice(2);
const APPLY = args.includes("--apply");
const onlyArg = args.find((a) => a.startsWith("--only="));
const ONLY = onlyArg ? new Set(onlyArg.slice("--only=".length).split(",").filter(Boolean)) : null;

/* ------------------------------------------------------------------ */
/* text normalization (mirrors src/lib/ruleSignature.js normalizeText) */
/* so formatting-only differences never show up as a "change" below.  */
/* ------------------------------------------------------------------ */
function normalizeText(value) {
  if (value === null || value === undefined) return "";
  return String(value)
    .replace(/[‘’‚‛]/g, "'")
    .replace(/[“”„‟]/g, '"')
    .replace(/[‐‑‒–—―]/g, "-")
    .replace(/\*\*/g, "")
    .replace(/[*_`]/g, "")
    .replace(/^[ \t]*[-•][ \t]+/gm, "")
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/[ \t]*\n[ \t]*/g, "\n")
    .trim();
}
const normField = (v) => (v === null || v === undefined ? "" : normalizeText(String(v)));
const differs = (a, b) => normalizeText(a) !== normalizeText(b) && normField(a) !== normField(b);

/* ------------------------------------------------------------------ */
/* transform: KTDash team shape -> this app's Team model              */
/* (field names match the old vjosset/killteamjson raw shape, so this */
/* is unchanged from the previous version of this script)             */
/* ------------------------------------------------------------------ */
function parseMove(s) { return parseInt(s, 10) || 6; }
function parseSave(s) { return parseInt(s, 10) || 4; }

function parseRangeFromWR(wr) {
  const m = (wr || "").match(/\b(?:Rng|Range)\s*(\d+)["″]/i);
  return m ? parseInt(m[1], 10) : null;
}
function parseWeaponRulesFromWR(wr) {
  // Range is a weapon rule. The "ranged" badge alone cannot tell a player
  // whether they need to be within 3, 6 or 8 inches.
  return (wr || "").replace(/\bRng\s*(\d+)["″]/gi, 'Range $1"').trim();
}
function rangeCategory(wepType, rangeInches) {
  if (wepType === "M") return "melee";
  if (rangeInches === null || rangeInches <= 12) return "short";
  return "long";
}
function transformWeapons(wep) {
  const type = wep.wepType === "R" ? "ranged" : "melee";
  const parentWR = (wep.profiles && wep.profiles[0] && wep.profiles[0].WR) || "";
  const parentRc = rangeCategory(wep.wepType, parseRangeFromWR(parentWR));

  if (!wep.profiles || wep.profiles.length === 0) {
    return [{ id: wep.wepId, name: wep.wepName, type, rc: parentRc, atk: "", skill: "", dmg: "", rules: "" }];
  }
  if (wep.profiles.length === 1) {
    const p = wep.profiles[0];
    return [{ id: wep.wepId, name: wep.wepName, type, rc: parentRc, atk: p.ATK || "", skill: p.HIT || "", dmg: p.DMG || "", rules: parseWeaponRulesFromWR(parentWR) }];
  }
  return wep.profiles.map((p) => {
    // An empty profile is intentional (e.g. a mobile sniper rifle).
    const wr = p.WR ?? "";
    return {
      id: `${wep.wepId}-${p.seq}`,
      name: p.profileName ? `${wep.wepName} (${p.profileName})` : wep.wepName,
      type,
      rc: rangeCategory(wep.wepType, parseRangeFromWR(wr)),
      atk: p.ATK || "",
      skill: p.HIT || "",
      dmg: p.DMG || "",
      rules: parseWeaponRulesFromWR(wr),
    };
  });
}
function transformOperative(op) {
  const weapons = (op.weapons || []).flatMap(transformWeapons);
  const abilities = (op.abilities || []).map((a) => ({
    cost: (a.AP !== null && a.AP !== undefined) ? `[${a.AP}AP]` : null,
    name: (a.abilityName || "").trim(),
    text: (a.description || "").trim(),
  }));
  return {
    id: op.opTypeId,
    name: op.opTypeName,
    role: "",
    apl: op.APL || 2,
    move: parseMove(op.MOVE),
    save: parseSave(op.SAVE),
    wounds: op.WOUNDS || 7,
    keywords: (op.keywords || "").trim(),
    ...(op.options?.length ? { options: op.options.map(o => ({
      name: o.optionName.trim(), text: o.description.trim(),
    })) } : {}),
    weapons,
    abilities,
    notes: "",
  };
}
function transformPloy(p) {
  return {
    id: p.ployId,
    name: p.ployName,
    type: p.ployType === "S" ? "strategy" : "firefight",
    cp: 1,
    text: p.description || "",
  };
}
function transformEquipment(e) {
  return { id: e.eqId, name: e.eqName, text: e.description || "" };
}
function transformKillTeam(kt) {
  const operatives = (kt.opTypes || []).filter((op) => op.isOpType === true).map(transformOperative);
  return {
    id: kt.killteamId,
    name: kt.killteamName,
    faction: FACTION_NAMES[kt.factionId] || kt.factionId,
    cpStart: 4,
    operatives,
    ploys: (kt.ploys || []).map(transformPloy),
    equipment: (kt.equipments || []).map(transformEquipment),
  };
}

function hasRulesPdf(killteamId) {
  return fs.existsSync(path.join(RULES_DIR, `${killteamId}.pdf`));
}

/* ------------------------------------------------------------------ */
/* diffing, for the change report                                     */
/* ------------------------------------------------------------------ */
function diffOperatives(oldOps, newOps) {
  const lines = [];
  const oldById = new Map(oldOps.map((o) => [o.id, o]));
  const newById = new Map(newOps.map((o) => [o.id, o]));
  for (const [id, newOp] of newById) {
    const oldOp = oldById.get(id);
    if (!oldOp) { lines.push(`  - **${newOp.name}**: new operative type`); continue; }
    const statChanges = [];
    for (const [key, label] of [["apl", "APL"], ["move", "Move"], ["save", "Save"], ["wounds", "Wounds"]]) {
      if (differs(oldOp[key], newOp[key])) statChanges.push(`${label} ${oldOp[key]} -> ${newOp[key]}`);
    }
    if (statChanges.length) lines.push(`  - **${newOp.name}**: ${statChanges.join(", ")}`);

    if (differs(oldOp.keywords, newOp.keywords)) lines.push(`  - **${newOp.name}** — datacard keywords changed`);
    const options = op => (op.options || []).map(o => o.name + " " + o.text).sort().join("\n");
    if (differs(options(oldOp), options(newOp))) lines.push(`  - **${newOp.name}** — optional rules changed`);
    const oldW = new Map(oldOp.weapons.map((w) => [w.id, w]));
    const newW = new Map(newOp.weapons.map((w) => [w.id, w]));
    for (const [wid, nw] of newW) {
      const ow = oldW.get(wid);
      if (!ow) { lines.push(`  - **${newOp.name}** — new weapon: ${nw.name}`); continue; }
      const wChanges = [];
      for (const [key, label] of [["atk", "ATK"], ["skill", "HIT"], ["dmg", "DMG"], ["rules", "Rules"]]) {
        if (differs(ow[key], nw[key])) wChanges.push(`${label} "${ow[key]}" -> "${nw[key]}"`);
      }
      if (wChanges.length) lines.push(`  - **${newOp.name}** — ${nw.name}: ${wChanges.join(", ")}`);
    }
    for (const [wid, ow] of oldW) {
      if (!newW.has(wid)) lines.push(`  - **${newOp.name}** — weapon removed: ${ow.name}`);
    }

    const oldA = new Map(oldOp.abilities.map((a) => [a.name, a]));
    const newA = new Map(newOp.abilities.map((a) => [a.name, a]));
    for (const [name, na] of newA) {
      const oa = oldA.get(name);
      if (!oa) { lines.push(`  - **${newOp.name}** — new ability: ${name}`); continue; }
      if (differs(oa.text, na.text) || differs(oa.cost, na.cost)) lines.push(`  - **${newOp.name}** — ${name}: text updated`);
    }
    for (const [name] of oldA) {
      if (!newA.has(name)) lines.push(`  - **${newOp.name}** — ability removed: ${name}`);
    }
  }
  for (const [id, oldOp] of oldById) {
    if (!newById.has(id)) lines.push(`  - **${oldOp.name}**: operative type removed`);
  }
  return lines;
}

function diffNamedList(oldList, newList, kindLabel) {
  const lines = [];
  const oldById = new Map(oldList.map((x) => [x.id, x]));
  const newById = new Map(newList.map((x) => [x.id, x]));
  for (const [id, n] of newById) {
    const o = oldById.get(id);
    if (!o) { lines.push(`  - new ${kindLabel}: ${n.name}`); continue; }
    if (differs(o.text, n.text) || differs(o.name, n.name) || (n.type && differs(o.type, n.type))) {
      lines.push(`  - ${kindLabel} changed: ${n.name}`);
    }
  }
  for (const [id, o] of oldById) {
    if (!newById.has(id)) lines.push(`  - ${kindLabel} removed: ${o.name}`);
  }
  return lines;
}

function diffTeam(oldTeam, newTeam) {
  const lines = [];
  if (differs(oldTeam.name, newTeam.name)) lines.push(`  - Name changed: "${oldTeam.name}" -> "${newTeam.name}"`);
  if (differs(oldTeam.faction, newTeam.faction)) lines.push(`  - Faction changed: "${oldTeam.faction}" -> "${newTeam.faction}"`);
  lines.push(...diffOperatives(oldTeam.operatives, newTeam.operatives));
  lines.push(...diffNamedList(oldTeam.ploys, newTeam.ploys, "ploy"));
  lines.push(...diffNamedList(oldTeam.equipment, newTeam.equipment, "equipment"));
  return lines;
}

/* ------------------------------------------------------------------ */
/* main                                                                */
/* ------------------------------------------------------------------ */
async function main() {
  console.log(`Fetching ${API_URL} ...`);
  const res = await fetch(API_URL, { headers: { "User-Agent": "KillTeamFiremark-data-refresh (personal, non-commercial)" } });
  if (!res.ok) {
    console.error(`FETCH FAILED: HTTP ${res.status} ${res.statusText}`);
    process.exit(1);
  }
  const raw = await res.json();

  // --- validate shape before touching anything ---
  if (!Array.isArray(raw)) {
    console.error("STOPPING: expected the API to return an array of kill teams, got:", typeof raw);
    process.exit(1);
  }
  const bad = raw.filter((kt) => typeof kt.killteamId !== "string" || !Array.isArray(kt.opTypes) || !Array.isArray(kt.ploys) || !Array.isArray(kt.equipments));
  if (bad.length > 0) {
    console.error(`STOPPING: ${bad.length} of ${raw.length} entries are missing killteamId/opTypes/ploys/equipments.`);
    console.error("First bad entry's keys:", Object.keys(bad[0] || {}));
    process.exit(1);
  }
  console.log(`Response OK: ${raw.length} kill team entries, all with the expected shape.`);

  fs.mkdirSync(path.dirname(STAGING_PATH), { recursive: true });
  fs.writeFileSync(STAGING_PATH, JSON.stringify(raw, null, 2));
  console.log(`Saved raw response -> ${STAGING_PATH}`);

  const nonSpec = raw.filter((kt) => !kt.killteamId.startsWith("SPEC-"));
  const specCount = raw.length - nonSpec.length;
  console.log(`Excluding ${specCount} SPEC- (mission-pack/NPO) entries: ${raw.filter((kt) => kt.killteamId.startsWith("SPEC-")).map((k) => k.killteamId).join(", ")}`);

  const newTeams = nonSpec.map(transformKillTeam).map((t) => ({
    ...t,
    rulesPdf: hasRulesPdf(t.id) ? `/rules/${t.id}.pdf` : undefined,
  }));

  const oldTeams = JSON.parse(fs.readFileSync(TEAMS_PATH, "utf8"));
  const oldById = new Map(oldTeams.map((t) => [t.id, t]));
  const newById = new Map(newTeams.map((t) => [t.id, t]));

  const added = [...newById.keys()].filter((id) => !oldById.has(id));
  const removed = [...oldById.keys()].filter((id) => !newById.has(id));
  const changedReports = [];
  for (const [id, newTeam] of newById) {
    const oldTeam = oldById.get(id);
    if (!oldTeam) continue;
    const lines = diffTeam(oldTeam, newTeam);
    if (lines.length) changedReports.push({ id, name: newTeam.name, lines });
  }

  const fetchedAt = new Date().toISOString().slice(0, 10);
  let md = `# KTDash data refresh — ${fetchedAt}\n\n`;
  md += `Source: ${API_URL}\nFetched: ${fetchedAt}\n\n`;
  md += `${nonSpec.length} kill teams (of ${raw.length} total; ${specCount} SPEC- entries excluded).\n\n`;
  if (added.length) {
    md += `## Added (${added.length})\n\n`;
    for (const id of added) md += `- **${newById.get(id).name}** (${id})\n`;
    md += `\n`;
  }
  if (removed.length) {
    md += `## Removed (${removed.length})\n\n`;
    for (const id of removed) md += `- **${oldById.get(id).name}** (${id})\n`;
    md += `\n`;
  }
  md += `## Changed (${changedReports.length} of ${newById.size - added.length} matched teams)\n\n`;
  for (const r of changedReports) {
    md += `### ${r.name} (${r.id})\n\n`;
    md += r.lines.join("\n") + "\n\n";
  }
  if (changedReports.length === 0) md += "_No rules-affecting changes detected in matched teams (formatting-only differences are ignored)._\n";

  fs.mkdirSync(path.dirname(REPORT_PATH), { recursive: true });
  fs.writeFileSync(REPORT_PATH, md);
  console.log(`Wrote change report -> ${REPORT_PATH}`);
  console.log(`Added: ${added.length}, Removed: ${removed.length}, Changed: ${changedReports.length}`);

  if (!APPLY) {
    console.log("\nDry run only — src/data/kt24_teams.json and kt24_meta.json were NOT touched. Pass --apply to write.");
    return;
  }

  if (ONLY) {
    console.log(`Applying only: ${[...ONLY].join(", ")}`);
    const merged = oldTeams.map((t) => (ONLY.has(t.id) && newById.has(t.id) ? newById.get(t.id) : t));
    for (const id of ONLY) {
      if (!merged.some((t) => t.id === id) && newById.has(id)) merged.push(newById.get(id));
    }
    const missing = [...ONLY].filter((id) => !newById.has(id));
    if (missing.length) console.warn(`WARNING: --only listed ids not found in the fetched data: ${missing.join(", ")}`);
    fs.writeFileSync(TEAMS_PATH, JSON.stringify(merged, null, 2) + "\n");
    console.log(`Wrote ${TEAMS_PATH} (${ONLY.size} team(s) replaced, rest left as-is).`);
    console.log("kt24_meta.json NOT updated — only part of the library was refreshed.");
    return;
  }

  fs.writeFileSync(TEAMS_PATH, JSON.stringify(newTeams, null, 2) + "\n");
  console.log(`Wrote ${TEAMS_PATH} (${newTeams.length} teams).`);

  const meta = { source: "KTDash (https://ktdash.app) by Vincent Josset", dataVersion: fetchedAt, fetchedAt };
  fs.writeFileSync(META_PATH, JSON.stringify(meta, null, 2) + "\n");
  console.log(`Wrote ${META_PATH}.`);
}

module.exports = { transformKillTeam };
if (require.main === module) main().catch((e) => {
  console.error("FAILED:", e);
  process.exit(1);
});
