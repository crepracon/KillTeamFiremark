import React, { useState, useEffect, useRef } from "react";
import {
  Plus, Minus, Trash2, X, Check, ChevronLeft, ChevronRight,
  Shield, Swords, Skull, Play, RotateCcw, Users, Crosshair,
  Zap, Flag, Pencil, ArrowLeft, Footprints, Package, ScrollText,
} from "lucide-react";

/* ------------------------------------------------------------------ */
/* storage                                                            */
/* ------------------------------------------------------------------ */
const store = {
  async load(key, fallback) {
    try {
      const r = await window.storage.get(key, false);
      return r ? JSON.parse(r.value) : fallback;
    } catch {
      return fallback;
    }
  },
  async save(key, value) {
    try {
      await window.storage.set(key, JSON.stringify(value), false);
    } catch (e) {
      console.error("save failed", e);
    }
  },
};

const uid = () => Math.random().toString(36).slice(2, 9);

// alliance colours for multiplayer / team games (2v2, 1v1v1, etc.)
const GROUP_COLORS = ["#e9a23b", "#46a7bd", "#d6453f", "#5fae6e", "#a87bd6", "#d68a46"];

/* ------------------------------------------------------------------ */
/* seed data — generic illustrative example, not GW content           */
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
      { id: uid(), name: "Ammo Cache", text: "Illustrative equipment entry." },
      { id: uid(), name: "Barricade", text: "Illustrative equipment entry." },
    ],
  },
];

/* ------------------------------------------------------------------ */
/* small shared bits                                                  */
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
/* TEAMS — roster builder                                             */
/* ------------------------------------------------------------------ */
function TeamsView({ teams, setTeams }) {
  const [editing, setEditing] = useState(null); // team id

  const addTeam = () => {
    const t = { id: uid(), name: "New Kill Team", faction: "", cpStart: 4, operatives: [], ploys: [], equipment: [] };
    setTeams([...teams, t]);
    setEditing(t.id);
  };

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
        <button className="btn btn-amber" onClick={addTeam}><Plus size={16} /> New team</button>
      </div>

      {teams.length === 0 && (
        <div className="empty">
          <Users size={28} />
          <p>No teams yet. Build one, then take it into a game.</p>
          <button className="btn btn-amber" onClick={addTeam}><Plus size={16} /> New team</button>
        </div>
      )}

      <div className="team-list">
        {teams.map((t) => (
          <button key={t.id} className="team-row" onClick={() => setEditing(t.id)}>
            <div className="team-row-main">
              <div className="team-row-name">{t.name}</div>
              <div className="team-row-sub">{t.faction || "No faction set"}</div>
            </div>
            <div className="team-row-meta">
              <span className="chip"><Users size={13} /> {t.operatives.length}</span>
              <span className="chip"><Zap size={13} /> {t.cpStart} CP</span>
              <ChevronRight size={18} className="muted" />
            </div>
          </button>
        ))}
      </div>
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
        {[["ops", "Operatives"], ["ploys", "Ploys"], ["equip", "Equipment"]].map(([k, l]) => (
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

      {tab === "ploys" && (
        <PloyEditor team={team} set={set} />
      )}

      {tab === "equip" && (
        <EquipEditor team={team} set={set} />
      )}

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
            <select className="inp small" value={p.type}
              onChange={(e) => set({ ploys: team.ploys.map((x, j) => j === i ? { ...x, type: e.target.value } : x) })}>
              <option value="strategy">Strategy</option>
              <option value="firefight">Firefight</option>
            </select>
            <div className="cp-mini">
              <Stepper value={p.cp} onChange={(v) => set({ ploys: team.ploys.map((x, j) => j === i ? { ...x, cp: v } : x) })} min={0} max={10} label="CP" />
            </div>
            <button className="icon-btn danger" onClick={() => set({ ploys: team.ploys.filter((_, j) => j !== i) })}><Trash2 size={15} /></button>
          </div>
          <textarea className="inp" rows={2} placeholder="What it does" value={p.text}
            onChange={(e) => set({ ploys: team.ploys.map((x, j) => j === i ? { ...x, text: e.target.value } : x) })} />
        </div>
      ))}
      <button className="add-row" onClick={() => set({ ploys: [...team.ploys, { id: uid(), name: "", type: "strategy", cp: 1, text: "" }] })}>
        <Plus size={16} /> Add ploy
      </button>
    </div>
  );
}

