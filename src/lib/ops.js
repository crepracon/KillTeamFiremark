// Scoring for Approved Ops 2025 and 2026: a shared Crit Op, a secret Tac Op and the
// Kill Op, each worth up to 6 VP, plus a primary op bonus at the end.
//
// A side stores:
//   critVp, tacVp      – VP scored from the Crit and Tac ops
//   tacRevealed        – Tac Op shown to everyone
//   primaryOp          – "crit" | "tac" | "kill", secret until the battle ends
//   vp                 – "Other VP", the manual counter
//   normalKills, smallKills – the kill pips
//   startOps           – operatives it started the battle with
// The Kill Op is never stored; it's worked out from the kill pips.
//
// Dependency-free so it can be tested with plain Node.

export const OP_CAP = 6;
export const OP_KEYS = ["crit", "tac", "kill"];
export const OP_LABEL = { crit: "Crit Op", tac: "Tac Op", kill: "Kill Op" };

const clamp = (n, max = OP_CAP) => Math.max(0, Math.min(max, Math.floor(Number(n) || 0)));

// Kills needed for kill grades 1–5, by the number of enemy operatives at the
// start. This is the Kill Op card table, which Wahapedia only shows as a
// picture, so it was taken from community transcriptions.
export const KILL_GRADE_TABLE = {
  5: [1, 2, 3, 4, 5],
  6: [1, 2, 4, 5, 6],
  7: [1, 3, 4, 6, 7],
  8: [2, 3, 5, 6, 8],
  9: [2, 4, 5, 7, 9],
  10: [2, 4, 6, 8, 10],
  11: [2, 4, 7, 9, 11],
  12: [2, 5, 7, 10, 12],
  13: [3, 5, 8, 10, 13],
  14: [3, 6, 8, 11, 14],
};
export const TABLE_MAX = 14;

// The card stops at 14. Bigger enemy forces (several opposing players) carry
// the table's own pattern on: grade g needs g fifths of them, rounded.
export function killThresholds(enemyCount, season = 2025) {
  if (!(enemyCount > 0)) return null;
  if (season === 2026 && enemyCount === 6) return [1, 2, 3, 5, 6];
  if (enemyCount > TABLE_MAX) return [1, 2, 3, 4, 5].map((g) => Math.round((enemyCount * g) / 5));
  return KILL_GRADE_TABLE[Math.max(5, enemyCount)];
}

export const sideKills = (side) => (side?.normalKills || 0) + Math.floor((side?.smallKills || 0) / 2);

const startCount = (side) => side?.startOps || side?.ops?.length || 0;

// Every operative on opposing sides (allies share a group and don't count).
export function enemyStartCount(sides, idx) {
  const mine = sides[idx]?.group;
  let enemies = sides.filter((s, i) => i !== idx && s.group !== mine);
  if (!enemies.length) enemies = sides.filter((_, i) => i !== idx);
  return enemies.reduce((n, s) => n + startCount(s), 0);
}

export function killGrade(sides, idx) {
  const thresholds = killThresholds(enemyStartCount(sides, idx), sides[idx].season);
  if (!thresholds) return 0;
  const kills = sideKills(sides[idx]);
  return thresholds.filter((needed) => kills >= needed).length;
}

// 1 VP per grade, plus 1 at the end for a grade higher than everyone else's.
export function killVp(sides, idx, ended) {
  const grade = killGrade(sides, idx);
  const best = ended && sides.every((_, i) => i === idx || killGrade(sides, i) < grade);
  return clamp(grade + (best ? 1 : 0));
}

export const tacRevealed = (side) =>
  !!side?.tacRevealed || (side?.tacVp || 0) > 0 || (side?.scoredTacOps || []).length > 0;

export function scoreFor(sides, idx, ended) {
  const side = sides[idx];
  const op = { crit: clamp(side.critVp), tac: clamp(side.tacVp), kill: killVp(sides, idx, ended) };
  const other = Math.max(0, side.vp || 0);
  const bonus = ended && OP_KEYS.includes(side.primaryOp) ? Math.ceil(op[side.primaryOp] / 2) : 0;
  return { ...op, other, bonus, total: op.crit + op.tac + op.kill + other + bonus };
}

// End of the Firefight phase: 1 VP per marked capture pip, into the Crit Op
// (so it can't pass 6), then every pip is cleared. `lines` says what happened.
export function awardCapturePoints(sides) {
  const lines = [];
  const next = sides.map((side) => {
    const marked = (side.capturePoints || []).filter(Boolean).length;
    const before = clamp(side.critVp);
    const critVp = clamp(before + marked);
    if (marked) {
      const capped = critVp - before < marked ? `, Crit Op is at its max of ${OP_CAP}` : "";
      lines.push(`${side.name} +${critVp - before} VP (capture points${capped})`);
    }
    return { ...side, critVp, capturePoints: [false, false, false] };
  });
  return { sides: next, lines };
}
