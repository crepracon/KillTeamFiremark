#!/usr/bin/env node
// Transforms vjosset/killteamjson kt24_v4_raw.json → src/data/kt24_teams.json
// Run via: npm run update-data
// Credit: dataset by vjosset (https://github.com/vjosset/killteamjson)

const fs = require("fs");
const path = require("path");

const RAW = path.join(__dirname, "../src/data/kt24_v4_raw.json");
const OUT = path.join(__dirname, "../src/data/kt24_teams.json");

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

// Mission-pack specials that aren't playable kill teams
const EXCLUDE = new Set(["SPEC-NPO", "SPEC-AMB", "SPEC-ARCH", "SPEC-TITUS"]);

function parseMove(s) {
  // "6\"" → 6
  return parseInt(s, 10) || 6;
}

function parseSave(s) {
  // "3+" → 3
  return parseInt(s, 10) || 4;
}

function parseRangeFromWR(wr) {
  const m = (wr || "").match(/Rng\s+(\d+)"/i);
  return m ? parseInt(m[1], 10) : null;
}

function parseWeaponRulesFromWR(wr) {
  if (!wr) return "";
  // Strip "Rng X"" and surrounding commas/spaces, keep the weapon special rules
  let r = wr.replace(/Rng\s+\d+"\s*/gi, "").trim();
  r = r.replace(/^[,\s]+|[,\s]+$/g, "").trim();
  return r;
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
  // Multiple profiles → one weapon entry per profile
  return wep.profiles.map((p) => {
    const wr = p.WR || parentWR;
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
    weapons,
    abilities,
    notes: "",
  };
}

function transformPloy(p) {
  return {
    id: p.ployId,
    name: p.ployName,
    // "S" = Strategic (strategy phase), "T" = Tactical (firefight phase)
    type: p.ployType === "S" ? "strategy" : "firefight",
    cp: 1, // not present in dataset; KT3e standard is 1 CP
    text: p.description || "",
  };
}

function transformEquipment(e) {
  return {
    id: e.eqId,
    name: e.eqName,
    text: e.description || "",
  };
}

function transformKillTeam(kt) {
  const operatives = (kt.opTypes || [])
    .filter((op) => op.isOpType === true)
    .map(transformOperative);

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

console.log("Reading", RAW);
const raw = JSON.parse(fs.readFileSync(RAW, "utf8"));

const teams = raw
  .filter((kt) => !EXCLUDE.has(kt.killteamId))
  .map(transformKillTeam);

fs.writeFileSync(OUT, JSON.stringify(teams, null, 2));

const sizeMB = (fs.statSync(OUT).size / 1024 / 1024).toFixed(2);
console.log(`✓ Wrote ${teams.length} kill teams → ${OUT} (${sizeMB} MB)`);
teams.forEach((t) => console.log(`  ${t.id.padEnd(16)} ${t.name} (${t.operatives.length} ops, ${t.ploys.length} ploys, ${t.equipment.length} equip)`));
