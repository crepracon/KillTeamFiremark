import oldCrit from "../data/critops.json" with { type: "json" };
import oldTac from "../data/tacops.json" with { type: "json" };

// Short play aids. Check the cards for full restrictions and timing.
const action = 'From TP2, spend 1 AP on a controlled objective outside enemy control range. ';
const crit = [
  ["Align Data-Spirits", action + "At Ready, control sets alignment for this turn. Convert to clear enemy alignment or take a neutral site. End of turn, earn 1 VP per friendly alignment, up to 2."],
  ["Sacred Ground", action + "Desecrate an uncontested enemy shrine for 1 VP. At turn end, consecrate neutral sites you control, then earn 1 VP per friendly shrine held."],
  ["Key Extraction", action + "Take your key once from the enemy objective for 1 VP. No Dash or redeployment over 6″ while carrying it. Score 1 for majority each turn. At battle end contest the key for 1 or control it for 2. Use the enemy objective if never extracted."],
  ["Signal Pulse", action + "Once a turn activate an unused beacon. Holding two or three objectives immediately earns 1 or 2 VP respectively. Hold any active beacon at turn end for another point."],
  ["Unlock Archeotech", action + "Move your token from home to centre or enemy objective. First move earns 1 or 2 VP respectively. Holding that location at battle end adds 2 or 3. Earn 1 per turn for majority."],
  ["Sequence Code", "From TP2 at Ready, assign distinct numbers 1–6 to objectives. Initiative player chooses home first and centre last. Collect controlled numbers at turn end, clearing the rest. Score your longest consecutive run at battle end, ignoring duplicates."],
];
const nominate = "Each TP from TP2 use a gambit to nominate three operatives that count for Kill Op. Opponent picks two. With fewer than three remaining use all. ";
const tac = {
  Recon: [
    ["Scout Ahead", nominate + "Use friendlies. Finish clear of enemies and over 6″ apart. Both wholly across earn 1, each within 4″ of enemy deployment earns 1. Maximum 2 per turn."],
    ["Flare Signal", "Each turn from TP2 use a gambit to place two sites wholly in enemy territory, over 2″ from midline and neutral edges, over 3″ apart from other sites. Fire a contested site once for 1 VP, maximum 2 per turn."],
    ["Scan Enemy Position", "Scan twice per turn at most, over 6″ from prior scanners. Record enemy base APL within 4″ of each new scanner. Cash in controlled scanners at turn end. Total 6+ earns 1, 8+ earns 2."],
  ],
  "Seek And Destroy": [
    ["Targeted for Elimination", nominate + "Choose enemies. Each target your operatives take out that turn earns 1 VP."],
    ["Blood Rites", "TP2 gambit, place three sites over 4″ apart. Each eligible enemy casualty bloodies one unused site within 3″. Perform a ritual while contesting it to anoint it. At battle end count 1 per bloodied site plus 1 per anointing."],
    ["Trophies", "Drop up to six trophies at eligible enemy casualties. Claim a controlled trophy for 1 VP and remove it. Maximum 2 per turn."],
  ],
  Security: [
    ["Seekers", nominate + "Use friendlies. At turn end earn 1 per separate objective contested by seekers outside enemy control range."],
    ["Secure Perimeter", "Reveal during TP2 gambits. At each turn end from then on earn 1 for keeping enemies from getting wholly inside your territory and 1 for higher total APL within 1″ of midline."],
    ["Ritual", "TP2 gambit, put a site fully across the line and over 5″ from neutral edges. At each turn end earn 1 for control, plus 1 if uncontested. Ignore engaged friendlies for control."],
  ],
  Infiltration: [
    ["Sabotage", "Plant up to two markers within your reach wholly in enemy territory within 1″ of different Heavy features, in separate rooms in close quarters. At turn end enemy control disables them until recaptured. Earn 1 per working marker."],
    ["Place Devices", "Deploy up to two devices at once. Picking one up destroys it. At turn end each device within 4″ of a different enemy contesting an objective earns 1."],
    ["Intercept Enemy Plans", "Intercept a valid enemy within 3″ to carry a plan. Use an empty-handed operative. Twice per turn against distinct targets. Clear plans at turn end, scoring 1 per controlled plan."],
  ],
};
const actions = new Set(["Flare Signal", "Scan Enemy Position", "Blood Rites", "Trophies", ...tac.Infiltration.map(([name]) => name)]);
const idFor = name => "2026-" + name.toLowerCase().replaceAll(" ", "-");
export const seasons = {
  2025: { ...oldCrit, tac: oldTac.universal },
  2026: {
    credit: "Approved Ops 2026 · Quick summaries. Check your cards for full conditions.",
    url: "https://wahapedia.ru/kill-team3/the-rules/approved-ops-2026/",
    ops: [...oldCrit.ops.filter(o => ["secure","loot","transmission"].includes(o.id)),
      ...crit.map(([name, summary]) => ({ id: idFor(name), name, summary }))],
    tac: Object.entries(tac).flatMap(([archetype, entries]) => entries.map(([name, text]) => {
      const reveal = name === "Trophies" ? "first trophy placed" :
        actions.has(name) && !["Flare Signal","Blood Rites"].includes(name) ? "first mission action" : "first applicable strategic gambit";
      return { id: idFor(name), name, archetype,
        description: "**Reveal** · " + reveal + ".\n\n" + text +
          (actions.has(name) ? "\n\n**Mission action** · 1 AP from TP2, outside enemy control range." : "") };
    })),
  },
};
export const critOpById = id => [...seasons[2025].ops, ...seasons[2026].ops].find(o => o.id === id) || null;
export function resolveCritOp(id, season = 2025) {
  const deck = seasons[season].ops;
  if (id === "random") return deck[Math.floor(Math.random() * deck.length)].id;
  return deck.some(o => o.id === id) ? id : null;
}
