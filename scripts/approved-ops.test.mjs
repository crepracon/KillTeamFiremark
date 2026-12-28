// Run with node --test scripts/approved-ops.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import teams from "../src/data/kt24_teams.json" with { type: "json" };
import rules from "../src/data/kt_composition_rules.json" with { type: "json" };
import { checkTeamComposition as problems, eligibleArchetypes } from "../src/lib/composition.js";
import { defaultLoadout, libraryRoster } from "../src/lib/loadout.js";
import { seasons, resolveCritOp } from "../src/lib/seasons.js";
import { killGrade, killThresholds, scoreFor, awardCapturePoints } from "../src/lib/ops.js";

function roster(id, indices) {
  const t = teams.find(t => t.id === id);
  const r = rules[t.name];
  const pool = libraryRoster(r, t.name, t.operatives);
  return { killteamId: id, name: "Renamed", ploys: structuredClone(t.ploys),
    operatives: (indices ? indices.map(i => pool[i]) : pool).map(({ libOp, name }) => ({
      ...libOp, name, libraryName: libOp.name, weapons: defaultLoadout(r, t.name, libOp),
    })) };
}

test("Canoptek Circle keeps its fixed roster checks and custom names", () => {
  const t = roster("NEC-CAN");
  t.operatives[1].name = "Scarab 2";
  const copy = structuredClone(t);
  assert.deepEqual(problems(t), []);
  assert.deepEqual(t, copy);
  t.operatives[1] = t.operatives[2];
  assert.ok(problems(t).length);
});

test("All library teams retain their checks after renaming, even with just a source stamp", () => {
  for (const t of teams) {
    const broken = { name: t.name, operatives: [], source: { killteamId: t.id } };
    assert.ok(problems(broken).length, t.name);
    assert.deepEqual(problems({ ...broken, name: "Custom" }), problems(broken));
    assert.ok(eligibleArchetypes(t.id, []).length);
  }
  assert.ok(problems(roster("TYR-RAV", [0,1,1,3,4])).length);
  assert.deepEqual(problems(roster("TYR-RAV", [0,1,2,4,4])), []);
  assert.deepEqual(problems({ name: "Homebrew", operatives: [] }), []);
});

test("Ratling trades and Variel uniqueness", () => {
  const t = roster("IMP-RAT", [0,1,2,3,4,5,6,7,10,11]);
  t.ploys[0].ratlingFree = true;
  assert.deepEqual(problems(t), []);
  t.operatives[1] = t.operatives[8];
  assert.ok(problems(t).some(v => v.includes("Maximum 3")));
  assert.deepEqual(problems(roster("IMP-SFV", [0,1,2,3,4,5])), []);
  assert.ok(problems(roster("IMP-SFV", [0,1,2,3,4,4])).length);
});

test("Blades of Khaine shield replaces pistol and majority determines archetype", () => {
  const t = roster("AEL-BOK", [0,3,3,3,3,3,3,3]);
  const leader = t.operatives[0];
  leader.weapons = leader.weapons.map(w => ({ ...w, carried: w.name === "Diresword" }));
  assert.ok(problems(t).length);
  leader.shimmershield = true;
  assert.deepEqual(problems(t), []);
  leader.weapons.find(w => w.name === "Shuriken Pistol").carried = true;
  assert.ok(problems(t).length);
  assert.deepEqual(eligibleArchetypes(t.killteamId, t.operatives), ["Seek And Destroy", "Security"]);
});

test("Decks, random draw and legacy defaults", () => {
  for (const year of [2025,2026]) {
    const { ops, tac } = seasons[year];
    assert.equal(new Set(ops.map(o => o.id)).size, 9);
    assert.equal(new Set(tac.map(t => t.id)).size, 12);
    for (const arch of ["Recon","Infiltration","Security","Seek And Destroy"])
      assert.equal(tac.filter(t => t.archetype === arch).length, 3);
    assert.ok(ops.some(o => o.id === resolveCritOp(o.id, year)));
    const result = resolveCritOp("random", year);
    assert.ok(ops.some(o => o.id === result));
  }
  assert.equal(resolveCritOp("orb"), "orb");
  assert.equal(resolveCritOp("orb", 2026), null);
  assert.equal(resolveCritOp("2026-signal-pulse", 2025), null);
});

test("Kill grades, ties, cap, primary rounding and turn-end VP", () => {
  const sides = [0,1].map(group => ({ group, startOps: 6, normalKills: 3, critVp: 5, tacVp: 8, primaryOp: "crit" }));
  assert.equal(killGrade(sides, 0), 2);
  for (const s of sides) s.season = 2026;
  assert.deepEqual(killThresholds(6,2026), [1,2,3,5,6]);
  assert.equal(killGrade(sides, 0), 3);
  assert.equal(scoreFor(sides,0,false).bonus, 0);
  assert.deepEqual(scoreFor(sides,0,true), { crit:5, tac:6, kill:3, bonus:3, other:0, total:17 });
  sides[1].normalKills = 2;
  assert.equal(scoreFor(sides,0,true).kill, 4);
  sides[0].capturePoints = [true,true,true];
  const next = awardCapturePoints(sides).sides;
  assert.equal(next[0].critVp, 6);
  assert.equal(awardCapturePoints(next).lines.length, 0);
});
