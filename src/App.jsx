import React, { useState, useEffect, useRef } from "react";
import {
  Plus, Minus, Trash2, X, Check, ChevronLeft, ChevronRight,
  Shield, Swords, Skull, Play, RotateCcw, Users, Crosshair, Target,
  Zap, Flag, Pencil, ArrowLeft, Footprints, Package, ScrollText, Copy, Search,
  Square, CheckSquare, Eye, EyeOff,
} from "lucide-react";
import { get, set } from "idb-keyval";
import libraryTeams from "./data/kt24_teams.json";
import tacopsData from "./data/tacops.json";
import archetypesMap from "./data/kt24_archetypes.json";
import compositionRules from "./data/kt_composition_rules.json";

/* ------------------------------------------------------------------ */
/* storage                                                            */
/* ------------------------------------------------------------------ */
const store = {
  async load(key, fallback) {
    try {
      const val = await get(key);
      return val !== undefined ? val : fallback;
    } catch {
      return fallback;
    }
  },
  async save(key, value) {
    try {
      await set(key, value);
    } catch (e) {
      console.error("save failed", e);
    }
  },
};

const uid = () => Math.random().toString(36).slice(2, 9);

const MOD_RX = /([+-]\d+(?:\s*(?:CP|AP|VP|Damage|Wound|Attack|Move|Save|inch)s?)?|\b\d+D\d+|\bD\d+\b|\b[3-6]\+|\b\d+\s*(?:CP|AP|VP)\b|(?:Piercing|Lethal|Blast|Torrent|Devastating|Sustained|Grav)\s+\d+["+]?|\b(?:Heavy|Ceaseless|Balanced|Rending|Stun|Silent|Brutal|Fusillade|Indirect|Limited|Relentless|Psychic|Seek|Reroll|Explosive|No Cover)\b|\[\d+AP\]|\[Free\]|\b\d+"|\bin the first turning point\b|\bmarkers? up to\b|\bone player\b)/gi;
const CAPS_RX = /\b[A-Z]{3,}(?:\s+[A-Z]{2,})*\b/g;

const RULE_GLOSSARY = {
  'heavy':          'Cannot be used if this operative moved this activation, and it cannot move if it used this weapon. Heavy (Dash only) = only a Dash is allowed.',
  'ceaseless':      'Re-roll any of your attack dice results of one result (e.g. all results of 2).',
  'balanced':       'Re-roll one of your attack dice.',
  'rending':        'If you retain any critical successes, you can retain one of your normal successes as a critical success instead.',
  'stun':           'If you retain any critical successes, subtract 1 from the target\'s APL until the end of its next activation.',
  'silent':         'An operative can perform the Shoot action with this weapon while it has a Conceal order.',
  'brutal':         'Your opponent can only block with critical successes.',
  'fusillade':      'This operative performs 2 attack sequences instead of 1 when using this weapon.',
  'indirect':       'Can target operatives not in line of sight, provided they are within range.',
  'limited':        'After using this weapon the stated number of times, the operative no longer has it.',
  'relentless':     'For each normal success you retain, your opponent must discard one of their retained normal saves.',
  'psychic':        'Can only be used by a PSYKER operative.',
  'seek':           'When selecting a valid target, operatives with a Conceal order cannot use terrain for cover.',
  'reroll':         'Re-roll any or all dice in the attack sequence.',
  'explosive':      'After the attack sequence, each operative within 2" of the target suffers 1 hit (no critical hits).',
  'no cover':       'Cover has no effect against this weapon.',
  'piercing':       'For each X Piercing, your opponent must discard X of their retained normal saves.',
  'piercing crits': 'For each critical success you retain, your opponent must discard X of their retained saves.',
  'lethal':         'Your successes equal to or greater than X are critical successes, e.g. Lethal 5+.',
  'blast':          'Every operative within X" of the primary target is also a secondary target (roll separately). Secondary targets are in cover/obscured if the primary was.',
  'torrent':        'Select a primary target, then select any number of other valid targets within X" of it as secondary targets. Roll each sequence separately.',
  'devastating':    'Each retained critical success immediately inflicts X damage on the target. If it starts with a distance (e.g. 1" Devastating X), inflict X damage on that operative and each other operative visible and within that distance.',
  'sustained':      'Each critical success scores X additional normal hits.',
  'grav':           'If the attack roll equals or exceeds the target\'s Save, discard all of their retained saves.',
  'saturate':       'The defender cannot retain cover saves.',
  'hot':            'After use, roll one D6: if the result is less than the weapon\'s Hit stat, inflict damage on this operative equal to the result × 2.',
  'shock':          'The first time you strike with a critical success in each sequence, also discard one of your opponent\'s unresolved normal successes (or a critical success if there are none).',
  'severe':         'If you don\'t retain any critical successes, you can change one of your normal successes to a critical success.',
  'punishing':      'If you retain any critical successes, you can retain one of your fails as a normal success instead of discarding it.',
  'accurate':       'You can retain up to X attack dice as normal successes without rolling them.',
  'range':          'Only operatives within X" of the active operative can be valid targets.',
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

function checkTeamComposition(team) {
  const rules = compositionRules[team.name];
  if (!rules) return [];
  const ops = team.operatives;
  if (!ops || ops.length === 0) return [];

  const violations = [];
  const prefix = team.name.toLowerCase() + " ";
  const norm = (name) => {
    const n = (name || "").toLowerCase().trim();
    return n.startsWith(prefix) ? n.slice(prefix.length) : n;
  };

  // 1. Size
  if (ops.length !== rules.size) {
    violations.push(`${ops.length} operatives (needs ${rules.size})`);
  }

  // 2. Leader
  const leaderOptions = rules.leader?.options
    ? rules.leader.options.map(o => norm(o.name))
    : rules.leader?.name ? [norm(rules.leader.name)] : [];
  if (leaderOptions.length > 0) {
    const hasLeader = ops.some(o => {
      const n = norm(o.name);
      return leaderOptions.some(l => n === l || n.startsWith(l));
    });
    if (!hasLeader) {
      const lName = rules.leader?.name || rules.leader?.options?.map(o => o.name).join(" / ");
      violations.push(`Missing leader: ${lName}`);
    }
  }

  // Count operative name bases (strip variant suffix like "(flamer)")
  const nameCounts = {};
  for (const op of ops) {
    const base = norm(op.name).replace(/\s*\(.*?\)\s*$/, "").trim();
    nameCounts[base] = (nameCounts[base] || 0) + 1;
  }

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
    let count = 0;
    for (const op of ops) {
      for (const w of op.weapons || []) {
        if ((w.name || "").toLowerCase().includes(key)) count++;
      }
    }
    if (count > wl.max) {
      violations.push(`${count}× ${wl.weapon} (max ${wl.max})`);
    }
  }

  return violations;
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
  "Angels Of Death":"IMP-AOD","Battleclade":"IMP-BC","Blades Of Khaine":"AEL-BOK",
  "Blooded":"CHAOS-BLD","Brood Brothers":"TYR-BBRO","Canoptek Circle":"NEC-CAN",
  "Celestian Insidiants":"IMP-CI","Chaos Cult":"CHAOS-CULT","Corsair Voidscarred":"AEL-COR",
  "Death Korps":"IMP-DKK","Deathwatch":"IMP-DW","Elucidian Starstriders":"IMP-ESS",
  "Exaction Squad":"IMP-AES","Farstalker Kinband":"TAU-FSKB","Fellgor Ravagers":"CHAOS-FELL",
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
/* seed data                                                          */
/* ------------------------------------------------------------------ */
const seedTeams = () => [
  {
    id: uid(),
    name: "Example Cadre",
    faction: "Sample roster — edit or delete me",
    cpStart: 4,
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

function Modal({ title, onClose, children, wide }) {
  return (
    <div className="modal-scrim" onClick={onClose}>
      <div className={"modal" + (wide ? " modal-wide" : "")} onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>{title}</h3>
          <button className="icon-btn" onClick={onClose} aria-label="close"><X size={18} /></button>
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
function TeamsView({ teams, setTeams }) {
  const [editing, setEditing] = useState(null);
  const [showLibrary, setShowLibrary] = useState(false);
  const [showRules, setShowRules] = useState(false);

  const addFromLibrary = (libTeam) => {
    const copy = {
      ...libTeam,
      id: uid(),
      killteamId: KT_ID_MAP[libTeam.name] || libTeam.id,
      operatives: libTeam.operatives.map((o) => ({
        ...o, id: uid(),
        weapons: o.weapons.map((w) => ({ ...w, id: uid() })),
      })),
      ploys: libTeam.ploys.map((p) => ({ ...p, id: uid() })),
      equipment: libTeam.equipment.map((e) => ({ ...e, id: uid(), selected: false })),
    };
    setTeams((prev) => [...prev, copy]);
  };

  const addTeam = () => {
    const t = { id: uid(), name: "New Kill Team", faction: "", cpStart: 4, operatives: [], ploys: [], equipment: [] };
    setTeams([...teams, t]);
    setEditing(t.id);
  };

  if (showLibrary) {
    return <LibraryView onAdd={addFromLibrary} onBack={() => setShowLibrary(false)} />;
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

  return (
    <div className="view">
      <div className="view-head">
        <div>
          <div className="eyebrow">Roster</div>
          <h2>Your kill teams</h2>
        </div>
      </div>
      <div className="teams-cta">
        <button className="btn btn-lg btn-amber btn-cta" onClick={() => setShowLibrary(true)}><ScrollText size={20} /> Killteam Library</button>
        <button className={"btn btn-lg btn-amber btn-cta" + (showRules ? " on" : "")} onClick={() => setShowRules(v => !v)}><ScrollText size={20} /> Rules</button>
      </div>

      {showRules && <RulesView />}

      {!showRules && teams.length === 0 && (
        <div className="empty">
          <Users size={28} />
          <p>No teams yet. Add one from the Killteam Library to get started.</p>
          <button className="btn btn-amber" onClick={() => setShowLibrary(true)}><ScrollText size={16} /> Killteam Library</button>
        </div>
      )}

      {!showRules && <div className="team-list">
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
            </button>
            <div className="team-row-meta">
              <span className="chip"><Users size={13} /> {t.operatives.length}</span>
              <span className="chip"><Zap size={13} /> {t.cpStart} CP</span>
              <ChevronRight size={18} className="muted" />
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
  if (KT_ID_MAP[name]) return KT_ID_MAP[name];
  const fuzzy = Object.keys(KT_ID_MAP).find(k => name.includes(k));
  if (fuzzy) return KT_ID_MAP[fuzzy];
  if (killteamId && /^[A-Z]+-/.test(killteamId)) return killteamId;
  return null;
}

function TacOpsViewer({ team }) {
  const [openId, setOpenId] = useState(null);
  const ktId = resolveKtId(team.name, team.killteamId);

  if (!ktId) {
    return (
      <div className="empty">
        <p>No tac ops found for this team.</p>
      </div>
    );
  }

  const archetypes = archetypesMap[ktId] || [];
  const factionOps = tacopsData.factionSpecific.filter(op => op.killteamId === ktId);
  const universalOps = tacopsData.universal.filter(op => archetypes.includes(op.archetype));
  const toggle = (id) => setOpenId(prev => prev === id ? null : id);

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

  const Section = ({ label, ops, universal }) => ops.length === 0 ? null : (
    <div className="tacop-section">
      <div className={"tacop-cat" + (universal ? " tacop-cat-universal" : "")}>{label}</div>
      {ops.map(op => <TacOpCard key={op.id} op={op} />)}
    </div>
  );

  return (
    <div className="stack">
      <Section label="Strategy" ops={factionOps.filter(op => op.category === 'Strategy')} />
      <Section label="Firefight" ops={factionOps.filter(op => op.category === 'Firefight')} />
      {archetypes.map(arch => (
        <Section key={arch} label={arch} ops={universalOps.filter(op => op.archetype === arch)} universal />
      ))}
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
                <div className="op-edit-name">{o.name || "Unnamed"} <span className="role-tag">{o.role}</span></div>
                <div className="statline">
                  <span><b>APL</b> {o.apl}</span>
                  <span><b>MOVE</b> {o.move}"</span>
                  <span><b>SAVE</b> {o.save}+</span>
                  <span><b>W</b> {o.wounds}</span>
                </div>
              </button>
              <button className="icon-btn" onClick={() => {
                const dup = { ...o, id: uid(), name: o.name ? `${o.name} (copy)` : "Copy", weapons: o.weapons.map((w) => ({ ...w, id: uid() })) };
                set({ operatives: [...team.operatives, dup] });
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

      {opEdit && <OperativeEditor op={opEdit} onSave={saveOp} onClose={() => setOpEdit(null)} />}
    </div>
  );
}

function OperativeEditor({ op, onSave, onClose }) {
  const [d, setD] = useState(op);
  const set = (p) => setD({ ...d, ...p });
  const setW = (i, p) => set({ weapons: d.weapons.map((w, j) => (j === i ? { ...w, ...p } : w)) });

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
      {d.weapons.map((w, i) => (
        <div key={w.id} className="weap-row">
          <input className="inp grow" placeholder="Weapon name" value={w.name} onChange={(e) => setW(i, { name: e.target.value })} />
          <input className="inp tiny" placeholder="A" value={w.atk} onChange={(e) => setW(i, { atk: e.target.value })} />
          <input className="inp tiny" placeholder="Hit" value={w.skill} onChange={(e) => setW(i, { skill: e.target.value })} />
          <input className="inp small" placeholder="Dmg" value={w.dmg} onChange={(e) => setW(i, { dmg: e.target.value })} />
          <button className="icon-btn danger" onClick={() => set({ weapons: d.weapons.filter((_, j) => j !== i) })}><X size={15} /></button>
        </div>
      ))}
      <button className="add-row sm" onClick={() => set({ weapons: [...d.weapons, { id: uid(), name: "", atk: "", skill: "", dmg: "" }] })}>
        <Plus size={15} /> Add weapon
      </button>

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
  { name: "FIGHT", ap: 1, plus: "+Only Crit die parry Crit. Target is outside of Control range (1\"). Door: no touch of doorway, target is outside 2\".", no: null },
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
  { name: "Heavy", desc: "Cover and obscure (only one by 1 terrain)." },
  { name: "Light", desc: "Cover only." },
  { name: "Accessible", desc: "1\" for moving through." },
  { name: "Vantage", desc: "2\" lower Engaged: Accurate 1. 4\" lower Engaged: Accurate 2. 2\" lower Concealed & in Light Cover: ignore Cover but retain 1 Crit Sv or 2 Sv. Vantage floor is light cover. Ignore heavy parts for obscuring op on vantage." },
  { name: "Climb", desc: "Within 1\" of climbable terrain. Vertical distance min 2\", can't stop midway or dash." },
  { name: "Drop", desc: "Move complete from terrain, move vertical distance down (first 2\" for free)." },
  { name: "Jump", desc: "Move up to 4\" horizontally and straight, can jump on terrain 1\" higher." },
];

const TP_PHASES = [
  { name: "1. Initiative Phase", color: "var(--amber)", points: ["Roll for ini (no re-roll)", "Use team mods for roll", "Use cards (re-roll supersede)", "If tie, player with no ini wins", "Winner decides who has ini", "Loser gets +/- Turn card"] },
  { name: "2. Strategy Phase", color: "var(--teal)", points: ["Gain 1 CP", "* If no ini get extra 1 CP", "Ready operatives", "Play strategic gambits"] },
  { name: "3. Firefight Phase", color: "var(--red)", points: ["Select ready operative", "Choose order", "Perform actions"] },
];

function AccordionItem({ title, isOpen, onToggle, children }) {
  return (
    <div className="acc-item">
      <button className={"acc-head" + (isOpen ? " open" : "")} onClick={onToggle}>
        <span>{title}</span>
        <ChevronRight size={16} className={"acc-chevron" + (isOpen ? " open" : "")} />
      </button>
      {isOpen && <div className="acc-body">{children}</div>}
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
      <div className="rules-accordion">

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
              ["9. End battle and Determine victor", ["Player with most victory points wins"]],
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
          <div className="rules-note" style={{ marginTop: 6 }}>* Skip phases for Turning Point 1</div>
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
              </div>
            </div>
          </div>
        </AccordionItem>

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
      <div className="lib-detail-head">Composition · {rules.size} operatives</div>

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
            <div className="comp-pool-head">Select {rules.selectionCount} from pool:</div>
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
function LibraryView({ onAdd, onBack }) {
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
      <button className="back" onClick={onBack}><ArrowLeft size={16} /> Your teams</button>
      <div className="view-head">
        <div>
          <div className="eyebrow">Browse</div>
          <h2>All Killteams</h2>
        </div>
        <span className="chip">{filtered.length} / {libraryTeams.length}</span>
      </div>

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
function PlayView({ teams, game, setGame }) {
  if (!game) return <GameSetup teams={teams} setGame={setGame} />;
  return <GameBoard teams={teams} game={game} setGame={setGame} />;
}

function GameSetup({ teams, setGame }) {
  const [players, setPlayers] = useState([
    { id: uid(), name: "Player 1", teamId: teams[0]?.id || "", group: 0 },
    { id: uid(), name: "Player 2", teamId: teams[1]?.id || teams[0]?.id || "", group: 1 },
  ]);

  const update = (id, patch) => setPlayers((ps) => ps.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  const addPlayer = () =>
    setPlayers((ps) => (ps.length >= 6 ? ps : [...ps, { id: uid(), name: `Player ${ps.length + 1}`, teamId: teams[0]?.id || "", group: ps.length % GROUP_COLORS.length }]));
  const removePlayer = (id) => setPlayers((ps) => (ps.length <= 2 ? ps : ps.filter((p) => p.id !== id)));

  const groupsUsed = new Set(players.map((p) => p.group)).size;

  const buildSide = (p) => {
    const t = teams.find((x) => x.id === p.teamId);
    if (!t) return null;
    return {
      id: p.id, name: p.name, group: p.group,
      teamId: t.id, teamName: t.name, faction: t.faction, killteamId: KT_ID_MAP[t.name] || t.killteamId || null,
      cp: t.cpStart, vp: 0, normalKills: 0, smallKills: 0, capturePoints: [false, false, false], usedPloys: [], activePloys: [],
      tacOps: [], scoredTacOps: [],
      ploys: t.ploys, equipment: t.equipment.filter((e) => e.selected),
      ops: t.operatives.map((o) => ({ ...o, cur: o.wounds, activated: false })),
    };
  };

  const canStart = players.length >= 2 && players.every((p) => p.teamId);
  const start = () => {
    if (!canStart) return;
    setGame({
      tp: 1, phase: "initiative",
      sides: players.map(buildSide).filter(Boolean),
      log: [{ id: uid(), tp: 1, phase: "initiative", text: "Battle begins — Initiative Phase.", ts: Date.now() }],
    });
  };

  if (teams.length === 0) {
    return (
      <div className="view">
        <div className="empty">
          <Crosshair size={28} />
          <p>Build at least one kill team first, then come back to start a game.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="view">
      <div className="view-head">
        <div>
          <div className="eyebrow">Deploy</div>
          <h2>Start a battle</h2>
        </div>
        <span className="chip">{players.length} players</span>
      </div>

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
              {teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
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

        <div className="setup-hint">
          {groupsUsed === 1
            ? "Everyone's on the same side — change the colours to split into 1v1, 2v2, 1v1v1…"
            : `${groupsUsed} sides in play. Same colour = allies.`}
        </div>

        <button className="btn btn-amber big" onClick={start} disabled={!canStart}><Play size={18} /> Begin battle</button>
      </div>
    </div>
  );
}

function GameBoard({ teams, game, setGame }) {
  const [active, setActive] = useState(0);
  const [showRules, setShowRules] = useState(false);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [aplBonuses, setAplBonuses] = useState({});
  const log = (text) => setGame((g) => ({ ...g, log: [{ id: uid(), tp: g.tp, phase: g.phase, text, ts: Date.now() }, ...g.log] }));

  const patchSide = (i, fn) => setGame((g) => ({ ...g, sides: g.sides.map((s, j) => (j === i ? fn(s) : s)) }));

  useEffect(() => { setAplBonuses({}); }, [game.tp]);

  const grantApl = (targetId, prevTargetId, delta) => {
    setAplBonuses(prev => {
      const next = { ...prev };
      if (prevTargetId) next[prevTargetId] = (next[prevTargetId] || 0) - delta;
      if (targetId) next[targetId] = (next[targetId] || 0) + delta;
      return next;
    });
  };

  const gameOver = game.tp >= 4 && game.phase === "firefight";

  const advancePhase = () => {
    if (gameOver) return;
    setGame((g) => {
      if (g.phase === "initiative") return { ...g, phase: "strategy" };
      if (g.phase === "strategy") return { ...g, phase: "firefight" };
      if (g.tp >= 4) return g;
      return {
        ...g, tp: g.tp + 1, phase: "strategy",
        sides: g.sides.map((s) => ({ ...s, usedPloys: [], activePloys: [], ops: s.ops.map((o) => ({ ...o, activated: false })) })),
        log: [{ id: uid(), tp: g.tp + 1, phase: "strategy", text: `— Turning Point ${g.tp + 1} —`, ts: Date.now() }, ...g.log],
      };
    });
  };

  const retreatPhase = () => {
    setGame((g) => {
      if (g.phase === "initiative") return g;
      if (g.phase === "firefight") return { ...g, phase: "strategy" };
      if (g.tp <= 1) return { ...g, phase: "initiative" };
      return { ...g, tp: g.tp - 1, phase: "firefight" };
    });
  };

  const canRetreat = !(game.phase === "initiative");

  return (
    <div className="board">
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
                disabled={!canRetreat}
                aria-label="go back one step"
              >
                <ChevronLeft size={36} />
              </button>
              <button className="phase-pill" onClick={advancePhase} disabled={gameOver}>
                <span className={"phase-dot " + game.phase} />
                <span className="phase-name">
                  {game.phase === "initiative" ? "Initiative" : game.phase === "strategy" ? "Strategy" : "Firefight"}
                </span>
                {gameOver
                  ? <span className="phase-next phase-end">Battle over</span>
                  : game.phase === "initiative"
                    ? <span className="phase-next phase-initiative-tip">begin Strategy T1 <ChevronRight size={18} /></span>
                    : <span className="phase-next">tap to advance <ChevronRight size={18} /></span>}
              </button>
              <button className="phase-side-btn" onClick={() => setConfirmEnd(true)} aria-label="end game">
                <RotateCcw size={32} />
              </button>
            </div>
          </div>
        </div>
      </header>

      <div className="side-switch">
        {game.sides.map((s, i) => {
          const totalVp = s.vp + (s.normalKills || 0) + Math.floor((s.smallKills || 0) / 2) + (s.capturePoints || []).filter(Boolean).length;
          return (
            <button key={i} className={"side-tab" + (!showRules && active === i ? " on" : "")} onClick={() => { setShowRules(false); setActive(i); }}
              style={{
                borderBottomColor: !showRules && active === i ? GROUP_COLORS[(s.group ?? 0) % GROUP_COLORS.length] : "transparent",
                background: !showRules && active === i ? GROUP_COLORS[(s.group ?? 0) % GROUP_COLORS.length] + "26" : undefined,
              }}>
              <span className="side-tab-name">
                <span className="ally-dot" style={{ background: GROUP_COLORS[(s.group ?? 0) % GROUP_COLORS.length] }} />
                {s.name}
              </span>
              <span className="side-tab-stats"><Zap size={12} />{s.cp} · <Flag size={12} />{totalVp}</span>
            </button>
          );
        })}
      </div>

      {showRules && <RulesView />}
      {!showRules && <SidePanel
        side={game.sides[active]}
        onCp={(v) => patchSide(active, (s) => ({ ...s, cp: Math.max(0, v) }))}
        onVp={(v) => patchSide(active, (s) => ({ ...s, vp: Math.max(0, v) }))}
        onNormalKills={(v) => patchSide(active, (s) => ({ ...s, normalKills: Math.max(0, Math.min(8, v)) }))}
        onSmallKills={(v) => patchSide(active, (s) => ({ ...s, smallKills: Math.max(0, Math.min(8, v)) }))}
        onCapturePoints={(v) => patchSide(active, (s) => ({ ...s, capturePoints: v }))}
        onOp={(opId, patch) => patchSide(active, (s) => ({ ...s, ops: s.ops.map((o) => (o.id === opId ? { ...o, ...patch } : o)) }))}
        onTogglePloy={(p) => {
          const s = game.sides[active];
          const isActive = (s.activePloys || []).includes(p.id);
          if (!isActive && s.cp < p.cp) { log(`${s.name}: not enough CP for ${p.name}`); return; }
          patchSide(active, (ss) => ({
            ...ss,
            cp: isActive ? ss.cp + p.cp : ss.cp - p.cp,
            activePloys: isActive
              ? (ss.activePloys || []).filter(x => x !== p.id)
              : [...(ss.activePloys || []), p.id],
          }));
          if (!isActive) log(`${s.name} used ${p.name} (−${p.cp} CP)`);
        }}
        onAddTacOp={(op) => patchSide(active, (s) => ({ ...s, tacOps: [...(s.tacOps || []), op] }))}
        onRemoveTacOp={(id) => patchSide(active, (s) => ({ ...s, tacOps: (s.tacOps || []).filter(o => o.id !== id), scoredTacOps: (s.scoredTacOps || []).filter(x => x !== id) }))}
        onScoreTacOp={(id) => patchSide(active, (s) => { const sc = s.scoredTacOps || []; return { ...s, scoredTacOps: sc.includes(id) ? sc.filter(x => x !== id) : [...sc, id] }; })}
        aplBonuses={aplBonuses}
        onAplBonus={grantApl}
        enemyOps={game.sides.filter((_, i) => i !== active).flatMap(s => s.ops)}
        tp={game.tp}
        phase={game.phase}
        showRules={showRules}
        onToggleRules={() => setShowRules((v) => !v)}
        log={log}
      />}

      <GameLog entries={game.log} onClear={() => setGame((g) => ({ ...g, log: [] }))} />

      {confirmEnd && (
        <Modal title="End this battle?" onClose={() => setConfirmEnd(false)}>
          <p className="muted-p">This clears the current game state. Your saved teams aren't affected.</p>
          <div className="modal-actions">
            <button className="btn btn-ghost" onClick={() => setConfirmEnd(false)}>Keep playing</button>
            <button className="btn btn-danger" onClick={() => setGame(null)}>End battle</button>
          </div>
        </Modal>
      )}
    </div>
  );
}

function GameTacOps({ side, onAddTacOp, onRemoveTacOp, onScoreTacOp }) {
  const [picking, setPicking] = useState(false);
  const [openDesc, setOpenDesc] = useState(null);
  const ktId = resolveKtId(side.teamName || '', side.killteamId);
  const selected = side.tacOps || [];
  const scored = side.scoredTacOps || [];
  const archetypes = archetypesMap[ktId] || [];
  const factionOps = ktId ? tacopsData.factionSpecific.filter(op => op.killteamId === ktId) : [];
  const universalOps = tacopsData.universal.filter(op => archetypes.includes(op.archetype));
  const selectedIds = new Set(selected.map(o => o.id));
  const availFaction = factionOps.filter(op => !selectedIds.has(op.id));
  const availUniversal = universalOps.filter(op => !selectedIds.has(op.id));
  const canAdd = selected.length < 3;

  const handlePick = (op) => {
    onAddTacOp(op);
    if (selected.length >= 2) setPicking(false);
  };

  return (
    <div className="game-tacops">
      <div className="game-tacops-head">
        <span className="game-tacops-label">Tac Ops <span className="game-tacops-count">{selected.length}/3</span></span>
        {canAdd && (
          <button className={"game-tacops-add-btn" + (picking ? " active" : "")} onClick={() => setPicking(p => !p)}>
            {picking ? <X size={14} /> : <Plus size={14} />}
          </button>
        )}
      </div>

      {selected.length === 0 && !picking && (
        <div className="game-tacops-empty">Tap + to select up to 3 tac ops for this game</div>
      )}

      {selected.map(op => {
        const isScored = scored.includes(op.id);
        const isOpen = openDesc === op.id;
        return (
          <div key={op.id} className={"game-tacop-row" + (isScored ? " scored" : "")}>
            <div className="game-tacop-main">
              <button className="game-tacop-score" onClick={() => onScoreTacOp(op.id)} title={isScored ? "Mark unscored" : "Mark scored"}>
                {isScored ? <CheckSquare size={16} /> : <Square size={16} />}
              </button>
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
          {availFaction.length > 0 && (
            <>
              <div className="game-tacops-pick-head">Faction</div>
              {availFaction.map(op => (
                <button key={op.id} className="game-tacops-pick-item" onClick={() => handlePick(op)}>{op.name}</button>
              ))}
            </>
          )}
          {availUniversal.length > 0 && (
            <>
              <div className="game-tacops-pick-head universal">Universal</div>
              {availUniversal.map(op => (
                <button key={op.id} className="game-tacops-pick-item" onClick={() => handlePick(op)}>{op.name}</button>
              ))}
            </>
          )}
          {availFaction.length === 0 && availUniversal.length === 0 && (
            <div className="game-tacops-empty">No more available tac ops</div>
          )}
        </div>
      )}
    </div>
  );
}

function SidePanel({ side, onCp, onVp, onNormalKills, onSmallKills, onCapturePoints, onOp, onTogglePloy, onAddTacOp, onRemoveTacOp, onScoreTacOp, aplBonuses, onAplBonus, enemyOps, tp, phase, showRules, onToggleRules, log }) {

  const normalKills = side.normalKills || 0;
  const smallKills = side.smallKills || 0;
  const capturePoints = side.capturePoints || [false, false, false];
  const killVp = normalKills + Math.floor(smallKills / 2);
  const captureVp = capturePoints.filter(Boolean).length;
  const totalVp = side.vp + killVp + captureVp;

  return (
    <div className="panel">
      <div className="side-head">
        <span className="ally-dot lg" style={{ background: GROUP_COLORS[(side.group ?? 0) % GROUP_COLORS.length] }} />
        <div className="side-head-text">
          <div className="side-head-name">{side.name}</div>
          <div className="side-head-team">{side.teamName || side.faction}</div>
        </div>
      </div>

      {/* Command + Kills + Victory */}
      <div className="resources">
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
          <span>CMD<br />Re-roll</span>
        </button>

        <div className="res-block kills-combo">
          <div className="kills-section">
            <div className="res-lbl kills-lbl-normal"><Skull size={18} /> Kills <span className="kills-rate">1=1VP</span></div>
            <div className="kills-section-row">
              <div className="kill-pips">
                {Array.from({ length: 8 }).map((_, i) => (
                  <button
                    key={i}
                    className={"kill-pip kill-pip-normal" + (i < normalKills ? " on" : "")}
                    onClick={() => onNormalKills(i < normalKills ? i : i + 1)}
                    aria-label={`normal kill ${i + 1}`}
                  />
                ))}
              </div>
              {normalKills > 0 && <div className="kill-vp kill-vp-normal">+{normalKills}</div>}
            </div>
          </div>
          <div className="kills-divider" />
          <div className="kills-section">
            <div className="res-lbl kills-lbl-small"><Skull size={18} /> Small <span className="kills-rate">2=1VP</span></div>
            <div className="kills-section-row">
              <div className="kill-pips">
                {Array.from({ length: 8 }).map((_, i) => (
                  <button
                    key={i}
                    className={"kill-pip kill-pip-small" + (i < smallKills ? " on" : "")}
                    onClick={() => onSmallKills(i < smallKills ? i : i + 1)}
                    aria-label={`small kill ${i + 1}`}
                  />
                ))}
              </div>
              {smallKills > 0 && <div className="kill-vp kill-vp-small">+{Math.floor(smallKills / 2)}</div>}
            </div>
          </div>
        </div>

        <div className="res-block capture-block amber">
          <div className="res-lbl"><Crosshair size={18} /> Capture Points</div>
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
          {captureVp > 0 && <div className="capture-vp">+{captureVp} VP</div>}
        </div>

        <div className="res-block amber">
          <div className="res-lbl"><Flag size={18} /> Victory Points</div>
          <div className="vp-total">{totalVp}</div>
        </div>

        <button className={"res-block rules-inline-btn" + (showRules ? " on" : "")} onClick={onToggleRules}>
          <ScrollText size={26} />
          <span>Rules</span>
        </button>
      </div>

      {side.ploys.length > 0 && (() => {
        const stratPloys = side.ploys.filter((p) => p.type === "strategy");
        const ffPloys = side.ploys.filter((p) => p.type === "firefight");
        const isStrategy = phase === "strategy";
        const activePloys = side.activePloys || [];
        const PloyRow = ({ p, locked }) => {
          const isActive = activePloys.includes(p.id);
          return (
            <div className={"ploy-row " + p.type + (locked ? " phase-locked" : "") + (isActive ? " ploy-active" : "")}>
              <button className="ploy-body" onClick={() => !locked && onTogglePloy(p)}>
                <div className="ploy-info">
                  <span className="ploy-name">{shl(p.name)}</span>
                  {p.text && <span className="ploy-desc">{highlightMods(p.text)}</span>}
                </div>
                <span className="ploy-cost">{p.cp}CP</span>
              </button>
            </div>
          );
        };
        return (
          <>
            <div className="ploy-list">
              {stratPloys.length > 0 && <>
                <div className="ploy-section-head strategy">Strategic Ploys</div>
                {stratPloys.map((p) => <PloyRow key={p.id} p={p} locked={false} />)}
              </>}
              {ffPloys.length > 0 && <>
                <div className="ploy-section-head firefight">Firefight Ploys</div>
                {ffPloys.map((p) => <PloyRow key={p.id} p={p} locked={isStrategy} />)}
              </>}
            </div>

            {side.equipment.length > 0 && (
              <div className="ploy-equip-row">
                <div className="ploy-section-head equip-head"><Package size={12} /> Equipment</div>
                <div className="equip-inline">
                  {side.equipment.map((e) => (
                    <div key={e.id} className="equip-item"><b>{e.name}</b>{e.text && <span>{highlightMods(e.text)}</span>}</div>
                  ))}
                </div>
              </div>
            )}
          </>
        );
      })()}

      <GameTacOps side={side} onAddTacOp={onAddTacOp} onRemoveTacOp={onRemoveTacOp} onScoreTacOp={onScoreTacOp} />

      <div className="op-grid">
        {side.ops.map((o) => {
          const activatedOp = side.ops.find((x) => {
            const xStatus = x.status || (x.activated ? "activated" : "ready");
            const xDown = x.cur <= 0 || xStatus === "unalived";
            return x.id !== o.id && xStatus === "activated" && !xDown;
          });
          return (
            <OperativeCard key={o.id} op={o}
              cp={side.cp}
              onCp={onCp}
              tp={tp}
              aplBonus={aplBonuses[o.id] || 0}
              friendlyOps={side.ops.filter(x => x.id !== o.id)}
              enemyOps={enemyOps}
              onAplBonus={onAplBonus}
              activatedOpName={activatedOp ? activatedOp.name : null}
              onChange={(patch) => onOp(o.id, patch)}
              onLog={(t) => log(`${side.name} · ${o.name}: ${t}`)} />
          );
        })}
      </div>
    </div>
  );
}

const APL_GRANT_RX = /add 1 to (its|that operative's) APL stat/i;
const APL_DEBUFF_RX = /subtract 1 from (its|that operative's) APL stat/i;

function OperativeCard({ op, onChange, onLog, activatedOpName, cp, onCp, tp, aplBonus, friendlyOps, enemyOps, onAplBonus }) {
  const [activationError, setActivationError] = useState(false);
  const [openAbilities, setOpenAbilities] = useState(new Set());
  const [usedAbilities, setUsedAbilities] = useState(new Set());
  const [usedActions, setUsedActions] = useState(new Set());
  const [abilityGrants, setAbilityGrants] = useState({});

  useEffect(() => { setUsedAbilities(new Set()); setUsedActions(new Set()); setAbilityGrants({}); }, [tp]);

  const toggleAbilityUse = (e, i) => {
    e.stopPropagation();
    const isUsed = usedAbilities.has(i);
    setUsedAbilities(prev => { const n = new Set(prev); isUsed ? n.delete(i) : n.add(i); return n; });
    if (onCp) onCp(isUsed ? cp + 1 : Math.max(0, cp - 1));
  };

  const toggleAction = (name) => {
    setUsedActions(prev => { const n = new Set(prev); n.has(name) ? n.delete(name) : n.add(name); return n; });
  };

  const displayApl = Math.max(0, (op.apl || 0) + (aplBonus || 0) - usedAbilities.size - usedActions.size);

  const wounds = op.wounds || 1;
  const half = Math.ceil(wounds / 2);
  const healthDown = op.cur <= 0;
  const injured = !healthDown && op.cur <= Math.floor(wounds / 2);
  const ratio = op.cur / op.wounds;
  const barColor = healthDown ? "var(--down)" : injured ? "var(--red)" : ratio > 0.66 ? "var(--green)" : "var(--amber)";

  const status = op.status || (op.activated ? "activated" : "ready");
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
    if (s === "activated" && activatedOpName) {
      setActivationError(true);
      setTimeout(() => setActivationError(false), 3500);
      return;
    }
    setActivationError(false);
    const patch = { status: s, activated: s === "activated" };
    if ((s === "ready" || s === "activated") && healthDown) patch.cur = 1;
    onChange(patch);
    onLog(s);
  };

  const cardClass = "op-card" +
    (down ? " down" : injured ? " injured" : "") +
    (status === "activated" && !down ? " activated" : "") +
    (status === "unalived" ? " unalived" : "");

  const abilities = (op.abilities && op.abilities.length > 0)
    ? op.abilities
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
    <div className={cardClass}>
      <div className="op-id">
        <div className="op-name">{shl(op.name)}</div>
        <div className="op-role">{op.role}</div>
        <div className="status-btns">
          <button className={"status-btn ready" + (status === "ready" && !down ? " on" : "")} onClick={() => setStatus("ready")}>Ready</button>
          <button className={"status-btn activated" + (status === "activated" && !down ? " on" : "")} onClick={() => setStatus("activated")}>Activated</button>
          <button className={"status-btn unalived" + (status === "unalived" || healthDown ? " on" : "")} onClick={() => setStatus("unalived")}>Un-alived</button>
          <span className="order-sep" />
          <button className={"status-btn order-conceal" + (op.order === "conceal" ? " on" : "")} onClick={() => onChange({ order: op.order === "conceal" ? null : "conceal" })}><Eye size={12} /> Conceal</button>
          <button className={"status-btn order-engage" + (op.order === "engage" ? " on" : "")} onClick={() => onChange({ order: op.order === "engage" ? null : "engage" })}><Crosshair size={12} /> Engage</button>
        </div>
        {activationError && (
          <div className="activation-error">{activatedOpName} is already activated — deselect them first.</div>
        )}
        <div className="op-stats">
          <span><Zap size={24} className="stat-icon" /><span className={"stat-val" + (displayApl < (op.apl || 0) ? " stat-depleted" : "")}>{displayApl}</span><span className="stat-lbl">APL</span></span>
          <span><Footprints size={24} className="stat-icon" /><span className="stat-val">{op.move}"{injured ? <em className="pen">−2</em> : ""}</span><span className="stat-lbl">Move</span></span>
          <span><Shield size={24} className="stat-icon" /><span className="stat-val">{op.save}+</span><span className="stat-lbl">Save</span></span>
        </div>
      </div>

      <div className="op-content">
        <div className="action-btns">
          {["Move", "Dash", "Reposition", "Shoot", "Fight"].map(a => (
            <button key={a} className={"action-btn" + (usedActions.has(a) ? " used" : "")} onClick={() => toggleAction(a)} disabled={displayApl === 0 && !usedActions.has(a)}>{a}</button>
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

        {op.weapons.length > 0 && (
          <div className="op-weapons">
            {op.weapons.map((w) => {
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
                      <span className="weap-stat-val">{w.atk}d6</span>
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
                {w.rules && (
                  <div className="weap-rules">
                    {w.rules.split(',').map((r, ri) => {
                      const tag = r.trim();
                      const gk = findWeapRuleKey(tag);
                      return gk ? (
                        <span key={ri} className="weap-rule-tag weap-rule-tag--tip"
                          onClick={e => { e.stopPropagation(); _setRuleTooltip({ name: tag, text: RULE_GLOSSARY[gk], rect: e.currentTarget.getBoundingClientRect() }); }}>
                          {tag}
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
                      className={"ability-use-btn" + (usedAbilities.has(i) ? " used" : "")}
                      onClick={(e) => toggleAbilityUse(e, i)}
                      disabled={displayApl === 0 && !usedAbilities.has(i)}
                      title={usedAbilities.has(i) ? "Restore 1 CP" : "Spend 1 CP"}
                    >
                      {usedAbilities.has(i) ? <X size={13} /> : null}
                    </button>
                  )}
                  <button
                    className={"op-ability-btn" + (effectiveOpen.has(i) ? " open" : "")}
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
                {effectiveOpen.has(i) && (APL_GRANT_RX.test(a.text || '') || APL_DEBUFF_RX.test(a.text || '')) && (() => {
                  const isGrant = APL_GRANT_RX.test(a.text || '');
                  const targets = isGrant ? (friendlyOps || []) : (enemyOps || []);
                  const delta = isGrant ? 1 : -1;
                  return (
                    <div className="apl-target-row">
                      <span className="apl-target-lbl">{isGrant ? '+1 APL →' : '−1 APL →'}</span>
                      <select className="apl-target-select" value={abilityGrants[i] || ''}
                        onChange={(e) => {
                          const newId = e.target.value || null;
                          const prevId = abilityGrants[i] || null;
                          if (onAplBonus) onAplBonus(newId, prevId, delta);
                          setAbilityGrants(prev => ({ ...prev, [i]: newId }));
                        }}>
                        <option value="">— select target —</option>
                        {targets.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
                      </select>
                    </div>
                  );
                })()}
              </div>
            ))}
          </div>
        )}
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
  const left = Math.min(rect.left, window.innerWidth - 290);
  const below = rect.bottom + 8;
  const above = rect.top - 8;
  const flipUp = below + 150 > window.innerHeight;
  const style = flipUp
    ? { left, bottom: window.innerHeight - above, top: 'auto' }
    : { left, top: below };
  return (
    <>
      <div className="rule-tip-scrim" onClick={onClose} />
      <div className="rule-tip-popup" style={style}>
        <div className="rule-tip-name">{name}</div>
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

function migrateWeaponFields(teams) {
  return teams.map((team) => {
    const lib = libraryTeams.find((l) => l.name === team.name)
      || libraryTeams.find((l) => team.name.includes(l.name));
    return {
      ...team,
      killteamId: resolveKtId(team.name, team.killteamId) || (lib && lib.id) || team.killteamId,
      operatives: lib ? team.operatives.map((op) =>
        patchOpWeapons(op, lib.operatives.find((lo) => lo.name === op.name))
      ) : team.operatives,
    };
  });
}

function migrateGameWeaponFields(g) {
  if (!g || !g.sides) return g;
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
        killteamId: KT_ID_MAP[patched.teamName] || patched.killteamId || null,
      };
    }),
  };
}

export default function App() {
  const [view, setView] = useState("teams");
  const [teams, setTeams] = useState([]);
  const [game, setGame] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [ruleTooltip, setRuleTooltip] = useState(null);
  const firstSave = useRef(true);
  const searchIdxRef = useRef(0);
  searchQ = searchQuery;
  _setRuleTooltip = setRuleTooltip;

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
    (async () => {
      const t = await store.load("kt:teams", null);
      const g = await store.load("kt:game", null);
      setTeams(migrateWeaponFields(t || []));
      setGame(g ? migrateGameWeaponFields(g) : g);
      if (g) setView("play");
      setLoaded(true);
    })();
  }, []);

  useEffect(() => { if (loaded) store.save("kt:teams", teams); }, [teams, loaded]);
  useEffect(() => {
    if (!loaded) return;
    if (firstSave.current) { firstSave.current = false; return; }
    store.save("kt:game", game);
  }, [game, loaded]);

  if (!loaded) return <div className="boot"><div className="boot-mark">KT</div><span>Loading cogitator…</span></div>;

  return (
    <div className="app">
      <style>{CSS}</style>
      <header className="topbar">
        <span className="topbar-brand">KT</span>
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
      </header>
      <div className="app-scroll">
        {view === "teams" && <TeamsView teams={teams} setTeams={setTeams} />}
        {view === "play" && <PlayView teams={teams} game={game} setGame={setGame} />}
      </div>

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
  --amber:#e9a23b; --amber-dim:#7a5a22;
  --red:#d6453f; --green:#5fae6e; --down:#4a525c; --teal:#46a7bd;
  --gold:#d4b84a;
  --display:'Saira Condensed',sans-serif; --body:'Inter',system-ui,sans-serif; --mono:'JetBrains Mono',monospace;
}
*{box-sizing:border-box;margin:0;padding:0}
.app{position:fixed;inset:0;display:flex;flex-direction:column;background:var(--bg);color:var(--text);font-family:var(--body);font-size:18px;-webkit-font-smoothing:antialiased}
.app-scroll{flex:1;overflow-y:auto;overflow-x:hidden;padding-bottom:12px}
.boot{position:fixed;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;background:var(--bg);color:var(--muted);font-family:var(--body)}
.boot-mark{width:54px;height:54px;border:2px solid var(--amber);color:var(--amber);display:flex;align-items:center;justify-content:center;font-family:var(--display);font-weight:700;font-size:26px;letter-spacing:1px}

/* topbar + search */
.topbar{display:flex;align-items:center;justify-content:space-between;padding:7px 12px;border-bottom:1px solid var(--line);background:var(--bg2);flex-shrink:0;gap:12px}
.topbar-brand{font-family:var(--display);font-weight:700;font-size:17px;color:var(--amber);letter-spacing:2px;flex-shrink:0}
.topbar-search{display:flex;align-items:center;gap:6px;background:var(--panel);border:1px solid var(--line2);border-radius:3px;padding:5px 9px;flex:1;max-width:260px;margin-left:auto}
.search-icon{color:var(--muted2);flex-shrink:0}
.search-input{background:none;border:none;color:var(--text);font-family:var(--body);font-size:14px;flex:1;outline:none;min-width:0}
.search-input::placeholder{color:var(--muted2)}
.search-clear{background:none;border:none;color:var(--muted2);cursor:pointer;display:flex;align-items:center;padding:0;flex-shrink:0}
.search-clear:hover{color:var(--text)}
.search-count{background:none;border:none;font-family:var(--mono);font-size:11px;color:var(--teal);cursor:pointer;padding:0;flex-shrink:0;white-space:nowrap}
.search-count:hover{color:var(--text)}
.search-hl{background:rgba(233,162,59,.35);color:var(--text);border-radius:2px;padding:0 1px;font-weight:700;outline:1px solid rgba(233,162,59,.5)}
.search-hl-active{background:var(--amber)!important;color:#111!important;outline:2px solid var(--amber)!important}

/* tab bar */
.tabbar{display:flex;border-top:2px solid var(--line);background:var(--bg2)}
.tab{flex:1;position:relative;background:none;border:none;color:var(--muted);padding:9px 0 7px;display:flex;flex-direction:column;align-items:center;gap:3px;font-family:var(--display);font-size:14px;font-weight:600;letter-spacing:1.5px;text-transform:uppercase;cursor:pointer;border-top:3px solid transparent;transition:color .15s,border-color .15s,background .15s}
.tab.on{color:var(--amber);border-top-color:var(--amber);background:rgba(233,162,59,.07)}
.tab-live{position:absolute;top:7px;right:calc(50% - 26px);width:7px;height:7px;border-radius:50%;background:var(--red);box-shadow:0 0 8px var(--red)}

/* generic views */
.view{padding:18px 16px 8px}
.view-head{display:flex;justify-content:space-between;align-items:flex-end;margin-bottom:18px;gap:10px}
.eyebrow{font-family:var(--display);font-size:13px;letter-spacing:3px;text-transform:uppercase;color:var(--amber);font-weight:600}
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

.card-soft{background:var(--panel);border:1px solid var(--line);padding:10px;border-radius:2px;display:flex;flex-direction:column;gap:8px}
.equip-card{opacity:.55;transition:opacity .15s,border-color .15s}
.equip-card.equip-selected{opacity:1;border-color:var(--amber-dim)}
.equip-check{width:28px;height:28px;min-width:28px;background:var(--bg);border:1px solid var(--line2);border-radius:2px;cursor:pointer;display:flex;align-items:center;justify-content:center;padding:0;color:var(--text);flex-shrink:0}
.equip-check.on{background:var(--amber);border-color:var(--amber);color:#fff}

/* inputs */
.inp{width:100%;background:var(--bg2);border:1px solid var(--line);color:var(--text);padding:8px 10px;font-family:var(--body);font-size:16px;outline:none;border-radius:2px}
.inp:focus{border-color:var(--amber)}
.inp.tiny{width:46px;text-align:center;padding:8px 4px} .inp.small{width:64px;padding:8px 6px} .inp.grow{flex:1}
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
.modal-head{display:flex;align-items:center;justify-content:space-between;padding:15px 16px;border-bottom:1px solid var(--line);position:sticky;top:0;background:var(--bg2)}
.modal-head h3{font-family:var(--display);font-weight:700;font-size:21px;letter-spacing:.5px}
.modal-body{padding:16px}
.modal-actions{display:flex;gap:8px;justify-content:flex-end;margin-top:16px}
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
.phase-side-btn:hover:not(:disabled){background:rgba(233,162,59,.12);color:var(--amber)}
.phase-side-btn:disabled{opacity:.25;cursor:not-allowed}
.tp-num{font-family:var(--display);font-weight:700;font-size:72px;color:var(--amber);line-height:1;text-align:center}

.phase-pill{flex:1;display:flex;align-items:center;justify-content:center;gap:14px;background:var(--bg);border:1px solid var(--line2);padding:12px 28px;cursor:pointer;border-radius:3px;color:var(--text)}
.phase-pill:disabled{cursor:default}
.phase-dot{width:28px;height:28px;border-radius:50%;flex-shrink:0}
.phase-dot.initiative{background:var(--amber);box-shadow:0 0 14px var(--amber)}
.phase-dot.strategy{background:var(--teal);box-shadow:0 0 14px var(--teal)}
.phase-dot.firefight{background:var(--red);box-shadow:0 0 14px var(--red)}
.phase-initiative-tip{display:flex;align-items:center;gap:4px;font-size:20px;color:var(--amber);text-transform:uppercase;letter-spacing:1px}
.phase-name{font-family:var(--display);font-weight:700;font-size:90px;letter-spacing:2px;text-transform:uppercase;line-height:1}
.phase-next{display:flex;align-items:center;gap:4px;font-size:20px;color:var(--muted2);text-transform:uppercase;letter-spacing:1px}
.phase-end{color:var(--amber)}

.side-switch{display:flex;gap:0;border-bottom:1px solid var(--line);overflow-x:auto}
.side-tab{flex:1;min-width:130px;background:var(--bg2);border:none;border-bottom:3px solid transparent;padding:9px 10px;cursor:pointer;display:flex;flex-direction:column;gap:2px;align-items:center;flex-shrink:0;color:var(--muted);transition:background .15s}
.side-tab.on{color:var(--text)}
.side-tab-name{display:flex;align-items:center;justify-content:center;font-family:var(--display);font-weight:600;font-size:19px;letter-spacing:.3px;color:var(--text);text-align:center}
.side-tab-stats{display:flex;align-items:center;gap:4px;font-family:var(--mono);font-size:16px;color:var(--muted)}

.side-head{display:flex;align-items:stretch;justify-content:center;gap:9px;margin-bottom:12px;padding-bottom:11px;border-bottom:1px solid var(--line)}
.side-head-text{display:flex;flex-direction:column;justify-content:center}
.side-head-name{font-family:var(--display);font-weight:700;font-size:23px;letter-spacing:.4px;line-height:1;text-align:center}
.side-head-team{font-size:16px;color:var(--muted);text-transform:uppercase;letter-spacing:1px;margin-top:3px;text-align:center}

.panel{padding:14px}
.resources{display:flex;gap:8px;margin-bottom:8px;align-items:stretch;justify-content:center}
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

/* ploys */
.ploy-list{display:flex;flex-direction:column;gap:3px;margin-bottom:12px}
.ploy-section-head{font-family:var(--display);font-size:13px;letter-spacing:2px;text-transform:uppercase;font-weight:700;padding:7px 0 4px;border-bottom:1px solid var(--line);margin-bottom:2px}
.ploy-section-head:first-child{padding-top:0}
.ploy-section-head.strategy{color:var(--teal)}
.ploy-section-head.firefight{color:var(--red)}
.ploy-row{display:flex;align-items:flex-start;gap:7px}
.ploy-row.phase-locked{opacity:.3;pointer-events:none}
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

.ploy-equip-row{margin-top:4px}
.equip-head{color:var(--amber) !important}
.equip-inline{display:flex;flex-direction:column;gap:5px;margin-top:6px}
.equip-item{background:var(--bg2);border:1px solid var(--line);padding:8px 10px;border-radius:2px;font-size:15px;display:flex;flex-direction:column;gap:2px}
.equip-item b{font-family:var(--display);letter-spacing:.3px;color:var(--amber)}
.equip-item span{color:var(--muted)}

/* operative card */
.op-grid{display:flex;flex-direction:column;gap:10px}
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
.status-btn.activated.on{background:var(--amber);border-color:var(--amber);color:#fff}
.status-btn.unalived.on{background:var(--down);border-color:var(--down);color:#fff}
.order-sep{width:1px;height:22px;background:var(--line2);flex-shrink:0;margin:0 2px}
.status-btn.order-conceal.on{background:rgba(86,180,211,.25);border-color:var(--teal);color:var(--teal)}
.status-btn.order-engage.on{background:rgba(233,162,59,.2);border-color:var(--amber);color:var(--amber)}
.op-stats{display:flex;gap:14px;margin-top:6px;font-family:var(--mono)}
.op-stats span{display:flex;align-items:flex-end;gap:4px}
.stat-val{font-size:18px;font-weight:700;color:var(--text)}
.stat-icon{color:var(--gold);flex-shrink:0}
.stat-lbl{font-size:11px;color:var(--muted2);text-transform:uppercase;letter-spacing:1px;margin-left:2px;align-self:flex-end;padding-bottom:1px}
.op-content{margin-top:10px}
.op-notes{margin-top:8px}
.op-note-para{font-size:14px;color:#b0b8c4;line-height:1.5;font-style:italic;margin-bottom:8px}
.op-note-para:last-child{margin-bottom:0}
.pen{font-style:normal;color:var(--red);font-size:14px;margin-left:1px}
.activation-error{color:var(--red);font-size:15px;font-weight:600;margin-top:5px;line-height:1.3}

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
.op-ability-btn:hover{background:rgba(233,162,59,.07)}
.op-ability-btn.open{background:rgba(233,162,59,.07)}
.ability-cost{color:var(--gold);font-size:13px;font-family:var(--mono);flex-shrink:0}
.ability-name-btn{color:var(--amber);flex:1}
.ability-chevron{color:var(--muted2);flex-shrink:0;transition:transform .15s}
.ability-chevron.open{transform:rotate(90deg)}
.op-ability-body{font-size:14px;color:var(--muted);line-height:1.55;padding:4px 6px 6px 22px}
.vp-total{font-family:var(--display);font-size:36px;font-weight:700;color:var(--amber);line-height:1;text-align:center}

/* log */
.log-drawer{margin-top:auto;border-top:1px solid var(--line);background:var(--bg2)}
.log-handle{width:100%;display:flex;align-items:center;gap:8px;background:none;border:none;color:var(--muted);padding:11px 16px;font-family:var(--display);font-weight:600;letter-spacing:1.5px;text-transform:uppercase;font-size:16px;cursor:pointer}
.log-count{background:var(--panel2);border:1px solid var(--line);font-family:var(--mono);font-size:15px;padding:0 6px;border-radius:2px}
.log-caret{margin-left:auto}
.log-body{max-height:200px;overflow-y:auto;padding:0 16px 14px}
.log-actions{display:flex;justify-content:flex-end;padding:2px 0 8px}
.link-btn{background:none;border:none;color:var(--muted);font-size:16px;cursor:pointer;text-decoration:underline}
.log-empty{color:var(--muted2);font-size:17px;padding:6px 0}
.log-line{display:flex;gap:9px;padding:5px 0;border-bottom:1px solid var(--line);font-size:17px}
.log-tp{font-family:var(--mono);font-size:15px;color:var(--amber);flex-shrink:0;padding-top:1px}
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
.rules-muted{color:var(--muted);font-weight:400;font-size:15px}
.rules-block{background:var(--panel);border:1px solid var(--line);border-radius:2px;padding:8px 10px;display:flex;flex-direction:column;gap:3px}
.rules-sub{font-family:var(--display);font-weight:600;font-size:19px;color:var(--text)}
.rules-steps{display:flex;flex-direction:column;gap:5px}
.rules-step{background:var(--panel);border:1px solid var(--line);border-left:3px solid var(--amber);padding:7px 10px;border-radius:2px}
.rules-step-title{font-family:var(--display);font-weight:600;font-size:19px;letter-spacing:.3px;margin-bottom:2px}
.rules-step-pt{font-size:18px;color:var(--muted);line-height:1.4}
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
.rules-special-desc{font-size:17px;color:var(--muted);line-height:1.4}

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
.rule-tip-popup{position:fixed;z-index:91;background:var(--bg2);border:1px solid var(--amber-dim);border-left:3px solid var(--amber);border-radius:3px;padding:10px 13px;max-width:270px;box-shadow:0 6px 24px rgba(0,0,0,.6);pointer-events:none}
.rule-tip-name{font-family:var(--display);font-weight:700;font-size:14px;color:var(--amber);text-transform:uppercase;letter-spacing:.5px;margin-bottom:5px}
.rule-tip-desc{font-size:14px;color:var(--text);line-height:1.5}

/* apl target selector */
.apl-target-row{display:flex;align-items:center;gap:8px;padding:6px 8px;background:rgba(212,184,74,.05);border-top:1px solid var(--line)}
.apl-target-lbl{font-family:var(--mono);font-size:12px;font-weight:700;color:var(--gold);white-space:nowrap;flex-shrink:0}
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
.teams-cta{display:flex;gap:12px;justify-content:center;padding:20px 16px 8px}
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
.tacop-body{padding:10px 12px;font-size:14px;line-height:1.6;color:var(--muted);border-top:1px solid var(--line);display:flex;flex-direction:column;gap:6px}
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
.game-tacop-desc{padding:8px 12px 10px 38px;font-size:13px;line-height:1.6;color:var(--muted);border-top:1px solid var(--line);display:flex;flex-direction:column;gap:4px}
.game-tacop-desc p{margin:0}
.game-tacop-desc ul{padding-left:16px;display:flex;flex-direction:column;gap:3px}
.game-tacop-desc strong{color:var(--text);font-weight:600}
.game-tacops-picker{border-top:1px solid var(--line);background:var(--bg);max-height:240px;overflow-y:auto}
.game-tacops-pick-head{font-size:11px;font-family:var(--display);letter-spacing:1.5px;text-transform:uppercase;color:var(--amber);padding:6px 12px 2px;font-weight:700}
.game-tacops-pick-head.universal{color:var(--teal)}
.game-tacops-pick-item{display:block;width:100%;background:none;border:none;border-bottom:1px solid var(--line);text-align:left;padding:9px 14px;font-size:14px;color:var(--text);cursor:pointer}
.game-tacops-pick-item:hover{background:var(--panel2);color:var(--amber)}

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

  /* bigger touch targets for status buttons */
  .status-btn{font-size:14px;padding:8px 11px}

  /* kill pips a little bigger for fingers */
  .kill-pip{width:30px;height:30px}

  /* panel padding tighter */
  .panel{padding:10px}

  /* topbar */
  .topbar{padding:5px 8px;gap:8px}
  .topbar-brand{font-size:16px}

  /* side tabs */
  .side-tab{min-width:100px;padding:8px 6px;border-bottom-width:3px}
  .side-tab-name{font-size:14px}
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
}
`;
