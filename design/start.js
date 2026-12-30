import "./styles.css";
import "./battle.css";
import "./scan.css";
import { get, update } from "idb-keyval";
import library from "../src/data/kt24_teams.json";
import rules from "../src/data/kt_composition_rules.json";
import meta from "../src/data/kt24_meta.json";
import { fingerprintTeam } from "../src/lib/ruleSignature.js";
import { libraryRoster, defaultLoadout } from "../src/lib/loadout.js";
import { checkTeamComposition } from "../src/lib/composition.js";

const bar = document.createElement("aside");
bar.id = "design-bar";
bar.innerHTML = `
  <strong>Test mode</strong>
  <button id="samples" hidden>Add samples</button>
  <div role="group" aria-label="Compare layouts">
    <button data-layout="original">Original</button>
    <button data-layout="larger">Larger</button>
  </div>`;
const scan = location.hash !== "#compare";
if (scan) {
  document.documentElement.setAttribute("data-scan", "");
  bar.querySelector("strong").textContent = "G · Local test";
  bar.querySelector("div").remove();
}
document.body.prepend(bar);

function choose(layout) {
  document.documentElement.dataset.layout = layout;
  for (const button of bar.querySelectorAll("[data-layout]")) {
    button.setAttribute("aria-pressed", button.dataset.layout === layout);
  }
  if (!scan) localStorage.setItem("design:layout", layout);
}
bar.querySelectorAll("[data-layout]").forEach(b => b.onclick = () => choose(b.dataset.layout));
choose(scan ? "larger" : localStorage.getItem("design:layout") || "original");

function sample(id) {
  const team = library.find(t => t.id === id);
  const composition = rules[team.name];
  const pool = libraryRoster(composition, team.name, team.operatives);
  const entries = id === "TYR-RAV" ? pool.filter(({ libOp }) => libOp.name !== "Ravener Wrecker") : pool;
  const copy = {
    ...team, id: "test-" + id, killteamId: id,
    source: { killteamId: id, dataVersion: meta.dataVersion, ...fingerprintTeam(team) },
    operatives: entries.map(({ libOp, name }, i) => ({
      ...libOp, id: id + "-" + i, name, libraryName: libOp.name,
      weapons: defaultLoadout(composition, team.name, libOp).map((w, j) => ({ ...w, id: id + "-" + i + "-" + j }))
    })),
    equipment: team.equipment.map((e, i) => ({ ...e, selected: i < 2 }))
  };
  if (checkTeamComposition(copy).length) throw new Error("Sample roster needs review");
  return copy;
}

// Only an explicit click can populate an empty preview. Never replace an existing roster.
const samples = bar.querySelector("#samples");
samples.onclick = async () => {
  samples.disabled = true;
  try {
    const teams = [sample("NEC-CAN"), sample("TYR-RAV")];
    await update("kt:teams", current => {
      if (current !== undefined && (!Array.isArray(current) || current.length)) throw new Error("Preview already has teams");
      return teams;
    });
    location.reload();
  } catch (error) {
    samples.disabled = false;
    alert(error.message);
  }
};

async function start() {
  // Ignore invitation links on this isolated preview origin.
  if (location.search) history.replaceState({}, "", location.pathname);
  localStorage.removeItem("kt:gameId");
  await import("../src/main.jsx");
  const teams = await get("kt:teams");
  samples.hidden = !!teams?.length;
}
start();
