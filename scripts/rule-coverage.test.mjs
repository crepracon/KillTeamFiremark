import test from "node:test";
import assert from "node:assert/strict";
import library from "../src/data/kt24_teams.json" with { type: "json" };
import importer from "./transform-data.cjs";
import { matchingProfile } from "../src/lib/loadout.js";
import { fingerprintOperative } from "../src/lib/ruleSignature.js";
import { weaponTip, ruleMentions } from "../src/lib/ruleTips.js";

test("every published weapon rule has a description on its own card", () => {
  for (const team of library) {
    for (const op of team.operatives) {
      assert.ok(op.keywords?.trim(), op.name);
      for (const weapon of op.weapons) {
        for (const tag of weapon.rules.split(",").filter(s => s.trim())) {
          const tip = weaponTip(tag, op.abilities);
          assert.ok(tip.text?.trim(), [team.name, op.name, weapon.name, tag].join(" / "));
        }
      }
    }
  }
});

test("every team has the universal kit and its own equipment with readable rules", () => {
  const universal = t => t.equipment.filter(e => e.id.startsWith("UNIVERSAL-")).map(e => e.id).sort();
  const expected = universal(library.find(t => t.id === "NEC-CAN"));
  assert.equal(new Set(expected).size, 13);
  for (const team of library) {
    assert.deepEqual(universal(team), expected, team.name);
    assert.equal(team.equipment.length, expected.length + (team.id === "IMP-SFV" ? 0 : 4), team.name);
    assert.equal(new Set(team.equipment.map(e => e.name)).size, team.equipment.length);
    for (const entry of [...team.equipment, ...team.ploys, ...team.operatives.flatMap(o => [...o.abilities, ...(o.options || [])])]) {
      assert.ok(entry.name?.trim() && entry.text?.trim(), team.name);
      const hits = ruleMentions(entry.text);
      assert.ok(hits.every((h, i) => h.text && (!i || h.i >= hits[i-1].i + hits[i-1].len)), entry.name);
    }
  }
});

test("the importer preserves each range and leaves blank profiles blank", () => {
  const { operatives: [op] } = importer.transformKillTeam({
    opTypes: [{ isOpType:true, keywords:"SCOUT", weapons:[{ wepName:"Rifle", wepType:"R", profiles:[
      { seq:1, profileName:"Short", WR:'Rng 6", Prc1' },
      { seq:2, profileName:"Long", WR:"" },
      { seq:3, profileName:"Point blank", WR:'Psychic, Rng3", Stun' },
    ]}] }],
  });
  assert.deepEqual(op.weapons.map(w=>w.rules), ['Range 6", Prc1', '', 'Psychic, Range 3", Stun']);
  assert.notEqual(fingerprintOperative(op),fingerprintOperative({...op, keywords:"LEADER"}));
  assert.notEqual(fingerprintOperative(op),fingerprintOperative({...op, options:[{name:"A",text:"B"}]}));
});

test("updating a shared weapon name preserves the melee and ranged versions", () => {
  const op = {weapons: [{name:"Staff", type:"ranged"}, {name:"Staff", type:"melee"}]};
  assert.equal(matchingProfile({name:"Staff",type:"melee"},op),op.weapons[1]);
  assert.equal(matchingProfile({name:"Staff"},op),undefined);
  assert.equal(matchingProfile({name:"Custom"},op),undefined);
});

test("rules retain their full name, qualifiers and card-specific meaning", () => {
  const can = library.find(t => t.id === "NEC-CAN");
  const crawler = can.operatives.find(o => o.name === "Canoptek Tomb Crawler");
  assert.equal(weaponTip("*Dimensional Banishment",crawler.abilities).text, crawler.abilities.find(a=>a.name==="*Dimensional Banishment").text);
  assert.equal(weaponTip("*Dimensional Banishment").text, undefined);
  assert.equal(weaponTip("Hvy(Repos)").label, "Heavy (Reposition only)");
  assert.equal(weaponTip('1" Dev3').label, '1" Devastating 3');
  assert.equal(weaponTip("PrcCrit2").label, "Piercing Crits 2");
  assert.equal(weaponTip("*Tor 0\"", [{name:'*Torrent 0"',text:"Specific"}]).text, "Specific");
  const line = 'Seek Light, Piercing Crits 1, Rng 6", Hot, Accurate 1, control range, Heavy terrain, injured, 1AP';
  assert.deepEqual(ruleMentions(line).map(h=>h.val), line.split(', '));
  assert.deepEqual(ruleMentions('A heavy bolter within range of a target.'), []);
  assert.equal(ruleMentions('OBELISK NODE MATRIX',crawler.abilities)[0].text,crawler.abilities.find(a=>a.name==='Obelisk Node Matrix').text);
});
