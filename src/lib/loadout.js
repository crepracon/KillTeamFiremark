// Weapon loadouts: which weapons on a saved operative are actually carried,
// and whether that choice is allowed by the team's composition rules.
//
// A weapon is carried unless it says `carried: false`. Teams saved before
// this flag existed have no flag at all, so they keep every weapon and no
// migration ever has to write to saved teams.
//
// Dependency-free so it can be tested with plain Node.

export const isCarried = (w) => w?.carried !== false;
export const carriedWeapons = (weapons) => (weapons || []).filter(isCarried);

// A single name can refer to both the melee and ranged attacks. An old
// profile without a type can only be updated when its name is unique.
export function matchingProfile(weapon, libOp) {
  const matches = (libOp.weapons || []).filter(w => w.name === weapon.name);
  if (matches.length === 1) return matches[0];
  const sameType = matches.filter(w => w.type === weapon.type);
  return sameType.length === 1 ? sameType[0] : undefined;
}

const clean = (s) => String(s ?? "").replace(/[‘’]/g, "'").replace(/\s+/g, " ").trim();

// "Twin Gauss Reapers (Focused)" -> "Twin Gauss Reapers"
export const weaponDisplayName = (name) => clean(name).split(" (")[0].trim();
// Case-insensitive key shared by every profile of one weapon.
export const weaponKey = (name) => weaponDisplayName(name).toLowerCase();

/* ---------------- datacard lookup ---------------- */

export function findLibraryOperative(libTeam, op) {
  const ops = libTeam?.operatives || [];
  const wanted = op?.libraryName || op?.name || "";
  const exact = ops.find((o) => o.name === wanted);
  if (exact) return exact;
  // Older saved teams have no libraryName; a duplicate is called "Name 2".
  const base = wanted.replace(/\s*\(copy\)\s*/gi, "").replace(/\s+\d+$/, "").trim();
  return ops.find((o) => o.name === base) || null;
}

// Splits my saved weapons against the datacard.
//   datacardIds: saved weapons that are one of the datacard's profiles
//   missing:     datacard profiles this operative no longer has
export function compareWithDatacard(weapons, libOp) {
  const unused = (weapons || []).slice();
  const datacardIds = new Set();
  const missing = [];
  for (const lw of libOp?.weapons || []) {
    const sameName = (w) => clean(w.name).toLowerCase() === clean(lw.name).toLowerCase();
    let i = unused.findIndex((w) => sameName(w) && w.type === lw.type);
    if (i < 0) i = unused.findIndex(sameName);
    if (i < 0) { missing.push(lw); continue; }
    datacardIds.add(unused[i].id);
    unused.splice(i, 1);
  }
  return { datacardIds, missing };
}

/* ---------------- composition weapon options ---------------- */

function teamWordSet(teamName) {
  const words = clean(teamName).toLowerCase().split(" ");
  return new Set(words.flatMap((w) => [w, w.replace(/s$/, "")]));
}

// Drops leading team words: "Canoptek Tomb Crawler" -> "Tomb Crawler".
function stripTeamPrefix(name, teamName) {
  const words = clean(name).split(" ");
  const team = teamWordSet(teamName);
  let i = 0;
  while (i < words.length - 1 && team.has(words[i].toLowerCase())) i++;
  return words.slice(i).join(" ");
}

function rulesEntries(rules) {
  return [
    rules?.leader?.name ? rules.leader : null,
    ...(rules?.leader?.options || []),
    ...(rules?.fixedOperatives || []),
    ...(rules?.operatives || []),
    ...(rules?.secondaryPool?.operatives || []),
  ].filter((e) => e?.weaponOptions?.length);
}

// The weaponOptions list that applies to this operative type, or null.
export function weaponOptionsFor(rules, teamName, typeName) {
  const mine = stripTeamPrefix(typeName, teamName).toLowerCase();
  let best = null;
  for (const entry of rulesEntries(rules)) {
    const theirs = stripTeamPrefix(entry.name, teamName).toLowerCase();
    if (mine !== theirs && !mine.endsWith(" " + theirs)) continue;
    if (!best || theirs.length > best.length) best = { length: theirs.length, options: entry.weaponOptions };
  }
  return best?.options || null;
}

// "A or B; C" -> [["A","B"], ["C"]]: one weapon is needed from each slot.
// "One of (A / B)" is the same thing written another way.
function parseOption(text) {
  return clean(text).split(";").map((s) => s.trim()).filter(Boolean).map((slot) => {
    const oneOf = slot.match(/^one of\s*\((.*)\)$/i);
    return (oneOf ? oneOf[1].split("/") : slot.split(/\s+or\s+/i)).map((t) => t.trim()).filter(Boolean);
  });
}

