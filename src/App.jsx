import React, { useState, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import {
  Plus, Minus, Trash2, X, Check, ChevronLeft, ChevronRight,
  Shield, Swords, Skull, Play, RotateCcw, Users, Crosshair, Target,
  Zap, Flag, Pencil, ArrowLeft, Footprints, Package, ScrollText, Copy, Search,
  Square, CheckSquare, Eye, EyeOff, Dice6, ClipboardList, Lock, UserX, Download, Upload, Share2, Undo2,
  ArrowUp, ArrowDown, ListOrdered,
} from "lucide-react";
import { get as idbGet, set as idbSet, setMany as idbSetMany } from "idb-keyval";
import { db, getPlayerId, generateGameCode, normalizeGame, deepNormalize, describeOnlineError, withTimeout, isOnlineError } from "./firebase.js";
import { ref as fbRef, onValue as fbOnValue, update as fbUpdate, set as fbSet, push as fbPush, get as fbGet, runTransaction as fbTransaction } from "firebase/database";
import libraryTeams from "./data/kt24_teams.json";
import { seasons, critOpById, resolveCritOp } from "./lib/seasons.js";
import { effectiveApl as calculateApl, matrixWeaponRules } from "./lib/matrix.js";
import { ScoreToggle, OperativePicker } from "../design/BattleTools.jsx";
import { ScanTabs, ScanSummary } from "../design/Scan.jsx";
import { checkTeamComposition, eligibleArchetypes } from "./lib/composition.js";
import compositionRules from "./data/kt_composition_rules.json";
import jointOpsData from "./data/joint_ops.json";
import ktMeta from "./data/kt24_meta.json";
import baselineFingerprints from "./data/kt24_rules_baseline.json";
import { fingerprintTeam, teamContentHash, normalizeText } from "./lib/ruleSignature.js";
import {
  isCarried, carriedWeapons, weaponKey, findLibraryOperative, compareWithDatacard, matchingProfile,
  defaultLoadout, libraryRoster,
} from "./lib/loadout.js";

const scan = import.meta.env.MODE !== "design" || document.documentElement.hasAttribute("data-scan");
import {
  getTurnOrder, getTurnPos, currentSideIdx, previousSideIdx, moveItem, turnPosAfterReorder, turnOrderWithout,
  strategyCp, confirmInitiative,
} from "./lib/turns.js";
import {
  OP_CAP, OP_KEYS, OP_LABEL, killThresholds, sideKills, enemyStartCount, killGrade, scoreFor, tacRevealed,
  awardCapturePoints,
} from "./lib/ops.js";

/* ------------------------------------------------------------------ */
/* storage                                                            */
/* ------------------------------------------------------------------ */
const store = {
  async load(key, fallback) {
    try {
      const val = await idbGet(key);
      return val !== undefined ? val : fallback;
    } catch {
      return fallback;
    }
  },
  async save(key, value) {
    try {
      await idbSet(key, value);
    } catch (e) {
      console.error("save failed", e);
    }
  },
};

// Safety-net snapshots of kt:teams, taken before any migration or
// "Apply update" so a bad migration/update can always be rolled back.
// Keeps the last 5. Never read by anything except the "Restore previous
// version" UI — it has no effect on normal app behaviour.
const TEAMS_SNAPSHOT_KEY = "kt:teamsBackups";
const MAX_TEAM_SNAPSHOTS = 5;

async function pushTeamsSnapshot(teams) {
  if (!teams || teams.length === 0) return;
  const existing = (await idbGet(TEAMS_SNAPSHOT_KEY)) ?? [];
  const next = [{ ts: new Date().toISOString(), teams }, ...existing].slice(0, MAX_TEAM_SNAPSHOTS);
  await idbSet(TEAMS_SNAPSHOT_KEY, next);
}

async function loadTeamsSnapshots() {
  try {
    return (await store.load(TEAMS_SNAPSHOT_KEY, [])) || [];
  } catch {
    return [];
  }
}

const uid = () => Math.random().toString(36).slice(2, 9);

const TEAM_CODE_PREFIX = "KT1:";

function encodeTeamCode(team) {
  const json = JSON.stringify(team);
  const b64 = btoa(unescape(encodeURIComponent(json)));
  return TEAM_CODE_PREFIX + b64;
}

function decodeTeamCode(code) {
  const trimmed = code.trim();
  const b64 = trimmed.startsWith(TEAM_CODE_PREFIX) ? trimmed.slice(TEAM_CODE_PREFIX.length) : trimmed;
  const json = decodeURIComponent(escape(atob(b64)));
  const team = JSON.parse(json);
  if (!team || typeof team !== "object" || !Array.isArray(team.operatives)) throw new Error("Invalid team code");
  return team;
}

const SHORT_CODE_RX = /^[A-Za-z0-9]{4,10}$/;

// Uploads the team to Firebase under a short random code (same scheme as
// the live-game join codes) so it can be shared as a few characters
// instead of the whole team blob. Throws if the write fails (e.g. DB
// rules reject the path) — callers should fall back to encodeTeamCode.
async function uploadTeamCode(team) {
  const code = generateGameCode();
  await fbSet(fbRef(db, `sharedTeams/${code}`), team);
  return code;
}

async function resolveTeamCode(input) {
  const trimmed = input.trim();
  if (!trimmed.startsWith(TEAM_CODE_PREFIX) && SHORT_CODE_RX.test(trimmed)) {
    const snapshot = await fbGet(fbRef(db, `sharedTeams/${trimmed.toUpperCase()}`));
    if (!snapshot.exists()) throw new Error("Code not found");
    const team = deepNormalize(snapshot.val());
    if (!team || typeof team !== "object" || !Array.isArray(team.operatives)) throw new Error("Invalid shared team");
    return team;
  }
  return decodeTeamCode(trimmed);
}

function cloneTeamFresh(team) {
  return {
    ...team,
    id: uid(),
    operatives: (team.operatives || []).map((o) => ({
      ...o, id: uid(),
      weapons: (o.weapons || []).map((w) => ({ ...w, id: uid() })),
    })),
    ploys: (team.ploys || []).map((p) => ({ ...p, id: uid() })),
    equipment: (team.equipment || []).map((e) => ({ ...e, id: uid() })),
  };
}

// Prepends Vite's configured base path so absolute-looking asset paths
// (e.g. "/firemark.png") still resolve when the app is hosted on a
// sub-path, like a GitHub Pages project site.
const withBase = (path) => import.meta.env.BASE_URL + path.replace(/^\//, "");
const gameLink = (id) => new URL("?game=" + encodeURIComponent(id), window.location.href).href;

const MOD_RX = /([+-]\d+(?:\s*(?:CP|AP|VP|Damage|Wound|Attack|Move|Save|inch)s?)?|\b\d+D\d+|\bD\d+\b|\b[3-6]\+|\b\d+\s*(?:CP|AP|VP)\b|(?:Piercing|Lethal|Blast|Torrent|Devastating|Sustained|Grav)\s+\d+["+]?|\b(?:Heavy|Ceaseless|Balanced|Rending|Stun|Silent|Brutal|Fusillade|Indirect|Limited|Relentless|Psychic|Seek|Reroll|Explosive|No Cover)\b|\[\d+AP\]|\[Free\]|\b\d+"|\bin the first turning point\b|\bmarkers? up to\b|\bone player\b)/gi;
const CAPS_RX = /\b[A-Z]{3,}(?:\s+[A-Z]{2,})*\b/g;

const RULE_GLOSSARY = {
  'heavy':          'Moving and using this weapon are mutually exclusive during an activation or counteraction, except for the move shown in brackets. Guard is allowed.',
  'ceaseless':      'Re-roll any of your attack dice results of one result (e.g. all results of 2).',
  'balanced':       'Re-roll one of your attack dice.',
  'rending':        'If you retain any critical successes, you can retain one of your normal successes as a critical success instead.',
  'stun':           'If you retain any critical successes, subtract 1 from the target\'s APL until the end of its next activation.',
  'silent':         'An operative can perform the Shoot action with this weapon while it has a Conceal order.',
  'brutal':         'Your opponent can only block with critical successes.',
  'fusillade':      'This operative performs 2 attack sequences instead of 1 when using this weapon.',
  'indirect':       'Can target operatives not in line of sight, provided they are within range.',
  'limited':        'After using this weapon the stated number of times, the operative no longer has it.',
  'relentless':     'Re-roll any of your attack dice.',
  'psychic':        'Can only be used by a PSYKER operative.',
  'seek light':     'Ignore Light terrain for targeting concealed operatives. Cover saves still apply.',
  'seek':           'Ignore terrain cover for targeting concealed operatives. Cover saves still apply.',
  'reroll':         'Re-roll any or all dice in the attack sequence.',
  'explosive':      'After the attack sequence, each operative within 2" of the target suffers 1 hit (no critical hits).',
  'no cover':       'Cover has no effect against this weapon.',
  'piercing crits': 'If you retain one or more critical successes, the defender rolls X fewer defence dice in total.',
  'piercing':       'The defender rolls X fewer defence dice.',
  'lethal':         'Your successes equal to or greater than X are critical successes, e.g. Lethal 5+.',
  'blast':          'After the primary shot, roll separately for each other operative visible to the primary target within X″ of it. Include friendlies and concealed operatives. Apply the primary target’s cover and obscured status.',
  'torrent':        'Choose additional valid targets within X″ of the primary target and outside friendly control range. Resolve each shot separately in any order.',
  'devastating':    'Each retained critical success immediately inflicts X damage on the target. If it starts with a distance (e.g. 1" Devastating X), inflict X damage on that operative and each other operative visible and within that distance.',
  'sustained':      'Each critical success scores X additional normal hits.',
  'grav':           'If the attack roll equals or exceeds the target\'s Save, discard all of their retained saves.',
  'saturate':       'The defender cannot retain cover saves.',
  'hot':            'After use, roll one D6: if the result is less than the weapon\'s Hit stat, inflict damage on this operative equal to the result × 2.',
  'shock':          'The first time you strike with a critical success in each sequence, also discard one of your opponent\'s unresolved normal successes (or a critical success if there are none).',
  'severe':         'With no critical successes, upgrade one normal success to critical. This triggers Devastating and Piercing Crits, but neither Punishing nor Rending.',
  'punishing':      'If you retain any critical successes, you can retain one of your fails as a normal success instead of discarding it.',
  'accurate':       'You can retain up to X attack dice as normal successes without rolling them. If more than one source gives this weapon Accurate, you can use Accurate 2 instead.',
  'range':          'Only operatives within X" of the active operative can be valid targets.',
  'vantage':        'Against an Engage order, shooting from at least 2″ higher grants Accurate 1, or Accurate 2 at 4″. From 2″ above, Light cover alone cannot hide a visible concealed target, but it can retain two normal saves or one critical save. When shooting up, a rampart above the targeting line within the target’s control range intervenes. A qualifying Heavy rampart gives Heavy cover.',
};

const WR_ABBREV = {
  'sat': 'saturate', 'hvy': 'heavy', 'sil': 'silent', 'bal': 'balanced',
  'rnd': 'rending',  'sev': 'severe', 'prc': 'piercing', 'prccrit': 'piercing crits',
  'lim': 'limited',  'tor': 'torrent', 'dev': 'devastating', 'acc': 'accurate',
};

function findWeapRuleKey(ruleText) {
  const raw = (ruleText || '').trim();
  const direct = findGlossaryKey(raw);
  if (direct) return direct;
  // Strip leading distance ("1\" "), trailing parens+content, trailing digits/quotes/symbols
  const stripped = raw
    .replace(/^\d+["”]\s*/i, '')
    .replace(/\s*\(.*$/, '')
    .replace(/[\d"”*+\s]+$/, '')
    .toLowerCase()
    .replace(/\s+/g, '');
  return WR_ABBREV[stripped] || (RULE_GLOSSARY[stripped] ? stripped : null);
}

function findGlossaryKey(text) {
  const lower = text.toLowerCase();
  for (const key of Object.keys(RULE_GLOSSARY)) {
    if (lower === key || lower.startsWith(key + ' ') || lower.startsWith(key + '\t')) return key;
    if (lower.replace(/\s+\d+.*$/, '') === key) return key;
  }
  return null;
}

let searchQ = "";
let _setRuleTooltip = null;

function RuleTip({ word, gkey }) {
  const handleClick = (e) => {
    e.stopPropagation();
    if (!_setRuleTooltip) return;
    const rect = e.currentTarget.getBoundingClientRect();
    _setRuleTooltip({ name: word, text: RULE_GLOSSARY[gkey], rect });
  };
  return <span className="mod-hl rule-tip" onClick={handleClick}>{word}</span>;
}

function injuredHit(skill) {
  if (!skill) return skill;
  const n = parseInt(skill, 10);
  if (isNaN(n)) return skill;
  return (n + 1) + "+";
}

function shl(text) {
  if (!searchQ || searchQ.length < 2 || !text) return text;
  const esc = searchQ.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const parts = String(text).split(new RegExp(`(${esc})`, "gi"));
  if (parts.length === 1) return text;
  return parts.map((p, i) => i % 2 === 1 ? <span key={i} className="search-hl">{p}</span> : p);
}

function highlightMods(text) {
  if (!text) return null;
  const hits = [];
  if (searchQ && searchQ.length >= 2) {
    const esc = searchQ.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    for (const m of text.matchAll(new RegExp(esc, "gi")))
      hits.push({ i: m.index, len: m[0].length, val: m[0], cls: "search-hl" });
  }
  for (const m of text.matchAll(new RegExp(MOD_RX.source, 'gi'))) {
    if (!hits.some(h => m.index < h.i + h.len && m.index + m[0].length > h.i))
      hits.push({ i: m.index, len: m[0].length, val: m[0], cls: 'mod-hl', gkey: findGlossaryKey(m[0]) });
  }
  for (const m of text.matchAll(new RegExp(CAPS_RX.source, 'g'))) {
    if (!hits.some(h => m.index < h.i + h.len && m.index + m[0].length > h.i))
      hits.push({ i: m.index, len: m[0].length, val: m[0], cls: 'caps-hl' });
  }
  hits.sort((a, b) => a.i - b.i);
  const parts = [];
  let last = 0;
  for (const h of hits) {
    if (h.i < last) continue;
    if (h.i > last) parts.push(text.slice(last, h.i));
    parts.push(h.gkey
      ? <RuleTip key={h.i} word={h.val} gkey={h.gkey} />
      : <span key={h.i} className={h.cls}>{h.val}</span>);
    last = h.i + h.len;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts.length ? parts : text;
}

function renderNotePara(text) {
  if (!text) return null;
  // Format: "[1AP] Ability Name: rest of description"
  const m = text.match(/^(\[\d+AP\]|\[Free\])\s+([^:]+):([\s\S]*)$/i);
  if (m) {
    return (
      <><span className="mod-hl">{m[1]}</span>{' '}
        <span className="note-name">{m[2].trim()}</span>:{highlightMods(m[3])}</>
    );
  }
  return highlightMods(text);
}

const GROUP_COLORS = ["#e9a23b", "#46a7bd", "#d6453f", "#5fae6e", "#a87bd6", "#d68a46"];

const KT_ID_MAP = {
  "Legion Of The Damned":"IMP-LOTD", "Nobz Mob":"ORK-NOB",
  "Angels Of Death":"IMP-AOD","Battleclade":"IMP-BC","Blades Of Khaine":"AEL-BOK",
  "Blooded":"CHAOS-BLD","Brood Brothers":"TYR-BBRO","Canoptek Circle":"NEC-CAN",
  "Celestian Insidiants":"IMP-CI","Chaos Cult":"CHAOS-CULT","Corsair Voidscarred":"AEL-COR",
  "Death Korps":"IMP-DKK","Deathwatch":"IMP-DW","Elucidian Starstriders":"IMP-ESS",
  "Exaction Squad":"IMP-AES","Exodite Dragon Masters":"AEL-EXO","Farstalker Kinband":"TAU-FSKB","Fellgor Ravagers":"CHAOS-FELL",
  "Gellerpox Infected":"CHAOS-GPI","Goremongers":"CHAOS-GORE","Hand Of The Archon":"AEL-HOTA",
  "Hearthkyn Salvagers":"VOT-HKS","Hernkyn Yaegirs":"VOT-HKY","Hierotek Circle":"NEC-HIER",
  "Hunter Clade":"IMP-HC","Imperial Navy Breachers":"IMP-INB","Inquisitorial Agents":"IMP-INQ",
  "Kasrkin":"IMP-KAS","Kommandos":"ORK-KOM","Legionaries":"CHAOS-LEG","Mandrakes":"AEL-MND",
  "Murderwing":"CHAOS-MW","Nemesis Claw":"CHAOS-NC","Novitiates":"IMP-NOV",
  "Pathfinders":"TAU-PF","Phobos Strike Team":"IMP-PHO","Plague Marines":"CHAOS-PM",
  "Ratlings":"IMP-RAT","Raveners":"TYR-RAV","Sanctifiers":"IMP-SANC","Scout Squad":"IMP-SCT",
  "Spectre Squad":"IMP-SPECT","Strike Force Variel":"IMP-SFV","Tempestus Aquilon":"IMP-TEMPAQ",
  "Vespid Stingwings":"TAU-VESP","Void-Dancer Troupe":"AEL-VDT","Warp Coven":"CHAOS-WC",
  "Wolf Scouts":"IMP-WS","Wrecka Krew":"ORK-WK","Wyrmblade":"TYR-WB",
  "XV26 Stealth Battlesuits":"TAU-XV26",
};

/* ------------------------------------------------------------------ */
/* rules-version fingerprinting                                      */
/* ------------------------------------------------------------------ */
// Bump this whenever a new one-time migration step is added below in
// runSchemaMigrations(). Existing installs run every step with an
// index >= their stored kt:schemaVersion, then save the new version —
// so each step only ever runs once per device.
const SCHEMA_VERSION = 1;

// killteamId -> { teamFp, opFps } for the CURRENT library data, computed
// once at module load (libraryTeams is a static import, so this never
// goes stale within a session).
const LIBRARY_FP_BY_KTID = {};
for (const lt of libraryTeams) {
  const ktid = KT_ID_MAP[lt.name] || lt.id;
  if (ktid) LIBRARY_FP_BY_KTID[ktid] = fingerprintTeam(lt);
}

function libraryTeamByKtId(ktid) {
  return libraryTeams.find((l) => (KT_ID_MAP[l.name] || l.id) === ktid) || null;
}

// A team is flagged once it has a source stamp AND the current library
// fingerprint for that killteamId no longer matches it. Teams with no
// source (homebrew, or never matched a library team) are never flagged.
function isTeamFlagged(team) {
  if (!team?.source?.killteamId) return false;
  const current = LIBRARY_FP_BY_KTID[team.source.killteamId];
  if (!current) return false;
  return current.teamFp !== team.source.teamFp;
}

// Builds the `source` stamp for a team freshly added from the library.
function makeSourceStamp(killteamId, libTeam) {
  const { teamFp, opFps } = fingerprintTeam(libTeam);
  return { killteamId, dataVersion: ktMeta.dataVersion, teamFp, opFps };
}

// One-time migration: give existing teams that predate the `source`
// stamp a baseline stamp, matched on killteamId + operative
// libraryName against the May 31 2026 baseline snapshot (NOT whatever
// the live library happens to contain right now — that could already
// be a newer dataset by the time this runs). Teams that don't match a
// baseline team are left unstamped and are never flagged.
function stampSourceFromBaseline(team) {
  if (team.source) return team; // never overwrite an existing stamp
  const killteamId = team.killteamId;
  if (!killteamId) return team; // no fill possible, leave untouched
  const baseline = baselineFingerprints.teams[killteamId];
  if (!baseline) return team;
  const opFps = {};
  for (const op of team.operatives || []) {
    const key = op.libraryName;
    if (key && baseline.opFps[key] !== undefined) opFps[key] = baseline.opFps[key];
  }
  if (!Object.keys(opFps).length) return team;
  return {
    ...team,
    source: {
      killteamId,
      dataVersion: baselineFingerprints.dataVersion,
      teamFp: baseline.teamFp,
      opFps,
    },
  };
}

// Ordered list of one-time migration steps. Each step may ONLY fill in
// missing fields — never rename an operative, never re-add a removed
// weapon/ability, never overwrite a non-empty value.
const SCHEMA_MIGRATIONS = [
  // v0 -> v1: stamp pre-existing teams with their baseline source fingerprint.
  (teams) => teams.map(stampSourceFromBaseline),
];

function runSchemaMigrations(teams, fromVersion) {
  let next = teams;
  for (let v = fromVersion; v < SCHEMA_VERSION; v++) {
    const step = SCHEMA_MIGRATIONS[v];
    if (step) next = step(next);
  }
  return next;
}

// --- Review-screen diff + update helpers -----------------------------

function fieldsDiffer(a, b) {
  return normalizeText(a) !== normalizeText(b);
}

// Compares one of my operatives against its current library counterpart
// and returns a plain-language list of what changed (stats, weapons I
// still have, abilities) plus any abilities/weapons the library added
// or removed, purely for display on the Review screen.
function diffOperative(myOp, libOp) {
  if (!libOp) return { notInCurrentRules: true, changes: [] };
  const changes = [];
  const statLabels = { apl: "APL", move: "Move", save: "Save", wounds: "Wounds" };
  for (const [key, label] of Object.entries(statLabels)) {
    if (fieldsDiffer(myOp[key], libOp[key])) {
      changes.push({ kind: "stat", label, from: myOp[key], to: libOp[key] });
    }
  }
  if (fieldsDiffer(myOp.keywords, libOp.keywords)) {
    changes.push({ kind: "ability", label: "Datacard keywords", details: [libOp.keywords || "None"] });
  }
  const optionRules = o => (o.options || []).map(a => a.name + " " + a.text).sort().join("\n");
  if (fieldsDiffer(optionRules(myOp), optionRules(libOp))) {
    changes.push({ kind: "ability", label: "Optional rules", details: [(libOp.options || []).map(o => o.name).join(", ") || "None"] });
  }
  for (const w of myOp.weapons || []) {
    const libW = matchingProfile(w, libOp);
    if (!libW) continue; // weapon no longer exists in current rules; shown separately below
    const wChanges = [];
    if (fieldsDiffer(w.atk, libW.atk)) wChanges.push(`ATK ${w.atk} → ${libW.atk}`);
    if (fieldsDiffer(w.skill, libW.skill)) wChanges.push(`HIT ${w.skill} → ${libW.skill}`);
    if (fieldsDiffer(w.dmg, libW.dmg)) wChanges.push(`DMG ${w.dmg} → ${libW.dmg}`);
    if (fieldsDiffer(w.rules, libW.rules)) wChanges.push(`Rules "${w.rules || "—"}" → "${libW.rules || "—"}"`);
    if (wChanges.length) changes.push({ kind: "weapon", label: w.name + (libOp.weapons.filter(x => x.name === w.name).length > 1 ? " (" + w.type + ")" : ""), details: wChanges });
  }
  const myAbilityNames = new Set((myOp.abilities || []).map((a) => a.name));
  for (const a of myOp.abilities || []) {
    const libA = (libOp.abilities || []).find((la) => la.name === a.name);
    if (libA && fieldsDiffer(a.text, libA.text)) {
      changes.push({ kind: "ability", label: a.name, details: ["Text updated"] });
    } else if (!libA) {
      changes.push({ kind: "ability-removed", label: a.name });
    }
  }
  for (const a of libOp.abilities || []) {
    if (!myAbilityNames.has(a.name)) changes.push({ kind: "ability-added", label: a.name });
  }
  return { notInCurrentRules: false, changes };
}

// Full diff of a saved team against its current library counterpart,
// for the Review screen. Does not mutate anything.
function diffTeamAgainstLibrary(team, libTeam) {
  const operatives = (team.operatives || []).map((op) => {
    const libOp = (libTeam.operatives || []).find((lo) => lo.name === (op.libraryName || op.name));
    return { name: op.name, ...diffOperative(op, libOp) };
  });
  const myPloyNames = new Set((team.ploys || []).map((p) => p.name));
  const myEquipNames = new Set((team.equipment || []).map((e) => e.name));
  const ployChanges = [];
  for (const p of team.ploys || []) {
    const libP = (libTeam.ploys || []).find((lp) => lp.name === p.name);
    if (libP && fieldsDiffer(p.text, libP.text)) ployChanges.push({ label: p.name, kind: "changed" });
  }
  for (const p of libTeam.ploys || []) {
    if (!myPloyNames.has(p.name)) ployChanges.push({ label: p.name, kind: "new" });
  }
  const equipChanges = [];
  for (const e of team.equipment || []) {
    const libE = (libTeam.equipment || []).find((le) => le.name === e.name);
    if (libE && fieldsDiffer(e.text, libE.text)) equipChanges.push({ label: e.name, kind: "changed", text: libE.text });
  }
  for (const e of libTeam.equipment || []) {
    if (!myEquipNames.has(e.name)) equipChanges.push({ label: e.name, kind: "new" });
  }
  return { operatives, ployChanges, equipChanges };
}

// "Apply update": updates rules fields only (stats, profiles of weapons
// I still have — matched by name, abilities, ploy/equipment text).
// Keeps my team name, operative names, notes, and which operatives and
// weapons I chose. New ploys/equipment from the library are added
// (equipment starts unselected); mine are never removed. Operative
// types no longer in the current rules are kept and flagged.
function applyRulesUpdate(team, libTeam) {
  const operatives = (team.operatives || []).map((op) => {
    const libOp = (libTeam.operatives || []).find((lo) => lo.name === (op.libraryName || op.name));
    if (!libOp) return { ...op, notInCurrentRules: true };
    const weapons = (op.weapons || []).map((w) => {
      const libW = matchingProfile(w, libOp);
      if (!libW) return w;
      return { ...w, atk: libW.atk, skill: libW.skill, dmg: libW.dmg, rules: libW.rules, type: libW.type, rc: libW.rc };
    });
    return {
      ...op,
      apl: libOp.apl, move: libOp.move, save: libOp.save, wounds: libOp.wounds,
      weapons,
      abilities: libOp.abilities,
      keywords: libOp.keywords,
      options: libOp.options || [],
      notInCurrentRules: false,
    };
  });
  const libPloyByName = {};
  (libTeam.ploys || []).forEach((p) => { libPloyByName[p.name] = p; });
  const myPloyNames = new Set((team.ploys || []).map((p) => p.name));
  const ploys = (team.ploys || []).map((p) => {
    const libP = libPloyByName[p.name];
    return libP ? { ...p, type: libP.type, cp: libP.cp, text: libP.text } : p;
  });
  const newPloys = (libTeam.ploys || []).filter((p) => !myPloyNames.has(p.name)).map((p) => ({ ...p, id: uid() }));

  const libEquipByName = {};
  (libTeam.equipment || []).forEach((e) => { libEquipByName[e.name] = e; });
  const myEquipNames = new Set((team.equipment || []).map((e) => e.name));
  const equipment = (team.equipment || []).map((e) => {
    const libE = libEquipByName[e.name];
    return libE ? { ...e, text: libE.text } : e;
  });
  const newEquipment = (libTeam.equipment || []).filter((e) => !myEquipNames.has(e.name)).map((e) => ({ ...e, id: uid(), selected: false }));

  const { teamFp, opFps } = fingerprintTeam(libTeam);
  return {
    ...team,
    operatives,
    ploys: [...ploys, ...newPloys],
    equipment: [...equipment, ...newEquipment],
    source: { ...team.source, killteamId: team.source?.killteamId, dataVersion: ktMeta.dataVersion, teamFp, opFps },
  };
}

// "Keep my version": re-stamps with the current library fingerprints so
// the team stops being flagged, without changing any of my data.
function restampKeepMine(team, libTeam) {
  const { teamFp, opFps } = fingerprintTeam(libTeam);
  return { ...team, source: { ...team.source, dataVersion: ktMeta.dataVersion, teamFp, opFps } };
}

/* ------------------------------------------------------------------ */
/* seed data                                                          */
/* ------------------------------------------------------------------ */
const seedTeams = () => [
  {
    id: uid(),
    name: "Example Cadre",
    faction: "Sample roster — edit or delete me",
    cpStart: 1,
    operatives: [
      {
        id: uid(), name: "Squad Leader", role: "Leader", apl: 3, move: 6,
        save: 3, wounds: 9,
        weapons: [{ id: uid(), name: "Sidearm", atk: 4, skill: 3, dmg: "3/4" }],
        notes: "",
      },
      {
        id: uid(), name: "Marksman", role: "Sniper", apl: 2, move: 6,
        save: 4, wounds: 7,
        weapons: [{ id: uid(), name: "Long rifle", atk: 4, skill: 2, dmg: "4/5" }],
        notes: "",
      },
      {
        id: uid(), name: "Trooper", role: "Warrior", apl: 2, move: 6,
        save: 4, wounds: 7,
        weapons: [{ id: uid(), name: "Carbine", atk: 4, skill: 4, dmg: "3/4" }],
        notes: "",
      },
    ],
    ploys: [
      { id: uid(), name: "Inspiring Order", type: "strategy", cp: 1, text: "An example strategic ploy. Replace with your own." },
      { id: uid(), name: "Covering Fire", type: "firefight", cp: 1, text: "An example firefight ploy. Replace with your own." },
    ],
    equipment: [
      { id: uid(), name: "Ammo Cache", text: "Illustrative equipment entry.", selected: false },
      { id: uid(), name: "Barricade", text: "Illustrative equipment entry.", selected: false },
    ],
  },
];

/* ------------------------------------------------------------------ */
/* shared components                                                  */
/* ------------------------------------------------------------------ */
function Stepper({ value, onChange, min = 0, max = 99, label }) {
  return (
    <div className="stepper">
      <button className="step-btn" onClick={() => onChange(Math.max(min, value - 1))} aria-label={`decrease ${label}`}>
        <Minus size={16} />
      </button>
      <div className="step-val">
        <span className="step-num">{value}</span>
        {label && <span className="step-lbl">{label}</span>}
      </div>
      <button className="step-btn" onClick={() => onChange(Math.min(max, value + 1))} aria-label={`increase ${label}`}>
        <Plus size={16} />
      </button>
    </div>
  );
}

function BackButton({ onBack }) {
  return <button type="button" className="modal-back view-ok" onClick={onBack}><ArrowLeft size={18} aria-hidden="true" /> Back</button>;
}

function Modal({ title, onClose, children, wide }) {
  return (
    <div className="modal-scrim" onClick={onClose}>
      <div className={"modal" + (wide ? " modal-wide" : "")} onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <BackButton onBack={onClose} />
          <h3>{title}</h3>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}

function Field({ label, children }) {
  return (
    <label className="field">
      <span className="field-lbl">{label}</span>
      {children}
    </label>
  );
}

/* ------------------------------------------------------------------ */
/* TEAMS                                                              */
/* ------------------------------------------------------------------ */
function TeamsView({ teams, setTeams, storagePersisted }) {
  const [editing, setEditing] = useState(null);
  const [reviewing, setReviewing] = useState(null);
  const [showLibrary, setShowLibrary] = useState(false);
  const [showRules, setShowRules] = useState(false);
  const [showJointOps, setShowJointOps] = useState(false);
  const [showSnapshots, setShowSnapshots] = useState(false);
  const [snapshots, setSnapshots] = useState([]);
  const fileInputRef = useRef(null);
  const [backupMsg, setBackupMsg] = useState("");
  const [showCodeImport, setShowCodeImport] = useState(false);
  const [codeInput, setCodeInput] = useState("");
  const [codeErr, setCodeErr] = useState("");
  const [codeBusy, setCodeBusy] = useState(false);

  const flashBackupMsg = (msg) => {
    setBackupMsg(msg);
    setTimeout(() => setBackupMsg(""), 3500);
  };

  const exportTeams = () => {
    const blob = new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), teams }, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `killteam-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const importTeams = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(reader.result);
        const imported = Array.isArray(parsed) ? parsed : parsed.teams;
        if (!Array.isArray(imported)) throw new Error("bad format");
        const existingHashes = new Set(teams.map(teamContentHash));
        const toAdd = imported.filter((t) => !existingHashes.has(teamContentHash(t)));
        const skipped = imported.length - toAdd.length;
        const withNewIds = toAdd.map(cloneTeamFresh);
        setTeams((prev) => [...prev, ...withNewIds]);
        flashBackupMsg(
          `Restored ${withNewIds.length} team(s) from backup.` +
          (skipped > 0 ? ` Skipped ${skipped} already in your teams.` : "")
        );
      } catch {
        flashBackupMsg("Couldn't read that file — make sure it's a Kill Team backup JSON file.");
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  };

  const importFromCode = async () => {
    setCodeBusy(true);
    try {
      const decoded = await resolveTeamCode(codeInput);
      const fresh = cloneTeamFresh(decoded);
      setTeams((prev) => [...prev, fresh]);
      setShowCodeImport(false);
      setCodeInput("");
      setCodeErr("");
      flashBackupMsg(`Added "${fresh.name || "team"}" from code.`);
    } catch {
      setCodeErr("That code wasn't found — double check it and try again.");
    }
    setCodeBusy(false);
  };

  const addFromLibrary = (libTeam) => {
    const killteamId = KT_ID_MAP[libTeam.name] || libTeam.id;
    const copy = {
      ...libTeam,
      id: uid(),
      killteamId,
      operatives: libraryRoster(compositionRules[libTeam.name], libTeam.name, libTeam.operatives).map(({ libOp: o, name }) => ({
        ...o, id: uid(), name,
        libraryName: o.name,
        weapons: defaultLoadout(compositionRules[libTeam.name], libTeam.name, o).map((w) => ({ ...w, id: uid() })),
      })),
      ploys: libTeam.ploys.map((p) => ({ ...p, id: uid() })),
      equipment: libTeam.equipment.map((e) => ({ ...e, id: uid(), selected: false })),
      source: makeSourceStamp(killteamId, libTeam),
    };
    setTeams((prev) => [...prev, copy]);
  };

  const addTeam = () => {
    const t = { id: uid(), name: "New Kill Team", faction: "", cpStart: 1, operatives: [], ploys: [], equipment: [] };
    setTeams([...teams, t]);
    setEditing(t.id);
  };

  const openSnapshots = async () => {
    setSnapshots(await loadTeamsSnapshots());
    setShowSnapshots(true);
  };

  const restoreSnapshot = (snap) => {
    const when = new Date(snap.ts).toLocaleString();
    const ok = window.confirm(
      `Restore the version from ${when}? This replaces your current ${teams.length} team(s) with the ${snap.teams.length} team(s) saved in that snapshot.`
    );
    if (!ok) return;
    setTeams(snap.teams);
    setShowSnapshots(false);
    flashBackupMsg(`Restored the version from ${when}.`);
  };

  const applyRulesUpdateToTeam = async (team, libTeam) => {
    try {
      await pushTeamsSnapshot(teams);
    } catch {
      window.alert("Couldn’t save a backup. Your team hasn’t changed. Check browser storage and try again.");
      return;
    }
    const updated = applyRulesUpdate(team, libTeam);
    setTeams((current) => current.map((t) => (t === team ? updated : t)));
    setReviewing(null);
  };

  const keepMyVersionForTeam = (team, libTeam) => {
    const restamped = restampKeepMine(team, libTeam);
    setTeams(teams.map((t) => (t.id === restamped.id ? restamped : t)));
    setReviewing(null);
  };

  if (showLibrary) {
    return <LibraryView
      onAdd={addFromLibrary}
      onBack={() => setShowLibrary(false)}
      onYourTeams={() => { setShowLibrary(false); setShowRules(false); setShowJointOps(false); }}
      onRules={() => { setShowLibrary(false); setShowRules(true); setShowJointOps(false); }}
      onJointOps={() => { setShowLibrary(false); setShowJointOps(true); setShowRules(false); }}
    />;
  }

  if (editing) {
    const team = teams.find((t) => t.id === editing);
    if (!team) { setEditing(null); return null; }
    return (
      <TeamEditor
        team={team}
        onChange={(next) => setTeams(teams.map((t) => (t.id === next.id ? next : t)))}
        onBack={() => setEditing(null)}
      />
    );
  }

  if (reviewing) {
    const team = teams.find((t) => t.id === reviewing);
    const libTeam = team?.source?.killteamId ? libraryTeamByKtId(team.source.killteamId) : null;
    if (!team || !libTeam) { setReviewing(null); return null; }
    return (
      <TeamReview
        team={team}
        libTeam={libTeam}
        onApply={() => applyRulesUpdateToTeam(team, libTeam)}
        onKeep={() => keepMyVersionForTeam(team, libTeam)}
        onBack={() => setReviewing(null)}
      />
    );
  }

  return (
    <div className="view">
      <div className="view-head">
        <div>
          <div className="eyebrow">Roster</div>
          <h2>Your kill teams</h2>
        </div>
        <div className="teams-backup-actions">
          <button className="btn btn-ghost" onClick={exportTeams} title="Download a backup of your teams as a JSON file">
            <Download size={16} /> Backup
          </button>
          <button className="btn btn-ghost" onClick={() => fileInputRef.current?.click()} title="Restore teams from a backup JSON file">
            <Upload size={16} /> Restore
          </button>
          <button className="btn btn-ghost" onClick={openSnapshots} title="Roll back to an automatic snapshot taken before a migration or rules update">
            <Undo2 size={16} /> Restore previous version
          </button>
          <button className="btn btn-ghost" onClick={() => setShowCodeImport(true)} title="Add a team from a shared code">
            <ClipboardList size={16} /> Enter Code
          </button>
          <input ref={fileInputRef} type="file" accept="application/json" style={{ display: "none" }} onChange={importTeams} />
        </div>
      </div>
      {storagePersisted !== null && (
        <div className={"storage-status" + (storagePersisted ? " ok" : " warn")}>
          {storagePersisted
            ? "Storage protected — your browser won't clear this data to free up space."
            : "Not protected — keep a backup in case your browser clears storage."}
        </div>
      )}
      {backupMsg && <div className="backup-msg">{backupMsg}</div>}
      {showSnapshots && (
        <Modal title="Restore previous version" onClose={() => setShowSnapshots(false)}>
          <p className="muted-p">
            Automatic snapshots taken just before a migration or a rules "Apply update" changed your teams.
            Restoring replaces your current teams with the ones in that snapshot.
          </p>
          {snapshots.length === 0 && <p className="muted-p">No snapshots yet — none have been needed.</p>}
          {snapshots.map((snap, i) => (
            <div key={i} className="snapshot-row">
              <div>
                <div className="snapshot-date">{new Date(snap.ts).toLocaleString()}</div>
                <div className="muted">{snap.teams.length} team(s)</div>
              </div>
              <button className="btn btn-ghost" onClick={() => restoreSnapshot(snap)}>Restore</button>
            </div>
          ))}
        </Modal>
      )}
      {showCodeImport && (
        <Modal title="Add a team from a code" onClose={() => setShowCodeImport(false)}>
          <p className="muted-p">Enter the code someone shared with you to add an exact copy of their team.</p>
          <input
            className="inp code-short"
            value={codeInput}
            onChange={(e) => { setCodeInput(e.target.value); setCodeErr(""); }}
            placeholder="AB3D9F"
            autoCapitalize="characters"
            autoComplete="off"
            spellCheck={false}
          />
          {codeErr && <p style={{ color: "var(--red)", marginTop: 8 }}>{codeErr}</p>}
          <div className="modal-actions">
            <button className="btn btn-amber" onClick={importFromCode} disabled={!codeInput.trim() || codeBusy}>{codeBusy ? "Looking up…" : "Add Team"}</button>
          </div>
        </Modal>
      )}
      <div className="teams-cta">
        <button className="btn btn-lg btn-amber btn-cta" onClick={() => setShowLibrary(true)}><ScrollText size={20} /> {scan ? "Library" : "Killteam Library"}</button>
        <button className="btn btn-lg btn-amber btn-cta" onClick={() => { setShowRules(false); setShowJointOps(false); }}><Users size={20} /> {scan ? "Teams" : "Your Kill Teams"}</button>
        <button className={"btn btn-lg btn-amber btn-cta" + (showRules ? " on" : "")} onClick={() => { setShowRules(v => !v); setShowJointOps(false); }}><ScrollText size={20} /> Rules</button>
        <button className={"btn btn-lg btn-amber btn-cta" + (showJointOps ? " on" : "")} onClick={() => { setShowJointOps(v => !v); setShowRules(false); }}><Users size={20} /> Joint Ops</button>
      </div>

      {showRules && <RulesView />}
      {showJointOps && <JointOpsView />}

      {!showRules && !showJointOps && teams.length === 0 && (
        <div className="empty">
          <Users size={28} />
          <p>No teams yet. Add one from the Killteam Library to get started.</p>
          <button className="btn btn-amber" onClick={() => setShowLibrary(true)}><ScrollText size={16} /> Killteam Library</button>
        </div>
      )}

      {!showRules && !showJointOps && <div className="team-list">
        {teams.map((t) => (
          <div key={t.id} className="team-row">
            <button className="team-row-main" onClick={() => setEditing(t.id)}>
              <div className="team-row-name">{shl(t.name)}</div>
              <div className="team-row-sub">{shl(t.faction) || "No faction set"}</div>
              {(() => {
                const vs = checkTeamComposition(t);
                return vs.length > 0 ? (
                  <div className="team-violations">
                    {vs.map((v, i) => <span key={i} className="violation-badge">⚠ {v}</span>)}
                  </div>
                ) : null;
              })()}
              {isTeamFlagged(t) && (
                <div
                  className="badge-rules-updated"
                  role="button"
                  tabIndex={0}
                  onClick={(e) => { e.stopPropagation(); setReviewing(t.id); }}
                  onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.stopPropagation(); e.preventDefault(); setReviewing(t.id); } }}
                  title="The current rules for this team have changed since you built it"
                >
                  ⚠ Rules updated — review
                </div>
              )}
            </button>
            <div className="team-row-meta">
              <span className="chip"><Users size={13} /> {t.operatives.length}</span>
              <span className="chip"><Zap size={13} /> {t.cpStart} CP</span>
              <ChevronRight size={18} className="muted" />
              <TeamRulesLink team={t} iconOnly />
              <ShareTeamButton team={t} iconOnly />
              <button
                className="icon-btn danger"
                onClick={() => setTeams(teams.filter((x) => x.id !== t.id))}
                aria-label="delete team"
              >
                <Trash2 size={16} />
              </button>
            </div>
          </div>
        ))}
      </div>}
    </div>
  );
}

// Shows what changed between a saved team and its current library rules,
// and lets the player either apply the rules update or dismiss it.
// Never changes anything itself — onApply/onKeep (passed in by TeamsView)
// do the actual work, including the safety-net snapshot.
function TeamReview({ team, libTeam, onApply, onKeep, onBack }) {
  const diff = diffTeamAgainstLibrary(team, libTeam);
  const anyOpChanges = diff.operatives.some((op) => op.changes.length > 0 || op.notInCurrentRules);
  const anyChanges = anyOpChanges || diff.ployChanges.length > 0 || diff.equipChanges.length > 0;

  return (
    <div className="view">
      <div className="view-head">
        <button className="btn btn-ghost" onClick={onBack}><ArrowLeft size={16} /> Back</button>
      </div>
      <div className="eyebrow">Rules updated</div>
      <h2>{team.name}</h2>
      <p className="muted-p">
        The current rules for {libTeam.name} differ from what this team was built from. Review what changed, then choose how to handle it.
      </p>

      {diff.operatives.map((op) => (
        (op.changes.length > 0 || op.notInCurrentRules) && (
          <div key={op.name} className="review-block">
            <div className="review-block-head">{op.name}</div>
            {op.notInCurrentRules ? (
              <div className="review-line review-removed">This operative type no longer exists in the current rules.</div>
            ) : op.changes.map((c, i) => (
              <div key={i} className="review-line">
                {c.kind === "stat" && <>{c.label}: {String(c.from)} → {String(c.to)}</>}
                {c.kind === "weapon" && <><b>{c.label}</b>: {c.details.join(", ")}</>}
                {c.kind === "ability" && <><b>{c.label}</b>: {c.details.join(", ")}</>}
                {c.kind === "ability-added" && <>New ability available: <b>{c.label}</b></>}
                {c.kind === "ability-removed" && <>Ability removed from current rules: <b>{c.label}</b></>}
              </div>
            ))}
          </div>
        )
      ))}

      {(diff.ployChanges.length > 0 || diff.equipChanges.length > 0) && (
        <div className="review-block">
          <div className="review-block-head">Ploys &amp; Equipment</div>
          {diff.ployChanges.map((p, i) => (
            <div key={`p${i}`} className="review-line">
              {p.kind === "new" ? <>New ploy available: <b>{p.label}</b></> : <>Ploy text updated: <b>{p.label}</b></>}
            </div>
          ))}
          {diff.equipChanges.map((eq, i) => (
            <div key={`e${i}`} className="review-line">
              {eq.kind === "new" ? <>New equipment available: <b>{eq.label}</b></> : <>Equipment text updated: <b>{eq.label}</b></>}
              {eq.text && <details><summary>View current rule</summary>{highlightMods(eq.text)}</details>}
            </div>
          ))}
        </div>
      )}

      {!anyChanges && <p className="muted-p">No rules-affecting differences found — safe to re-stamp.</p>}

      <div className="modal-actions review-actions">
        <button className="btn btn-ghost" onClick={onKeep}>Keep my version</button>
        <button className="btn btn-amber" onClick={onApply}>Apply update</button>
      </div>
      <p className="muted-p review-footnote">
        <b>Apply update</b> updates stats, weapons you still have, abilities, and ploy/equipment text (a snapshot
        of your teams is saved first — undo any time from "Restore previous version"). Your team name, operative
        names, notes, and selections are kept. <b>Keep my version</b> marks this as reviewed without changing anything.
      </p>
    </div>
  );
}

function renderTacOpDesc(text) {
  if (!text) return null;
  const lines = text.split('\n');
  const elements = [];
  let listItems = [];
  const flushList = () => {
    if (listItems.length) {
      elements.push(<ul key={`ul${elements.length}`}>{listItems}</ul>);
      listItems = [];
    }
  };
  const inline = (str, key) => {
    const parts = str.split(/(\*\*[^*]+\*\*)/g);
    return <React.Fragment key={key}>{parts.map((p, j) =>
      p.startsWith('**') && p.endsWith('**') ? <strong key={j}>{p.slice(2, -2)}</strong> : p
    )}</React.Fragment>;
  };
  lines.forEach((line, i) => {
    if (line.startsWith('- ')) {
      listItems.push(<li key={i}>{inline(line.slice(2), i)}</li>);
    } else if (line === '') {
      flushList();
    } else {
      flushList();
      elements.push(<p key={i}>{inline(line, i)}</p>);
    }
  });
  flushList();
  return elements;
}

function resolveKtId(name, killteamId) {
  if (killteamId && libraryTeamByKtId(killteamId)) return killteamId;
  if (KT_ID_MAP[name]) return KT_ID_MAP[name];
  const fuzzy = Object.keys(KT_ID_MAP).find(k => name.includes(k));
  if (fuzzy) return KT_ID_MAP[fuzzy];
  if (killteamId && /^[A-Z]+-/.test(killteamId)) return killteamId;
  return null;
}

function getRulesPdfUrl(team) {
  if (team.rulesPdf) return team.rulesPdf;
  const id = resolveKtId(team.name, team.killteamId || team.source?.killteamId);
  if (!id) return null;
  const lib = libraryTeams.find((l) => l.id === id);
  return lib?.rulesPdf || null;
}

function TeamRulesLink({ team, iconOnly = false, block = false }) {
  const [open, setOpen] = useState(false);
  const url = getRulesPdfUrl(team);
  if (!url && (team.killteamId || team.source?.killteamId || KT_ID_MAP[team.name]) === "IMP-SFV") {
    return <a className={block ? "res-block rules-inline-btn view-ok" : "btn btn-ghost"}
      href="https://ktdash.app/killteams/IMP-SFV" target="_blank" rel="noreferrer"
      aria-label="Strike Force Variel rules on KTDash">KTDash ↗</a>;
  }
  if (!url) return null;
  const fullUrl = withBase(url);
  const filename = `${(team.name || "Team").replace(/[\\/:*?"<>|]/g, "").trim()} Rules.pdf`;
  return (
    <>
      <button
        type="button"
        className={block ? "res-block rules-inline-btn view-ok" : iconOnly ? "icon-btn view-ok" : "btn btn-amber view-ok"}
        onClick={() => setOpen(true)}
        aria-label="View team rules"
        title="View team rules"
      >
        <ScrollText size={block ? 26 : 16} />
        {block ? <span>Team Rules</span> : !iconOnly && <span>Team Rules</span>}
      </button>
      {open && (
        <Modal title={`${team.name || "Team"} Rules`} onClose={() => setOpen(false)} wide>
          <a className="pdf-download-link" href={fullUrl} download={filename}>
            <Download size={14} /> Download PDF
          </a>
          <iframe className="pdf-frame" src={fullUrl} title={`${team.name || "Team"} rules`} />
        </Modal>
      )}
    </>
  );
}

function ShareTeamButton({ team, iconOnly = false }) {
  const [showCode, setShowCode] = useState(null);
  const [copied, setCopied] = useState(false);
  const [sharing, setSharing] = useState(false);

  const doShare = async () => {
    setSharing(true);
    let code, short;
    try {
      code = await uploadTeamCode(team);
      short = true;
    } catch (e) {
      console.error("Short-code upload failed, falling back to full code:", e);
      code = encodeTeamCode(team);
      short = false;
    }
    setSharing(false);

    const shareText = short ? `Kill Team code: ${code}` : code;
    if (navigator.share) {
      try {
        await navigator.share({ title: `${team.name || "Kill Team"} — team code`, text: shareText });
        return;
      } catch {
        // user cancelled the native share sheet, or it's unsupported here — fall back to copy
      }
    }
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setShowCode(code);
    }
  };

  return (
    <>
      <button
        type="button"
        className={iconOnly ? "icon-btn" : "btn btn-ghost"}
        onClick={doShare}
        disabled={sharing}
        aria-label="Share this team as a code"
        title="Share this team as a code"
      >
        <Share2 size={16} />
        {!iconOnly && <span>{sharing ? "Generating…" : copied ? "Copied!" : "Share Team"}</span>}
      </button>
      {showCode && (
        <Modal title={`Share "${team.name || "Team"}"`} onClose={() => setShowCode(null)}>
          <p className="muted-p">Copy this code and send it to someone. They can paste it into "Enter Code" to get an exact copy of this team.</p>
          <textarea
            className={"inp" + (showCode.length <= 10 ? " code-short" : " code-textarea")}
            readOnly
            value={showCode}
            onFocus={(e) => e.target.select()}
          />
        </Modal>
      )}
    </>
  );
}

function JointOpsView() {
  const [openSections, setOpenSections] = useState(new Set(["core"]));
  const toggle = (k) => setOpenSections(prev => {
    const n = new Set(prev);
    n.has(k) ? n.delete(k) : n.add(k);
    return n;
  });
  const isOpen = (k) => openSections.has(k);

  const Section = ({ id, title, children, color }) => (
    <div className="acc-item">
      <button className={"acc-head" + (isOpen(id) ? " open" : "")} onClick={() => toggle(id)}>
        <span style={color ? { color } : {}}>{title}</span>
        <ChevronRight size={18} className={"acc-chevron" + (isOpen(id) ? " open" : "")} />
      </button>
      {isOpen(id) && <div className="acc-body">{children}</div>}
    </div>
  );

  const StatBlock = ({ card }) => (
    <div className="jo-card">
      <div className="jo-card-head">
        <span className="jo-card-name">{card.name}</span>
        <span className={"jo-card-behaviour " + card.behaviour.toLowerCase()}>{card.behaviour}</span>
      </div>
      <div className="jo-statline">
        {[["APL", card.apl], ["MOV", card.mov], ["SV", card.sv], ["W", card.w]].map(([l, v]) => (
          <div key={l} className="jo-stat">
            <span className="jo-stat-val">{v}</span>
            <span className="jo-stat-lbl">{l}</span>
          </div>
        ))}
      </div>
      <div className="jo-weapons">
        {card.weapons.map((w, i) => (
          <div key={i} className="jo-weap">
            <div className="jo-weap-name">{w.name}</div>
            <div className="jo-weap-stats">
              <span>{w.atk} ATK</span><span>{w.hit} HIT</span><span>{w.dmg} DMG</span>
              {w.rules.length > 0 && <span className="jo-weap-rules">{w.rules.join(", ")}</span>}
            </div>
            {w.note && <div className="jo-weap-note">{w.note}</div>}
          </div>
        ))}
      </div>
      {card.abilities.length > 0 && (
        <div className="jo-ability">{card.abilities.map((a, i) => <p key={i}>{a}</p>)}</div>
      )}
    </div>
  );

  const m = jointOpsData;

  return (
    <div className="rules-view">
      <div className="jo-header">
        <div className="eyebrow">Co-op / Solo</div>
        <h2 style={{ fontFamily: "var(--display)", fontWeight: 700, fontSize: 28, letterSpacing: ".5px" }}>Joint Ops</h2>
        <p className="jo-attribution">{m._meta.attribution} <a href={m._meta.source} target="_blank" rel="noopener noreferrer" style={{ color: "var(--teal)" }}>Source ↗</a></p>
        <p className="jo-cache-date">Core missions checked {m._meta.reviewedDate} · original data {m._meta.fetchedDate}</p>
        <p className="ops-note">Breach, Sabotage and Escape use their own victory conditions. Ignore Approved Ops scores for these missions. <a href="https://www.warhammer-community.com/en-gb/downloads/kill-team/" target="_blank" rel="noreferrer">Other GW mission packs and updates</a></p>
      </div>

      <div className="rules-accordion">
        <Section id="core" title="Mission Rules">
          <div className="rules-steps">
            {m.coreRules.map((r, i) => (
              <div key={i} className="rules-step">
                <div className="rules-step-title">{r.title}</div>
                <div className="rules-step-pt">{r.text}</div>
              </div>
            ))}
          </div>
        </Section>

        <Section id="behaviours" title="NPO Behaviours">
          {m.npoBehaviours.map((b) => (
            <div key={b.name} className="jo-behaviour">
              <div className={"jo-behaviour-name " + b.name.toLowerCase()}>{b.name}</div>
              <p className="jo-flavour">"{b.summary}"</p>
              <p className="rules-step-pt" style={{ marginBottom: 8 }}>{b.order}</p>
              <div className="jo-action-list">
                {b.actions.map((a, i) => (
                  <div key={i} className="jo-action-row">
                    <span className="jo-action-num">{i + 1}</span>
                    <span>{a}</span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </Section>

        <Section id="threat" title="Threat Principle">
          <p className="rules-step-pt" style={{ marginBottom: 12 }}>{m.threatPrinciple.summary}</p>
          {[
            { label: "Activation Priority", items: m.threatPrinciple.activationPriority },
            { label: "Shoot Action Priority", items: m.threatPrinciple.shootPriority },
            { label: "Fight Action Priority", items: m.threatPrinciple.fightPriority },
          ].map(({ label, items }) => (
            <div key={label} style={{ marginBottom: 12 }}>
              <div className="rules-head">{label}</div>
              <div className="jo-action-list" style={{ marginTop: 6 }}>
                {items.map((item, i) => (
                  <div key={i} className="jo-action-row">
                    <span className="jo-action-num">{i + 1}</span>
                    <span className="rules-step-pt">{item}</span>
                  </div>
                ))}
              </div>
            </div>
          ))}
          {m.threatPrinciple.repositionDash && (
            <div className="rules-step" style={{ marginTop: 4 }}>
              <div className="rules-step-title">Reposition / Dash</div>
              <div className="rules-step-pt">{m.threatPrinciple.repositionDash}</div>
            </div>
          )}
        </Section>

        <Section id="datacards" title="NPO Datacards">
          <div className="jo-cards-grid">
            {m.npoDatacards.map((card, i) => <StatBlock key={i} card={card} />)}
          </div>
        </Section>

        {m.missions.map((mis) => (
          <Section key={mis.number} id={"mission" + mis.number} title={`Mission ${mis.number}: ${mis.name}`} color="var(--amber)">
            <p className="jo-flavour">"{mis.objective}"</p>

            <div className="rules-head" style={{ marginTop: 10 }}>NPO Setup</div>
            <p className="rules-step-pt" style={{ marginTop: 4 }}>{mis.npoSetup}</p>

            {mis.specialRules.length > 0 && <>
              <div className="rules-head" style={{ marginTop: 12 }}>Special Rules</div>
              <div className="rules-steps" style={{ marginTop: 6 }}>
                {mis.specialRules.map((r, i) => (
                  <div key={i} className="rules-step">
                    <div className="rules-step-title">{r.name}</div>
                    <div className="rules-step-pt">{r.text}</div>
                  </div>
                ))}
              </div>
            </>}

            {mis.missionActions.length > 0 && <>
              <div className="rules-head" style={{ marginTop: 12 }}>Mission Actions</div>
              {mis.missionActions.map((a, i) => (
                <div key={i} className="rules-action" style={{ marginTop: 6 }}>
                  <div className="rules-action-head">
                    <span className="rules-action-name">{a.name}</span>
                    <span className="rules-ap">{a.ap}AP</span>
                  </div>
                  <div className="rules-action-plus">{a.text}</div>
                </div>
              ))}
            </>}

            <div className="rules-head" style={{ marginTop: 12 }}>Victory Conditions</div>
            <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 6 }}>
              {mis.victoryConditions.map((vc, i) => (
                <div key={i} className="rules-step" style={{ borderLeftColor: vc.result.includes("Win") ? "var(--green)" : "var(--red)" }}>
                  <div className="rules-step-title" style={{ color: vc.result.includes("Win") ? "var(--green)" : "var(--red)" }}>{vc.result}</div>
                  <div className="rules-step-pt">{vc.condition}</div>
                </div>
              ))}
            </div>
          </Section>
        ))}
      </div>
    </div>
  );
}

function SeasonSelect({ season, onChange }) {
  return (
    <div className="seg" role="group" aria-label="Approved Ops season">
      {[2025, 2026].map(year => (
        <button key={year} type="button" aria-pressed={season === year}
          className={"seg-btn" + (year === season ? " on" : "")}
          onClick={() => { if (year !== season) onChange(year); }}>Approved Ops {year}</button>
      ))}
    </div>
  );
}

function TacOpsViewer({ team }) {
  const [season, setSeason] = useState(2026);
  const [openId, setOpenId] = useState(null);
  const ktId = resolveKtId(team.name, team.killteamId || team.source?.killteamId);

  if (!ktId) {
    return (
      <div className="empty">
        <p>No tac ops found for this team.</p>
      </div>
    );
  }

  const archetypes = eligibleArchetypes(ktId, team.operatives);
  const universalOps = seasons[season].tac.filter(op => archetypes.includes(op.archetype));
  const toggle = (id) => setOpenId(prev => prev === id ? null : id);

  if (archetypes.length === 0 || universalOps.length === 0) {
    return <div className="empty"><p>No tac ops available for this team.</p></div>;
  }

  const TacOpCard = ({ op }) => (
    <div className="card-soft tacop-card">
      <button className="tacop-header" onClick={() => toggle(op.id)}>
        <span className="tacop-name">{op.name}</span>
        <ChevronRight size={15} className={"tacop-chevron" + (openId === op.id ? " open" : "")} />
      </button>
      {openId === op.id && (
        <div className="tacop-body">{renderTacOpDesc(op.description)}</div>
      )}
    </div>
  );

  return (
    <div className="stack">
      <SeasonSelect season={season} onChange={year => { setSeason(year); setOpenId(null); }} />
      <p className="ops-credit"><a href={seasons[season].url} target="_blank" rel="noreferrer">Full {season} rules on Wahapedia</a></p>
      {archetypes.map(arch => {
        const ops = universalOps.filter(op => op.archetype === arch);
        return ops.length === 0 ? null : (
          <div key={arch} className="tacop-section">
            <div className="tacop-cat tacop-cat-universal">{arch}</div>
            {ops.map(op => <TacOpCard key={op.id} op={op} />)}
          </div>
        );
      })}
    </div>
  );
}

function TeamEditor({ team, onChange, onBack }) {
  const [tab, setTab] = useState("ops");
  const [opEdit, setOpEdit] = useState(null);
  const set = (patch) => onChange({ ...team, ...patch });

  const saveOp = (op) => {
    const exists = team.operatives.some((o) => o.id === op.id);
    set({ operatives: exists ? team.operatives.map((o) => (o.id === op.id ? op : o)) : [...team.operatives, op] });
    setOpEdit(null);
  };

  return (
    <div className="view">
      <button className="back" onClick={onBack}><ArrowLeft size={16} /> All teams</button>

      <div className="edit-headline">
        <input className="ghost-input headline-input" value={team.name}
          onChange={(e) => set({ name: e.target.value })} placeholder="Team name" />
        <input className="ghost-input sub-input" value={team.faction}
          onChange={(e) => set({ faction: e.target.value })} placeholder="Faction / archetype" />
        <div className="cp-row">
          <span className="field-lbl">Starting command points</span>
          <Stepper value={team.cpStart} onChange={(v) => set({ cpStart: v })} min={0} max={20} />
        </div>
        <div className="edit-headline-actions">
          <TeamRulesLink team={team} />
          <ShareTeamButton team={team} />
        </div>
      </div>

      <div className="seg">
        {[["ops", "Operatives"], ["ploys", "Ploys"], ["equip", "Equipment"], ["tacops", "Tac Ops"]].map(([k, l]) => (
          <button key={k} className={"seg-btn" + (tab === k ? " on" : "")} onClick={() => setTab(k)}>{l}</button>
        ))}
      </div>

      {tab === "ops" && (
        <div className="stack">
          {team.operatives.map((o) => (
            <div key={o.id} className="op-edit-row">
              <button className="op-edit-main" onClick={() => setOpEdit(o)}>
                <div className="op-edit-name">{o.name || "Unnamed"} {o.role && <span className="role-tag">{o.role}</span>}</div>
                <div className="statline">
                  <span><b>APL</b> {o.apl}</span>
                  <span><b>MOVE</b> {o.move}"</span>
                  <span><b>SAVE</b> {o.save}+</span>
                  <span><b>W</b> {o.wounds}</span>
                </div>
              </button>
              <button className="icon-btn" onClick={() => {
                const dup = { ...o, id: uid(), weapons: o.weapons.map((w) => ({ ...w, id: uid() })) };
                set({ operatives: fixCopyNames([...team.operatives, dup]) });
              }} aria-label="duplicate operative" title="Duplicate">
                <Copy size={16} />
              </button>
              <button className="icon-btn danger" onClick={() => set({ operatives: team.operatives.filter((x) => x.id !== o.id) })} aria-label="delete operative">
                <Trash2 size={16} />
              </button>
            </div>
          ))}
          <button className="add-row" onClick={() => setOpEdit({ id: uid(), name: "", role: "Warrior", apl: 2, move: 6, save: 4, wounds: 7, weapons: [], notes: "" })}>
            <Plus size={16} /> Add operative
          </button>
        </div>
      )}

      {tab === "ploys" && <PloyEditor team={team} set={set} />}
      {tab === "equip" && <EquipEditor team={team} set={set} />}
      {tab === "tacops" && <TacOpsViewer team={team} />}

      {opEdit && <OperativeEditor team={team} op={opEdit} onSave={saveOp} onClose={() => setOpEdit(null)} />}
    </div>
  );
}

function WeaponTick({ on, name, onClick }) {
  return (
    <button type="button" className={"weap-tick" + (on ? " on" : "")} onClick={onClick}
      role="checkbox" aria-checked={on} aria-label={`carry ${name || "weapon"}`}>
      {on ? <CheckSquare size={20} /> : <Square size={20} />}
    </button>
  );
}

function OperativeEditor({ team, op, onSave, onClose }) {
  const [d, setD] = useState(op);
  const [removedWeapon, setRemovedWeapon] = useState(null);
  const [addedIds, setAddedIds] = useState(() => new Set());
  const set = (p) => setD({ ...d, ...p });
  const setW = (i, p) => set({ weapons: d.weapons.map((w, j) => (j === i ? { ...w, ...p } : w)) });

  const ktId = team.killteamId || team.source?.killteamId || resolveKtId(team.name || "", null);
  const libOp = findLibraryOperative(libraryTeamByKtId(ktId), op);
  const { datacardIds, missing } = compareWithDatacard(d.weapons, libOp);
  const missingGroups = [];
  for (const w of missing) {
    const key = weaponKey(w.name);
    const group = missingGroups.find((g) => g.key === key);
    if (group) group.profiles.push(w);
    else missingGroups.push({ key, profiles: [w] });
  }

  // All profiles of one weapon share a tick. A row with no name yet stands alone.
  const groupKey = (w) => weaponKey(w.name) || w.id;
  const withCarried = (w, on) => {
    const { carried, ...rest } = w;
    return on ? rest : { ...rest, carried: false };
  };
  // Ticking also copies in any datacard profiles of this weapon that are gone.
  const setGroupCarried = (key, on) => {
    const weapons = d.weapons.map((w) => (groupKey(w) === key ? withCarried(w, on) : w));
    if (on) {
      const restored = missing.filter((w) => weaponKey(w.name) === key).map((w) => ({ ...w, id: uid() }));
      const last = weapons.reduce((at, w, i) => (groupKey(w) === key ? i : at), -1);
      weapons.splice(last < 0 ? weapons.length : last + 1, 0, ...restored);
    }
    setRemovedWeapon(null);
    set({ weapons });
  };

  const addWeapon = () => {
    const id = uid();
    setRemovedWeapon(null);
    setAddedIds((prev) => new Set([...prev, id]));
    set({ weapons: [...d.weapons, { id, name: "", atk: "", skill: "", dmg: "" }] });
  };
  const removeWeapon = (i) => {
    setRemovedWeapon({ weapon: d.weapons[i], index: i });
    set({ weapons: d.weapons.filter((_, j) => j !== i) });
  };
  const undoRemoveWeapon = () => {
    if (!removedWeapon) return;
    const weapons = d.weapons.slice();
    weapons.splice(Math.min(removedWeapon.index, weapons.length), 0, removedWeapon.weapon);
    set({ weapons });
    setRemovedWeapon(null);
  };

  return (
    <Modal title={op.name ? "Edit operative" : "New operative"} onClose={onClose} wide>
      <div className="grid2">
        <Field label="Name"><input className="inp" value={d.name} onChange={(e) => set({ name: e.target.value })} /></Field>
        <Field label="Role"><input className="inp" value={d.role} onChange={(e) => set({ role: e.target.value })} /></Field>
      </div>
      <div className="grid4">
        <Field label="APL"><input className="inp" type="number" value={d.apl} onChange={(e) => set({ apl: +e.target.value })} /></Field>
        <Field label="Move"><input className="inp" type="number" value={d.move} onChange={(e) => set({ move: +e.target.value })} /></Field>
        <Field label="Save"><input className="inp" type="number" value={d.save} onChange={(e) => set({ save: +e.target.value })} /></Field>
        <Field label="Wounds"><input className="inp" type="number" value={d.wounds} onChange={(e) => set({ wounds: +e.target.value })} /></Field>
      </div>

      <div className="sub-head"><Swords size={14} /> Weapons</div>
      <p className="muted-p weap-hint">Tick the weapons this operative carries. Only ticked weapons go into a battle.</p>
      {d.weapons.map((w, i) => {
        const key = groupKey(w);
        const first = d.weapons.findIndex((x) => groupKey(x) === key) === i;
        const on = isCarried(w);
        const custom = addedIds.has(w.id) || !datacardIds.has(w.id);
        return (
          <div key={w.id} className={"weap-row" + (on ? "" : " unticked")}>
            {first
              ? <WeaponTick on={on} name={w.name} onClick={() => setGroupCarried(key, !on)} />
              : <span className="weap-tick linked" title="Shares the tick above">└</span>}
            <input className="inp grow" placeholder="Weapon name" value={w.name} onChange={(e) => setW(i, { name: e.target.value })} />
            <input className="inp tiny" placeholder="A" value={w.atk} onChange={(e) => setW(i, { atk: e.target.value })} />
            <input className="inp tiny" placeholder="Hit" value={w.skill} onChange={(e) => setW(i, { skill: e.target.value })} />
            <input className="inp small" placeholder="Dmg" value={w.dmg} onChange={(e) => setW(i, { dmg: e.target.value })} />
            {custom
              ? <button className="icon-btn danger weap-del" onClick={() => removeWeapon(i)} aria-label="delete weapon"><X size={15} /></button>
              : <span className="weap-del" />}
          </div>
        );
      })}
      {ktId === "AEL-BOK" && libOp?.name === "Dire Avenger Exarch" && (
        <label className="weap-card-group">
          <input type="checkbox" checked={!!d.shimmershield} onChange={e => set({ shimmershield: e.target.checked })} />
          Shimmershield · use with Diresword or Power Weapon instead of the pistol
        </label>
      )}
      {missingGroups.map((g) => (
        <div key={g.key} className="weap-card-group">
          <WeaponTick on={false} name={g.profiles[0].name} onClick={() => setGroupCarried(g.key, true)} />
          <div className="weap-card-lines">
            {g.profiles.map((w, i) => (
              <div key={i} className="weap-card-line">
                <span className="weap-card-name">{w.name}</span>
                <span className="weap-card-stats">A {w.atk} · Hit {w.skill} · Dmg {w.dmg}</span>
              </div>
            ))}
            <span className="weap-card-tag">from datacard</span>
          </div>
        </div>
      ))}
      <div className="weap-row-actions">
        <button className="add-row sm" onClick={addWeapon}>
          <Plus size={15} /> Add weapon
        </button>
        {removedWeapon && (
          <button className="btn btn-ghost sm" onClick={undoRemoveWeapon}>
            <Undo2 size={15} /> Undo remove "{removedWeapon.weapon.name || "weapon"}"
          </button>
        )}
      </div>

      <Field label="Notes / abilities">
        <textarea className="inp" rows={2} value={d.notes} onChange={(e) => set({ notes: e.target.value })} />
      </Field>

      <div className="modal-actions">
        <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
        <button className="btn btn-amber" onClick={() => onSave(d)}><Check size={16} /> Save operative</button>
      </div>
    </Modal>
  );
}

function PloyEditor({ team, set }) {
  const ratlings = resolveKtId(team.name, team.killteamId || team.source?.killteamId) === "IMP-RAT";
  return (
    <div className="stack">
      {team.ploys.map((p, i) => (
        <div key={p.id} className="card-soft">
          <div className="weap-row">
            <input className="inp grow" placeholder="Ploy name" value={p.name}
              onChange={(e) => set({ ploys: team.ploys.map((x, j) => j === i ? { ...x, name: e.target.value } : x) })} />
            <select className="inp ploy-type-select" value={p.type}
              onChange={(e) => set({ ploys: team.ploys.map((x, j) => j === i ? { ...x, type: e.target.value } : x) })}>
              <option value="strategy">Strategy</option>
              <option value="firefight">Firefight</option>
            </select>
            <button className="icon-btn danger" onClick={() => set({ ploys: team.ploys.filter((_, j) => j !== i) })}><Trash2 size={15} /></button>
          </div>
          {ratlings && <label><input type="checkbox" checked={!!p.ratlingFree}
            onChange={e => set({ ploys: team.ploys.map((x,j) => i === j ? { ...x, ratlingFree: e.target.checked } : x) })} />
            0 CP for this battle · replaces one Ogryn or Bullgryn slot</label>}
          {p.text && <div className="desc-display">{highlightMods(p.text)}</div>}
        </div>
      ))}
      <button className="add-row" onClick={() => set({ ploys: [...team.ploys, { id: uid(), name: "", type: "strategy", cp: 1, text: "" }] })}>
        <Plus size={16} /> Add ploy
      </button>
    </div>
  );
}

function EquipEditor({ team, set }) {
  const toggle = (i) => set({ equipment: team.equipment.map((x, j) => j === i ? { ...x, selected: !x.selected } : x) });
  return (
    <div className="stack">
      {team.equipment.map((e0, i) => (
        <div key={e0.id} className={"card-soft equip-card" + (e0.selected ? " equip-selected" : "")}>
          <div className="weap-row">
            <button className={"equip-check" + (e0.selected ? " on" : "")} onClick={() => toggle(i)}>
              {e0.selected && <Check size={13} />}
            </button>
            <input className="inp grow" placeholder="Equipment name" value={e0.name}
              onChange={(e) => set({ equipment: team.equipment.map((x, j) => j === i ? { ...x, name: e.target.value } : x) })} />
          </div>
          {e0.text && <div className="desc-display">{highlightMods(e0.text)}</div>}
        </div>
      ))}
      <button className="add-row" onClick={() => set({ equipment: [...team.equipment, { id: uid(), name: "", text: "", selected: false }] })}>
        <Plus size={16} /> Add equipment
      </button>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* RULES                                                              */
/* ------------------------------------------------------------------ */
const ACTIONS = [
  { name: "REPOSITION", ap: 1, plus: "Move up to move distance.", no: "Fall Back, Charge, Controlled by or through Control Range of enemy (if not Controlled)" },
  { name: "CHARGE", ap: 1, plus: "Move up to move dist. +2\". Must finish in Control range.", no: "Repos, Fall Back, Dash, in Conceal or Controlled by" },
  { name: "FALL BACK", ap: 2, plus: "Move up to move distance. Must start within and finish outside of Control range 1\".", no: "Repos, Charge or finish in Controlled Range" },
  { name: "DASH", ap: 1, plus: "Move up to move distance (max 3\").", no: "Charge, Controlled by, through Control Range" },
  { name: "SHOOT", ap: 1, plus: "+2 normal DF dice, can discard 1 Crit.", no: "In Conceal, Controlled by, target is Controlled" },
  { name: "FIGHT", ap: 1, plus: "Fight an enemy within control range. Only a critical success can block a critical success. See terrain rules for special fights.", no: null },
  { name: "PICK UP MARKER", ap: 1, plus: "Remove controlled marker to carry it.", no: "Controlled by, already Carrying" },
  { name: "PLACE MARKER", ap: 1, plus: "Place carrying marker in control range (OAP if incap.).", no: "Pick Up in this activation" },
  { name: "COUNTERACT", ap: null, plus: "Only if no ready operatives. Perform any 1AP action. Move limit 2\".", no: "Conceal Order" },
];

const SPECIAL_RULES = [
  { name: "Accurate x", desc: "You can retain up to x attack dice as normal successes without rolling them. If a weapon has more than one instance of Accurate x, treat it as one instance of Accurate 2 instead (this takes precedence over x rules above)." },
  { name: "Balanced", desc: "You can re-roll one of your attack dice." },
  { name: "Blast x", desc: "The target you select is the primary target. After shooting the primary target, shoot with this weapon against each secondary target in an order of your choice (roll each sequence separately). Secondary targets are other operatives visible to and within x of the primary target, e.g. Blast 2\" (all valid targets, regardless of Conceal order). Secondary targets are in cover and obscured if the primary target was." },
  { name: "Brutal", desc: "Your opponent can only block with critical successes." },
  { name: "Ceaseless", desc: "You can re-roll any of your attack dice results of one result (e.g. results of 2)." },
  { name: "Devastating x", desc: "Each retained critical success immediately inflicts x damage on the operative this weapon is used against, e.g. Devastating 3. If the rule starts with a distance (e.g. 1\" Devastating x), inflict x damage on that operative and each other operative visible to and within that distance of it. Note that the success isn't discarded after doing so — it can still be resolved later in the sequence." },
  { name: "Heavy", desc: "An operative cannot use this weapon in an activation or counteraction in which it moved, and it cannot move in an activation or counteraction in which it used this weapon. If the rule is Heavy (x only) where x is a move action, only that move is allowed, e.g. Heavy (Dash only). This weapon rule has no effect on preventing the Guard action." },
  { name: "Hot", desc: "After an operative uses this weapon, roll one D6: if the result is less than the weapon's Hit stat, inflict damage on that operative equal to the result multiplied by two. If it's used multiple times in one action (e.g. Blast), still only roll one D6." },
  { name: "Lethal x+", desc: "Your successes equal to or greater than x are critical successes, e.g. Lethal 5+." },
  { name: "Limited x", desc: "After an operative uses this weapon a number of times in the battle equal to x, they no longer have it. If it's used multiple times in one action (e.g. Blast), treat this as one use." },
  { name: "Piercing x", desc: "The defender collects x less defence dice, e.g. Piercing 1. If the rule is Piercing Crits x, this only comes into effect if you retain any critical successes." },
  { name: "Punishing", desc: "If you retain any critical successes, you can retain one of your fails as a normal success instead of discarding it." },
  { name: "Range x", desc: "Only operatives within x of the active operative can be valid targets, e.g. Range 9\"." },
  { name: "Relentless", desc: "You can re-roll any of your attack dice." },
  { name: "Rending", desc: "If you retain any critical successes, you can retain one of your normal successes as a critical success instead." },
  { name: "Saturate", desc: "The defender cannot retain cover saves." },
  { name: "Seek", desc: "When selecting a valid target, operatives with a Conceal order cannot use terrain for cover. If the rule is Seek Light, they cannot use Light terrain for cover. While this can allow operatives to be targeted (assuming they're visible), it doesn't remove their cover save (if any)." },
  { name: "Severe", desc: "If you don't retain any critical successes, you can change one of your normal successes to a critical success. The Devastating and Piercing Crits weapon rules still take effect, but Punishing and Rending don't." },
  { name: "Shock", desc: "The first time you strike with a critical success in each sequence, also discard one of your opponent's unresolved normal successes (or one of their critical successes if there are none)." },
  { name: "Silent", desc: "An operative can perform the Shoot action with this weapon while it has a Conceal order." },
  { name: "Stun", desc: "If you retain any critical successes, subtract 1 from the APL stat of the operative this weapon is being used against until the end of its next activation." },
  { name: "Torrent x", desc: "Select a valid target as normal as the primary target, then select any number of other valid targets within x of the first valid target, but not within control range of friendly operatives, as secondary targets, e.g. Torrent 2\". Shoot with this weapon against all of them in an order of your choice (roll each sequence separately)." },
];

const TERRAIN_RULES = [
  { name: "Volkus stronghold", desc: "The broken vent and all gaps in the upper floor are Blocking terrain. You can’t shoot through them between levels." },
  { name: "Heavy", desc: "Cover and obscure (only one by 1 terrain)." },
  { name: "Light", desc: "Cover only." },
  { name: "Accessible", desc: "1\" for moving through." },
  { name: "Vantage", desc: RULE_GLOSSARY.vantage },
  { name: "Climb", desc: "Within 1\" of climbable terrain. Vertical distance min 2\", can't stop midway or dash. Ladders can't boost you beyond their span to reach a higher ledge in a single Reposition." },
  { name: "Drop", desc: "Move complete from terrain, move vertical distance down (first 2\" for free)." },
  { name: "Jump", desc: "Jump from Vantage more than 2″ above the floor. Climb any rampart first. Move straight up to 4″ horizontally from the edge, then drop or climb." },
];

const TP_PHASES = [
  { name: "1. Initiative Phase", color: "var(--amber)", points: ["Roll for ini (no re-roll)", "Use team mods for roll", "Use cards (re-roll supersede)", "If tie, player with no ini wins", "Winner decides who has ini", "Loser gets +/- Turn card"] },
  { name: "2. Strategy Phase", color: "var(--teal)", points: ["TP1 gives everyone 1 CP", "From TP2, first gains 1 CP and the others gain 2 CP each", "Ready operatives", "Play strategic gambits"] },
  { name: "3. Firefight Phase", color: "var(--red)", points: ["Select ready operative", "Choose order", "Perform actions"] },
];

function AccordionItem({ title, isOpen, onToggle, children }) {
  return (
    <div className="acc-item">
      <button className={"acc-head view-ok" + (isOpen ? " open" : "")} onClick={onToggle}>
        <span>{title}</span>
        <ChevronRight size={16} className={"acc-chevron" + (isOpen ? " open" : "")} />
      </button>
      {isOpen && <div className="acc-body">{children}</div>}
    </div>
  );
}

const DATA_MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function formatDataMonth(dateStr) {
  const m = /^(\d{4})-(\d{2})/.exec(dateStr || "");
  if (!m) return dateStr || "";
  const mon = DATA_MONTH_NAMES[parseInt(m[2], 10) - 1] || m[2];
  return `${mon} ${m[1]}`;
}

function DataCredit() {
  return (
    <div className="data-credit">
      Team data from KTDash by Vincent Josset (
      <a href="https://ktdash.app" target="_blank" rel="noreferrer">ktdash.app</a>
      ) &middot; Rules data: {formatDataMonth(ktMeta.dataVersion)}
    </div>
  );
}

function RulesView() {
  const [open, setOpen] = useState(new Set());
  const toggle = (k) => setOpen((prev) => {
    const next = new Set(prev);
    if (next.has(k)) next.delete(k);
    else next.add(k);
    return next;
  });
  const io = (k) => open.has(k);

  return (
    <div className="rules-view">
      <DataCredit />
      <div className="rules-accordion">

        <AccordionItem title="Team Rules" isOpen={io("teamrules")} onToggle={() => toggle("teamrules")}>
          <TeamRulesList />
        </AccordionItem>

        <AccordionItem title="Battle Sequence" isOpen={io("sequence")} onToggle={() => toggle("sequence")}>
          <div className="rules-steps">
            {[
              ["1. Set Up the Battle", ["Select kill teams for the battle", "Determine the killzone, set terrain", "Determine crit op, set obj. markers"]],
              ["2. Roll-off", ["Winner decides who has initiative", "Player with ini selects drop zone", "Player without ini gains re-roll card"]],
              ["3. Select operatives", ["Secretly select operatives and reveal simultaneously"]],
              ["4. Select equipment", ["Select up to 4 equip, one type only once", "Reveal equip simultaneously"]],
              ["5. Get 2 Command Points", []],
              ["6. Select Tac Op", ["Secretly select Tac Op from KT archetype"]],
              ["7. Set up operatives (start who has ini)", ["Item by item set equip", "Group by group set up 1/3 of team (round up)", "All in Conceal order"]],
              ["8. Begin battle and play Turning Point 1", ["Secretly select Prim Op as Strategic Gambit in TP1"]],
              ["9. End of battle", ["Play four turning points even if one side is wiped out. Each op caps at 6 VP. Add half your Primary Op score, rounding up. Highest total wins, equal scores draw."]],
            ].map(([title, pts]) => (
              <div key={title} className="rules-step">
                <div className="rules-step-title">{title}</div>
                {pts.map((p) => <div key={p} className="rules-step-pt">- {p}</div>)}
              </div>
            ))}
          </div>
        </AccordionItem>

        <AccordionItem title="Turning Point Phases" isOpen={io("tp")} onToggle={() => toggle("tp")}>
          <div className="rules-tp-row">
            {TP_PHASES.map((ph) => (
              <div key={ph.name} className="rules-tp-col" style={{ borderTopColor: ph.color }}>
                <div className="rules-tp-name" style={{ color: ph.color }}>{ph.name}</div>
                {ph.points.map((p) => <div key={p} className="rules-step-pt">- {p}</div>)}
              </div>
            ))}
          </div>
          <div className="rules-note" style={{ marginTop: 6 }}>Both players gain 1 CP in TP1. From TP2 the player without initiative gains 2 CP instead.</div>
        </AccordionItem>

        <AccordionItem title="Orders & Reference" isOpen={io("orders")} onToggle={() => toggle("orders")}>
          <div className="rules-ref-grid">
            <div className="rules-ref-box">
              <div className="rules-order-name engage">Engage Order</div>
              <div className="rules-step-pt">- Do any actions</div>
              <div className="rules-step-pt">- Valid target in cover</div>
            </div>
            <div className="rules-ref-box">
              <div className="rules-order-name conceal">Conceal Order</div>
              <div className="rules-step-pt">- Can't Shoot or Charge</div>
              <div className="rules-step-pt">- Can't be Shot in cover</div>
            </div>
            <div className="rules-ref-box">
              <div className="rules-ref-head">Valid Target (LoS)</div>
              <div className="rules-sub">On Engage order</div>
              <div className="rules-step-pt">- Can be shot if visible</div>
              <div className="rules-sub" style={{ marginTop: 6 }}>On Conceal order</div>
              <div className="rules-step-pt">- Visible and not in cover</div>
            </div>
            <div className="rules-ref-box cover-wide">
              <div className="rules-ref-head">Cover / Obscured</div>
              <div className="rules-sub">In cover</div>
              <div className="rules-step-pt">- Within 1" of cover terrain that target line crosses, &gt;2" from shooter</div>
              <div className="rules-step-pt">- Retain 1 normal Save vs Shoot</div>
              <div className="rules-sub" style={{ marginTop: 5 }}>Obscured</div>
              <div className="rules-step-pt">- &gt;1" from target line, enemy &gt;1" from it</div>
              <div className="rules-step-pt">- Discard 1 hit, can't use crit</div>
              <div className="rules-ref-head" style={{ marginTop: 10, paddingTop: 8, borderTop: "1px solid var(--line)" }}>Terrain</div>
              {TERRAIN_RULES.map((r) => (
                <div key={r.name} style={{ marginTop: 5 }}>
                  <div className="rules-sub" style={{ fontSize: 17 }}>{r.name}</div>
                  <div className="rules-step-pt">{r.desc}</div>
                </div>
              ))}
            </div>
          </div>
        </AccordionItem>

        <AccordionItem title="Actions" isOpen={io("actions")} onToggle={() => toggle("actions")}>
          <div className="rules-muted" style={{ marginBottom: 8 }}>Cannot repeat same action in one activation</div>
          <div className="rules-steps">
            {ACTIONS.map((a) => (
              <div key={a.name} className="rules-action">
                <div className="rules-action-head">
                  <span className="rules-action-name">{a.name}</span>
                  {a.ap && <span className="rules-ap">{a.ap} AP</span>}
                </div>
                <div className="rules-action-plus">+ {a.plus}</div>
                {a.no && <div className="rules-action-no">⊘ {a.no}</div>}
              </div>
            ))}
          </div>
        </AccordionItem>

        <AccordionItem title="Targeting" isOpen={io("targeting")} onToggle={() => toggle("targeting")}>
          <div style={{ padding: "4px 0 8px" }}>
            <img src={withBase("/Rules_Targeting.png")} alt="Targeting rules" style={{ width: "100%", borderRadius: 3, display: "block" }} />
          </div>
        </AccordionItem>

        <AccordionItem title="Armageddon terrain" isOpen={io("armageddon")} onToggle={() => toggle("armageddon")}>
          {[
            ["Ruins", "Heavy. Sealed window and fan gaps block sight. The large ruin’s upper floor is Ceiling and Vantage, level with bunker roofs for targeting. Its door is Accessible and ignored for control-range visibility. For the barred window above the fan, one end of the sight line must be within 1″ horizontally."],
            ["Wrecks and debris", "Heavy wrecks are Heavy. Light wrecks and debris are Light. Fan and barricade gaps in debris block sight."],
            ["Bunker setup", "Heavy walls, Vantage roof. Keep equipment and deployment markers over 2″ from entrances and window alcoves. Maximum base size inside is 50 mm round or 60 × 35 mm oval."],
            ["Garrison", "Finish a Dash, Reposition or Fall Back at the inner rampart or with the entrance in control range. Take an empty window. Up to four friendlies can garrison an unopposed bunker. A move can switch windows or exit via the rampart or entrance. No entering and leaving during one activation or counteraction."],
            ["Windows", "See to or from an assigned window, never through the bunker. Measure to the alcove if closer. Roof and occupants cannot see or engage each other. Upgrade an available cover save to critical or retain another normal save, without stacking Vantage. Retaliate first through wholly intervening Heavy terrain."],
            ["Searchlight", "Touch the rampart inside to use the light for visibility both ways. Neither side benefits from obscuring against the other. Larger bases can qualify by touching both low sections if the light is free."],
            ["Bunker Fight · 1 AP", "Outside enemy control range, fight from the floor with the entrance in control range against an occupant, or from inside against a floor target within 2″ of the entrance. Treat the pair as in control range for this fight."],
          ].map(([name, text]) => <div className="rules-block" key={name}><b>{name}</b><p>{text}</p></div>)}
          <a href="https://www.warhammer-community.com/en-gb/downloads/kill-team/" target="_blank" rel="noreferrer">GW downloads · see Killzone Armageddon for diagrams and placement exceptions</a>
        </AccordionItem>

        <AccordionItem title="Weapon Rules" isOpen={io("special")} onToggle={() => toggle("special")}>
          {SPECIAL_RULES.map((r) => (
            <div key={r.name} className="rules-special-row">
              <span className="rules-special-name">{r.name}</span>
              <span className="rules-special-desc">{r.desc}</span>
            </div>
          ))}
        </AccordionItem>

        <AccordionItem title="Quick Reference" isOpen={io("quick")} onToggle={() => toggle("quick")}>
          <div className="rules-qref-grid">
            <div>
              <div className="rules-head" style={{ marginTop: 0 }}>Injured</div>
              <div className="rules-block">
                <div className="rules-step-pt">- Below 50% wounds</div>
                <div className="rules-step-pt">- Worsen HIT by 1</div>
                <div className="rules-step-pt">- Reduce move by 2"</div>
              </div>
              <div className="rules-head" style={{ marginTop: 10 }}>Fight Support</div>
              <div className="rules-block">
                <div className="rules-step-pt">- Improve HIT by 1 per ally engaging same enemy</div>
                <div className="rules-step-pt">- Supporter not controlled by other foe</div>
              </div>
            </div>
            <div>
              <div className="rules-head" style={{ marginTop: 0 }}>Modifying Limits</div>
              <div className="rules-block">
                <div className="rules-step-pt">- APL only +/- 1</div>
                <div className="rules-step-pt">- MOVE min 4"</div>
                <div className="rules-step-pt">- HIT: 1 fail / 6 success</div>
                <div className="rules-step-pt">- DEF: 1 fail</div>
              </div>
              <div className="rules-head" style={{ marginTop: 10 }}>Command Re-roll (1 CP)</div>
              <div className="rules-block">
                <div className="rules-step-pt">- After attack or defence</div>
                <div className="rules-step-pt">- Re-roll 1 die</div>
                <div className="rules-step-pt">- Can use more than once</div>
              </div>
            </div>
            <div>
              <div className="rules-head" style={{ marginTop: 0 }}>Valid Target</div>
              <div className="rules-block">
                <div className="rules-step-pt"><b>Engaged</b> – can be shot if visible</div>
                <div className="rules-step-pt"><b>Concealed</b> – visible and NOT in cover</div>
              </div>
              <div className="rules-head" style={{ marginTop: 10 }}>In Cover <span className="rules-muted" style={{ fontSize: 14 }}>→ retain 1 normal save</span></div>
              <div className="rules-block">
                <div className="rules-step-pt">- Within 1" of terrain crossing target line</div>
                <div className="rules-step-pt">- Not within 2" of each other</div>
              </div>
              <div className="rules-head" style={{ marginTop: 10 }}>Obscured <span className="rules-muted" style={{ fontSize: 14 }}>→ discard 1 hit + crits → normal</span></div>
              <div className="rules-block">
                <div className="rules-step-pt">- Cover line crosses HEAVY terrain</div>
                <div className="rules-step-pt">- Both operatives &gt;1" from it</div>
              </div>
              <div className="rules-head" style={{ marginTop: 10 }}>Visibility</div>
              <div className="rules-block">
                <div className="rules-step-pt">- Unobstructed 1mm line from head to any part of target</div>
              </div>
            </div>
            <div>
              <div className="rules-head" style={{ marginTop: 0 }}>Terrain Traits</div>
              <div className="rules-block">
                <div className="rules-step-pt"><b>Accessible</b> – Costs 1" to move through</div>
                <div className="rules-step-pt"><b>Blocking</b> – Gaps where visibility can't be drawn</div>
                <div className="rules-step-pt"><b>Exposed</b> – No protection (ex: ladders)</div>
                <div className="rules-step-pt"><b>Heavy</b> – Large terrain, can obscure operatives</div>
                <div className="rules-step-pt"><b>Light</b> – Smaller terrain, no additional rules</div>
                <div className="rules-step-pt"><b>Vantage</b> – Cover from shooters 2"+ below</div>
              </div>
              <div className="rules-head" style={{ marginTop: 10 }}>Vantage Detail</div>
              <div className="rules-block">
                <div className="rules-sub" style={{ fontSize: 15, marginBottom: 2 }}>Engaged targets (Cover applies):</div>
                <div className="rules-step-pt">- Accurate 1 if 2" above</div>
                <div className="rules-step-pt">- Accurate 2 if 4" above</div>
                <div className="rules-sub" style={{ fontSize: 15, marginTop: 6, marginBottom: 2 }}>Concealed (in Light Cover):</div>
                <div className="rules-step-pt">- Auto-retain 1 Crit Save</div>
                <div className="rules-step-pt">- Or 2 Normal Saves</div>
                <div className="rules-sub" style={{ fontSize: 15, marginTop: 6, marginBottom: 2 }}>Shot from below:</div>
                <div className="rules-step-pt">- A rampart above the targeting line counts as intervening if within the target’s control range. A Heavy rampart can therefore give Heavy cover.</div>
              </div>
            </div>
          </div>
        </AccordionItem>

      </div>
    </div>
  );
}

function TeamRulesList() {
  const [search, setSearch] = useState("");
  const q = search.toLowerCase();
  const filtered = q
    ? libraryTeams.filter((t) => t.name.toLowerCase().includes(q) || t.faction.toLowerCase().includes(q))
    : libraryTeams;

  return (
    <div>
      <input
        className="inp lib-search view-ok"
        placeholder="Search by name or faction…"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
      <div className="lib-list">
        {filtered.map((t) => (
          <div key={t.id} className="lib-row">
            <div className="lib-row-head">
              <div className="lib-row-info" style={{ cursor: "default" }}>
                <div className="lib-row-name">
                  {t.name}
                  <span className="lib-faction-tag">{t.faction}</span>
                </div>
              </div>
              {getRulesPdfUrl(t) || t.id === "IMP-SFV"
                ? <TeamRulesLink team={t} iconOnly />
                : <span className="rules-muted" style={{ padding: "0 12px", fontSize: 13 }}>No PDF</span>}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* COMPOSITION RULES DISPLAY                                          */
/* ------------------------------------------------------------------ */
function CompRules({ teamName }) {
  const rules = compositionRules[teamName];
  if (!rules) return null;

  const leaderLabel = rules.leader?.name
    ? rules.leader.name
    : rules.leader?.options?.map(o => o.name).join(" / ") || "—";

  const leaderWeaponOptions = rules.leader?.weaponOptions || rules.leader?.options?.flatMap(o => o.weaponOptions || []) || [];

  return (
    <div className="lib-detail-section">
      <div className="lib-detail-head">Composition · {teamName === "Ratlings" ? "8–11" : rules.size} operatives</div>

      <div className="comp-block">
        <div className="comp-row comp-leader-row">
          <span className="comp-label">Leader</span>
          <span className="comp-value">{leaderLabel}</span>
        </div>
        {leaderWeaponOptions.length > 0 && (
          <div className="comp-weapon-opts">
            {leaderWeaponOptions.map((opt, i) => (
              <div key={i} className="comp-weapon-opt">· {opt}</div>
            ))}
          </div>
        )}

        {rules.fixedOperatives?.length > 0 && (
          <div className="comp-row">
            <span className="comp-label">Fixed</span>
            <span className="comp-value">{rules.fixedOperatives.map(f => `${f.count > 1 ? f.count + "× " : ""}${f.name}`).join(", ")}</span>
          </div>
        )}

        {rules.operatives?.length > 0 && (
          <div className="comp-pool-block">
            <div className="comp-pool-head">{teamName === "Ratlings" ? "Fill 10 slots, including any free ploys" : "Select " + rules.selectionCount + " from pool"}</div>
            {rules.operatives.map((o, i) => (
              <div key={i} className="comp-op-entry">
                <span className={`comp-op-unique ${o.unique ? "unique" : "repeat"}`}>
                  {o.halfSelection ? "½" : o.selectionWeight > 1 ? `×${o.selectionWeight}` : o.unique ? "1" : "∞"}
                </span>
                <span className="comp-op-name">{o.name}</span>
                {o.starred && <span className="comp-starred">★</span>}
              </div>
            ))}
          </div>
        )}

        {rules.groupLimits?.length > 0 && (
          <div className="comp-limits">
            {rules.groupLimits.map((gl, i) => (
              <div key={i} className="comp-limit-row">★ max {gl.max} starred</div>
            ))}
          </div>
        )}

        {rules.weaponLimits?.length > 0 && (
          <div className="comp-limits">
            {rules.weaponLimits.map((wl, i) => (
              <div key={i} className="comp-limit-row">⚠ Max {wl.max} {wl.weapon}</div>
            ))}
          </div>
        )}

        {rules.notes?.length > 0 && (
          <div className="comp-notes">
            {rules.notes.map((n, i) => <div key={i} className="comp-note">· {n}</div>)}
          </div>
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* LIBRARY                                                            */
/* ------------------------------------------------------------------ */
function LibraryView({ onAdd, onBack, onYourTeams, onRules, onJointOps }) {
  const [search, setSearch] = useState("");
  const [expanded, setExpanded] = useState(null);
  const [added, setAdded] = useState(new Set());

  const q = search.toLowerCase();
  const filtered = q
    ? libraryTeams.filter(
        (t) => t.name.toLowerCase().includes(q) || t.faction.toLowerCase().includes(q)
      )
    : libraryTeams;

  const handleAdd = (t) => {
    onAdd(t);
    setAdded((prev) => new Set([...prev, t.id]));
  };

  return (
    <div className="view">
      <div className="view-head">
        <div>
          <div className="eyebrow">Browse</div>
          <h2>All Killteams</h2>
        </div>
        <span className="chip">{filtered.length} / {libraryTeams.length}</span>
      </div>
      <div className="teams-cta">
        <button className="btn btn-lg btn-amber btn-cta on" onClick={onBack}><ScrollText size={20} /> {scan ? "Library" : "Killteam Library"}</button>
        <button className="btn btn-lg btn-amber btn-cta" onClick={onYourTeams || onBack}><Users size={20} /> {scan ? "Teams" : "Your Kill Teams"}</button>
        <button className="btn btn-lg btn-amber btn-cta" onClick={onRules}><ScrollText size={20} /> Rules</button>
        <button className="btn btn-lg btn-amber btn-cta" onClick={onJointOps}><Users size={20} /> Joint Ops</button>
      </div>

      <DataCredit />

      <input
        className="inp lib-search"
        placeholder="Search by name or faction…"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />

      <div className="lib-list">
        {filtered.map((t) => {
          const isExpanded = expanded === t.id;
          const isAdded = added.has(t.id);
          return (
            <div key={t.id} className="lib-row">
              <div className="lib-row-head">
                <button
                  className="lib-row-info"
                  onClick={() => setExpanded(isExpanded ? null : t.id)}
                >
                  <div className="lib-row-name">
                    {t.name}
                    <span className="lib-faction-tag">{t.faction}</span>
                  </div>
                  <div className="lib-row-meta">
                    <span className="chip"><Users size={11} /> {t.operatives.length}</span>
                    <span className="chip"><Zap size={11} /> {t.ploys.length} ploys</span>
                    <ChevronRight size={14} className={"lib-chevron" + (isExpanded ? " open" : "")} />
                  </div>
                </button>
                <button
                  className={"btn lib-add-btn" + (isAdded ? " btn-added" : " btn-amber")}
                  onClick={() => handleAdd(t)}
                  title={isAdded ? "Added to your roster" : "Add to your roster"}
                >
                  {isAdded ? <Check size={14} /> : <Plus size={14} />}
                </button>
              </div>

              {isExpanded && (
                <div className="lib-detail">
                  <div className="lib-detail-section">
                    <div className="lib-detail-head">Operatives</div>
                    {t.operatives.map((o) => (
                      <div key={o.id} className="lib-op-row">
                        <span className="lib-op-name">{o.name}</span>
                        <span className="lib-op-stats">APL {o.apl} · {o.move}" · {o.save}+ · {o.wounds}W</span>
                      </div>
                    ))}
                  </div>

                  {t.ploys.length > 0 && (
                    <div className="lib-detail-section">
                      <div className="lib-detail-head">Ploys</div>
                      {t.ploys.map((p) => (
                        <div key={p.id} className="lib-ploy-row">
                          <span className={"lib-ploy-type " + p.type}>
                            {p.type === "strategy" ? "S" : "F"}
                          </span>
                          <div>
                            <div className="lib-ploy-name">{p.name}</div>
                            {p.text && <div className="lib-ploy-desc">{highlightMods(p.text)}</div>}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {t.equipment.length > 0 && (
                    <div className="lib-detail-section">
                      <div className="lib-detail-head">Equipment ({t.equipment.length})</div>
                      {t.equipment.map((e) => (
                        <div key={e.id} className="lib-eq-row">
                          <div className="lib-eq-name">{e.name}</div>
                          {e.text && <div className="lib-eq-desc">{highlightMods(e.text)}</div>}
                        </div>
                      ))}
                    </div>
                  )}
                  <CompRules teamName={t.name} />
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* PLAY                                                               */
/* ------------------------------------------------------------------ */
function PlayView({ teams, game, setGame, gameId, setGameId, playerId }) {
  const myPlayerIndex = gameId && game ? game.sides.findIndex((s) => s.ownerId === playerId) : -1;
  const isHost = !gameId || (game ? game.hostId === playerId : false);
  if (gameId && !game) return (
    <div className="view"><div className="empty"><img src={withBase("/firemark.png")} className="boot-mark" alt="KT" /><p style={{marginTop:12}}>Connecting to game {gameId}…</p></div></div>
  );
  if (gameId && game && myPlayerIndex === -1) return (
    <ClaimSide game={game} gameId={gameId} playerId={playerId} setGameId={setGameId} setGame={setGame} />
  );
  if (gameId && game && game.status === "lobby") return (
    <LobbyScreen game={game} gameId={gameId} playerId={playerId} isHost={isHost} setGameId={setGameId} setGame={setGame} />
  );
  if (!game) return <GameSetup teams={teams} setGame={setGame} gameId={gameId} setGameId={setGameId} playerId={playerId} />;
  return <GameBoard teams={teams} game={game} setGame={setGame} gameId={gameId} setGameId={setGameId} playerId={playerId} myPlayerIndex={myPlayerIndex} isHost={isHost} />;
}

function ClaimSide({ game, gameId, playerId, setGameId, setGame }) {
  const [claiming, setClaiming] = useState(false);
  const [err, setErr] = useState("");
  const allClaimed = game.sides.every((s) => s.ownerId);

  const claim = async (idx) => {
    if (claiming) return;
    setClaiming(true);
    setErr("");
    try {
      await fbTransaction(fbRef(db, `games/${gameId}/sides/${idx}/ownerId`), (current) => {
        if (current !== null && current !== undefined) return;
        return playerId;
      });
    } catch {
      setErr("Failed to claim side — try again.");
      setClaiming(false);
    }
  };

  return (
    <div className="view">
      <div className="view-head">
        <div>
          <div className="eyebrow">Online</div>
          <h2>{allClaimed ? "Spectating" : "Pick your side"}</h2>
        </div>
        <button className="btn btn-ghost" onClick={() => { setGameId(null); setGame(null); }}><X size={16} /> Leave</button>
      </div>
      <div className="stack">
        <div className="game-code-banner">
          <span className="muted-label">Game code</span>
          <strong className="game-code-text">{gameId}</strong>
          <button className="mp-copy" onClick={() => navigator.clipboard.writeText(gameLink(gameId))}>
            <Copy size={14} /> Copy link
          </button>
        </div>
        {err && <div className="join-error">{err}</div>}
        {game.sides.map((side, idx) => (
          <div key={idx} className={"claim-card" + (side.ownerId ? " claimed" : "")}>
            <div className="claim-card-info">
              <span className="ally-dot" style={{ background: GROUP_COLORS[(side.group ?? idx) % GROUP_COLORS.length] }} />
              <div>
                <div className="claim-card-name">{side.name}</div>
                <div className="claim-card-team">{side.teamName}</div>
              </div>
            </div>
            {side.ownerId === playerId ? (
              <span className="chip" style={{background:"var(--teal)",color:"#fff"}}>You</span>
            ) : side.ownerId ? (
              <span className="chip">Taken</span>
            ) : (
              <button className="btn btn-amber" onClick={() => claim(idx)} disabled={claiming}>
                Join as {side.name}
              </button>
            )}
          </div>
        ))}
        {allClaimed && (
          <p className="muted-p" style={{textAlign:"center"}}>All sides taken — you're spectating.</p>
        )}
      </div>
    </div>
  );
}

function LobbyScreen({ game, gameId, playerId, isHost, setGameId, setGame }) {
  const mySideIdx = game.sides.findIndex((s) => s.ownerId === playerId);
  const mySide = mySideIdx >= 0 ? game.sides[mySideIdx] : null;
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState("");

  const patchMySide = (fn) => {
    if (mySideIdx < 0) return;
    const updated = fn({ ...game.sides[mySideIdx] });
    fbUpdate(fbRef(db, `games/${gameId}/sides/${mySideIdx}`), updated);
  };

  const startBattle = async () => {
    if (starting) return;
    setStarting(true);
    setStartError("");
    try {
      const critOp = resolveCritOp(game.critOp || "random", game.season);
      await withTimeout(fbUpdate(fbRef(db, `games/${gameId}`), { status: "active", critOp }));
      await withTimeout(fbPush(fbRef(db, `games/${gameId}/log`), {
        id: uid(), tp: 1, phase: "initiative", text: `Battle begins — Initiative Phase. Crit Op: ${critOpById(critOp)?.name}.`, ts: Date.now(),
      }));
    } catch (e) {
      console.error(e);
      setStartError(describeOnlineError(e));
      setStarting(false);
    }
  };

  const removeSide = async (idx) => {
    const newSides = game.sides.filter((_, i) => i !== idx);
    const sidesObj = newSides.reduce((acc, s, i) => ({ ...acc, [i]: s }), {});
    await fbUpdate(fbRef(db, `games/${gameId}`), { sides: sidesObj, turnOrder: turnOrderWithout(game, idx), turnPos: 0 });
  };

  const setOrder = (turnOrder) => fbUpdate(fbRef(db, `games/${gameId}`), { turnOrder, turnPos: 0 });

  const allJoined = game.sides.every((s) => s.ownerId);

  return (
    <div className="view">
      <div className="view-head">
        <div>
          <div className="eyebrow">Online · Lobby</div>
          <h2>Waiting for players</h2>
        </div>
        <button className="btn btn-ghost" onClick={() => { setGameId(null); setGame(null); }}><X size={16} /> Leave</button>
      </div>
      <div className="stack">
        <div className="game-code-banner">
          <span className="muted-label">Game code</span>
          <strong className="game-code-text">{gameId}</strong>
          <button className="mp-copy" onClick={() => navigator.clipboard.writeText(gameLink(gameId))}>
            <Copy size={14} /> Copy link
          </button>
        </div>

        <div className="lobby-players">
          {game.sides.map((side, idx) => (
            <div key={idx} className={"lobby-player-row" + (side.ownerId ? " joined" : "")}>
              <span className="ally-dot" style={{ background: GROUP_COLORS[(side.group ?? idx) % GROUP_COLORS.length] }} />
              <div className="lobby-player-info">
                <span className="lobby-player-name">{side.name}</span>
                <span className="lobby-player-team">{side.teamName}</span>
              </div>
              <span className={"lobby-status-chip" + (side.ownerId ? (side.ownerId === playerId ? " you" : " joined") : " waiting")}>
                {side.ownerId === playerId ? "You" : side.ownerId ? "Joined" : "Waiting…"}
              </span>
              {isHost && side.ownerId !== playerId && game.sides.length > 2 && (
                <button className="lobby-kick-btn" onClick={() => removeSide(idx)} title="Remove this slot">
                  <UserX size={15} />
                </button>
              )}
            </div>
          ))}
        </div>

        <div className="turn-order-section">
          <div className="turn-order-head"><ListOrdered size={13} /> Turn order</div>
          <p className="lobby-tacops-note">{isHost ? "Roll initiative, then set who goes first." : "The host sets the order."}</p>
          <TurnOrderEditor sides={game.sides} order={getTurnOrder(game)} onChange={setOrder} readOnly={!isHost} />
        </div>

        <div className="turn-order-section">
          <div className="turn-order-head"><Target size={13} /> Crit Op</div>
          {isHost
            ? <CritOpSelect season={game.season} value={game.critOp || "random"} onChange={(v) => fbUpdate(fbRef(db, `games/${gameId}`), { critOp: v })} />
            : <p className="lobby-tacops-note">{game.critOp && game.critOp !== "random" ? critOpById(game.critOp)?.name : "Random: picked when the battle starts."}</p>}
        </div>

        <p className="lobby-tacops-note">Approved Ops {game.season || 2025} · set by the host during setup</p>
        {mySide && (
          <div className="lobby-tacops-section">
            <div className="lobby-tacops-head">
              <Lock size={13} /> Secret Tac Ops
            </div>
            <p className="lobby-tacops-note">Only visible to you — pick 1 tac op before the battle starts.</p>
            <GameTacOps
              side={mySide}
              onAddTacOp={(op) => patchMySide((s) => ({ ...s, tacOps: [...(s.tacOps || []), op] }))}
              onRemoveTacOp={(id) => patchMySide((s) => ({ ...s, tacOps: (s.tacOps || []).filter((o) => o.id !== id), scoredTacOps: (s.scoredTacOps || []).filter((x) => x !== id) }))}
            />
          </div>
        )}

        {isHost ? (
          <div className="lobby-start">
            {!allJoined && <p className="lobby-wait-note">Waiting for all players to join…</p>}
            {startError && <div className="join-error">{startError}</div>}
            <button className="btn btn-amber big" onClick={startBattle} disabled={starting}>
              <Play size={18} /> {starting ? "Starting…" : "Start Battle"}
            </button>
          </div>
        ) : (
          <div className="lobby-guest-wait">
            <div className="lobby-wait-spinner" />
            <span>Waiting for host to start the battle…</span>
          </div>
        )}
      </div>
    </div>
  );
}

function GameSetup({ teams, setGame, gameId, setGameId, playerId }) {
  const [mode, setMode] = useState("solo");
  // Only teams that are up to date and legal can be played. The others stay
  // in the list, greyed out, so you can see why.
  const teamProblems = new Map(teams.map((t) => [t.id, checkTeamComposition(t)]));
  const reviewedTeams = teams.filter((t) => !isTeamFlagged(t) && teamProblems.get(t.id).length === 0);
  const [players, setPlayers] = useState([
    { id: uid(), name: "Player 1", teamId: reviewedTeams[0]?.id || "", group: 0 },
    { id: uid(), name: "Player 2", teamId: reviewedTeams[1]?.id || reviewedTeams[0]?.id || "", group: 1 },
  ]);
  const [joinCode, setJoinCode] = useState("");
  const [joinError, setJoinError] = useState("");
  const [joining, setJoining] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState("");

  const update = (id, patch) => setPlayers((ps) => ps.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  const addPlayer = () =>
    setPlayers((ps) => (ps.length >= 6 ? ps : [...ps, { id: uid(), name: `Player ${ps.length + 1}`, teamId: reviewedTeams[0]?.id || "", group: ps.length % GROUP_COLORS.length }]));
  const removePlayer = (id) => setPlayers((ps) => (ps.length <= 2 ? ps : ps.filter((p) => p.id !== id)));
  const groupsUsed = new Set(players.map((p) => p.group)).size;
  const flaggedCount = teams.filter((t) => isTeamFlagged(t)).length;
  const illegalTeams = teams.filter((t) => !isTeamFlagged(t) && teamProblems.get(t.id).length > 0);

  const [season, setSeason] = useState(2026);
  const [standardCP, setStandardCP] = useState(true);
  const buildSide = (p) => {
    const t = teams.find((x) => x.id === p.teamId);
    if (!t) return null;
    return {
      id: p.id, name: p.name, group: p.group,
      teamId: t.id, teamName: t.name, faction: t.faction, killteamId: t.killteamId || t.source?.killteamId || KT_ID_MAP[t.name] || null,
      season, cp: standardCP ? 2 : t.cpStart, vp: 0, critVp: 0, tacVp: 0, startOps: t.operatives.length, normalKills: 0, smallKills: 0, capturePoints: [false, false, false], usedPloys: [], activePloys: [],
      tacOps: [], scoredTacOps: [],
      ploys: (t.ploys || []).map(p => p.ratlingFree ? { ...p, cp: 0 } : p), equipment: t.equipment.filter((e) => e.selected),
      ops: t.operatives.map((o) => ({ ...o, weapons: carriedWeapons(o.weapons), cur: o.wounds, activated: false, baseApl: o.apl || 0, apSpent: 0, aplEffects: [] })),
    };
  };

  const canStart = players.length >= 2 && players.every((p) => p.teamId && reviewedTeams.some((t) => t.id === p.teamId));

  // Turn order is kept as player ids so it survives adding and removing players.
  const [orderIds, setOrderIds] = useState([]);
  const [critChoice, setCritChoice] = useState("random");
  const kept = orderIds.filter((id) => players.some((p) => p.id === id));
  const orderedIds = [...kept, ...players.map((p) => p.id).filter((id) => !kept.includes(id))];
  const turnOrder = orderedIds.map((id) => players.findIndex((p) => p.id === id));

  const start = () => {
    if (!canStart) return;
    const critOp = resolveCritOp(critChoice, season);
    setGame({
      tp: 1, phase: "initiative", critOp, season,
      sides: players.map(buildSide).filter(Boolean),
      turnOrder, turnPos: 0,
      log: [{ id: uid(), tp: 1, phase: "initiative", text: `Battle begins — Initiative Phase. Crit Op: ${critOpById(critOp)?.name}.`, ts: Date.now() }],
    });
  };

  const createOnlineGame = async () => {
    if (!canStart || creating) return;
    setCreating(true);
    setCreateError("");
    try {
      const code = generateGameCode();
      const sides = players.map((p, i) => {
        const side = buildSide(p);
        if (!side) return null;
        return { ...side, ownerId: i === 0 ? playerId : null };
      }).filter(Boolean);
      await withTimeout(fbSet(fbRef(db, `games/${code}`), {
        tp: 1, phase: "initiative",
        hostId: playerId,
        status: "lobby",
        sides: sides.reduce((acc, s, i) => ({ ...acc, [i]: s }), {}),
        turnOrder: sides.map((_, i) => i), turnPos: 0,
        critOp: critChoice, season,
        log: {},
      }));
      await withTimeout(fbPush(fbRef(db, `games/${code}/log`), {
        id: uid(), tp: 1, phase: "initiative", text: "Battle begins — Initiative Phase.", ts: Date.now(),
      }));
      setGame(null);
      setGameId(code);
    } catch (e) {
      console.error(e);
      setCreateError(describeOnlineError(e));
      setCreating(false);
    }
  };

  const handleJoin = async () => {
    const code = joinCode.trim().toUpperCase();
    if (!code) { setJoinError("Enter a game code"); return; }
    setJoining(true);
    setJoinError("");
    try {
      const snapshot = await withTimeout(fbGet(fbRef(db, `games/${code}`)));
      if (!snapshot.exists()) { setJoinError("Game not found — check the code."); setJoining(false); return; }
      setGameId(code);
    } catch (e) {
      console.error(e);
      setJoinError(describeOnlineError(e));
    }
    setJoining(false);
  };

  const modeToggle = import.meta.env.MODE === "design" ? (
    <p className="ops-note">Test mode · Local battles only. Online games and sharing are off.</p>
  ) : (
    <div className="seg">
      <button className={"seg-btn" + (mode === "solo" ? " on" : "")} onClick={() => setMode("solo")}>Solo</button>
      <button className={"seg-btn" + (mode === "online" ? " on" : "")} onClick={() => setMode("online")}>Online</button>
    </div>
  );

  if (teams.length === 0) {
    return (
      <div className="view">
        {modeToggle}
        {mode === "online" ? (
          <>
            <div className="view-head"><div><div className="eyebrow">Online</div><h2>Join a game</h2></div></div>
            <div className="join-section">
              <div className="join-row">
                <input className="inp join-code-input" value={joinCode}
                  onChange={(e) => { setJoinCode(e.target.value.toUpperCase()); setJoinError(""); }}
                  placeholder="Game code" maxLength={8} onKeyDown={(e) => e.key === "Enter" && handleJoin()} />
                <button className="btn btn-amber" onClick={handleJoin} disabled={joining || !joinCode.trim()}>
                  {joining ? "…" : "Join"}
                </button>
              </div>
              {joinError && <div className="join-error">{joinError}</div>}
            </div>
          </>
        ) : (
          <div className="empty"><Crosshair size={28} /><p>Build at least one kill team first, then come back to start a game.</p></div>
        )}
      </div>
    );
  }

  return (
    <div className="view">
      {modeToggle}

      {mode === "online" && (
        <div className="join-section">
          <div className="join-row">
            <input className="inp join-code-input" value={joinCode}
              onChange={(e) => { setJoinCode(e.target.value.toUpperCase()); setJoinError(""); }}
              placeholder="Enter code to join…" maxLength={8} onKeyDown={(e) => e.key === "Enter" && handleJoin()} />
            <button className="btn btn-ghost" onClick={handleJoin} disabled={joining || !joinCode.trim()}>
              {joining ? "…" : "Join game"}
            </button>
          </div>
          {joinError && <div className="join-error">{joinError}</div>}
          <div className="join-divider"><span>or create a new game below</span></div>
        </div>
      )}

      <div className="view-head">
        <div>
          <div className="eyebrow">{mode === "online" ? "Online" : "Deploy"}</div>
          <h2>Start a battle</h2>
        </div>
        <span className="chip">{players.length} players</span>
      </div>

      {flaggedCount > 0 && (
        <div className="backup-msg">
          ⚠ {flaggedCount} team{flaggedCount > 1 ? "s" : ""} need review before they can be used — go to "Your Kill Teams" to review.
        </div>
      )}
      {illegalTeams.length > 0 && (
        <div className="backup-msg">
          ⚠ Can't be played until fixed in "Your Kill Teams": {illegalTeams.map((t) => t.name).join(", ")}.
        </div>
      )}

      <div className="setup">
        {players.map((p, i) => (
          <div key={p.id} className="player-row" style={{ borderLeftColor: GROUP_COLORS[p.group % GROUP_COLORS.length] }}>
            <div className="player-row-top">
              <input className="ghost-input player-name" value={p.name} onChange={(e) => update(p.id, { name: e.target.value })} placeholder={`Player ${i + 1}`} />
              {players.length > 2 && (
                <button className="icon-btn danger" onClick={() => removePlayer(p.id)} aria-label="remove player"><X size={15} /></button>
              )}
            </div>
            <select className="inp" value={p.teamId} onChange={(e) => update(p.id, { teamId: e.target.value })}>
              <option value="">— pick a team —</option>
              {teams.map((t) => {
                const flagged = isTeamFlagged(t);
                const illegal = !flagged && teamProblems.get(t.id).length > 0;
                return (
                  <option key={t.id} value={t.id} disabled={flagged || illegal}>
                    {t.name}{flagged ? " — needs review" : illegal ? " — needs fixing" : ""}
                  </option>
                );
              })}
            </select>
            <div className="ally-pick">
              <span className="ally-pick-lbl">Side</span>
              {GROUP_COLORS.slice(0, Math.min(players.length, 6)).map((c, gi) => (
                <button key={gi} className={"ally-swatch" + (p.group === gi ? " on" : "")}
                  style={{ background: c }} onClick={() => update(p.id, { group: gi })} aria-label={`alliance ${gi + 1}`}>
                  {p.group === gi && <Check size={12} />}
                </button>
              ))}
            </div>
          </div>
        ))}

        {players.length < 6 && (
          <button className="add-row" onClick={addPlayer}><Plus size={16} /> Add player</button>
        )}

        {mode === "solo" && (
          <div className="turn-order-section">
            <div className="turn-order-head"><ListOrdered size={13} /> Turn order</div>
            <TurnOrderEditor sides={players} order={turnOrder} onChange={(next) => setOrderIds(next.map((i) => players[i].id))} />
          </div>
        )}

        <div className="turn-order-section">
          <div className="turn-order-head"><Target size={13} /> Crit Op</div>
          <SeasonSelect season={season} onChange={year => { setSeason(year); setCritChoice("random"); }} />
          <CritOpSelect season={season} value={critChoice} onChange={setCritChoice} />
          <label className="ops-note"><input type="checkbox" checked={standardCP} onChange={e => setStandardCP(e.target.checked)} /> Start everyone at 2 CP (Approved Ops) instead of saved CP</label>
          <p className="ops-note">Confirming turn order adds CP each Strategy phase. Everyone gains 1 CP in TP1. From TP2 the first player gains 1 CP and the others gain 2 CP each.</p>
          {mode === "online" && <p className="lobby-tacops-note">You can still change it in the lobby.</p>}
        </div>

        <div className="setup-hint">
          {mode === "online"
            ? "You'll control the first player slot. Others join with the code after you create the game."
            : groupsUsed === 1
              ? "Everyone's on the same side — change the colours to split into 1v1, 2v2, 1v1v1…"
              : `${groupsUsed} sides in play. Same colour = allies.`}
        </div>

        {mode === "solo" ? (
          <button className="btn btn-amber big" onClick={start} disabled={!canStart}><Play size={18} /> Begin battle</button>
        ) : (
          <button className="btn btn-amber big" onClick={createOnlineGame} disabled={!canStart || creating}>
            <Play size={18} /> {creating ? "Creating…" : "Create Online Game"}
          </button>
        )}
        {mode === "online" && createError && (
          <div className="join-error">{createError}</div>
        )}
      </div>
    </div>
  );
}

const groupColor = (side) => GROUP_COLORS[(side?.group ?? 0) % GROUP_COLORS.length];
const ordinal = (n) => `${n}${["th", "st", "nd", "rd"][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] || "th"}`;
const orderText = (sides, order) => order.map((i) => sides[i]?.name).join(" → ");

// Up/down list of who plays 1st, 2nd, 3rd… `order` is a list of side indexes.
function TurnOrderEditor({ sides, order, onChange, allowSitOut = false, readOnly = false, awards }) {
  const out = sides.map((_, i) => i).filter((i) => !order.includes(i));
  return (
    <div className="turn-order">
      {order.map((sideIdx, pos) => (
        <div key={sideIdx} className="turn-order-row" style={{ borderLeftColor: groupColor(sides[sideIdx]) }}>
          <span className="turn-order-num">{ordinal(pos + 1)}</span>
          <span className="turn-order-name">{sides[sideIdx]?.name}
            {awards?.[pos] > 0 && <strong className="order-cp">+{awards[pos]} CP</strong>}
          </span>
          {!readOnly && (
            <>
              {allowSitOut && order.length > 1 && (
                <button className="turn-order-sit" onClick={() => onChange(order.filter((i) => i !== sideIdx))}>Sit out</button>
              )}
              <button className="icon-btn" disabled={pos === 0} onClick={() => onChange(moveItem(order, pos, -1))} aria-label={`move ${sides[sideIdx]?.name} up`}><ArrowUp size={16} /></button>
              <button className="icon-btn" disabled={pos === order.length - 1} onClick={() => onChange(moveItem(order, pos, 1))} aria-label={`move ${sides[sideIdx]?.name} down`}><ArrowDown size={16} /></button>
            </>
          )}
        </div>
      ))}
      {out.map((sideIdx) => (
        <div key={sideIdx} className="turn-order-row sitting" style={{ borderLeftColor: groupColor(sides[sideIdx]) }}>
          <span className="turn-order-num">—</span>
          <span className="turn-order-name">{sides[sideIdx]?.name} (sitting out)</span>
          {!readOnly && <button className="turn-order-sit" onClick={() => onChange([...order, sideIdx])}>Add back</button>}
        </div>
      ))}
    </div>
  );
}

// Host's picker: either the initiative question at a new turning point, or a
// mid-game edit.
function TurnOrderModal({ game, asking, onSave, onClose, error }) {
  const [draft, setDraft] = useState(() => getTurnOrder(game));
  const awards = asking ? strategyCp(game, draft) : null;
  const addingCp = awards?.some(Boolean);
  return (
    <Modal title={asking ? `Turning Point ${game.tp}: who goes first?` : "Turn order"} onClose={onClose}>
      <p className="muted-p">{!asking
        ? "Change who plays when. This won’t change CP."
        : game.sides.length > 2
          ? "Put the highest roll first, then the next highest. Re-roll ties. Players sitting out get no CP."
          : "The roll winner can go first or pass. Put whoever goes first at the top."}</p>
      {asking && !addingCp && <p className="muted-p">CP already awarded this turning point.</p>}
      <TurnOrderEditor sides={game.sides} order={draft} onChange={setDraft} allowSitOut awards={awards} />
      {error && <p role="alert" className="join-error">{error}</p>}
      <div className="modal-actions">
        <button className="btn btn-amber" onClick={() => onSave(draft)}>{addingCp ? "Use this order and add CP" : "Save order"}</button>
      </div>
    </Modal>
  );
}

// Fixed just above the Teams / Battle tabs.
function TurnBar({ side, mine, waiting, canBack, canEnd, onBack, onEnd, onShow, onEditOrder }) {
  const [slot, setSlot] = useState(null);
  useEffect(() => { setSlot(document.getElementById("turnbar-slot")); }, []);
  if (!slot || !side) return null;
  return createPortal(
    <div className={"turn-bar" + (mine ? " mine" : "")} style={{ "--team": groupColor(side) }}>
      <button className="turn-btn" onClick={onBack} disabled={!canBack}><ChevronLeft size={18} /> Back</button>
      <button className="turn-mid" onClick={onShow}>
        <span className="turn-name">{mine ? "Your turn" : `${side.name}'s turn`}</span>
        {waiting && <span className="turn-sub">Host is choosing who goes first…</span>}
      </button>
      {onEditOrder && <button className="turn-order-btn" onClick={onEditOrder} aria-label="edit turn order" title="Turn order"><ListOrdered size={18} /></button>}
      <button className="turn-btn end" onClick={onEnd} disabled={!canEnd}>End Turn <ChevronRight size={18} /></button>
    </div>,
    slot,
  );
}

const captureNote = (lines) => (lines.length ? { id: uid(), lines } : null);

// Short on-screen note of the capture-point VP just handed out.
function CaptureToast({ note }) {
  // Whatever was already there when this screen opened is old news.
  const [seen, setSeen] = useState(note?.id || null);
  const show = !!note && note.id !== seen;
  useEffect(() => {
    if (!show) return undefined;
    const timer = setTimeout(() => setSeen(note.id), 8000);
    return () => clearTimeout(timer);
  }, [show, note?.id]);
  if (!show) return null;
  return (
    <button className="capture-toast" onClick={() => setSeen(note.id)} role="status">
      {Object.values(note.lines || {}).map((line, i) => <span key={i}>{line}</span>)}
    </button>
  );
}

function GameBoard({ teams, game, setGame, gameId, setGameId, playerId, myPlayerIndex, isHost }) {
  const [active, setActive] = useState(() => gameId && !isHost && myPlayerIndex >= 0 ? myPlayerIndex : 0);

  // The whole app takes on the colour of the side being viewed.
  const viewedColor = groupColor(game.sides[active]);
  useEffect(() => {
    document.documentElement.style.setProperty("--amber", viewedColor);
    return () => document.documentElement.style.removeProperty("--amber");
  }, [viewedColor]);
  const [showRules, setShowRules] = useState(false);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [perPlayerDice, setPerPlayerDice] = useState(() => game.sides.map(() => ({ open: false, count: 4, type: 6, results: [] })));
  const updateDice = (patch) => {
    setPerPlayerDice(prev => prev.map((d, i) => i === active ? { ...d, ...patch } : d));
    if (patch.results) {
      const d = perPlayerDice[active] || { count: 4, type: 6 };
      const rs = patch.results;
      const summary = d.type === 6
        ? `${rs.filter(r => r === 6).length} crit · ${rs.filter(r => r === 1).length} fail`
        : `Total: ${rs.reduce((a, b) => a + b, 0)}`;
      log(`${game.sides[active].name} rolled ${rs.length}D${d.type}: ${rs.join(", ")} — ${summary}`);
    }
  };
  const log = (text) => {
    const entry = { id: uid(), tp: game.tp, phase: game.phase, text, ts: Date.now() };
    if (gameId) {
      fbPush(fbRef(db, `games/${gameId}/log`), entry);
    } else {
      setGame((g) => ({ ...g, log: [entry, ...g.log] }));
    }
  };

  const patchSide = (i, fn) => {
    if (gameId) {
      // A guest editing an operative must not send an old CP balance over
      // the host's new award (or the old operative over a CP adjustment).
      const before = game.sides[i];
      const changes = Object.entries(fn(before)).filter(([key, value]) => value !== before[key]);
      if (changes.length) fbUpdate(fbRef(db, `games/${gameId}/sides/${i}`), Object.fromEntries(changes));
    } else {
      setGame((g) => ({ ...g, sides: g.sides.map((s, j) => (j === i ? fn(s) : s)) }));
    }
  };

  // Games started before baseApl existed: fill it in once. (Game state only —
  // saved teams are read, never written.)
  const backfilledFor = useRef(null);
  useEffect(() => {
    const key = gameId || "local";
    if (backfilledFor.current === key) return;
    const filled = backfillBaseApl(game, teams);
    backfilledFor.current = key;
    if (!filled) return;
    if (gameId) {
      const updates = {};
      filled.sides.forEach((s, i) => s.ops.forEach((o, j) => {
        if (Number.isFinite(game.sides[i].ops[j].baseApl)) return;
        updates[`sides/${i}/ops/${j}/baseApl`] = o.baseApl;
        updates[`sides/${i}/ops/${j}/apSpent`] = o.apSpent;
      }));
      fbUpdate(fbRef(db, `games/${gameId}`), updates);
    } else {
      setGame((g) => backfillBaseApl(g, teams) || g);
    }
  }, [game, teams, gameId]);

  // The operative each side has pinned (this device only).
  const [pinned, setPinned] = useState({});
  const pinOp = (sideIdx, opId) => setPinned((p) => ({ ...p, [sideIdx]: opId }));

  // Change one operative's APL effects. It may be on any side (abilities can
  // target enemies), so it's addressed by side index + operative id — two
  // players running the same saved team share operative ids.
  const updateAplEffects = (sideIdx, opId, fn) => {
    const side = game.sides[sideIdx];
    const opIdx = side ? side.ops.findIndex((o) => o.id === opId) : -1;
    if (opIdx < 0) return;
    if (gameId) {
      const next = fn(opAplEffects(side.ops[opIdx]), side.ops[opIdx]);
      fbSet(fbRef(db, `games/${gameId}/sides/${sideIdx}/ops/${opIdx}/aplEffects`), next.length ? next : null);
    } else {
      setGame((g) => ({
        ...g,
        sides: g.sides.map((s, j) => (j !== sideIdx ? s : {
          ...s, ops: s.ops.map((o) => (o.id === opId ? { ...o, aplEffects: fn(opAplEffects(o), o) } : o)),
        })),
      }));
    }
  };
  const addAplEffect = (sideIdx, opId, delta, until, source) => {
    const target = game.sides[sideIdx]?.ops.find((o) => o.id === opId);
    if (!target) return;
    // Added part-way through the pinned operative's activation?
    const midActivation = pinned[sideIdx] === opId && opHasActed(target);
    updateAplEffects(sideIdx, opId, (effects) => [...effects, makeAplEffect(target, delta, until, source, midActivation)]);
    log(`${delta > 0 ? "+1" : "−1"} APL on ${game.sides[sideIdx].name} · ${target.name} (${APL_UNTIL_LABEL[until]})${source ? ` — ${source}` : ""}`);
  };
  const removeAplEffect = (sideIdx, opId, effectId) =>
    updateAplEffects(sideIdx, opId, (effects) => effects.filter((e) => e.id !== effectId));

  const gameOver = game.phase === "completed";

  const advancePhase = () => {
    if (gameOver || game.askOrder) return;
    if (gameId) {
      if (game.phase === "initiative") {
        fbUpdate(fbRef(db, `games/${gameId}`), { phase: "strategy", turnPos: 0, askOrder: true });
      } else if (game.phase === "strategy") {
        fbUpdate(fbRef(db, `games/${gameId}`), { phase: "firefight", undoAdvance: null, turnPos: 0, askOrder: null });
      } else if (game.tp >= 4) {
        // End of TP4 firefight → complete the battle
        const capture = awardCapturePoints(game.sides);
        const updates = { phase: "completed", undoAdvance: null, turnPos: 0, askOrder: null, captureNote: captureNote(capture.lines) };
        capture.sides.forEach((s, idx) => { updates[`sides/${idx}`] = s; });
        fbUpdate(fbRef(db, `games/${gameId}`), updates);
        capture.lines.forEach((text) => log(text));
      } else {
        const newTp = game.tp + 1;
        const capture = awardCapturePoints(game.sides);
        const newSides = readySidesForNewTurningPoint(capture.sides);
        // Keep the sides exactly as they were, so Back can undo a mis-tap.
        const updates = { tp: newTp, phase: "strategy", turnPos: 0, askOrder: true, captureNote: captureNote(capture.lines), undoAdvance: { tp: game.tp, sides: game.sides, turnOrder: getTurnOrder(game) } };
        newSides.forEach((s, idx) => { updates[`sides/${idx}`] = s; });
        fbUpdate(fbRef(db, `games/${gameId}`), updates);
        capture.lines.forEach((text) => log(text));
        fbPush(fbRef(db, `games/${gameId}/log`), { id: uid(), tp: newTp, phase: "strategy", text: `— Turning Point ${newTp} —`, ts: Date.now() });
      }
    } else {
      setGame((g) => {
        const { undoAdvance, ...kept } = g;
        const rest = { ...kept, turnPos: 0, askOrder: false };
        if (g.phase === "initiative") return { ...g, phase: "strategy", turnPos: 0, askOrder: true };
        if (g.phase === "strategy") return { ...rest, phase: "firefight" };
        const capture = awardCapturePoints(g.sides);
        // Newest first, like the rest of the log.
        const captured = capture.lines.map((text) => ({ id: uid(), tp: g.tp, phase: "firefight", text, ts: Date.now() })).reverse();
        if (g.tp >= 4) {
          // End of TP4 firefight → complete the battle
          return { ...rest, phase: "completed", sides: capture.sides, captureNote: captureNote(capture.lines), log: [...captured, ...g.log] };
        }
        const newTp = g.tp + 1;
        return {
          ...g, tp: newTp, phase: "strategy", turnPos: 0, askOrder: true,
          sides: readySidesForNewTurningPoint(capture.sides),
          captureNote: captureNote(capture.lines),
          undoAdvance: { tp: g.tp, sides: g.sides, turnOrder: getTurnOrder(g) },
          log: [{ id: uid(), tp: newTp, phase: "strategy", text: `— Turning Point ${newTp} —`, ts: Date.now() }, ...captured, ...g.log],
        };
      });
    }
  };

  // Back from the Strategy phase we just advanced into: put every side back
  // exactly as it was (this also restores the capture-point VP and lit pips).
  const canUndoAdvance = (g) =>
    g.phase === "strategy" && g.undoAdvance && g.undoAdvance.tp === g.tp - 1 && Array.isArray(g.undoAdvance.sides) && g.undoAdvance.sides.length === g.sides.length;

  const retreatPhase = () => {
    // Any phase change hands the turn back to the first player.
    const reset = { turnPos: 0, askOrder: null, captureNote: null };
    if (gameId) {
      if (game.phase === "initiative") return;
      if (canUndoAdvance(game)) {
        const updates = { tp: game.undoAdvance.tp, phase: "firefight", undoAdvance: null, ...reset, turnOrder: game.undoAdvance.turnOrder || getTurnOrder(game) };
        game.undoAdvance.sides.forEach((s, idx) => { updates[`sides/${idx}`] = s; });
        fbUpdate(fbRef(db, `games/${gameId}`), updates);
        fbPush(fbRef(db, `games/${gameId}/log`), { id: uid(), tp: game.undoAdvance.tp, phase: "firefight", text: `↩ Back to Turning Point ${game.undoAdvance.tp} (new turning point undone)`, ts: Date.now() });
        return;
      }
      if (game.phase === "firefight") fbUpdate(fbRef(db, `games/${gameId}`), { phase: "strategy", ...reset });
      else if (game.tp <= 1) fbUpdate(fbRef(db, `games/${gameId}`), { phase: "initiative", ...reset });
      else fbUpdate(fbRef(db, `games/${gameId}`), { tp: game.tp - 1, phase: "firefight", ...reset });
    } else {
      setGame((g) => {
        if (g.phase === "initiative") return g;
        if (canUndoAdvance(g)) {
          const { undoAdvance, ...rest } = g;
          return {
            ...rest, ...reset, tp: undoAdvance.tp, phase: "firefight", sides: undoAdvance.sides,
            turnOrder: undoAdvance.turnOrder || getTurnOrder(g),
            log: [{ id: uid(), tp: undoAdvance.tp, phase: "firefight", text: `↩ Back to Turning Point ${undoAdvance.tp} (new turning point undone)`, ts: Date.now() }, ...g.log],
          };
        }
        if (g.phase === "firefight") return { ...g, ...reset, phase: "strategy" };
        if (g.tp <= 1) return { ...g, ...reset, phase: "initiative" };
        return { ...g, ...reset, tp: g.tp - 1, phase: "firefight" };
      });
    }
  };

  /* ---- turns ---- */
  const turnOrder = getTurnOrder(game);
  const turnPos = getTurnPos(game);
  const turnIdx = currentSideIdx(game);
  const passedIdx = previousSideIdx(game);
  const ownsIdx = (i) => !!gameId && game.sides[i]?.ownerId === playerId;
  const showTurns = game.phase === "strategy" || game.phase === "firefight";
  const canEndTurn = !gameId || isHost || ownsIdx(turnIdx);
  const canTurnBack = passedIdx !== null && (!gameId || isHost || ownsIdx(passedIdx));

  // Ignore a second tap that lands right after the turn has just changed.
  const lastTurnChange = useRef(0);
  useEffect(() => { lastTurnChange.current = Date.now(); }, [turnPos, game.phase, game.tp]);
  const tooSoon = () => {
    if (Date.now() - lastTurnChange.current < 700) return true;
    lastTurnChange.current = Date.now();
    return false;
  };

  // Move the turn by +1 or −1, but only if it's still where this device saw
  // it, so two people pressing at once can't skip a player.
  const shiftTurn = (expected, step) => {
    const next = expected + step;
    if (next < 0) return;
    const nameAt = (p) => game.sides[turnOrder[p % turnOrder.length]]?.name;
    const text = step > 0 ? `${nameAt(expected)} ended their turn — ${nameAt(next)}'s turn` : `Turn back to ${nameAt(next)}`;
    if (gameId) {
      fbTransaction(fbRef(db, `games/${gameId}/turnPos`), (current) => ((current ?? 0) === expected ? next : undefined))
        .then((result) => { if (result.committed) log(text); });
    } else {
      const entry = { id: uid(), tp: game.tp, phase: game.phase, text, ts: Date.now() };
      setGame((g) => (getTurnPos(g) === expected ? { ...g, turnPos: next, log: [entry, ...g.log] } : g));
    }
  };

  const [expendAsk, setExpendAsk] = useState(null);
  const endTurn = () => {
    if (tooSoon()) return;
    const op = game.sides[turnIdx]?.ops.find((o) => o.id === pinned[turnIdx]);
    if (op && !opIsDown(op) && opStatus(op) === "ready") setExpendAsk({ sideIdx: turnIdx, op, pos: turnPos });
    else shiftTurn(turnPos, 1);
  };
  const answerExpend = (markIt) => {
    const { sideIdx, op, pos } = expendAsk;
    setExpendAsk(null);
    if (markIt) {
      patchSide(sideIdx, (s) => ({ ...s, ops: s.ops.map((o) => (o.id === op.id ? { ...o, ...expendPatch(o) } : o)) }));
      pinOp(sideIdx, null);
      log(`${game.sides[sideIdx].name} · ${op.name}: expended`);
    }
    shiftTurn(pos, 1);
  };

  const [editingOrder, setEditingOrder] = useState(false);
  const [orderError, setOrderError] = useState("");
  const askingOrder = !!game.askOrder && !gameOver;
  const patchGame = (fields) => {
    if (gameId) fbUpdate(fbRef(db, `games/${gameId}`), fields);
    else setGame((g) => ({ ...g, ...fields }));
  };
  const closeOrder = () => {
    setOrderError("");
    setEditingOrder(false);
    if (askingOrder) retreatPhase();
  };
  const saveOrder = async (next) => {
    setOrderError("");
    if (!askingOrder) {
      patchGame({ turnOrder: next, turnPos: turnPosAfterReorder(game, next) });
      setEditingOrder(false);
      log(`Turn order: ${orderText(game.sides, next)}`);
      return;
    }
    const confirm = current => confirmInitiative(current, game.tp, next);
    if (gameId) {
      try {
        // Recalculate from the current server balances if a player spent CP
        // while the host was choosing the order.
        const result = await fbTransaction(fbRef(db, `games/${gameId}`), confirm);
        if (!result.committed) return;
      } catch {
        setOrderError("Couldn’t save the order or add CP. Check your connection and try again.");
        return;
      }
    } else {
      setGame(g => confirm(g) ?? g);
    }
    setEditingOrder(false);
    const awards = strategyCp(game, next);
    log("Turn order: " + next.map((i, pos) => game.sides[i].name + (awards[pos] ? ` +${awards[pos]} CP` : "")).join(" → "));
  };

  const canRetreat = !(game.phase === "initiative") && !gameOver;

  return (
    <div className="board">
      {import.meta.env.MODE === "design" && scan && createPortal(
        <span className="scan-turn" aria-live="polite">Turning Point <b>{game.tp}</b></span>,
        document.getElementById("design-bar")
      )}
      <header className="banner">
        <div className="banner-stripes" />
        <div className="banner-row">
          <div className="banner-center">
            <div className="tp-heading">
              <div className="tp-label">Turning Point</div>
              <div className="tp-num">{game.tp}</div>
              <div className="tp-label">Turning Point</div>
            </div>
            <div className="phase-row">
              <button
                className="phase-side-btn"
                onClick={retreatPhase}
                disabled={!canRetreat || askingOrder}
                aria-label="go back one step"
              >
                <ChevronLeft size={36} />
              </button>
              <button className="phase-pill" onClick={advancePhase} disabled={gameOver || askingOrder}>
                {scan && (game.phase === "strategy" || game.phase === "firefight") && (
                  <span className="phase-turn">TP <b>{game.tp}</b></span>
                )}
                <span className={"phase-dot " + game.phase} />
                <span className="phase-name">
                  {game.phase === "completed" ? "Battle Over" : game.phase === "initiative" ? "Initiative" : game.phase === "strategy" ? "Strategy" : "Firefight"}
                </span>
                {gameOver
                  ? <span className="phase-next phase-end">Final scores tallied</span>
                  : game.phase === "initiative"
                    ? <span className="phase-next phase-initiative-tip">begin Strategy T1 <ChevronRight size={18} /></span>
                    : game.phase === "firefight" && game.tp >= 4
                      ? <span className="phase-next phase-end">End Battle <ChevronRight size={18} /></span>
                      : <span className="phase-next">tap to advance <ChevronRight size={18} /></span>}
              </button>
              <button className="phase-side-btn" onClick={() => setConfirmEnd(true)} aria-label="end game">
                <RotateCcw size={32} />
              </button>
            </div>
          </div>
        </div>
      </header>

      {gameId && (
        <div className="mp-banner">
          <span className="mp-code">{gameId}</span>
          <button className="mp-copy" onClick={() => navigator.clipboard.writeText(gameLink(gameId))}>
            <Copy size={13} /> Copy link
          </button>
        </div>
      )}

      <div className="side-switch">
        {game.sides.map((s, i) => {
          const score = scoreFor(game.sides, i, gameOver);
          const living = s.ops.filter((o) => !opIsDown(o));
          const readyCount = living.filter((o) => opStatus(o) === "ready").length;
          const hasTurn = showTurns && turnIdx === i;
          return (
            <button key={i} className={"side-tab" + (!showRules && active === i ? " on" : "") + (hasTurn ? " has-turn" : "")} onClick={() => { setShowRules(false); setActive(i); }}
              style={{
                "--team": groupColor(s),
                borderBottomColor: !showRules && active === i ? groupColor(s) : "transparent",
                background: !showRules && active === i ? groupColor(s) + "26" : undefined,
              }}>
              {hasTurn && <span className="side-tab-turn"><Play size={10} /> Turn</span>}
              <span className="side-tab-name">
                <span className="ally-dot" style={{ background: groupColor(s) }} />
                {s.name}
              </span>
              <span className="side-tab-stats"><Zap size={12} />{s.cp} · <Flag size={12} />{score.total}</span>
              {scan && <span className="scan-team">{s.teamName || s.faction}</span>}
              <span className="side-tab-ops">C{score.crit} · T{score.tac} · K{score.kill}</span>
              <span className="side-tab-ready">Ready {readyCount}/{living.length}</span>
            </button>
          );
        })}
      </div>

      {gameOver && <FinalScores sides={game.sides} />}

      {showRules && <RulesView />}
      {!showRules && <SidePanel
        key={active}
        readOnly={!!gameId && !isHost && !ownsIdx(active)}
        ownsSide={!gameId || game.sides[active]?.ownerId === playerId}
        side={game.sides[active]}
        onCp={(v) => patchSide(active, (s) => ({ ...s, cp: Math.max(0, v) }))}
        onVp={(v) => patchSide(active, (s) => ({ ...s, vp: Math.max(0, v) }))}
        onNormalKills={(v) => patchSide(active, (s) => ({ ...s, normalKills: Math.max(0, Math.min(MAX_KILL_PIPS, v)) }))}
        onSmallKills={(v) => patchSide(active, (s) => ({ ...s, smallKills: Math.max(0, Math.min(MAX_KILL_PIPS, v)) }))}
        onCapturePoints={(v) => patchSide(active, (s) => ({ ...s, capturePoints: v }))}
        onOp={(opId, patch) => patchSide(active, (s) => ({ ...s, ops: s.ops.map((o) => (o.id === opId ? { ...o, ...patch } : o)) }))}
        onTogglePloy={(p, vsStrategy = false) => {
          const s = game.sides[active];
          const isActive = (s.activePloys || []).includes(p.id);
          const cost = ployCost(s, p, vsStrategy);
          if (!isActive && s.cp < cost) { log(`${s.name}: not enough CP for ${p.name}`); return; }
          patchSide(active, (ss) => ({
            ...ss,
            cp: isActive ? ss.cp + cost : ss.cp - cost,
            ...(hasStrategySurcharge(p) ? { strategySurchargePloyId: !isActive && vsStrategy ? p.id : null } : {}),
            activePloys: isActive
              ? (ss.activePloys || []).filter(x => x !== p.id)
              : [...(ss.activePloys || []), p.id],
          }));
          if (!isActive) log(`${s.name} used ${p.name} (−${cost} CP)`);
        }}
        onAddTacOp={(op) => patchSide(active, (s) => ({ ...s, tacOps: [...(s.tacOps || []), op] }))}
        onRemoveTacOp={(id) => patchSide(active, (s) => ({ ...s, tacOps: (s.tacOps || []).filter(o => o.id !== id), scoredTacOps: (s.scoredTacOps || []).filter(x => x !== id) }))}
        sides={game.sides}
        ops={{
          critOp: game.critOp, ended: gameOver, local: !gameId, canPickCrit: isHost,
          onCritOp: (critOp) => { patchGame({ critOp }); log(`Crit Op: ${critOpById(critOp)?.name}`); },
          onPatch: (fields) => patchSide(active, (s) => ({ ...s, ...fields })),
        }}
        sideIdx={active}
        otherSides={game.sides.map((s, i) => ({ sideIdx: i, name: s.name, ops: s.ops })).filter((x) => x.sideIdx !== active)}
        onAddAplEffect={addAplEffect}
        onRemoveAplEffect={removeAplEffect}
        pinnedOpId={pinned[active] || null}
        onPin={(opId) => pinOp(active, opId)}
        onBackToMine={gameId && myPlayerIndex >= 0 && myPlayerIndex !== active ? () => { setShowRules(false); setActive(myPlayerIndex); } : null}
        tp={game.tp}
        phase={game.phase}
        showRules={showRules}
        onToggleRules={() => setShowRules((v) => !v)}
        onNotes={(v) => patchSide(active, (s) => ({ ...s, notes: v }))}
        log={log}
        logEntries={game.log}
        onClearLog={() => { if (gameId) fbSet(fbRef(db, `games/${gameId}/log`), {}); else setGame((g) => ({ ...g, log: [] })); }}
        diceState={perPlayerDice[active] || { open: false, count: 4, type: 6, results: [] }}
        onDiceState={updateDice}
      />}

      {showTurns && (
        <TurnBar
          side={game.sides[turnIdx]}
          mine={ownsIdx(turnIdx)}
          waiting={askingOrder && !isHost}
          canBack={canTurnBack}
          canEnd={canEndTurn}
          onBack={() => { if (!tooSoon()) shiftTurn(turnPos, -1); }}
          onEnd={endTurn}
          onShow={() => { setShowRules(false); setActive(turnIdx); }}
          onEditOrder={isHost ? () => setEditingOrder(true) : null}
        />
      )}

      {isHost && (askingOrder || editingOrder) && (
        <TurnOrderModal key={askingOrder ? `ask-${game.tp}` : "edit"} game={game} asking={askingOrder}
          onSave={saveOrder} onClose={closeOrder} error={orderError} />
      )}

      {expendAsk && (
        <Modal title={`Mark ${expendAsk.op.name} Expended?`} onClose={() => setExpendAsk(null)}>
          <p className="muted-p">It's still pinned and Ready.</p>
          <div className="modal-actions">
            <button className="btn btn-ghost" onClick={() => answerExpend(false)}>No, just end turn</button>
            <button className="btn btn-amber" onClick={() => answerExpend(true)}>Yes, mark Expended</button>
          </div>
        </Modal>
      )}

      <CaptureToast note={game.captureNote} />

      {confirmEnd && (
        <Modal title="End this battle?" onClose={() => setConfirmEnd(false)}>
          <p className="muted-p">This clears the current game state. Your saved teams aren't affected.</p>
          <div className="modal-actions">
            <button className="btn btn-ghost" onClick={() => setConfirmEnd(false)}>Keep playing</button>
            <button className="btn btn-danger" onClick={() => { if (gameId) setGameId(null); setGame(null); }}>End battle</button>
          </div>
        </Modal>
      )}
    </div>
  );
}

function CritOpSelect({ value, onChange, season = 2025 }) {
  return (
    <select className="crit-select" value={value || ""} onChange={(e) => onChange(e.target.value)} aria-label="Crit Op">
      {!value && <option value="">— pick the Crit Op —</option>}
      <option value="random">Random</option>
      {seasons[season].ops.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
    </select>
  );
}

const scoreSplit = (s) => `Crit ${s.crit} · Tac ${s.tac} · Kill ${s.kill}`;

function VpRow({ label, value, onChange, max = OP_CAP }) {
  return (
    <div className="op-vp-row">
      <span className="op-vp-lbl">{label}</span>
      <button className="vp-adj-btn" onClick={() => onChange(Math.max(0, value - 1))} disabled={value <= 0} aria-label={`decrease ${label}`}><Minus size={14} /></button>
      <span className="op-vp-val">{value}<small>/{max}</small></span>
      <button className="vp-adj-btn" onClick={() => onChange(Math.min(max, value + 1))} disabled={value >= max} aria-label={`increase ${label}`}><Plus size={14} /></button>
    </div>
  );
}

// Crit, Tac, Kill and primary op for one side. `owner` is false when this
// screen belongs to somebody else, which hides that side's secrets.
function OpsPanel({ side, sideIdx, sides, critOp, tp, ended, local, owner, canPickCrit, onCritOp, onPatch, onLog, onAddTacOp, onRemoveTacOp }) {
  // One shared device: keep secrets covered until asked for.
  const [peek, setPeek] = useState(false);
  const [changingCrit, setChangingCrit] = useState(false);
  const secrets = owner && (!local || peek);
  const crit = critOpById(critOp);
  const season = side.season || 2025;
  const critOpsData = seasons[season];
  const score = scoreFor(sides, sideIdx, ended);
  const revealed = tacRevealed(side);
  const tacOps = side.tacOps || [];
  const enemies = enemyStartCount(sides, sideIdx);
  const thresholds = killThresholds(enemies, season) || [];
  const grade = killGrade(sides, sideIdx);
  const primary = side.primaryOp || null;
  const canChoose = owner && !ended && (tp <= 1 || !primary);

  const setCrit = (v) => {
    const critVp = Math.max(0, Math.min(OP_CAP, v));
    onPatch({ critVp });
    onLog(`${side.name} · Crit Op VP ${critVp}`);
  };
  const setTac = (v) => {
    const tacVp = Math.max(0, Math.min(OP_CAP, v));
    onPatch(tacVp > 0 ? { tacVp, tacRevealed: true } : { tacVp });
    if (!revealed && tacVp > 0) onLog(`${side.name} revealed their Tac Op: ${tacOps.map((o) => o.name).join(", ") || "not picked"}`);
    onLog(`${side.name} · Tac Op VP ${tacVp}`);
  };
  const reveal = () => {
    onPatch({ tacRevealed: true });
    onLog(`${side.name} revealed their Tac Op: ${tacOps.map((o) => o.name).join(", ")}`);
  };
  const choosePrimary = (key) => {
    onPatch({ primaryOp: key });
    onLog(`${side.name} chose a primary op`);
  };

  const peekButton = local && owner && (
    <button className="peek-btn" onClick={() => setPeek((v) => !v)}>
      {peek ? <><EyeOff size={14} /> Hide secrets</> : <><Eye size={14} /> Show {side.name}'s secrets</>}
    </button>
  );

  return (
    <div className="ops-panel">
      <div className="eyebrow">Approved Ops {season}</div>
      <section className="ops-section">
        <div className="ops-title">Crit Op{crit ? `: ${crit.name}` : ""}</div>
        {crit ? (
          <>
            <div className="crit-text">{renderTacOpDesc(crit.summary)}</div>
            <p className="ops-credit">{critOpsData.credit} <a href={critOpsData.url} target="_blank" rel="noreferrer">Full wording on Wahapedia</a></p>
          </>
        ) : (
          <p className="ops-note">{canPickCrit ? "No Crit Op chosen yet." : "Waiting for the host to choose the Crit Op."}</p>
        )}
        {canPickCrit && (!crit || changingCrit
          ? <CritOpSelect season={season} value="" onChange={(v) => { onCritOp(resolveCritOp(v, season)); setChangingCrit(false); }} />
          : <button className="link-btn" onClick={() => setChangingCrit(true)}>Change Crit Op</button>)}
        <VpRow label="Crit Op VP" value={score.crit} onChange={setCrit} />
        <p className="ops-note">Capture-point VP are added here automatically when the Firefight phase ends.</p>
      </section>

      <section className="ops-section">
        <div className="ops-title">Tac Op</div>
        {secrets ? (
          <GameTacOps side={side} onAddTacOp={onAddTacOp} onRemoveTacOp={onRemoveTacOp} />
        ) : revealed ? (
          <div className="revealed-tacop">
            {tacOps.length === 0 && <p className="ops-note">No Tac Op picked.</p>}
            {tacOps.map((o) => <details key={o.id}><summary>{o.name}</summary><div className="game-tacop-desc">{renderTacOpDesc(o.description)}</div></details>)}
          </div>
        ) : (
          <p className="ops-note"><Lock size={13} /> {owner ? "Covered on this shared screen." : "Hidden until revealed."}</p>
        )}
        {peekButton}
        {revealed ? (
          <div className="ops-revealed">
            <span><Eye size={13} /> Revealed to everyone</span>
            {owner && score.tac === 0 && (side.scoredTacOps || []).length === 0 && <button className="link-btn" onClick={() => onPatch({ tacRevealed: false })}>Hide again</button>}
          </div>
        ) : owner && tacOps.length > 0 && (
          <button className="btn btn-ghost ops-reveal" onClick={reveal}><Eye size={14} /> Reveal Tac Op</button>
        )}
        <VpRow label="Tac Op VP" value={score.tac} onChange={setTac} />
        {season === 2026 && <p className="ops-note">Record points earned on your card. Firemark tracks the 6 VP limit. Check action conditions and per-turn limits before adding VP.</p>}
      </section>

      <section className="ops-section">
        <div className="ops-title">Kill Op <span className="ops-total">{score.kill} VP</span></div>
        <p className="ops-note">{sideKills(side)} kills from the pips · {enemies} enemy operatives at the start · kill grade {grade} of 5</p>
        <div className="grade-row">
          {thresholds.map((needed, i) => (
            <span key={i} className={"grade-cell" + (grade > i ? " on" : "")}><b>{i + 1}</b><small>{needed} kill{needed === 1 ? "" : "s"}</small></span>
          ))}
        </div>
        <p className="ops-note">1 VP per grade. Only a sole leader earns the extra VP at battle end. {enemies > 14 || enemies < 5 || sides.length > 2 ? "House scoring outside the two-player table." : ""}</p>
      </section>

      <section className="ops-section">
        <div className="ops-title">Primary Op</div>
        {ended ? (
          <p className="ops-primary-reveal">{primary ? `${OP_LABEL[primary]}: +${score.bonus} VP bonus` : "No primary op was chosen."}</p>
        ) : secrets ? (
          <>
            <div className="seg primary-seg">
              {OP_KEYS.map((k) => (
                <button key={k} className={"seg-btn" + (primary === k ? " on" : "")} disabled={!canChoose} onClick={() => choosePrimary(k)}>{OP_LABEL[k]}</button>
              ))}
            </div>
            <p className="ops-note">
              {canChoose && tp <= 1 && "Pick secretly during turning point 1. At the end it adds half that op's VP, rounded up."}
              {canChoose && tp > 1 && "This should have been picked in turning point 1. Check with the table before picking now."}
              {!canChoose && "Locked in. It's revealed when the battle ends."}
            </p>
          </>
        ) : (
          <p className="ops-note"><Lock size={13} /> {primary ? "Chosen. Secret until the battle ends." : owner ? "Not chosen yet." : "Secret until the battle ends."}</p>
        )}
        {!ended && peekButton}
      </section>
    </div>
  );
}

function FinalScores({ sides }) {
  const rows = sides.map((s, i) => ({ s, score: scoreFor(sides, i, true) })).sort((a, b) => b.score.total - a.score.total);
  return (
    <div className="final-scores">
      <div className="ops-title">Final scores</div>
      {rows.length === 2 && <p className="ops-note">{rows[0].score.total === rows[1].score.total ? "Draw" : rows[0].s.name + " wins"}</p>}
      {rows.map(({ s, score }) => (
        <div key={s.id} className="final-row" style={{ borderLeftColor: groupColor(s) }}>
          <span className="final-name">{s.name}</span>
          <span className="final-total">{score.total} VP</span>
          <span className="final-split">{scoreSplit(score)}{score.other ? ` · Other ${score.other}` : ""} · Primary {s.primaryOp ? `${OP_LABEL[s.primaryOp]} +${score.bonus}` : "none"}</span>
        </div>
      ))}
    </div>
  );
}

function GameTacOps({ side, onAddTacOp, onRemoveTacOp }) {
  const [picking, setPicking] = useState(false);
  const [openDesc, setOpenDesc] = useState(null);
  const ktId = resolveKtId(side.teamName || '', side.killteamId);
  const selected = side.tacOps || [];
  const archetypes = eligibleArchetypes(ktId, side.ops);
  const universalOps = seasons[side.season || 2025].tac.filter(op => archetypes.includes(op.archetype));
  const selectedIds = new Set(selected.map(o => o.id));
  const availOps = universalOps.filter(op => !selectedIds.has(op.id));
  const canAdd = selected.length < 1;

  const handlePick = (op) => {
    onAddTacOp(op);
    setPicking(false);
  };

  return (
    <div className="game-tacops">
      <div className="game-tacops-head">
        <span className="game-tacops-label">Tac Op <span className="game-tacops-count">{selected.length}/1</span></span>
        {canAdd && (
          <button className={"game-tacops-add-btn" + (picking ? " active" : "")} onClick={() => setPicking(p => !p)}>
            {picking ? <X size={14} /> : <Plus size={14} />}
          </button>
        )}
      </div>

      {selected.length === 0 && !picking && (
        <div className="game-tacops-empty">Tap + to select your tac op for this game</div>
      )}

      {selected.map(op => {
        const isOpen = openDesc === op.id;
        return (
          <div key={op.id} className="game-tacop-row">
            <div className="game-tacop-main">
              <button className="game-tacop-name" onClick={() => setOpenDesc(isOpen ? null : op.id)}>
                {op.name}
                <ChevronRight size={12} className={"tacop-chevron" + (isOpen ? " open" : "")} />
              </button>
              <button className="game-tacop-remove" onClick={() => { onRemoveTacOp(op.id); if (openDesc === op.id) setOpenDesc(null); }}>
                <X size={12} />
              </button>
            </div>
            {isOpen && op.description && (
              <div className="game-tacop-desc">{renderTacOpDesc(op.description)}</div>
            )}
          </div>
        );
      })}

      {picking && (
        <div className="game-tacops-picker">
          {archetypes.map(arch => {
            const archOps = availOps.filter(op => op.archetype === arch);
            return archOps.length === 0 ? null : (
              <React.Fragment key={arch}>
                <div className="game-tacops-pick-head universal">{arch}</div>
                {archOps.map(op => (
                  <button key={op.id} className="game-tacops-pick-item" onClick={() => handlePick(op)}>{op.name}</button>
                ))}
              </React.Fragment>
            );
          })}
          {availOps.length === 0 && (
            <div className="game-tacops-empty">No more available tac ops</div>
          )}
        </div>
      )}
    </div>
  );
}

function hasStrategySurcharge(p) {
  return p.name?.toLowerCase() === "absolute authority" && /additional CP.*strategy ploy/i.test(p.text || "");
}

function ployCost(side, p, vsStrategy = false) {
  const active = (side.activePloys || []).includes(p.id);
  const extra = active ? side.strategySurchargePloyId === p.id : vsStrategy;
  return Number(p.cp) + (hasStrategySurcharge(p) && extra ? 1 : 0);
}

const MAX_KILL_PIPS = 40;

function SidePanel({ side, sides, ops, onCp, onVp, onNormalKills, onSmallKills, onCapturePoints, onOp, onTogglePloy, onAddTacOp, onRemoveTacOp, sideIdx, otherSides, onAddAplEffect, onRemoveAplEffect, tp, phase, showRules, onToggleRules, log, onNotes, logEntries, onClearLog, diceState, onDiceState, pinnedOpId, onPin, onBackToMine, readOnly = false, ownsSide = true }) {
  const [sideNotesOpen, setSideNotesOpen] = useState(false);
  const [logOpen, setLogOpen] = useState(false);
  const [opsOpen, setOpsOpen] = useState(false);
  const [invOpen, setInvOpen] = useState(false);
  const [focusId, setFocusId] = useState(scan ? pinnedOpId : null);
  const [compact, setCompact] = useState(false);
  const [page, setPage] = useState("Squad");
  const focused = side.ops.find(o => o.id === focusId) || side.ops[0];
  const [stratOpen, setStratOpen] = useState(false);
  const [ffOpen, setFfOpen] = useState(false);
  const diceOpen = diceState.open;
  const diceCount = diceState.count;
  const diceType = diceState.type;
  const diceResults = diceState.results;

  const normalKills = side.normalKills || 0;
  const smallKills = side.smallKills || 0;
  const capturePoints = side.capturePoints || [false, false, false];
  const score = scoreFor(sides, sideIdx, ops.ended);
  const pipCount = Math.min(MAX_KILL_PIPS, Math.max(8, enemyStartCount(sides, sideIdx)));

  // Reading a keyword nested inside a play control must never activate the control.
  const guardReadOnly = (event) => {
    // Inventory is portalled outside the panel, but React still bubbles its clicks here.
    if (!event.currentTarget.contains(event.target)) return;
    if (event.target.closest(".rule-tip, .weap-rule-tag--tip, .vantage-kw")) return;
    if (event.target.closest("button:not(.view-ok):not(.back-to-mine), input:not(.view-ok), select:not(.view-ok), textarea")) {
      event.preventDefault();
      event.stopPropagation();
    }
  };
  const shortcuts = (
    <div className="op-quicknav" role="group" aria-label="Operatives">
      {side.ops.map((o) => {
        const dead = opIsDown(o);
        const pinned = scan ? focused === o : pinnedOpId === o.id;
        // Keep explicit numbers even when this is the only copy in the squad.
        const numMatch = o.name.match(/^(.*?)\s+(\d+)$/);
        const base = numMatch ? numMatch[1] : o.name;
        const trailingNum = numMatch ? numMatch[2] : null;
        const shortBase = base.split(" ").slice(-2).join(" ");
        const siblings = side.ops.filter(x => x.name.replace(/\s+\d+$/, "") === base);
        const label = trailingNum || siblings.length > 1
          ? `${shortBase} ${trailingNum || "1"}`
          : shortBase;
        return (
          <button
            key={o.id}
            title={o.name}
            aria-pressed={pinned}
            className={"op-qn-btn" + (scan ? " view-ok" : "") + (dead ? " dead" : opStatus(o) === "expended" ? " expended" : "") + (pinned ? " pinned" : "")}
            onClick={event => {
              onPin(!scan && pinned ? null : o.id);
              if (!scan) return;
              setFocusId(o.id);
              setCompact(false);
              setPage("Squad");
              const button = event.currentTarget;
              const panel = button.closest(".panel");
              requestAnimationFrame(() => {
                if (!panel.isConnected) return;
                const scroller = panel.closest(".app-scroll");
                const offset = panel.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
                if (offset < 0) scroller.scrollBy(0, offset);
                const strip = button.parentElement;
                strip.scrollLeft += button.getBoundingClientRect().left - strip.getBoundingClientRect().left
                  + (button.offsetWidth - strip.clientWidth) / 2;
              });
            }}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
  return (
    <div data-page={scan ? page : undefined} className={"panel" + (readOnly ? " panel-readonly" : "")}
      onClickCapture={readOnly ? guardReadOnly : undefined}>
      {readOnly && (
        <div className="readonly-banner">
          <Eye size={14} /> Viewing {side.name}'s side
          {onBackToMine && <button className="back-to-mine" onClick={onBackToMine}><ArrowLeft size={14} /> Back to my side</button>}
        </div>
      )}
      <div className="side-head">
        <span className="ally-dot lg" style={{ background: GROUP_COLORS[(side.group ?? 0) % GROUP_COLORS.length] }} />
        <div className="side-head-text">
          <div className="side-head-name">{side.name}</div>
          <div className="side-head-team">{side.teamName || side.faction}</div>
        </div>
      </div>

      {/* Command + Kills + Victory */}
      {scan && <div className="scan-navigation">
        {shortcuts}
        <ScanTabs page={page} inventory={() => setInvOpen(true)} choose={setPage} />
      </div>}
      {scan && page === "Rules" && <RulesView />}
      <div className="resources">
        <ScoreToggle total={score.total} pending={capturePoints.filter(Boolean).length} kills={sideKills(side)} />
        <div className="res-block amber">
          <div className="res-lbl"><Zap size={14} /> Command Points</div>
          <Stepper value={side.cp} onChange={onCp} min={0} max={30} />
        </div>
        <button
          className="reroll-btn"
          onClick={() => onCp(Math.max(0, side.cp - 1))}
          disabled={side.cp <= 0}
          title="Spend 1 CP to re-roll"
        >
          <RotateCcw size={14} />
          <span>{scan ? "CMD Re-roll" : <>CMD<br />Re-roll</>}</span>
        </button>

        <div className="res-block kills-combo">
          <div className="kills-section">
            <div className="res-lbl kills-lbl-normal"><Skull size={18} /> Kills <span className="kills-rate">Kill Op</span></div>
            <div className="kills-section-row">
              <div className="kill-pips">
                {Array.from({ length: Math.max(pipCount, normalKills) }).map((_, i) => (
                  <button
                    key={i}
                    className={"kill-pip kill-pip-normal" + (i < normalKills ? " on" : "")}
                    onClick={() => onNormalKills(i < normalKills ? i : i + 1)}
                    aria-label={`normal kill ${i + 1}`}
                  />
                ))}
              </div>
              {normalKills > 0 && <div className="kill-vp kill-vp-normal">{normalKills}</div>}
            </div>
          </div>
          <div className="kills-divider" />
          <div className="kills-section">
            <div className="res-lbl kills-lbl-small"><Skull size={18} /> Small <span className="kills-rate">2=1 kill</span></div>
            <div className="kills-section-row">
              <div className="kill-pips">
                {Array.from({ length: Math.max(pipCount, smallKills) }).map((_, i) => (
                  <button
                    key={i}
                    className={"kill-pip kill-pip-small" + (i < smallKills ? " on" : "")}
                    onClick={() => onSmallKills(i < smallKills ? i : i + 1)}
                    aria-label={`small kill ${i + 1}`}
                  />
                ))}
              </div>
              {smallKills > 0 && <div className="kill-vp kill-vp-small">{Math.floor(smallKills / 2)}</div>}
            </div>
          </div>
        </div>

        <div className="res-block capture-block amber">
          <div className="res-lbl"><Crosshair size={18} /> {side.season === 2026 ? "Crit VP to add at turn end" : "Capture Points"}</div>
          <div className="capture-pips">
            {[1, 2, 3].map((n, i) => (
              <button
                key={n}
                className={"capture-pip" + (capturePoints[i] ? " on" : "")}
                onClick={() => { const next = [...capturePoints]; next[i] = !next[i]; onCapturePoints(next); }}
              >
                <span className="capture-num">{n}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="res-block amber">
          <div className="res-lbl"><Flag size={18} /> Victory Points</div>
          <div className="vp-total">{score.total}</div>
          <div className="score-split">{scoreSplit(score)}{score.bonus ? ` · Primary +${score.bonus}` : ""}</div>
          <div className="vp-adjust-row">
            <span className="other-vp-lbl">Other VP</span>
            <button className="vp-adj-btn" onClick={() => onVp(Math.max(0, side.vp - 1))} disabled={side.vp <= 0} aria-label="decrease Other VP"><Minus size={14} /></button>
            <span className="other-vp-val">{side.vp || 0}</span>
            <button className="vp-adj-btn" onClick={() => onVp((side.vp || 0) + 1)} aria-label="increase Other VP"><Plus size={14} /></button>
          </div>
        </div>

        <button hidden={scan} className={"res-block rules-inline-btn" + (showRules ? " on" : "")} onClick={onToggleRules}>
          <ScrollText size={26} />
          <span>Rules</span>
        </button>
        <button className={"res-block rules-inline-btn view-ok" + (opsOpen ? " on" : "")} onClick={() => setOpsOpen(v => !v)}>
          <Target size={26} />
          <span>Ops</span>
        </button>
        <TeamRulesLink team={{ name: side.teamName, killteamId: side.killteamId }} block />
        <button hidden={scan} className="res-block rules-inline-btn view-ok" aria-expanded={invOpen} onClick={() => setInvOpen(true)}>
          <Package size={26} />
          <span>Inventory</span>
        </button>
        <button className={"res-block rules-inline-btn" + (sideNotesOpen ? " on" : "")} onClick={() => setSideNotesOpen(v => !v)}>
          <Pencil size={26} />
          <span>Notes</span>
        </button>
        <button className={"res-block rules-inline-btn dice-toggle" + (diceOpen ? " on" : "")} onClick={() => onDiceState({ open: !diceOpen })}>
          <Dice6 size={26} />
          <span>Dice</span>
        </button>
        <button className={"res-block rules-inline-btn" + (logOpen ? " on" : "")} onClick={() => setLogOpen(v => !v)}>
          <ClipboardList size={26} />
          <span>Log{logEntries && logEntries.length > 0 ? ` (${logEntries.length})` : ""}</span>
        </button>
      </div>
      {opsOpen && (
        <OpsPanel side={side} sideIdx={sideIdx} sides={sides} tp={tp} owner={ownsSide} {...ops}
          onLog={log} onAddTacOp={onAddTacOp} onRemoveTacOp={onRemoveTacOp} />
      )}

      {invOpen && createPortal(
        <Modal title={`Inventory · ${side.name}`} onClose={() => setInvOpen(false)}>
          <div className="inventory-panel">
            <div className="ops-title">{side.teamName}</div>
            {!side.equipment?.length
              ? <p className="ops-note">No equipment selected for this team at the start of the battle.</p>
              : side.equipment.map((e) => (
                <div key={e.id} className="equip-item"><b>{e.name}</b>{e.text && <span>{highlightMods(e.text)}</span>}</div>
              ))}
          </div>
        </Modal>, document.querySelector(".app")
      )}

      {sideNotesOpen && (
        <textarea
          className="side-notes-input"
          placeholder={`Notes for ${side.name}…`}
          value={side.notes || ""}
          onChange={(e) => onNotes && onNotes(e.target.value)}
        />
      )}

      {diceOpen && (
        <div className="dice-panel">
          <div className="dice-controls">
            <button className="dice-count-btn" onClick={() => onDiceState({ count: Math.max(1, diceCount - 1) })}>−</button>
            <span className="dice-count-val">{diceCount}</span>
            <button className="dice-count-btn" onClick={() => onDiceState({ count: Math.min(12, diceCount + 1) })}>+</button>
            <button className={"dice-type-btn" + (diceType === 3 ? " on" : "")} onClick={() => onDiceState({ type: 3 })}>D3</button>
            <button className={"dice-type-btn" + (diceType === 6 ? " on" : "")} onClick={() => onDiceState({ type: 6 })}>D6</button>
            <button className="dice-roll-btn" onClick={() => {
              const rolls = Array.from({ length: diceCount }, () => Math.ceil(Math.random() * diceType));
              onDiceState({ results: rolls });
            }}>Roll</button>
          </div>
          {diceResults.length > 0 && (
            <div className="dice-output">
              <div className="dice-results">
                {diceResults.map((r, i) => {
                  let cls = "die-face ";
                  if (diceType === 6) cls += r === 6 ? "d6-crit" : r === 1 ? "d6-fail" : "d6-normal";
                  else cls += r === 3 ? "d3-crit" : r === 1 ? "d3-low" : "d3-normal";
                  return <span key={i} className={cls}>{r}</span>;
                })}
              </div>
              <div className="dice-summary">
                {diceType === 6
                  ? `${diceResults.filter(r => r === 6).length} crit${diceResults.filter(r => r === 6).length !== 1 ? "s" : ""} · ${diceResults.filter(r => r === 1).length} fail${diceResults.filter(r => r === 1).length !== 1 ? "s" : ""}`
                  : `Total: ${diceResults.reduce((a, b) => a + b, 0)}`
                }
              </div>
            </div>
          )}
        </div>
      )}

      {logOpen && (
        <div className="log-inline-panel">
          <div className="log-inline-actions">
            <span className="log-inline-title">Battle Log <span className="log-count">{(logEntries || []).length}</span></span>
            {(logEntries || []).length > 0 && <button className="link-btn" onClick={onClearLog}>Clear</button>}
          </div>
          <div className="log-body">
            {(logEntries || []).length === 0
              ? <div className="log-empty">Nothing logged yet.</div>
              : (logEntries || []).map((e) => (
                <div key={e.id} className="log-line">
                  <span className="log-tp">T{e.tp}</span>
                  <span className="log-text">{e.text}</span>
                </div>
              ))
            }
          </div>
        </div>
      )}

      {scan && page === "Ploys" && !side.ploys.length && <p className="ops-note">No ploys for this team.</p>}
      {side.ploys.length > 0 && (() => {
        const stratPloys = side.ploys.filter((p) => p.type === "strategy");
        const ffPloys = side.ploys.filter((p) => p.type === "firefight");
        const isStrategy = phase === "strategy";
        const activePloys = side.activePloys || [];
        const PloyRow = ({ p, tag }) => {
          const isActive = activePloys.includes(p.id);
          if (!isActive && hasStrategySurcharge(p)) return (
            <div className="rules-block">
              <div className="ploy-name">{shl(p.name)}</div>
              <div className="ploy-desc">{highlightMods(p.text)}</div>
              <button className="btn" disabled={readOnly} onClick={() => onTogglePloy(p)}>Counter firefight · {ployCost(side,p)}CP</button>
              <button className="btn" disabled={readOnly} onClick={() => onTogglePloy(p,true)}>Counter strategy · {ployCost(side,p,true)}CP</button>
            </div>
          );
          return (
            <div className={"ploy-row " + p.type + (isActive ? " ploy-active" : "")}>
              <button className="ploy-body" onClick={() => onTogglePloy(p)}>
                <div className="ploy-info">
                  <span className="ploy-name">{shl(p.name)}{tag && <span className="ploy-tag">{tag}</span>}</span>
                  {p.text && <span className="ploy-desc">{highlightMods(p.text)}</span>}
                </div>
                <span className="ploy-cost">{ployCost(side,p)}CP</span>
              </button>
            </div>
          );
        };
        return (
          <div className="ploy-bars">
            {stratPloys.length > 0 && (
              <div className="ploy-bar-section">
                <button className="ploy-bar-toggle strategy view-ok" onClick={() => setStratOpen(v => !v)}>
                  <span>Strategic Ploys</span>
                  <span className="ploy-bar-meta">
                    {activePloys.filter(id => stratPloys.some(p => p.id === id)).length > 0 &&
                      <span className="ploy-bar-active-count">{activePloys.filter(id => stratPloys.some(p => p.id === id)).length} active</span>}
                    <ChevronRight size={14} className={"ploy-bar-chevron" + (stratOpen ? " open" : "")} />
                  </span>
                </button>
                {stratOpen && (
                  <div className="ploy-bar-body">
                    {stratPloys.map((p) => <PloyRow key={p.id} p={p} />)}
                  </div>
                )}
              </div>
            )}
            {ffPloys.length > 0 && (
              <div className="ploy-bar-section">
                <button className="ploy-bar-toggle firefight view-ok" onClick={() => setFfOpen(v => !v)}>
                  <span>Firefight Ploys</span>
                  <span className="ploy-bar-meta">
                    {activePloys.filter(id => ffPloys.some(p => p.id === id)).length > 0 &&
                      <span className="ploy-bar-active-count">{activePloys.filter(id => ffPloys.some(p => p.id === id)).length} active</span>}
                    <ChevronRight size={14} className={"ploy-bar-chevron" + (ffOpen ? " open" : "")} />
                  </span>
                </button>
                {ffOpen && (
                  <div className="ploy-bar-body">
                    {ffPloys.map((p) => <PloyRow key={p.id} p={p} tag={isStrategy ? "Firefight" : null} />)}
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })()}

      <div className="side-columns">
        <div className="side-col-ops">
          {import.meta.env.MODE === "design" && !scan && focused && (
            <OperativePicker ops={side.ops} active={focused} choose={setFocusId}
              pinned={pinnedOpId} onPin={readOnly ? null : onPin} searching={searchQ.length >= 2}
              status={o => opIsDown(o) ? "Down" : opStatus(o) === "expended" ? "Expended" : "Ready"} />
          )}
          {!scan && shortcuts}
          <div className="op-grid">
            {(scan ? side.ops.filter(o => o === focused) : [
              ...side.ops.filter(o => o.id === pinnedOpId),
              ...side.ops.filter(o => o.id !== pinnedOpId),
            ]).map((o) => {
              return (
                <div key={o.id} data-focused={import.meta.env.MODE === "design" && o === focused ? "yes" : undefined}
                  style={!scan && o.id === pinnedOpId ? { outline: "2px solid var(--amber)", borderRadius: 3 } : {}}>
                  <OperativeCard op={o}
                    canUseMatrix={side.killteamId === "NEC-CAN"} readOnly={readOnly}
                    preview={scan ? {
                      open: !compact || searchQ.length >= 2,
                      toggle: () => setCompact(v => !v)
                    } : null}
                    cp={side.cp}
                    onCp={onCp}
                    sideIdx={sideIdx}
                    friendlyOps={side.ops.filter(x => x.id !== o.id)}
                    otherSides={otherSides}
                    onAddAplEffect={onAddAplEffect}
                    onRemoveAplEffect={onRemoveAplEffect}
                    onChange={(patch) => {
                      onOp(o.id, patch);
                      if (patch.status === "expended" && o.id === pinnedOpId) onPin(null);
                    }}
                    onLog={(t) => log(`${side.name} · ${o.name}: ${t}`)} />
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

// ── APL tracking ──────────────────────────────────────────────────────
// Each game operative carries:
//   baseApl    – its normal APL stat (stamped at game start, never changed in play)
//   apSpent    – AP spent this turning point with the −/+ buttons (reset each TP)
//   aplEffects – [{ id, delta: +1|-1, until, source, pending? }]
// Firebase drops empty arrays and zero-length objects, so always read these
// through the helpers below rather than touching the fields directly.
const APL_UNTIL_LABEL = {
  activation: "until its activation ends",
  nextActivation: "until its next activation ends",
  turningPoint: "until the turning point ends",
  battle: "until the battle ends",
};

// "ready" | "expended" | "unalived". Games saved with the old "activated"
// status count as expended.
const opStatus = (op) => {
  const s = op.status || (op.activated ? "activated" : "ready");
  return s === "activated" ? "expended" : s;
};
const wasLegacyActivated = (op) => (op.status || (op.activated ? "activated" : "ready")) === "activated";
const opIsDown = (op) => op.cur <= 0 || opStatus(op) === "unalived";
const opBaseApl = (op) => (Number.isFinite(op.baseApl) ? op.baseApl : (op.apl || 0));
const opApSpent = (op) => (Number.isFinite(op.apSpent) ? Math.max(0, op.apSpent) : 0);
const opAplEffects = (op) => {
  const e = op.aplEffects;
  if (Array.isArray(e)) return e.filter(Boolean);
  if (e && typeof e === "object") return Object.values(e).filter(Boolean);
  return [];
};

// An operative's activation ends when it's marked Expended. An "until its next
// activation ends" effect gained part-way through the current activation is
// `pending`, so this activation doesn't use it up.
const opHasActed = (op) => opStatus(op) === "ready" && (opApSpent(op) > 0 || (op.usedActions || []).length > 0 || (op.usedAbilities || []).length > 0);

const makeAplEffect = (op, delta, until, source, midActivation) => ({
  id: uid(), delta: delta > 0 ? 1 : -1, until, source: source || "",
  ...(until === "nextActivation" && midActivation ? { pending: true } : {}),
});

const endActivationEffects = (effects) =>
  effects
    .filter((e) => e.until !== "activation" && !(e.until === "nextActivation" && !e.pending))
    .map((e) => (e.pending ? (({ pending, ...rest }) => rest)(e) : e));

// Marking an operative Expended. What it expired is remembered, so tapping
// Ready again undoes it.
function expendPatch(op) {
  const before = opAplEffects(op);
  const after = endActivationEffects(before);
  const changed = before.filter((e) => !after.includes(e));
  return { status: "expended", activated: false, aplEffects: after, expiredEffects: changed.length ? changed : null };
}

function unexpendEffects(op) {
  const saved = Object.values(op.expiredEffects || {}).filter(Boolean);
  return [...opAplEffects(op).filter((e) => !saved.some((s) => s.id === e.id)), ...saved];
}

// Strategy phase, Ready step: "Each player readies all friendly operatives."
function readySidesForNewTurningPoint(sides) {
  return sides.map((s) => ({
    ...s, usedPloys: [], activePloys: [], strategySurchargePloyId: null,
    ops: s.ops.map((o) => {
      if (opIsDown(o)) return o;
      let effects = opAplEffects(o);
      // Old games: an "activated" operative never had its activation ended.
      if (wasLegacyActivated(o)) effects = endActivationEffects(effects);
      effects = effects
        .filter((e) => e.until === "nextActivation" || e.until === "battle")
        .map(({ pending, ...e }) => e);
      return { ...o, status: "ready", activated: false, usedActions: [], usedAbilities: [], apSpent: 0, aplEffects: effects, expiredEffects: null };
    }),
  }));
}

// Finds a "+1 / −1 APL" effect in ability text. Covers straight and curly
// apostrophes and "its / this / that / the (enemy|friendly) operative's" and
// "this and that operative's APL stats".
const APL_CHANGE_RX = /\b(add 1 to|subtract 1 from)\s+(its|this and that operative['’]s|(?:this|that|the)(?: enemy| friendly)? operative['’]s)\s+APL stats?\b/i;
function parseAplChange(text) {
  if (!text) return null;
  const m = APL_CHANGE_RX.exec(text);
  if (!m) return null;
  const delta = /^add/i.test(m[1]) ? 1 : -1;
  const who = m[2].toLowerCase().replace(/’/g, "'");
  const target = who.startsWith("this and that") ? "selfAndFriendly"
    : who.startsWith("this ") ? "self"
    : who.includes("enemy") ? "enemy"
    : who.includes("friendly") ? "friendly"
    : "any";
  // Look only at the sentence the effect sits in to work out its duration.
  const before = text.slice(0, m.index);
  const start = Math.max(before.lastIndexOf("."), before.lastIndexOf("\n")) + 1;
  const tail = text.slice(m.index);
  const endRel = tail.search(/[.\n]/);
  const sentence = text.slice(start, m.index + (endRel < 0 ? tail.length : endRel));
  const until = /next activation/i.test(sentence) ? "nextActivation"
    : /\bbattle\b/i.test(sentence) ? "battle"
    : /turning point/i.test(sentence) ? "turningPoint"
    : /\b(that|its|this|the|their) activation/i.test(sentence) ? "activation"
    : "nextActivation";
  return { delta, target, until };
}

// Fills in baseApl for games started before it existed. Looks for the same
// operative in the player's saved teams, then the library datacard, then
// falls back to the current APL. Any APL the old −/+ buttons took away is
// carried over as AP spent this turning point, so it comes back at the next one.
function backfillBaseApl(game, teams) {
  if (!game?.sides) return null;
  let changed = false;
  const sides = game.sides.map((side) => {
    if (!side?.ops) return side;
    const ktId = resolveKtId(side.teamName || "", side.killteamId);
    const lib = libraryTeams.find((l) => l.id === ktId) || libraryTeams.find((l) => l.name === side.teamName);
    const ops = side.ops.map((op) => {
      if (Number.isFinite(op.baseApl)) return op;
      changed = true;
      let base = null;
      for (const t of teams || []) {
        const saved = (t.operatives || []).find((x) => x.id === op.id);
        if (saved && Number.isFinite(saved.apl)) { base = saved.apl; break; }
      }
      if (base == null && lib) {
        const libOp = (lib.operatives || []).find((lo) => lo.name === (op.libraryName || op.name));
        if (libOp && Number.isFinite(libOp.apl)) base = libOp.apl;
      }
      if (base == null) base = op.apl || 0;
      const lowered = Math.max(0, base - (op.apl || 0));
      return { ...op, baseApl: base, apSpent: opApSpent(op) + lowered };
    });
    return { ...side, ops };
  });
  return changed ? { ...game, sides } : null;
}

function OperativeCard({ op, onChange, onLog, cp, onCp, sideIdx, friendlyOps, otherSides, onAddAplEffect, onRemoveAplEffect, preview, canUseMatrix, readOnly }) {
  const [tool, setTool] = useState("");
  const [openAbilities, setOpenAbilities] = useState(new Set());
  const [notesOpen, setNotesOpen] = useState(false);
  const [effectFormOpen, setEffectFormOpen] = useState(false);
  const [newEffectDelta, setNewEffectDelta] = useState(1);
  const [newEffectUntil, setNewEffectUntil] = useState("turningPoint");

  const usedActionsArr = op.usedActions || [];
  const usedAbilitiesArr = op.usedAbilities || [];

  const toggleAbilityUse = (e, i) => {
    e.stopPropagation();
    const isUsed = usedAbilitiesArr.includes(i);
    const next = isUsed ? usedAbilitiesArr.filter(x => x !== i) : [...usedAbilitiesArr, i];
    onChange({ usedAbilities: next });
    if (onCp) onCp(isUsed ? cp + 1 : Math.max(0, cp - 1));
  };

  const toggleAction = (name) => {
    const next = usedActionsArr.includes(name)
      ? usedActionsArr.filter(a => a !== name)
      : [...usedActionsArr, name];
    onChange({ usedActions: next });
  };

  const insideMatrix = canUseMatrix && op.insideMatrix === true;
  const apSpent = opApSpent(op);
  const aplEffects = opAplEffects(op);
  const effectiveApl = calculateApl(opBaseApl(op), aplEffects, insideMatrix);
  const status = opStatus(op);
  const expended = status === "expended";
  const displayApl = expended ? 0 : Math.max(0, effectiveApl - apSpent - usedAbilitiesArr.length - usedActionsArr.length);
  // −/+ next to APL spend or refund AP for this turning point only; the
  // operative's actual APL stat never changes.
  const spendAp = () => { if (displayApl > 0) onChange({ apSpent: apSpent + 1 }); };
  const refundAp = () => { if (!expended && apSpent > 0) onChange({ apSpent: apSpent - 1 }); };

  const wounds = op.wounds || 1;
  const half = Math.ceil(wounds / 2);
  const healthDown = op.cur <= 0;
  const injured = !healthDown && op.cur <= Math.floor(wounds / 2);
  const ratio = op.cur / op.wounds;
  const barColor = healthDown ? "var(--down)" : injured ? "var(--red)" : ratio > 0.66 ? "var(--green)" : "var(--amber)";

  const down = healthDown || status === "unalived";

  const setCur = (n) => {
    const c = Math.max(0, Math.min(op.wounds, n));
    if (c !== op.cur) {
      onChange({ cur: c });
      if (c === 0) onLog("incapacitated");
      else if (c < op.cur) onLog(`took ${op.cur - c} damage (${c} W)`);
      else onLog(`healed to ${c} W`);
    }
  };

  const setStatus = (s) => {
    if (s === status && !(s === "ready" && healthDown)) return;
    const patch = s === "expended" ? expendPatch(op) : { status: s, activated: false, expiredEffects: null };
    if (s === "ready" && expended && op.expiredEffects) patch.aplEffects = unexpendEffects(op);
    if (s !== "unalived" && healthDown) patch.cur = 1;
    onChange(patch);
    onLog(s);
  };

  const cardClass = "op-card" +
    (down ? " down" : injured ? " injured" : "") +
    (expended && !down ? " expended" : "") +
    (status === "unalived" ? " unalived" : "");

  const abilities = (op.abilities && op.abilities.length > 0)
    ? op.abilities.filter(a => a.name !== "Shimmershield" || op.shimmershield)
    : op.notes
      ? op.notes.split(/\n\n+/).map(s => s.trim()).filter(Boolean).map(para => {
          const m = para.match(/^(\[\d+AP\]|\[Free\])\s+([^:]+):([\s\S]*)$/i);
          if (m) return { cost: m[1], name: m[2].trim(), text: m[3].trim() };
          const m2 = para.match(/^([^:]+):([\s\S]*)$/);
          if (m2) return { cost: null, name: m2[1].trim(), text: m2[2].trim() };
          return { cost: null, name: para.trim(), text: "" };
        })
      : [];

  // Auto-expand any ability whose body text contains the active search query
  const effectiveOpen = new Set(openAbilities);
  if (searchQ && searchQ.length >= 2) {
    const sq = searchQ.toLowerCase();
    abilities.forEach((a, i) => {
      if (a.text && a.text.toLowerCase().includes(sq)) effectiveOpen.add(i);
    });
  }

  return (
    <div className={cardClass} data-open={preview?.open} data-tool={preview ? tool : undefined}>
      {preview && <ScanSummary {...preview} op={op} name={shl(op.name)} ap={displayApl}
        status={down ? "Down" : expended ? "Spent" : injured ? "Injured" : "Ready"}
        injured={injured} tool={tool} choose={t => setTool(t === tool && preview.open ? "" : t)} />}
      {canUseMatrix && (!preview || preview.open) && (
        <label className="matrix-toggle">
          <input type="checkbox" checked={insideMatrix} disabled={readOnly}
            onChange={e => onChange({ insideMatrix: e.target.checked })} />
          Inside Matrix
          <span aria-live="polite">APL {effectiveApl}</span>
        </label>
      )}
      <div className="op-id">
        <div className="op-name">{shl(op.name)}{expended && !down && <span className="expended-badge">Expended</span>}</div>
        <div className="op-role">{op.role}</div>
        <div className="status-btns">
          <button className={"status-btn ready" + (status === "ready" && !down ? " on" : "")} onClick={() => setStatus("ready")}>Ready</button>
          <button className={"status-btn expended" + (expended && !down ? " on" : "")} onClick={() => setStatus("expended")}>Expended</button>
          <button className={"status-btn unalived" + (status === "unalived" || healthDown ? " on" : "")} onClick={() => setStatus("unalived")}>Un-alived</button>
          <span className="order-sep" />
          <button className={"status-btn order-conceal" + (op.order === "conceal" ? " on" : "")} onClick={() => onChange({ order: op.order === "conceal" ? null : "conceal" })}><Eye size={12} /> Conceal</button>
          <button className={"status-btn order-engage" + (op.order === "engage" ? " on" : "")} onClick={() => onChange({ order: op.order === "engage" ? null : "engage" })}><Crosshair size={12} /> Engage</button>
        </div>
        <div className="op-stats">
          <span style={{display:"flex",alignItems:"center",gap:2}}>
            <Zap size={24} className="stat-icon" />
            <button className="apl-adj-btn" onClick={spendAp} disabled={displayApl <= 0} aria-label="spend 1 AP" title="Spend 1 AP (this turning point)"><Minus size={11} /></button>
            <span className={"stat-val" + (displayApl < effectiveApl ? " stat-depleted" : "")} title={`APL stat ${effectiveApl} (normal ${opBaseApl(op)}) · ${displayApl} AP left this turning point`}>{displayApl}</span>
            <button className="apl-adj-btn" onClick={refundAp} disabled={expended || apSpent <= 0} aria-label="refund 1 AP" title="Give back 1 AP spent with −"><Plus size={11} /></button>
            <span className="stat-lbl">APL</span>
            {expended && <span className="ap-lost">unused AP lost</span>}
          </span>
          <span><Footprints size={24} className="stat-icon" /><span className="stat-val">{op.move}"{injured ? <em className="pen">−2</em> : ""}</span><span className="stat-lbl">Move</span></span>
          <span><Shield size={24} className="stat-icon" /><span className="stat-val">{op.save}+</span><span className="stat-lbl">Save</span></span>
        </div>
        <div className="apl-effects">
          {aplEffects.map((e) => (
            <span key={e.id} className={"apl-effect-chip " + (e.delta > 0 ? "up" : "down")} title={e.source || "Added by hand"}>
              {e.delta > 0 ? "+1" : "−1"} APL · {APL_UNTIL_LABEL[e.until] || e.until}
              <button className="apl-effect-x" onClick={() => onRemoveAplEffect && onRemoveAplEffect(sideIdx, op.id, e.id)} aria-label="remove APL effect"><X size={11} /></button>
            </span>
          ))}
          <button className={"apl-effect-add" + (effectFormOpen ? " on" : "")} onClick={() => setEffectFormOpen((v) => !v)}>
            {effectFormOpen ? <X size={11} /> : <Plus size={11} />} APL effect
          </button>
        </div>
        {effectFormOpen && (
          <div className="apl-effect-form">
            <div className="seg">
              <button className={"seg-btn" + (newEffectDelta > 0 ? " on" : "")} onClick={() => setNewEffectDelta(1)}>+1</button>
              <button className={"seg-btn" + (newEffectDelta < 0 ? " on" : "")} onClick={() => setNewEffectDelta(-1)}>−1</button>
            </div>
            <select className="apl-target-select" value={newEffectUntil} onChange={(e) => setNewEffectUntil(e.target.value)}>
              {Object.entries(APL_UNTIL_LABEL).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
            </select>
            <button className="btn btn-amber apl-effect-go" onClick={() => {
              onAddAplEffect && onAddAplEffect(sideIdx, op.id, newEffectDelta, newEffectUntil, "");
              setEffectFormOpen(false);
            }}>Add</button>
          </div>
        )}
        <div className="vantage-group">
          <div className="vantage-btns">
            {[1, 2].map(v => (
              <button
                key={v}
                className={"vantage-btn" + ((op.vantage || 0) === v ? " on" : "")}
                onClick={() => onChange({ vantage: (op.vantage || 0) === v ? 0 : v })}
              >
                {(op.vantage || 0) === v ? <CheckSquare size={11} /> : <Square size={11} />}
                <span
                  className="vantage-kw"
                  onClick={e => {
                    e.stopPropagation();
                    if (_setRuleTooltip) _setRuleTooltip({ name: 'Vantage', text: RULE_GLOSSARY['vantage'], rect: e.currentTarget.getBoundingClientRect() });
                  }}
                >Vantage</span>
                {" "}{v}
              </button>
            ))}
          </div>
          {(op.vantage > 0) && (
            <span
              className="weap-rule-tag weap-rule-tag--tip"
              onClick={e => {
                e.stopPropagation();
                if (_setRuleTooltip) _setRuleTooltip({ name: `Accurate ${insideMatrix ? 2 : op.vantage}`, text: RULE_GLOSSARY['accurate'], rect: e.currentTarget.getBoundingClientRect() });
              }}
            >
              Accurate {insideMatrix ? 2 : op.vantage}
            </span>
          )}
        </div>
      </div>

      <div className="op-content">
        <div className="action-btns">
          {["Move", "Dash", "Reposition", "Shoot", "Fight"].map(a => (
            <button key={a} className={"action-btn" + (usedActionsArr.includes(a) ? " used" : "")} onClick={() => toggleAction(a)} disabled={expended || (displayApl === 0 && !usedActionsArr.includes(a))}>{a}</button>
          ))}
        </div>
        <div className="wound-row">
          <button className="w-btn" onClick={() => setCur(op.cur - 1)} aria-label="damage"><Minus size={14} /></button>
          <div className="pips" role="group" aria-label="wounds">
            {Array.from({ length: wounds }).map((_, i) => (
              <button key={i} className={"pip" + (i < op.cur ? " on" : "")}
                style={i < op.cur ? { background: barColor } : undefined}
                onClick={() => setCur(i + 1)} aria-label={`set ${i + 1} wounds`} />
            ))}
          </div>
          <button className="w-btn" onClick={() => setCur(op.cur + 1)} aria-label="heal"><Plus size={14} /></button>
        </div>
        <div className="w-count" style={{ color: barColor }}>
          {op.cur} / {op.wounds} W
          {injured && <span className="half-note"> · below {half} — injured</span>}
        </div>
        {injured && !healthDown && (
          <div className="injured-penalty">−1 Hit · −2" Move</div>
        )}

        {carriedWeapons(op.weapons).length > 0 && (
          <div className="op-weapons">
            {preview && <div className="scan-columns"><span>Weapons</span><span>ATK</span><span>HIT</span><span>DMG</span></div>}
            {carriedWeapons(op.weapons).map((w) => {
              const rules = matrixWeaponRules(w.rules, insideMatrix);
              const rc = w.rc || (w.type === "melee" ? "melee" : "short");
              return (
              <div key={w.id} className="op-weap">
                <div className="weap-top">
                  <div className="weap-rc-badge">
                    {rc === "melee"
                      ? <><Swords size={22} className="weap-type-icon melee" /><span className="weap-rc-lbl melee">Control</span></>
                      : rc === "short"
                        ? <><Crosshair size={22} className="weap-type-icon short" /><span className="weap-rc-lbl short">Ranged</span></>
                        : <><Target size={22} className="weap-type-icon long" /><span className="weap-rc-lbl long">Long</span></>}
                  </div>
                  <span className="ow-name">{shl(w.name)}</span>
                  <div className="weap-stats">
                    <div className="weap-stat-col">
                      <span className="weap-stat-val">{w.atk}{!preview && "d6"}</span>
                      <span className="weap-stat-lbl">ATK</span>
                    </div>
                    <span className="weap-sep">·</span>
                    <div className="weap-stat-col">
                      <span className={"weap-stat-val" + (injured ? " weap-hit-injured" : "")}>{injured ? injuredHit(w.skill) : w.skill}</span>
                      <span className="weap-stat-lbl">HIT</span>
                    </div>
                    <span className="weap-sep">·</span>
                    <div className="weap-stat-col">
                      <span className="weap-stat-val">{w.dmg}</span>
                      <span className="weap-stat-lbl">DMG</span>
                    </div>
                  </div>
                </div>
                {rules && (
                  <div className="weap-rules">
                    {rules.split(',').map((r, ri) => {
                      const tag = r.trim();
                      const gk = findWeapRuleKey(tag);
                      const label = preview ? tag.replace(/^([a-z]+)(?=\d|$)/i, part => {
                        const full = WR_ABBREV[part.toLowerCase()];
                        return full ? full[0].toUpperCase() + full.slice(1) + " " : part;
                      }).trim() : tag;
                      return gk ? (
                        <span key={ri} className="weap-rule-tag weap-rule-tag--tip"
                          onClick={e => { e.stopPropagation(); _setRuleTooltip({ name: label, text: RULE_GLOSSARY[gk], rect: e.currentTarget.getBoundingClientRect() }); }}>
                          {label}
                        </span>
                      ) : (
                        <span key={ri} className="weap-rule-tag">{tag}</span>
                      );
                    })}
                  </div>
                )}
              </div>
              );
            })}
          </div>
        )}
        {abilities.length > 0 && (
          <div className="op-abilities">
            {abilities.map((a, i) => (
              <div key={i} className="op-ability-item">
                <div className="op-ability-row">
                  {a.cost && (
                    <button
                      className={"ability-use-btn" + (usedAbilitiesArr.includes(i) ? " used" : "")}
                      onClick={(e) => toggleAbilityUse(e, i)}
                      disabled={expended || (displayApl === 0 && !usedAbilitiesArr.includes(i))}
                      title={usedAbilitiesArr.includes(i) ? "Restore 1 CP" : "Spend 1 CP"}
                    >
                      {usedAbilitiesArr.includes(i) ? <X size={13} /> : null}
                    </button>
                  )}
                  <button
                    className={"op-ability-btn view-ok" + (effectiveOpen.has(i) ? " open" : "")}
                    aria-expanded={effectiveOpen.has(i)}
                    onClick={() => setOpenAbilities(prev => { const n = new Set(prev); n.has(i) ? n.delete(i) : n.add(i); return n; })}
                  >
                    {a.cost && <span className="ability-cost">{a.cost}</span>}
                    <span className="ability-name-btn">{shl(a.name)}</span>
                    <ChevronRight size={11} className={"ability-chevron" + (effectiveOpen.has(i) ? " open" : "")} />
                  </button>
                </div>
                {effectiveOpen.has(i) && a.text && (
                  <div className="op-ability-body">{highlightMods(a.text)}</div>
                )}
                {effectiveOpen.has(i) && (() => {
                  // The position checkbox handles this continuous effect.
                  if (canUseMatrix && /^obelisk node matrix$/i.test(a.name?.trim())) return null;
                  const change = parseAplChange(a.text);
                  if (!change || !onAddAplEffect) return null;
                  const { delta, target, until } = change;
                  const source = `${op.name}: ${a.name}`;
                  const lbl = `${delta > 0 ? "+1" : "−1"} APL · ${APL_UNTIL_LABEL[until]}`;
                  const apply = (sIdx, opId) => onAddAplEffect(sIdx, opId, delta, until, source);
                  if (target === "self") {
                    return (
                      <div className="apl-target-row">
                        <span className="apl-target-lbl">{lbl}</span>
                        <button className="apl-effect-add" onClick={() => apply(sideIdx, op.id)}>Apply to this operative</button>
                      </div>
                    );
                  }
                  // Target lists: live operatives only, as "sideIdx:opId".
                  const live = (ops) => (ops || []).filter((o) => !opIsDown(o));
                  const mine = { label: "This kill team", options: [
                    ...(target === "selfAndFriendly" ? [] : [{ value: `${sideIdx}:${op.id}`, name: `${op.name} (this operative)` }]),
                    ...live(friendlyOps).map((o) => ({ value: `${sideIdx}:${o.id}`, name: o.name })),
                  ] };
                  const theirs = (otherSides || []).map((s) => ({ label: s.name, options: live(s.ops).map((o) => ({ value: `${s.sideIdx}:${o.id}`, name: o.name })) }));
                  const groups = target === "enemy" ? theirs
                    : target === "friendly" || target === "selfAndFriendly" ? [mine]
                    : delta > 0 ? [mine, ...theirs] : [...theirs, mine];
                  return (
                    <div className="apl-target-row">
                      <span className="apl-target-lbl">{lbl}{target === "selfAndFriendly" ? " (this operative and) →" : " →"}</span>
                      <select className="apl-target-select" value=""
                        onChange={(e) => {
                          const v = e.target.value;
                          if (!v) return;
                          const cut = v.indexOf(":");
                          const sIdx = Number(v.slice(0, cut));
                          if (target === "selfAndFriendly") apply(sideIdx, op.id);
                          apply(sIdx, v.slice(cut + 1));
                        }}>
                        <option value="">— select target —</option>
                        {groups.map((g, gi) => ({ ...g, gi })).filter((g) => g.options.length > 0).map((g) => (
                          <optgroup key={g.gi} label={g.label}>
                            {g.options.map((o) => <option key={o.value} value={o.value}>{o.name}</option>)}
                          </optgroup>
                        ))}
                      </select>
                    </div>
                  );
                })()}
              </div>
            ))}
          </div>
        )}
        <div className="op-user-notes">
          {preview && <div className="scan-controls">
            <button className="view-ok" aria-expanded={tool === "actions"} onClick={e => {
              const card = e.currentTarget.closest(".op-card");
              setTool(tool === "actions" ? "" : "actions");
              requestAnimationFrame(() => card.scrollIntoView({ block: "start" }));
            }}>
              <Zap size={17}/> Actions · {displayApl} AP left
            </button>
          </div>}
          <button className="op-user-notes-btn" onClick={() => setNotesOpen(v => !v)}>
            <Pencil size={11} />{op.userNotes && !notesOpen ? " Notes ✎" : notesOpen ? " Hide notes" : " Notes"}
          </button>
          {notesOpen && (
            <textarea
              className="op-user-notes-input"
              placeholder="Notes about this operative…"
              value={op.userNotes || ""}
              onChange={(e) => onChange({ userNotes: e.target.value })}
            />
          )}
          {!notesOpen && op.userNotes && (
            <div className="op-user-notes-preview">{op.userNotes}</div>
          )}
        </div>
      </div>
    </div>
  );
}

function GameLog({ entries, onClear }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={"log-drawer" + (open ? " open" : "")}>
      <button className="log-handle" onClick={() => setOpen((v) => !v)}>
        <ScrollText size={14} /> Battle log
        <span className="log-count">{entries.length}</span>
        <span className="log-caret">{open ? "▾" : "▴"}</span>
      </button>
      {open && (
        <div className="log-body">
          <div className="log-actions"><button className="link-btn" onClick={onClear}>Clear log</button></div>
          {entries.length === 0 && <div className="log-empty">Nothing logged yet.</div>}
          {entries.map((e) => (
            <div key={e.id} className="log-line">
              <span className="log-tp">T{e.tp}</span>
              <span className="log-text">{e.text}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
function RuleTooltipOverlay({ tooltip, onClose }) {
  if (!tooltip) return null;
  const { name, text, rect } = tooltip;
  const left = Math.max(8, Math.min(rect.left, window.innerWidth - 290));
  const below = rect.bottom + 8;
  const above = rect.top - 8;
  const flipUp = below + 220 > window.innerHeight && above > window.innerHeight - below;
  const style = flipUp
    ? { left, bottom: window.innerHeight - above, top: 'auto' }
    : { left, top: below };
  return (
    <>
      <div className="rule-tip-scrim" onClick={onClose} />
      <div className="rule-tip-popup" style={{ ...style, maxHeight: (flipUp ? above : window.innerHeight - below) - 8 }}>
        <div className="modal-head"><BackButton onBack={onClose} /><div className="rule-tip-name">{name}</div></div>
        <div className="rule-tip-desc">{text}</div>
      </div>
    </>
  );
}

/* ROOT                                                               */
/* ------------------------------------------------------------------ */
function patchOpWeapons(op, libOp) {
  if (!libOp) return op;
  return {
    ...op,
    weapons: op.weapons.map((w) => {
      if (w.rc && w.type) return w;
      const libW = libOp.weapons.find((lw) => lw.name === w.name);
      if (!libW) return w;
      return { ...w, rc: w.rc || libW.rc, type: w.type || libW.type };
    }),
    abilities: (op.abilities && op.abilities.length > 0)
      ? op.abilities
      : (libOp.abilities && libOp.abilities.length > 0 ? libOp.abilities : op.abilities),
  };
}

function fixCopyNames(operatives) {
  const original = operatives.slice(0, -1);
  const copy = operatives.at(-1);
  const names = new Set(original.map(o => o.name));
  const base = copy.name.replace(/\s+\d+$/, "").trim() || "Operative";
  let n = 2;
  while (names.has(`${base} ${n}`)) n++;
  return [...original, { ...copy, name: `${base} ${n}` }];
}

function migrateGameWeaponFields(g) {
  if (!g || !g.sides || g.season) return g;
  return {
    ...g,
    sides: g.sides.map((side) => {
      const lib = libraryTeams.find((l) => l.name === side.teamName);
      const patched = lib ? {
        ...side,
        ops: side.ops.map((op) =>
          patchOpWeapons(op, lib.operatives.find((lo) => lo.name === op.name))
        ),
      } : side;
      return {
        tacOps: [],
        scoredTacOps: [],
        ...patched,
        killteamId: patched.killteamId || KT_ID_MAP[patched.teamName] || null,
      };
    }),
  };
}

class ErrorBoundary extends React.Component {
  constructor(props) { super(props); this.state = { crashed: false }; }
  static getDerivedStateFromError() { return { crashed: true }; }
  componentDidCatch(err) { console.error("KT crash:", err); }
  reset() {
    localStorage.removeItem("kt:gameId");
    localStorage.removeItem("kt:game");
    window.history.replaceState({}, "", window.location.pathname);
    this.setState({ crashed: false });
  }
  render() {
    if (!this.state.crashed) return this.props.children;
    return (
      <div style={{display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",height:"100vh",gap:16,padding:24,background:"#0a0c0e",color:"#dce0e5"}}>
        <img src={withBase("/firemark.png")} style={{width:72,height:72,objectFit:"contain"}} alt="KT" />
        <p style={{textAlign:"center",color:"#7c8794",maxWidth:320}}>Something went wrong loading the game state.</p>
        <button onClick={() => this.reset()} style={{background:"#e9a23b",border:"none",color:"#fff",padding:"10px 24px",fontFamily:"inherit",fontSize:15,cursor:"pointer",borderRadius:2}}>
          Reset &amp; Start Fresh
        </button>
      </div>
    );
  }
}

export default function App() {
  const [view, setView] = useState("teams");
  const [teams, setTeams] = useState([]);
  const [game, setGame] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const [rosterUnavailable, setRosterUnavailable] = useState(false);
  const initialTeams = useRef(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [ruleTooltip, setRuleTooltip] = useState(null);
  const firstSave = useRef(true);
  const searchIdxRef = useRef(0);
  const [gameId, setGameId] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("reset")) {
      localStorage.removeItem("kt:gameId");
      window.history.replaceState({}, "", window.location.pathname);
      return null;
    }
    return params.get("game") || localStorage.getItem("kt:gameId") || null;
  });
  const playerId = useRef(getPlayerId()).current;
  // Online saves are fire-and-forget all over the game screen; if the
  // database refuses one, say so instead of failing silently.
  const [onlineError, setOnlineError] = useState("");
  useEffect(() => {
    const onRejection = (ev) => { if (isOnlineError(ev.reason)) setOnlineError(describeOnlineError(ev.reason)); };
    window.addEventListener("unhandledrejection", onRejection);
    return () => window.removeEventListener("unhandledrejection", onRejection);
  }, []);
  const [storagePersisted, setStoragePersisted] = useState(null);
  searchQ = searchQuery;
  _setRuleTooltip = setRuleTooltip;

  // Ask the browser not to evict this origin's storage under pressure.
  // Never silently clears or resets anything either way — just affects
  // whether the browser is allowed to clear storage on its own.
  useEffect(() => {
    (async () => {
      try {
        if (!navigator.storage?.persist) { setStoragePersisted(false); return; }
        const already = await navigator.storage.persisted?.();
        if (already) { setStoragePersisted(true); return; }
        const granted = await navigator.storage.persist();
        setStoragePersisted(!!granted);
      } catch {
        setStoragePersisted(false);
      }
    })();
  }, []);

  const handleSearchChange = (e) => {
    setSearchQuery(e.target.value);
    searchIdxRef.current = 0;
  };
  const [hitCount, setHitCount] = useState(0);
  useEffect(() => {
    if (!searchQuery || searchQuery.length < 2) { setHitCount(0); return; }
    const t = setTimeout(() => setHitCount(document.querySelectorAll('.search-hl').length), 50);
    return () => clearTimeout(t);
  }, [searchQuery]);
  const jumpToNextHit = () => {
    const hits = Array.from(document.querySelectorAll('.search-hl'));
    if (!hits.length) return;
    const idx = searchIdxRef.current % hits.length;
    hits[idx].scrollIntoView({ behavior: 'smooth', block: 'center' });
    hits.forEach(h => h.classList.remove('search-hl-active'));
    hits[idx].classList.add('search-hl-active');
    searchIdxRef.current = idx + 1;
  };
  const handleSearchKey = (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    jumpToNextHit();
  };

  useEffect(() => {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = "https://fonts.googleapis.com/css2?family=Saira+Condensed:wght@500;600;700&family=JetBrains+Mono:wght@400;600;700&family=Inter:wght@400;500;600&display=swap";
    document.head.appendChild(link);
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      let next;
      try {
        const stored = await idbGet("kt:teams");
        next = stored === undefined ? [] : stored;
        if (!Array.isArray(next)) throw new Error("Unexpected saved team format");
        const version = (await idbGet("kt:schemaVersion")) ?? 0;
        if (cancelled) return;
        if (version < SCHEMA_VERSION) {
          await pushTeamsSnapshot(next);
          const migrated = runSchemaMigrations(next, version);
          if (migrated.length !== next.length) throw new Error("Unexpected roster size");
          const writes = [["kt:schemaVersion", SCHEMA_VERSION]];
          if (migrated.some((team, i) => team !== next[i])) writes.push(["kt:teams", migrated]);
          await idbSetMany(writes);
          next = migrated;
        }
      } catch (error) {
        console.error("Couldn't load saved teams safely", error);
        if (!cancelled) setRosterUnavailable(true);
        return;
      }
      if (cancelled) return;
      initialTeams.current = next;
      setTeams(next);
      const initGameId = new URLSearchParams(window.location.search).get("game") || localStorage.getItem("kt:gameId");
      if (initGameId) {
        setView("play");
      } else {
        const g = await store.load("kt:game", null);
        setGame(g ? migrateGameWeaponFields(g) : g);
        if (g) setView("play");
      }
      setLoaded(true);
    })();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (loaded && teams !== initialTeams.current) store.save("kt:teams", teams);
  }, [teams, loaded]);
  useEffect(() => {
    if (!loaded) return;
    if (firstSave.current) { firstSave.current = false; return; }
    if (gameId) return;
    store.save("kt:game", game);
  }, [game, loaded, gameId]);

  useEffect(() => {
    if (!gameId) {
      localStorage.removeItem("kt:gameId");
      if (window.location.search) window.history.replaceState({}, "", window.location.pathname);
      return;
    }
    setOnlineError("");
    localStorage.setItem("kt:gameId", gameId);
    window.history.replaceState({}, "", `?game=${gameId}`);
    const unsub = fbOnValue(fbRef(db, `games/${gameId}`), (snapshot) => {
      if (!snapshot.exists()) { setGameId(null); setGame(null); return; }
      const raw = snapshot.val();
      if (raw.ended) { setGameId(null); setGame(null); return; }
      setOnlineError("");
      setGame(normalizeGame(raw));
    }, (err) => {
      console.error(err);
      setOnlineError(describeOnlineError(err));
    });
    return () => unsub();
  }, [gameId]);


  if (rosterUnavailable) return <p style={{color:"white", padding:24}}>Couldn’t safely open your teams. Check browser storage and refresh. Don’t clear site data.</p>;
  if (!loaded) return null;

  return (
    <ErrorBoundary>
    <div className="app">
      <style>{CSS}</style>
      <header className="topbar">
        <img src={withBase("/firemark.png")} className="topbar-brand" alt="KT" />
        <div className="topbar-search">
          <Search size={14} className="search-icon" />
          <input
            className="search-input"
            type="text"
            placeholder="Search…"
            value={searchQuery}
            onChange={handleSearchChange}
            onKeyDown={handleSearchKey}
          />
          {searchQuery && searchQuery.length >= 2 && (
            <button className="search-count" onClick={jumpToNextHit} title="Jump to next match">
              {hitCount > 0 ? `${hitCount} found` : "no match"}
            </button>
          )}
          {searchQuery && (
            <button className="search-clear" onClick={() => { setSearchQuery(""); searchIdxRef.current = 0; }}>
              <X size={12} />
            </button>
          )}
        </div>
        {import.meta.env.MODE !== "design" && view === "play" && game?.tp && game.status !== "lobby" ? (
          <span className="scan-turn" aria-live="polite" title="Turning Point">TP <b>{game.tp}</b></span>
        ) : null}
      </header>
      <div className="app-scroll">
        {onlineError && (
          <div className="online-error-banner" role="alert">
            <span>⚠ {onlineError}</span>
            <button className="icon-btn" onClick={() => setOnlineError("")} aria-label="dismiss"><X size={15} /></button>
          </div>
        )}
        {view === "teams" && <TeamsView key={view} teams={teams} setTeams={setTeams} storagePersisted={storagePersisted} />}
        {view === "play" && <PlayView teams={teams} game={game} setGame={setGame} gameId={gameId} setGameId={setGameId} playerId={playerId} />}
      </div>

      <div id="turnbar-slot" />

      <RuleTooltipOverlay tooltip={ruleTooltip} onClose={() => setRuleTooltip(null)} />

      <nav className="tabbar">
        <button className={"tab" + (view === "teams" ? " on" : "")} onClick={() => setView("teams")}>
          <Users size={20} /><span>Teams</span>
        </button>
        <button className={"tab" + (view === "play" ? " on" : "")} onClick={() => setView("play")}>
          <Crosshair size={20} /><span>{game ? "Battle" : "Play"}</span>
          {game && <span className="tab-live" />}
        </button>
      </nav>
    </div>
    </ErrorBoundary>
  );
}

/* ------------------------------------------------------------------ */
/* styles                                                             */
/* ------------------------------------------------------------------ */
const CSS = `
:root{
  --bg:#0a0c0e; --bg2:#0e1115; --panel:#14181d; --panel2:#1a1f26;
  --line:#262c34; --line2:#333b45;
  --text:#dce0e5; --muted:#7c8794; --muted2:#5a636e;
  --amber:#e9a23b; --amber-dim:color-mix(in srgb, var(--amber) 52%, black);
  --red:#d6453f; --green:#5fae6e; --down:#4a525c; --teal:#46a7bd;
  --gold:#d4b84a;
  --display:'Saira Condensed',sans-serif; --body:'Inter',system-ui,sans-serif; --mono:'JetBrains Mono',monospace;
}
*{box-sizing:border-box;margin:0;padding:0}
.app{position:fixed;inset:0;display:flex;flex-direction:column;background:var(--bg);color:var(--text);font-family:var(--body);font-size:18px;-webkit-font-smoothing:antialiased}
.app-scroll{flex:1;overflow-y:auto;overflow-x:hidden;padding-bottom:12px}
.boot-mark{width:54px;height:54px;object-fit:contain;display:block}


/* topbar + search */
.topbar{display:flex;align-items:center;padding:7px 12px;border-bottom:1px solid var(--line);background:var(--bg2);flex-shrink:0;position:relative}
.topbar-brand{width:36px;height:36px;object-fit:contain;display:block;position:absolute;left:50%;transform:translateX(-50%)}
.topbar-search{display:flex;align-items:center;gap:6px;background:var(--panel);border:1px solid var(--line2);border-radius:3px;padding:5px 9px;flex:1;max-width:260px;margin-left:auto}
.search-icon{color:var(--muted2);flex-shrink:0}
.search-input{background:none;border:none;color:var(--text);font-family:var(--body);font-size:14px;flex:1;outline:none;min-width:0}
.search-input::placeholder{color:var(--muted2)}
.search-clear{background:none;border:none;color:var(--muted2);cursor:pointer;display:flex;align-items:center;padding:0;flex-shrink:0}
.search-clear:hover{color:var(--text)}
.search-count{background:none;border:none;font-family:var(--mono);font-size:11px;color:var(--teal);cursor:pointer;padding:0;flex-shrink:0;white-space:nowrap}
.search-count:hover{color:var(--text)}
.search-hl{background:color-mix(in srgb, var(--amber) 35%, transparent);color:var(--text);border-radius:2px;padding:0 1px;font-weight:700;outline:1px solid color-mix(in srgb, var(--amber) 50%, transparent)}
.search-hl-active{background:var(--amber)!important;color:#111!important;outline:2px solid var(--amber)!important}

/* tab bar */
.tabbar{display:flex;border-top:2px solid var(--line);background:var(--bg2)}
.tab{flex:1;position:relative;background:none;border:none;color:var(--muted);padding:9px 0 7px;display:flex;flex-direction:column;align-items:center;gap:3px;font-family:var(--display);font-size:14px;font-weight:600;letter-spacing:1.5px;text-transform:uppercase;cursor:pointer;border-top:3px solid transparent;transition:color .15s,border-color .15s,background .15s}
.tab.on{color:var(--amber);border-top-color:var(--amber);background:color-mix(in srgb, var(--amber) 7%, transparent)}
.tab-live{position:absolute;top:7px;right:calc(50% - 26px);width:7px;height:7px;border-radius:50%;background:var(--red);box-shadow:0 0 8px var(--red)}

/* generic views */
.view{padding:18px 16px 8px}
.view-head{display:flex;justify-content:space-between;align-items:flex-end;margin-bottom:18px;gap:10px}
.teams-backup-actions{display:flex;gap:6px;flex-shrink:0;flex-wrap:wrap;justify-content:flex-end}
.teams-backup-actions .btn{padding:6px 10px;font-size:13px}
.backup-msg{background:var(--panel);border:1px solid var(--line);border-left:3px solid var(--amber);color:var(--text);font-size:14px;padding:8px 12px;border-radius:2px;margin:-10px 0 16px}
.storage-status{font-size:12px;letter-spacing:.3px;margin:-8px 0 14px;color:var(--muted)}
.storage-status.ok{color:var(--green)}
.storage-status.warn{color:var(--amber)}
.snapshot-row{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:9px 0;border-bottom:1px solid var(--line)}
.snapshot-row:last-child{border-bottom:none}
.snapshot-date{font-family:var(--mono);font-size:14px}
.badge-rules-updated{display:inline-flex;align-items:center;gap:4px;margin-top:6px;background:color-mix(in srgb, var(--amber) 12%, transparent);border:1px solid var(--amber);color:var(--amber);font-family:var(--display);font-weight:600;font-size:13px;letter-spacing:.3px;padding:4px 9px;border-radius:2px;cursor:pointer}
.review-block{background:var(--panel);border:1px solid var(--line);border-radius:2px;padding:10px 12px;margin-bottom:10px}
.review-block-head{font-family:var(--display);font-weight:700;font-size:16px;letter-spacing:.3px;margin-bottom:6px;color:var(--amber)}
.review-line{font-size:15px;line-height:1.5;padding:3px 0}
.review-removed{color:var(--muted)}
.review-actions{display:flex;gap:10px;margin-top:10px}
.review-actions .btn{flex:1;justify-content:center}
.review-footnote{font-size:13px;margin-top:10px}
.data-credit{font-size:12px;color:var(--muted2);margin:2px 0 14px}
.data-credit a{color:var(--muted);text-decoration:underline}
.eyebrow{font-family:var(--display);font-size:15px;letter-spacing:3px;text-transform:uppercase;color:var(--amber);font-weight:600}
.view-head h2,.edit-headline h2{font-family:var(--display);font-weight:700;font-size:28px;letter-spacing:.5px;line-height:1.1}
.muted{color:var(--muted)} .muted-p{color:var(--muted);font-size:16px;line-height:1.5;margin-bottom:6px}

.btn{display:inline-flex;align-items:center;gap:6px;border:1px solid var(--line2);background:var(--panel2);color:var(--text);padding:8px 13px;font-family:var(--display);font-weight:600;font-size:15px;letter-spacing:1px;text-transform:uppercase;cursor:pointer;border-radius:2px}
.btn:active{transform:translateY(1px)}
.btn-amber{background:var(--amber);color:#fff;border-color:var(--amber)}
.btn-ghost{background:transparent}
.btn-danger{background:var(--red);border-color:var(--red);color:#fff}
.btn.big{width:100%;justify-content:center;padding:13px;font-size:17px;margin-top:8px}

.empty{display:flex;flex-direction:column;align-items:center;gap:12px;text-align:center;color:var(--muted);padding:48px 20px}
.empty p{max-width:260px;line-height:1.5}

.chip{display:inline-flex;align-items:center;gap:4px;font-family:var(--mono);font-size:14px;color:var(--muted);background:var(--panel);border:1px solid var(--line);padding:2px 7px;border-radius:2px}

/* team list */
.team-list{display:flex;flex-direction:column;gap:9px}
.team-row{display:flex;align-items:center;justify-content:space-between;gap:10px;background:var(--panel);border:1px solid var(--line);border-left:3px solid var(--amber);padding:4px 14px 4px 4px;border-radius:2px}
.team-row-main{flex:1;text-align:left;background:none;border:none;color:var(--text);cursor:pointer;padding:9px 10px;border-radius:2px}
.team-row-main:active{background:var(--panel2)}
.team-row-name{font-family:var(--display);font-weight:600;font-size:20px;letter-spacing:.4px}
.team-row-sub{color:var(--muted);font-size:15px;margin-top:1px}
.team-row-meta{display:flex;align-items:center;gap:6px;flex-shrink:0}

/* editor */
.back{display:inline-flex;align-items:center;gap:5px;background:none;border:none;color:var(--muted);font-family:var(--display);font-weight:600;letter-spacing:1px;text-transform:uppercase;font-size:14px;cursor:pointer;margin-bottom:14px}
.edit-headline{margin-bottom:16px}
.ghost-input{width:100%;background:none;border:none;border-bottom:1px solid var(--line);color:var(--text);padding:5px 0;outline:none;font-family:var(--body)}
.ghost-input:focus{border-color:var(--amber)}
.headline-input{font-family:var(--display);font-weight:700;font-size:27px;letter-spacing:.5px}
.sub-input{color:var(--muted);font-size:16px;margin-top:4px}
.cp-row{display:flex;align-items:center;justify-content:space-between;margin-top:14px}
.edit-headline-actions{display:flex;gap:8px;margin-top:14px;flex-wrap:wrap}

.seg{display:flex;gap:0;border:1px solid var(--line);border-radius:2px;overflow:hidden;margin-bottom:16px}
.seg-btn{flex:1;background:var(--panel);border:none;color:var(--muted);padding:9px;font-family:var(--display);font-weight:600;font-size:14px;letter-spacing:1.5px;text-transform:uppercase;cursor:pointer;border-right:1px solid var(--line)}
.seg-btn:last-child{border-right:none}
.seg-btn.on{background:var(--amber);color:#fff}

.stack{display:flex;flex-direction:column;gap:9px}
.op-edit-row{display:flex;align-items:stretch;gap:8px}
.op-edit-main{flex:1;text-align:left;background:var(--panel);border:1px solid var(--line);padding:11px 13px;cursor:pointer;border-radius:2px;color:var(--text)}
.op-edit-name{font-family:var(--display);font-weight:600;font-size:18px;letter-spacing:.3px}
.role-tag{font-family:var(--mono);font-size:12px;color:var(--amber);border:1px solid var(--amber-dim);padding:0 5px;margin-left:6px;text-transform:uppercase;letter-spacing:1px;vertical-align:middle}
.statline{display:flex;gap:12px;margin-top:5px;font-family:var(--mono);font-size:14px;color:var(--muted)}
.statline b{color:var(--muted2);font-weight:400;font-size:12px;letter-spacing:.5px}

.add-row{display:flex;align-items:center;justify-content:center;gap:6px;background:none;border:1px dashed var(--line2);color:var(--muted);padding:11px;cursor:pointer;font-family:var(--display);font-weight:600;letter-spacing:1px;text-transform:uppercase;font-size:14px;border-radius:2px}
.add-row.sm{padding:8px;font-size:13px}
.add-row:active{background:var(--panel)}
.weap-row-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.weap-row-actions .add-row{flex:1}
.btn.sm{padding:6px 10px;font-size:13px}

.card-soft{background:var(--panel);border:1px solid var(--line);padding:10px;border-radius:2px;display:flex;flex-direction:column;gap:8px}
.equip-card{opacity:.55;transition:opacity .15s,border-color .15s}
.equip-card.equip-selected{opacity:1;border-color:var(--amber-dim)}
.equip-check{width:28px;height:28px;min-width:28px;background:var(--bg);border:1px solid var(--line2);border-radius:2px;cursor:pointer;display:flex;align-items:center;justify-content:center;padding:0;color:var(--text);flex-shrink:0}
.equip-check.on{background:var(--amber);border-color:var(--amber);color:#fff}

/* inputs */
.inp{width:100%;background:var(--bg2);border:1px solid var(--line);color:var(--text);padding:8px 10px;font-family:var(--body);font-size:16px;outline:none;border-radius:2px}
.inp:focus{border-color:var(--amber)}
.inp.tiny{width:46px;text-align:center;padding:8px 4px} .inp.small{width:64px;padding:8px 6px} .inp.grow{flex:1}
.code-textarea{min-height:130px;margin-top:10px;background:var(--panel);font-family:var(--mono);font-size:12px;padding:10px;resize:vertical}
.code-short{margin-top:10px;background:var(--panel);color:var(--amber);font-family:var(--mono);font-size:32px;font-weight:700;letter-spacing:6px;text-align:center;padding:16px 10px;resize:none}
textarea.inp{resize:vertical;font-size:15px}
.desc-display{font-size:14px;color:var(--muted);line-height:1.5;padding:6px 8px;background:var(--bg);border:1px solid var(--line);border-radius:2px}
.mod-hl{color:var(--gold);font-weight:700}
.caps-hl{color:var(--amber);font-weight:700;font-style:normal}
select.inp{appearance:none}
.field{display:flex;flex-direction:column;gap:5px;margin-bottom:10px}
.field-lbl{font-family:var(--display);font-size:13px;letter-spacing:1.5px;text-transform:uppercase;color:var(--muted)}
.grid2{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.grid4{display:grid;grid-template-columns:1fr 1fr 1fr 1fr;gap:8px}
.sub-head{display:flex;align-items:center;gap:6px;font-family:var(--display);font-weight:600;letter-spacing:1.5px;text-transform:uppercase;font-size:14px;color:var(--amber);margin:14px 0 8px}
.weap-row{display:flex;align-items:center;gap:6px}
.weap-row.unticked .inp{opacity:.45}
.weap-hint{margin:0 0 6px}
.weap-tick{width:26px;flex-shrink:0;display:flex;align-items:center;justify-content:center;background:none;border:0;padding:3px 0;color:var(--muted);cursor:pointer}
.weap-tick.on{color:var(--amber)}
.weap-tick.linked{cursor:default;font-family:var(--mono);color:var(--muted2)}
.weap-del{width:30px;flex-shrink:0}
@media (max-width:560px){
  .weap-row{flex-wrap:wrap;justify-content:flex-start}
  .weap-row .inp.grow{flex:1 1 calc(100% - 32px);min-width:0}
  .weap-row .weap-tick+.inp.grow+.inp{margin-left:32px}
  .weap-row .weap-del{margin-left:auto}
}
.weap-card-group{display:flex;align-items:flex-start;gap:6px;border:1px dashed var(--line2);border-radius:2px;padding:6px 8px 6px 0}
.weap-card-lines{display:flex;flex-direction:column;gap:2px;min-width:0}
.weap-card-line{display:flex;flex-wrap:wrap;gap:4px 10px;align-items:baseline;opacity:.65}
.weap-card-name{font-family:var(--display);font-weight:600;font-size:17px}
.weap-card-stats{font-family:var(--mono);font-size:13px;color:var(--muted)}
.weap-card-tag{font-family:var(--mono);font-size:11px;text-transform:uppercase;letter-spacing:.5px;color:var(--teal)}

/* stepper */
.stepper{display:inline-flex;align-items:center;gap:0;border:1px solid var(--line2);border-radius:2px;overflow:hidden}
.step-btn{background:var(--panel2);border:none;color:var(--text);width:34px;height:34px;display:flex;align-items:center;justify-content:center;cursor:pointer}
.step-btn:active{background:var(--amber);color:#fff}
.step-val{min-width:46px;display:flex;flex-direction:column;align-items:center;justify-content:center;background:var(--bg2);padding:2px 4px}
.step-num{font-family:var(--mono);font-weight:700;font-size:21px;line-height:1}
.step-lbl{font-size:13px;letter-spacing:1px;color:var(--muted2);text-transform:uppercase}
.cp-mini .step-val{min-width:38px}

/* modal */
.modal-scrim{position:fixed;inset:0;background:rgba(0,0,0,.72);display:flex;align-items:flex-end;justify-content:center;z-index:50;padding:0}
.modal{background:var(--bg2);border:1px solid var(--line2);border-bottom:none;width:100%;max-width:560px;max-height:90vh;overflow-y:auto;border-radius:8px 8px 0 0}
.modal,.rule-tip-popup{overscroll-behavior:contain}
.modal-head{display:flex;align-items:center;gap:12px;padding:10px 14px;border-bottom:1px solid var(--line);position:sticky;top:0;z-index:2;background:var(--bg2)}
.modal-head h3{font-family:var(--display);font-weight:700;font-size:21px;letter-spacing:.5px;overflow-wrap:anywhere}
.modal-back{display:inline-flex;align-items:center;gap:5px;flex-shrink:0;min-height:44px;padding:0 12px;border-radius:10px;border:1px solid var(--line2);background:var(--bg);color:var(--text);font:600 16px var(--body);cursor:pointer}
.modal-back:active{color:var(--amber);border-color:currentColor}
.modal-body{padding:16px}
.modal-actions{display:flex;gap:8px;justify-content:flex-end;margin-top:16px}
.modal-wide{max-width:900px}
.modal-wide .modal-body{display:flex;flex-direction:column;gap:8px;height:82vh;padding:12px}
.pdf-download-link{display:inline-flex;align-items:center;gap:6px;align-self:flex-end;color:var(--amber);font-size:13px;text-decoration:none;flex-shrink:0}
.pdf-frame{flex:1;width:100%;border:1px solid var(--line);border-radius:2px;background:#fff}
.icon-btn{background:var(--panel2);border:1px solid var(--line);color:var(--muted);width:36px;height:36px;display:flex;align-items:center;justify-content:center;cursor:pointer;border-radius:2px;flex-shrink:0}
.icon-btn.danger:active{background:var(--red);color:#fff;border-color:var(--red)}
.icon-btn.ghost{background:none;color:var(--muted)}

/* setup */
.setup{max-width:440px;margin:0 auto}
.player-row{background:var(--panel);border:1px solid var(--line);border-left:3px solid var(--amber);padding:11px 12px;border-radius:2px;margin-bottom:10px;display:flex;flex-direction:column;gap:9px}
.player-row-top{display:flex;align-items:center;gap:8px}
.player-name{flex:1;font-family:var(--display);font-weight:600;font-size:21px;letter-spacing:.3px}
.ally-pick{display:flex;align-items:center;gap:6px}
.ally-pick-lbl{font-family:var(--display);font-size:14px;letter-spacing:1.5px;text-transform:uppercase;color:var(--muted);margin-right:2px}
.ally-swatch{width:24px;height:24px;border:1px solid var(--line2);border-radius:50%;cursor:pointer;opacity:.45;display:flex;align-items:center;justify-content:center;color:#fff}
.ally-swatch.on{opacity:1;border-color:#fff}
.setup-hint{font-size:16px;color:var(--muted);text-align:center;margin:4px 0 12px;line-height:1.4}
.btn:disabled{opacity:.4;cursor:not-allowed}
.ally-dot{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:6px;vertical-align:middle;flex-shrink:0}
.ally-dot.lg{width:5px;height:auto;align-self:stretch;border-radius:3px;margin-right:0;display:block}

/* board */
.board{display:flex;flex-direction:column;min-height:100%}
.banner{position:relative;background:linear-gradient(180deg,var(--panel2),var(--bg2));border-bottom:2px solid var(--amber);overflow:hidden}
.banner-stripes{position:absolute;inset:0;opacity:.06;background:repeating-linear-gradient(135deg,var(--amber) 0 14px,transparent 14px 28px)}
.banner-row{position:relative;display:flex;align-items:center;gap:14px;padding:18px 16px}
.banner-center{flex:1;display:flex;flex-direction:column;align-items:center;gap:8px}

/* turning point block with back button */
.tp-heading{display:flex;align-items:baseline;justify-content:center;gap:12px}
.tp-label{font-family:var(--display);font-size:21px;letter-spacing:4px;text-transform:uppercase;color:var(--muted);line-height:1;text-align:center}
.phase-row{display:flex;align-items:stretch;gap:10px;width:100%}
.phase-side-btn{background:var(--panel);border:1px solid var(--amber-dim);color:var(--amber);display:flex;align-items:center;justify-content:center;cursor:pointer;border-radius:3px;padding:12px 20px;flex-shrink:0}
.phase-side-btn:hover:not(:disabled){background:color-mix(in srgb, var(--amber) 12%, transparent);color:var(--amber)}
.phase-side-btn:disabled{opacity:.25;cursor:not-allowed}
.tp-num{font-family:var(--display);font-weight:700;font-size:72px;color:var(--amber);line-height:1;text-align:center}

.phase-pill{flex:1;display:flex;align-items:center;justify-content:center;gap:14px;background:var(--bg);border:1px solid var(--line2);padding:12px 28px;cursor:pointer;border-radius:3px;color:var(--text)}
.phase-pill:disabled{cursor:default}
.phase-dot{width:28px;height:28px;border-radius:50%;flex-shrink:0}
.phase-dot.initiative{background:var(--amber);box-shadow:0 0 14px var(--amber)}
.phase-dot.strategy{background:var(--teal);box-shadow:0 0 14px var(--teal)}
.phase-dot.firefight{background:var(--red);box-shadow:0 0 14px var(--red)}
.phase-dot.completed{background:var(--gold);box-shadow:0 0 14px var(--gold)}
.phase-initiative-tip{display:flex;align-items:center;gap:4px;font-size:20px;color:var(--amber);text-transform:uppercase;letter-spacing:1px}
.phase-name{font-family:var(--display);font-weight:700;font-size:90px;letter-spacing:2px;text-transform:uppercase;line-height:1}
.phase-next{display:flex;align-items:center;gap:4px;font-size:20px;color:var(--muted2);text-transform:uppercase;letter-spacing:1px}
.phase-end{color:var(--amber)}

.side-switch{display:flex;gap:0;border-bottom:1px solid var(--line);overflow-x:auto}
.side-tab{flex:1;min-width:130px;background:var(--bg2);border:none;border-bottom:3px solid transparent;padding:9px 10px;cursor:pointer;display:flex;flex-direction:column;gap:2px;align-items:center;flex-shrink:0;color:var(--amber);transition:background .15s}
.side-tab.on{color:var(--amber)}
.side-tab-name{display:flex;align-items:center;justify-content:center;font-family:var(--display);font-weight:700;font-size:26px;letter-spacing:.3px;color:var(--amber);text-align:center}
.side-tab-stats{display:flex;align-items:center;gap:4px;font-family:var(--mono);font-size:16px;color:var(--amber)}

.side-head{display:flex;align-items:stretch;justify-content:center;gap:9px;margin-bottom:12px;padding-bottom:11px;border-bottom:1px solid var(--line)}
.side-head-text{display:flex;flex-direction:column;justify-content:center}
.side-head-name{font-family:var(--display);font-weight:700;font-size:23px;letter-spacing:.4px;line-height:1;text-align:center}
.side-head-team{font-size:16px;color:var(--muted);text-transform:uppercase;letter-spacing:1px;margin-top:3px;text-align:center}

.panel{padding:14px}
.resources{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:8px;align-items:stretch;justify-content:center}
.res-block{flex:0 0 auto;background:var(--panel);border:1px solid var(--line);padding:10px;border-radius:2px;display:flex;flex-direction:column;gap:6px;align-items:flex-start}
.res-block.amber{border-color:var(--amber-dim);align-items:center}
.res-lbl{display:flex;align-items:center;gap:6px;font-family:var(--display);font-size:20px;letter-spacing:1.5px;text-transform:uppercase;color:var(--muted)}
.res-block.amber .res-lbl{color:var(--amber)}
.reroll-btn{flex:0 0 auto;background:var(--panel);border:1px solid var(--amber-dim);padding:8px 10px;border-radius:2px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:5px;cursor:pointer;color:var(--amber);font-family:var(--display);font-size:16px;font-weight:700;letter-spacing:1px;text-transform:uppercase;text-align:center;line-height:1.2;transition:background .15s}
.reroll-btn:hover:not(:disabled){background:rgba(212,184,74,.12)}
.reroll-btn:disabled{opacity:.35;cursor:not-allowed}

/* kill trackers */
.kills-combo{border-color:var(--line2);flex:0 0 auto;gap:6px;padding:10px 14px}
.kills-section{display:flex;flex-direction:column;gap:4px}
.kills-section-row{display:flex;align-items:center;gap:5px}
.kills-divider{height:1px;background:var(--line);margin:1px 0}
.kills-lbl-normal{color:var(--green)}
.kills-lbl-small{color:var(--red)}
.kills-rate{font-family:var(--mono);font-size:16px;color:var(--muted2);margin-left:3px;letter-spacing:0;text-transform:none;font-weight:400}
.kill-pips{display:flex;gap:5px;flex-wrap:wrap}
.kill-pip{width:26px;height:26px;background:var(--bg);border:1px solid var(--line2);cursor:pointer;border-radius:2px;padding:0}
.kill-pip-normal.on{background:var(--green);border-color:var(--green)}
.kill-pip-small.on{background:var(--red);border-color:var(--red)}
.kill-vp{font-family:var(--mono);font-size:15px;font-weight:700}

/* capture points */
.capture-block{border-color:var(--line2);flex:0 0 auto;padding:8px 9px;gap:6px}
.capture-pips{display:flex;gap:7px}
.capture-pip{width:48px;height:48px;background:var(--bg);border:1px solid var(--line2);border-radius:2px;cursor:pointer;display:flex;align-items:center;justify-content:center;padding:0}
.capture-pip.on{background:var(--teal);border-color:var(--teal)}
.capture-num{font-family:var(--mono);font-size:22px;font-weight:700;color:var(--line2)}
.capture-pip.on .capture-num{color:#fff}
.capture-vp{font-family:var(--mono);font-size:20px;font-weight:700;color:var(--teal)}
.kill-vp-normal{color:var(--green)}
.kill-vp-small{color:var(--red)}

/* collapsible ploy bars */
.ploy-bars{display:flex;flex-direction:column;border-bottom:1px solid var(--line)}
.ploy-bar-section{border-top:1px solid var(--line)}
.ploy-bar-toggle{width:100%;display:flex;align-items:center;justify-content:space-between;background:none;border:none;padding:10px 14px;cursor:pointer;font-family:var(--display);font-weight:700;font-size:14px;letter-spacing:2px;text-transform:uppercase;color:var(--muted);text-align:left;transition:background .12s}
.ploy-bar-toggle:hover{background:rgba(255,255,255,.03)}
.ploy-bar-toggle.strategy{color:var(--teal)}
.ploy-bar-toggle.firefight{color:var(--red)}
.ploy-bar-meta{display:flex;align-items:center;gap:8px}
.ploy-bar-active-count{font-size:11px;background:var(--amber);color:#000;padding:1px 6px;border-radius:10px;font-family:var(--mono);font-weight:700;letter-spacing:.5px}
.ploy-bar-chevron{transition:transform .18s;flex-shrink:0}
.ploy-bar-chevron.open{transform:rotate(90deg)}
.ploy-bar-body{padding:4px 10px 8px;display:flex;flex-direction:column;gap:3px}

/* ploys */
.ploy-list{display:flex;flex-direction:column;gap:3px;margin-bottom:12px}
.ploy-section-head{font-family:var(--display);font-size:13px;letter-spacing:2px;text-transform:uppercase;font-weight:700;padding:7px 0 4px;border-bottom:1px solid var(--line);margin-bottom:2px}
.ploy-section-head:first-child{padding-top:0}
.ploy-section-head.strategy{color:var(--teal)}
.ploy-section-head.firefight{color:var(--red)}
.ploy-row{display:flex;align-items:flex-start;gap:7px}
.ploy-tag{display:inline-block;margin-left:8px;font-family:var(--mono);font-size:10px;text-transform:uppercase;letter-spacing:.5px;color:var(--muted);border:1px solid var(--line2);border-radius:2px;padding:1px 5px;vertical-align:middle}
.ploy-row.ploy-active .ploy-body{background:rgba(212,184,74,.06);border-color:var(--amber-dim)}
.ploy-row.strategy.ploy-active .ploy-body{background:rgba(70,167,189,.25);border-color:rgba(70,167,189,.8)}
.ploy-row.firefight.ploy-active .ploy-body{background:rgba(214,69,63,.07);border-color:rgba(214,69,63,.4)}
.ploy-check{flex-shrink:0;margin-top:9px;width:15px;height:15px;accent-color:var(--amber);cursor:pointer}
.ploy-check:disabled{opacity:.35;cursor:not-allowed}
.ploy-body{flex:1;display:flex;align-items:flex-start;gap:7px;background:var(--panel);border:1px solid var(--line2);border-left-width:3px;padding:7px 9px 7px 10px;cursor:pointer;border-radius:2px;color:var(--text);text-align:left;transition:background .15s,border-color .15s}
.ploy-row.strategy .ploy-body{border-left-color:var(--teal)}
.ploy-row.firefight .ploy-body{border-left-color:var(--red)}
.ploy-body:hover{background:var(--panel2)}
.ploy-info{display:flex;flex-direction:column;gap:3px;flex:1;min-width:0}
.ploy-name{font-family:var(--display);font-weight:600;font-size:19px;letter-spacing:.3px;color:var(--gold)}
.ploy-desc{font-size:17px;color:var(--text);line-height:1.35}
.ploy-cost{font-family:var(--mono);font-weight:700;font-size:14px;background:rgba(212,184,74,.1);border:1px solid var(--amber-dim);color:var(--gold);padding:1px 5px;border-radius:2px;flex-shrink:0;margin-top:2px;white-space:nowrap}

.inventory-panel{background:var(--panel);border:1px solid var(--line);border-radius:2px;padding:10px 12px;margin-bottom:10px;display:flex;flex-direction:column;gap:7px}
.equip-item{background:var(--bg2);border:1px solid var(--line);padding:8px 10px;border-radius:2px;font-size:15px;display:flex;flex-direction:column;gap:2px}
.equip-item b{font-family:var(--display);letter-spacing:.3px;color:var(--amber)}
.equip-item span{color:var(--muted)}

/* side-by-side columns in battle panel */
.side-columns{display:flex;gap:10px;align-items:flex-start;margin-top:4px}
.side-col-ops{flex:1;min-width:0;max-width:760px;margin:0 auto}
@media(max-width:640px){.side-columns{flex-direction:column}.side-col-ops{width:100%;max-width:100%}}

/* operative quick-nav */
.op-quicknav{display:flex;flex-wrap:wrap;gap:5px;margin-bottom:8px;position:sticky;top:0;z-index:10;background:var(--bg);padding:6px 0 8px}
.op-qn-btn{background:var(--panel);border:1px solid var(--line2);color:var(--muted);font-family:var(--display);font-weight:600;font-size:15px;letter-spacing:.5px;text-transform:uppercase;padding:7px 12px;border-radius:2px;cursor:pointer;white-space:nowrap;transition:background .12s,color .12s}
.op-qn-btn:hover{background:var(--panel2);color:var(--amber)}
.op-qn-btn.expended{opacity:.45;color:var(--muted2);background:var(--bg)}
.op-qn-btn.dead{opacity:.35;text-decoration:line-through}
.op-qn-btn.pinned{background:var(--amber);border-color:var(--amber);color:#111}

/* operative card */
.op-grid{display:flex;flex-direction:column;gap:10px}
.matrix-toggle{display:flex;align-items:center;gap:10px;min-height:50px;border-bottom:1px solid var(--line);font-size:16px;font-weight:600;cursor:pointer}
.matrix-toggle input{margin:0;width:26px;height:26px;accent-color:var(--amber)}
.matrix-toggle span{margin-left:auto;font-variant-numeric:tabular-nums}
.matrix-toggle:has(:checked){color:var(--amber)}
.matrix-toggle:has(:disabled){cursor:default}
.op-card{background:var(--panel);border:1px solid var(--line);border-left:3px solid var(--green);padding:11px 12px;border-radius:2px;transition:border-color .15s}
.op-card.injured{border-left-color:var(--red)}
.op-card.down{border-left-color:var(--down);opacity:.62}
.op-card.unalived{opacity:.35}
.op-card.activated{background:rgba(212,184,74,.07);border-color:var(--amber-dim)}
.op-card.down .op-content{pointer-events:none}
.op-card.down .wound-row,.op-card.down .w-btn,.op-card.down .pip,.op-card.down .w-count{pointer-events:auto}
.op-id{width:100%}
.op-name{font-family:var(--display);font-weight:600;font-size:23px;letter-spacing:.3px;line-height:1.1}
.op-role{font-size:16px;color:var(--muted);text-transform:uppercase;letter-spacing:1px;margin-top:2px}
.status-btns{display:flex;flex-direction:row;gap:6px;margin-top:8px;flex-wrap:wrap;align-items:center}
.status-btn{border:1px solid var(--line2);background:var(--bg);color:var(--muted);font-family:var(--display);font-weight:600;font-size:13px;letter-spacing:1px;text-transform:uppercase;padding:4px 8px;border-radius:2px;cursor:pointer;white-space:nowrap;display:inline-flex;align-items:center;gap:4px}
.status-btn.ready.on{background:var(--green);border-color:var(--green);color:#fff}
.status-btn.expended.on{background:var(--amber-dim);border-color:var(--amber);color:#fff}
.status-btn.unalived.on{background:var(--down);border-color:var(--down);color:#fff}
.order-sep{width:1px;height:22px;background:var(--line2);flex-shrink:0;margin:0 2px}
.status-btn.order-conceal.on{background:rgba(86,180,211,.25);border-color:var(--teal);color:var(--teal)}
.status-btn.order-engage.on{background:color-mix(in srgb, var(--amber) 20%, transparent);border-color:var(--amber);color:var(--amber)}
.op-stats{display:flex;gap:14px;margin-top:6px;font-family:var(--mono)}
.op-stats span{display:flex;align-items:flex-end;gap:4px}
.apl-adj-btn{background:none;border:1px solid var(--line2);border-radius:2px;color:var(--muted2);cursor:pointer;padding:1px 3px;display:flex;align-items:center;line-height:1}
.apl-adj-btn:hover{border-color:var(--amber);color:var(--amber)}
.apl-adj-btn:disabled{opacity:.35;cursor:default;border-color:var(--line2);color:var(--muted2)}
.apl-effects{display:flex;flex-wrap:wrap;gap:4px;margin:4px 0 2px}
.apl-effect-chip{display:inline-flex;align-items:center;gap:4px;font-family:var(--mono);font-size:12px;font-weight:700;padding:2px 4px 2px 7px;border-radius:2px;border:1px solid var(--line2);background:var(--panel2)}
.apl-effect-chip.up{color:var(--green);border-color:rgba(95,174,110,.5)}
.apl-effect-chip.down{color:var(--red);border-color:rgba(214,69,63,.5)}
.apl-effect-x{background:none;border:none;color:inherit;cursor:pointer;padding:0 2px;display:flex;align-items:center;opacity:.8}
.apl-effect-x:hover{opacity:1}
.apl-effect-add{display:inline-flex;align-items:center;gap:3px;background:none;border:1px dashed var(--line2);color:var(--muted);font-family:var(--mono);font-size:12px;padding:2px 7px;border-radius:2px;cursor:pointer}
.apl-effect-add:hover,.apl-effect-add.on{border-color:var(--amber);color:var(--amber)}
.apl-effect-form{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin:4px 0 6px}
.apl-effect-form .seg{margin:0;flex:0 0 auto}
.apl-effect-form .seg-btn{padding:4px 10px;flex:0 0 auto}
.apl-effect-go{padding:4px 12px;font-size:13px}
.vantage-group{display:flex;align-items:center;gap:8px;margin-top:7px;flex-wrap:wrap}
.vantage-btns{display:flex;flex-direction:column;gap:3px}
.vantage-btn{display:flex;align-items:center;gap:5px;background:none;border:1px solid var(--line2);border-radius:2px;padding:3px 8px;font-size:12px;color:var(--muted);cursor:pointer;font-family:var(--mono);letter-spacing:.5px;text-transform:uppercase;line-height:1.3;transition:background .12s,border-color .12s,color .12s}
.vantage-btn:hover{border-color:var(--muted);color:var(--text)}
.vantage-btn.on{border-color:var(--amber);color:var(--amber);background:color-mix(in srgb, var(--amber) 10%, transparent)}
.vantage-kw{text-decoration:underline dotted;text-underline-offset:2px;cursor:pointer}
.vantage-btn:not(.on) .vantage-kw:hover{color:var(--gold)}
.vantage-btn.on .vantage-kw:hover{color:var(--gold)}
.stat-val{font-size:18px;font-weight:700;color:var(--text)}
.stat-icon{color:var(--gold);flex-shrink:0}
.stat-lbl{font-size:11px;color:var(--muted2);text-transform:uppercase;letter-spacing:1px;margin-left:2px;align-self:flex-end;padding-bottom:1px}
.op-content{margin-top:10px}
.op-notes{margin-top:8px}
.op-note-para{font-size:14px;color:#b0b8c4;line-height:1.5;font-style:italic;margin-bottom:8px}
.op-note-para:last-child{margin-bottom:0}
.pen{font-style:normal;color:var(--red);font-size:14px;margin-left:1px}
.op-card.expended{background:var(--bg2);border-style:dashed}
.op-card.expended .op-name,.op-card.expended .op-role,.op-card.expended .action-btns,.op-card.expended .op-weapons,.op-card.expended .op-abilities{opacity:.45}
.expended-badge{display:inline-block;margin-left:8px;font-family:var(--mono);font-size:11px;letter-spacing:1px;text-transform:uppercase;color:var(--amber);border:1px solid var(--amber);border-radius:2px;padding:2px 6px;vertical-align:middle}
.ap-lost{margin-left:6px;font-family:var(--mono);font-size:11px;color:var(--muted)}
.action-btn:disabled,.apl-adj-btn:disabled{cursor:default}
.side-tab-ready{font-family:var(--mono);font-size:12px;color:var(--muted)}
.side-tab.has-turn{box-shadow:inset 0 3px 0 var(--team)}
.side-tab-turn{display:inline-flex;align-items:center;gap:3px;font-family:var(--mono);font-size:10px;letter-spacing:1px;text-transform:uppercase;color:#fff;background:var(--team);border-radius:2px;padding:1px 6px}
.turn-bar{display:flex;align-items:stretch;gap:6px;padding:6px 8px;background:var(--bg2);border-top:2px solid var(--team)}
.turn-btn{display:flex;align-items:center;justify-content:center;gap:2px;background:var(--panel2);border:1px solid var(--line2);border-radius:2px;color:var(--text);font-family:var(--display);font-weight:700;font-size:15px;letter-spacing:1px;text-transform:uppercase;padding:9px 10px;cursor:pointer;white-space:nowrap}
.turn-btn.end{background:var(--amber);border-color:var(--amber);color:#111}
.turn-btn:disabled{opacity:.3;cursor:default}
.turn-mid{flex:1;min-width:0;display:flex;flex-direction:column;align-items:center;justify-content:center;background:none;border:1px solid transparent;border-radius:2px;cursor:pointer;color:var(--team)}
.turn-name{max-width:100%;overflow:hidden;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow-wrap:anywhere;text-align:center;line-height:1.1;font-family:var(--display);font-weight:700;font-size:19px;letter-spacing:.3px}
.turn-sub{font-size:11px;color:var(--muted)}
.turn-bar.mine .turn-mid{background:var(--team);color:#fff;box-shadow:0 0 12px var(--team)}
.turn-bar.mine .turn-sub{color:#fff}
.turn-order-btn{background:none;border:1px solid var(--line2);border-radius:2px;color:var(--muted);padding:0 8px;cursor:pointer;display:flex;align-items:center}
@media (max-width:480px){.turn-bar{gap:4px;padding:6px}.turn-btn{font-size:14px;letter-spacing:.3px;padding:9px 7px}.turn-order-btn{padding:0 6px}.turn-name{font-size:17px}.turn-mid{padding:0 2px}}
.side-tab-ops{font-family:var(--mono);font-size:11px;color:var(--muted2)}
.score-split{font-family:var(--mono);font-size:12px;color:var(--muted)}
.other-vp-lbl{font-family:var(--mono);font-size:12px;color:var(--muted)}
.other-vp-val{font-family:var(--mono);font-size:18px;font-weight:700;min-width:20px;text-align:center}
.ops-panel{display:flex;flex-direction:column;gap:8px;margin-bottom:10px}
.ops-section{background:var(--panel);border:1px solid var(--line);border-radius:2px;padding:10px 12px;display:flex;flex-direction:column;gap:8px}
.ops-title{display:flex;justify-content:space-between;gap:8px;font-family:var(--display);font-weight:700;font-size:17px;letter-spacing:1px;text-transform:uppercase;color:var(--amber)}
.ops-total{color:var(--text)}
.ops-note{margin:0;font-size:13px;color:var(--muted);display:block;line-height:1.4}
.ops-note svg{vertical-align:-2px}
.crit-text{font-size:14px;line-height:1.45}
.crit-text p{margin:0 0 7px}
.crit-text ul{margin:0 0 7px;padding-left:18px}
.ops-credit{margin:0;font-size:11px;color:var(--muted2)}
.ops-credit a{color:var(--teal)}
.crit-select{background:var(--bg);border:1px solid var(--line2);border-radius:2px;color:var(--text);font-size:16px;padding:9px 10px;width:100%}
.op-vp-row{display:flex;align-items:center;gap:10px;border-top:1px solid var(--line);padding-top:8px}
.op-vp-lbl{flex:1;font-family:var(--display);font-weight:700;font-size:15px;letter-spacing:.5px;text-transform:uppercase}
.op-vp-val{font-family:var(--mono);font-size:22px;font-weight:700;min-width:40px;text-align:center}
.op-vp-val small{font-size:12px;color:var(--muted2)}
.op-vp-row .vp-adj-btn{width:38px;height:38px;display:flex;align-items:center;justify-content:center}
.ops-panel .game-tacops{margin-bottom:0}
.peek-btn,.ops-reveal{align-self:flex-start;display:flex;align-items:center;gap:6px}
.peek-btn{background:none;border:1px dashed var(--line2);border-radius:2px;color:var(--muted);font-size:13px;padding:7px 10px;cursor:pointer}
.ops-revealed{display:flex;justify-content:space-between;align-items:center;font-size:13px;color:var(--muted)}
.ops-revealed svg{vertical-align:-2px}
.revealed-tacop summary{cursor:pointer;font-weight:600}
.grade-row{display:flex;gap:4px}
.grade-cell{flex:1;display:flex;flex-direction:column;align-items:center;border:1px solid var(--line2);border-radius:2px;padding:4px 2px;color:var(--muted)}
.grade-cell b{font-family:var(--display);font-size:18px}
.grade-cell small{font-family:var(--mono);font-size:10px;white-space:nowrap}
.grade-cell.on{background:var(--amber);border-color:var(--amber);color:#111}
.primary-seg{margin:0}
.primary-seg .seg-btn:disabled{cursor:default}
.primary-seg .seg-btn:disabled:not(.on){opacity:.4}
.ops-primary-reveal{margin:0;font-weight:600}
.final-scores{background:var(--panel);border:1px solid var(--gold);border-radius:2px;padding:12px;margin:10px 12px;display:flex;flex-direction:column;gap:8px}
.final-row{display:grid;grid-template-columns:1fr auto;gap:2px 10px;border-left:4px solid;padding-left:8px}
.final-name{font-family:var(--display);font-weight:700;font-size:20px}
.final-total{font-family:var(--mono);font-weight:700;font-size:20px;color:var(--gold)}
.final-split{grid-column:1/-1;font-family:var(--mono);font-size:12px;color:var(--muted)}
.capture-toast{position:fixed;left:50%;transform:translateX(-50%);top:210px;z-index:80;width:max-content;max-width:calc(100% - 24px);display:flex;flex-direction:column;gap:3px;background:var(--panel2);border:1px solid var(--gold);border-radius:3px;box-shadow:0 6px 24px rgba(0,0,0,.6);color:var(--text);font-family:var(--display);font-weight:700;font-size:18px;padding:10px 18px;cursor:pointer;text-align:center}
.turn-order-section{background:var(--panel);border:1px solid var(--line);border-radius:2px;padding:10px 12px}
.turn-order-head{display:flex;align-items:center;gap:6px;font-family:var(--display);font-weight:700;font-size:15px;letter-spacing:1.5px;text-transform:uppercase;color:var(--amber);margin-bottom:6px}
.turn-order{display:flex;flex-direction:column;gap:6px;margin-bottom:4px}
.turn-order-row{display:flex;align-items:center;gap:8px;background:var(--bg);border:1px solid var(--line2);border-left:4px solid;border-radius:2px;padding:6px 8px}
.turn-order-row.sitting{opacity:.55}
.turn-order-row .icon-btn:disabled{opacity:.25;cursor:default}
.turn-order-num{font-family:var(--mono);font-size:14px;color:var(--muted);width:32px}
.turn-order-name{flex:1;min-width:0;font-family:var(--display);font-weight:600;font-size:19px;overflow-wrap:anywhere}
.order-cp{display:block;color:var(--teal);font:700 15px var(--body);white-space:nowrap}
.turn-order-sit{background:none;border:1px solid var(--line2);border-radius:2px;color:var(--muted);font-size:12px;padding:5px 8px;cursor:pointer}

.wound-row{display:flex;align-items:center;gap:7px}
.w-btn{width:30px;height:30px;background:var(--panel2);border:1px solid var(--line2);color:var(--text);display:flex;align-items:center;justify-content:center;cursor:pointer;border-radius:2px;flex-shrink:0}
.w-btn:active{background:var(--amber);color:#fff}
.pips{flex:1;display:flex;gap:3px;flex-wrap:wrap}
.pip{flex:1;min-width:9px;height:18px;background:var(--bg);border:1px solid var(--line);cursor:pointer;border-radius:1px;padding:0}
.pip.on{border-color:transparent}
.w-count{font-family:var(--mono);font-size:17px;font-weight:600;margin-top:6px}
.half-note{color:var(--red);font-weight:600}
.injured-penalty{font-family:var(--mono);font-size:16px;color:var(--red);margin-top:3px;letter-spacing:.3px}

.op-weapons{margin-top:9px;border-top:1px solid var(--line);padding-top:8px;display:flex;flex-direction:column;gap:5px}
.op-weap{display:flex;flex-direction:column;gap:4px;background:rgba(0,0,0,.22);border:1px solid var(--line);border-radius:3px;padding:6px 8px}
.weap-top{display:flex;align-items:flex-start;gap:7px}
.weap-rc-badge{display:flex;flex-direction:column;align-items:center;gap:2px;flex-shrink:0;width:38px}
.weap-type-icon{flex-shrink:0}
.weap-type-icon.melee{color:var(--red)}
.weap-type-icon.short{color:var(--amber)}
.weap-type-icon.long{color:var(--teal)}
.weap-rc-lbl{font-family:var(--mono);font-size:8px;text-transform:uppercase;letter-spacing:.5px;line-height:1}
.weap-rc-lbl.melee{color:var(--red)}
.weap-rc-lbl.short{color:var(--amber)}
.weap-rc-lbl.long{color:var(--teal)}
.ow-name{font-family:var(--display);font-weight:600;font-size:19px;letter-spacing:.3px;color:var(--text);padding-top:1px}
.weap-stats{display:flex;align-items:flex-start;gap:3px;flex-shrink:0}
.weap-stat-col{display:flex;flex-direction:column;align-items:center;gap:1px;min-width:30px}
.weap-stat-val{font-family:var(--display);font-size:19px;font-weight:700;color:var(--gold);line-height:1.1}
.weap-hit-injured{color:var(--red)!important}
.weap-stat-lbl{font-size:11px;color:var(--muted2);text-transform:uppercase;letter-spacing:.5px;line-height:1}
.weap-sep{font-family:var(--display);font-size:19px;color:var(--muted2);padding:0 1px;align-self:flex-start;line-height:1.1}
.weap-rules{display:flex;flex-wrap:wrap;gap:3px;padding-left:25px}
.weap-rule-tag{font-family:var(--mono);font-size:13px;color:var(--teal);background:rgba(86,180,211,.08);border:1px solid rgba(86,180,211,.2);padding:1px 5px;border-radius:2px}
.weap-rule-tag--tip{cursor:pointer;text-decoration:underline;text-decoration-style:dotted;text-underline-offset:2px}
.weap-rule-tag--tip:hover{background:rgba(86,180,211,.18);border-color:rgba(86,180,211,.45)}
.note-name{color:var(--gold);font-weight:700;font-style:normal}
.op-abilities{margin-top:8px;border-top:1px solid var(--line);padding-top:6px;display:flex;flex-direction:column;gap:2px}
.op-ability-item{display:flex;flex-direction:column}
.op-ability-row{display:flex;align-items:center;gap:4px}
.op-ability-row .op-ability-btn{flex:1}
.ability-use-btn{flex-shrink:0;width:22px;height:22px;border:1px solid var(--line2);border-radius:3px;background:var(--panel2);color:var(--muted);cursor:pointer;display:flex;align-items:center;justify-content:center;transition:background .15s,border-color .15s}
.ability-use-btn.used{background:var(--red);border-color:var(--red);color:#fff}
.op-ability-btn{background:none;border:none;border-radius:3px;color:var(--text);cursor:pointer;padding:3px 6px;display:flex;align-items:center;gap:5px;font-family:var(--display);font-size:14px;font-weight:600;letter-spacing:.3px;transition:background .15s;text-align:left;width:100%}
.op-ability-btn:hover{background:color-mix(in srgb, var(--amber) 7%, transparent)}
.op-ability-btn.open{background:color-mix(in srgb, var(--amber) 7%, transparent)}
.ability-cost{color:var(--gold);font-size:13px;font-family:var(--mono);flex-shrink:0}
.ability-name-btn{color:var(--amber);flex:1}
.ability-chevron{color:var(--muted2);flex-shrink:0;transition:transform .15s}
.ability-chevron.open{transform:rotate(90deg)}
.op-ability-body{font-size:14px;color:var(--muted);line-height:1.55;padding:4px 6px 6px 22px}
.vp-total{font-family:var(--display);font-size:36px;font-weight:700;color:var(--amber);line-height:1;text-align:center}
.vp-adjust-row{display:flex;align-items:center;justify-content:center;gap:8px}
.vp-adj-btn{background:none;border:1px solid var(--line2);border-radius:2px;color:var(--muted2);cursor:pointer;padding:4px 7px;display:flex;align-items:center;line-height:1;flex-shrink:0}
.vp-adj-btn:hover{border-color:var(--amber);color:var(--amber)}
.vp-adj-btn:disabled{opacity:.3;cursor:not-allowed}

/* notes */
.op-user-notes{margin-top:8px;border-top:1px solid var(--line);padding-top:6px}
.op-user-notes-btn{background:none;border:none;color:var(--muted2);font-family:var(--display);font-size:12px;font-weight:600;letter-spacing:1px;text-transform:uppercase;cursor:pointer;display:inline-flex;align-items:center;gap:4px;padding:0}
.op-user-notes-btn:hover{color:var(--amber)}
.op-user-notes-input{width:100%;margin-top:6px;background:var(--bg2);border:1px solid var(--line2);color:var(--text);font-family:var(--body);font-size:14px;padding:7px 9px;border-radius:2px;outline:none;resize:vertical;min-height:64px;line-height:1.5}
.op-user-notes-input:focus{border-color:var(--amber)}
.op-user-notes-preview{margin-top:5px;font-size:13px;color:var(--muted);font-style:italic;line-height:1.4;white-space:pre-wrap}
.side-notes-input{display:block;width:100%;margin-top:8px;background:var(--bg2);border:1px solid var(--line2);color:var(--text);font-family:var(--body);font-size:15px;padding:9px 11px;border-radius:2px;outline:none;resize:vertical;min-height:80px;line-height:1.5}
.side-notes-input:focus{border-color:var(--amber)}

/* dice roller */
.dice-panel{max-width:320px;margin:8px auto 0;background:var(--panel2);border:1px solid var(--line2);border-radius:4px;padding:10px 14px 8px}
.dice-controls{display:flex;align-items:center;gap:6px;flex-wrap:wrap;justify-content:center}
.dice-count-btn{background:var(--panel2);border:1px solid var(--line2);color:var(--text);width:30px;height:30px;border-radius:2px;cursor:pointer;font-size:18px;line-height:1;display:flex;align-items:center;justify-content:center;flex-shrink:0}
.dice-count-btn:hover{border-color:var(--amber);color:var(--amber)}
.dice-count-val{font-family:var(--display);font-size:20px;font-weight:800;color:var(--text);min-width:22px;text-align:center}
.dice-type-btn{background:var(--panel2);border:1px solid var(--line2);color:var(--muted);font-family:var(--display);font-size:14px;font-weight:700;padding:5px 12px;border-radius:2px;cursor:pointer;letter-spacing:.5px;height:30px}
.dice-type-btn.on{background:var(--amber);border-color:var(--amber);color:#111}
.dice-roll-btn{flex:1;min-width:60px;background:var(--amber);border:none;color:#111;font-family:var(--display);font-size:14px;font-weight:800;padding:5px 10px;border-radius:2px;cursor:pointer;letter-spacing:1px;text-transform:uppercase;height:30px}
.dice-roll-btn:active{filter:brightness(.8)}
.dice-output{margin-top:8px}
.dice-results{display:flex;flex-wrap:wrap;gap:5px;margin-bottom:5px;justify-content:center}
.die-face{display:inline-flex;align-items:center;justify-content:center;width:34px;height:34px;border-radius:4px;font-family:var(--display);font-size:18px;font-weight:800;border:2px solid}
.die-face.d6-crit{background:color-mix(in srgb, var(--amber) 22%, transparent);border-color:var(--amber);color:var(--amber)}
.die-face.d6-fail{background:rgba(214,69,63,.18);border-color:var(--red);color:var(--red)}
.die-face.d6-normal{background:var(--panel2);border-color:var(--line2);color:var(--text)}
.die-face.d3-crit{background:rgba(70,167,189,.18);border-color:var(--teal);color:var(--teal)}
.die-face.d3-low{background:var(--panel2);border-color:var(--line2);color:var(--muted)}
.die-face.d3-normal{background:var(--panel2);border-color:var(--line2);color:var(--text)}
.dice-summary{font-size:12px;color:var(--amber);font-family:var(--display);font-weight:600;letter-spacing:.5px;text-align:center}

/* log */
.log-inline-panel{border-top:1px solid var(--line);margin-top:8px;padding-top:8px}
.log-inline-actions{display:flex;align-items:center;justify-content:space-between;margin-bottom:6px}
.log-inline-title{font-family:var(--display);font-size:13px;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:var(--muted);display:flex;align-items:center;gap:6px}
.log-count{background:var(--panel2);border:1px solid var(--line);font-family:var(--mono);font-size:13px;padding:0 5px;border-radius:2px}
.log-body{max-height:180px;overflow-y:auto}
.link-btn{background:none;border:none;color:var(--muted);font-size:14px;cursor:pointer;text-decoration:underline}
.log-empty{color:var(--muted2);font-size:15px;padding:4px 0}
.log-line{display:flex;gap:9px;padding:4px 0;border-bottom:1px solid var(--line);font-size:15px}
.log-tp{font-family:var(--mono);font-size:13px;color:var(--amber);flex-shrink:0;padding-top:2px}
.log-text{color:var(--text)}

/* rules tab */
.rules-inline-btn{cursor:pointer;align-items:center;justify-content:center;gap:5px;color:var(--amber);border-color:var(--amber-dim);padding:8px 10px;transition:background .15s;background:var(--panel)}
.rules-inline-btn span{font-family:var(--display);font-size:20px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase}
.rules-inline-btn:hover{background:rgba(212,184,74,.12)}
.rules-inline-btn.on{background:rgba(212,184,74,.18);border-color:var(--amber)}
.rules-view{flex:1;overflow-y:auto;display:flex;flex-direction:column}
.rules-accordion{display:flex;flex-direction:column}
.acc-item{border-bottom:1px solid var(--line)}
.acc-head{width:100%;display:flex;align-items:center;justify-content:space-between;background:none;border:none;padding:15px 16px;cursor:pointer;font-family:var(--display);font-weight:700;font-size:21px;letter-spacing:1px;text-transform:uppercase;color:var(--text);text-align:left}
.acc-head:hover{background:var(--panel)}
.acc-head.open{color:var(--amber);background:rgba(212,184,74,.04)}
.acc-chevron{transition:transform .2s;color:var(--muted);flex-shrink:0}
.acc-chevron.open{transform:rotate(90deg)}
.acc-body{padding:10px 16px 18px;display:flex;flex-direction:column;gap:8px}
.rules-ref-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
.cover-wide{grid-column:1/-1}
.rules-ref-box{background:var(--panel);border:1px solid var(--line);padding:10px 12px;border-radius:2px;display:flex;flex-direction:column;gap:3px}
.rules-ref-head{font-family:var(--display);font-weight:700;font-size:18px;text-transform:uppercase;letter-spacing:.5px;color:var(--amber);margin-bottom:4px}
.rules-qref-grid{display:grid;grid-template-columns:1fr 1fr;gap:12px}
.rules-head{font-family:var(--display);font-weight:700;font-size:17px;letter-spacing:.5px;color:var(--amber);margin-top:4px;padding-bottom:4px;border-bottom:1px solid var(--line)}
.rules-muted{color:var(--text);font-weight:400;font-size:15px}
.rules-block{background:var(--panel);border:1px solid var(--line);border-radius:2px;padding:8px 10px;display:flex;flex-direction:column;gap:3px}
.rules-sub{font-family:var(--display);font-weight:600;font-size:19px;color:var(--text)}
.rules-steps{display:flex;flex-direction:column;gap:5px}
.rules-step{background:var(--panel);border:1px solid var(--line);border-left:3px solid var(--amber);padding:7px 10px;border-radius:2px}
.rules-step-title{font-family:var(--display);font-weight:600;font-size:19px;letter-spacing:.3px;margin-bottom:2px}
.rules-step-pt{font-size:18px;color:var(--text);line-height:1.4}
.rules-note{font-size:14px;color:var(--muted2);font-style:italic;margin-top:2px}
.rules-tp-row{display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px}
.rules-tp-col{background:var(--panel);border:1px solid var(--line);border-top-width:3px;padding:8px 9px;border-radius:2px;display:flex;flex-direction:column;gap:3px}
.rules-tp-name{font-family:var(--display);font-weight:700;font-size:15px;margin-bottom:3px}
.rules-orders{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.rules-order-box{background:var(--panel);border:1px solid var(--line);padding:9px 10px;border-radius:2px}
.rules-order-name{font-family:var(--display);font-weight:700;font-size:19px;margin-bottom:4px}
.rules-order-name.engage{color:var(--red)}
.rules-order-name.conceal{color:var(--teal)}
.rules-action{background:var(--panel);border:1px solid var(--line);border-left:3px solid var(--amber);padding:8px 10px;border-radius:2px}
.rules-action-head{display:flex;align-items:center;justify-content:space-between;margin-bottom:4px}
.rules-action-name{font-family:var(--display);font-weight:700;font-size:17px;letter-spacing:.5px;color:var(--amber)}
.rules-ap{font-family:var(--mono);font-size:15px;font-weight:700;background:var(--amber);color:#fff;padding:2px 7px;border-radius:2px}
.rules-action-plus{font-size:16px;color:var(--text);line-height:1.4}
.rules-action-no{font-size:15px;color:var(--red);margin-top:3px;line-height:1.4}
.rules-special-row{display:flex;gap:8px;padding:6px 0;border-bottom:1px solid var(--line);align-items:baseline}
.rules-special-row:last-child{border-bottom:none}
.rules-special-name{font-family:var(--display);font-weight:700;font-size:18px;color:var(--gold);flex-shrink:0;min-width:120px}
.rules-special-desc{font-size:17px;color:var(--text);line-height:1.4}

/* view-head with actions */
.view-head-actions{display:flex;gap:8px;align-items:center;flex-shrink:0}

/* library */
.lib-search{margin-bottom:14px}
.lib-list{display:flex;flex-direction:column;gap:8px}
.lib-row{background:var(--panel);border:1px solid var(--line);border-left:3px solid var(--amber);border-radius:2px;overflow:hidden}
.lib-row-head{display:flex;align-items:stretch;gap:0}
.lib-row-info{flex:1;background:none;border:none;color:var(--text);cursor:pointer;padding:10px 12px;text-align:left;display:flex;flex-direction:column;gap:5px}
.lib-row-info:active{background:var(--panel2)}
.lib-row-name{font-family:var(--display);font-weight:600;font-size:19px;letter-spacing:.3px;display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.lib-faction-tag{font-family:var(--mono);font-size:12px;color:var(--muted);border:1px solid var(--line2);padding:1px 6px;border-radius:2px;text-transform:uppercase;letter-spacing:1px;font-weight:400}
.lib-row-meta{display:flex;align-items:center;gap:6px}
.lib-chevron{color:var(--muted);transition:transform .15s;flex-shrink:0}
.lib-chevron.open{transform:rotate(90deg)}
.lib-add-btn{border-radius:0;border:none;border-left:1px solid var(--line);width:44px;flex-shrink:0;display:flex;align-items:center;justify-content:center;padding:0}
.btn-added{background:var(--green) !important;color:#fff !important;border-color:var(--green) !important}

.lib-detail{border-top:1px solid var(--line);background:var(--bg2)}
.lib-detail-section{padding:10px 12px;border-bottom:1px solid var(--line)}
.lib-detail-section:last-child{border-bottom:none}
.lib-detail-head{font-family:var(--display);font-size:12px;letter-spacing:2px;text-transform:uppercase;color:var(--amber);font-weight:600;margin-bottom:7px}
.lib-op-row{display:flex;align-items:baseline;justify-content:space-between;gap:8px;padding:3px 0;border-bottom:1px solid var(--line);font-size:15px}
.lib-op-row:last-child{border-bottom:none}
.lib-op-name{font-family:var(--display);font-weight:500;letter-spacing:.3px}
.lib-op-stats{font-family:var(--mono);font-size:13px;color:var(--muted);flex-shrink:0}
.lib-ploy-row{display:flex;align-items:flex-start;gap:8px;padding:5px 0;border-bottom:1px solid var(--line)}
.lib-ploy-row:last-child{border-bottom:none}
.lib-ploy-type{font-family:var(--mono);font-size:12px;font-weight:700;width:18px;height:18px;min-width:18px;display:flex;align-items:center;justify-content:center;border-radius:2px;flex-shrink:0;margin-top:1px}
.lib-ploy-type.strategy{background:var(--teal);color:#fff}
.lib-ploy-type.firefight{background:var(--red);color:#fff}
.lib-ploy-name{font-family:var(--display);font-weight:600;font-size:16px;letter-spacing:.3px}
.lib-ploy-desc{font-size:13px;color:var(--muted);line-height:1.35;margin-top:2px}
.lib-eq-row{padding:4px 0;border-bottom:1px solid var(--line)}
.lib-eq-row:last-child{border-bottom:none}
.lib-eq-name{font-family:var(--display);font-weight:600;font-size:16px;letter-spacing:.3px}
.lib-eq-desc{font-size:13px;color:var(--muted);line-height:1.35;margin-top:2px}

/* rule tooltips */
.rule-tip{cursor:pointer;text-decoration:underline dotted;text-underline-offset:3px;text-decoration-color:var(--gold)}
.rule-tip-scrim{position:fixed;inset:0;z-index:90}
.rule-tip-popup{position:fixed;z-index:91;background:var(--bg2);border:1px solid var(--amber-dim);border-left:3px solid var(--amber);border-radius:10px;padding:0 13px 10px;max-width:min(270px,calc(100vw - 16px));box-shadow:0 6px 24px rgba(0,0,0,.6);overflow-y:auto}
.rule-tip-popup .modal-head{padding:8px 0;margin-bottom:8px}
.rule-tip-name{font-family:var(--display);font-weight:700;font-size:14px;color:var(--amber);text-transform:uppercase;letter-spacing:.5px;overflow-wrap:anywhere}
.rule-tip-desc{font-size:14px;color:var(--text);line-height:1.5}

/* apl target selector */
.apl-target-row{display:flex;align-items:center;gap:8px;padding:6px 8px;background:rgba(212,184,74,.05);border-top:1px solid var(--line)}
.apl-target-lbl{font-family:var(--mono);font-size:12px;font-weight:700;color:var(--gold);flex-shrink:1;min-width:0}
.apl-target-select{flex:1;background:var(--panel2);border:1px solid var(--line2);color:var(--text);font-family:var(--body);font-size:13px;padding:4px 6px;border-radius:2px;cursor:pointer}

/* action buttons on operative cards */
.action-btns{display:flex;gap:5px;flex-wrap:wrap;margin-bottom:8px}
.action-btn{background:none;border:1px solid var(--line2);border-radius:10px;color:var(--gold);padding:3px 11px;font-family:var(--display);font-size:13px;font-weight:600;letter-spacing:.5px;text-transform:uppercase;cursor:pointer;transition:background .15s,color .15s,border-color .15s}
.action-btn:disabled{opacity:.25;cursor:not-allowed}
.action-btn.used{background:rgba(214,69,63,.15);border-color:var(--red);color:var(--red)}
.stat-depleted{color:var(--red)}

/* ploy editor */
.ploy-type-select{width:110px;flex-shrink:0}

/* teams home */
.teams-cta{display:flex;gap:8px;justify-content:center;padding:20px 16px 8px;flex-wrap:wrap}
.btn-lg{font-size:16px;padding:13px 24px;gap:8px}
.btn-cta{color:#0a0c0e}

/* tac ops */
.tacop-section{display:flex;flex-direction:column;gap:6px;margin-bottom:4px}
.tacop-cat{font-family:var(--display);font-size:13px;font-weight:700;letter-spacing:2px;text-transform:uppercase;color:var(--amber);padding:6px 0 2px}
.tacop-cat-universal{color:var(--teal)}
.tacop-card{gap:0;padding:0;overflow:hidden}
.tacop-header{display:flex;align-items:center;justify-content:space-between;width:100%;background:none;border:none;cursor:pointer;padding:10px 12px;text-align:left;color:var(--text)}
.tacop-header:hover{background:var(--panel2)}
.tacop-name{font-family:var(--display);font-size:16px;font-weight:700;letter-spacing:.5px}
.tacop-chevron{color:var(--muted);transition:transform .2s;flex-shrink:0}
.tacop-chevron.open{transform:rotate(90deg)}
.tacop-body{padding:10px 12px;font-size:14px;line-height:1.6;color:var(--text);border-top:1px solid var(--line);display:flex;flex-direction:column;gap:6px}
.tacop-body p{margin:0}
.tacop-body ul{padding-left:16px;display:flex;flex-direction:column;gap:4px}
.tacop-body strong{color:var(--text);font-weight:600}

/* ── GAME TAC OPS ────────────────────────────────────────────────── */
.game-tacops{background:var(--panel2);border:1px solid var(--line);border-radius:4px;margin-bottom:10px;overflow:hidden}
.game-tacops-head{display:flex;align-items:center;justify-content:space-between;padding:8px 12px;border-bottom:1px solid var(--line)}
.game-tacops-label{font-family:var(--display);font-size:13px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;color:var(--amber)}
.game-tacops-count{font-size:11px;color:var(--muted);font-family:var(--mono);margin-left:5px;font-weight:400;letter-spacing:0}
.game-tacops-add-btn{display:flex;align-items:center;justify-content:center;width:24px;height:24px;border:1px solid var(--line2);border-radius:3px;background:none;color:var(--muted);cursor:pointer}
.game-tacops-add-btn:hover,.game-tacops-add-btn.active{background:var(--amber);color:#000;border-color:var(--amber)}
.game-tacops-empty{padding:10px 12px;font-size:13px;color:var(--muted);font-style:italic}
.game-tacop-row{border-top:1px solid var(--line)}
.game-tacop-row.scored .game-tacop-score{color:var(--teal)}
.game-tacop-row.scored .game-tacop-name{color:var(--muted);text-decoration:line-through}
.game-tacop-main{display:flex;align-items:center;gap:8px;padding:8px 10px}
.game-tacop-score{background:none;border:none;cursor:pointer;color:var(--muted2);display:flex;align-items:center;flex-shrink:0;padding:0}
.game-tacop-score:hover{color:var(--teal)}
.game-tacop-name{flex:1;background:none;border:none;cursor:pointer;text-align:left;color:var(--text);font-size:14px;display:flex;align-items:center;gap:6px;padding:0}
.game-tacop-name .tacop-chevron{color:var(--muted2)}
.game-tacop-remove{background:none;border:none;cursor:pointer;color:var(--muted2);display:flex;align-items:center;flex-shrink:0;padding:0}
.game-tacop-remove:hover{color:var(--red)}
.game-tacop-desc{padding:8px 12px 10px 38px;font-size:13px;line-height:1.6;color:var(--text);border-top:1px solid var(--line);display:flex;flex-direction:column;gap:4px}
.game-tacop-desc p{margin:0}
.game-tacop-desc ul{padding-left:16px;display:flex;flex-direction:column;gap:3px}
.game-tacop-desc strong{color:var(--text);font-weight:600}
.game-tacops-picker{border-top:1px solid var(--line);background:var(--bg);max-height:240px;overflow-y:auto}
.game-tacops-pick-head{font-size:11px;font-family:var(--display);letter-spacing:1.5px;text-transform:uppercase;color:var(--amber);padding:6px 12px 2px;font-weight:700}
.game-tacops-pick-head.universal{color:var(--teal)}
.game-tacops-pick-item{display:block;width:100%;background:none;border:none;border-bottom:1px solid var(--line);text-align:left;padding:9px 14px;font-size:14px;color:var(--text);cursor:pointer}
.game-tacops-pick-item:hover{background:var(--panel2);color:var(--amber)}

/* ── JOINT OPS ───────────────────────────────────────────────────── */
.jo-header{padding:14px 16px 10px;border-bottom:1px solid var(--line)}
.jo-attribution{font-size:13px;color:var(--muted2);margin-top:6px;line-height:1.4}
.jo-cache-date{font-size:11px;color:var(--muted2);margin-top:2px;font-family:var(--mono)}
.jo-flavour{font-size:15px;color:var(--muted);font-style:italic;line-height:1.5;margin-bottom:10px;border-left:3px solid var(--amber-dim);padding-left:10px}
.jo-behaviour{background:var(--panel);border:1px solid var(--line);border-radius:4px;padding:12px 14px;margin-bottom:10px}
.jo-behaviour-name{font-family:var(--display);font-weight:700;font-size:20px;letter-spacing:1px;text-transform:uppercase;margin-bottom:6px}
.jo-behaviour-name.brawler{color:var(--red)}
.jo-behaviour-name.marksman{color:var(--teal)}
.jo-action-list{display:flex;flex-direction:column;gap:5px}
.jo-action-row{display:flex;align-items:flex-start;gap:10px;font-size:15px;color:var(--text);line-height:1.4}
.jo-action-num{font-family:var(--mono);font-weight:700;font-size:13px;color:var(--amber);background:color-mix(in srgb, var(--amber) 12%, transparent);border:1px solid var(--amber-dim);min-width:22px;height:22px;display:flex;align-items:center;justify-content:center;border-radius:2px;flex-shrink:0;margin-top:1px}
.jo-cards-grid{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.jo-card{background:var(--panel);border:1px solid var(--line);border-radius:4px;padding:10px 12px;display:flex;flex-direction:column;gap:6px}
.jo-card-head{display:flex;align-items:center;justify-content:space-between;gap:6px}
.jo-card-name{font-family:var(--display);font-weight:700;font-size:18px;letter-spacing:.5px}
.jo-card-behaviour{font-family:var(--mono);font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:1px;padding:2px 6px;border-radius:2px}
.jo-card-behaviour.brawler{background:rgba(214,69,63,.15);color:var(--red);border:1px solid rgba(214,69,63,.3)}
.jo-card-behaviour.marksman{background:rgba(70,167,189,.15);color:var(--teal);border:1px solid rgba(70,167,189,.3)}
.jo-statline{display:flex;gap:8px}
.jo-stat{display:flex;flex-direction:column;align-items:center;background:var(--bg2);border:1px solid var(--line);border-radius:2px;padding:4px 6px;min-width:36px}
.jo-stat-val{font-family:var(--mono);font-weight:700;font-size:17px;color:var(--gold);line-height:1}
.jo-stat-lbl{font-size:9px;text-transform:uppercase;letter-spacing:.5px;color:var(--muted2);margin-top:1px}
.jo-weapons{display:flex;flex-direction:column;gap:4px;border-top:1px solid var(--line);padding-top:6px}
.jo-weap{background:var(--bg2);border-radius:2px;padding:5px 7px}
.jo-weap-name{font-family:var(--display);font-size:14px;font-weight:600;color:var(--text);margin-bottom:2px}
.jo-weap-stats{display:flex;gap:8px;font-family:var(--mono);font-size:12px;color:var(--muted);flex-wrap:wrap}
.jo-weap-rules{color:var(--teal)}
.jo-weap-note{font-size:11px;color:var(--muted2);font-style:italic;margin-top:2px}
.jo-ability{border-top:1px solid var(--line);padding-top:6px;font-size:13px;color:var(--amber);line-height:1.4}
@media(max-width:640px){.jo-cards-grid{grid-template-columns:1fr}}

/* ── VIOLATIONS ─────────────────────────────────────────────────── */
.team-violations{display:flex;flex-wrap:wrap;gap:5px;margin-top:5px}
.violation-badge{display:inline-flex;align-items:center;gap:4px;font-size:12px;font-family:var(--mono);background:rgba(220,50,50,.18);color:#f87171;border:1px solid rgba(220,50,50,.45);padding:2px 7px;border-radius:2px;line-height:1.3}

/* ── COMPOSITION RULES ───────────────────────────────────────────── */
.comp-block{display:flex;flex-direction:column;gap:6px}
.comp-row{display:flex;align-items:baseline;gap:8px;font-size:14px}
.comp-leader-row{font-size:15px}
.comp-label{font-family:var(--mono);font-size:11px;letter-spacing:1px;text-transform:uppercase;color:var(--muted);min-width:44px;flex-shrink:0}
.comp-value{color:var(--text);font-family:var(--display);font-weight:600}
.comp-weapon-opts{display:flex;flex-direction:column;gap:2px;padding-left:52px;margin-top:-2px;margin-bottom:2px}
.comp-weapon-opt{font-size:13px;color:var(--muted2)}
.comp-pool-block{display:flex;flex-direction:column;gap:1px;margin-top:4px}
.comp-pool-head{font-family:var(--mono);font-size:11px;letter-spacing:1px;text-transform:uppercase;color:var(--muted);margin-bottom:4px}
.comp-op-entry{display:flex;align-items:center;gap:6px;padding:2px 0;border-bottom:1px solid rgba(255,255,255,.04);font-size:14px}
.comp-op-entry:last-child{border-bottom:none}
.comp-op-unique{font-family:var(--mono);font-size:11px;width:16px;min-width:16px;text-align:center;color:var(--muted2)}
.comp-op-unique.repeat{color:var(--teal)}
.comp-op-name{flex:1;color:var(--text)}
.comp-starred{color:var(--amber);font-size:11px}
.comp-limits{display:flex;flex-direction:column;gap:3px;margin-top:4px}
.comp-limit-row{font-size:13px;color:var(--amber);font-family:var(--mono)}
.comp-notes{display:flex;flex-direction:column;gap:4px;margin-top:6px;padding-top:6px;border-top:1px solid var(--line)}
.comp-note{font-size:13px;color:var(--muted);line-height:1.4}

/* ── MOBILE ──────────────────────────────────────────────────────── */
@media (max-width:640px){
  /* shrink the turning-point banner */
  .tp-label{font-size:13px;letter-spacing:2px}
  .tp-num{font-size:48px}
  .phase-name{font-size:38px;letter-spacing:1px}
  .phase-next,.phase-initiative-tip{font-size:12px;gap:3px}
  .phase-dot{width:18px;height:18px}
  .phase-side-btn{padding:10px 13px}
  .phase-pill{padding:10px 12px;gap:8px}
  .banner-row{padding:10px 8px}

  /* resources row: wrap so kills gets its own full-width line */
  .resources{flex-wrap:wrap;gap:6px;justify-content:flex-start}
  .kills-combo{flex:0 0 100%;order:10}

  /* shrink the 4 icon-buttons so they fit side-by-side on narrow screens */
  .rules-inline-btn{padding:7px 8px}
  .rules-inline-btn span{font-size:15px;letter-spacing:.5px}

  /* dice panel takes full available width on mobile */
  .dice-panel{max-width:100%}

  /* bigger touch targets for status buttons */
  .status-btn{font-size:14px;padding:8px 11px}

  /* kill pips a little bigger for fingers */
  .kill-pip{width:30px;height:30px}

  /* panel padding tighter */
  .panel{padding:10px}

  /* topbar */
  .topbar{padding:5px 8px}
  .topbar-brand{width:32px;height:32px}

  /* side tabs */
  .side-tab{min-width:100px;padding:8px 6px;border-bottom-width:3px}
  .side-tab-name{font-size:20px}
  .side-tab-stats{font-size:12px}

  /* rules 3-col grid → 2-col on mobile */
  .rules-ref-grid{grid-template-columns:1fr 1fr}
  .cover-wide{grid-column:1/-1}
  .rules-tp-row{grid-template-columns:1fr 1fr}
  .rules-qref-grid{grid-template-columns:1fr}

  /* ploy checkboxes easier to tap */
  .ploy-check{width:18px;height:18px;margin-top:7px}

  /* search bar full width on mobile */
  .topbar-search{flex:1;max-width:none}

  /* 4-col stat grids → 2-col */
  .grid4{grid-template-columns:1fr 1fr}

  /* op stats wrap so they don't bleed off-screen */
  .op-stats{flex-wrap:wrap;gap:10px}

  /* weapon name takes remaining space; long names don't push stats off-edge */
  .ow-name{flex:1;min-width:0;word-break:break-word}
  .weap-top{flex-wrap:wrap}

  /* tighten outer padding on narrow phones */
  .view{padding:12px 10px 8px}

  /* team-row meta: don't let chips crowd off the edge */
  .team-row-meta{gap:4px}
  .team-row-name{font-size:17px}

  /* op name slightly smaller */
  .op-name{font-size:19px}

  /* modal: allow it to be taller on small screens */
  .modal{max-height:94vh}

  /* violation badges can wrap tightly */
  .violation-badge{font-size:11px;padding:2px 5px}

  /* touch: CP/VP steppers */
  .step-btn{width:44px;height:44px}
  /* touch: wound +/- buttons */
  .w-btn{width:40px;height:40px}
  /* touch: generic icon buttons */
  .icon-btn{width:42px;height:42px}
  /* touch: equipment checkboxes */
  .equip-check{width:34px;height:34px;min-width:34px}
  /* touch: ability-use markers */
  .ability-use-btn{width:34px;height:34px}
  /* touch: tac op + button */
  .game-tacops-add-btn{width:36px;height:36px}
  /* touch: tac op row — full-height tap for score & remove */
  .game-tacop-main{min-height:48px;align-items:stretch}
  .game-tacop-score,.game-tacop-remove{padding:0 12px}
  /* touch: tac op picker list items */
  .game-tacops-pick-item{min-height:48px;display:flex;align-items:center}
  /* layout: more scroll room in tac op picker */
  .game-tacops-picker{max-height:55vh}
  /* touch: 4 seg-tabs fit on narrow screens */
  .seg-btn{padding:11px 6px;font-size:12px;letter-spacing:.3px}
  /* touch: mp copy button */
  .mp-copy{padding:7px 12px;font-size:13px}
  /* layout: shrink page title so action buttons don't crowd */
  .view-head h2{font-size:22px}
  /* layout: shrink accordion headers */
  .acc-head{font-size:18px;padding:12px 14px}
  /* layout: wrap game-code banner on very narrow screens */
  .game-code-banner{flex-wrap:wrap;gap:6px}
}

@media (max-width:420px){
  .phase-name{font-size:32px;letter-spacing:1px}
  .teams-cta{padding:16px 10px 8px}
}
@media (max-width:400px){
  /* extra-tight phones */
  .phase-name{font-size:28px}
  .tp-num{font-size:38px}
  .phase-side-btn{padding:8px 10px}
  .grid4{grid-template-columns:1fr 1fr}
  .view{padding:10px 8px 8px}
  .op-name{font-size:17px}
  .status-btn{font-size:12px;padding:5px 7px}
  .seg-btn{font-size:11px;letter-spacing:0;padding:11px 4px}
  .view-head h2{font-size:20px}
}

/* ── MULTIPLAYER ─────────────────────────────────────────────────── */
.join-section{margin-bottom:16px;display:flex;flex-direction:column;gap:8px}
.join-row{display:flex;gap:8px}
.join-code-input{flex:1;font-family:var(--mono);font-size:17px;letter-spacing:3px;text-transform:uppercase;font-weight:700;border:2px solid var(--amber);color:var(--amber);background:color-mix(in srgb, var(--amber) 7%, transparent)}
.join-code-input:focus{outline:none;box-shadow:0 0 0 3px color-mix(in srgb, var(--amber) 25%, transparent);border-color:var(--amber)}
.join-code-input::placeholder{color:var(--amber-dim);opacity:.7}
.join-error{font-size:13px;color:var(--red);padding:4px 0}
.join-divider{display:flex;align-items:center;gap:10px;color:var(--muted2);font-size:12px;text-transform:uppercase;letter-spacing:1px}
.join-divider::before,.join-divider::after{content:'';flex:1;height:1px;background:var(--line)}
.game-code-banner{display:flex;align-items:center;gap:12px;padding:10px 14px;background:var(--panel);border:1px solid var(--line);border-radius:3px;margin-bottom:8px}
.muted-label{font-size:13px;font-family:var(--mono);text-transform:uppercase;letter-spacing:1px;color:var(--muted2)}
.game-code-text{font-family:var(--mono);font-size:24px;font-weight:700;letter-spacing:4px;color:var(--amber)}
.mp-banner{display:flex;align-items:center;gap:10px;padding:6px 16px;background:color-mix(in srgb, var(--amber) 7%, transparent);border-bottom:1px solid var(--line);font-size:13px}
.mp-code{font-family:var(--mono);font-weight:700;letter-spacing:3px;color:var(--amber);font-size:15px}
.mp-copy{display:flex;align-items:center;gap:5px;background:none;border:1px solid var(--line2);color:var(--muted);border-radius:2px;padding:3px 9px;font-size:12px;cursor:pointer;font-family:var(--body)}
.mp-copy:hover{border-color:var(--amber);color:var(--amber)}
.claim-card{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 14px;background:var(--panel);border:1px solid var(--line);border-radius:3px}
.claim-card.claimed{opacity:.7}
.claim-card-info{display:flex;align-items:center;gap:10px}
.claim-card-name{font-family:var(--display);font-weight:700;font-size:20px;color:var(--text)}
.claim-card-team{font-size:15px;color:var(--muted)}
.readonly-banner{display:flex;align-items:center;gap:7px;padding:6px 12px;background:rgba(255,255,255,.04);border-bottom:1px solid var(--line);font-size:13px;color:var(--muted);margin:-16px -16px 12px}
.panel-readonly button:not(.view-ok):not(.back-to-mine),.panel-readonly input:not(.view-ok),.panel-readonly select,.panel-readonly textarea{pointer-events:none;cursor:default}
.op-card.down .op-content .op-ability-btn,.rule-tip,.weap-rule-tag--tip,.vantage-kw{pointer-events:auto;cursor:pointer}
.panel-readonly .readonly-banner{pointer-events:auto}
.panel-readonly button.view-ok{pointer-events:auto;cursor:pointer}
.panel-readonly .ops-panel summary,.panel-readonly .ops-credit a{pointer-events:auto}
.panel-readonly .readonly-banner .back-to-mine{pointer-events:auto;cursor:pointer}
.back-to-mine{margin-left:auto;display:flex;align-items:center;gap:5px;background:var(--amber);border:0;border-radius:2px;color:#111;font-family:var(--display);font-weight:700;font-size:14px;letter-spacing:.5px;text-transform:uppercase;padding:7px 10px}
.tacops-hidden{display:flex;align-items:center;gap:7px;padding:10px 0;font-size:13px;color:var(--muted2);font-style:italic}

/* lobby */
.lobby-players{display:flex;flex-direction:column;gap:8px}
.lobby-player-row{display:flex;align-items:center;gap:10px;padding:12px 14px;background:var(--panel);border:1px solid var(--line);border-radius:3px;transition:border-color .2s}
.lobby-player-row.joined{border-color:var(--line2)}
.lobby-player-info{flex:1;display:flex;flex-direction:column;gap:3px}
.lobby-player-name{font-family:var(--display);font-weight:700;font-size:19px}
.lobby-player-team{font-size:15px;color:var(--muted)}
.lobby-status-chip{font-size:14px;padding:4px 10px;border-radius:2px;border:1px solid var(--line2);color:var(--muted);white-space:nowrap}
.lobby-status-chip.joined{border-color:var(--teal);color:var(--teal)}
.lobby-status-chip.you{border-color:var(--amber);color:var(--amber)}
.lobby-status-chip.waiting{opacity:.5}
.lobby-kick-btn{background:none;border:1px solid var(--line2);color:var(--muted2);border-radius:2px;padding:6px 9px;cursor:pointer;display:flex;align-items:center;flex-shrink:0;transition:background .15s,color .15s,border-color .15s}
.lobby-kick-btn:hover{background:rgba(214,69,63,.1);color:var(--red);border-color:var(--red)}
.lobby-tacops-section{background:var(--panel);border:1px solid var(--line);border-radius:3px;padding:14px}
.lobby-tacops-head{display:flex;align-items:center;gap:7px;font-family:var(--display);font-weight:700;font-size:18px;letter-spacing:.5px;color:var(--amber);margin-bottom:6px}
.lobby-tacops-note{font-size:15px;color:var(--muted);margin-bottom:10px}
.lobby-start{display:flex;flex-direction:column;gap:10px;align-items:stretch}
.online-error-banner{display:flex;align-items:flex-start;justify-content:space-between;gap:10px;margin:10px 12px 0;padding:9px 12px;background:rgba(214,69,63,.12);border:1px solid var(--red);border-left:3px solid var(--red);border-radius:2px;color:var(--text);font-size:14px;line-height:1.4}
.lobby-wait-note{font-size:15px;color:var(--muted);text-align:center}
.lobby-guest-wait{display:flex;align-items:center;gap:10px;justify-content:center;padding:16px;color:var(--muted);font-size:16px}
.lobby-wait-spinner{width:16px;height:16px;border:2px solid var(--line2);border-top-color:var(--amber);border-radius:50%;animation:spin .8s linear infinite;flex-shrink:0}
@keyframes spin{to{transform:rotate(360deg)}}
`;