function EquipEditor({ team, set }) {
  return (
    <div className="stack">
      {team.equipment.map((e0, i) => (
        <div key={e0.id} className="card-soft">
          <div className="weap-row">
            <input className="inp grow" placeholder="Equipment name" value={e0.name}
              onChange={(e) => set({ equipment: team.equipment.map((x, j) => j === i ? { ...x, name: e.target.value } : x) })} />
            <button className="icon-btn danger" onClick={() => set({ equipment: team.equipment.filter((_, j) => j !== i) })}><Trash2 size={15} /></button>
          </div>
          <textarea className="inp" rows={2} placeholder="What it does" value={e0.text}
            onChange={(e) => set({ equipment: team.equipment.map((x, j) => j === i ? { ...x, text: e.target.value } : x) })} />
        </div>
      ))}
      <button className="add-row" onClick={() => set({ equipment: [...team.equipment, { id: uid(), name: "", text: "" }] })}>
        <Plus size={16} /> Add equipment
      </button>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* PLAY — live game                                                   */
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

  // how many distinct alliances are in play -> drives the hint copy
  const groupsUsed = new Set(players.map((p) => p.group)).size;

  const buildSide = (p) => {
    const t = teams.find((x) => x.id === p.teamId);
    return {
      id: p.id, name: p.name, group: p.group,
      teamId: t.id, teamName: t.name, faction: t.faction,
      cp: t.cpStart, vp: 0, ploys: t.ploys, equipment: t.equipment,
      ops: t.operatives.map((o) => ({ ...o, cur: o.wounds, activated: false })),
    };
  };

  const canStart = players.length >= 2 && players.every((p) => p.teamId);
  const start = () => {
    if (!canStart) return;
    setGame({
      tp: 1, phase: "strategy",
      sides: players.map(buildSide),
      log: [{ id: uid(), tp: 1, phase: "strategy", text: "Battle begins.", ts: Date.now() }],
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
  const [active, setActive] = useState(0); // which side panel is in focus on mobile
  const [confirmEnd, setConfirmEnd] = useState(false);
  const log = (text) => setGame((g) => ({ ...g, log: [{ id: uid(), tp: g.tp, phase: g.phase, text, ts: Date.now() }, ...g.log] }));

  const patchSide = (i, fn) => setGame((g) => ({ ...g, sides: g.sides.map((s, j) => (j === i ? fn(s) : s)) }));

  const advancePhase = () => {
    setGame((g) => {
      if (g.phase === "strategy") return { ...g, phase: "firefight" };
      // end of turning point -> next TP, reset activations
      return {
        ...g, tp: g.tp + 1, phase: "strategy",
        sides: g.sides.map((s) => ({ ...s, ops: s.ops.map((o) => ({ ...o, activated: false })) })),
        log: [{ id: uid(), tp: g.tp + 1, phase: "strategy", text: `— Turning Point ${g.tp + 1} —`, ts: Date.now() }, ...g.log],
      };
    });
  };

  return (
    <div className="board">
      <header className="banner">
        <div className="banner-stripes" />
        <div className="banner-row">
          <div className="tp-block">
            <div className="tp-label">Turning Point</div>
            <div className="tp-num">{game.tp}</div>
          </div>
          <button className="phase-pill" onClick={advancePhase}>
            <span className={"phase-dot " + game.phase} />
            <span className="phase-name">{game.phase === "strategy" ? "Strategy" : "Firefight"}</span>
            <span className="phase-next">tap to advance <ChevronRight size={13} /></span>
          </button>
          <button className="icon-btn ghost" onClick={() => setConfirmEnd(true)} aria-label="end game"><RotateCcw size={17} /></button>
        </div>
      </header>

      <div className="side-switch">
        {game.sides.map((s, i) => (
          <button key={i} className={"side-tab" + (active === i ? " on" : "")} onClick={() => setActive(i)}
            style={{ borderBottomColor: active === i ? GROUP_COLORS[(s.group ?? 0) % GROUP_COLORS.length] : "transparent" }}>
            <span className="side-tab-name">
              <span className="ally-dot" style={{ background: GROUP_COLORS[(s.group ?? 0) % GROUP_COLORS.length] }} />
              {s.name}
            </span>
            <span className="side-tab-stats"><Zap size={12} />{s.cp} · <Flag size={12} />{s.vp}</span>
          </button>
        ))}
      </div>

      <SidePanel
        side={game.sides[active]}
        onCp={(v) => patchSide(active, (s) => ({ ...s, cp: Math.max(0, v) }))}
        onVp={(v) => patchSide(active, (s) => ({ ...s, vp: Math.max(0, v) }))}
        onOp={(opId, patch) => patchSide(active, (s) => ({ ...s, ops: s.ops.map((o) => (o.id === opId ? { ...o, ...patch } : o)) }))}
        onPloy={(p) => {
          const s = game.sides[active];
          if (s.cp < p.cp) { log(`${s.name}: not enough CP for ${p.name}`); return; }
          patchSide(active, (ss) => ({ ...ss, cp: ss.cp - p.cp }));
          log(`${s.name} used ${p.name} (−${p.cp} CP)`);
        }}
        log={log}
      />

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

function SidePanel({ side, onCp, onVp, onOp, onPloy, log }) {
  const [showEquip, setShowEquip] = useState(false);
  return (
    <div className="panel">
      <div className="side-head">
        <span className="ally-dot lg" style={{ background: GROUP_COLORS[(side.group ?? 0) % GROUP_COLORS.length] }} />
        <div className="side-head-text">
          <div className="side-head-name">{side.name}</div>
          <div className="side-head-team">{side.teamName || side.faction}</div>
        </div>
      </div>
      <div className="resources">
        <div className="res-block amber">
          <div className="res-lbl"><Zap size={14} /> Command</div>
          <Stepper value={side.cp} onChange={onCp} min={0} max={30} />
        </div>
        <div className="res-block">
          <div className="res-lbl"><Flag size={14} /> Victory</div>
          <Stepper value={side.vp} onChange={onVp} min={0} max={50} />
        </div>
      </div>

      {side.ploys.length > 0 && (
        <div className="ploy-bar">
          {side.ploys.map((p) => (
            <button key={p.id} className={"ploy-btn " + p.type} onClick={() => onPloy(p)} disabled={side.cp < p.cp} title={p.text}>
              <span className="ploy-name">{p.name}</span>
              <span className="ploy-cost">{p.cp}</span>
            </button>
          ))}
        </div>
      )}

      {side.equipment.length > 0 && (
        <button className="equip-toggle" onClick={() => setShowEquip((v) => !v)}>
          <Package size={14} /> Equipment ({side.equipment.length}) {showEquip ? "▴" : "▾"}
        </button>
      )}
      {showEquip && (
        <div className="equip-list">
          {side.equipment.map((e) => (
            <div key={e.id} className="equip-item"><b>{e.name}</b><span>{e.text}</span></div>
          ))}
        </div>
      )}

      <div className="op-grid">
        {side.ops.map((o) => (
          <OperativeCard key={o.id} op={o}
            onChange={(patch) => onOp(o.id, patch)}
            onLog={(t) => log(`${side.name} · ${o.name}: ${t}`)} />
        ))}
      </div>
    </div>
  );
}

function OperativeCard({ op, onChange, onLog }) {
  const half = Math.ceil(op.wounds / 2);
  const down = op.cur <= 0;
  const injured = !down && op.cur <= Math.floor(op.wounds / 2);
  const ratio = op.cur / op.wounds;
  const barColor = down ? "var(--down)" : injured ? "var(--red)" : ratio > 0.66 ? "var(--green)" : "var(--amber)";

  const setCur = (n) => {
    const c = Math.max(0, Math.min(op.wounds, n));
    if (c !== op.cur) {
      onChange({ cur: c });
      if (c === 0) onLog("incapacitated");
      else if (c < op.cur) onLog(`took ${op.cur - c} damage (${c} W)`);
      else onLog(`healed to ${c} W`);
    }
  };

  const cardClass = "op-card" + (down ? " down" : injured ? " injured" : "") + (op.activated ? " activated" : "");

  return (
    <div className={cardClass}>
      <div className="op-top">
        <button className={"act-toggle" + (op.activated ? " on" : "")}
          onClick={() => { onChange({ activated: !op.activated }); onLog(op.activated ? "ready" : "activated"); }}
          title="Toggle activation">
          {op.activated ? <Check size={13} /> : ""}
        </button>
        <div className="op-id">
          <div className="op-name">{op.name}</div>
          <div className="op-role">{op.role}</div>
        </div>
        <div className="op-state">
          {down ? <span className="state-tag down"><Skull size={12} /> Down</span>
            : injured ? <span className="state-tag injured">Injured</span>
            : <span className="state-tag ok">Ready</span>}
        </div>
      </div>

      <div className="op-stats">
        <span><Zap size={11} />{op.apl}</span>
        <span><Footprints size={11} />{op.move}"</span>
        <span><Shield size={11} />{op.save}+</span>
      </div>

      <div className="wound-row">
        <button className="w-btn" onClick={() => setCur(op.cur - 1)} aria-label="damage"><Minus size={14} /></button>
        <div className="pips" role="group" aria-label="wounds">
          {Array.from({ length: op.wounds }).map((_, i) => (
            <button key={i} className={"pip" + (i < op.cur ? " on" : "")}
              style={i < op.cur ? { background: barColor } : undefined}
              onClick={() => setCur(i + 1)} aria-label={`set ${i + 1} wounds`} />
          ))}
        </div>
        <button className="w-btn" onClick={() => setCur(op.cur + 1)} aria-label="heal"><Plus size={14} /></button>
      </div>
      <div className="w-count" style={{ color: barColor }}>{op.cur} / {op.wounds} W{injured && <span className="half-note"> · below {half}</span>}</div>

      {op.weapons.length > 0 && (
        <div className="op-weapons">
          {op.weapons.map((w) => (
            <div key={w.id} className="op-weap">
              <span className="ow-name">{w.name}</span>
              <span className="ow-stat">{w.atk}A · {w.skill}+ · {w.dmg}</span>
            </div>
          ))}
        </div>
      )}
      {op.notes && <div className="op-notes">{op.notes}</div>}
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
/* ROOT                                                               */
/* ------------------------------------------------------------------ */
export default function App() {
  const [view, setView] = useState("teams");
  const [teams, setTeams] = useState([]);
  const [game, setGame] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const firstSave = useRef(true);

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
      setTeams(t || seedTeams());
      setGame(g);
      if (g) setView("play");
      setLoaded(true);
    })();
  }, []);

  useEffect(() => { if (loaded) store.save("kt:teams", teams); }, [teams, loaded]);
  useEffect(() => {
    if (!loaded) return;
    if (firstSave.current) { firstSave.current = false; }
    store.save("kt:game", game);
  }, [game, loaded]);

  if (!loaded) return <div className="boot"><div className="boot-mark">KT</div><span>Loading cogitator…</span></div>;

  return (
    <div className="app">
      <style>{CSS}</style>
      <div className="app-scroll">
        {view === "teams" && <TeamsView teams={teams} setTeams={setTeams} />}
        {view === "play" && <PlayView teams={teams} game={game} setGame={setGame} />}
      </div>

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
  --display:'Saira Condensed',sans-serif; --body:'Inter',system-ui,sans-serif; --mono:'JetBrains Mono',monospace;
}
*{box-sizing:border-box;margin:0;padding:0}
.app{position:fixed;inset:0;display:flex;flex-direction:column;background:var(--bg);color:var(--text);font-family:var(--body);font-size:15px;-webkit-font-smoothing:antialiased}
.app-scroll{flex:1;overflow-y:auto;overflow-x:hidden;padding-bottom:12px}
.boot{position:fixed;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;background:var(--bg);color:var(--muted);font-family:var(--body)}
.boot-mark{width:54px;height:54px;border:2px solid var(--amber);color:var(--amber);display:flex;align-items:center;justify-content:center;font-family:var(--display);font-weight:700;font-size:24px;letter-spacing:1px}

/* tab bar */
.tabbar{display:flex;border-top:1px solid var(--line);background:var(--bg2)}
.tab{flex:1;position:relative;background:none;border:none;color:var(--muted2);padding:9px 0 7px;display:flex;flex-direction:column;align-items:center;gap:3px;font-family:var(--display);font-size:12px;font-weight:600;letter-spacing:1.5px;text-transform:uppercase;cursor:pointer}
.tab.on{color:var(--amber)}
.tab-live{position:absolute;top:7px;right:calc(50% - 26px);width:7px;height:7px;border-radius:50%;background:var(--red);box-shadow:0 0 8px var(--red)}

/* generic views */
.view{padding:18px 16px 8px}
.view-head{display:flex;justify-content:space-between;align-items:flex-end;margin-bottom:18px;gap:10px}
.eyebrow{font-family:var(--display);font-size:11px;letter-spacing:3px;text-transform:uppercase;color:var(--amber);font-weight:600}
.view-head h2,.edit-headline h2{font-family:var(--display);font-weight:700;font-size:26px;letter-spacing:.5px;line-height:1.1}
.muted{color:var(--muted)} .muted-p{color:var(--muted);font-size:14px;line-height:1.5;margin-bottom:6px}

.btn{display:inline-flex;align-items:center;gap:6px;border:1px solid var(--line2);background:var(--panel2);color:var(--text);padding:8px 13px;font-family:var(--display);font-weight:600;font-size:13px;letter-spacing:1px;text-transform:uppercase;cursor:pointer;border-radius:2px}
.btn:active{transform:translateY(1px)}
.btn-amber{background:var(--amber);color:#1a1206;border-color:var(--amber)}
.btn-ghost{background:transparent}
.btn-danger{background:var(--red);border-color:var(--red);color:#fff}
.btn.big{width:100%;justify-content:center;padding:13px;font-size:15px;margin-top:8px}

.empty{display:flex;flex-direction:column;align-items:center;gap:12px;text-align:center;color:var(--muted);padding:48px 20px}
.empty p{max-width:260px;line-height:1.5}

.chip{display:inline-flex;align-items:center;gap:4px;font-family:var(--mono);font-size:12px;color:var(--muted);background:var(--panel);border:1px solid var(--line);padding:2px 7px;border-radius:2px}

/* team list */
.team-list{display:flex;flex-direction:column;gap:9px}
.team-row{display:flex;align-items:center;justify-content:space-between;gap:10px;background:var(--panel);border:1px solid var(--line);border-left:3px solid var(--amber);padding:13px 14px;cursor:pointer;text-align:left;border-radius:2px}
.team-row:active{background:var(--panel2)}
.team-row-name{font-family:var(--display);font-weight:600;font-size:18px;letter-spacing:.4px}
.team-row-sub{color:var(--muted);font-size:13px;margin-top:1px}
.team-row-meta{display:flex;align-items:center;gap:6px;flex-shrink:0}

/* editor */
.back{display:inline-flex;align-items:center;gap:5px;background:none;border:none;color:var(--muted);font-family:var(--display);font-weight:600;letter-spacing:1px;text-transform:uppercase;font-size:12px;cursor:pointer;margin-bottom:14px}
.edit-headline{margin-bottom:16px}
.ghost-input{width:100%;background:none;border:none;border-bottom:1px solid var(--line);color:var(--text);padding:5px 0;outline:none;font-family:var(--body)}
.ghost-input:focus{border-color:var(--amber)}
.headline-input{font-family:var(--display);font-weight:700;font-size:25px;letter-spacing:.5px}
.sub-input{color:var(--muted);font-size:14px;margin-top:4px}
.cp-row{display:flex;align-items:center;justify-content:space-between;margin-top:14px}

.seg{display:flex;gap:0;border:1px solid var(--line);border-radius:2px;overflow:hidden;margin-bottom:16px}
.seg-btn{flex:1;background:var(--panel);border:none;color:var(--muted);padding:9px;font-family:var(--display);font-weight:600;font-size:12px;letter-spacing:1.5px;text-transform:uppercase;cursor:pointer;border-right:1px solid var(--line)}
.seg-btn:last-child{border-right:none}
.seg-btn.on{background:var(--amber);color:#1a1206}

.stack{display:flex;flex-direction:column;gap:9px}
.op-edit-row{display:flex;align-items:stretch;gap:8px}
.op-edit-main{flex:1;text-align:left;background:var(--panel);border:1px solid var(--line);padding:11px 13px;cursor:pointer;border-radius:2px}
.op-edit-name{font-family:var(--display);font-weight:600;font-size:16px;letter-spacing:.3px}
.role-tag{font-family:var(--mono);font-size:10px;color:var(--amber);border:1px solid var(--amber-dim);padding:0 5px;margin-left:6px;text-transform:uppercase;letter-spacing:1px;vertical-align:middle}
.statline{display:flex;gap:12px;margin-top:5px;font-family:var(--mono);font-size:12px;color:var(--muted)}
.statline b{color:var(--muted2);font-weight:400;font-size:10px;letter-spacing:.5px}

.add-row{display:flex;align-items:center;justify-content:center;gap:6px;background:none;border:1px dashed var(--line2);color:var(--muted);padding:11px;cursor:pointer;font-family:var(--display);font-weight:600;letter-spacing:1px;text-transform:uppercase;font-size:12px;border-radius:2px}
.add-row.sm{padding:8px;font-size:11px}
.add-row:active{background:var(--panel)}

.card-soft{background:var(--panel);border:1px solid var(--line);padding:10px;border-radius:2px;display:flex;flex-direction:column;gap:8px}

/* inputs */
.inp{width:100%;background:var(--bg2);border:1px solid var(--line);color:var(--text);padding:8px 10px;font-family:var(--body);font-size:14px;outline:none;border-radius:2px}
.inp:focus{border-color:var(--amber)}
.inp.tiny{width:46px;text-align:center;padding:8px 4px} .inp.small{width:64px;padding:8px 6px} .inp.grow{flex:1}
textarea.inp{resize:vertical;font-size:13px}
select.inp{appearance:none}
.field{display:flex;flex-direction:column;gap:5px;margin-bottom:10px}
.field-lbl{font-family:var(--display);font-size:11px;letter-spacing:1.5px;text-transform:uppercase;color:var(--muted)}
.grid2{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.grid4{display:grid;grid-template-columns:1fr 1fr 1fr 1fr;gap:8px}
.sub-head{display:flex;align-items:center;gap:6px;font-family:var(--display);font-weight:600;letter-spacing:1.5px;text-transform:uppercase;font-size:12px;color:var(--amber);margin:14px 0 8px}
.weap-row{display:flex;align-items:center;gap:6px}

/* stepper */
.stepper{display:inline-flex;align-items:center;gap:0;border:1px solid var(--line2);border-radius:2px;overflow:hidden}
.step-btn{background:var(--panel2);border:none;color:var(--text);width:34px;height:34px;display:flex;align-items:center;justify-content:center;cursor:pointer}
.step-btn:active{background:var(--amber);color:#1a1206}
.step-val{min-width:46px;display:flex;flex-direction:column;align-items:center;justify-content:center;background:var(--bg2);padding:2px 4px}
.step-num{font-family:var(--mono);font-weight:700;font-size:17px;line-height:1}
.step-lbl{font-size:9px;letter-spacing:1px;color:var(--muted2);text-transform:uppercase}
.cp-mini .step-val{min-width:38px}

/* modal */
.modal-scrim{position:fixed;inset:0;background:rgba(0,0,0,.72);display:flex;align-items:flex-end;justify-content:center;z-index:50;padding:0}
.modal{background:var(--bg2);border:1px solid var(--line2);border-bottom:none;width:100%;max-width:560px;max-height:90vh;overflow-y:auto;border-radius:8px 8px 0 0}
.modal-head{display:flex;align-items:center;justify-content:space-between;padding:15px 16px;border-bottom:1px solid var(--line);position:sticky;top:0;background:var(--bg2)}
.modal-head h3{font-family:var(--display);font-weight:700;font-size:19px;letter-spacing:.5px}
.modal-body{padding:16px}
.modal-actions{display:flex;gap:8px;justify-content:flex-end;margin-top:16px}
.icon-btn{background:var(--panel2);border:1px solid var(--line);color:var(--muted);width:36px;height:36px;display:flex;align-items:center;justify-content:center;cursor:pointer;border-radius:2px;flex-shrink:0}
.icon-btn.danger:active{background:var(--red);color:#fff;border-color:var(--red)}
.icon-btn.ghost{background:none}

/* setup */
.setup{max-width:440px;margin:0 auto}
.player-row{background:var(--panel);border:1px solid var(--line);border-left:3px solid var(--amber);padding:11px 12px;border-radius:2px;margin-bottom:10px;display:flex;flex-direction:column;gap:9px}
.player-row-top{display:flex;align-items:center;gap:8px}
.player-name{flex:1;font-family:var(--display);font-weight:600;font-size:17px;letter-spacing:.3px}
.ally-pick{display:flex;align-items:center;gap:6px}
.ally-pick-lbl{font-family:var(--display);font-size:10px;letter-spacing:1.5px;text-transform:uppercase;color:var(--muted);margin-right:2px}
.ally-swatch{width:24px;height:24px;border:1px solid var(--line2);border-radius:50%;cursor:pointer;opacity:.45;display:flex;align-items:center;justify-content:center;color:#1a1206}
.ally-swatch.on{opacity:1;border-color:#fff}
.setup-hint{font-size:12px;color:var(--muted);text-align:center;margin:4px 0 12px;line-height:1.4}
.btn:disabled{opacity:.4;cursor:not-allowed}
.ally-dot{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:6px;vertical-align:middle;flex-shrink:0}
.ally-dot.lg{width:12px;height:12px;margin-right:0}

/* board */
.board{display:flex;flex-direction:column;min-height:100%}
.banner{position:relative;background:linear-gradient(180deg,var(--panel2),var(--bg2));border-bottom:2px solid var(--amber);overflow:hidden}
.banner-stripes{position:absolute;inset:0;opacity:.06;background:repeating-linear-gradient(135deg,var(--amber) 0 14px,transparent 14px 28px)}
.banner-row{position:relative;display:flex;align-items:center;gap:10px;padding:11px 14px}
.tp-block{display:flex;flex-direction:column;line-height:1}
.tp-label{font-family:var(--display);font-size:10px;letter-spacing:2px;text-transform:uppercase;color:var(--muted)}
.tp-num{font-family:var(--display);font-weight:700;font-size:30px;color:var(--amber);line-height:.9}
.phase-pill{flex:1;display:flex;align-items:center;gap:8px;background:var(--bg);border:1px solid var(--line2);padding:8px 12px;cursor:pointer;border-radius:3px}
.phase-dot{width:9px;height:9px;border-radius:50%;flex-shrink:0}
.phase-dot.strategy{background:var(--teal);box-shadow:0 0 7px var(--teal)}
.phase-dot.firefight{background:var(--red);box-shadow:0 0 7px var(--red)}
.phase-name{font-family:var(--display);font-weight:700;font-size:16px;letter-spacing:1px;text-transform:uppercase}
.phase-next{margin-left:auto;display:flex;align-items:center;gap:2px;font-size:10px;color:var(--muted2);text-transform:uppercase;letter-spacing:1px}

.side-switch{display:flex;gap:0;border-bottom:1px solid var(--line);overflow-x:auto}
.side-tab{flex:1;min-width:130px;background:var(--bg2);border:none;border-bottom:2px solid transparent;padding:9px 10px;cursor:pointer;display:flex;flex-direction:column;gap:2px;align-items:flex-start;flex-shrink:0}
.side-tab.on{background:var(--panel)}
.side-tab-name{display:flex;align-items:center;font-family:var(--display);font-weight:600;font-size:15px;letter-spacing:.3px;color:var(--text)}
.side-tab-stats{display:flex;align-items:center;gap:4px;font-family:var(--mono);font-size:12px;color:var(--muted)}

.side-head{display:flex;align-items:center;gap:9px;margin-bottom:12px;padding-bottom:11px;border-bottom:1px solid var(--line)}
.side-head-name{font-family:var(--display);font-weight:700;font-size:19px;letter-spacing:.4px;line-height:1}
.side-head-team{font-size:12px;color:var(--muted);text-transform:uppercase;letter-spacing:1px;margin-top:3px}

.panel{padding:14px}
.resources{display:flex;gap:10px;margin-bottom:12px}
.res-block{flex:1;background:var(--panel);border:1px solid var(--line);padding:10px;border-radius:2px;display:flex;flex-direction:column;gap:8px;align-items:flex-start}
.res-block.amber{border-color:var(--amber-dim)}
.res-lbl{display:flex;align-items:center;gap:5px;font-family:var(--display);font-size:11px;letter-spacing:1.5px;text-transform:uppercase;color:var(--muted)}
.res-block.amber .res-lbl{color:var(--amber)}

.ploy-bar{display:flex;flex-wrap:wrap;gap:7px;margin-bottom:12px}
.ploy-btn{display:flex;align-items:center;gap:7px;background:var(--panel);border:1px solid var(--line2);padding:7px 9px 7px 11px;cursor:pointer;border-radius:2px;border-left-width:3px}
.ploy-btn.strategy{border-left-color:var(--teal)}
.ploy-btn.firefight{border-left-color:var(--red)}
.ploy-btn:disabled{opacity:.4;cursor:not-allowed}
.ploy-name{font-family:var(--display);font-weight:600;font-size:13px;letter-spacing:.3px}
.ploy-cost{font-family:var(--mono);font-weight:700;font-size:12px;background:var(--amber);color:#1a1206;width:19px;height:19px;display:flex;align-items:center;justify-content:center;border-radius:2px}

.equip-toggle{width:100%;background:var(--panel);border:1px solid var(--line);color:var(--muted);padding:8px;font-family:var(--display);font-weight:600;letter-spacing:1px;text-transform:uppercase;font-size:11px;cursor:pointer;display:flex;align-items:center;gap:6px;justify-content:center;border-radius:2px;margin-bottom:10px}
.equip-list{display:flex;flex-direction:column;gap:6px;margin-bottom:12px}
.equip-item{background:var(--bg2);border:1px solid var(--line);padding:8px 10px;border-radius:2px;font-size:13px;display:flex;flex-direction:column;gap:2px}
.equip-item b{font-family:var(--display);letter-spacing:.3px;color:var(--amber)}
.equip-item span{color:var(--muted)}

/* operative card */
.op-grid{display:flex;flex-direction:column;gap:10px}
.op-card{background:var(--panel);border:1px solid var(--line);border-left:3px solid var(--green);padding:11px 12px;border-radius:2px;transition:border-color .15s}
.op-card.injured{border-left-color:var(--red)}
.op-card.down{border-left-color:var(--down);opacity:.62}
.op-card.activated{background:var(--bg2)}
.op-top{display:flex;align-items:center;gap:10px}
.act-toggle{width:24px;height:24px;border:1px solid var(--line2);background:var(--bg);color:var(--amber);display:flex;align-items:center;justify-content:center;cursor:pointer;border-radius:2px;flex-shrink:0}
.act-toggle.on{background:var(--amber);color:#1a1206;border-color:var(--amber)}
.op-id{flex:1;min-width:0}
.op-name{font-family:var(--display);font-weight:600;font-size:17px;letter-spacing:.3px;line-height:1.1}
.op-role{font-size:11px;color:var(--muted);text-transform:uppercase;letter-spacing:1px}
.state-tag{display:inline-flex;align-items:center;gap:3px;font-family:var(--display);font-size:10px;font-weight:600;letter-spacing:1px;text-transform:uppercase;padding:2px 7px;border-radius:2px}
.state-tag.ok{color:var(--green);border:1px solid var(--green)}
.state-tag.injured{color:var(--red);border:1px solid var(--red)}
.state-tag.down{color:var(--muted);border:1px solid var(--down)}
.op-stats{display:flex;gap:14px;margin:8px 0 9px;font-family:var(--mono);font-size:13px;color:var(--muted)}
.op-stats span{display:flex;align-items:center;gap:3px}

.wound-row{display:flex;align-items:center;gap:7px}
.w-btn{width:30px;height:30px;background:var(--panel2);border:1px solid var(--line2);color:var(--text);display:flex;align-items:center;justify-content:center;cursor:pointer;border-radius:2px;flex-shrink:0}
.w-btn:active{background:var(--amber);color:#1a1206}
.pips{flex:1;display:flex;gap:3px;flex-wrap:wrap}
.pip{flex:1;min-width:9px;height:18px;background:var(--bg);border:1px solid var(--line);cursor:pointer;border-radius:1px;padding:0}
.pip.on{border-color:transparent}
.w-count{font-family:var(--mono);font-size:12px;font-weight:600;margin-top:6px}
.half-note{color:var(--muted2);font-weight:400}

.op-weapons{margin-top:9px;border-top:1px solid var(--line);padding-top:8px;display:flex;flex-direction:column;gap:4px}
.op-weap{display:flex;justify-content:space-between;gap:8px;font-size:13px}
.ow-name{font-family:var(--display);font-weight:500;letter-spacing:.3px}
.ow-stat{font-family:var(--mono);font-size:12px;color:var(--muted)}
.op-notes{margin-top:8px;font-size:12px;color:var(--muted);line-height:1.4;font-style:italic}

/* log */
.log-drawer{margin-top:auto;border-top:1px solid var(--line);background:var(--bg2)}
.log-handle{width:100%;display:flex;align-items:center;gap:8px;background:none;border:none;color:var(--muted);padding:11px 16px;font-family:var(--display);font-weight:600;letter-spacing:1.5px;text-transform:uppercase;font-size:12px;cursor:pointer}
.log-count{background:var(--panel2);border:1px solid var(--line);font-family:var(--mono);font-size:11px;padding:0 6px;border-radius:2px}
.log-caret{margin-left:auto}
.log-body{max-height:200px;overflow-y:auto;padding:0 16px 14px}
.log-actions{display:flex;justify-content:flex-end;padding:2px 0 8px}
.link-btn{background:none;border:none;color:var(--muted);font-size:12px;cursor:pointer;text-decoration:underline}
.log-empty{color:var(--muted2);font-size:13px;padding:6px 0}
.log-line{display:flex;gap:9px;padding:5px 0;border-bottom:1px solid var(--line);font-size:13px}
.log-tp{font-family:var(--mono);font-size:11px;color:var(--amber);flex-shrink:0;padding-top:1px}
.log-text{color:var(--text)}
`;
