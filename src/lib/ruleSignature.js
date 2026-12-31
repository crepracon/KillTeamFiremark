// Shared rules-fingerprinting helpers.
//
// Used by BOTH the app (src/App.jsx) and build-time scripts
// (scripts/generate-fingerprints.mjs) to compute a stable hash of the
// "rules" part of a kill team or operative — the parts that come from
// Games Workshop's rules, not anything the player typed in themselves.
//
// The hash is used purely to detect "did the rules change since I built
// this team", so it does not need to be cryptographically strong — just
// stable (same input -> same output, every time, in every environment)
// and collision-resistant enough for a few hundred small rule sets.
//
// IMPORTANT: this file must stay dependency-free and avoid any
// Node-only or browser-only APIs, since it is imported both by Vite
// (browser/app bundle) and by plain Node scripts.

/**
 * Normalize free-text rules text so formatting-only differences
 * (curly vs straight quotes, en/em dashes, stray markdown bold/italics,
 * inconsistent whitespace) never change the fingerprint.
 */
export function normalizeText(value) {
  if (value === null || value === undefined) return "";
  return String(value)
    // curly single quotes / apostrophes -> straight
    .replace(/[‘’‚‛]/g, "'")
    // curly double quotes -> straight
    .replace(/[“”„‟]/g, '"')
    // hyphen variants / en dash / em dash -> plain hyphen
    .replace(/[‐‑‒–—―]/g, "-")
    // markdown emphasis markers
    .replace(/\*\*/g, "")
    .replace(/[*_`]/g, "")
    // leading markdown list markers
    .replace(/^[ \t]*[-•][ \t]+/gm, "")
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/[ \t]*\n[ \t]*/g, "\n")
    .trim();
}

const norm = (v) => normalizeText(v);
const normField = (v) => (v === null || v === undefined ? "" : normalizeText(String(v)));

function byName(a, b) {
  return norm(a.name).localeCompare(norm(b.name));
}

/** Deterministic stringify: object keys sorted, array order preserved. */
function stableStringify(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(stableStringify).join(",") + "]";
  const keys = Object.keys(value).sort();
  return "{" + keys.map((k) => JSON.stringify(k) + ":" + stableStringify(value[k])).join(",") + "}";
}

// FNV-1a, 64-bit, via BigInt. Plain JS, synchronous, no deps — works
// identically in the browser and in Node.
function fnv1a64(str) {
  let hash = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  const mask = 0xffffffffffffffffn;
  for (let i = 0; i < str.length; i++) {
    hash ^= BigInt(str.charCodeAt(i));
    hash = (hash * prime) & mask;
  }
  return hash.toString(16).padStart(16, "0");
}

function stableHash(value) {
  return fnv1a64(stableStringify(value));
}

/**
 * Hash the rules-relevant fields of a single operative: stats, weapon
 * profiles, and abilities. Ignores id/role/notes/libraryName/anything
 * the player can edit themselves.
 */
export function fingerprintOperative(op) {
  const data = {
    apl: normField(op?.apl),
    move: normField(op?.move),
    save: normField(op?.save),
    wounds: normField(op?.wounds),
    ...(op?.keywords ? { keywords: norm(op.keywords) } : {}),
    ...(op?.options?.length ? {
      options: op.options.map(o => ({ name: norm(o.name), text: norm(o.text) })).sort(byName),
    } : {}),
    weapons: (op?.weapons || [])
      .map((w) => ({
        name: norm(w.name),
        atk: normField(w.atk),
        hit: normField(w.skill),
        dmg: normField(w.dmg),
        type: normField(w.type),
        rules: norm(w.rules),
      }))
      .sort(byName),
    abilities: (op?.abilities || [])
      .map((a) => ({
        name: norm(a.name),
        cost: normField(a.cost),
        text: norm(a.text),
      }))
      .sort(byName),
  };
  return stableHash(data);
}

/** Hash a team's ploys + equipment collectively (name, type, text). */
export function fingerprintPloysEquipment(ploys, equipment) {
  const data = {
    ploys: (ploys || [])
      .map((p) => ({ name: norm(p.name), type: normField(p.type), cp: normField(p.cp), text: norm(p.text) }))
      .sort(byName),
    equipment: (equipment || [])
      .map((e) => ({ name: norm(e.name), type: normField(e.type), text: norm(e.text) }))
      .sort(byName),
  };
  return stableHash(data);
}

/**
 * Hash an entire team's rules content.
 * Returns { teamFp, opFps } where opFps is keyed by each operative's
 * canonical library name (op.libraryName falling back to op.name) —
 * this is what gets stored as source.teamFp / source.opFps.
 */
export function fingerprintTeam(team) {
  const opFps = {};
  for (const op of team?.operatives || []) {
    const key = op.libraryName || op.name;
    if (key) opFps[key] = fingerprintOperative(op);
  }
  const ployEquipFp = fingerprintPloysEquipment(team?.ploys, team?.equipment);
  const teamFp = stableHash({
    ops: Object.keys(opFps).sort().map((k) => opFps[k]),
    ployEquipFp,
  });
  return { teamFp, opFps };
}

/** Strip every "id" field recursively (used to compare team content ignoring regenerated ids). */
function stripIds(value) {
  if (Array.isArray(value)) return value.map(stripIds);
  if (value && typeof value === "object") {
    const out = {};
    for (const k of Object.keys(value)) {
      if (k === "id") continue;
      out[k] = stripIds(value[k]);
    }
    return out;
  }
  return value;
}

/**
 * Content hash of a whole team, ignoring every id. Used to detect
 * "is this the same team I already have" when restoring a backup file,
 * regardless of regenerated ids.
 */
export function teamContentHash(team) {
  return stableHash(stripIds(team));
}