// Resolves an operative's options against its weapon names. Returns null
// when it has no options. `unmatched` lists option text naming a weapon the
// datacard doesn't have; such operatives are never checked.
export function resolveOptions(rules, teamName, op, libOp) {
  const raw = weaponOptionsFor(rules, teamName, op.libraryName || libOp?.name || op.name);
  if (!raw) return null;
  const names = new Map();
  // This choice is an ability on the datacard, never a weapon profile.
  if (raw.some(text => /shimmershield/i.test(text))) names.set("shimmershield", "Shimmershield");
  for (const w of (libOp?.weapons || op.weapons || [])) names.set(weaponKey(w.name), weaponDisplayName(w.name));
  const unmatched = [];
  const options = raw.map((text) => parseOption(text).map((slot) => slot.map((term) => {
    const key = weaponKey(term);
    if (!names.has(key)) unmatched.push(term);
    return { key, label: names.get(key) || term };
  })));
  return { options, unmatched };
}

// True when the ticked weapons fill every slot once, with nothing left over.
function fillsSlots(keys, slots) {
  if (keys.length !== slots.length) return false;
  const fill = (i, left) => {
    if (i === slots.length) return true;
    return slots[i].some((alt) => left.includes(alt.key) && fill(i + 1, left.filter((k) => k !== alt.key)));
  };
  return fill(0, keys);
}

export const carriedKeys = (weapons) =>
  [...new Set(carriedWeapons(weapons).map((w) => weaponKey(w.name)).filter(Boolean))];

export function matchesAnOption(weapons, options) {
  const keys = carriedKeys(weapons);
  return options.some((slots) => fillsSlots(keys, slots));
}

export function describeOptions(options) {
  return options
    .map((slots) => slots
      .map((slot) => {
        const text = slot.map((a) => a.label).join(" or ");
        return slot.length > 1 && slots.length > 1 ? `(${text})` : text;
      })
      .join(" + "))
    .join(", or ");
}

// Plain-language problems for operatives whose weapons don't match an option.
export function weaponOptionViolations(rules, team, libTeam) {
  const out = [];
  for (const op of team.operatives || []) {
    const resolved = resolveOptions(rules, team.name, op, findLibraryOperative(libTeam, op));
    if (!resolved || resolved.unmatched.length) continue;
    const choices = op.shimmershield ? [...(op.weapons || []), { name: "Shimmershield" }] : op.weapons;
    if (matchesAnOption(choices, resolved.options)) continue;
    const who = stripTeamPrefix(op.name || op.libraryName || "Operative", team.name);
    const lead = carriedKeys(op.weapons).length === 0 ? "no weapon ticked, choose" : "choose";
    out.push(`${who}: ${lead} ${describeOptions(resolved.options)}`);
  }
  return out;
}

// The operatives a team starts with when added from the library. Normally one
// of each datacard. When the rules fix the whole roster ("2 Tomb Crawlers +
// 3 Warriors") and every datacard is accounted for, it arrives complete, with
// copies named "Name 2", "Name 3". Teams you pick operatives for, or whose
// datacards don't line up with the fixed list, are left as one of each.
export function libraryRoster(rules, teamName, libOps) {
  const asIs = libOps.map((libOp) => ({ libOp, name: libOp.name }));
  const fixed = rules?.fixedOperatives || [];
  if (!fixed.length || rules.selectionCount !== 0 || rules.operatives?.length) return asIs;
  const strip = (n) => stripTeamPrefix(n, teamName).toLowerCase();
  const find = (ruleName) => {
    const theirs = strip(ruleName);
    return libOps.find((o) => strip(o.name) === theirs)
      || libOps.find((o) => strip(o.name).endsWith(" " + theirs));
  };
  const counts = new Map();
  for (const rule of fixed) {
    const hit = find(rule.name);
    if (!hit) return asIs;
    counts.set(hit, rule.count || 1);
  }
  if (rules.leader?.name) {
    const hit = find(rules.leader.name);
    if (!hit) return asIs;
    if (!counts.has(hit)) counts.set(hit, 1);
  }
  if (counts.size !== libOps.length) return asIs;
  return libOps.flatMap((libOp) => Array.from({ length: counts.get(libOp) }, (_, i) => ({
    libOp, name: i ? `${libOp.name} ${i + 1}` : libOp.name,
  })));
}

// Weapons for an operative freshly added from the library: where it has
// options, only the first option's weapons are ticked.
export function defaultLoadout(rules, teamName, libOp) {
  const resolved = resolveOptions(rules, teamName, libOp, libOp);
  if (!resolved || resolved.unmatched.length) return libOp.weapons;
  const wanted = new Set(resolved.options[0].map((slot) => slot[0].key));
  return libOp.weapons.map((w) => (wanted.has(weaponKey(w.name)) ? w : { ...w, carried: false }));
}

// Weapon limits ("max 1 transdimensional isolator"): counts ticked weapons,
// once per operative however many profiles the weapon has.
export function countCarriedWeapon(operatives, search) {
  return (operatives || []).reduce(
    (n, op) => n + carriedKeys(op.weapons).filter((k) => k.includes(search)).length,
    0,
  );
}
