import React, { useLayoutEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, ChevronDown, Pin, Trophy, ArrowUp } from "lucide-react";

export function ScoreToggle({ total, pending, kills }) {
  const [open, setOpen] = useState(false);
  return (
    <button className="design-score view-ok" aria-expanded={open} onClick={() => setOpen(!open)}>
      <Trophy size={17} />
      <b>Scoring</b>
      <span>{kills} {kills === 1 ? "kill" : "kills"}</span>
      <strong>{total} VP</strong>
      {pending > 0 && <span>+{pending} pending</span>}
      <ChevronDown size={18} />
    </button>
  );
}

// Browsing a card never pins it or changes whose turn it is.
export function OperativePicker({ ops, active, choose, pinned, onPin, status, searching }) {
  const [all, setAll] = useState(false);
  const bar = useRef(null);
  const index = ops.indexOf(active);
  useLayoutEffect(() => {
    // A new battle can inherit the scroll position of the setup screen.
    if (document.documentElement.dataset.layout === "larger") bar.current.closest(".app-scroll").scrollTop = 0;
  }, []);
  const jump = () => requestAnimationFrame(() => bar.current?.parentElement.scrollIntoView({ block: "start" }));
  function move(i) {
    choose(ops[(i + ops.length) % ops.length].id);
    setAll(false);
    jump();
  }
  return (
    <div className="design-picker" ref={bar} data-list={all || searching}>
      <button className="view-ok" aria-label="Previous operative" disabled={searching} onClick={() => move(index - 1)}><ChevronLeft /></button>
      <select aria-label="Choose operative" className="view-ok" value={all || searching ? "" : index}
        onChange={e => move(Number(e.target.value))} disabled={searching}>
        <option value="" disabled>{searching ? "Showing search results" : "Jump to operative"}</option>
        {ops.map((op, i) => <option key={op.id} value={i}>{i+1}. {op.name} · {op.cur}W · {status(op)}</option>)}
      </select>
      <button className="view-ok" aria-label="Next operative" disabled={searching} onClick={() => move(index + 1)}><ChevronRight /></button>
      <button className="view-ok" aria-label="Battle controls" onClick={() => bar.current.closest(".app-scroll").scrollTo(0,0)}><ArrowUp size={20}/></button>
      <div className="design-picker-meta">
        <span aria-live="polite">{all || searching ? ops.length + " operatives" :
          <>{index + 1}/{ops.length} · {active.cur}/{active.wounds} W · <b data-state={status(active)}>{status(active)}</b></>}</span>
        {onPin && !all && !searching && <button aria-pressed={pinned === active.id}
          onClick={() => onPin(pinned === active.id ? null : active.id)}>
          <Pin size={15} />{pinned === active.id ? "Unpin" : "Pin"}</button>}
        {!searching && <button className="view-ok" onClick={() => { setAll(!all); jump(); }}>{all ? "One card" : "Show all"}</button>}
      </div>
    </div>
  );
}
