import libraryTeams from "../data/kt24_teams.json" with { type: "json" };
import compositionRules from "../data/kt_composition_rules.json" with { type: "json" };
import archetypesMap from "../data/kt24_archetypes.json" with { type: "json" };
import { weaponOptionViolations, findLibraryOperative, countCarriedWeapon } from "./loadout.js";

export function eligibleArchetypes(id, ops = []) {
  const choices = archetypesMap[id] || [];
  if (id !== "AEL-BOK") return choices;
  const aspects = { Security: "Dire Avenger", Recon: "Howling Banshee", Infiltration: "Striking Scorpion" };
  const counts = Object.entries(aspects).map(([key, prefix]) =>
    [key, ops.filter(op => (op.libraryName || op.name || "").startsWith(prefix)).length]);
  const max = Math.max(...counts.map(([, count]) => count));
  return ["Seek And Destroy", ...counts.filter(([, count]) => count === max).map(([key]) => key)];
}

export function checkTeamComposition(team) {
  const id = team.killteamId || team.source?.killteamId;
  const lib = id ? libraryTeams.find(t => t.id === id) : libraryTeams.find(t => t.name === team.name);
  const rules = compositionRules[lib?.name];
  if (!rules) return [];
  const ops = team.operatives || [];

  const violations = [];
  const prefix = lib.name.toLowerCase() + " ";

  // Use libraryName (canonical type) if present, falling back to display name.
  // This lets users rename operatives freely without breaking composition checks.
  const typeName = (op) => findLibraryOperative(lib, op)?.name || op.libraryName || op.name;

  const norm = (name) => {
    const n = (name || "").toLowerCase().trim();
    if (lib.id === "TYR-RAV" && n.startsWith("ravener ")) return n.slice(8);
    return n.startsWith(prefix) ? n.slice(prefix.length) : n;
  };

  const teamWords = lib.name.toLowerCase().split(/\s+/);
  const distPart = (name) => {
    const words = (name || "").toLowerCase().trim().split(/\s+/);
    let i = 0;
    while (i < words.length && teamWords.includes(words[i])) i++;
    return words.slice(i).join(" ");
  };
  const suffixMatch = (a, b) => a === b || a.endsWith(" " + b) || b.endsWith(" " + a);

  // 1. Size
  const ratlings = lib.id === "IMP-RAT";
  const free = ratlings ? (team.ploys || []).filter(p => p.ratlingFree) : [];
  const required = rules.size - free.length;
  if (ops.length !== required) {
    violations.push(`${ops.length} operatives (needs ${required})`);
  }

  // 2. Leader
  const leaderRuleNames = rules.leader?.options
    ? rules.leader.options.map(o => o.name)
    : rules.leader?.name ? [rules.leader.name] : [];
  if (leaderRuleNames.length > 0) {
    const hasLeader = ops.some(o => {
      const opDist = distPart(typeName(o));
      return leaderRuleNames.some(l => suffixMatch(opDist, distPart(l)));
    });
    if (!hasLeader) {
      const lName = rules.leader?.name || rules.leader?.options?.map(o => o.name).join(" / ");
      violations.push(`Missing leader: ${lName}`);
    }
  }

  // Count operative type bases (strip variant suffix like "(flamer)")
  const nameCounts = {};
  for (const op of ops) {
    const base = norm(typeName(op)).replace(/\s*\(.*?\)\s*$/, "").trim();
    nameCounts[base] = (nameCounts[base] || 0) + 1;
  }

  if (ratlings) {
    if ((nameCounts.ogryn || 0) + (nameCounts.bullgryn || 0) + free.length > 3)
      violations.push("Maximum 3 Ogryns, Bullgryns and free ploys combined");
    if (new Set(free.map(p => p.name)).size !== free.length || free.some(p => !lib.ploys.some(l => l.name === p.name)))
      violations.push("Choose different Ratling ploys for the free slots");
  }
  if (["ORK-NOB", "IMP-LOTD", "IMP-RAT", "IMP-SFV"].includes(lib.id)) {
    if (rules.leader && nameCounts[norm(rules.leader.name)] > 1) violations.push("Only one leader allowed");
    for (const op of rules.fixedOperatives || []) {
      if (nameCounts[norm(op.name)] !== op.count) violations.push(`Needs exactly ${op.count} ${op.name}`);
    }
    const selected = rules.operatives.reduce((n, op) => n + (nameCounts[norm(op.name)] || 0), 0);
    if (selected + free.length !== rules.selectionCount) violations.push(`Choose ${rules.selectionCount - free.length} operatives from the selection list`);
  }

  // A duplicate specialist cannot fill another slot on a fixed roster.
  if (lib.id === "NEC-CAN") {
    for (const entry of rules.fixedOperatives) {
      const count = ops.filter(op => suffixMatch(norm(typeName(op)), norm(entry.name))).length;
      if (count !== entry.count) violations.push(`Needs exactly ${entry.count} ${entry.name}`);
    }
  }
  if (lib.id === "TYR-RAV" && nameCounts.prime > 1) violations.push("Only one Ravener Prime allowed");
  if (lib.id === "AEL-BOK" && ops.filter(op => leaderRuleNames.includes(typeName(op))).length > 1)
    violations.push("Only one Exarch allowed");

  // 3. Unique violations
  for (const rOp of rules.operatives || []) {
    if (!rOp.unique) continue;
    const base = norm(rOp.name).replace(/\s*\(.*?\)\s*$/, "").trim();
    if ((nameCounts[base] || 0) > 1) {
      violations.push(`Multiple ${rOp.name} (only 1 allowed)`);
    }
  }

  // 4. Group limits
  for (const gl of rules.groupLimits || []) {
    const groupOps = (rules.operatives || []).filter(o =>
      gl.tag === "starred" ? o.starred : o.groupTag === gl.tag
    );
    let count = 0;
    for (const rOp of groupOps) {
      const base = norm(rOp.name).replace(/\s*\(.*?\)\s*$/, "").trim();
      count += nameCounts[base] || 0;
    }
    if (count > gl.max) {
      violations.push(`${count} starred operatives (max ${gl.max})`);
    }
  }

  // 5. Weapon limits
  for (const wl of rules.weaponLimits || []) {
    const key = wl.weapon.toLowerCase().split("(")[0].split(",")[0].trim();
    const count = countCarriedWeapon(ops, key);
    if (count > wl.max) {
      violations.push(`${count}× ${wl.weapon} (max ${wl.max})`);
    }
  }

  // 6. Each operative with weapon options must carry exactly one of them
  violations.push(...weaponOptionViolations(rules, { ...team, name: lib.name }, lib));

  return violations;
}
