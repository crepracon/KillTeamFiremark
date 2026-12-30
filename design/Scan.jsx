import React, { useLayoutEffect, useRef } from "react";
import { ChevronRight, ChevronDown } from "lucide-react";

export function ScanTabs({ page, inventory, choose }) {
  const bar = useRef(null);
  const positions = useRef({});
  useLayoutEffect(() => {
    bar.current.closest(".app-scroll").scrollTop = 0;
  }, []);
  function switchPage(next) {
    if (next === "Inventory") return inventory();
    const scroller = bar.current.closest(".app-scroll");
    if (page === next) return scroller.scrollTo(0, 0);
    positions.current[page] = scroller.scrollTop;
    choose(next);
    requestAnimationFrame(() => scroller.scrollTo(0, positions.current[next] ?? 0));
  }
  return <nav ref={bar} className="scan-tabs" aria-label="Battle">
    {["Squad", "Inventory", "Ploys", "Rules", "More"].map(t =>
      <button key={t} className="view-ok" aria-current={page === t ? "page" : undefined}
        onClick={() => switchPage(t)}>{t}</button>)}
  </nav>;
}

export function ScanSummary({ op, open, toggle, ap, name, status, injured, choose, tool }) {
  const card = useRef(null);
  function reveal(key) {
    if (!open) toggle();
    choose(key);
    requestAnimationFrame(() => card.current?.scrollIntoView({ block: "start" }));
  }
  return <div className="scan-summary" ref={card}>
    <button className="scan-name view-ok" aria-expanded={open} onClick={() => {
      toggle();
      if (!open) requestAnimationFrame(() => card.current?.scrollIntoView({ block: "start" }));
    }}>
      <strong>{name}</strong><span data-status={status}>{status}</span>
      {open ? <ChevronDown size={19}/> : <ChevronRight size={19}/>}
    </button>
    <div className="scan-stats">
      <button className="view-ok" onClick={() => reveal("actions")}>AP left<b>{ap}</b></button>
      <div>Move<b>{op.move}″{injured && <small> −2</small>}</b></div>
      <div>Save<b>{op.save}+</b></div>
      <button className="view-ok" aria-expanded={open && tool === "wounds"}
        onClick={() => reveal("wounds")}>Wounds<b>{op.cur}<small> / {op.wounds}</small></b></button>
    </div>
    {(op.order || op.vantage > 0 || injured || op.aplEffects?.length > 0) &&
      <button className="scan-state view-ok" onClick={() => reveal("actions")}>
        {[op.order, op.vantage > 0 && "Vantage " + op.vantage, injured && "Injured",
          op.aplEffects?.length > 0 && "APL effect"].filter(Boolean).join(" · ")}
      </button>}
  </div>;
}
